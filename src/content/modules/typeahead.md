---
slug: typeahead
title: Design typeahead autocomplete
section: case-studies
upgraded: true
socratic: true
readFirst:
  - search-and-inverted-indexes
  - where-to-cache
  - cdn
  - back-of-the-envelope
sources:
  - id: wiki-trie
    title: Wikipedia, Trie
    url: https://en.wikipedia.org/wiki/Trie
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-autocomplete
    title: Wikipedia, Autocomplete
    url: https://en.wikipedia.org/wiki/Autocomplete
    license: CC BY-SA 4.0
    use: reworded
  - id: mdn-http-caching
    title: MDN Web Docs, HTTP caching
    url: https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching
    license: CC BY-SA 2.5
    use: reworded
  - id: wiki-radix-tree
    title: Wikipedia, Radix tree
    url: https://en.wikipedia.org/wiki/Radix_tree
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: Why does a production typeahead trie store a precomputed top-K suggestion list at every node instead of traversing the subtree on each keystroke?
    options:
      - Subtree traversal under short prefixes like "a" or "s" can visit millions of nodes and blow past the 50 ms latency budget
      - Tries cannot be traversed below depth 3
      - Storing top-K lists on every node uses less RAM than storing leaf frequencies alone
      - Browsers require sorted JSON arrays from the database directly
    correct: 0
    explanation: Precomputing top-K at each node turns prefix lookup into O(p) time where p is the prefix length, regardless of how many million queries share that prefix.
  - prompt: Why do most typeahead systems rebuild the trie offline from aggregated query logs instead of mutating live trie nodes on every search?
    options:
      - Tries cannot be updated in memory in any programming language
      - Live mutations require locking hot root and short-prefix nodes under heavy read traffic, causing latency spikes and complex partial top-K propagation
      - Offline rebuilds eliminate the need for any cache
      - Query logs are only available once a year
    correct: 1
    explanation: Separating reads from writes lets serving nodes stay completely read-only and lock-free, while periodic immutable snapshots update rankings cleanly.
  - prompt: How does client-side debouncing (e.g. waiting 150 ms after the last keystroke) help a typeahead service?
    options:
      - It guarantees zero cache misses at the CDN
      - It cuts request volume dramatically by skipping intermediate keystrokes while the user is still actively typing
      - It compresses the trie in RAM by 10x
      - It prevents the browser from caching responses
    correct: 1
    explanation: Fast typists enter several characters per second; debouncing avoids firing throwaway requests for prefixes the user already typed past.
  - prompt: If you shard a trie purely by the first letter ("a" on Shard 1, "b" on Shard 2, ..., "z" on Shard 26), what operational problem appears immediately?
    options:
      - Queries starting with "s" or "c" receive far more traffic and store far more phrases than "x" or "z", creating severe hot shards
      - Prefix lookups have to scatter-gather across all 26 shards
      - Prefixes longer than 1 character cannot be routed
      - You can no longer use a CDN
    correct: 0
    explanation: Natural language prefixes are heavily skewed; dynamic range sharding (splitting hot prefix ranges like "sa-sn" and "so-sz" across separate shards) balances load and memory.
  - prompt: Why are short prefixes (1 to 3 characters) especially effective to cache at a CDN edge?
    options:
      - Short prefixes never change their top-K rankings
      - There are relatively few common 1-to-3 character prefixes and they absorb a huge share of keystroke traffic, so edge caching absorbs massive load near the user
      - CDNs cannot cache strings longer than 3 characters
      - Short prefixes do not require HTTPS
    correct: 1
    explanation: A small set of 1-to-3 character prefixes accounts for a disproportionate fraction of all autocomplete traffic, yielding very high edge hit ratios.
  - prompt: Where should offensive or banned query terms be filtered in a typeahead architecture?
    options:
      - Only in client-side JavaScript
      - Primarily during the offline trie build (so banned terms never enter snapshots), backed by a fast read-time deny-list layer for emergency takedowns
      - Only after the user clicks a suggestion
      - Inside the DNS resolver
    correct: 1
    explanation: Filtering during the offline build keeps the serving path fast and clean, while a lightweight serving-time filter lets you suppress newly banned terms immediately without waiting for the next rebuild.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import TypeaheadTrieFlow from '#lib/diagrams/TypeaheadTrieFlow.svelte';
</script>

Typeahead autocomplete predicts what a user is about to search as they type each character, returning the top 5 to 10 matching completions in tens of milliseconds. It is one of the highest-QPS, lowest-latency read systems you will encounter in a design interview, because a single search session can trigger half a dozen prefix lookups before the user ever presses Enter.

## What it is

When you type `"sys"` into a search bar and see `"system design"`, `"system design interview"`, and `"systemd"` appear before your next keystroke, you are using a typeahead (or search autocomplete) service. <Src id="wiki-autocomplete" /> Unlike full-text search, which matches arbitrary keywords across millions of documents using an [inverted index](/modules/search-and-inverted-indexes), typeahead matches a **prefix** against a curated vocabulary of past search queries ranked by popularity and recency.

The core challenge is the combination of **strict human-perception latency** and **massive read amplification**. Human typing feels instantaneous only when suggestions arrive within roughly 50 to 100 ms end to end. At the same time, every typed search can emit multiple network requests, and the underlying popularity rankings shift continuously as news breaks, seasons change, and products launch.

A strong typeahead design solves four linked problems cleanly:

1. **Sub-millisecond prefix lookup** using an in-memory **trie** (prefix tree) with precomputed top-K lists at every node. <Src id="wiki-trie" />
2. **Decoupled reads and writes**, so heavy query-frequency updates never lock or slow down live keystroke lookups.
3. **Aggressive edge and client caching** plus debouncing, so most keystrokes never even reach the trie cluster.
4. **Balanced sharding and filtering**, so skewed letters like `"s"` do not melt a single shard and harmful suggestions can be suppressed immediately.

## Requirements

Before sketching boxes, narrow the problem with the interviewer and state your assumptions clearly.

Functional requirements:

- Given a typed prefix (for example `"sys"`), return the top `K` (default `5` or `10`) most popular matching search queries, sorted by descending rank.
- Matching is prefix-based and case-insensitive (`"Sys"` matches `"system design"`).
- Suggestions reflect evolving query popularity over time, not just a static dictionary.
- Offensive, sensitive, or policy-violating suggestions can be blocked.

Non-functional requirements:

- **Ultra-low <Term id="latency">latency</Term>**: server-side p99 under **25–50 ms**, and end-to-end user-perceived latency under **100 ms**, so the dropdown keeps pace with fast typing.
- **High availability**: the search bar must stay responsive even if a serving node or an offline build pipeline fails. Stale suggestions are far better than a broken or stalled search box.
- **<Term id="eventual-consistency">Eventual consistency</Term> for rankings**: a newly popular query does not need to appear in autocomplete the exact millisecond it is searched; updating every 15 minutes to an hour is acceptable for general queries, with a fast-track path if breaking news matters.
- **High read <Term id="throughput">throughput</Term>**: the system is overwhelmingly read-heavy, with orders of magnitude more prefix lookups than completed unique queries.

Out of scope for the core design (good candidates for follow-ups): typo correction, multi-language transliteration, and deeply personalized per-user ranking.

## Capacity estimates

Let the traffic and memory math drive every architectural choice. Assume a mid-to-large search engine with **50 million daily active users (DAU)**, each performing an average of **10 searches per day** (500 million completed searches per day).

<Checkpoint
	prompt="Assume 500 million completed searches/day, each averaging 4 debounced prefix requests before the user hits Enter. Roughly how many prefix lookup QPS is that on average? (Hint: 1 day ≈ 86,400 s, or ~10^5 s.)"
	answer={23000}
	unit="QPS"
	tolerance={0.25}
	nudge="500 million searches × 4 prefix lookups = 2 billion lookups/day. Divide 2,000,000,000 by 86,400 seconds/day."
	explanation="2 billion lookups ÷ 86,400 s ≈ 23,150 QPS on average. Planning for 3× peak traffic puts peak read load around 70,000 QPS — high enough that debouncing, CDN edge caching, and lock-free in-memory reads are essential."
/>

- **Read QPS.** 500 million searches/day × 4 debounced prefix requests per search = **2 billion prefix lookups/day**. Divided by 86,400 seconds/day ≈ **23,000 QPS average**, and at 3× peak ≈ **70,000 QPS**. Without debouncing (say 15 keystrokes per search), raw traffic would jump to ~85,000 QPS average and >250,000 QPS peak.
- **Write (log) QPS.** Only completed searches (500 million/day) feed the frequency pipeline: 500 million ÷ 86,400 ≈ **5,800 completed queries/second** on average (~17,000/s at peak). These are append-only log events, not synchronous database writes.
- **Vocabulary size.** Suppose 20% of daily searches are unique strings, and over a rolling window we retain the top **100 million distinct queries** that exceed a minimum frequency threshold (pruning one-off typos and random strings).
- **Raw query storage.** Average query length is ~20 characters (20 bytes in UTF-8) plus an 8-byte frequency score ≈ **30 bytes** per query. 100 million queries × 30 bytes ≈ **3 GB** of raw query data.
- **In-memory trie size.** A naive trie with top-10 cached at every node expands raw text significantly: suppose 100 million queries produce ~150 million trie nodes (compressed via a <Src id="wiki-radix-tree" /> radix tree / path compression to ~50–80 million nodes). If each node stores pointers to its top-10 query IDs (10 × 4 bytes = 40 bytes) plus child pointers and metadata (~60–100 bytes), total trie memory is roughly **10 to 25 GB**.
- **Key takeaway from the math.** 10–25 GB fits in the RAM of a single beefy server, or comfortably across a small sharded cluster of 4 to 8 nodes if the vocabulary grows to billions of queries. The bottleneck is **not disk storage**; it is **read QPS, tail latency, and avoiding write contention** during frequency updates.

## API

Typeahead needs only one public read endpoint and one internal (or piggybacked) logging hook.

**Fetch prefix suggestions**

```http
GET /api/v1/suggest?q=sys&limit=10&locale=en-US
Accept: application/json
```

```http
200 OK
Cache-Control: public, max-age=300, stale-while-revalidate=60
Content-Type: application/json

{
  "prefix": "sys",
  "suggestions": [
    { "text": "system design", "score": 98420 },
    { "text": "system design interview", "score": 71200 },
    { "text": "systemd", "score": 45110 }
  ]
}
```

A few details matter on this endpoint:

- **Input normalization**: lowercase, trim leading whitespace, collapse repeated internal spaces, and enforce a maximum prefix length (for example, 50 characters). Requests beyond 50 characters return an empty list immediately rather than walking deep into a trie.
- **Cache headers**: public, non-personalized suggestions carry `Cache-Control: public, max-age=300` so both the browser and the <Term id="cdn">CDN</Term> can serve repeat keystrokes without touching origin servers. <Src id="mdn-http-caching" />
- **Client request cancellation**: the client attaches a monotonic request sequence ID (or uses `AbortController`) so an out-of-order response for `"sy"` never overwrites the newer dropdown for `"sys"`.

**Log completed searches (async write path)**

Completed searches do not need a dedicated autocomplete write endpoint. The main search service emits a lightweight event (`{ query, normalized_query, locale, timestamp }`) to a <Term id="message-queue">message queue</Term> such as Kafka whenever a user submits a search. Sampling (for example, logging 1 in 10 or 1 in 20 queries on very high-volume sites) cuts log volume dramatically with almost zero impact on top-K accuracy.

## Data model

Typeahead separates its **offline durable store** (for aggregating query frequencies) from its **online serving structure** (the in-memory trie).

**1. Aggregated query frequency table (offline store / data warehouse)**

```sql
CREATE TABLE query_frequencies (
  locale           VARCHAR(16) NOT NULL,
  query_text       VARCHAR(128) NOT NULL,
  decayed_score    DOUBLE PRECISION NOT NULL,
  last_seen_at     TIMESTAMP NOT NULL,
  is_blocked       BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (locale, query_text)
);
```

Rather than keeping an unbounded raw count forever (which would let a 2018 meme outrank today's queries forever), the offline aggregator applies **exponential time decay**: each rebuild period, existing scores are multiplied by a decay factor (for example `0.95` per day) before adding new search counts.

**2. In-memory Trie node (online serving structure)**

```text
TrieNode {
  edge_label:  string              // compressed path segment (radix tree)
  children:    map<char, TrieNode> // sorted array or compact hash map
  top_k:       uint32[10]          // integer IDs into a shared query string table
}
```

Storing **4-byte integer query IDs** in `top_k` instead of duplicating full 20-byte strings on every ancestor node cuts trie RAM usage by 3× to 5×. A single flat string table maps each integer ID back to its UTF-8 query string when serializing the JSON response.

## High-level design

The architecture splits cleanly into two independent paths: a **read-only, ultra-fast serving path** and an **asynchronous offline build path**.

<TypeaheadTrieFlow />

**The read path (keystroke to dropdown):**

1. As the user types `"sys"`, the client debounces keystrokes (waiting ~100–150 ms) and checks a small in-browser <Term id="lru">LRU</Term> prefix cache.
2. On a browser cache miss, the client sends `GET /api/v1/suggest?q=sys` to the nearest <Term id="cdn">CDN</Term> edge.
3. Short, popular prefixes (`"s"`, `"sy"`, `"sys"`) hit the CDN edge and return in 10–20 ms without ever reaching the origin.
4. On a CDN miss, a <Term id="load-balancer">load balancer</Term> (or prefix router) forwards the request to a <Term id="stateless">stateless</Term> Trie Service node (or the shard owning prefix `"sys"`).
5. The Trie Service traverses 3 edges in memory, resolves the 10 precomputed query IDs from the string table, and returns the JSON response in under 5–10 ms.

**The write path (completed search to updated rankings):**

1. When a user presses Enter on `"system design"`, the search backend publishes an event to Kafka.
2. A periodic batch or micro-batch job (Spark, Flink, or MapReduce) aggregates counts by `(locale, query_text)`, applies time decay, filters out blocked terms, and prunes low-frequency noise.
3. The **Offline Trie Builder** constructs a brand-new, immutable trie snapshot with precomputed `top_k` lists at every node, serializes it, and uploads it to <Term id="object-storage">object storage</Term> (such as S3).
4. Trie Service nodes pull the new snapshot, verify its checksum, and atomically swap their in-memory pointer (or roll through a blue-green replacement) with zero read downtime.

## How it works

Why is a **trie** preferred over a relational database `LIKE 'sys%'` query or even a standard full-text inverted index?

In a relational database, `SELECT query_text FROM queries WHERE query_text LIKE 'sys%' ORDER BY score DESC LIMIT 10` can use a B-tree index to find all rows starting with `'sys'`, **but** those rows are ordered alphabetically, not by `score`. For a short prefix like `'s'`, the database must scan millions of matching rows and sort them by `score` just to return 10 items. That takes hundreds of milliseconds and saturates CPU under 70,000 QPS.

A trie flips the work from query time to build time. <Src id="wiki-trie" /> Every path from the root spells out a prefix, and by storing the precomputed top-K winning queries right on each node, lookup time depends **only on the length of the prefix `p`**, completely independent of how many million queries exist in the dictionary.

Compressing single-child chains into a **radix tree** (compressed trie) <Src id="wiki-radix-tree" /> shrinks memory further: if `"system design inter"` only leads to `"system design interview"`, those characters collapse into a single edge rather than allocating 10 separate node objects.

## Deep dives

### 1. Precomputing top-K at every trie node

<SocraticStep
label="Reason it out first"
prompt="Suppose you build a trie holding 100 million queries. To save RAM, a teammate proposes storing frequency counts ONLY at leaf nodes and doing a depth-first search (DFS) from the prefix node at query time to find the top 10 completions. What happens when a user types the single letter 'a'?"
options={[
"DFS must visit millions of descendant nodes under 'a' and sort them on every keystroke, destroying the 50 ms latency SLA",
"DFS returns in O(1) time because tries are balanced binary trees",
"DFS only visits 10 nodes and stops immediately"
]}
correct={0}
nudge="Roughly 5 to 10 million of your 100 million queries start with the letter 'a'. Because frequencies are stored only at the leaves, can DFS stop after visiting the first 10 leaves?"
devilsAdvocate={{
		prompt: "Good catch. Your teammate pushes back: 'Okay, if we cache top-10 strings at every node, won't duplicating 20-byte strings across 80 million nodes blow up RAM?' How do you keep memory compact?",
		options: [
			"Store 4-byte integer query IDs in each node's top-K array pointing into one shared string table, cap prefix depth (e.g. 50 chars), and compress single-child chains with a radix tree",
			"Only cache top-10 for prefixes longer than 10 characters",
			"Move the trie nodes out of RAM onto spinning hard disks"
		],
		correct: 0,
		note: "Replacing duplicated strings with 4-byte IDs plus radix-tree path compression shrinks memory by 3×–5× while keeping O(p) lookup speed."
	}}
>

Precomputing `top_k` at every node is the single most important optimization in typeahead. During the offline build, a bottom-up pass computes each node's `top_k` by merging the `top_k` lists of its children (at most 26–40 children per node) and keeping the highest 10 scores.

At query time, the server walks at most `p` edges (capped at ~50 characters) and reads an array of 10 integer IDs directly off the node. Lookup complexity drops from `O(subtree_size)` to **`O(p)`** — typically a few microseconds in RAM.

To keep memory bounded:

- **Cap prefix length** at 50 characters; users almost never need autocomplete beyond a full sentence.
- **Prune the long tail**: only index queries searched at least `N` times (for example, `>= 5` times in the rolling window). One-off queries waste RAM and rarely help other users.
- **Intern query strings** in a flat table and store 4-byte IDs inside each `TrieNode.top_k`.
- **Use a radix tree** to collapse non-branching chains of nodes into single edges. <Src id="wiki-radix-tree" />

</SocraticStep>

### 2. Offline rebuilds vs live in-place updates

<SocraticStep
label="Reason it out first"
prompt="Why shouldn't the Trie Service increment query counts and recompute node top-K lists directly in memory on every completed search?"
options={[
"Every update must walk back up to the root and lock hot ancestor nodes like 's' and 'sy', causing severe lock contention and tail-latency spikes for 70,000 QPS of readers",
"In-memory tries are immutable by hardware design",
"Updating a single leaf count takes 10 seconds of CPU time"
]}
correct={0}
nudge="Every query starting with 's' shares the exact same 's' node near the root. What happens when thousands of writes per second try to mutate and re-sort the top-10 array on that node while tens of thousands of reads are traversing it?"
devilsAdvocate={{
		prompt: "A product manager asks: 'If we rebuild the trie offline every hour, what happens when a major breaking news event starts trending at 2:01 PM and users start typing it at 2:03 PM?'",
		options: [
			"Layer a small, fast-updating real-time trending trie (built from a 1–5 minute stream window) alongside the main hourly trie and merge their top-10 lists at query time",
			"Rebuild the entire 100-million-query trie from scratch every 2 seconds",
			"Tell users to wait until the next day"
		],
		correct: 0,
		note: "A two-tier merge (large hourly/daily base trie + tiny streaming delta trie of trending terms) gives both lock-free speed and minute-level freshness."
	}}
>

Mutating a live trie under 70,000 read QPS is a classic concurrency trap. Updating `"system design"` means potentially changing `top_k` on `"s"`, `"sy"`, `"sys"`, `"syst"`, all the way down the branch. Acquiring write locks on shallow nodes stalls thousands of concurrent readers and creates painful <Term id="tail-latency">tail latency</Term>.

Instead, treat the serving trie as an **immutable snapshot**:

1. **Log sampling**: Completed queries stream into Kafka. At high scale, sampling 1 in 10 queries preserves top-K popularity rankings while cutting pipeline cost by 90%.
2. **Periodic aggregation**: An offline job (hourly or daily) aggregates counts, applies exponential time decay so stale trends fade out, and filters banned phrases.
3. **Snapshot build and atomic swap**: A builder compiles the compact binary trie file (often memory-mapped via `mmap`) and publishes it to S3. Each Trie Service replica downloads the snapshot in the background, warms its pages, and swaps a single atomic pointer to start serving the new version.
4. **Fast-track trending layer (optional)**: For breaking news, a lightweight stream processor tracks rapid frequency spikes over a 5-minute tumbling window and ships a tiny delta trie (a few thousand trending phrases) every minute. Serving nodes look up the prefix in both the base trie and the delta trie and merge the two 10-element lists in microseconds.

</SocraticStep>

### 3. Sharding the trie and handling prefix skew

<SocraticStep
label="Spot the flaw"
prompt="Your vocabulary grows to 500 million queries and the trie reaches 120 GB, no longer fitting on one machine's RAM. An engineer proposes sharding across 26 servers by the first letter ('a' on Shard 1, 'b' on Shard 2, ..., 'z' on Shard 26). What is the fatal flaw?"
options={[
"English query volume and vocabulary are heavily skewed: 's', 'c', and 't' shards will run out of RAM and saturate CPU while 'x', 'q', and 'z' sit nearly idle",
"A single prefix lookup will have to query all 26 shards",
"The load balancer cannot inspect the first character of a query parameter"
]}
correct={0}
nudge="Compare how many search queries start with 's' or 'c' versus 'x' or 'z'. Will all 26 shards hold similar data and traffic?"
>

Because a prefix lookup only ever touches **one** branch of the trie, sharding by prefix range avoids scatter-gather completely — every lookup routes to exactly one shard. However, naive 1-letter sharding fails immediately due to severe skew.

The fix is **dynamic prefix-range sharding** backed by a small **shard map** (stored in ZooKeeper, etcd, or distributed with the snapshot):

- Analyze historical query volume and trie memory per prefix during the offline build.
- Split heavy letters across multiple shards by 2- or 3-character boundaries: for example, Shard 1 owns `a–am`, Shard 2 owns `an–az`, Shard 3 owns `s–sh`, Shard 4 owns `si–st`, Shard 5 owns `su–sz`, while Shard 8 holds `u–z` combined.
- The stateless API gateway / router caches the tiny shard map in memory (just a few dozen range entries) and routes `GET /api/v1/suggest?q=sys` directly to the shard owning `su–sz`.
- Each shard is <Term id="replication">replicated</Term> across multiple instances (and availability zones) to handle read QPS and survive host failures.

If the entire trie fits in RAM on one modern server (for example 15–30 GB on a 64 GB host), **do not shard at all** — simply replicate the full read-only snapshot across stateless servers behind a load balancer. Sharding is only justified once memory exceeds a single machine's comfortable RAM budget.

</SocraticStep>

### 4. Client debouncing, browser caching, and CDN edge caching

The cheapest prefix lookup is the one your origin servers never receive. Three layers work together in front of the Trie Service:

- **Client-side debouncing**: Wait **100–150 ms** after the last keystroke before sending a network request. If a user types `"system"` at 6 characters per second, debouncing collapses 6 potential requests into 1 or 2. Also skip requests when the user presses backspace quickly or pastes a 100-character URL.
- **In-browser prefix cache**: Keep a small in-memory map (e.g. last 100 prefixes with a 5-minute TTL) in the web or mobile client. If the user types `"syst"`, hits backspace to `"sys"`, and types `"syst"` again, the dropdown renders in 0 ms with zero network traffic. Even better, if `"sys"` returned fewer than `K` results (say only 3 total completions exist), the client can filter those 3 results locally as the user types `"syst"` without calling the server at all.
- **CDN / edge caching**: For non-personalized suggestions, 1-to-3 character prefixes have tiny cardinality (26 one-letter prefixes, 676 two-letter prefixes, ~17,500 three-letter prefixes) yet absorb a massive share of keystroke volume. Caching them at the <Term id="cdn">CDN</Term> with a 5-to-15 minute <Term id="ttl">TTL</Term> and `stale-while-revalidate` absorbs 50–80% of traffic right at the network edge and cuts round-trip latency for distant users. <Src id="mdn-http-caching" />

### 5. Filtering, safety, and personalization

Autocomplete sits directly in the search box, so suggesting hate speech, private data, or illegal content is a high-visibility failure.

- **Build-time filtering**: During offline aggregation, run every candidate query through a blocklist, regex/PII scrubber (stripping emails, phone numbers, credit-card-like digit strings), and a safety classifier before inserting it into the trie. This keeps the serving path completely free of heavy filtering logic.
- **Serving-time emergency deny-list**: Because offline rebuilds take minutes to hours, Trie Service nodes also load a tiny, rapidly pushed deny-list (updated within seconds) to strip newly flagged terms from the returned `top_k` list on the fly. Over-fetching `top_15` internally and returning `top_10` after emergency filtering ensures the dropdown still has 10 clean items.
- **Personalization without breaking caching**: Personalizing the entire trie per user destroys CDN caching and explodes memory. Instead, fetch the **global top-10** from the shared CDN/trie path and merge it on the client (or at the API gateway) with the user's **recent search history** (stored locally in IndexedDB or fetched once per session). Re-ranking 2–3 personal history matches to the top of the dropdown feels deeply personalized while keeping 100% of the global trie cacheable.

## Bottlenecks and scaling

- **Hot prefixes and cache stampedes.** A 1-character prefix like `"a"` or a viral breaking-news prefix can receive thousands of requests per second. CDN caching with **request coalescing** (collapsing concurrent misses for the same key into a single origin fetch) and `stale-while-revalidate` prevents a TTL expiration from unleashing a thundering herd onto the Trie Service.
- **Tail latency on shard lookups.** Even an in-memory lookup can stall during a garbage-collection pause or noisy-neighbor CPU spike. Because every trie shard is read-only and replicated, the router can use **<Term id="hedged-requests">hedged requests</Term>**: if the primary replica has not replied within 15–20 ms, fire an identical read to a second replica and use whichever answers first.
- **Snapshot deployment spikes.** If 200 Trie Service replicas all download a 20 GB snapshot from S3 at the exact same second, network egress spikes and disk I/O competes with live traffic. Stagger rollouts across replicas in waves (rolling update or peer-to-peer distribution inside the cluster), and load the new snapshot in a separate memory region before atomically flipping the pointer.
- **Abuse and scraping.** Automated bots can scrape your entire autocomplete vocabulary by walking `"a"`, `"aa"`, `"aaa"`, and so on. Apply per-IP and per-session <Term id="rate-limiting">rate limiting</Term> at the edge, and degrade gracefully (return cached generic results or empty suggestions) rather than blocking the main search endpoint.
- **Multi-region deployment.** Deploy read-only Trie Service clusters and CDN edges in every major geographic region, each pulling the same immutable regional-locale snapshots from replicated object storage. Because reads require zero cross-region coordination, users worldwide stay well inside the 50 ms budget.

## Trade-offs

| Design choice                  | Option A                                            | Option B                               | When to pick which                                                                                                                     |
| ------------------------------ | --------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| **Top-K computation**          | Precomputed `top_k` on every node                   | On-the-fly DFS at query time           | Always precompute for production typeahead; DFS only works for tiny static dictionaries (<10k terms).                                  |
| **Trie updates**               | Offline periodic rebuild + atomic snapshot swap     | Live in-place mutation                 | Offline rebuilds for read-heavy scale; pair with a tiny streaming delta trie if minute-level breaking news matters.                    |
| **Scaling strategy**           | Full-trie replication on every node                 | Dynamic prefix-range sharding          | Replicate the full trie while it fits comfortably in one host's RAM (~25 GB); shard by prefix range only once memory outgrows one box. |
| **Caching vs personalization** | Shared global CDN cache + client-side history merge | Per-user server-side personalized trie | Shared global cache + local history merge scales cheaply; server-side personalization only for logged-in, lower-QPS enterprise search. |
| **Ranking signal**             | Time-decayed frequency                              | All-time cumulative count              | Time-decayed frequency keeps suggestions fresh; all-time counts let old queries dominate forever.                                      |

## Interview tips

- **Start from the human latency budget (~50–100 ms) and keystroke amplification.** Showing that 500M searches/day becomes 2B prefix lookups/day (~23k avg / 70k peak QPS) immediately justifies debouncing, CDN caching, and in-memory tries.
- **Explain precomputed `top_k` clearly.** State the complexity shift explicitly: `O(subtree)` drops to `O(p)` where `p` is the prefix length, and mention storing 4-byte query IDs + radix compression to control RAM.
- **Separate the read path from the write path.** Emphasize immutable offline trie snapshots with atomic pointer swaps so readers never contend with write locks.
- **Avoid premature sharding, then show how to shard cleanly.** Point out when the trie fits in one machine's RAM (replicate instead of shard), and when it outgrows RAM, explain why 1-letter sharding skews and how dynamic prefix-range sharding fixes it.
- **Bring up safety filtering and out-of-order responses proactively.** Mentioning build-time filtering + emergency deny-lists and client request cancellation signals production experience.

**Common mistakes:**

- Using SQL `LIKE 'prefix%' ORDER BY count DESC` as the live serving store — it scans and sorts millions of rows on short prefixes.
- Mutating the live trie on every search query without addressing lock contention on root/shallow nodes.
- Sharding strictly A–Z across 26 nodes and ignoring massive prefix skew.
- Forgetting client-side debouncing, browser caching, and CDN caching for short prefixes.
- Treating autocomplete as strongly consistent when eventual consistency (minutes to an hour) makes the system 10× simpler and faster.

## Common follow-up questions

### How would you support typo tolerance (fuzzy matching) in typeahead?

<FollowUpProbe>

Exact prefix matching fails when a user types `"sytem"` instead of `"system"`. There are three practical approaches:

1. **Common-misspelling aliases at build time**: mine search logs for queries where users immediately corrected themselves (`"sytem"` -> `"system"`) and map those high-frequency typos directly to the canonical query in the trie.
2. **Edit-distance-1 expansion on the trie**: if an exact lookup returns fewer than `K` results, run a bounded search (Levenshtein automaton or 1-edit expansion) over the trie, capped at edit distance 1 and only for prefixes of 4+ characters to keep CPU bounded.
3. **Fallback to a phonetic or n-gram index** (such as character trigrams) only on zero-result prefixes, keeping the fast exact-match path untouched for the 95% of queries spelled correctly.

</FollowUpProbe>

### How do you handle multi-language and Unicode queries (Chinese, Japanese, Arabic, accents)?

<FollowUpProbe>

Normalize text consistently on both the build and read paths using Unicode normalization (NFKC) and accent/case folding where appropriate so `"cafe"` matches `"café"`. Partition tries **by locale/language** (`en-US`, `ja-JP`, `es-ES`) rather than cramming every script into one giant trie — this keeps each trie smaller, improves ranking relevance, and simplifies per-region deployment. For CJK languages (Chinese, Japanese, Korean), users often type phonetic input (Pinyin or Romaji) via an IME, so indexing both the phonetic prefix and the native characters lets autocomplete respond before the user even commits the IME character.

</FollowUpProbe>

### How do you surface breaking news within 1–2 minutes without rebuilding the whole trie?

<FollowUpProbe>

Keep the main 100M-query trie on a calm hourly or daily offline rebuild schedule, and add a **two-tier serving merge**. A streaming job (Flink or Kafka Streams) watches the live query log over a 5-minute sliding window, detects terms whose velocity spikes sharply above baseline (z-score or ratio over historical rate), and emits a tiny **trending delta trie** containing only a few thousand hot phrases every 60 seconds. On each lookup, the Trie Service queries both the base trie and the delta trie in memory and merges the two top-10 lists in microseconds, boosting trending items according to recency.

</FollowUpProbe>

### What if a user wants infix (middle-of-word) or multi-word suffix matching, not just prefix matching?

<FollowUpProbe>

A standard trie only matches from character index 0. To match words inside a phrase (for example, typing `"design"` and matching `"system design interview"`), index **word-boundary suffixes** into the trie during the offline build: `"system design interview"` inserts pointers under `"system design interview"`, `"design interview"`, and `"interview"`. This multiplies trie entries by the average word count (~3×) but preserves `O(p)` lookup time and avoids scanning. For arbitrary substring matching anywhere inside a word, a trie is the wrong tool — fall back to a dedicated trigram or edge-n-gram inverted index (as in Elasticsearch's completion/search-as-you-type fields).

</FollowUpProbe>

### How do you recover cleanly if a Trie Service node crashes or restarts?

<FollowUpProbe>

Because Trie Service nodes are stateless readers serving immutable snapshots, a crash causes zero data loss. The load balancer detects failed health checks and shifts traffic to healthy replicas in seconds, while <Term id="failover">failover</Term> or hedged requests protect in-flight lookups. When a replacement node boots, it downloads the latest serialized trie snapshot directly from object storage (S3), loads it into memory via `mmap` or binary deserialization (taking a few seconds for 10–25 GB over high-bandwidth internal networking), warms its memory pages, and only then passes its readiness probe to rejoin the load balancer pool.

</FollowUpProbe>

## Go deeper

- [Wikipedia, Trie](https://en.wikipedia.org/wiki/Trie): formal structure, lookup complexity, and space-time trade-offs of prefix trees.
- [Wikipedia, Radix tree](https://en.wikipedia.org/wiki/Radix_tree): how path compression collapses single-child trie chains to save memory.
- [MDN Web Docs, HTTP caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Caching): how `Cache-Control`, `max-age`, and `stale-while-revalidate` keep edge and browser caches fast and fresh.
- [Elasticsearch Documentation, Completion Suggester](https://www.elastic.co/guide/en/elasticsearch/reference/current/search-suggesters.html#completion-suggester): how a production search engine implements in-memory Finite State Transducers (FSTs) for sub-millisecond prefix autocomplete.

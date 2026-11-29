---
slug: typeahead
title: Design typeahead autocomplete
section: case-studies
readFirst:
  - search-and-inverted-indexes
  - where-to-cache
  - back-of-the-envelope
sources:
  - id: wiki-autocomplete
    title: Wikipedia, Autocomplete
    url: https://en.wikipedia.org/wiki/Autocomplete
    license: CC BY-SA 4.0
    use: reworded
  - id: irbook
    title: Manning, Raghavan and Schütze, Introduction to Information Retrieval (Cambridge University Press, 2008)
    url: https://nlp.stanford.edu/IR-book/
    license: Book, cited
    use: reworded
  - id: es-suggester
    title: Elasticsearch Reference, Completion suggester
    url: https://www.elastic.co/guide/en/elasticsearch/reference/current/search-suggesters.html
    license: Docs, cited
    use: reworded
  - id: google-autocomplete
    title: Google Search Help, How Google autocomplete predictions work
    url: https://support.google.com/websearch/answer/106230
    license: All rights reserved
    use: reworded
quiz:
  - prompt: Why is typeahead a read-heavy, latency-critical problem?
    options:
      - Each query is written once but looked up on every keystroke
      - Writes are blocked by the cache
      - Suggestion lists are stored only in the browser
      - Suggestions expire after one day
    correct: 0
    explanation: Every keystroke triggers a lookup, so one search produces several reads, and each read sits in front of the user's typing.
  - prompt: A trie stores the top 10 completions at each node. What does that let a lookup do?
    options:
      - Re-rank the whole dictionary at request time
      - Walk to the prefix's node and read a ready-made list, touching no other nodes
      - Skip the network entirely
      - Avoid storing the query strings
    correct: 1
    explanation: Precomputing at each node turns a lookup into one trie walk plus a copy of a small list, which is why it lands in microseconds.
  - prompt: The estimate is 10M daily users, 10 searches a day, and about 6 suggestion requests per search. Roughly what is the average request rate?
    options:
      - About 700 requests a second
      - About 7,000 requests a second
      - About 70,000 requests a second
      - About 700,000 requests a second
    correct: 1
    explanation: 10M × 10 × 6 = 600M a day; dividing by 86,400 seconds gives about 6,900 a second, and peaks run about 3× that.
  - prompt: Why does the client wait about 100 ms after the last keystroke before sending a suggestion request?
    options:
      - To give the server time to rebuild the trie
      - To avoid a request on every keystroke and cut both load and wasted work
      - Because WebSockets cannot send faster
      - To encrypt the request
    correct: 1
    explanation: Debouncing collapses a burst of keystrokes into one request, which is the single biggest cost saving in the client.
  - prompt: A snapshot rebuild every hour is too slow for a breaking-news term that spikes within minutes. What is the cheapest fix?
    options:
      - Rebuild the whole trie on every search
      - Write the term directly into every server's in-memory trie and serve it from a small live overlay
      - Drop the trie and query the database per keystroke
      - Raise the debounce to one second
    correct: 1
    explanation: A mutable overlay for fast-moving terms keeps the static snapshot cheap while letting hot new terms appear within seconds.
  - prompt: How many trie nodes does a 1M-query dictionary need, compared with the characters in those queries?
    options:
      - Exactly as many nodes as characters
      - Fewer, because queries share prefixes and share their leading nodes
      - More, because each character needs two nodes
      - None, a trie is a hash table
    correct: 1
    explanation: Shared prefixes mean the first keystrokes of many queries reuse the same nodes, so the node count is well below the raw character count.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import TypeaheadFlow from '#lib/diagrams/TypeaheadFlow.svelte';
</script>

Typeahead, also called autocomplete or search-as-you-type, suggests the rest of what a user is typing. It looks like a small feature until you count the requests: a single search fires a lookup on nearly every keystroke, and each one must come back before the user finishes the word. This walk-through follows the four steps from [How to approach a design interview](/modules/approach-a-design-interview): requirements, estimates, high-level design, then the hard parts in detail.

## What it is

The problem: a user typing into a search box has to remember the exact wording, spelling, and phrasing of a query the site already handles well. Typeahead closes that gap. As the user types `fac`, the service returns `facebook`, `face wash`, `facetime`, and other popular completions, ranked by how often people finish that prefix with each term. <Src id="wiki-autocomplete" /> <Src id="google-autocomplete" />

The interesting parts are not the list itself but: how to answer a prefix lookup in under a few milliseconds when there are millions of candidate queries, how to rank by popularity without recomputing it on every request, and how to keep the suggestions fresh when a new term starts trending.

## Requirements

**Step 1 is to pin down scope before drawing anything.** Ask the interviewer, then state what you will assume.

Functional requirements:

- As the user types, return the top 10 completions for the current prefix.
- Rank suggestions by popularity, with a light recency weight so new terms can rise.
- Return nothing for very short or empty prefixes, and cap the prefix length.
- Optional: personalise with the user's own history, and filter offensive or prohibited terms.

Non-functional requirements:

- **Latency under about 100 ms at the 99th percentile**, because the list must appear before the next keystroke.
- **Very high read throughput**: many lookups per search, and searches are frequent.
- **Eventually consistent is fine.** A count being a few minutes stale does not matter; a suggestion being missing for a minute is acceptable.
- **Highly available**, because the search box is the front door of the product. Returning an empty list is a soft failure; refusing the connection is not.

Out of scope for now: the full search ranking after the user presses enter, and spell correction beyond exact-prefix matching.

## Capacity estimates

Show the arithmetic; the numbers drive the design. See [Back-of-the-envelope numbers](/modules/back-of-the-envelope) for the method.

- **Users and searches.** 10 million daily active users × 10 searches a day = **100 million searches a day**.
- **Suggestion requests.** With a 100 ms debounce, a typical query sends about **6 lookup requests** as the user types. 100 million × 6 = **600 million requests a day** ÷ 86,400 s ≈ **6,900 requests a second** on average.
- **Peak.** Traffic peaks at roughly 3× average, so plan for **about 21,000 requests a second**.
- **Response size.** 10 suggestions of about 20 bytes each, plus JSON overhead, is roughly **500 bytes** a response. Bandwidth is 6,900 × 500 B ≈ **3.5 MB/s** average and about 10 MB/s at peak: tiny.
- **Dictionary size.** We serve suggestions drawn from the **top 1 million queries**. At 20 characters each that is 20 million characters of raw text, and because queries share prefixes a trie for them has roughly **4 to 5 million nodes**.
- **Memory.** A node holding a child map and a precomputed top-10 list costs about **100 bytes**, so the whole trie is about **500 MB**. Sharded by first character, each shard fits comfortably in RAM on one machine, and replicating it three times is cheap.
- **Query log.** 100 million searches a day ≈ 1,200 events a second at about 200 bytes, so **240 KB/s** into the log.

The estimate says the whole dictionary fits in memory. That single fact decides the architecture: the answer comes from RAM, not from a database.

## API

Two endpoints matter: the lookup, and the side channel that collects what people actually search.

**Look up completions**

```http
GET /v1/suggest?q=fac&limit=10&lang=en

200 OK
{ "prefix": "fac",
  "suggestions": [
    { "text": "facebook",      "score": 9821 },
    { "text": "face wash",     "score": 3104 },
    { "text": "facetime",      "score": 2874 }
  ] }
```

`q` is the prefix (2 to 30 characters), `limit` defaults to 10 and is capped at 20, and `lang` selects a dictionary. An empty `q` or a prefix under two characters returns `200` with an empty list rather than an error, because an empty list is not a failure.

**Log a completed search**

```http
POST /v1/query-log
Content-Type: application/json

{ "query": "facebook login", "user_id": 8842, "ts": "2026-11-29T09:12:03Z" }
```

The client sends this only when the user presses enter or clicks a suggestion, so the log counts real searches. It returns `202 Accepted` and is written asynchronously, so it never slows the user down.

## Data model

The serving path holds no rows; it holds a precomputed structure. Two stores back it: a log of raw searches, and the dictionary that the log is rolled up into.

```sql
-- Raw events, append-only, partitioned by day. Cheap to write, expired after 90 days.
CREATE TABLE query_events (
  query       TEXT        NOT NULL,
  user_id     BIGINT,
  ts          TIMESTAMP   NOT NULL
) PARTITION BY RANGE (ts);

-- Rolled-up counts per query, the input to trie building. Rebuilt hourly.
CREATE TABLE query_counts (
  query       TEXT        PRIMARY KEY,
  count_1h    BIGINT      NOT NULL,   -- searches in the last hour
  count_30d   BIGINT      NOT NULL,   -- searches in the last 30 days
  updated_at  TIMESTAMP   NOT NULL
);
```

The serving trie is a serialised binary blob, not rows. A snapshot is written to object storage as `trie-<shard>-<version>.bin` and loaded by each suggest server. Ranking at each node uses a score such as `count_30d + 5 × count_1h`, so a term that spikes in the last hour climbs faster than its monthly total would allow. The weights are a tunable knob, not a deep truth.

## High-level design

**Step 2, draw the boxes.** The system splits into a slow offline half that builds the dictionary and a fast online half that answers lookups from memory. <Src id="es-suggester" />

<TypeaheadFlow />

The lookup path:

1. The user types `fac`. The client waits for a 100 ms pause (a **debounce**), then sends `GET /v1/suggest?q=fac`.
2. A load balancer sends the request to any suggest server that owns the `f` shard.
3. The server walks the trie from the root along `f → a → c` and reads the top-10 list stored at the `fac` node.
4. It returns the list. No database, no disk, no other node is touched.

The build path, which runs off the request path:

1. When a user finishes a search, the client posts it to `/v1/query-log`, which appends to a [message queue](/modules/queues-and-back-pressure).
2. A [batch job](/modules/batch-and-stream-processing) consumes the log, folds counts into `query_counts`, and ranks queries.
3. Every hour it rebuilds the trie from the top 1 million queries, weights each node's top-10 by the score, and writes a new snapshot.
4. Servers pick up the new snapshot and swap it in, keeping the old one until the new one is loaded.

## How it works

**Step 3, the core components.** The serving structure is a [trie](/modules/search-and-inverted-indexes), a tree where each edge is one character and each path from the root spells a word. <Src id="irbook" /> Two questions decide the design: how to answer a prefix fast, and how to rank the answers.

*Prefix lookup.* A naive approach is a [hash table](/modules/nosql-types) from every prefix to a list of completions. It answers a lookup in one jump, but it stores a list per prefix, so 20 prefixes per query over 1 million queries is 20 million small rows, each duplicating the completions that share it. A trie stores each character once per distinct prefix path and shares the leading nodes across every query that starts the same way. For a dictionary this size the trie uses far less memory, and walking `fac` is three pointer hops.

*Top-k at each node.* The expensive part of a trie is ranking: a prefix like `s` sits above far more completions than ten, so choosing the top ten means exploring a huge subtree. We avoid that by **precomputing** the top ten completions at every node during the build, so a lookup is a walk plus a copy of a ten-item list. This is a [heavy-hitter](/modules/probabilistic-data-structures) cache: each node keeps the handful of completions that matter for that prefix.

**Step 4, scale.** Because the dictionary fits in RAM, scaling is mostly replication and sharding. Every suggest server holds a copy of the shards it owns, lookups fan out to no other server, and the build runs as a single batch pipeline. The bottlenecks section works through what stresses each part.

## Deep dives

### 1. Trie versus inverted index

An [inverted index](/modules/search-and-inverted-indexes) maps each whole word to the documents containing it. That is the right tool for full-text search after the user presses enter, but not for completion: `fac` is not a word, so the index has no entry for it, and matching every term that starts with `fac` means scanning the whole term dictionary. Typeahead needs a *prefix* structure, which is why a trie or a sorted dictionary with binary search fits better. <Src id="irbook" />

A sorted array of all queries can also serve prefixes: binary-search the range of queries starting with `fac`, then take the top-scoring few from that range. This saves memory, because it stores strings once, but the range for a one-letter prefix is enormous, and picking the top ten from it is a scan. The trie's precomputed top-10 makes every prefix, however broad, equally cheap to answer. In practice the choice is often governed by tooling: Elasticsearch's completion suggester builds a prefix structure (an FST, a finite state transducer, a compact automaton that shares common prefixes and suffixes the way a trie shares prefixes) for exactly this access pattern, so a team already on Elasticsearch gets the trie behaviour without writing one. <Src id="es-suggester" />

### 2. Ranking and freshness

Ranking is two problems disguised as one: how to score, and how to keep the score current.

*Scoring.* The score blends long-term popularity with a short-term spike, for example `count_30d + 5 × count_1h`. Pure monthly counts miss a breaking-news term that appears this hour; pure hourly counts make the list noisy and forget established queries. The blended score is also where filters live: blocked terms are removed before their nodes are built, and personalisation adds the user's own frequent queries as extra candidates.

*Freshness.* A full rebuild takes minutes, so at most it runs hourly. A term that spikes within that hour, such as a sudden news event, would be invisible. The fix is a **live overlay**: a small mutable structure, often in Redis, holding the handful of terms that rose sharply in the last few minutes. The server checks the overlay before or alongside the snapshot and merges the two lists. The overlay is tiny by design, so it stays cheap, and the snapshot stays the authority for everything else. This is the same pattern as rebuilding a large read-optimised cache on a schedule and patching hot entries live.

### 3. Sharding and snapshot distribution

At 500 MB a trie does not need sharding for memory reasons, but a single build and a single serving fleet do not scale forever, so both are partitioned.

*Serving shards.* Partition by the first character (or first two) so every query about `fac` lands on one shard; a lookup never fans out to two machines. This is [sharding](/modules/federation-sharding-denormalization) by prefix, and because the split key is part of the request, routing is trivial. Each shard is replicated across servers and zones so no single machine is a hot spot or a single point of failure.

*Snapshot distribution.* Each shard's snapshot is written once to [object storage](/modules/object-storage) and serves every replica, so a rebuild ships one file per shard, not one per server. Servers download and verify a checksum, then swap atomically. If a server misses a snapshot, it keeps serving the previous version; a stale dictionary is far better than no suggestions. <Term id="cache">Caching</Term> the snapshot at a CDN or inside the zone cuts the download cost further.

## Bottlenecks and scaling

- **Hot prefixes.** The prefix `a` or `s` gets a large share of all traffic, and its shard can become hot. Replicate hot shards more, and cache the top completions for very common prefixes in a tiny in-process cache or at the CDN edge; a suggestion list is public and identical for every anonymous user, so it is [CDN](/modules/cdn)-friendly with a short TTL.
- **Tail latency.** At 21,000 requests a second, a few slow lookups hurt the [tail](/modules/latency-vs-throughput). Because every lookup is a bounded trie walk plus a list copy, latency is predictable; the risk is garbage collection pauses from the large in-memory trie. Tune the runtime, keep the snapshot immutable, and alert on the 99th [percentile](/modules/back-of-the-envelope) rather than the mean.
- **Build time.** Rebuilding 1 million queries hourly is fine, but growing to 10 million makes a single build slower than its schedule. Shard the build by prefix too, so each shard is built and published independently and the total time stays flat.
- **Write amplification on the log.** 600 million lookups a day are cheap to serve but expensive to log if every keystroke is recorded. Log only completed searches, not every suggestion request; that keeps the log at the 100 million searches a day the estimate used.
- **Availability during a rebuild.** The old snapshot serves until the new one is fully loaded, and replicas are updated one at a time. A failed build never takes down the service, it only means the dictionary is one version older.

## Trade-offs

| | Trie with top-k per node | Sorted array + binary search |
| --- | --- | --- |
| Lookup cost | One walk, then copy 10 items | Binary search, then scan for top-k |
| Memory | Higher; nodes plus lists | Lower; strings stored once |
| Broad-prefix speed | Constant | Slow for one-letter prefixes |
| Update | Rebuild snapshot | Insert or merge into the array |

- **Precompute versus compute on read.** Precomputing top-k at every node makes reads uniformly cheap and rebuilds more expensive. For a read-dominated feature this is the right trade; recomputing would blow the latency budget.
- **Long-term versus short-term score.** Weighting recency makes trending terms appear but adds noise; weighting only history makes the list stable but stale. The blend is a product decision as much as an engineering one.
- **Personalisation versus cacheability.** Adding per-user history improves suggestions but makes every response unique, so it cannot be cached at the CDN. Many products personalise only for logged-in users and serve anonymous traffic from a shared cached list.

## Interview tips

- Start from the request rate, not the dictionary: explaining that one search produces six lookups is what makes the problem feel read-heavy.
- Say that the dictionary fits in memory and let that drive the design toward a precomputed structure.
- Name the top-k-per-node trick; it is the answer to "why is a lookup cheap when a prefix has millions of completions?"
- Mention the debounce as a client-side cost saving before you talk about servers.
- Have a freshness answer ready: hourly rebuild plus a live overlay for spikes.

**Common mistakes:**

- Designing a fresh ranking pass over the whole dictionary per request and pretending it meets 100 ms.
- Logging every keystroke instead of completed searches, which multiplies the log write volume by six for no gain.
- Storing one hash-table row per prefix and then wondering why memory is 20× the raw text.
- Forgetting that a broad prefix is the hard case, and optimising only for long ones.

## Common follow-up questions

### How would you personalise suggestions without breaking the latency budget?

Add a small per-user store of that user's frequent recent queries, and merge its top few entries with the global list at request time. Keep it to a single fast lookup, such as a Redis hash per user, so it adds one round trip, not a scan. Skip personalisation for anonymous traffic so it stays cacheable.

### What happens when a user types a brand-new term nobody has searched?

It correctly returns nothing until the term enters the dictionary, because typeahead suggests what *other* people searched. You can still help by falling back to spelling correction or related terms, but inventing completions for unseen prefixes is a different feature and not what the estimate sized.

### How do you handle multiple languages and scripts?

Keep one dictionary per language and route on the `lang` parameter. For scripts without spaces, such as Chinese or Japanese, prefix-by-character works the same way in a trie; the harder part is segmentation on the search side after the user submits. Each language's snapshot is built and published independently, so a rebuild of one never touches another.

### Why shard by first character when the whole trie fits in RAM?

The shard is not for memory, it is for hot-spot control and independent rebuilds. A single `s` shard taking a disproportionate share can be replicated more; and per-shard builds keep total rebuild time flat as the dictionary grows. Once the split key is in the request, routing costs nothing.

### What if the suggestion service is down?

The client degrades to no suggestions and the search box still works, so the failure is soft. To make it rarer, serve from replicas across zones, keep the snapshot immutable so restarts are fast, and never block the search itself on a suggestion call.

## Go deeper

- [Introduction to Information Retrieval, Chapter 3 (Dictionaries and tolerant retrieval)](https://nlp.stanford.edu/IR-book/html/htmledition/dictionaries-and-tolerant-retrieval-1.html): the textbook treatment of tries, wildcard queries, and prefix search.
- [Elasticsearch Reference, Suggesters](https://www.elastic.co/guide/en/elasticsearch/reference/current/search-suggesters.html): how a production completion suggester is built and configured, including the FST behind it.
- [Google Search Help, How autocomplete predictions work](https://support.google.com/websearch/answer/106230): the product rules, including how popularity and freshness shape what is suggested.
- [Wikipedia, Autocomplete](https://en.wikipedia.org/wiki/Autocomplete): the broader history of the feature, from command-line shells to search boxes.

---
slug: search-and-inverted-indexes
title: Search and inverted indexes
section: databases
upgraded: true
socratic: true
readFirst:
  - indexes-and-sql-tuning
  - federation-sharding-denormalization
sources:
  - id: ir-book
    title: Christopher D. Manning, Prabhakar Raghavan & Hinrich Schütze, Introduction to Information Retrieval
    url: https://nlp.stanford.edu/IR-book/
    license: All rights reserved
    use: reworded
  - id: lucene-bm25
    title: Apache Lucene, Similarity and BM25 Scoring Documentation
    url: https://lucene.apache.org/core/9_10_0/core/org/apache/lucene/search/similarities/BM25Similarity.html
    license: Apache-2.0
    use: reworded
  - id: elastic-nrt
    title: Elasticsearch Documentation, Near Real-Time Search and Segment Merging
    url: https://www.elastic.co/guide/en/elasticsearch/reference/current/near-real-time.html
    license: Apache-2.0
    use: reworded
quiz:
  - prompt: Why is a relational B-tree index poor for full-text queries like `WHERE body LIKE '%distributed%'`?
    options:
      - B-trees cannot store text columns
      - A leading wildcard prevents B-tree prefix navigation, forcing a full table scan, and B-trees lack tokenization, stemming, and relevance ranking
      - B-trees only work on integers
      - B-trees delete documents after reading them
    correct: 1
    explanation: B-trees sort full column values lexicographically, so `%term%` cannot use the tree and must scan every row without linguistic normalization or ranking.
  - prompt: What does an inverted index map from and to?
    options:
      - From document ID to raw JSON text
      - From each normalized term (token) to a sorted posting list of document IDs (plus frequencies and positions) where that term appears
      - From user ID to shard IP address
      - From SQL table name to disk sector
    correct: 1
    explanation: Unlike a forward index (doc -> words), an inverted index maps term -> sorted list of matching docIds for fast intersection and scoring.
  - prompt: What is the key advantage of Okapi BM25 over raw TF-IDF for ranking search results?
    options:
      - BM25 ignores rare terms completely
      - BM25 saturates term frequency (diminishing returns for repeated words) and normalizes by document length so long pages do not unfairly dominate
      - BM25 requires no inverted index
      - BM25 sorts results alphabetically
    correct: 1
    explanation: Raw TF grows linearly forever, letting keyword-stuffed or long documents win; BM25 applies saturation (`k1`) and length normalization (`b`).
  - prompt: Why are Elasticsearch and Lucene called "near real-time" (NRT) rather than strictly real-time for newly indexed documents?
    options:
      - Because Lucene only updates once per day
      - New writes land in an in-memory buffer and transaction log (translog) and only become searchable after a periodic refresh (default ~1 second) flushes an immutable segment to the OS page cache
      - Because inverted indexes cannot accept writes
      - Because DNS caches search queries
    correct: 1
    explanation: Refreshing every write into an immutable segment immediately would thrash disk and memory; batching into ~1 s refreshes makes search near real-time.
  - prompt: Why does deep pagination (`FROM 10000 SIZE 10`) become dangerously expensive on a 10-shard search cluster?
    options:
      - Shards refuse to sort more than 10 documents
      - Every shard must compute and send its top 10,010 `(docId, score)` entries (100,100 total) to the coordinator just to discard the first 10,000; `search_after` avoids this with a cursor
      - Deep pagination disables BM25
      - Each page requires rebuilding the inverted index
    correct: 1
    explanation: Distributed `from + size` scales linearly with shard count times page offset; cursor-based `search_after` keeps work O(size) per shard.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import InvertedIndexFlow from '#lib/diagrams/InvertedIndexFlow.svelte';
</script>

When a user types `"distributed consensus"` into a search bar, a standard database <Term id="index">index</Term> hits a wall: a B-tree sorts full strings from left to right, so finding a word buried in the middle of a paragraph forces a full table scan — and still cannot tell which result is most relevant. **Search engines** (Apache Lucene, Elasticsearch, OpenSearch, Solr) solve this with **inverted indexes**, linguistic text analysis, and **BM25** relevance ranking distributed across shards.

## What it is

An **inverted index** is the same idea as the index at the back of a textbook. Instead of scanning every page from front to back to find where "consensus" appears (a _forward index_: `docId -> words`), you flip the mapping so each normalized **term** points directly to a sorted **posting list** of every document ID that contains it. <Src id="ir-book" />

Each posting list entry stores more than just a document ID:

- **Term dictionary (FST):** A compressed in-memory Finite State Transducer mapping each unique term to the disk offset of its posting list.
- **Posting list:** Delta-encoded, sorted `docId` integers (e.g., `[12, 19, 45, 102]` stored as deltas `[12, 7, 26, 57]` compressed with bit-packing/FOR) plus skip pointers so the engine can jump forward during intersections.
- **Term frequency (`tf`):** How many times the term appears in that document (used for relevance scoring).
- **Positions & offsets:** Exact word positions (`pos: 4, 19`) needed for exact phrase queries like `"leader election"` or proximity searches (`"raft" NEAR/3 "quorum"`).

Because a B-tree indexes whole column values for exact matches and range scans (`price BETWEEN 10 AND 50`), it excels at structured lookups but fails at `LIKE '%consensus%'`, typo tolerance, synonyms, and relevance ranking. Inverted indexes trade write simplicity for millisecond full-text retrieval over billions of documents.

## How it works

### Text analysis: turning raw text into searchable tokens

Before a document enters the inverted index — and before a user's query is executed — text passes through an **analysis pipeline** (analyzer): <Src id="ir-book" />

1. **Character filters:** Strip HTML tags (`<b>Raft</b>` → `Raft`) or normalize unicode punctuation.
2. **Tokenizer:** Split text into individual tokens on whitespace and punctuation (`"Quick-start: Raft!"` → `["Quick", "start", "Raft"]`).
3. **Token filters:** Lowercase (`"Raft"` → `"raft"`), remove high-frequency stop words (`"the"`, `"of"` — though modern BM25 often keeps them because IDF naturally downweights them), apply **stemming** (`"running"`, `"runs"` → `"run"`), or expand synonyms (`"k8s"` → `"kubernetes"`).

A classic bug in search systems is **analyzer mismatch**: indexing with stemming enabled while querying with an unstemmed keyword analyzer. Unless the query pipeline produces tokens compatible with the indexed dictionary, valid documents silently disappear from results.

### Boolean intersection and skip lists

Suppose a user searches for `distributed AND consensus`. The engine looks up both posting lists in the term dictionary:

- `distribut` → `[3, 12, 41, 88, 105, 420]`
- `consensus` → `[12, 88, 99, 420]`

Because both lists are strictly sorted by `docId`, intersecting them takes linear time `O(|A| + |B|)` with a two-pointer merge — or even faster when one term is rare and the other is common! Using **skip pointers**, if `consensus` has 500 matches and `distribut` has 5,000,000 matches, the engine leaps through the giant posting list directly to each `docId` in the smaller list, skipping millions of irrelevant IDs in microseconds.

### Relevance ranking with Okapi BM25

Finding matching documents is only half the job; users only look at the first ten. Early search engines used **TF-IDF** (`term frequency × inverse document frequency`), rewarding words that appear often in a document (`TF`) and rarely across the corpus (`IDF`). However, raw TF-IDF has two flaws: repeating a word 100 times gives 100× the score (inviting keyword stuffing), and long 10,000-word documents accumulate far more hits than concise 200-word answers.

Modern Lucene and Elasticsearch default to **Okapi BM25**, which fixes both problems with two tunable parameters (`k1 ≈ 1.2`, `b ≈ 0.75`): <Src id="lucene-bm25" />

- **Term-frequency saturation (`k1`):** Seeing `"raft"` 3 times instead of 1 time boosts relevance sharply, but seeing it 50 times instead of 20 times adds almost nothing — the curve flattens asymptotically.
- **Document length normalization (`b`):** A document twice as long as the corpus average (`avgdl`) is penalized proportionally so concise, on-topic pages outrank sprawling transcripts.
- **Inverse document frequency (`IDF`):** Common words like `"system"` contribute little weight, while rare discriminating terms like `"fencing"` dominate the score.

<SocraticStep
label="Diagnose a relevance ranking surprise"
prompt="A team switches their product search from SQL `LIKE` to an inverted index using raw term count (`TF` only, without BM25 saturation or length normalization). Immediately, a 4,000-word spammy seller FAQ that repeats the word 'headphones' 45 times outranks the official 'Sony WH-1000XM5 Headphones' product page (80 words, mentions 'headphones' twice). Why does BM25 fix this?"
options={[
'BM25 applies term-frequency saturation (diminishing returns after the first few occurrences) and normalizes by document length relative to the corpus average',
'BM25 deletes any document longer than 500 words from the index',
'BM25 sorts all matching documents alphabetically by title'
]}
correct={0}
nudge="Compare two effects in the spammy FAQ: (1) repeating a word 45 times vs. 2 times, and (2) being 50× longer than a normal product page. Which two mathematical adjustments in BM25 counter both?"
devilsAdvocate={{
		prompt: 'Why do production e-commerce engines like Amazon or Shopify rarely rely on pure BM25 text score alone?',
		options: [
			'Because textual relevance ignores business and behavioral signals (sales velocity, click-through rate, in-stock status, recency, personalization), so production search combines BM25 retrieval with a second-stage learning-to-rank (LTR) or hybrid vector reranker',
			'Because BM25 cannot score more than 100 documents'
		],
		correct: 0,
		note: 'Two-stage retrieval (fast BM25 / vector candidate generation followed by ML reranking on top ~200 hits) is the industry standard.'
	}}
>

BM25 solves raw keyword-stuffing and length bias via **saturation** (`k1`) and **length normalization** (`b`), making it a strong default first-stage ranker. In production search (e-commerce, web search, docs), BM25 typically retrieves the top few hundred candidates in milliseconds, and a second-stage ranker combines BM25 with popularity, freshness, personalization, or dense semantic embeddings.

</SocraticStep>

### Immutable Lucene segments and near real-time (NRT) indexing

Updating a compressed inverted index in place on disk is prohibitively expensive because inserting one new document touches hundreds of distinct posting lists scattered across disk. Instead, Lucene uses an **immutable segment** architecture (conceptually similar to an LSM-tree): <Src id="elastic-nrt" />

1. **In-memory indexing buffer + translog:** Incoming writes append to a durable write-ahead log (**translog**) for crash recovery and build a mini inverted index in RAM.
2. **Refresh (~1 second default):** Periodically, the buffer is written as a new **immutable segment** into the OS filesystem page cache and opened for search — no expensive `fsync` is required yet because the translog guarantees durability. That ~1-second delay is why Elasticsearch is **near real-time (NRT)**, not strictly real-time.
3. **Deletes and updates:** Because segments are immutable, deleting a document sets a bit in a `.del` bitmap; updating a document marks the old version deleted and appends a brand-new document.
4. **Background segment merging:** Too many tiny segments slow down queries (every query must check every segment). A background thread merges small segments into larger ones, physically purging deleted documents and reclaiming disk space.

### Distributed scatter-gather: query-then-fetch

When a corpus grows beyond one machine (hundreds of GBs to terabytes), the index is split into primary <Term id="sharding">sharded</Term> partitions (each shard is a complete Apache Lucene instance), plus replicas for high availability and read throughput.

<InvertedIndexFlow />

Because documents are hashed to shards by `docId` (not by search term), a coordinator node cannot know which shards hold matching documents. Every search therefore runs a **two-phase scatter-gather (Query-then-Fetch)**:

1. **Query phase:** The coordinator fans out the query to one copy (primary or replica) of **every shard**. Each shard searches its local segments and returns a tiny priority queue of its top `from + size` `(docId, BM25 score)` pairs.
2. **Fetch phase:** The coordinator merges the shard queues into a global top `size` list, then fetches the full `_source` JSON documents _only_ for those winning `size` IDs from their owning shards.

<SocraticStep
label="Spot the distributed search bottleneck"
prompt="An engineer builds an infinite-scroll search UI backed by a 10-shard Elasticsearch index using `from: 10000, size: 10` to render page 1,001. During peak traffic, coordinator nodes run out of heap memory and p99 latency spikes past 8 seconds. Why?"
options={[
'Each of the 10 shards must sort and send 10,010 `(docId, score)` entries (100,100 entries total per request) to the coordinator, which merges them and discards 10,000; switching to cursor-based `search_after` fixes this',
'Elasticsearch does not allow more than 10 shards in a cluster',
'BM25 scores expire after page 100'
]}
correct={0}
nudge="A coordinator cannot tell which shard owns global rank #10,001 without seeing the top 10,010 scores from _every_ shard. Multiply 10 shards × 10,010 candidates per request."
>

Deep offset pagination (`from + size`) multiplies work by the number of shards because every shard must rank and ship `from + size` candidates to the coordinator. Production search APIs cap `from + size` (Elasticsearch defaults to `max_result_window = 10,000`) and use **`search_after`** (passing the sort values of the last seen hit as a cursor, plus a Point-in-Time snapshot) so every page only evaluates `size` hits per shard.

</SocraticStep>

## Worked example

You are sizing and querying a multi-tenant **SaaS documentation search cluster** holding **200 million documents** (average 2 KB raw JSON each = **400 GB raw corpus**).

**Step 1, size shards and RAM.** Inverted indexes, stored fields, and doc values typically compress to ~1.2× raw JSON size, giving roughly **480 GB** of primary index data. A widely used Lucene operational guideline keeps each shard between **20 GB and 50 GB** — large enough to amortize per-shard overhead, small enough to recover and rebalance quickly after a node crash.

<Checkpoint
	prompt="With 480 GB of primary index data and a target shard size of 40 GB per primary shard, how many primary shards should you allocate?"
	answer={12}
	unit="shards"
	tolerance={0.05}
	nudge="Divide total primary index size (480 GB) by the target size per shard (40 GB)."
	explanation="`480 GB / 40 GB = 12` primary shards. With 1 replica per primary for high availability and read throughput, the cluster holds 24 shard copies (960 GB total disk)."
/>

**Step 2, trace a query and check deep-pagination cost.** A user queries `"idempotency key"` requesting page 1 (`from = 0, size = 10`):

- **Query phase:** Coordinator fans out to 12 shards. Each shard returns 10 `(docId, score)` pairs → **120 lightweight entries** (~3 KB total over the network).
- **Fetch phase:** Coordinator picks the global top 10 and fetches only 10 documents (~20 KB total). Total p50 <Term id="latency">latency</Term> is ~18 ms.
- Now compare an unguarded crawler requesting `from = 5000, size = 20`: all 12 shards must each build and ship `5,020` scored entries = **60,240 entries** per single HTTP request! Replacing `from` with `search_after: [lastScore, lastDocId]` drops each shard's work right back to 20 entries.

**Step 3, avoid over-sharding and tail latency.** Because every search hits all 12 shards, the query waits for the **slowest 1 of 12** shards (<Term id="tail-latency">tail latency</Term> amplification). If you mistakenly created 200 tiny 2.4 GB shards instead of 12 shards, every query would fan out 200 ways, burning CPU on 200 priority queues and multiplying the odds of hitting a GC pause or segment merge on one shard. Conversely, if each tenant only searches _its own_ documents, routing by `tenant_id` (`?routing=tenant_42`) narrows every search from 12 shards down to **1 shard**, cutting cluster CPU by 12×!

## In the real world

- **Elasticsearch & OpenSearch (Apache Lucene).** The default full-text and log-analytics engine across industry. Each shard is an independent Lucene index with immutable segments, translog durability, BM25 scoring, and `search_after` + Point-in-Time cursors.
- **GitHub Blackbird (code search).** Standard word tokenizers fail on source code (`camelCase`, `foo::bar`, regex). GitHub built a custom Rust inverted index over **trigrams (3-character n-grams)** sharded by repository so regex and substring code searches across hundreds of millions of repositories finish in milliseconds.
- **Slack & LinkedIn search.** Slack routes workspace searches by `team_id` so a query only touches the shards belonging to that workspace instead of scattering across every customer. LinkedIn's Galene search engine uses early-terminated posting lists sorted by static quality score (recency/authority) so queries stop scanning once they have enough high-quality matches.
- **Hybrid lexical + vector search (RAG & e-commerce).** Pure BM25 misses semantic synonyms (`"cheap laptop"` vs. `"budget notebook"`), while pure vector search (HNSW) misses exact SKU codes (`"ERR_504_GATEWAY"`). Modern search stacks run **BM25 inverted index + HNSW vector search in parallel** and fuse the two ranked lists using **Reciprocal Rank Fusion (RRF)**.

## Trade-offs

- **Search relevance & speed vs. write amplification and NRT lag.** Maintaining inverted indexes and merging immutable segments consumes significant CPU and disk I/O compared to an append-only log, and newly written documents are invisible until the next refresh (~1 s). Never use Elasticsearch as your primary system of record; keep Postgres/DynamoDB as the source of truth and sync asynchronously (e.g., via CDC / outbox).
- **Shard count: too few vs. too many.** Too few giant shards (e.g. 200 GB each) make node recovery and rebalancing painfully slow and limit indexing parallelism; too many tiny shards waste JVM heap on per-segment metadata and inflate scatter-gather <Term id="tail-latency">tail latency</Term>. Aim for **20–50 GB per shard**.
- **Local IDF vs. global IDF (`dfs_query_then_fetch`).** By default, each shard computes BM25 `IDF` from its _own_ local document statistics. With large, evenly distributed shards, local IDF matches global IDF closely; on tiny indexes or skewed routed shards, scores can drift across shards unless you pay an extra round trip (`dfs_query_then_fetch`) to gather global term frequencies first.
- **Exact lexical search (BM25) vs. semantic vector search.** Inverted indexes give exact token/SKU/phrase matching with compact storage and predictable latency; dense vector indexes (HNSW) capture meaning across synonyms at higher RAM cost. Hybrid search combines both.

## Interview tips

- **Always separate the source of truth from the search index.** State clearly that primary writes go to Postgres/MySQL/DynamoDB, and a CDC stream (Debezium/Kafka) or outbox worker indexes documents into Elasticsearch asynchronously — accepting ~1–2 s NRT lag.
- **Explain Query-then-Fetch and `search_after`.** Walking through why shards return `(docId, score)` first and why `from + size` blows up on deep pagination immediately signals production search experience.
- **Mention custom routing (`routing=tenant_id` or `user_id`)** whenever search is scoped to a single workspace, store, or user — turning an `N`-shard scatter-gather into a `1`-shard lookup.
- **Bring up hybrid search (BM25 + vector + RRF)** when the prompt involves natural-language queries, recommendations, or semantic intent where exact keywords fall short.

**Common mistakes:**

- **Using `LIKE '%keyword%'` on Postgres for full-text search at scale** (or forgetting Postgres's built-in `tsvector` + GIN inverted index when the corpus is small enough to avoid standing up Elasticsearch!).
- **Treating Elasticsearch as the primary database** instead of a rebuildable derived index.
- **Creating hundreds of tiny shards** ("one index per user"), exhausting cluster state and JVM heap.
- **Exposing raw `from` / `offset` pagination** to public APIs or bots without capping depth or using `search_after`.

## Common follow-up questions

### When should I use Postgres `tsvector` + GIN instead of standing up Elasticsearch?

<FollowUpProbe>

If your dataset is modest (under a few million documents or tens of gigabytes), your queries are straightforward full-text + SQL filters, and you want transactional consistency without operating a second distributed cluster, Postgres `tsvector` with a **GIN (Generalized Inverted Index)** is dramatically simpler. Move to Elasticsearch/OpenSearch when you need horizontal sharding across terabytes, rich BM25 tuning, facets/aggregations at scale, fuzzy/phonetic analyzers, or dedicated search isolation so heavy queries cannot starve OLTP transactions.

</FollowUpProbe>

### How do search engines handle typos ("fuzzy search") and autocomplete prefix matching?

<FollowUpProbe>

For **typos (fuzzy search)**, Lucene builds a **Levenshtein automaton** over the in-memory FST term dictionary to find dictionary terms within edit distance 1 or 2 of the misspelled token — far faster than scanning every word. For **autocomplete / prefix search**, engines either index **edge n-grams** (`"redis"` → `"r"`, `"re"`, `"red"`, `"redi"`, `"redis"`) at write time so prefix lookups become O(1) exact posting-list hits, or use a dedicated completion FST/trie structure in RAM.

</FollowUpProbe>

### How do you keep a search index consistent with the primary database when writes or deletes happen?

<FollowUpProbe>

Avoid dual-writing directly from application code (`db.save(); es.index();`), because a crash between the two calls leaves the index permanently out of sync. Instead, use **Change Data Capture (CDC)** (such as Debezium tailing the database WAL into Kafka) or the **transactional outbox pattern** so every committed insert, update, or delete is reliably streamed to an indexer worker that applies idempotent upserts (`docId` + monotonic `version` number to ignore out-of-order stale events). Always keep a batch re-indexing pipeline ready for schema or analyzer changes.

</FollowUpProbe>

### Why can BM25 scores disagree slightly across shards, and when does it matter?

<FollowUpProbe>

Each shard calculates `IDF` using only the documents stored on that shard. When documents are randomly hashed across shards and each shard holds hundreds of thousands of docs, the Law of Large Numbers makes every shard's term distribution virtually identical, so local IDF works great. It breaks down on very small indexes (e.g., 50 docs across 5 shards) or when custom routing clusters a specific vocabulary onto one shard; in those cases, either use 1 shard or enable `dfs_query_then_fetch` to compute global IDF in a pre-phase.

</FollowUpProbe>

## Go deeper

- [Manning, Raghavan & Schütze: Introduction to Information Retrieval (Stanford)](https://nlp.stanford.edu/IR-book/): the classic free textbook covering inverted indexes, posting list compression, skip pointers, and BM25.
- [Elasticsearch Guide: Near Real-Time Search & Segment Merging](https://www.elastic.co/guide/en/elasticsearch/reference/current/near-real-time.html): clear breakdown of the in-memory buffer, translog, refresh interval, and immutable Lucene segments.
- [GitHub Engineering: The Technology Behind GitHub's New Code Search (Blackbird)](https://github.blog/engineering/architecture-optimization/the-technology-behind-githubs-new-code-search/): a great real-world deep dive into trigram inverted indexes and shard routing.

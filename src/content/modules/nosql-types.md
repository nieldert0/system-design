---
slug: nosql-types
title: NoSQL types
section: databases
upgraded: true
socratic: true
readFirst:
  - relational-and-acid
  - consistency-patterns
sources:
  - id: primer
    title: The System Design Primer, NoSQL
    url: https://github.com/donnemartin/system-design-primer#nosql
    license: CC BY 4.0
    use: reworded
  - id: ddia-models
    title: Martin Kleppmann, Designing Data-Intensive Applications — Data Models and Query Languages
    url: https://dataintensive.net/
    license: All rights reserved
    use: reworded
  - id: dynamo-paper
    title: DeCandia et al., Dynamo — Amazon's Highly Available Key-value Store
    url: https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf
    license: All rights reserved
    use: reworded
  - id: bigtable-paper
    title: Chang et al., Bigtable — A Distributed Storage System for Structured Data
    url: https://research.google/pubs/bigtable-a-distributed-storage-system-for-structured-data/
    license: All rights reserved
    use: reworded
quiz:
  - prompt: Compared with traditional ACID relational databases, what does the BASE model emphasize?
    options:
      - Strict serializable consistency at the cost of downtime during partitions
      - Basic availability, soft state, and eventual consistency — favoring availability and horizontal scale
      - Eliminating all replication across nodes
      - Storing all data in a single SQL table
    correct: 1
    explanation: BASE stands for Basically Available, Soft state, Eventual consistency, prioritizing availability and partition tolerance over immediate global consistency.
  - prompt: Which NoSQL family has the abstraction of a distributed hash table with O(1) lookups by key?
    options:
      - Graph database
      - Key-value store
      - Wide-column store
      - Document store
    correct: 1
    explanation: Key-value stores like Redis and DynamoDB excel at O(1) reads and writes when you know the primary key.
  - prompt: Which NoSQL family stores self-contained JSON/BSON aggregates and lets you query and index nested fields?
    options:
      - Key-value store
      - Document store
      - Wide-column store
      - Graph database
    correct: 1
    explanation: Document stores like MongoDB, CouchDB, and Firestore group an entity and its nested attributes into a single document.
  - prompt: Why do wide-column stores like Cassandra and ScyllaDB sustain far higher write throughput than traditional B-tree relational databases?
    options:
      - They skip writing data to disk
      - They use an LSM-tree write path (append to commit log + in-memory memtable, flushed sequentially as immutable SSTables) instead of random in-place B-tree page updates
      - They only run on one machine
      - They forbid partition keys
    correct: 1
    explanation: Turning random writes into sequential appends via an LSM-tree eliminates random disk seek bottlenecks on write-heavy workloads.
  - prompt: Why are graph databases like Neo4j much faster than SQL tables for 4-hop "friends of friends" or fraud-ring traversals?
    options:
      - They compress JSON into CSV
      - Index-free adjacency stores direct pointers between connected nodes, making each traversal hop O(1) instead of repeated O(log N) B-tree index joins
      - They disable durability
      - They keep all queries in the browser
    correct: 1
    explanation: Following direct adjacency pointers avoids multiplying join fanout across huge B-tree join tables.
  - prompt: In a document store like MongoDB, when should you reference another collection by ID instead of embedding an array inside the parent document?
    options:
      - When the child array is bounded and always read with the parent (like 5 order line items)
      - When the child array grows without bound (like 500,000 comments on a viral post) or is updated independently by many users
      - Never; you should always embed everything in one document
      - Always; embedding is deprecated in document stores
    correct: 1
    explanation: Embedding unbounded arrays hits document size limits (e.g., 16 MB in MongoDB) and causes severe write amplification on every append.
  - prompt: In most NoSQL databases, how do you model tables and handle relationships?
    options:
      - Normalize into 3rd Normal Form and rely on ad hoc multi-table joins at query time
      - Design schemas around known query access patterns, denormalize data for fast reads, and handle any remaining joins in application code
      - Store every entity in a single global key
      - Rely on the CDN to execute joins
    correct: 1
    explanation: Query-first modeling and denormalization let NoSQL stores serve reads in a single partition lookup at the cost of maintaining duplicated data on writes.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import NoSqlShapes from '#lib/diagrams/NoSqlShapes.svelte';
</script>

"NoSQL" is not one kind of database — it is an umbrella term for **four completely different data models**: key-value, document, wide-column, and graph. Each gives up some of SQL's ad hoc join flexibility so it can be dramatically faster, simpler, or more horizontally scalable for one specific access pattern.

## What it is

**<Term id="nosql">NoSQL</Term>** databases store data outside the rigid row-and-table relational model, choosing one of four specialized shapes: **key-value stores**, **document stores**, **wide-column stores**, or **graph databases**. <Src id="primer" /> Instead of normalizing data into third normal form and joining tables dynamically at read time, NoSQL systems flip the workflow: **you design your data model around your exact read queries**, <Term id="denormalization">denormalize</Term> data so a read hits one key or one partition, and handle any cross-entity joins in application code. <Src id="ddia-models" />

Historically, NoSQL systems were contrasted with <Term id="acid">ACID</Term> relational databases using the **<Term id="base">BASE</Term>** model, which leans toward availability (<Term id="ap">AP</Term>) over strict consistency (<Term id="cp">CP</Term>) during network partitions: <Src id="primer" />

- **Basically available:** Every non-failing node continues answering requests, even if some replicas are unreachable.
- **Soft state:** Internal state may keep evolving in the background (through asynchronous <Term id="replication">replication</Term>, anti-entropy repair, or read repair) without new client input.
- **<Term id="eventual-consistency">Eventual consistency</Term>:** Once writes stop, all replicas converge to the same value — typically within milliseconds.

That binary "SQL = ACID, NoSQL = BASE" divide has softened in modern production systems: DynamoDB and MongoDB now offer optional multi-item ACID transactions and <Term id="strong-consistency">strong consistency</Term>, while PostgreSQL offers `JSONB` columns with GIN indexes. Still, each database's underlying storage engine dictates what it excels at — and where it falls apart.

## How it works

### 1. Key-value stores (abstraction: distributed hash table)

A **key-value store** maps an opaque key to an opaque value blob (`GET(key)`, `PUT(key, value)`, `DELETE(key)`), delivering **O(1)** point lookups in sub-millisecond to single-digit-millisecond time. <Src id="primer" /> Keys are distributed across nodes via <Term id="consistent-hashing">consistent hashing</Term> so the cluster scales out horizontally with almost no cross-node coordination. <Src id="dynamo-paper" />

- **What it shines at:** Session tokens, user preferences, shopping carts, rate-limit counters, feature flags, and in-memory <Term id="cache">cache</Term> layers (Redis, Memcached, Amazon DynamoDB, etcd).
- **What it gives up:** Because values are opaque (or lightly structured), you cannot run ad hoc queries like "find all users in Paris aged 25–34" without maintaining your own secondary lookup keys in application code.

### 2. Document stores (abstraction: key-value store with queryable JSON/BSON values)

A **document store** keeps an entire business aggregate — such as a product listing with specs, variants, and tags — inside one self-contained JSON or BSON document. <Src id="primer" /> Unlike a plain key-value store, the engine understands the internal structure of the document, letting you query and create secondary indexes on nested fields (e.g., `specs.battery_mah > 4000`). <Src id="ddia-models" />

- **What it shines at:** Catalogs, content management systems, user profiles, and event payloads whose attributes vary from item to item (**schema-on-read** — new fields don't require `ALTER TABLE` migrations). Examples: MongoDB, CouchDB, Firestore.
- **Locality advantage:** Fetching a single document reads one contiguous object from disk instead of joining five normalized SQL tables.
- **What it gives up:** Multi-document joins (`$lookup`) and multi-document transactions across shards are slower and more fragile than single-node relational joins.

### 3. Wide-column stores (abstraction: nested sorted map)

A **wide-column store** (also called a column-family store) organizes data as a sparse, multi-dimensional sorted map: `partition_key -> clustering_key -> (column_name, value, timestamp)`. <Src id="primer" /> <Src id="bigtable-paper" /> The **partition key** determines _which server_ holds the row (via consistent hashing), and the **clustering key** determines the _physical sort order on disk_ within that partition.

Under the hood, wide-column stores like Apache Cassandra, ScyllaDB, HBase, and Google Bigtable use **LSM-trees** (Log-Structured Merge-trees) rather than in-place B-trees: every write appends sequentially to a commit log and an in-memory **memtable**, which periodically flushes sequentially to disk as immutable **SSTables**. Because sequential disk appends avoid random disk seeks, a wide-column cluster absorbs **hundreds of thousands to millions of writes per second** across commodity nodes with linear <Term id="scalability">scalability</Term>.

- **What it shines at:** Time-series telemetry, chat message history, activity feeds, IoT sensor logs, and write-heavy append workloads queried by `(partition_key, time_range)`.
- **What it gives up:** You **must** query by the partition key. Querying on an unindexed column triggers a cluster-wide scatter-gather scan (`ALLOW FILTERING` in Cassandra), which destroys <Term id="tail-latency">tail latency</Term>. Supporting a new query pattern typically means creating a second denormalized table and writing to both.

### 4. Graph databases (abstraction: nodes and typed directed edges)

A **graph database** stores entities as **nodes** (vertices) and relationships as first-class **edges** (arcs), both carrying key-value properties. <Src id="primer" /> Its superpower is **index-free adjacency**: each node physically stores direct pointers to its connected neighbors. <Src id="ddia-models" />

In a relational database, a 4-hop query ("find users within 4 degrees of a known fraudster who share a device or bank account") performs four self-joins on a massive edge table, paying repeated O(log N) B-tree index lookups that explode as fanout grows. With index-free adjacency, each hop follows a direct pointer in **O(1)** time — making traversal cost proportional only to the _size of the local neighborhood visited_, not the total size of the database.

- **What it shines at:** Social networks, recommendation engines, fraud-ring detection, identity resolution, and permission/dependency graphs (Neo4j, Amazon Neptune, JanusGraph).
- **What it gives up:** Graph databases are notoriously difficult to <Term id="sharding">shard</Term> cleanly across many machines (almost any partition cuts across edges, turning fast local pointer hops into slow network RPCs) and are poor fits for bulk tabular analytics.

<NoSqlShapes />

### Designing partition keys in wide-column stores

<SocraticStep
	label="Design a Cassandra partition key for chat history"
	prompt="You are storing 50 billion chat messages in Cassandra / ScyllaDB. Your main read query is: 'Fetch the latest 50 messages in `channel_id = 918`.' Active channels receive millions of messages over several years. Which `PRIMARY KEY` design avoids both scatter-gather reads AND unbounded multi-gigabyte partitions?"
	options={[
		'`PRIMARY KEY ((channel_id, bucket_month), message_id)` with `CLUSTERING ORDER BY (message_id DESC)`',
		'`PRIMARY KEY (message_id)`',
		'`PRIMARY KEY (channel_id, message_id)` with no time bucket'
	]}
	correct={0}
	nudge="With `PRIMARY KEY (message_id)`, messages for channel 918 scatter across every node in the cluster. With `PRIMARY KEY (channel_id, message_id)`, all 5 years of messages for a busy channel pile into ONE giant partition that grows forever. How do you keep each partition bounded while still reading a channel's newest messages from a single node?"
	devilsAdvocate={{
		prompt: 'What happens if a channel only had 10 messages this month and the user asks for the latest 50 messages?',
		options: [
			'The application reads 10 rows from the current month’s bucket, sees fewer than 50, and issues one fast follow-up query to `(channel_id, previous_month)` — a tiny price to keep every partition safely under ~100 MB',
			'Cassandra automatically joins all 12 months in memory'
		],
		correct: 0,
		note: 'Composite partition keys `(entity_id, time_bucket)` bound partition size while preserving single-node sequential range reads.'
	}}
>

Grouping by `(channel_id, bucket_month)` puts all messages for one channel in a given month on **one partition**, physically sorted by `message_id DESC` (using time-ordered Snowflake/TimeUUID IDs). Reading the latest 50 messages is a single sequential slice on one node, while monthly bucketing prevents any busy channel from growing into a multi-gigabyte "wide partition" that causes compaction stalls and OOM crashes. <Src id="bigtable-paper" />

</SocraticStep>

### Embedding vs. referencing in document stores

<SocraticStep
	label="Embed or reference in a document store?"
	prompt="You are building an e-commerce + social app on MongoDB (16 MB max document size). You have two relationships: (A) an `Order` with 3–10 `line_items`, and (B) a viral `Post` that can accumulate 500,000 `comments`. How should you model both?"
	options={[
		'Embed `line_items` inside the `Order` document (bounded, always read together), and store `comments` in a separate `comments` collection referencing `post_id` (unbounded, paginated)',
		'Embed both `line_items` and all 500,000 `comments` inside their parent documents for maximum read speed',
		'Put `line_items` in a separate collection and embed all 500,000 `comments` inside `Post`'
	]}
	correct={0}
	nudge="Ask two questions: (1) Is the child list strictly bounded in size? (2) Is it always fetched and updated together with the parent? What happens to a single 16 MB document when 500,000 users append comments concurrently?"
	devilsAdvocate={{
		prompt: 'Suppose you embed `shipping_address` inside `Order` AND also store it on `User`. If the user later moves to a new city and edits their `User` profile, should historical `Order` documents update?',
		options: [
			'No — an order is a point-in-time snapshot, so embedding `shipping_address` inside `Order` is actually a feature, not a consistency bug',
			'Yes — every historical receipt should rewrite its shipping address'
		],
		correct: 0,
		note: 'Embedding shines for bounded 1-to-few aggregates and point-in-time snapshots; referencing shines for unbounded 1-to-many or many-to-many relationships.'
	}}
>

In document stores, **embed** when the child data is bounded, owned by the parent, and read together (like order line items or a point-in-time address snapshot). **Reference** by ID when the child list is unbounded (comments, followers), updated independently by many writers, or shared across many parents. <Src id="ddia-models" />

</SocraticStep>

## Worked example

You are designing the storage layer for a real-time team messaging platform (like Discord or Slack) with **50 million daily active users**. At peak load, users send **200,000 messages per second**, and each message record (IDs, sender, timestamp, UTF-8 body, metadata) averages **500 bytes**.

**Step 1, size the write throughput.** Before picking a database, calculate the raw incoming write bandwidth at peak.

<Checkpoint
	prompt="At 200,000 messages/second with an average message size of 500 bytes, how many megabytes per second (MB/s) of raw message data arrive at peak?"
	answer={100}
	unit="MB/s"
	tolerance={0.05}
	nudge="Multiply `200,000 messages/s × 500 bytes` to get bytes/s, then divide by `1,000,000` (1 MB) to get MB/s."
	explanation="`200,000 × 500 = 100,000,000 bytes/s = 100 MB/s` of raw writes — roughly `8.64 TB/day` (or `~26 TB/day` with 3x replication)!"
/>

**Step 2, match each access pattern to the right store (polyglot persistence).** One database will not serve every requirement cleanly:

- **Message history (`200,000 writes/s`, `~8.6 TB/day`, queried by `(channel_id, latest 50)`):** A **wide-column store** (Cassandra or ScyllaDB) with `PRIMARY KEY ((channel_id, bucket_10d), message_id)` and `CLUSTERING ORDER BY (message_id DESC)`. Its LSM-tree absorbs 100 MB/s of sequential appends across a horizontally sharded ring, and reading a channel's latest 50 messages is a single-partition range slice.
- **Online presence, typing indicators, and unread counts (`1M+ ops/s`, tiny ephemeral state):** An in-memory **key-value store** (Redis Cluster) with TTLs and atomic `HINCRBY` counters.
- **Billing, workspaces, and role permissions (low write volume, strict <Term id="acid">ACID</Term> integrity, complex relational queries):** Stay on **PostgreSQL**! Never abandon relational SQL for the parts of your system that genuinely need foreign keys and multi-row transactions.

**Step 3, handle what you gave up.** Because Cassandra cannot run ad hoc full-text search across all channels (`WHERE body LIKE '%budget%'`), message writes are asynchronously streamed (via Kafka) into a dedicated **search engine** (Elasticsearch / OpenSearch) to power full-text search without touching the write-optimized message store.

## In the real world

- **Discord (MongoDB -> Cassandra -> ScyllaDB):** Discord originally stored messages in MongoDB, migrated to Cassandra when trillions of messages outgrew a single replica set's RAM and write capacity, and later migrated from Cassandra to **ScyllaDB** (a C++ Cassandra-compatible wide-column store) to eliminate JVM garbage-collection <Term id="tail-latency">tail-latency</Term> pauses and add request coalescing for hot channels.
- **Amazon DynamoDB:** Born from Amazon's 2007 Dynamo paper <Src id="dynamo-paper" />, DynamoDB blends key-value and wide-column concepts (`Partition Key` + optional `Sort Key`). On Prime Day, DynamoDB routinely serves **100+ million requests per second** with single-digit millisecond p99 latency because every query targets a known partition key.
- **Fraud detection and social graphs (Neo4j, LinkedIn Liquid):** Payment processors and social networks maintain graph stores alongside relational ledgers so they can traverse 3–6 hops of shared credit cards, IP addresses, and device fingerprints in milliseconds to block coordinated fraud rings before checkout completes.
- **PostgreSQL + `JSONB`:** Many startups reach for MongoDB for "schema flexibility," only to discover two years later that they need joins and transactions. Postgres `JSONB` with GIN indexes gives you document-style flexibility inside an ACID relational engine — making SQL the safer default until you hit a genuine horizontal write-scale or multi-hop graph bottleneck.

## Trade-offs

| Family      | Core abstraction         | Excels at                                   | Struggles with                                | Real-world examples             |
| ----------- | ------------------------ | ------------------------------------------- | --------------------------------------------- | ------------------------------- |
| Key-value   | Distributed hash table   | O(1) lookups by key, sub-ms caching, TTLs   | Queries by non-key attributes, range joins    | Redis, Memcached, DynamoDB      |
| Document    | Queryable JSON/BSON tree | Flexible nested aggregates, schema-on-read  | Cross-document joins, unbounded nested arrays | MongoDB, CouchDB, Firestore     |
| Wide-column | Nested sorted map (LSM)  | Massive write throughput, time-range slices | Ad hoc filters (`ALLOW FILTERING`), updates   | Cassandra, ScyllaDB, Bigtable   |
| Graph       | Nodes + direct edge ptrs | Deep multi-hop traversals (friends, fraud)  | Horizontal sharding, bulk tabular analytics   | Neo4j, Amazon Neptune           |

- **Query flexibility vs. horizontal write scale:** SQL lets you invent new `JOIN` and `GROUP BY` queries next quarter without migrating data. NoSQL trades that ad hoc flexibility for predictable single-partition latency at massive scale — meaning new query patterns often require building a new denormalized table and backfilling it.
- **Read speed vs. write amplification (denormalization):** Duplicating a user's display name into 500 posts makes reading a feed one lookup, but renaming that user triggers 500 background updates and brief inconsistency.
- **Polyglot persistence vs. operational complexity:** Running Postgres + Redis + Cassandra + Elasticsearch + Neo4j gives each workload an ideal engine, but every extra database adds another on-call failure mode, backup pipeline, and data-sync lag. Add a specialized NoSQL store only when the access pattern genuinely demands it.

## Interview tips

- **Never just say "I'll use NoSQL."** Always name the exact **family**, a concrete **engine**, and the **primary key / access pattern**: e.g., *"A wide-column store like Cassandra/ScyllaDB keyed by `((channel_id, bucket_10d), message_id)` to absorb 200k writes/s and serve recent-message slices in one partition read."*
- **Default to relational SQL unless you can justify leaving it:** Show maturity by saying *"Billing and user accounts stay in Postgres for ACID; only the 200k/s append-only message history moves to a wide-column store."*
- **Call out partition-key pitfalls:** Proactively mention **hot partitions** (celebrity keys) and **unbounded partitions** (solved with time bucketing or write salting).
- **Explain how you handle what you gave up:** If you pick a wide-column or key-value store, state how you handle secondary search (async CDC to Elasticsearch), cross-entity joins (in application code or precomputed views), and eventual consistency (read-your-own-writes or UI tolerance).

**Common mistakes:**

- **Choosing Cassandra or DynamoDB for ad hoc reporting** with arbitrary `WHERE` filters across unindexed columns.
- **Picking a low-cardinality partition key** (like `status` or `country`), funneling 80% of cluster traffic onto one hot shard.
- **Embedding unbounded arrays** (comments, audit logs, followers) inside a single MongoDB document.
- **Assuming NoSQL means "no schema"** — NoSQL still has a schema, it is just enforced in application code and tightly coupled to your query patterns.

## Common follow-up questions

### Why do wide-column stores like Cassandra handle massive write throughput much better than traditional B-tree relational databases?

<FollowUpProbe>

Traditional relational databases update **B+ tree** pages in place on disk, which turns high-concurrency random inserts into random disk I/O and page splits. Wide-column stores (Cassandra, ScyllaDB, HBase, Bigtable) use **LSM-trees**: incoming writes simply append sequentially to an on-disk commit log and insert into an in-memory **memtable**, which is later flushed sequentially to immutable **SSTables** and merged in the background (compaction). Combined with leaderless consistent-hashing partitioning across dozens of nodes, write throughput scales nearly linearly as you add machines.

</FollowUpProbe>

### What is a "hot partition" in DynamoDB or Cassandra, and how do you fix it?

<FollowUpProbe>

A **hot partition** happens when a skewed partition key sends a disproportionate share of reads or writes to a single node/shard (for example, partitioning tweets by `author_id` when a celebrity with 50M followers posts, or partitioning by `date` so all of today's writes hit one node). You fix write hot partitions with **key salting / write sharding** (appending a random suffix `0..K-1`, e.g., `channel_id#3`, and scattering writes across `K` partitions, then merging `K` partitions on read) and fix read hot partitions by placing an in-memory **cache** (Redis/DAX) or **request coalescing** in front of the hot key.

</FollowUpProbe>

### When should you embed data inside a document vs. reference it by ID in a document store like MongoDB?

<FollowUpProbe>

**Embed** when the child relationship is strictly **bounded** (one-to-few, like 3–10 line items on an order), always read together with the parent, or represents a point-in-time snapshot that should not mutate later. **Reference** by ID into a separate collection when the child list is **unbounded** (comments on a viral post, IoT readings), updated concurrently by many users, or shared across many parents — avoiding the 16 MB document cap and rewrite amplification.

</FollowUpProbe>

### Why shouldn't you default to NoSQL for a new greenfield application?

<FollowUpProbe>

Early-stage products change their query patterns constantly. Relational databases (like PostgreSQL) let you normalize data once, preserve strong ACID invariants, and answer brand-new queries later simply by adding an index — plus `JSONB` already covers semi-structured attributes. Adopting a NoSQL store too early locks you into query-specific denormalized tables, shifts join and consistency complexity into application code, and adds operational overhead long before you ever hit a single-node SQL scaling wall.

</FollowUpProbe>

## Go deeper

- [Martin Kleppmann: Designing Data-Intensive Applications (Chapter 2, Data Models and Query Languages)](https://dataintensive.net/): the definitive comparison of relational, document, and graph data models, plus when locality and denormalization win.
- [DeCandia et al.: Dynamo — Amazon's Highly Available Key-value Store (SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf): the foundational paper behind consistent hashing, sloppy quorums, and modern key-value / wide-column systems.
- [Discord Engineering: How Discord Stores Trillions of Messages](https://discord.com/blog/how-discord-stores-trillions-of-messages): real-world case study walking through MongoDB -> Cassandra -> ScyllaDB, partition bucketing, and hot-partition coalescing.

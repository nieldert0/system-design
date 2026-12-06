---
slug: sql-vs-nosql
title: SQL vs NoSQL
section: databases
upgraded: true
socratic: true
readFirst:
  - relational-and-acid
  - nosql-types
sources:
  - id: primer
    title: The System Design Primer, SQL or NoSQL
    url: https://github.com/donnemartin/system-design-primer#sql-or-nosql
    license: CC BY 4.0
    use: copied
quiz:
  - prompt: Which is a reason to pick SQL?
    options:
      - Storing petabytes of clickstream logs
      - Relational data that needs complex joins and transactions
      - Dynamic schema
      - Very high IOPS on simple keys
    correct: 1
    explanation: Joins, transactions and a strict schema are SQL's strengths.
  - prompt: Which is a reason to pick NoSQL?
    options:
      - Need for complex joins
      - Semi-structured data with a flexible schema at very high scale
      - Strict schema
      - Transactions across many tables
    correct: 1
    explanation: NoSQL suits flexible schemas and very data-intensive workloads.
  - prompt: Which data does the primer call well-suited for NoSQL?
    options:
      - Bank ledgers
      - Rapid ingest of clickstream and log data
      - Payroll
      - Tax records
    correct: 1
    explanation: Also leaderboards, shopping carts, hot tables and lookup tables.
  - prompt: An e-commerce site needs orders and payments to be exact. What is a sound default?
    options:
      - A graph database
      - A relational database for orders and payments
      - Only a cache
      - A key-value store with no persistence
    correct: 1
    explanation: Money needs transactions, which relational databases give you.
  - prompt: Can one system use both SQL and NoSQL?
    options:
      - No, you must choose one
      - Yes; pick per data type, e.g. SQL for orders and a key-value store for sessions
      - Only in microservices
      - Only on AWS
    correct: 1
    explanation: Using several stores, each for what it is best at, is common.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
</script>

Choosing between SQL and <Term id="nosql">NoSQL</Term> is not about which database is "modern" — it is about matching the **data shape**, **query flexibility**, **consistency guarantees**, and **write scale** to the right tool. SQL is the safe default; NoSQL earns its place when a specific constraint demands it.

## What it is

The choice is not about which database is universally better, but which fits the access patterns of your data. A **relational (SQL)** database gives you strict schemas, foreign keys, ad-hoc joins, and multi-row <Term id="acid">ACID</Term> transactions. A **NoSQL** store (key-value, document, wide-column, or graph) relaxes some of those guarantees — usually cross-entity joins or multi-partition transactions — to deliver horizontal write scaling out of the box, predictable single-key latency, or schema flexibility. <Src id="primer" />

Modern engineering rarely chooses one database for an entire company; most production systems use **polyglot persistence** — picking the right store per data domain (for example, PostgreSQL for orders and billing, Redis for sessions, Cassandra or DynamoDB for high-volume event streams).

## How it works

### When SQL wins

Reasons to pick **SQL** (PostgreSQL, MySQL): <Src id="primer" />

- **Structured, relational data** where entities reference each other (`users`, `orders`, `payments`, `inventory`) and constraints (`UNIQUE`, `FOREIGN KEY`, `CHECK`) protect correctness.
- **Multi-row ACID transactions** — transferring money, reserving scarce inventory, or enforcing unique usernames where partial failure would corrupt business invariants.
- **Unpredictable or evolving query patterns** — normalized tables plus secondary <Term id="index">indexes</Term> let you run ad-hoc `JOIN`, `GROUP BY`, and filter queries without redesigning your entire schema every time product asks for a new view.
- **Mature tooling and clear scaling path** — vertical scaling, read replicas, connection pooling, federation, and JSONB columns carry a relational database far further than most teams expect (easily tens of thousands of QPS and multi-terabyte datasets).

### When NoSQL wins

Reasons to pick **NoSQL** (DynamoDB, Cassandra, MongoDB, Redis): <Src id="primer" />

- **Massive write <Term id="throughput">throughput</Term> and multi-TB/PB scale** — built-in automatic partitioning and LSM-tree storage engines ingest hundreds of thousands of writes/s (clickstreams, telemetry, IoT metrics, chat messages) without manual sharding.
- **Known, fixed access patterns by key** — if 99% of lookups are by primary key (`user_id`, `short_key`, `(channel_id, timestamp)`), a key-value or wide-column store delivers single-digit-millisecond reads at any scale.
- **Truly heterogeneous / semi-structured payloads** — product catalogues where a shirt has `size/color` and a laptop has `cpu/ram/ports`, though note PostgreSQL's `JSONB` with GIN indexes now covers many moderate-scale document use cases too.

Sample data well-suited for NoSQL: <Src id="primer" />

- Rapid ingest of clickstream, audit, and telemetry logs
- Real-time leaderboards, counters, and rate-limit buckets (Redis)
- Temporary session state and mergeable shopping carts
- High-volume lookup tables and messaging histories

>

"NoSQL because it scales" is one of the most common interview red flags. Relational databases scale vertically, with read replicas, and with sharding to huge workloads. Reach for NoSQL when a **concrete requirement** — massive write ingest, fixed key-access at multi-TB scale, specialized data structures (Redis sorted sets), or truly dynamic documents — justifies giving up relational joins and ad-hoc querying.

### Modeling differences: Normalize first vs. Query-first

In **SQL**, you model your _entities_ cleanly (3rd normal form) and add indexes for queries later. That gives you strong data integrity — a user's email address lives in one place, foreign keys prevent orphaned orders, and new product features can query across tables without backfilling data. In **NoSQL** (especially DynamoDB and Cassandra), you **model around your exact queries upfront**: you pre-join and duplicate data into partition-key + sort-key tables (`PK = user_id, SK = created_at`) so every read is a single partition lookup. Adding a brand-new query pattern later often means building a new Global Secondary Index (GSI) or backfilling a brand-new denormalized table across billions of rows.

## Worked example

You are architecting an online marketplace with **5 million DAU** and four distinct datasets:

1. **Orders & Payments:** 1,000 writes/s peak, 500 GB/year, strict inventory deduction and double-entry accounting.
2. **Product Catalogue:** 2 million products with wildly varying attributes (shoes vs. electronics), 15,000 reads/s, 50 writes/s.
3. **User Sessions & Rate Limits:** 80,000 ops/s, ephemeral data with 30-minute TTLs.
4. **Clickstream & Search Telemetry:** 150,000 events/s, 200 bytes/event, append-only, retained for 90 days.

<Checkpoint
	prompt="Estimate raw daily storage for Dataset #4 (Clickstream): 150,000 events/s × 100,000 s/day × 200 bytes/event. Roughly how many TB per day is that?"
	answer={3}
	unit="TB/day"
	tolerance={0.2}
	nudge="Multiply 1.5 × 10^5 × 10^5 = 1.5 × 10^10 events/day. Multiply by 200 bytes = 3 × 10^12 bytes. How many TB is 3 × 10^12 bytes?"
	explanation="3 × 10^12 bytes = 3 TB/day (270 TB over 90 days raw!) — immediately ruling out a relational database and pointing straight to Kafka + object storage / columnar analytics (or Cassandra)."
/>

Now map each dataset to the simplest store that fits:

- **Orders & Payments → PostgreSQL** (primary + semi-sync standby + read replicas). 1,000 writes/s and 500 GB/year fit easily on one primary, and ACID transactions prevent overselling and payment bugs.
- **Product Catalogue → PostgreSQL with `JSONB` (or MongoDB) + Redis cache.** Only 2 million items (~4 GB total) and 50 writes/s — keeping it in Postgres `JSONB` avoids operating a separate document cluster while still supporting flexible attributes and fast reads via cache!
- **Sessions & Rate Limits → Redis.** In-memory key-value with native TTL expiry handles 80,000 ops/s on 1–2 nodes effortlessly.
- **Clickstream Telemetry → Kafka → S3 / ClickHouse (or Cassandra).** 150,000 writes/s and 270 TB/90 days require horizontally partitioned, append-only storage.

Notice how **disciplined minimalism** saved the team from running 4 different databases when 2–3 cover everything cleanly.

## In the real world

- **PostgreSQL `JSONB` blurring the line.** Because Postgres supports indexed binary JSON (`JSONB` with GIN indexes), many teams keep semi-structured fields right inside Postgres instead of adding MongoDB — getting flexible schemas _and_ ACID transactions in one store.
- **Amazon DynamoDB (Single-Table Design).** DynamoDB delivers predictable single-digit-millisecond latency at virtually unlimited scale by partitioning every item on a partition key and supporting ACID transactions across up to 100 items (`TransactWriteItems`), while still requiring upfront query-driven schema design.
- **Discord's migration from MongoDB → Cassandra → ScyllaDB.** Discord moved trillions of chat messages off MongoDB once working-set RAM ran out, then moved from Cassandra to ScyllaDB (C++ rewrite of Cassandra) to eliminate JVM garbage-collection tail spikes — a textbook example of picking wide-column NoSQL for massive, fixed-key `(channel_id, message_id)` write/read scale.
- **Distributed SQL (CockroachDB, Google Spanner, TiDB).** Modern NewSQL engines combine SQL + distributed ACID transactions + automatic sharding using Raft/Paxos — trading higher cross-node write latency for relational semantics at multi-node scale.

## Trade-offs

| Dimension            | SQL (Relational)                              | NoSQL (KV / Document / Wide-Column)                 |
| -------------------- | --------------------------------------------- | --------------------------------------------------- |
| **Schema**           | Strict, enforced on write                     | Flexible, often enforced in app code                |
| **Queries**          | Ad-hoc joins, aggregations, flexible indexes  | Fixed, query-first access patterns by partition key |
| **Transactions**     | Full multi-row ACID out of the box            | Usually single-item/partition (limited multi-item)  |
| **Write scaling**    | Vertical + federation + manual/proxy sharding | Built-in horizontal partitioning across nodes       |
| **Operational cost** | Low for 1 primary + replicas                  | Extra operational burden if added alongside SQL     |

- **Polyglot persistence vs. operational sprawl.** Every additional database technology adds backups, monitoring, upgrades, on-call expertise, and cross-store consistency work — only introduce a second store when one clear bottleneck justifies it.

## Interview tips

- **Default to SQL** unless a clear number or data shape breaks it — then state _which_ NoSQL family (key-value, wide-column, document, graph) and _why_ (never just say "NoSQL").
- **Split by dataset:** _"Orders and balances in Postgres for ACID; sessions in Redis for sub-ms TTL lookups; 150k/s clickstream in Kafka + S3/ClickHouse."_
- Mention **PostgreSQL `JSONB`** when asked about semi-structured attributes at moderate scale, and **Distributed SQL (Spanner / CockroachDB)** when asked about global ACID at massive scale.

**Common mistakes:**

- **Saying "NoSQL because it scales"** without quantifying writes/s or TB, or without naming _which_ NoSQL model.
- **Claiming NoSQL never has transactions** (DynamoDB and MongoDB support bounded transactions) or **claiming SQL cannot scale** (Instagram, Slack, and Shopify run massive sharded Postgres/MySQL fleets).
- **Adding 4 different databases for a simple CRUD app**, creating unnecessary operational complexity and dual-write consistency bugs.

## Common follow-up questions

### Why not just use Distributed SQL (like Spanner or CockroachDB) for everything?

<FollowUpProbe>

Distributed SQL gives you SQL + ACID + automatic horizontal sharding, which is compelling at global scale, but every write must run consensus (Paxos/Raft) across replicas — adding network round-trip latency and higher compute/licensing cost compared to a single-region Postgres primary. For workloads that fit on one primary + replicas, standard Postgres is faster, cheaper, and simpler.

</FollowUpProbe>

### If you store orders in Postgres and clickstream/search in a NoSQL/search store, how do you keep them in sync without dual-write bugs?

<FollowUpProbe>

Never write directly to Postgres AND a second store inside the same HTTP handler (if the second write fails, the two stores silently diverge). Instead, use the **Transactional Outbox** pattern or **Change Data Capture (CDC)** (like Debezium tailing Postgres's WAL) to stream committed changes through Kafka into the secondary store reliably.

</FollowUpProbe>

### When is a document database (like MongoDB) actually better than PostgreSQL with `JSONB`?

<FollowUpProbe>

When your data is naturally hierarchical/self-contained documents with **frequent partial nested updates**, no cross-collection joins, and you need **built-in horizontal sharding** across many shards without operating Citus or manual Postgres sharding. If your dataset fits comfortably on one Postgres server and still joins with relational tables, Postgres + `JSONB` saves running an extra database.

</FollowUpProbe>

### How do you decide between a wide-column store (Cassandra) and a key-value store (DynamoDB)?

<FollowUpProbe>

Both partition by key and scale writes horizontally. **DynamoDB** is a fully managed AWS service great for predictable single-key/composite-key lookups with zero cluster ops and optional strongly consistent reads. **Cassandra / ScyllaDB** excels for ultra-high-throughput, append-heavy time-series or messaging workloads (`(channel_id, timestamp)` range scans) where you want multi-cloud portability, tunable quorums, and full control over hardware cost at petabyte scale.

</FollowUpProbe>

## Go deeper

- [The System Design Primer: SQL or NoSQL](https://github.com/donnemartin/system-design-primer#sql-or-nosql): concise checklist of SQL vs. NoSQL workloads and strengths.
- [Martin Kleppmann, Designing Data-Intensive Applications — Chapter 2: Data Models and Query Languages](https://dataintensive.net/): deep comparison of relational, document, and graph models.
- [Discord Engineering: How Discord Stores Trillions of Messages](https://discord.com/blog/how-discord-stores-trillions-of-messages): a real-world case study of migrating from MongoDB to Cassandra to ScyllaDB as access patterns evolved.

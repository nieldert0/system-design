---
slug: federation-sharding-denormalization
title: Federation, sharding and denormalization
section: databases
upgraded: true
socratic: true
readFirst:
  - replication
sources:
  - id: primer
    title: The System Design Primer, Federation, Sharding and Denormalization
    url: https://github.com/donnemartin/system-design-primer#federation
    license: CC BY 4.0
    use: copied
quiz:
  - prompt: What is federation?
    options:
      - Copying the whole database to many servers
      - Splitting databases by function, such as users, products and forums
      - Splitting one table's rows across servers
      - Duplicating data to avoid joins
    correct: 1
    explanation: Also called functional partitioning.
  - prompt: What is sharding?
    options:
      - Splitting databases by function
      - Distributing data so each database manages only a subset of it
      - Adding read replicas
      - Caching queries
    correct: 1
    explanation: For example, users A–M on one shard and N–Z on another.
  - prompt: A few power users make one shard much busier than others. What is this called?
    options:
      - Replication lag
      - A hot spot from lopsided data distribution
      - Denormalization
      - A partition
    correct: 1
    explanation: Rebalancing helps; consistent hashing reduces how much data moves.
  - prompt: What does denormalization trade?
    options:
      - Read speed for write speed
      - Some write performance and duplication for faster reads without joins
      - Consistency for availability
      - Disk for CPU
    correct: 1
    explanation: Redundant copies avoid expensive joins.
  - prompt: Why is denormalization attractive in most systems?
    options:
      - Reads can heavily outnumber writes, 100 to 1 or even 1000 to 1
      - Writes outnumber reads
      - Joins are free
      - It saves disk space
    correct: 0
    explanation: Paying a little on writes to save a lot on reads usually wins.
  - prompt: What becomes harder after sharding?
    options:
      - Single-key lookups
      - Joins and transactions across shards
      - Adding indexes
      - Reading one row
    correct: 1
    explanation: Data you need together might live on different shards.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import FederationSplit from '#lib/diagrams/FederationSplit.svelte';
	import ShardRoutingFlow from '#lib/diagrams/ShardRoutingFlow.svelte';
</script>

When caching, vertical scaling, and read replicas are no longer enough — because **writes** or **dataset size** outgrow one primary database — you split the database: by domain (**federation**), by rows (**sharding**), or duplicate read data to avoid expensive cross-node joins (**denormalization**).

## What it is

- **Federation (functional partitioning)** splits a monolithic database by business domain. Instead of one database holding everything, you run separate databases for **users**, **products**, and **orders**. <Src id="primer" />
- **<Term id="sharding">Sharding</Term> (horizontal partitioning)** splits a single large table across multiple database instances so each shard holds only a subset of the rows (for example, splitting 500 million users across 8 shards). <Src id="primer" />
- **<Term id="denormalization">Denormalization</Term>** stores redundant copies of frequently read fields in multiple tables to avoid expensive joins at read time, trading extra write work and storage for faster reads. <Src id="primer" />

## How it works

### Federation (split by domain first)

**Federation** splits traffic and storage across independent primaries without touching individual table rows. Each database gets less read and write traffic, smaller indexes that stay hot in RAM (higher <Term id="cache">cache</Term> locality), and less <Term id="replication">replication</Term> lag. Because there is no single central primary serializing writes across unrelated features, write <Term id="throughput">throughput</Term> rises immediately. <Src id="primer" />

<FederationSplit />

Federation hits its limit when **one single table** (like `messages`, `orders`, or `events`) grows too large or takes too many writes for one machine — that is when you shard.

### Sharding and choosing the shard key

**Sharding** distributes rows of one table across N independent primaries (each shard still has its own replicas for high availability). Smaller per-shard B-tree indexes fit in RAM, queries scan fewer rows, and losing one shard only affects `1/N` of users instead of 100%. <Src id="primer" />

<ShardRoutingFlow />

The single most important decision in sharding is the **shard key** (and partitioning strategy):

- **Hash sharding (`hash(key) % N` or <Term id="consistent-hashing">consistent hashing</Term>):** Spreads writes evenly across shards, preventing sequential hot shards, but range queries (`WHERE created_at BETWEEN ...`) must scatter-gather across every shard.
- **Range sharding (e.g. `A–M` / `N–Z`, or by date):** Makes range scans fast on one shard, but often creates severe hot spots (all new writes hammer today's date shard).
- **Directory / lookup-table sharding:** A separate routing service maps each tenant/key to a shard ID — ultra-flexible for moving giant tenants to dedicated shards, at the cost of an extra lookup hop (cached heavily) and keeping the directory highly available.

>

A good shard key has **high cardinality**, **even write spread**, and aligns with your **dominant query pattern** so 95%+ of queries hit a **single shard** without scatter-gather. When celebrity/power-user skew appears anyway, isolate giant tenants via a lookup directory or append a bounded random suffix (`key#0..N`) to spread writes.

### Denormalization (avoiding cross-shard joins)

Once tables live on different databases (federation) or different shards, a SQL `JOIN` across machines becomes painfully slow or impossible. **Denormalization** duplicates small, rarely changing fields (for example, copying `author_username` onto each `post` row, or maintaining a precomputed `comment_count` or materialized view) so a read finishes in **one single-shard lookup**. Because reads often outnumber writes 100:1 or 1,000:1, paying a tiny extra cost on writes to eliminate joins on reads is usually a massive win. <Src id="primer" />

## Worked example

A social commerce database holds `users` (50 GB), `products` (80 GB), and `orders` (4 TB, growing 1 TB/year, taking **8,000 writes/s** at peak). One primary DB caps at **3,000 writes/s** and 2 TB of comfortable working storage.

**Step 1, federate first.** Split `users` and `products` onto their own small databases. They fit easily on single primaries with read replicas and never need sharding.

**Step 2, shard `orders`.** `orders` alone needs 8,000 writes/s and 4 TB+ storage — exceeding one primary. Target ~50% utilisation per shard (~1,500 writes/s per shard) plus growth headroom:

<Checkpoint
	prompt="If `orders` takes 8,000 writes/s at peak and each shard safely handles 1,500 writes/s (50% headroom), what is the minimum number of shards needed (round up to the nearest power of 2 if you prefer, or exact minimum)?"
	answer={6}
	unit="shards"
	tolerance={0.35}
	nudge="Divide 8,000 writes/s by 1,500 writes/s per shard and round up."
	explanation="8,000 / 1,500 = 5.33 -> at least 6 shards (teams usually pick 8 shards to give clean power-of-2 headroom and ~500 GB per shard)."
/>

**Step 3, pick the shard key and denormalize.** Shard `orders` by `hash(user_id)` across **8 logical shards** (or 1,024 virtual shards mapped onto 8 physical hosts so future rebalancing moves logical shards without rehashing every row). Each shard still runs with its own semi-synchronous standby in a second availability zone plus a read replica, so losing a single physical database host never takes out an eighth of your customers. Application servers hold a lightweight, cached shard-routing map (or talk through a shard-aware proxy like Vitess or Citus) that hashes `user_id` to a logical shard and opens a pooled connection to that shard's primary or replica. Because `products` lives on a separate federated DB, store a snapshot of `product_title` and `unit_price_cents` directly on each `order_items` row (denormalization!). That eliminates cross-database joins _and_ preserves historical receipt accuracy even if a product's price changes later.

**Step 4, plan for future growth.** When `orders` doubles to 16,000 writes/s two years later, the team provisions 8 new physical database hosts, replicates half of the 1,024 logical shards onto the new hosts asynchronously, waits for replication lag to reach zero, briefly pauses writes on each migrating logical shard for a few milliseconds to drain in-flight transactions, and flips the routing map. No full-table rehash, no downtime window, and zero changes to application query logic.

## In the real world

- **Instagram's logical shards (PostgreSQL).** Instagram created **thousands of logical PostgreSQL schemas** ("virtual shards") mapped onto a smaller pool of physical DB servers. When a server fills up, they move whole logical shards to a new physical machine without re-sharding keys across the whole table.
- **Vitess (YouTube / PlanetScale / Slack).** Vitess sits as a proxy in front of MySQL shards, routing queries transparently by keyspace/Vindex, managing online resharding (`VReplication`) with near-zero downtime, and protecting MySQL with connection pooling.
- **Citus (PostgreSQL).** Extends Postgres into a distributed sharded cluster where co-located tables (like `organizations`, `users`, and `orders` all sharded by `org_id`) can still execute fast local SQL joins and ACID transactions on a single shard.
- **Slack's workspace sharding.** Slack shards workspaces across Vitess/MySQL by `team_id`; when giant enterprise workspaces outgrew one shard, they migrated to finer-grained channel/grid partitioning.

## Trade-offs

- **Federation:** Cleanest first step; keeps joins inside each domain. Fails when a single table outgrows one machine, and breaks cross-domain foreign keys/joins. <Src id="primer" />
- **Sharding:** Scales writes and storage nearly horizontally, and isolates shard outages. Introduces **cross-shard joins**, **distributed transactions**, **rebalancing pain** (mitigated by virtual shards / consistent hashing), and **hot-shard skew**. <Src id="primer" />
- **Denormalization:** Cuts read latency dramatically on 100:1 read-heavy workloads and removes cross-shard joins, at the cost of duplicated storage, heavier writes, and keeping copies in sync (or accepting eventual consistency on copied fields like display names). <Src id="primer" />

## Interview tips

- **Shard last:** Walk through the escalation ladder explicitly — indexes/query tuning → caching → read replicas → federation → sharding — and state the exact number (writes/s or TB) that forced sharding.
- **Justify your shard key out loud:** Name its cardinality, write distribution, and why the primary read query hits **1 shard** (not scatter-gather).
- **Name virtual shards / consistent hashing** for resharding, and **key salting / tenant isolation** for celebrity hot shards.
- **Pair sharding with denormalization** to explain how you avoid cross-shard joins cleanly.

**Common mistakes:**

- **Sharding on day one** when the dataset is 180 GB and takes 40 writes/s.
- **Picking a monotonic/date shard key** (`created_at`), concentrating 100% of writes on one hot shard.
- **Assuming `AUTO_INCREMENT` IDs still work globally across shards** — switch to Snowflake/UUIDv7 or shard-prefixed ID ranges.
- **Forgetting each shard still needs its own replicas** for high availability.

## Common follow-up questions

### How do you add more shards later without massive downtime (resharding)?

<FollowUpProbe>

Avoid raw `hash(key) % N` mapped directly to physical servers, because changing `N` moves almost every row. Instead, use **consistent hashing** or **virtual shards** (e.g. 1,024 logical shards mapped onto 8 physical servers via a routing table). To scale from 8 to 16 servers, stream half the logical shards to the new hosts asynchronously, catch up replication, pause writes briefly (or dual-write/cutover via Vitess `VReplication`), and flip the routing table.

</FollowUpProbe>

### How do you query by a non-shard-key column (secondary lookup) in a sharded database?

<FollowUpProbe>

You have two options: (1) **Scatter-gather** — query all N shards in parallel and merge results (simple for rare admin queries, terrible for high-QPS paths because tail latency degrades with N); or (2) **Global secondary index / lookup table** — maintain a separate sharded mapping table (e.g. `email -> user_id`, sharded by `email`) updated asynchronously or via an outbox so reads take 2 fast single-shard hops instead of hitting every shard.

</FollowUpProbe>

### How do you keep denormalized copies in sync when a user changes their username?

<FollowUpProbe>

Accept brief eventual consistency: update the source-of-truth `users` table first, emit a `UserRenamed` event to a message queue (or CDC from the DB log), and have background workers update denormalized copies in batches. For historical records like order receipts (`unit_price_cents`), you actually _don't_ want updates to overwrite past rows — denormalization acts as an intentional snapshot!

</FollowUpProbe>

### What breaks when you need an ACID transaction touching rows on two different shards?

<FollowUpProbe>

Single-shard transactions stay fast and atomic, but cross-shard transactions require either **Two-Phase Commit (2PC)** (slow, locks rows across shards, blocks if coordinator dies) or an asynchronous **Saga pattern** with compensating actions. The best design avoids cross-shard transactions altogether by **co-locating** related tables on the same shard key (e.g. sharding both `users` and `orders` by `user_id`).

</FollowUpProbe>

## Go deeper

- [The System Design Primer: Federation, Sharding, and Denormalization](https://github.com/donnemartin/system-design-primer#federation): foundational overview of all three database scaling techniques.
- [Instagram Engineering: Sharding & IDs at Instagram](https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c): how Instagram used thousands of logical PostgreSQL shards to scale smoothly without rehashing.
- [Vitess Documentation: Sharding & VReplication](https://vitess.io/docs/concepts/shard/): how production MySQL fleets automate routing and online resharding.

---
slug: replication
title: Replication
section: databases
upgraded: true
socratic: true
readFirst:
  - relational-and-acid
  - availability-patterns
sources:
  - id: primer
    title: The System Design Primer, Master-slave and master-master replication
    url: https://github.com/donnemartin/system-design-primer#master-slave-replication
    license: CC BY 4.0
    use: reworded
quiz:
  - prompt: In primary-replica replication, which node handles writes?
    options:
      - Every replica
      - Only the primary
      - The load balancer
      - None; writes are cached
    correct: 1
    explanation: The primary serves reads and writes and copies writes to replicas, which serve only reads.
  - prompt: The primary goes offline in a primary-replica setup. What happens until a replica is promoted?
    options:
      - The system stops entirely
      - It can keep running in read-only mode
      - Replicas accept writes automatically
      - Data is deleted
    correct: 1
    explanation: Replicas keep serving reads; writes wait for a new primary.
  - prompt: What is a downside of primary-primary (multi-primary) replication?
    options:
      - Reads are impossible
      - Write conflicts must be resolved, and you either loosen consistency or add write latency
      - It needs no load balancer
      - Only one node can fail
    correct: 1
    explanation: Two writable nodes can accept conflicting writes.
  - prompt: What is replication lag?
    options:
      - The time to promote a replica
      - The delay before a write on the primary shows up on replicas
      - The time to boot a server
      - DNS propagation
    correct: 1
    explanation: Reads from a lagging replica can return stale data.
  - prompt: Why can adding many replicas hurt?
    options:
      - It cannot
      - More replicas to replicate to leads to greater replication lag, and heavy writes bog replicas down
      - Replicas cannot serve reads
      - It lowers availability
    correct: 1
    explanation: Every write is replayed on every replica.
  - prompt: How can data be lost with asynchronous replication?
    options:
      - It cannot
      - The primary fails before newly written data reaches the replicas
      - Replicas delete data
      - Reads overwrite writes
    correct: 1
    explanation: Writes acknowledged but not yet replicated die with the primary.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import PromoteReplicaFlow from '#lib/diagrams/PromoteReplicaFlow.svelte';
	import AsyncReplicaFlow from '#lib/diagrams/AsyncReplicaFlow.svelte';
</script>

Replication keeps copies of the same database on several machines so you can scale read throughput, serve users closer to their region, and survive losing a database host without losing your service.

## What it is

**<Term id="replication">Replication</Term>** copies every write from one database node to others. There are two main layouts (this site uses **primary/replica**; older docs, including the Primer, call it master/slave): <Src id="primer" />

- **Primary-replica (single-leader):** one primary accepts all writes and ships its write-ahead log (WAL) to one or more read-only replicas.
- **Primary-primary (multi-leader):** two or more primaries accept writes independently (often one per geographic region) and synchronize changes asynchronously or synchronously.
- **Leaderless (Dynamo-style):** any node can accept writes and reads using quorum rules (`R + W > N`), covered in [Consistency patterns](/modules/consistency-patterns).

## How it works

### Primary-replica replication and failover

The primary serves reads and writes, streaming its commit log (WAL in PostgreSQL, binlog in MySQL) to one or more replicas, which replay those changes and serve read-only queries. Under the hood, databases replicate in one of three log formats: **statement-based** (replays SQL text, which breaks on non-deterministic functions like `NOW()` or `RAND()`), **row-based** (ships exact changed row bytes, safe and deterministic), or **physical WAL-block shipping** (copies exact byte-level page changes, as in PostgreSQL streaming replication). Replicas can also replicate to further replicas in a cascading tree so the primary only streams to a few immediate followers rather than spending network bandwidth feeding twenty replicas directly. If the primary goes offline, replicas can keep serving reads while a <Term id="failover">failover</Term> orchestrator promotes the most up-to-date replica to primary and repoints application writes. <Src id="primer" />

When bringing a brand-new replica online without locking the primary, the database takes a consistent base snapshot (such as `pg_basebackup`), records the exact WAL log sequence number (LSN) at the moment the snapshot started, copies the snapshot over the network, and then streams and replays every WAL record generated since that LSN until the new replica catches up. Only once lag drops near zero does the load balancer or proxy add the new replica to the live read pool.

<PromoteReplicaFlow />

### Synchronous, semi-synchronous, and asynchronous replication

- **Asynchronous replication (default in most DBs):** The primary commits locally and immediately acknowledges the client; replicas catch up milliseconds later. Writes are fast and resilient to a dead replica, but **recent committed writes are lost** if the primary dies before shipping them, and readers can observe **replication lag**.
- **Synchronous replication:** The primary waits for replicas to persist the write before acknowledging the client. Zero data loss on failover, but every write pays the slowest replica's latency — and if a synchronous replica goes down, writes stall completely.
- **Semi-synchronous replication (the production sweet spot):** Wait for **at least one** synchronous standby (usually in another availability zone in the same region, ~1–2 ms away) while remaining replicas stay asynchronous. You get zero data loss on single-node crash without stalling on every read replica.

<AsyncReplicaFlow />

>

Asynchronous replication introduces two classic read anomalies: **read-your-writes violations** (you save a change and immediately see the old value) and **non-monotonic reads** (refreshing jumps backwards in time when you land on a slower replica). Both are solved cleanly at the application/proxy layer by routing a user's reads to the primary briefly after a write (or tracking the database's log sequence number / LSN watermark) and sticking a user to one replica.

### Primary-primary (multi-primary) replication

In primary-primary replication, multiple nodes accept reads and writes and replicate changes to each other. If one region goes down, the surviving region keeps taking both reads and writes. However, because two primaries can modify the same row concurrently, you must build **conflict resolution** (last-write-wins, custom merge rules, or CRDTs) or pay cross-region synchronous coordination latency — which breaks simple <Term id="acid">ACID</Term> semantics. <Src id="primer" /> Teams avoid multi-primary inside a single region and reach for it only when multi-region active-active writes are a hard product requirement.

## Worked example

An e-commerce database handles **6,000 reads/s** and **500 writes/s**. One Postgres primary comfortably handles **2,500 QPS** total, so it is saturated.

**Step 1, add read replicas.** Because writes are small (500/s) and reads dominate 12:1, adding **3 read replicas** spreads the 6,000 reads/s cleanly — about **2,000 reads/s per replica** plus 500 replayed writes/s = 2,500 QPS each (leaving the primary with just 500 writes/s + ~300 read-your-writes queries).

**Step 2, watch write replay overhead.** Notice a critical limit: **every replica must replay all 500 writes/s**. If writes grow 5× to 2,500 writes/s, adding 10 more read replicas does _not_ help the primary or the replicas — every single replica now spends 100% of its capacity just replaying writes!

<Checkpoint
	prompt="Suppose each Postgres node can execute 2,500 total operations/s (reads + writes). Writes are 500/s, and every replica must replay all 500 writes/s. How many reads/s can EACH replica serve before hitting 2,500 ops/s?"
	answer={2000}
	unit="reads/s"
	tolerance={0.05}
	nudge="Subtract the 500 replayed writes/s from the 2,500 ops/s node ceiling."
	explanation="2,500 - 500 = 2,000 reads/s per replica. This shows why read replicas scale reads well when writes are low, but stop helping once writes dominate."
/>

**Step 3, design safe failover (zero split-brain).** The team configures **1 synchronous standby** in AZ-B (`synchronous_commit = on`) for zero-data-loss failover (RPO = 0) and **2 asynchronous read replicas** for read traffic. Automated failover uses an external consensus store (like Patroni + etcd) with a **fencing lease**: if the old primary freezes in a GC pause and wakes up later, its lease has expired and it refuses writes so two primaries can never diverge (**split-brain**).

**Step 4, remember backups are NOT replication.** Replication copies _every_ committed statement — including an accidental `DROP TABLE` or a buggy `DELETE` missing its `WHERE` clause — straight onto every replica in milliseconds. To recover from human or software errors rather than hardware failure, pair replication with continuous WAL archiving to durable object storage (like S3) and automated daily snapshots for **Point-in-Time Recovery (PITR)**, so you can restore the database to the exact second before a bad deploy ran.

## In the real world

- **Amazon Aurora (storage-level replication).** Instead of shipping full database pages or SQL statements over the network to every replica, Aurora writes redo log records to a distributed, 6-way replicated storage layer across 3 AZs. Up to 15 read replicas share that exact same storage volume with typically **<10–20 ms** replication lag and sub-minute failover.
- **PostgreSQL + Patroni.** Self-hosted Postgres teams run streaming WAL replication with **Patroni** backed by **etcd/Consul** for leader election and fencing, plus **PgBouncer** or **HAProxy** to route writes to the current leader and reads to replicas.
- **MySQL Group Replication & InnoDB Cluster.** Uses a Paxos-like consensus layer so a majority quorum agrees on transaction order before commit, preventing split-brain and supporting automatic failover.
- **GitHub's Orchestrator.** MySQL topologies at scale use tools like Orchestrator to inspect replication trees, promote the most up-to-date replica safely, and prevent promoting a lagging host.

## Trade-offs

- **Primary-replica vs. Primary-primary.** Primary-replica keeps single-node ACID transactions and zero write conflicts, at the cost of a brief write pause during primary failover. Primary-primary enables multi-region local writes, at the cost of write conflicts and complex reconciliation. <Src id="primer" />
- **Sync vs. Async.** Sync guarantees zero lost commits (RPO = 0) at the cost of higher write latency and coupling primary availability to the standby. Async keeps writes fast and decoupled, at the cost of replication lag and possible data loss on primary crash.
- **Write replay ceiling.** Every write is replayed on every replica, so heavy write workloads bog replicas down and increase replication lag; adding more replicas makes fan-out worse rather than scaling writes. <Src id="primer" />
- **Hardware & operational complexity.** Monitoring lag, automating safe failover without split-brain, and routing read-your-writes add real operational surface area. <Src id="primer" />

## Interview tips

- For read-heavy workloads, **caching + read replicas** is the first database scale-out step — before sharding.
- Always address **replication lag** explicitly: name **read-your-writes** (route a user to primary briefly after their own write, or check LSN) and **monotonic reads** (stick a user to one replica).
- Describe **failover** concretely: health checks + consensus lease (preventing split-brain) → promote synchronous standby → repoint write proxy/connection pool.
- Clarify that **replication scales reads and availability, NOT write throughput** — when writes saturate one primary, move to [federation or sharding](/modules/federation-sharding-denormalization).

**Common mistakes:**

- **Claiming read replicas scale write throughput.** Every replica replays every write; writes still bottleneck on the single primary.
- **Forgetting split-brain during failover.** Promoting a replica without fencing the old primary lets both accept writes and corrupts data.
- **Reaching for multi-primary inside a single region** when single-primary + semi-sync standby is simpler and conflict-free.

## Common follow-up questions

### What is split-brain during failover, and how do you prevent it?

<FollowUpProbe>

Split-brain happens when a network partition or long pause tricks the failover monitor into promoting Replica B to primary while Old Primary A is still alive and accepting writes. Both nodes diverge with conflicting transactions. Prevent it with **consensus-backed leader leases** (etcd/ZooKeeper/Patroni) and **STONITH / fencing tokens** so the old primary steps down or is rejected by storage the instant its lease expires.

</FollowUpProbe>

### How do you guarantee read-your-writes without routing ALL reads to the primary?

<FollowUpProbe>

Track either (1) a short **timestamp/cookie window** (e.g. for 5 seconds after User X writes, route only User X's reads to the primary), or (2) a **log sequence number (LSN / GTID)**: the write returns the committed LSN, and subsequent reads ask a replica to wait until it has replayed at least that LSN (or fall back to primary if lag exceeds a threshold).

</FollowUpProbe>

### Why can replication lag spike suddenly even when traffic looks steady?

<FollowUpProbe>

Common culprits include a single huge transaction or bulk `UPDATE`/`DELETE` (replayed sequentially on replicas), an online schema migration (`ALTER TABLE`), or a heavy analytics query running on a replica that saturates its disk I/O and starves WAL replay. Isolating analytics onto a dedicated replica prevents it from hurting user-facing read replicas.

</FollowUpProbe>

### How does semi-synchronous replication avoid stalling writes when a standby crashes?

<FollowUpProbe>

With 1 synchronous standby + 1 or more async replicas, if the synchronous standby crashes, the orchestrator (or DB engine) either promotes one of the healthy async replicas to become the new synchronous standby or temporarily degrades to async after a bounded timeout so writes do not hang indefinitely — trading a brief durability window for availability.

</FollowUpProbe>

## Go deeper

- [Martin Kleppmann, Designing Data-Intensive Applications — Chapter 5: Replication](https://dataintensive.net/): the definitive treatment of leader-based, multi-leader, and leaderless replication plus read-your-writes and monotonic reads.
- [PostgreSQL Documentation: High Availability, Load Balancing, and Replication](https://www.postgresql.org/docs/current/high-availability.html): streaming WAL replication, synchronous_commit modes, and failover mechanics.
- [Amazon Aurora Architecture (SIGMOD 2017)](https://assets.amazon.science/dc/2b/4ef2b89649f9a393d37d3e042f4e/amazon-aurora-design-considerations-for-high-throughput-cloud-native-relational-databases.pdf): how decoupling redo-log storage cuts replica lag to milliseconds.

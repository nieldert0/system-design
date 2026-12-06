---
slug: relational-and-acid
title: Relational databases, ACID and isolation levels
section: databases
upgraded: true
socratic: true
readFirst:
  - consistency-patterns
sources:
  - id: primer
    title: The System Design Primer, Relational database management system (RDBMS)
    url: https://github.com/donnemartin/system-design-primer#relational-database-management-system-rdbms
    license: CC BY 4.0
    use: reworded
  - id: wiki-iso
    title: Wikipedia, Isolation (database systems)
    url: https://en.wikipedia.org/wiki/Isolation_(database_systems)
    license: CC BY-SA 4.0
    use: reworded
  - id: pg-mvcc
    title: PostgreSQL Documentation, Concurrency Control
    url: https://www.postgresql.org/docs/current/mvcc.html
    license: PostgreSQL License
    use: reworded
  - id: berenson-iso
    title: Hal Berenson et al., A Critique of ANSI SQL Isolation Levels
    url: https://www.microsoft.com/en-us/research/publication/a-critique-of-ansi-sql-isolation-levels/
    license: All rights reserved
    use: reworded
quiz:
  - prompt: A bank transfer debits Account A and the server loses power before crediting Account B. Which ACID property ensures Account A's debit is undone on restart?
    options:
      - Durability
      - Atomicity
      - Isolation
      - Availability
    correct: 1
    explanation: Atomicity makes every transaction all-or-nothing; on restart, the database uses its write-ahead log to undo any uncommitted changes.
  - prompt: How does ACID Consistency differ from CAP Consistency?
    options:
      - They are identical terms for replication lag
      - ACID consistency means application invariants and schema constraints hold before and after a transaction; CAP consistency means every read sees the latest committed write across nodes
      - ACID consistency only applies to NoSQL stores
      - CAP consistency enforces foreign-key constraints
    correct: 1
    explanation: Same English word, two completely different ideas — ACID C is about data invariants (constraints, balances), while CAP C is about linearizability across replicas.
  - prompt: How does Multi-Version Concurrency Control (MVCC) let readers and writers run concurrently without blocking each other?
    options:
      - It disables transactions for reads
      - It keeps multiple timestamped/versioned copies of modified rows so readers see a consistent snapshot while writers create new row versions
      - It copies the entire database into RAM for every query
      - It forces all queries onto a single thread
    correct: 1
    explanation: Under MVCC, writers append new row versions instead of overwriting in place, so readers can read an older consistent snapshot without acquiring read locks that block writers.
  - prompt: Two concurrent transactions under Read Committed both read `stock = 10`, compute `9` in application code, and run `UPDATE items SET stock = 9`. What anomaly occurred and how do you fix it?
    options:
      - Dirty read; fix by adding an index
      - Lost update; fix with an atomic SQL update (`SET stock = stock - 1 WHERE stock >= 1`), `SELECT ... FOR UPDATE`, or optimistic concurrency control (`WHERE version = ?`)
      - Phantom read; fix by switching to Read Uncommitted
      - Write skew; fix by disabling WAL
    correct: 1
    explanation: Read Committed does not prevent read-modify-write lost updates; use atomic SQL expressions, row locking (`FOR UPDATE`), or compare-and-swap versioning.
  - prompt: Under Snapshot Isolation (PostgreSQL's Repeatable Read), Alice and Bob both read that 2 doctors are on call (minimum required is 1) and each updates their own separate row to `on_call = false`. Both commit, leaving 0 doctors on call. What is this anomaly called?
    options:
      - Dirty write
      - Non-repeatable read
      - Write skew
      - Lost update
    correct: 2
    explanation: Write skew occurs when two transactions read an overlapping premise and write disjoint rows, breaking a cross-row invariant; Snapshot Isolation misses it because no single row has a write-write conflict.
  - prompt: Why do most production applications run at Read Committed instead of setting every transaction to Serializable?
    options:
      - Serializable is not supported by PostgreSQL or MySQL
      - Serializable adds lock waits or serialization aborts (`SQLSTATE 40001`) that require client retry loops and lower throughput under contention, so teams keep Read Committed by default and apply stricter isolation or explicit locking only on sensitive paths
      - Read Committed is strictly safer than Serializable
      - Serializable disables write-ahead logging
    correct: 1
    explanation: Stricter isolation trades throughput and retry complexity for stronger anomaly prevention; most workloads combine Read Committed with targeted atomic updates, `FOR UPDATE`, or per-transaction Serializable.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import RollbackFlow from '#lib/diagrams/RollbackFlow.svelte';
	import LostUpdateFlow from '#lib/diagrams/LostUpdateFlow.svelte';
</script>

A relational database organizes data into structured tables with schemas, constraints, and joins, and lets you modify multiple rows together safely even while thousands of clients read and write at the same time. **ACID** is the contract that defines what "safe" means, and **isolation levels** are the dial that trades strictness for concurrency.

## What it is

A relational database management system (**RDBMS**) stores data in tables (relations) made of typed columns and rows, linked by primary and foreign keys and queried with SQL. <Src id="primer" /> Because schemas, uniqueness checks, foreign keys, and multi-row transactions are enforced inside the engine rather than scattered across application code, relational databases remain the default choice for core business data such as accounts, orders, inventory, and permissions.

**<Term id="acid">ACID</Term>** is the four-part guarantee that relational database <Term id="transaction">transactions</Term> provide: <Src id="primer" />

- **Atomicity (all or nothing):** A transaction either commits every statement inside it or rolls back every change as if it never ran. If the database crashes halfway through a money transfer, the partial debit is undone on recovery.
- **Consistency (valid state to valid state):** Every committed transaction preserves all declared invariants — `NOT NULL`, `UNIQUE`, `CHECK`, foreign-key constraints, and application-level rules such as "money is neither created nor destroyed." Note that **ACID Consistency is completely different from CAP Consistency**: ACID C is about data invariants on a single logical database, whereas CAP C (<Term id="strong-consistency">strong consistency</Term>) is about whether reads across distributed replicas see the latest write.
- **Isolation (concurrent safety):** Concurrent transactions should behave as if they ran one after another without interfering with one another's intermediate state. In practice, full isolation is expensive, so databases expose tunable **isolation levels** that allow specific anomalies in exchange for higher <Term id="throughput">throughput</Term>. <Src id="wiki-iso" />
- **Durability (survives crashes):** Once the database acknowledges `COMMIT` to the client, the committed changes survive power loss, OS crashes, and process restarts — typically because the engine flushed them to non-volatile storage via a **write-ahead log (WAL)** before replying.

## How it works

### Transactions, the write-ahead log (WAL), and crash recovery

A <Term id="transaction">transaction</Term> wraps a sequence of reads and writes between `BEGIN` and either `COMMIT` (make permanent) or `ROLLBACK` (discard all changes). Updating B-tree data pages scattered across disk on every commit would require slow random I/O and would leave half-written pages if power failed mid-write.

Instead, every production RDBMS uses **Write-Ahead Logging (WAL)**:

1. Before a modified data page is flushed to disk, the engine appends a compact sequential record describing the change (both the new value for **redo** and the old value or undo pointer for **undo**) to an append-only log file.
2. On `COMMIT`, the database appends a commit record and calls `fsync()` on the WAL file so the bytes are physically durable on SSD/NVMe. Because WAL writes are sequential, `fsync` is orders of magnitude faster than scattering random page writes, and engines batch concurrent commits into a single `fsync` (**group commit**).
3. Dirty data pages stay in the in-memory buffer pool and are flushed lazily to disk in the background during periodic **checkpoints**.
4. If the server crashes and restarts, recovery replays the WAL from the last checkpoint: any transaction with a `COMMIT` record is **redone** (durability), and any transaction without a `COMMIT` record is **undone** (atomicity).

<RollbackFlow />

### Multi-Version Concurrency Control (MVCC)

Early databases implemented isolation with **Two-Phase Locking (2PL)**: readers took shared locks and writers took exclusive locks, which meant a long-running analytics `SELECT` blocked incoming `UPDATE`s, and writers blocked readers.

Modern relational engines — including PostgreSQL, MySQL InnoDB, and Oracle — avoid reader-writer blocking with **Multi-Version Concurrency Control (MVCC)**. <Src id="pg-mvcc" /> Instead of overwriting a row in place, an `UPDATE` writes a **new version** of the row tagged with the creating transaction's ID (`xmin` in PostgreSQL) and marks the old version as superseded (`xmax`). When a transaction reads, it sees a **snapshot** of all row versions committed before its snapshot point and ignores uncommitted or newer versions.

The result is a huge concurrency win: **readers never block writers, and writers never block readers**. Only **write-write** conflicts on the same row still require row-level locks. The cost is background garbage collection — PostgreSQL runs `VACUUM` to reclaim dead row versions, while InnoDB purges old versions from its undo log. <Src id="pg-mvcc" />

### Isolation levels and concurrency anomalies

True serial execution eliminates all concurrency bugs but destroys throughput on multi-core servers. The ANSI SQL standard defined four isolation levels based on which anomalies they permit, and database researchers later identified additional anomalies (such as **lost updates** and **write skew**) that matter deeply in real systems: <Src id="wiki-iso" /> <Src id="berenson-iso" />

| Isolation level | Dirty reads | Non-repeatable reads | Lost updates | Phantom reads | Write skew | Typical engine behavior |
| --- | --- | --- | --- | --- | --- | --- |
| **Read Uncommitted** | Allowed | Allowed | Allowed | Allowed | Allowed | Rarely used; PostgreSQL treats it as Read Committed |
| **Read Committed** | Prevented | Allowed | Allowed | Allowed | Allowed | Default in PostgreSQL, Oracle, SQL Server |
| **Repeatable Read (Snapshot Isolation)** | Prevented | Prevented | Prevented in PG/SSI; depends on pattern | Prevented in PG MVCC; gap locks in InnoDB | **Allowed** | Default in MySQL InnoDB; snapshot taken at tx start |
| **Serializable** | Prevented | Prevented | Prevented | Prevented | Prevented | Strictest; uses SSI (PostgreSQL) or 2PL; requires client retries |

Understanding each anomaly makes the table concrete:

- **Dirty read:** Transaction B reads uncommitted data written by Transaction A. If A later rolls back, B made decisions on data that never existed.
- **Non-repeatable read (fuzzy read):** Transaction A reads a row (`balance = 500`), Transaction B updates it to `400` and commits, and Transaction A re-reads the same row inside the same transaction and sees `400`.
- **Phantom read:** Transaction A runs `SELECT COUNT(*) FROM bookings WHERE room = 7 AND date = '2026-06-01'` and gets `0`. Transaction B inserts a new booking matching that `WHERE` clause and commits. When A runs the same query again, a new "phantom" row appears.
- **Lost update:** Two transactions read the same row, compute a new value in application memory, and write it back; the second write silently clobbers the first. <Src id="wiki-iso" />

<LostUpdateFlow />

### Preventing lost updates in practice

Because **Read Committed** is the default in PostgreSQL and most SQL databases, the read-modify-write lost update is the single most common concurrency bug in production web applications.

<SocraticStep
label="Fix the concurrent inventory decrement"
prompt="Your e-commerce service runs on PostgreSQL at the default Read Committed isolation level. Two checkout requests for the last 10 units of a sneaker run concurrently: both run `SELECT stock FROM items WHERE id = 42` (getting `10`), subtract 1 in Python, and run `UPDATE items SET stock = 9 WHERE id = 42`. Both commit, leaving `stock = 9` after 2 sales. Which change reliably prevents the lost update?"
options={[
'Replace the read-modify-write with a single atomic conditional update: `UPDATE items SET stock = stock - 1 WHERE id = 42 AND stock >= 1` (or lock the row with `SELECT ... FOR UPDATE`, or use optimistic locking `WHERE id = 42 AND version = 7`)',
'Wrap the Python `SELECT` and `UPDATE` inside `BEGIN ... COMMIT` at Read Committed',
'Add a B-tree index on the `stock` column'
]}
correct={0}
nudge="Wrapping the statements in `BEGIN ... COMMIT` at Read Committed still lets both transactions read `10` before either writes, because Read Committed takes a fresh snapshot per statement and takes no read locks. How do you make the check-and-decrement indivisible or detect a concurrent change?"
devilsAdvocate={{
		prompt: 'When should you prefer **optimistic concurrency control** (`UPDATE ... SET stock = 9, version = version + 1 WHERE id = 42 AND version = 7`) over **pessimistic row locking** (`SELECT ... FOR UPDATE`)?',
		options: [
			'When contention on the same row is low or transactions include slow user/network steps — OCC avoids holding DB locks while waiting, at the cost of retrying when a conflict does occur',
			'When 500 requests per second hammer the exact same row simultaneously, because OCC never retries'
		],
		correct: 0,
		note: 'Under low contention OCC shines (zero lock holding); under extreme hot-row contention, OCC causes massive retry storms while `FOR UPDATE` or atomic `UPDATE` serializes cleanly.'
	}}
>

You have three battle-tested tools to eliminate lost updates without raising global isolation:

1. **Atomic SQL operations (best when logic fits in SQL):** `UPDATE items SET stock = stock - 1 WHERE id = 42 AND stock >= 1 RETURNING stock;` acquires an exclusive row lock on `id = 42`, evaluates the predicate against the latest committed row version, decrements it, and releases the lock on commit. Zero application-side read-modify-write race.
2. **Pessimistic locking (`SELECT ... FOR UPDATE`):** When you must inspect multiple columns or run business logic in code before writing, `SELECT ... FOR UPDATE` locks the row immediately so concurrent transactions wait until you commit or roll back. Always lock multiple rows in a **consistent primary-key order** (e.g., lowest account ID first) to prevent deadlocks.
3. **Optimistic Concurrency Control (OCC / Compare-And-Swap):** Store a monotonic `version` column. Read `stock` and `version`, then execute `UPDATE items SET stock = 9, version = 8 WHERE id = 42 AND version = 7`. If `rows_affected == 0`, another writer won the race — retry the operation from the fresh read.

</SocraticStep>

### Write skew: the anomaly Snapshot Isolation misses

Even if you upgrade a transaction to **Repeatable Read** (implemented as **Snapshot Isolation** in PostgreSQL and Oracle), one subtle bug survives: **write skew**. <Src id="berenson-iso" />

<SocraticStep
label="Spot the Snapshot Isolation blind spot"
prompt="A hospital scheduling app enforces the rule 'at least 1 doctor must remain on call.' Currently Alice and Bob are both on call (`count = 2`). Under Snapshot Isolation (PostgreSQL Repeatable Read), Alice and Bob click 'Go off call' at the exact same instant. Both transactions run `SELECT COUNT(*) FROM doctors WHERE on_call = true` (both see `2` on their snapshot). Transaction A runs `UPDATE doctors SET on_call = false WHERE name = 'Alice'` and commits. Transaction B runs `UPDATE doctors SET on_call = false WHERE name = 'Bob'` and commits. Why did Snapshot Isolation allow both to commit, leaving 0 doctors on call?"
options={[
'Because Snapshot Isolation only detects write-write conflicts on the **same row** — Alice updated Alice\'s row and Bob updated Bob\'s row (disjoint rows), so neither conflicted even though each invalidated the other\'s read premise',
'Because `COUNT(*)` is ignored inside transactions',
'Because Snapshot Isolation allows dirty reads'
]}
correct={0}
nudge="Look at which rows were modified: Transaction A wrote Alice's row, and Transaction B wrote Bob's row. Did they ever touch the same row?"
devilsAdvocate={{
		prompt: 'If `SERIALIZABLE` (Serializable Snapshot Isolation in PostgreSQL) catches write skew automatically, why not turn on `SERIALIZABLE` globally for every query in the entire application?',
		options: [
			'Because SSI tracks read/write dependency predicates across transactions and aborts conflicting transactions with `SQLSTATE 40001`, requiring every write path to implement idempotent retry loops and paying extra CPU/memory overhead under contention',
			'Because PostgreSQL does not allow `SELECT` queries under `SERIALIZABLE`'
		],
		correct: 0,
		note: 'Use `SERIALIZABLE` selectively on invariant-critical transactions (with an automatic retry wrapper on `40001`), or materialize a lock target (`SELECT ... FOR UPDATE` on a parent `shift_id` row).'
	}}
>

**Write skew** happens whenever two transactions read an overlapping set of rows, check a multi-row invariant, and then write to **different** rows. Because Snapshot Isolation only aborts when two transactions modify the *exact same* row, both commits succeed and the invariant breaks. <Src id="berenson-iso" />

There are two clean fixes:
- **Materialize a single conflict point** and lock it with `SELECT ... FOR UPDATE` (for example, lock the parent `shifts` row for `shift_date = '2026-06-01'` before checking or changing who is on call).
- **Run that transaction at `SERIALIZABLE` isolation.** PostgreSQL uses **Serializable Snapshot Isolation (SSI)**: it lets transactions run without blocking readers, tracks rw-antidependency cycles in memory, and aborts one transaction with `SQLSTATE 40001` (`serialization_failure`) if a cycle forms — at which point the application safely retries the transaction. <Src id="pg-mvcc" />

</SocraticStep>

### Scaling relational databases

A single well-tuned primary RDBMS on modern NVMe hardware handles far more load than most teams expect (often tens of thousands of reads/s and thousands of writes/s), provided you size your <Term id="connection-pool">connection pool</Term> properly and maintain the right <Term id="index">indexes</Term>. When you genuinely outgrow one node, the standard progression is: <Src id="primer" />

1. **Read <Term id="replication">replication</Term>:** Stream WAL to read replicas to scale read-heavy traffic (accepting brief replication lag on replicas).
2. **Vertical scaling & SQL tuning:** Bigger CPU/RAM, covering indexes, query optimization, and connection pooling (e.g., PgBouncer).
3. **Functional partitioning (federation):** Split unrelated schemas (billing, analytics, user profiles) onto separate database instances.
4. **<Term id="sharding">Sharding</Term> & <Term id="denormalization">denormalization</Term>:** Partition a massive table horizontally across multiple primaries by a shard key (such as `tenant_id` or `user_id`), accepting that cross-shard joins and distributed ACID transactions become expensive or require two-phase commit (2PC).

## Worked example

You are building a flash-sale checkout service backed by PostgreSQL. One limited-edition sneaker (`sku_id = 9001`) goes live with 5,000 units in stock and 2,000 buyers clicking "Buy" per second.

**Step 1, analyze hot-row lock contention.** Suppose your initial checkout handler opens a transaction, runs `SELECT stock FROM inventory WHERE sku_id = 9001 FOR UPDATE`, calls an external Stripe payment API (**18 ms** network round trip) *while still holding the database transaction open*, and then runs `UPDATE inventory SET stock = stock - 1` and `COMMIT` (**2 ms** total DB work). Every checkout holds the exclusive row lock on `sku_id = 9001` for **20 ms**.

<Checkpoint
	prompt="If every checkout holds an exclusive row lock on the same hot SKU row (`sku_id = 9001`) for 20 ms, what is the maximum theoretical checkout throughput on that SKU (in checkouts per second)?"
	answer={50}
	unit="checkouts/sec"
	tolerance={0.05}
	nudge="Only one transaction can hold an exclusive lock on that single row at a time. How many 20 ms slots fit into 1,000 ms (1 second)?"
	explanation="`1,000 ms / 20 ms = 50 checkouts/sec`. With 2,000 buyers/sec arriving, your connection pool exhausts in milliseconds and queues explode."
/>

**Step 2, shrink the critical section.** Holding a database row lock across an external HTTP call is a classic production outage pattern. Refactor the checkout into three short steps:

1. **Short DB transaction (~2 ms):** Atomically reserve 1 unit with `UPDATE inventory SET stock = stock - 1 WHERE sku_id = 9001 AND stock >= 1` and insert a `reservations` row with `status = 'PENDING'` and an expiry timestamp. Commit immediately and release the lock.
2. **External payment call (outside any DB transaction):** Call Stripe using an <Term id="idempotency-key">idempotency key</Term> tied to `reservation_id`.
3. **Short DB transaction (~1 ms):** Mark `reservations.status = 'CONFIRMED'` on success, or expire/release the reserved unit back to `inventory` on payment failure or timeout.

Cutting lock hold time from **20 ms → 2 ms** raises single-row throughput **10×** (from **50/s → 500/s**) without changing isolation guarantees.

**Step 3, verify durability budget.** At 500 commits/sec, if local NVMe `fsync` takes **1 ms**, PostgreSQL's **group commit** batches commits arriving within the same millisecond into a single WAL flush, keeping p99 commit <Term id="latency">latency</Term> under 5 ms while preserving full ACID durability.

## In the real world

- **PostgreSQL (MVCC + SSI).** PostgreSQL defaults to **Read Committed**, implements **Repeatable Read** as Snapshot Isolation (preventing phantoms too), and offers true **Serializable** via Serializable Snapshot Isolation (SSI) without reader locks — making it the gold standard for financial ledgers, SaaS control planes, and inventory systems. <Src id="pg-mvcc" />
- **MySQL InnoDB (MVCC + Next-Key Gap Locks).** InnoDB defaults to **Repeatable Read** and uses **next-key locks** (locking both index records and the gaps between them) on locking reads/updates to prevent phantom rows — though gap locks can surprise engineers with unexpected deadlocks under heavy concurrent inserts.
- **Double-entry financial ledgers (Stripe, Square, banks).** Payment systems model balances as an append-only ledger of debit/credit entries updated inside ACID transactions, pairing `SERIALIZABLE` or `SELECT ... FOR UPDATE` on account rows (locked in sorted `account_id` order to prevent deadlocks) with idempotency keys.
- **Distributed SQL (CockroachDB, Google Spanner, TiDB).** When you need relational ACID transactions across multiple regions or beyond a single primary's write ceiling, NewSQL databases layer MVCC, Raft/Paxos consensus, and two-phase commit across sharded ranges — trading higher cross-region commit latency for horizontal write scale.

## Trade-offs

- **Stronger isolation vs. throughput and retry complexity.** Read Committed minimizes lock waits and aborts, making it ideal for 95% of CRUD endpoints; Serializable eliminates write skew automatically, but requires client-side retry loops for `SQLSTATE 40001` and hurts throughput when hot rows collide.
- **Pessimistic locking (`FOR UPDATE`) vs. Optimistic Concurrency Control (`version`).** Pessimistic locks guarantee first-try completion under heavy hot-row contention at the cost of holding DB connections while waiting; OCC holds zero locks across read/compute time and excels under low contention, but degrades into retry storms on hot keys.
- **Strict durability (`synchronous_commit = on`) vs. write latency.** Waiting for WAL `fsync` (and synchronous replica acks) guarantees zero committed data loss on crash; turning on asynchronous commit cuts latency and boosts throughput, at the cost of losing a few milliseconds of recent commits if the host dies.
- **Relational ACID vs. <Term id="nosql">NoSQL</Term> (<Term id="base">BASE</Term>).** Relational databases give you joins, schemas, and multi-row transactions out of the box; NoSQL stores trade away cross-item ACID transactions for effortless horizontal write scaling and flexible schemas.

## Interview tips

- **Default to a relational database** (e.g., PostgreSQL) unless the problem has a clear, quantitative reason not to (such as 100k+ simple key-value writes/s, petabyte time-series streams, or graph traversals). State the reason explicitly.
- **Keep money, inventory, and bookings inside ACID transactions.** Never leave balance transfers or seat reservations to eventually consistent caches or uncoordinated microservice writes.
- **Name the exact anomaly and the exact fix.** Saying "under Read Committed, read-modify-write suffers a lost update; I'll fix it with an atomic `UPDATE ... WHERE stock >= 1` or `SELECT ... FOR UPDATE`" is a strong senior signal.
- **Proactively distinguish ACID Consistency from CAP Consistency** if both topics come up in the same interview — interviewers love checking whether you conflate them.
- **Never hold a DB transaction open across an external RPC** (payment gateway, email API, LLM call). Reserve state in a short transaction, do the I/O outside, then finalize.

**Common mistakes:**

- **Assuming `BEGIN ... COMMIT` at Read Committed prevents lost updates** (it does not; two concurrent readers still read the same value and overwrite each other).
- **Assuming Repeatable Read / Snapshot Isolation prevents all anomalies** (it still allows **write skew** across disjoint rows).
- **Forgetting to retry on `SQLSTATE 40001` (serialization failure) or deadlock (`40P01`)** when using Serializable or `FOR UPDATE`.
- **Locking rows in arbitrary order** (`Account A` then `Account B` in one request, `Account B` then `Account A` in another), guaranteeing deadlocks under load.

## Common follow-up questions

### How do you prevent deadlocks when using `SELECT ... FOR UPDATE` on two accounts in a transfer?

<FollowUpProbe>

Always acquire row locks in a **deterministic global order** — for example, lock the smaller `account_id` first and the larger `account_id` second (`ORDER BY id ASC FOR UPDATE`). Because every transaction requests locks in the exact same order, a circular wait cycle (`T1 holds A waiting for B`, `T2 holds B waiting for A`) becomes mathematically impossible. You should still keep a retry handler for `40P01` deadlocks as defense in depth.

</FollowUpProbe>

### If PostgreSQL uses MVCC so readers never block writers, why can a long-running analytics query still hurt a production OLTP database?

<FollowUpProbe>

An open transaction holds its **snapshot horizon** open. As long as that analytics query is running, PostgreSQL's `VACUUM` cannot reclaim any dead row versions modified after that snapshot started, causing **table and index bloat**, slower scans, and higher disk/cache pressure. That is why long analytical queries belong on a dedicated **read replica** or an OLAP warehouse, never on the OLTP primary.

</FollowUpProbe>

### What is the difference between a lost update and write skew?

<FollowUpProbe>

In a **lost update**, two transactions read and write the **same row**, and the second write blindly overwrites the first (prevented by atomic updates, `FOR UPDATE`, OCC, or Snapshot Isolation's first-committer-wins check). In **write skew**, two transactions read an overlapping premise and write **different rows**, violating a multi-row invariant (like "at least one doctor on call"). Snapshot Isolation catches same-row lost updates but misses write skew — fixing write skew requires locking a shared parent row (`FOR UPDATE`) or using `SERIALIZABLE` isolation.

</FollowUpProbe>

### When is it safe to relax durability with asynchronous commits (`synchronous_commit = off`)?

<FollowUpProbe>

Only when losing the last few milliseconds of committed writes during a sudden power outage is acceptable — for example, high-volume clickstream counters, ephemeral session heartbeats, or derived audit metrics. For financial ledgers, orders, or user signups, keep synchronous WAL `fsync` enabled (and synchronous replication if zero RPO across host failure is required).

</FollowUpProbe>

## Go deeper

- [PostgreSQL Documentation: Concurrency Control (MVCC & Transaction Isolation)](https://www.postgresql.org/docs/current/mvcc.html): clear, authoritative explanation of Read Committed, Repeatable Read, and Serializable Snapshot Isolation in production.
- [Hal Berenson et al.: A Critique of ANSI SQL Isolation Levels (SIGMOD 1995)](https://www.microsoft.com/en-us/research/publication/a-critique-of-ansi-sql-isolation-levels/): the classic paper that exposed Snapshot Isolation, lost updates, and write skew beyond the original ANSI SQL definitions.
- [Martin Kleppmann: Designing Data-Intensive Applications, Chapter 7 (Transactions)](https://dataintensive.net/): deep dive into weak isolation levels, write skew, phantoms, and serializability.

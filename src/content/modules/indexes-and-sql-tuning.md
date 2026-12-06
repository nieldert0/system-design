---
slug: indexes-and-sql-tuning
title: Indexes and SQL tuning
section: databases
upgraded: true
socratic: true
readFirst:
  - relational-and-acid
sources:
  - id: primer
    title: The System Design Primer, SQL tuning
    url: https://github.com/donnemartin/system-design-primer#sql-tuning
    license: CC BY 4.0
    use: reworded
  - id: wiki-index
    title: Wikipedia, Database index
    url: https://en.wikipedia.org/wiki/Database_index
    license: CC BY-SA 4.0
    use: reworded
  - id: use-the-index-luke
    title: Markus Winand, Use The Index, Luke — A Guide to Database Performance
    url: https://use-the-index-luke.com/
    license: All rights reserved
    use: reworded
  - id: pg-indexes
    title: PostgreSQL Documentation, Indexes
    url: https://www.postgresql.org/docs/current/indexes.html
    license: PostgreSQL License
    use: reworded
quiz:
  - prompt: What should you do before adding indexes or rewriting SQL in a slow database?
    options:
      - Add indexes to every column on every table
      - Benchmark and profile (slow query log, pg_stat_statements, EXPLAIN ANALYZE) to find the actual bottleneck queries
      - Migrate immediately to NoSQL
      - Disable ACID transactions
    correct: 1
    explanation: Measuring under realistic load with the slow query log and EXPLAIN ANALYZE reveals which queries actually burn disk I/O and CPU.
  - prompt: Why can a B+ tree index find a row in a 50-million-row table in only 3 to 4 page reads?
    options:
      - It compresses the entire table into a single 8 KB block
      - Each index page holds hundreds of sorted keys (high branching factor), so tree height grows logarithmically (O(log_B N))
      - It skips disk storage completely
      - It runs queries on the client browser
    correct: 1
    explanation: With a branching factor of ~300-500 keys per 8 KB page, 400^3 = 64 million entries fit in just 3 levels.
  - prompt: You frequently run `SELECT * FROM orders WHERE user_id = 42 AND created_at >= '2026-01-01' ORDER BY created_at DESC`. Which composite index column order is best?
    options:
      - (created_at, user_id)
      - (user_id, created_at DESC)
      - (status, user_id)
      - Separate single-column indexes on every column in the table
    correct: 1
    explanation: Place equality columns (`user_id`) before range and sort columns (`created_at`) so the database narrows directly to user 42's sorted time slice.
  - prompt: Why does `WHERE LOWER(email) = 'ana@example.com'` usually ignore a standard B-tree index on `email`?
    options:
      - B-tree indexes do not support text columns
      - Wrapping the indexed column in a function makes the predicate non-SARGable unless a matching expression/functional index exists
      - PostgreSQL and MySQL forbid lowercase strings
      - Equality (=) comparisons cannot use B-trees
    correct: 1
    explanation: The B-tree is sorted by raw `email` values, not `LOWER(email)`. Either store normalized lowercase emails or create an expression index on `LOWER(email)`.
  - prompt: What is the primary advantage of a covering index (e.g. `INDEX (user_id, created_at) INCLUDE (total_cents, status)`)?
    options:
      - It eliminates write overhead on INSERT
      - It enables an Index-Only Scan so the database answers the query without random heap page fetches
      - It automatically shards the table across servers
      - It replaces the need for backups
    correct: 1
    explanation: When every column the query needs is already in the index leaf, the engine skips fetching full rows from the table heap.
  - prompt: What is the trade-off of adding more indexes to a write-heavy OLTP table?
    options:
      - Zero cost; indexes are free
      - Higher storage and RAM usage, plus slower INSERT, UPDATE, and DELETE operations because every affected index must be maintained
      - Slower SELECT queries on the primary key
      - Loss of durability
    correct: 1
    explanation: Every index speeds up matching reads at the expense of write amplification, extra disk space, and buffer-pool memory.
  - prompt: Which column type should store currency, and where should large user-uploaded images live?
    options:
      - FLOAT for currency and BLOB columns for images
      - DECIMAL/NUMERIC (or integer minor units like cents) for currency, and object storage (storing only the URL/key in SQL) for large images
      - VARCHAR(255) for both
      - TEXT for currency and the B-tree index for images
    correct: 1
    explanation: DECIMAL or integer cents avoids binary floating-point rounding bugs, and keeping large blobs in object storage keeps database pages compact and cache-friendly.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import BTreeFlow from '#lib/diagrams/BTreeFlow.svelte';
</script>

Most slow databases are not hardware-bound — they are slow because a handful of queries force the engine to read millions of rows off disk when it only needed twenty. Before reaching for bigger servers, read replicas, or <Term id="sharding">sharding</Term>, disciplined indexing and SQL tuning routinely cut query <Term id="latency">latency</Term> by 100x to 1,000x.

## What it is

SQL tuning is the practice of measuring how a relational database executes your queries, identifying the operations that burn disk I/O and CPU, and reshaping your indexes, queries, or schema so the engine touches only the rows it actually needs. Always **benchmark** and **profile** before changing anything — guessing which query is slow almost always leads to unused indexes that slow down writes without fixing the bottleneck. <Src id="primer" />

- **Benchmark:** Replay realistic traffic mixes (reads, writes, concurrency, and realistic data volumes) so you can verify whether a change actually improves p95 and p99 <Term id="tail-latency">tail latency</Term>.
- **Profile:** Enable the slow query log (MySQL) or `pg_stat_statements` (PostgreSQL) to rank queries by _total_ execution time (`calls × mean_time`), then inspect the top offenders with `EXPLAIN (ANALYZE, BUFFERS)`.

At the heart of SQL performance is the database **<Term id="index">index</Term>**: a separate, sorted data structure that maps column values to row locations in the table heap, much like the alphabetical index at the back of a textbook lets you jump straight to page 312 instead of reading from page 1. <Src id="wiki-index" />

## How it works

### B+ tree mechanics: why 50 million rows take 3–4 page reads

Relational databases store tables as unordered collections of fixed-size **pages** (typically 8 KB in PostgreSQL or 16 KB in MySQL InnoDB). Without an index, finding `WHERE id = 42` requires a **sequential (full table) scan**: reading every single page of the table from disk or the buffer pool and checking every row.

Default database indexes are **B+ trees** (self-balancing multi-way search trees): <Src id="wiki-index" /> <Src id="use-the-index-luke" />

- **High branching factor (fanout):** Unlike a binary tree (2 children per node), each 8 KB B+ tree internal page holds roughly 300–500 sorted keys and child pointers. Because `400³ = 64,000,000`, a table with 50 million rows needs a tree only **3 to 4 levels deep**.
- **Linked leaf pages:** All key-to-row pointers live in the bottom leaf level, and leaf pages are linked left-to-right in sorted order. Once the engine descends 3–4 pages to find the start of a range (like `created_at >= '2026-01-01'`), it walks sideways across contiguous leaf pages without ever climbing back up the tree.
- **Buffer-pool friendliness:** The root and upper internal pages are tiny (a few megabytes) and stay pinned in RAM inside the database buffer pool, meaning most index lookups hit memory for the top levels and need at most one or two disk reads at the leaf and table heap.

<BTreeFlow />

### Composite indexes: leftmost prefix and equality-before-range

A **composite (multi-column) index** on `(a, b, c)` sorts entries first by `a`, then by `b` for ties in `a`, and finally by `c` for ties in `(a, b)`. Because of that physical sort order, a B+ tree can only be entered from the **leftmost prefix**: an index on `(country, city)` accelerates queries filtering on `country` alone or `(country, city)`, but **cannot** efficiently jump into queries filtering only on `city`. <Src id="wiki-index" /> <Src id="use-the-index-luke" />

Even more important is the **equality-before-range rule**. Suppose you have a query with one equality filter and one range filter (such as `=`, `>=`, `BETWEEN`, or `ORDER BY`). Once the B+ tree hits a range condition on a column, the values of any _subsequent_ column in the index are no longer globally contiguous — they are only sorted within each individual value of the range column. Therefore, **equality columns must come first, followed by the range or sort column**.

<SocraticStep
	label="Choose the composite index column order"
	prompt="Your dashboard runs this query 5,000 times per second on an `orders` table with 50 million rows: `SELECT id, total_cents FROM orders WHERE user_id = 4812 AND created_at >= '2026-01-01' ORDER BY created_at DESC LIMIT 20;`. Which composite index makes this query fastest?"
	options={[
		'INDEX (user_id, created_at DESC)',
		'INDEX (created_at DESC, user_id)',
		'INDEX (total_cents, user_id)'
	]}
	correct={0}
	nudge="Trace what happens if `created_at` is first: the engine has to scan EVERY user's orders since January 1st and discard 99.99% of them that do not belong to `user_id = 4812`. What happens if `user_id` is first?"
	devilsAdvocate={{
		prompt: 'Why not just create two separate single-column indexes — one on `(user_id)` and one on `(created_at)` — instead of one composite index?',
		options: [
			'With separate indexes, the planner must either scan all of user 4812’s lifetime orders and sort them, or bitmap-AND two large indexes; one composite index `(user_id, created_at DESC)` narrows directly to the top 20 rows already in sorted order',
			'Because SQL databases only allow one index per table'
		],
		correct: 0,
		note: 'One well-ordered composite index beats two separate single-column indexes for multi-predicate queries and eliminates an explicit `Sort` step.'
	}}
>

Putting the equality column (`user_id`) first jumps straight to that single user's slice of the B+ tree. Inside that slice, all rows are already sorted by `created_at DESC`, so the database reads the first 20 matching entries and stops immediately — zero sorting and zero wasted scanning. <Src id="use-the-index-luke" />

</SocraticStep>

### Covering indexes and index-only scans

Finding a key in a secondary B+ tree only gives you the row's pointer (a tuple ID in PostgreSQL, or the primary key in MySQL InnoDB). To return columns that are not in the index (like `total_cents` and `status`), the database must perform a **heap fetch** (random I/O to the main table page) for every matching row.

If a query is hot and only selects a few columns, you can turn it into an **Index-Only Scan** with a **covering index**:

```sql
CREATE INDEX idx_orders_user_created
ON orders (user_id, created_at DESC)
INCLUDE (id, total_cents, status);
```

The `INCLUDE` columns are stored only in the leaf pages (not duplicated in internal branch nodes, keeping fanout high). Because every column the query needs is right there in the leaf, the engine skips touching the table heap altogether (in PostgreSQL, as long as the page is marked all-visible in the visibility map). <Src id="pg-indexes" />

### SARGable predicates: why queries accidentally skip indexes

A predicate is **SARGable** (_Search ARGument able_) when the query planner can use an index range lookup to evaluate it. Several everyday SQL habits quietly break SARGability and trigger full table scans: <Src id="use-the-index-luke" />

- **Wrapping an indexed column in a function:** `WHERE DATE(created_at) = '2026-05-01'` or `WHERE LOWER(email) = 'ana@example.com'` forces the database to compute the function on every row. Rewrite date filters as half-open ranges (`created_at >= '2026-05-01' AND created_at < '2026-05-02'`) and either store normalized lowercase emails or add a **functional/expression index** on `LOWER(email)`.
- **Leading wildcards:** `LIKE 'ana%'` uses a B-tree prefix scan cleanly, whereas `LIKE '%ana%'` cannot use a standard B-tree at all (use full-text search or a trigram GIN index instead).
- **Implicit type casts:** Comparing a `VARCHAR` column to an integer (`WHERE phone = 5551234`) can force the database to cast every row's string to a number, invalidating the index.
- **Low-selectivity columns:** Indexing a boolean column like `is_active` where 98% of rows are `true` rarely helps for `WHERE is_active = true` — fetching 98% of rows via random index pointers is slower than a sequential scan. If you only query the rare 2% (`WHERE is_active = false`), use a **partial index** (`CREATE INDEX ... ON users (id) WHERE is_active = false`), which stays 50x smaller in RAM. <Src id="pg-indexes" />

### Reading `EXPLAIN (ANALYZE, BUFFERS)`

`EXPLAIN` shows the planner's _estimated_ plan; `EXPLAIN (ANALYZE, BUFFERS)` actually executes the query and prints real timings, row counts, and page I/O. Focus on four signals:

1. **Scan node type:** `Index Only Scan` (fastest) -> `Index Scan` -> `Bitmap Heap Scan` -> `Seq Scan` (red flag on large tables).
2. **Estimated vs. actual rows:** If the planner estimates `rows=10` but `actual rows=500,000`, table statistics are stale (run `ANALYZE`) or correlated columns fooled the planner into choosing a terrible nested-loop join instead of a hash join.
3. **Buffers (`shared hit` vs. `shared read`):** Hits come from RAM; reads hit disk. A query touching 400,000 buffers to return 20 rows is a classic missing-index or bad-pagination symptom.
4. **Unexpected `Sort` or `Filter` nodes:** A `Sort` spilling to disk (`external merge Disk`) or a `Filter` discarding 99% of scanned rows tells you the index order does not match the `WHERE` and `ORDER BY` clauses.

### Pagination pitfalls: `OFFSET` vs. keyset pagination

<SocraticStep
	label="Fix slow deep pagination"
	prompt="A user clicks to page 5,000 of an activity feed, firing `SELECT id, body, created_at FROM events WHERE user_id = 42 ORDER BY created_at DESC LIMIT 20 OFFSET 100000;`. Even with an index on `(user_id, created_at DESC)`, the query gets slower and slower as the page number grows. Why, and how do you fix it?"
	options={[
		'The database still has to walk and discard all 100,000 preceding index entries before returning 20 rows; switch to **keyset (cursor) pagination** (`WHERE user_id = 42 AND (created_at, id) < ($last_ts, $last_id) ORDER BY created_at DESC, id DESC LIMIT 20`)',
		'Add a second index on `OFFSET` so PostgreSQL jumps directly to row 100,000',
		'Remove the `ORDER BY` clause so rows return faster'
	]}
	correct={0}
	nudge="A B+ tree knows key _values_, not row _positions_. To skip 100,000 rows, the engine has to count through all 100,000 leaf entries one by one. What if the client sends the last row's `(created_at, id)` instead of a page number?"
	devilsAdvocate={{
		prompt: 'What user-facing feature do you give up when switching from `OFFSET` pagination to keyset (cursor) pagination?',
		options: [
			'Arbitrary random page jumping (like clicking directly from Page 1 to Page 47) — keyset pagination excels at Next/Previous and infinite scroll, while also preventing duplicate/skipped items when new rows are inserted',
			'You can no longer sort rows by timestamp'
		],
		correct: 0,
		note: 'Keyset pagination runs in O(log N) regardless of page depth and stays stable under concurrent inserts, trading away arbitrary jump-to-page-N links.'
	}}
>

`OFFSET N` forces O(N) work even with a perfect index because B+ trees do not maintain running row counts per subtree. **Keyset (seek/cursor) pagination** uses the last seen `(created_at, id)` pair as a `WHERE` predicate so every page — whether page 1 or page 5,000 — jumps directly into the B+ tree in O(log N) time. <Src id="use-the-index-luke" />

</SocraticStep>

### Schema hygiene and write amplification

Good schema choices shrink row width, which packs more rows into every 8 KB page and keeps your working set inside the RAM buffer pool: <Src id="primer" />

- **Pick compact, exact types:** Use `DECIMAL`/`NUMERIC` (or integer minor units like `BIGINT` cents) for money to avoid binary floating-point rounding bugs. Use `INT` (4 bytes, up to ~2.1B signed) or `BIGINT` (8 bytes) intentionally rather than storing numeric IDs as 36-byte strings. Use `CHAR` for fixed-length codes (like ISO country codes) and `TEXT`/`VARCHAR` for variable text.
- **Mark columns `NOT NULL` where applicable:** It tightens data integrity and lets the query planner skip null-bitmap checks and unlock certain anti-join optimizations.
- **Keep large `BLOB`s out of relational rows:** Storing multi-megabyte images or PDFs inline bloats table pages, evicts hot rows from the buffer pool, and slows backups. Store files in <Term id="object-storage">object storage</Term> (like S3) and save only the object key or URL in SQL.
- **Respect write amplification:** Every secondary index you add must be updated on `INSERT` and `DELETE`, and on any `UPDATE` touching an indexed column (in PostgreSQL, updating an indexed column also disables fast Heap-Only Tuple [HOT] updates). For massive one-time bulk imports, drop secondary indexes, load the data sequentially, and rebuild the indexes afterward. <Src id="primer" />
- **Split hot/cold columns or selectively denormalize:** If a wide `users` table has a frequently updated `last_seen_at` column alongside rarely read profile bios, splitting hot columns into a narrow companion table keeps the hot table in RAM. Where multi-way joins still dominate read latency, controlled <Term id="denormalization">denormalization</Term> or a read <Term id="cache">cache</Term> can eliminate join cost. <Src id="primer" />

## Worked example

You run an e-commerce platform with an `orders` table containing **50,000,000 rows**. Each row averages **200 bytes** (including tuple overhead), so the table heap is **10 GB** (`10,000 MB`, or `1,250,000` 8 KB pages). Your NVMe storage delivers **500 MB/s** of sequential read throughput.

Your checkout history page runs:

```sql
SELECT id, total_cents, status
FROM orders
WHERE user_id = 4812
  AND created_at >= NOW() - INTERVAL '30 days'
ORDER BY created_at DESC
LIMIT 20;
```

**Step 1, quantify the unindexed baseline.** Without an index on `user_id`, PostgreSQL runs a `Seq Scan` across all 10,000 MB of heap pages.

<Checkpoint
	prompt="If a single unindexed query must sequentially read 10,000 MB of heap data from disk at 500 MB/s, how many seconds does it take?"
	answer={20}
	unit="seconds"
	tolerance={0.05}
	nudge="Divide total data read (10,000 MB) by disk sequential read speed (500 MB/s)."
	explanation="`10,000 MB ÷ 500 MB/s = 20 seconds` for a single query — and 10 concurrent users immediately saturate disk bandwidth and stall the entire database."
/>

**Step 2, add the right composite index.** We place the equality column (`user_id`) first and the range/sort column (`created_at DESC`) second:

```sql
CREATE INDEX CONCURRENTLY idx_orders_user_created
ON orders (user_id, created_at DESC);
```

Each index entry `(user_id, created_at, tuple_id)` is roughly **24 bytes**, so an 8 KB leaf page holds ~300 entries and internal pages hold ~400 keys (`400³ = 64,000,000 > 50,000,000`). The tree is only **3 levels deep**:
- **3 index page reads** (root + internal + leaf, typically already in RAM) locate user 4812's newest 20 orders in sorted order.
- **At most 20 heap page reads** fetch `id`, `total_cents`, and `status`.
- Total data touched drops from **1,250,000 pages (10 GB)** to **~23 pages (184 KB)** — a **54,000x reduction in I/O**, dropping latency from 20 seconds to **< 1 ms**.

**Step 3, eliminate the 20 random heap fetches.** If this query runs 10,000 times per second and user 4812's 20 orders are scattered across 20 cold heap pages on disk, we upgrade it to a covering index:

```sql
CREATE INDEX CONCURRENTLY idx_orders_user_created_cov
ON orders (user_id, created_at DESC)
INCLUDE (id, total_cents, status);
```

Now `EXPLAIN (ANALYZE, BUFFERS)` reports an **Index Only Scan** touching just **3–4 pages** total with **0 heap fetches**, and we drop the old `idx_orders_user_created` index so we do not pay double write amplification on `INSERT`.

## In the real world

- **PostgreSQL specialized indexes:** Beyond standard B-trees, Postgres offers **partial indexes** (`WHERE status = 'pending'` to index only active jobs), **GIN indexes** for `JSONB` containment and full-text search, and **BRIN (Block Range Index)** for multi-terabyte append-only logs and time-series tables where data is naturally ordered by timestamp (a BRIN index can be 1,000x smaller than a B-tree). Always build production indexes with `CREATE INDEX CONCURRENTLY` so writes are never blocked. <Src id="pg-indexes" />
- **MySQL InnoDB clustered primary keys:** InnoDB physically stores table rows inside the primary key's B+ tree (a **clustered index**), and every secondary index stores the **primary key value** at its leaf instead of a physical row address. That makes choosing a narrow, monotonically increasing primary key (`BIGINT` or time-ordered UUIDv7) critical: a random 36-character UUIDv4 primary key causes constant B+ tree page splits, random disk writes, and bloats every secondary index on the table.
- **Separating OLTP from OLAP:** When product and analytics teams start requesting 15 different ad hoc filter combinations on a core `orders` table, piling on 15 indexes kills OLTP write <Term id="throughput">throughput</Term>. Mature teams route analytical queries to a dedicated read replica (with analytics-only indexes) or a columnar warehouse (BigQuery, Snowflake, ClickHouse).

## Trade-offs

- **Read speed vs. write amplification and RAM:** Every index accelerates specific `SELECT`/`JOIN`/`ORDER BY` patterns while making `INSERT`/`UPDATE`/`DELETE` slower and consuming disk and buffer-pool memory. Keep the index set tight and periodically audit unused indexes (`pg_stat_user_indexes`).
- **Covering indexes vs. index bloat:** Adding `INCLUDE` columns eliminates heap fetches for hot queries, but widens every leaf page — shrinking how many keys fit per page and increasing disk/RAM footprint. Reserve covering indexes for your hottest, latency-sensitive paths.
- **B-tree vs. specialized indexes (Hash, GIN, BRIN):** B-trees are the all-purpose workhorse for equality, ranges, and sorting. Hash indexes only support equality (`=`); GIN indexes accelerate JSONB/arrays/text at much higher write cost; BRIN indexes are tiny and fast to write but only work when physical row order correlates tightly with column values.
- **Schema changes early vs. late:** Fixing column types or adding `NOT NULL` takes milliseconds on a 10,000-row table and hours of careful zero-downtime migration (`expand-and-contract`, online schema change tools) on a 500-million-row production table.

## Interview tips

- **Measure before tuning:** Always open with profiling — mention `EXPLAIN (ANALYZE, BUFFERS)` and `pg_stat_statements` / slow query log before proposing indexes.
- **Name the exact index and column order:** Don't just say "I'll add an index on orders." Say "I'll add a composite index on `(user_id, created_at DESC)` — equality column first, range/sort column second — and `INCLUDE (total_cents, status)` if we want an Index-Only Scan."
- **Call out write cost and online builds:** Mention that every index slows writes and takes RAM, and that in production you create it with `CREATE INDEX CONCURRENTLY` (or MySQL online DDL) to avoid locking out live traffic.
- **Use keyset pagination for feeds:** Whenever an interview involves infinite scroll or paginated timelines, proactively reject `OFFSET` and specify cursor/keyset pagination on `(created_at, id)`.
- **Keep large blobs in object storage:** Store media in S3/GCS and keep only the URL/key and metadata in SQL.

**Common mistakes:**

- **Putting the range column first** in a composite index (`(created_at, user_id)` instead of `(user_id, created_at)`).
- **Indexing every column individually** instead of designing composite indexes around actual `WHERE` + `ORDER BY` query shapes.
- **Writing non-SARGable filters** like `WHERE DATE(created_at) = ...` or `LIKE '%term%'` and assuming the B-tree will still be used.
- **Using random UUIDv4 as a clustered primary key** on a high-write InnoDB table, causing severe page fragmentation.

## Common follow-up questions

### Why does a random UUIDv4 primary key hurt InnoDB / B-tree write performance compared to a monotonic ID or UUIDv7?

<FollowUpProbe>

In a B+ tree (and especially in MySQL InnoDB, where the table itself is clustered by the primary key), monotonic keys (`BIGINT` auto-increment, Snowflake IDs, or time-ordered UUIDv7) always append cleanly to the rightmost leaf page, keeping the hot edge of the tree in RAM with ~90%+ page fill. Random UUIDv4 keys insert into random leaf pages across the entire multi-gigabyte index — causing constant cache misses, frequent **page splits** that leave pages only ~50% full, and heavy random disk I/O (write amplification).

</FollowUpProbe>

### When is a full table scan actually faster than using an index?

<FollowUpProbe>

When a query returns a large fraction of the table (roughly **15–20% or more** of the rows, or when the entire table is tiny — just a few pages). Reading rows via a secondary index causes random heap page lookups across disk, whereas a sequential scan streams contiguous blocks in order with OS read-ahead. That is why the query planner intentionally ignores an index on a low-selectivity filter like `WHERE status = 'active'` when 90% of rows match.

</FollowUpProbe>

### How do you safely add an index to a 500-million-row production table without causing downtime?

<FollowUpProbe>

Never run a plain `CREATE INDEX` in PostgreSQL during peak traffic — it acquires a `SHARE` lock that blocks all `INSERT`, `UPDATE`, and `DELETE` statements until the build finishes (potentially hours). Instead, use `CREATE INDEX CONCURRENTLY` (PostgreSQL) or `ALGORITHM=INPLACE, LOCK=NONE` / `gh-ost` (MySQL), which builds the index in the background without blocking writes, while throttling I/O and monitoring replication lag and disk space.

</FollowUpProbe>

### What is the difference between a clustered index and a non-clustered (secondary) index?

<FollowUpProbe>

A **clustered index** dictates the physical storage order of the table's rows on disk — the leaf pages _are_ the table data itself (so a table can have at most one clustered index, such as MySQL InnoDB's primary key). A **non-clustered (secondary) index** is a separate B+ tree whose leaf entries store only the indexed columns plus a pointer back to the row (a heap tuple ID in PostgreSQL, or the clustered primary key in InnoDB), requiring an extra lookup unless the index is covering.

</FollowUpProbe>

## Go deeper

- [Markus Winand: Use The Index, Luke](https://use-the-index-luke.com/): the clearest, most practical book on B-tree internals, composite column order, SARGability, and keyset pagination across PostgreSQL, MySQL, and Oracle.
- [PostgreSQL Documentation: Indexes](https://www.postgresql.org/docs/current/indexes.html): authoritative reference on B-tree, GIN, BRIN, partial, expression, and covering (`INCLUDE`) indexes, plus `CREATE INDEX CONCURRENTLY`.
- [The System Design Primer: SQL Tuning](https://github.com/donnemartin/system-design-primer#sql-tuning): concise checklist of benchmarking, profiling, indexing, and schema optimization patterns.

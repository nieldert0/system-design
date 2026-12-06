---
slug: where-to-cache
title: Where to cache
section: caching
upgraded: true
socratic: true
readFirst:
  - cdn
  - consistency-patterns
sources:
  - id: primer
    title: The System Design Primer, Cache
    url: https://github.com/donnemartin/system-design-primer#cache
    license: CC BY 4.0
    use: copied
quiz:
  - prompt: How can a cache help a database with a few very popular items?
    options:
      - It cannot
      - It absorbs uneven loads and spikes so the hot items do not overload one partition
      - It shards the database
      - It adds indexes
    correct: 1
    explanation: Popular items skew load; a cache in front absorbs it.
  - prompt: Which is NOT a place the primer lists for caching?
    options:
      - Client (browser or OS)
      - CDN
      - Web server / reverse proxy
      - The TCP handshake
    correct: 3
    explanation: Client, CDN, web server, database and application are the cache layers.
  - prompt: Why are Memcached and Redis much faster than a typical database?
    options:
      - They use UDP only
      - The data is held in RAM rather than on disk
      - They have no network
      - They skip serialisation
    correct: 1
    explanation: RAM is much faster than disk, but more limited.
  - prompt: What is a problem with caching at the database query level?
    options:
      - It is too fast
      - If one piece of data changes, you need to delete all cached queries that might include it
      - It cannot be used with SQL
      - It needs a CDN
    correct: 1
    explanation: Query-level caches are hard to invalidate.
  - prompt: Why avoid file-based caching on app servers?
    options:
      - Files are slow to read
      - It makes cloning and auto-scaling more difficult
      - It is insecure
      - It is not supported on Linux
    correct: 1
    explanation: Local files tie data to one server, breaking stateless scaling.
  - prompt: Which is a good thing to cache, according to the primer?
    options:
      - Credit card numbers
      - User sessions and fully rendered web pages
      - Database write-ahead logs
      - TLS private keys
    correct: 1
    explanation: Sessions, rendered pages, activity streams and user graph data are suggested.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import CacheLayersFlow from '#lib/diagrams/CacheLayersFlow.svelte';
</script>

A cache stores a pre-fetched or pre-computed answer closer to the caller so you do not pay the network, CPU, or disk cost twice. Every hop from the browser down to the database can cache — and **the closer to the user you cache, the faster the hit and the harder it is to invalidate**.

## What it is

**<Term id="cache">Caching</Term>** improves page load times and dramatically reduces load on your application servers and databases. When a request arrives, the layer checks whether the result is already cached and returns it immediately instead of recomputing or hitting disk. <Src id="primer" />

Databases work best when reads and writes spread uniformly across partitions, but real traffic follows a **power-law (Zipf) distribution**: a tiny slice of hot items (viral posts, homepage products, celebrity profiles) absorbs a massive share of reads. Putting a cache in front of your database absorbs those uneven spikes before they overload a single shard or saturate disk I/O. <Src id="primer" />

Once you decide _where_ to place the cache (this module), [Cache strategies and eviction](/modules/cache-strategies-and-eviction) covers _how_ to populate, invalidate, and evict keys inside it.

## How it works

### The five caching layers (closest to farthest)

Caches can sit at every hop of the request path: <Src id="primer" />

1. **Client cache (browser / mobile app / OS):** Zero network latency — the request never even leaves the device. Controlled via HTTP `Cache-Control` (`max-age`, `immutable`) and `ETag`/`304`, or local app storage. Almost impossible to force-invalidate early once cached on a user's phone.
2. **<Term id="cdn">CDN</Term> edge cache:** Global proxy servers 10–20 ms from users. Ideal for static assets, images, video chunks, and public cacheable HTML/API responses. Supports tag-based purges in ~150 ms–seconds, but must never cache user-private responses.
3. **Web server / <Term id="reverse-proxy">reverse proxy</Term> cache (Varnish, Nginx):** Sits right in front of your origin app servers, serving repeated public pages or API responses straight from RAM without waking up application code. <Src id="primer" />
4. **Application-tier cache (in-process RAM vs. distributed Redis / Memcached):** Sits between app servers and the database. Distributed caches (Redis/Memcached) hold shared RAM across the entire fleet (~0.5–1 ms in-DC RTT) so every app server sees the same cached objects; tiny **in-process caches** (like Caffeine/Guava inside each app server) give microsecond reads for ultra-hot keys without even a network hop. Avoid local **file-based caching** on app servers — it ties state to one host and breaks stateless auto-scaling. <Src id="primer" />
5. **Database internal cache (buffer pool):** Every database keeps hot disk pages and B-tree index nodes in RAM (PostgreSQL `shared_buffers` + OS page cache, InnoDB buffer pool). Tuning RAM so the active index working set stays resident prevents expensive disk reads automatically.

<CacheLayersFlow />

### What to cache: Query-level vs. Object-level

>

- **Query-level caching** hashes the SQL query text and caches the result set. It is easy to bolt on, and notoriously brittle to invalidate: changing one cell can affect dozens of overlapping cached queries (MySQL even removed its built-in query cache in MySQL 8.0 for this exact reason plus lock contention). <Src id="primer" />
- **Object-level caching** caches assembled domain entities or computed views under explicit keys (`product:42`, `user:99:profile`, `timeline:99`). Deleting or refreshing `product:42` invalidates that entity cleanly across every endpoint that uses it. Good candidates include user sessions, rendered fragments, activity feeds, and user-graph data. <Src id="primer" />

### In-process (L1) vs. Distributed (L2) application caching

Sometimes a single celebrity key (`product:42`) receives 50,000 reads/s — saturating even the single Redis shard that owns it. A **two-tier (L1 + L2) application cache** solves this cleanly by separating fleet-wide capacity from local hot-key shielding:

- **L1 (in-process RAM on each app server):** Tiny capacity (e.g. top 1,000 hottest keys, 10–30 second TTL). Zero network hops (~100 ns) and scales linearly as you add app servers, at the cost of duplicating those few hot entries in every process and letting servers hold slightly different stale copies for up to 30 seconds.
- **L2 (distributed Redis / Memcached cluster):** Shared fleet-wide working set (tens to hundreds of GB across many nodes), consistent invalidation across all app servers, ~1 ms in-datacentre RTT. Every newly autoscaled app server immediately benefits from the warm L2 cluster without hitting the database cold.

When sizing L2 RAM, always estimate the **hot working set** (often the 10–20% of objects serving 80–95% of reads) plus ~30% headroom for memory fragmentation and key metadata, rather than trying to mirror 100% of disk storage in memory.

## Worked example

An e-commerce product page gets **20,000 requests/s** at peak. Each page needs:

1. Product images & JS bundles (200 KB total)
2. Product details (`product:42` — changes twice a day)
3. User's personalized cart badge (`cart:user_99` — private, changes on add/remove)
4. Live remaining stock count (`stock:42` — must be exact at checkout)

Watch how each piece lands on a **different caching layer**:

- **Images & JS → Browser cache + CDN** (`Cache-Control: public, max-age=31536000, immutable` on content-hashed URLs). Zero origin traffic after first fetch.
- **Product details → Distributed Redis (L2) + 15-second in-process L1** for the top 500 flash-sale products. At a 98% hit ratio, Postgres sees only `2% × 20,000 = 400 reads/s`.
- **Personalized cart badge → Distributed Redis (`cart:user_99`) with `Cache-Control: private, no-store`** on HTTP. Never touches the CDN or Varnish (zero privacy leak!), stays fast at ~1 ms across all stateless app servers.
- **Checkout stock deduction → Do NOT cache** — hits Postgres primary directly inside an ACID transaction so two users never buy the last item.

<Checkpoint
	prompt="If 20,000 product-page reads/s hit your L1+L2 cache with a combined 98% hit ratio, how many reads/s reach the Postgres database?"
	answer={400}
	unit="reads/s"
	tolerance={0.05}
	nudge="The database sees the 2% miss ratio (`1 - 0.98 = 0.02`). Multiply 20,000 by 0.02."
	explanation="20,000 × 0.02 = 400 reads/s — turning a 20,000 QPS spike into a gentle trickle for Postgres."
/>

## In the real world

- **MySQL 8.0 removed its Query Cache.** MySQL shipped a built-in SQL query cache for years, but a single global mutex and coarse table-level invalidation (any `INSERT` wiped every cached `SELECT` on that table) actually _hurt_ throughput on modern multi-core servers, so it was removed entirely in favor of object-level caches like Redis and InnoDB's buffer pool.
- **Facebook TAO (object-level graph cache).** Instead of caching raw MySQL queries, Facebook built TAO — a globally distributed, two-tier object/association cache tailored to social-graph entities (`user`, `post`, `likes`), serving billions of reads/s while shielding MySQL shards.
- **Netflix EVCache (Memcached) + local caches.** Netflix pairs regional Memcached clusters with small in-process caches for ultra-hot metadata (like show titles and artwork URLs) so a hot key never saturates one cache node.
- **Varnish at Wikipedia and The Guardian.** High-read content sites place Varnish reverse-proxy caches directly in front of origin app servers, serving anonymous article views in sub-milliseconds without executing PHP or Python.

## Trade-offs

- **Proximity vs. invalidation control.** Browser caches are fastest (0 ms) and cheapest, but you cannot purge them once shipped; CDN caches purge in seconds; Redis purges in <1 ms; DB buffer pools are always consistent with disk but sit farthest from the user.
- **In-process L1 vs. distributed L2.** In-process L1 gives nanosecond hits and zero network traffic, but duplicates RAM across every app server and drifts out of sync across hosts until TTL expires. Distributed L2 shares RAM cleanly and invalidates globally, at the cost of a ~1 ms network hop.
- **Caching vs. freshness complexity.** Every cache layer adds invalidation logic, staleness bounds, and failure modes (cold cache after restart). Never cache data where stale reads cause financial or inventory corruption. <Src id="primer" />

## Interview tips

- Walk the **5-layer stack top-to-bottom** (browser → CDN → reverse proxy → L1/L2 app cache → DB buffer pool) and explain _which_ data goes on _which_ layer.
- Explicitly call out **object-level caching over query-level caching** so invalidation stays clean.
- State what you will **NOT** cache (e.g. final payment/stock deduction, or `private, no-store` on CDN for user-specific responses).
- Mention **in-process L1 + distributed Redis L2** when the interviewer asks about celebrity hot keys overloading a single Redis shard.

**Common mistakes:**

- **Putting user-private data in a shared CDN or reverse-proxy cache** without `Cache-Control: private, no-store`.
- **Using local file-based caching on app servers**, breaking stateless horizontal scaling.
- **Caching raw SQL queries** instead of domain objects, creating an invalidation mess.
- **Saying "just add Redis"** without specifying what keys are stored, the TTL, and how stale data is acceptable.

## Common follow-up questions

### When should you NOT add an application cache (like Redis)?

<FollowUpProbe>

Skip an external cache when: (1) traffic is **write-heavy** with almost no repeated reads (every write just invalidates the cache, giving a near-0% hit ratio), (2) the dataset already fits inside the database's own RAM buffer pool and QPS is modest, or (3) **strict linearizability** is required on every read (like final bank-balance deduction) where stale reads are unacceptable.

</FollowUpProbe>

### How do you keep an in-process L1 cache from serving wildly stale data across 50 app servers?

<FollowUpProbe>

Keep L1 strictly for **hot, staleness-tolerant keys** with a **very short TTL** (5–30 seconds). If you need faster invalidation across all 50 servers, broadcast invalidation messages over **Redis Pub/Sub** (or Kafka) so every app server drops `product:42` from its local L1 map within milliseconds — keeping the short TTL as a safety net in case a pub/sub message drops.

</FollowUpProbe>

### Why did MySQL remove its built-in query cache, yet Postgres still benefits from `shared_buffers`?

<FollowUpProbe>

MySQL's query cache cached _exact SQL result sets_ behind a global lock and invalidated every query touching a table whenever any single row changed. Postgres's `shared_buffers` (and InnoDB's buffer pool) caches **raw 8 KB disk pages** directly underneath the query engine — so updates mutate pages cleanly in memory without invalidating unrelated queries or contending on a global SQL-string hash table.

</FollowUpProbe>

### How do you choose between Redis and Memcached for an application cache?

<FollowUpProbe>

Both deliver sub-millisecond in-memory key-value caching. **Memcached** is multi-threaded, ultra-simple, and memory-efficient for plain string/blob caching with slab-based LRU. **Redis** adds rich data structures (sorted sets for leaderboards, hashes, lists, streams, Lua scripts), optional persistence/replication, and pub/sub — making Redis the default choice in most modern architectures unless you specifically need Memcached's multi-threaded raw key-value scaling.

</FollowUpProbe>

## Go deeper

- [The System Design Primer: Cache](https://github.com/donnemartin/system-design-primer#cache): overview of client, CDN, web server, database, and application caching layers.
- [Facebook TAO: Facebook's Distributed Data Store for the Social Graph (USENIX ATC 2013)](https://www.usenix.org/conference/atc13/technical-sessions/presentation/bronson): production blueprint for object-level distributed caching at massive scale.
- [MySQL 8.0: Retiring Support for the Query Cache](https://dev.mysql.com/blog-archive/mysql-8-0-retiring-support-for-the-query-cache/): why query-level caching breaks down under concurrent writes.

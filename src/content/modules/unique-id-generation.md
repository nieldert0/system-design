---
slug: unique-id-generation
title: Unique ID generation
section: availability
upgraded: true
socratic: true
readFirst:
  - federation-sharding-denormalization
  - back-of-the-envelope
sources:
  - id: twitter-snowflake
    title: Twitter Engineering, Announcing Snowflake
    url: https://blog.x.com/engineering/en_us/a/2010/announcing-snowflake
    license: All rights reserved
    use: reworded
  - id: rfc-9562
    title: IETF RFC 9562, Universally Unique IDentifiers (UUIDv7)
    url: https://datatracker.ietf.org/doc/html/rfc9562
    license: All rights reserved
    use: reworded
  - id: flickr-tickets
    title: 'Flickr Engineering, Ticket Servers: Distributed Unique Primary Keys on the Cheap'
    url: https://code.flickr.net/2010/02/08/ticket-servers-distributed-unique-primary-keys-on-the-cheap/
    license: All rights reserved
    use: reworded
quiz:
  - prompt: Why does random UUIDv4 hurt write performance when used as a primary key in a B-tree database like MySQL InnoDB?
    options:
      - Databases cannot store 128-bit values
      - Random UUIDv4 keys insert into random B-tree leaf pages, causing frequent page splits, poor buffer-pool locality, and write amplification
      - UUIDv4 collides every 1,000 inserts
      - UUIDv4 requires a central coordinator
    correct: 1
    explanation: Random primary keys scatter writes across the entire B-tree instead of appending cleanly at the right edge.
  - prompt: How does Twitter Snowflake guarantee unique IDs across 1,024 servers with zero per-request network coordination?
    options:
      - Every server queries a single MySQL row on every request
      - Each server embeds its unique 10-bit datacenter/worker ID alongside a 41-bit millisecond timestamp and 12-bit local sequence counter
      - It hashes the client's IP address
      - It uses random numbers only
    correct: 1
    explanation: Disjoint worker IDs guarantee two servers can never produce the same 64-bit value even in the exact same millisecond.
  - prompt: With a 12-bit sequence number per millisecond, how many IDs can a single Snowflake worker generate per second?
    options:
      - 4,096 per second
      - 40,960 per second
      - About 4.09 million per second (4,096 per ms)
      - 12,000 per second
    correct: 2
    explanation: 2^12 = 4,096 IDs per millisecond × 1,000 ms/s = 4,096,000 IDs/s per worker.
  - prompt: What is the classic operational hazard of timestamp-based ID generators like Snowflake?
    options:
      - Running out of disk space
      - Clock skew / NTP jumping backwards, which could regenerate an already-used timestamp + sequence pair unless detected and handled
      - SQL injection
      - DNS propagation lag
    correct: 1
    explanation: If the system clock steps backward, Snowflake must refuse or wait until the clock catches up (or rotate worker IDs) to avoid duplicates.
  - prompt: How does UUIDv7 improve on UUIDv4?
    options:
      - UUIDv7 is 32 bits instead of 128 bits
      - UUIDv7 puts a 48-bit Unix millisecond timestamp in the high bits followed by random bits, making it time-sortable and B-tree friendly without needing worker ID coordination
      - UUIDv7 requires ZooKeeper
      - UUIDv7 is strictly contiguous with zero gaps
    correct: 1
    explanation: UUIDv7 combines time-ordered B-tree locality with zero worker-ID coordination, at the cost of 128 bits (vs. Snowflake's 64 bits).
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import SnowflakeIdFlow from '#lib/diagrams/SnowflakeIdFlow.svelte';
</script>

On a single database, `AUTO_INCREMENT` hands out unique IDs effortlessly. The moment you shard across 16 databases or run 100 stateless app servers across multiple regions, you need a distributed ID generator that is **globally unique**, **fast without central bottlenecks**, **compact**, and **roughly time-ordered** so database B-tree indexes stay healthy.

## What it is

A **distributed unique ID generator** produces globally unique primary keys (`tweet_id`, `order_id`, `message_id`, `event_id`) across many independent servers without colliding. In system design interviews, you will almost always evaluate five requirements:

1. **Global uniqueness:** No two records ever receive the same ID across servers or regions.
2. **Numeric & compact (usually 64-bit `BIGINT`):** Compact keys shrink primary keys, foreign keys, and every secondary index in RAM.
3. **Roughly time-sortable (k-sorted):** Newer IDs are larger than older IDs, so B-tree inserts append cleanly to the right edge and `ORDER BY id DESC` doubles as chronological sorting.
4. **High throughput & low latency:** Tens of thousands to millions of IDs/s with zero single point of failure.
5. **Non-guessability (sometimes):** Public URLs/orders may need shuffling or random bits so competitors cannot scrape `order_1001`, `order_1002` to count your daily sales.

## How it works

### Approach 1: Multi-master SQL `AUTO_INCREMENT` (offset/step) & Ticket Servers

You can run `k` SQL servers where Server 1 generates `1, 1+k, 1+2k...` and Server 2 generates `2, 2+k, 2+2k...` (`auto_increment_increment = k`, `auto_increment_offset = i`). Flickr famously ran two MySQL "ticket servers" (odd IDs on Server A, even IDs on Server B) using `REPLACE INTO tickets64` for years. <Src id="flickr-tickets" />

- **Pros:** Simple, numeric 64-bit, no clock-skew dependency.
- **Cons:** Hard to add/remove servers later without changing `k`, not strictly time-ordered across servers if one server is busier, and still introduces a network hop per ID unless combined with **range allocation** (reserving blocks of 1,000 IDs at a time in server RAM, as in [Design a URL shortener](/modules/url-shortener)).

### Approach 2: Random UUIDv4 vs. Time-Ordered UUIDv7

<SocraticStep
label="Spot the hidden B-tree cost"
prompt="A team switches their 500-million-row MySQL InnoDB `orders` table from 64-bit `BIGINT` to random 128-bit **UUIDv4** so stateless app servers can generate IDs with zero coordination. Write throughput suddenly drops by 3x and buffer-pool cache misses skyrocket. Why?"
options={[
'Random UUIDv4 values insert into random leaf pages across the entire B-tree, causing constant page splits, random disk I/O, and poor buffer-pool locality — AND 128-bit keys double primary/secondary index size',
'UUIDv4 requires calling a central ZooKeeper node on every insert',
'UUIDv4 strings collide after 1 million rows'
]}
correct={0}
nudge="In a clustered B-tree index (like InnoDB), rows are physically stored in primary-key order. Where does a sequential/time-ordered ID insert vs. a completely random UUIDv4?"
devilsAdvocate={{
		prompt: 'How does **UUIDv7** (RFC 9562) keep UUIDv4\'s zero-coordination simplicity while fixing the B-tree page-split problem?',
		options: [
			'UUIDv7 puts a 48-bit Unix millisecond timestamp in the high bits and 74 random bits in the low bits — so inserts append cleanly to the right edge of the B-tree with zero worker-ID coordination',
			'UUIDv7 shrinks UUIDs down to 32 bits'
		],
		correct: 0,
		note: 'UUIDv7 (and ULID) gives you B-tree locality + zero worker-ID management, trading only 128-bit size vs. Snowflake\'s 64-bit BIGINT.'
	}}
>

- **UUIDv4** (128 bits, 122 random bits) needs zero coordination and is unguessable, but random insertion scatters writes across B-tree leaf pages (triggering page splits and flushing hot RAM buffer pools) and takes twice the space of a 64-bit integer.
- **UUIDv7** (IETF RFC 9562) puts a **48-bit millisecond timestamp** first followed by random bits: zero worker-ID configuration, virtually zero collision risk, and append-friendly B-tree writes! <Src id="rfc-9562" /> Its only downside vs. Snowflake is size (128 bits vs. 64 bits).

</SocraticStep>

### Approach 3: Twitter Snowflake (64-bit time-ordered IDs)

When you specifically need **64-bit `BIGINT`** keys (half the index size of 128-bit UUIDs) at massive throughput with **zero per-request network calls**, **Twitter Snowflake** is the classic design: <Src id="twitter-snowflake" />

- **1 bit:** Sign bit (always `0` so the integer stays positive in signed 64-bit SQL types).
- **41 bits:** Milliseconds since a custom epoch (e.g. `2025-01-01`). `2^41 ms ≈ 69.7 years`.
- **10 bits:** Node identity (typically **5 bits datacenter ID + 5 bits worker ID** = up to **1,024 independent generators**; assigned at boot via ZooKeeper/etcd or Kubernetes StatefulSet ordinal).
- **12 bits:** Per-millisecond sequence counter (`0..4,095`), reset to `0` each new millisecond.

<SnowflakeIdFlow />

Every generator produces up to **4,096 unique IDs per millisecond** (~4.09 million/s per worker, or **4+ billion/s** across 1,024 workers) completely in local memory with zero network round trips!

### Handling clock skew (NTP jumping backwards)

Because Snowflake relies on the local wall clock, an **NTP step backward** (say by 50 ms) could cause a worker to revisit a millisecond it already issued IDs for and emit duplicates. Production Snowflake implementations defend against this in three ways:

1. **Small backward drift (<5–10 ms):** Pause/wait until `now >= last_timestamp` before issuing the next ID.
2. **Large backward drift (>10 ms):** Refuse to generate IDs, alert on-call, and fail the health check so the load balancer routes traffic to healthy workers (or use a **monotonic logical clock** / backup worker ID bits).
3. **Never step clocks backward in production:** Configure NTP (`chrony` / `ntpd`) to **slew** (gradually slow down) clocks instead of stepping them backwards abruptly.

## Worked example

You are designing the ID generator for a global messaging platform expecting **500,000 messages/s** at peak across **4 regions**, requiring **64-bit `BIGINT`** primary keys (`message_id`) sorted chronologically inside each channel.

**Step 1, verify Snowflake bit budgets.**

- **Lifespan (41-bit timestamp):** `2^41 ms ÷ (1,000 × 86,400 × 365.25) ≈ 69.7 years` from your custom launch epoch (`2026-01-01` → lasts until `2095`).
- **Regional & worker capacity (10 bits):** Split as **3 bits region ID** (up to 8 regions, plenty for 4) + **7 bits worker ID** (up to 128 ID-generator pods per region).
- **Per-worker throughput (12-bit sequence):** `2^12 = 4,096 IDs/ms = 4.096M IDs/s` per worker.

<Checkpoint
	prompt="If 1 Snowflake worker generates up to 4,096 IDs per millisecond, how many IDs per SECOND can a single worker generate at maximum?"
	answer={4096000}
	unit="IDs/s"
	tolerance={0.05}
	nudge="There are 1,000 milliseconds in 1 second. Multiply 4,096 IDs/ms by 1,000."
	explanation="4,096 × 1,000 = 4,096,000 IDs/s from just ONE worker! Even 2 workers per region (for redundancy) have 16x headroom for 500,000 messages/s."
/>

**Step 2, embed ID generation as a library or local sidecar.** Instead of making every app server pay a network RPC to a central ID service, embed the Snowflake generator directly inside each app server (or sidecar) and assign each pod a unique `(region_id, worker_id)` lease from **etcd** on startup. If a pod crashes, its lease expires after a safe grace period before another pod reuses that `worker_id`.

**Step 3, check sequence exhaustion & clock skew.** If a single worker ever hits 4,096 IDs within the same millisecond (unlikely at 500k/s spread across pods), it spins/waits <1 ms for the next millisecond tick. Configure `chrony` with slew-only clock sync and fail-fast on backward jumps >10 ms.

## In the real world

- **Twitter (X) Snowflake & Discord.** Twitter created Snowflake in 2010 when migrating tweets from MySQL to Cassandra; Discord uses the exact same 64-bit Snowflake format (with Discord's 2015 epoch) for every user, channel, and message ID, letting clients even extract the exact creation timestamp right out of any ID!
- **Instagram's PostgreSQL 64-bit IDs.** Instagram packed **41 bits timestamp + 13 bits logical shard ID + 10 bits auto-increment sequence** inside a PostgreSQL PL/pgSQL function — giving every ID built-in shard routing (`id >> 10 & 0x1FFF` tells you which shard owns the row!).
- **Sonyflake (Go).** Sony's variant tweaks the bit budget to **39 bits in 10 ms units (~174 years lifespan) + 8 bits sequence (25,600 IDs/s per machine) + 16 bits machine ID (65,536 machines)** — better suited for huge fleets of smaller containers where 1,024 worker IDs isn't enough.
- **PostgreSQL 18 native `uuidv7()`.** Modern Postgres and application runtimes increasingly adopt **UUIDv7** as the zero-ops default whenever 128-bit keys are acceptable, eliminating worker-ID coordination and clock-skew operational risk for all but the most index-size-sensitive tables.

## Trade-offs

| Approach                | Size    | Time-sorted?    | Coordination needed   | Main trade-off                                       |
| ----------------------- | ------- | --------------- | --------------------- | ---------------------------------------------------- |
| **DB `AUTO_INCREMENT`** | 64-bit  | Yes (single DB) | Central DB            | Single-node bottleneck; collides across shards       |
| **Range Allocation**    | 64-bit  | Roughly         | Low (1 call / 1k IDs) | Unused gaps on crash; needs shuffle if public        |
| **UUIDv4**              | 128-bit | No (random)     | None                  | Poor B-tree locality (page splits) + 2× index RAM    |
| **UUIDv7 / ULID**       | 128-bit | Yes (48-bit ms) | None                  | 2× index size vs. 64-bit `BIGINT`                    |
| **Snowflake**           | 64-bit  | Yes (41-bit ms) | Worker ID assignment  | Clock-skew sensitivity; leaks creation time & volume |

## Interview tips

- **Start by asking two clarifying questions:** (1) Must IDs fit in **64-bit integers** (and be time-sortable)? (2) Can IDs be **publicly guessable** (leaking timestamps/order volume)?
- Default answers:
  - Need **64-bit `BIGINT` + time-sorted + high throughput** → **Snowflake** (recite the exact 1 + 41 + 10 + 12 bit layout and verify ~69 years + 4,096/ms).
  - **128-bit is fine + want zero ops/coordination** → **UUIDv7** (explain why it beats UUIDv4 for B-tree indexes).
  - Need **short URL-safe non-guessable keys** → **Range allocation + bijective shuffle + base62** (as in [Design a URL shortener](/modules/url-shortener)).
- Always mention **clock skew / NTP backward jumps** and **how worker IDs are assigned uniquely** (etcd/ZooKeeper lease or K8s StatefulSet) when proposing Snowflake.

**Common mistakes:**

- **Recommending UUIDv4 as a clustered primary key** without noting B-tree page-split overhead.
- **Using Snowflake without mentioning NTP clock-skew handling** or worker-ID assignment.
- **Exposing raw Snowflake IDs publicly on sensitive URLs** without realizing anyone can extract exact timestamps and estimate your business volume.
- **Forgetting the custom epoch** — using raw Unix epoch (`1970`) wastes 56+ of Snowflake's 69 years immediately!

## Common follow-up questions

### Why must Snowflake use a custom epoch (like `2026-01-01`) instead of Unix epoch (`1970-01-01`)?

<FollowUpProbe>

41 bits of milliseconds only spans **~69.7 years** (`2^41 ms`). Starting from Unix epoch `1970-01-01` means 56+ years are already gone, leaving barely 13 years before your 41-bit timestamp overflows! Choosing a custom epoch near your launch date (`2026-01-01`) gives you the full ~70 years of runway (until 2095).

</FollowUpProbe>

### What if you have 10,000 ephemeral Kubernetes pods — won't Snowflake's 10-bit worker ID (1,024 max) run out?

<FollowUpProbe>

Yes! Two clean fixes: (1) **Don't embed Snowflake in all 10,000 app pods** — run a small dedicated pool of ~10–20 ID-generator pods (each issuing 4M IDs/s, or handing out batches of 1,000 IDs to app pods), OR (2) **Adjust the bit split** like **Sonyflake** (e.g. 39 bits in 10 ms units + 16-bit machine ID = 65,536 nodes + 8-bit sequence), OR (3) switch to **UUIDv7** which needs zero worker IDs.

</FollowUpProbe>

### Does Snowflake guarantee STRICT global time ordering across two different servers?

<FollowUpProbe>

No — only **rough (k-sorted) time ordering**. Because physical clocks on Server A and Server B can drift by a few milliseconds under NTP, an ID generated on Server B 2 ms later can have a slightly smaller timestamp than one generated on Server A. That is completely fine for B-tree index locality and timeline feeds; if you need strict causal ordering within one conversation, use a single-shard sequence or logical clock (Lamport/HLC).

</FollowUpProbe>

### What if a competitor scrapes our public `order_id` Snowflake values to see how many orders per minute we process?

<FollowUpProbe>

Snowflake IDs reveal the exact millisecond timestamp and per-worker sequence count. Keep Snowflake as your **internal primary key** (for fast 64-bit B-tree joins) and expose a separate public opaque identifier (a **UUIDv4**, or a **bijectively encrypted/shuffled** version of the Snowflake ID using a 64-bit Feistel/Speck cipher) in external URLs and APIs.

</FollowUpProbe>

## Go deeper

- [Twitter Engineering: Announcing Snowflake (2010)](https://blog.x.com/engineering/en_us/a/2010/announcing-snowflake): the original design motivation and bit layout for 64-bit k-sorted IDs.
- [IETF RFC 9562: UUID Version 7](https://datatracker.ietf.org/doc/html/rfc9562): the modern standard for time-ordered 128-bit UUIDs that eliminate UUIDv4 B-tree fragmentation.
- [Instagram Engineering: Sharding & IDs at Instagram](https://instagram-engineering.com/sharding-ids-at-instagram-1cf5a71e5a5c): embedding a 13-bit logical shard ID directly inside a 64-bit time-sorted primary key.

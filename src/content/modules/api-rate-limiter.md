---
slug: api-rate-limiter
title: Design an API rate limiter
section: case-studies
upgraded: true
socratic: true
readFirst:
  - rate-limiting
  - reverse-proxies-api-gateways
  - where-to-cache
sources:
  - id: wiki-rl
    title: Wikipedia, Rate limiting
    url: https://en.wikipedia.org/wiki/Rate_limiting
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-tb
    title: Wikipedia, Token bucket
    url: https://en.wikipedia.org/wiki/Token_bucket
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-redis
    title: Wikipedia, Redis
    url: https://en.wikipedia.org/wiki/Redis
    license: CC BY-SA 4.0
    use: reworded
  - id: mdn-429
    title: MDN Web Docs, 429 Too Many Requests
    url: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/429
    license: CC BY-SA 2.5
    use: reworded
quiz:
  - prompt: Why keep the counters in a shared store like Redis instead of in each server's memory?
    options:
      - Redis is the only database that can count
      - With many limiter servers, a shared counter makes the limit global
      - Memory cannot hold integers
      - It removes the need for a 429
    correct: 1
    explanation: Per-server counters would let a client get N times the limit by spreading requests.
  - prompt: Why must the increment be atomic?
    options:
      - So two concurrent requests cannot both read the old count and slip over the limit
      - It makes Redis cheaper
      - HTTP requires it
      - So the key never expires
    correct: 0
    explanation: Read-then-write from two servers races; INCR does both in one step.
  - prompt: What is the weakness of a fixed window counter?
    options:
      - It needs a database per user
      - It cannot return 429
      - It uses too much memory
      - A burst at the end of one window plus the start of the next can allow up to twice the limit
    correct: 3
    explanation: Sliding windows or a token bucket smooth that edge.
  - prompt: What should the limiter do if Redis is down?
    options:
      - Always crash
      - Delete every counter
      - Decide in advance whether to fail open (allow) or fail closed (reject)
      - Send every request to Redis anyway
    correct: 2
    explanation: Most public APIs fail open, so a limiter outage does not become a full outage.
  - prompt: What does a client get when it is over the limit?
    options:
      - 429 Too Many Requests, often with a Retry-After header
      - 500 Internal Server Error
      - 301 Moved Permanently
      - A dropped connection with no response
    correct: 0
    explanation: Retry-After tells well-behaved clients when to come back.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import RateLimiterFlow from '#lib/diagrams/RateLimiterFlow.svelte';
</script>

This case study turns the algorithms from [Rate limiting](/modules/rate-limiting) into a distributed, low-latency service that enforces global limits across a fleet of API gateways without becoming a bottleneck or single point of failure. It follows the four-step structure from [How to approach a design interview](/modules/approach-a-design-interview).

## What it is

An **API rate limiter** sits at the edge of your platform and caps how many requests a caller (identified by API key, user ID, or client IP) can make within a time window. <Src id="wiki-rl" /> Without one, a single buggy client retry loop, runaway scraper, or credential-stuffing attack can exhaust backend threads and database connections and take down every other customer on the platform.

The hard engineering questions are not writing an `if (count > limit)` check on one server, but: **how to enforce one global count accurately across dozens of gateways in under 2 ms**, **how to prevent race conditions under concurrency**, **which algorithm balances memory and burst fairness**, and **what happens when the counter store itself goes down**.

## Requirements

**Step 1, pin down scope before drawing boxes.**

Functional requirements:

- Enforce configurable limits per caller identity (API key, `user_id`, or IP) and per endpoint/plan (for example: Free tier = 100 req/min on `GET /items`, Pro tier = 2,000 req/min, `POST /login` = 5 req/min per IP).
- Reject over-limit requests immediately with `429 Too Many Requests` and standard headers (`X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, `Retry-After`). <Src id="mdn-429" />
- Support hot-reloading limit rules (e.g. upgrading a customer's plan or tightening a limit during an attack) within seconds without restarting gateways.

Non-functional requirements:

- **Ultra-low latency:** Add at most **1–2 ms** at p99 to every allowed request, since the limiter sits on the hot path of 100% of API traffic.
- **High availability:** A rate-limiter outage must never silently crash the entire API; the failure policy (**fail-open** vs. **fail-closed**) must be explicit per endpoint.
- **Distributed accuracy:** Limits must apply globally across all API gateways (tolerating minor multi-region eventual drift when explicitly scoped).
- **Minimal memory footprint:** Track millions of active callers cheaply in RAM.

Out of scope for now: full L3/L4 volumetric DDoS mitigation (handled upstream by Cloudflare/AWS Shield) and complex billing/metering invoices.

## Capacity estimates

Let the numbers dictate Redis shard count and RAM sizing:

- **Traffic:** **100,000 requests/s** average across the API gateway fleet, **300,000 requests/s** at peak. Every single request triggers 1 rate-limit check.
- **Active callers:** 10 million daily active callers (API keys / IPs), with ~2 million active in any rolling 1-minute window.
- **Memory per active caller:** A token bucket or sliding-window counter needs a key string (~40 bytes, e.g. `rl:pro:key_98a1:orders`) plus 2 integers (tokens + timestamp, ~16 bytes) and Redis hash/key overhead (~100 bytes total — call it **200 bytes** safely).
- **Total RAM:** 2 million active keys × 200 bytes = **400 MB**. Even if all 10 million daily callers are active simultaneously with 5 endpoint rules each (50M keys × 200 B), that is **10 GB** — easily fitting in RAM across a small Redis cluster!
- **Redis throughput:** One Redis node handles roughly **100,000 simple ops/s** (or ~50,000 Lua script ops/s at comfortable 50% headroom).

<Checkpoint
	prompt="At 300,000 peak rate-limit checks/s and 50,000 safe Lua ops/s per Redis shard (50% headroom), what is the minimum number of Redis shards needed?"
	answer={6}
	unit="shards"
	tolerance={0.2}
	nudge="Divide 300,000 peak checks/s by 50,000 safe ops/s per Redis shard."
	explanation="300,000 / 50,000 = 6 Redis shards minimum (teams typically provision 8 shards + 1 replica per shard for failover headroom)."
/>

The takeaway for the interviewer: **memory is tiny (~1–10 GB), so Redis cluster sizing is driven by peak ops/s (~300k/s → 6–8 shards), not RAM.**

## API

Externally, callers never invoke the rate limiter directly — it runs transparently inside the API gateway and returns standard headers on every HTTP response:

```http
HTTP/1.1 200 OK
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 42
X-RateLimit-Reset: 1733500860
```

When the caller exceeds their quota:

```http
HTTP/1.1 429 Too Many Requests
Retry-After: 18
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1733500860
Content-Type: application/json

{ "error": "rate_limit_exceeded", "retry_after_seconds": 18 }
```

Internally, an admin control plane manages rules:

```http
PUT /internal/v1/rate-limit-rules/{rule_id}
{ "match": { "plan": "pro", "route": "POST /v1/orders" },
  "algorithm": "token_bucket",
  "capacity": 200,
  "refill_per_second": 50,
  "fail_mode": "open" }
```

## Data model

Two distinct data stores carry the design:

1. **Rule configuration store (PostgreSQL / etcd + local in-process cache on gateways):** Stores a few hundred or thousand limit rules (`rule_id`, `plan`, `route_pattern`, `capacity`, `refill_rate`, `fail_mode`). Gateways load rules into local RAM on boot and refresh via pub/sub or 10-second polling — **zero network calls** to look up which rule applies to a request.
2. **Live counter state (sharded Redis Cluster):** Stores ephemeral per-caller state with automatic TTL expiry so idle callers self-clean from RAM:

```text
# Token bucket state stored as a Redis Hash (or 2 keys) per (caller, rule):
KEY:   rl:{caller_id}:{rule_id}
FIELD: tokens          -> 42.5       (current available tokens)
FIELD: last_refill_ms  -> 1733500842100
TTL:   2 * (capacity / refill_rate)  (auto-evicts idle callers)
```

## High-level design

**Step 2, draw the boxes.** Clients hit a <Term id="load-balancer">load balancer</Term> fronting stateless **API Gateways** (Envoy, Kong, or Nginx with a rate-limiter middleware/sidecar). For every incoming request:

1. The gateway authenticates the caller (`api_key` / `user_id` / IP) and matches the applicable rule from its **local in-memory rule cache** (microseconds, no I/O).
2. The gateway sends a single atomic **Redis Lua script** call to the Redis shard owning `rl:{caller_id}:{rule_id}` (sharded via hash slot / <Term id="consistent-hashing">consistent hashing</Term>).
3. Redis executes the check-and-decrement atomically in ~0.3–1 ms and returns `(allowed, remaining, retry_after)`.
4. If allowed, the gateway forwards the request to the upstream backend service with `X-RateLimit-*` headers attached.
5. If denied, the gateway immediately returns **`429 Too Many Requests`** with `Retry-After` — the backend service and database never see a single rejected packet.

<RateLimiterFlow />

## How it works

**Step 3, the core request path.** Keeping the limiter inside the API gateway (rather than inside every individual microservice) centralizes enforcement, protects _all_ downstream services uniformly, and avoids language-specific drift across Go, Python, and Java teams. <Src id="wiki-rl" /> Storing counters in a shared in-memory Redis cluster ensures that a caller whose requests round-robin across 50 gateways is still held to **one global limit**, while Redis's single-threaded command loop + Lua scripting eliminates concurrency races. <Src id="wiki-redis" />

**Step 4, scale and resilience.** Sharding Redis by `caller_id` spreads 300,000 ops/s evenly across 6–8 shards. Rules live in local gateway RAM so rule lookups cost zero I/O, and explicit **fail-open / fail-closed** policies prevent a Redis outage from cascading into a full platform outage. In addition to per-caller request quotas, mature API gateways layer **concurrency limits** (capping in-flight slow requests per tenant) and **fleet-wide load shedding** (dropping low-priority background traffic first when backend saturation climbs), ensuring that even a flood of legitimate, within-quota callers cannot overwhelm downstream databases.

## Deep dives

### 1. Choosing the right algorithm (and the fixed-window edge bug)

<SocraticStep
label="Spot the fixed-window flaw"
prompt="Your API limit is 100 requests per minute using a fixed-window counter (`rl:user42:12:00`, `rl:user42:12:01`). A scraper sends 100 requests at `12:00:59` and another 100 requests at `12:01:01`. How many requests did your backend just absorb in 2 seconds?"
options={[
'200 requests (2x the allowed 100/min limit) because the burst straddled the minute boundary',
'100 requests — fixed windows always cap any 60-second span at 100',
'0 requests — the limiter blocks requests near minute boundaries'
]}
correct={0}
nudge="Count the requests in `12:00` (100 at 12:00:59 -> allowed!) and the requests in `12:01` (100 at 12:01:01 -> allowed!). Both happen within 2 seconds of each other."
>

- **<Term id="fixed-window-counter">Fixed window counter</Term>:** Simplest (1 integer `INCR` + `EXPIRE`), tiny RAM, but allows **up to 2× burst spikes** across window boundaries.
- **Sliding window log:** Stores every request timestamp in a Redis Sorted Set (`ZADD` + `ZREMRANGEBYSCORE` + `ZCARD`). 100% exact, but **expensive in RAM** (a caller allowed 10,000 req/min stores 10,000 timestamps!).
- **Sliding window counter (weighted approximation):** Keeps only **2 counters** (previous window + current window) and weights the previous window by the overlap fraction (`prev_count × (1 - elapsed/window) + curr_count`). Tiny RAM (2 integers) and smooths boundary spikes cleanly (~0.003% error in Cloudflare's production measurements).
- **Token bucket (recommended default for APIs):** Each caller has a bucket of size `capacity` refilling at `refill_rate` tokens/s. Allows short, legitimate bursts up to `capacity` while capping sustained rate cleanly, using only **2 numbers** (`tokens`, `last_refill_ms`) in RAM. <Src id="wiki-tb" />

</SocraticStep>

### 2. Why atomic Redis Lua scripts are non-negotiable

Suppose Gateway A and Gateway B both receive a request from `user_42` at the exact same millisecond when `tokens = 1`. If each gateway runs `GET tokens` → computes `1 - 1 = 0` in app code → runs `SET tokens 0`, **both gateways read `1` and allow both requests** (a classic read-modify-write race condition).

Running the token-bucket refill + check + decrement inside a **single Redis Lua script** (or `EVALSHA`) executes atomically on Redis's single-threaded event loop: no other command can interleave between reading `tokens` and decrementing it, AND it completes in **1 network round trip** instead of 2–3.

### 3. Fail-open vs. fail-closed (when Redis goes down)

If a Redis shard becomes unreachable or times out (strict **5–10 ms** timeout on the limiter client so a stuck Redis never freezes gateways!):

- **Fail-open (default for public read/commerce APIs):** Log/alert loudly and **allow** requests through (optionally falling back to a conservative local in-memory per-gateway limit so one attacker still can't melt the backend). A rate-limiter glitch should never take down a revenue-generating API.
- **Fail-closed (security/cost-critical endpoints):** Reject requests on endpoints like `POST /login` (brute-force protection), SMS OTP sending (SMS-pumping fraud), or expensive LLM generation endpoints where failing open causes immediate security or financial damage.

## Bottlenecks and scaling

- **Redis throughput & sharding:** At 300k checks/s, shard Redis Cluster by `caller_id` across 6–8 primaries (each with a replica for automatic failover). Because every check touches only 1 key, there are **zero cross-shard operations**.
- **Hot caller / DDoS key:** If a single attacker fires 100,000 req/s from one IP, even rejecting it hits the same Redis shard 100k times/s. Fix it with a **local short-lived deny cache** on each gateway: once Redis denies `caller_X` for 18 seconds, the gateway caches "deny `caller_X` for 1 second" locally in RAM, shedding 99% of repeat attack traffic without touching Redis at all!
- **Multi-region global limits:** Running synchronous Redis across US, EU, and Asia adds 80–150 ms to every request — unacceptable! Instead, give each region its own local Redis cluster: either route each customer to a **home region** (sticky routing), or use **async counter syncing / local quota budgets** (each region gets a dynamic share of the global quota and syncs deltas every 1–5 seconds, trading slight temporary overage for <1 ms local checks).
- **Gateway-side batching (extreme scale):** At millions of RPS, gateways can reserve small **token batches** (e.g. 10 tokens at a time) from Redis locally in RAM, cutting Redis RPCs by 10× at the cost of tiny temporary imprecision.
- **Observability and shadow mode:** Before enabling a brand-new rate limit in production, run it in **shadow (dry-run) mode** — executing the exact Redis Lua checks and emitting metrics on which API keys _would_ have received `429` without actually blocking traffic. That catches misconfigured partner limits or accidental internal-service throttling before turning enforcement on.

## Trade-offs

| Algorithm                  | State per caller        | Boundary bursts              | Memory   | Best for                                   |
| -------------------------- | ----------------------- | ---------------------------- | -------- | ------------------------------------------ |
| **Fixed window**           | 1 integer               | Up to 2× limit               | Lowest   | Coarse quotas, simple internal limits      |
| **Sliding window log**     | All timestamps          | Exact (none)                 | High     | Low-rate strict limits (e.g. 5 logins/min) |
| **Sliding window counter** | 2 integers              | Smoothed (~exact)            | Very low | High-volume smooth HTTP rate limiting      |
| **Token bucket**           | 2 numbers (tokens + ts) | Controlled up to bucket size | Very low | General public APIs allowing brief bursts  |

- **Centralized Redis vs. local gateway counters:** Centralized Redis enforces exact global limits across all gateways at the cost of a ~1 ms network hop; local counters cost ~100 ns per check but let callers multiply limits by `N` gateways unless synced asynchronously. <Src id="wiki-rl" />
- **Fail-open vs. fail-closed:** Uptime vs. strict protection during a limiter outage. Always define this policy explicitly per route rather than globally so revenue endpoints stay up while sensitive auth endpoints stay protected. <Src id="wiki-rl" />

## Interview tips

- Clarify **who** is limited (API key, user ID, IP), **where** the limiter lives (API gateway), and **what** happens on Redis outage (fail-open vs. fail-closed) in the first 5 minutes.
- Do the sizing math out loud: **memory is small (~400 MB–10 GB); peak ops/s (300k/s) is what determines Redis shard count (6–8 shards)**.
- Always specify **atomic Redis Lua scripts** (`EVALSHA`) to prevent read-modify-write race conditions in 1 RTT.
- Mention **local 1-second deny caching** for abusive callers and **multi-region local Redis + async sync** to show senior-level production depth.

**Common mistakes:**

- **Doing `GET` then `SET` from gateway code**, introducing race conditions under concurrent requests.
- **Choosing Sliding Window Log for high-rate limits** (e.g. 10,000 req/min × 1M users = 10 billion timestamps in RAM!).
- **Forgetting a tight Redis client timeout (5–10 ms)**, letting a hung Redis node freeze every API gateway thread.
- **Calling a single global US Redis from EU and Asia**, adding 150 ms to every API call.

## Common follow-up questions

### How do you enforce a strict global rate limit across US, EU, and Asia without adding 150 ms latency?

<FollowUpProbe>

You cannot have both <1 ms latency AND 100% strict global accuracy across oceans simultaneously (speed of light!). In practice, teams either (1) **pin each API key to a home region** when global routing allows, or (2) run **local Redis clusters in each region** that synchronize counter deltas asynchronously every few seconds (or allocate per-region sub-quotas dynamically), accepting brief small overages during cross-region bursts in exchange for <1 ms local checks.

</FollowUpProbe>

### How do you prevent a single abusive IP sending 100,000 req/s from melting the one Redis shard holding its counter?

<FollowUpProbe>

Add a **short-lived local deny cache** inside each API gateway (and/or upstream edge WAF/Cloudflare). The moment Redis returns `429 (Retry-After: 18s)` for `ip_X`, the gateway caches a 1–5 second local deny entry in RAM and immediately rejects subsequent packets from `ip_X` in nanoseconds without sending another command to Redis.

</FollowUpProbe>

### Why is a Redis Lua script better than `MULTI/EXEC` transactions for a token bucket?

<FollowUpProbe>

A token bucket needs to **read** the current tokens and last refill timestamp, **compute** how many new tokens to add based on current time, **branch** (`if tokens >= 1`), and **write** the updated state — all atomically. Redis `MULTI/EXEC` queues commands blindly without conditional branching on read values (requiring `WATCH` optimistic retries that fail under contention). A Lua script executes the read-compute-branch-write atomically in **one single round trip** with zero retries.

</FollowUpProbe>

### Should rate-limiting rules use the gateway's clock or Redis's clock?

<FollowUpProbe>

Use **Redis's own clock** (or pass a synchronized timestamp carefully, though `redis.call('TIME')` inside a Lua script gives one consistent clock per shard) so clock skew between 50 different API gateways cannot cause negative elapsed time or premature token refills.

</FollowUpProbe>

## Go deeper

- [Stripe Engineering: Scaling your API with rate limiters](https://stripe.com/blog/rate-limiters): real-world breakdown of request limiters, concurrency limiters, fleet usage load shedders, and Redis-backed enforcement.
- [Cloudflare Blog: How we built rate limiting capable of scaling to millions of domains](https://blog.cloudflare.com/counting-things-a-lot-of-different-things/): production analysis of sliding window counters (~0.003% error) and edge enforcement.
- [Redis Pattern: Rate Limiting with Lua Scripts](https://redis.io/glossary/rate-limiting/): reference implementations of atomic token bucket and sliding window limiters in Redis.

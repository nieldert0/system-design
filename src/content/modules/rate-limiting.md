---
slug: rate-limiting
title: Rate limiting
section: communication
upgraded: true
socratic: true
readFirst:
  - reverse-proxies-api-gateways
  - queues-and-back-pressure
sources:
  - id: wiki-tb
    title: Wikipedia, Token bucket
    url: https://en.wikipedia.org/wiki/Token_bucket
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-rl
    title: Wikipedia, Rate limiting
    url: https://en.wikipedia.org/wiki/Rate_limiting
    license: CC BY-SA 4.0
    use: reworded
  - id: mdn-429
    title: MDN Web Docs, 429 Too Many Requests
    url: https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/429
    license: CC BY-SA 2.5
    use: reworded
  - id: stripe-rl
    title: Stripe Engineering, Scaling your API with rate limiters
    url: https://stripe.com/blog/rate-limiters
    license: All rights reserved
    use: reworded
quiz:
  - prompt: Why rate limit an API?
    options:
      - To make single requests execute faster
      - To protect the service from abuse, overload, and noisy neighbors while sharing capacity fairly
      - To encrypt traffic in transit
      - To cache database query results
    correct: 1
    explanation: Rate limits prevent one buggy or malicious client from exhausting shared capacity or driving runaway infrastructure costs.
  - prompt: Which HTTP status code tells a client it exceeded its rate limit?
    options:
      - 401 Unauthorized
      - 404 Not Found
      - 429 Too Many Requests
      - 500 Internal Server Error
    correct: 2
    explanation: HTTP 429 Too Many Requests signals throttling and should be paired with a Retry-After header.
  - prompt: How does a token bucket allow short bursts while capping the long-term average rate?
    options:
      - It disables limits during peak hours
      - Tokens accumulate up to bucket capacity b at steady refill rate r, so a client can spend up to b tokens at once and then average at most r per second
      - It queues every request indefinitely on disk
      - It only counts POST requests
    correct: 1
    explanation: Refill rate r sets the sustained average rate; bucket capacity b sets the maximum allowed burst.
  - prompt: What is the classic weakness of a fixed window counter?
    options:
      - It stores a full timestamp for every single request
      - A burst at the end of one window and the start of the next can let up to 2× the limit through in a short span
      - It cannot run in Redis
      - It only works for a single IP address
    correct: 1
    explanation: Because counters reset abruptly on window boundaries, edge bursts can double the effective rate across a boundary.
  - prompt: You run 20 stateless API gateway servers behind a load balancer. Why are naive Redis GET + SET calls unsafe for updating a shared token bucket?
    options:
      - Redis does not support numbers
      - Concurrent gateways can read the same remaining token count before either writes back (race condition), allowing extra requests through; use an atomic Redis Lua script instead
      - GET and SET cannot share a key name
      - Redis only accepts connections from one server
    correct: 1
    explanation: Non-atomic read-modify-write sequences suffer from race conditions under concurrency; a Redis Lua script executes atomically in one round trip.
  - prompt: Which rate-limiting key is best for an authenticated SaaS API?
    options:
      - The authenticated user ID or API key ID
      - The API gateway's hostname
      - The HTTP Content-Length header
      - The server's local clock
    correct: 0
    explanation: Keying on user ID or API key isolates individual accounts cleanly; IP-only limits can punish entire offices or mobile carriers behind shared NAT.
  - prompt: When your central Redis rate-limiter cluster goes down, when should you fail closed (reject traffic) instead of failing open (allow traffic)?
    options:
      - Always fail closed on every public read endpoint
      - On high-risk security or cost-sensitive endpoints such as /login, /otp, or expensive AI/payment mutations, while general read APIs typically fail open with a local fallback limit
      - Never fail closed under any circumstances
      - Only on static CSS files
    correct: 1
    explanation: Fail-open preserves availability for low-risk reads, whereas fail-closed prevents credential stuffing or runaway spend on sensitive endpoints.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import TokenBucketFlow from '#lib/diagrams/TokenBucketFlow.svelte';
</script>

**Rate limiting** caps how many requests a client may make within a time window. It is the front-line defense that stops a single buggy retry loop, scraper, or attacker from exhausting shared capacity and taking down every other user.

## What it is

**<Term id="rate-limiting">Rate limiting</Term>** controls the rate of requests accepted from (or sent to) a client, tenant, or upstream dependency. Production systems use it for four distinct reasons: <Src id="wiki-rl" />

- **Preventing resource starvation (noisy neighbors):** One customer running an accidental `while (true)` script should hit their own ceiling, not saturate your database connection pool for everyone else.
- **Security and abuse defense:** Throttling `/login`, `/otp`, and `/password-reset` endpoints stops brute-force credential stuffing and scraping.
- **Cost control:** Capping calls to metered third-party APIs (SMS, LLM inference, payment gateways) prevents runaway cloud bills.
- **Product tiering:** Enforcing plan quotas (e.g., 60 req/min on Free, 2,000 req/min on Enterprise).

When an <Term id="http">HTTP</Term> API rejects a request for exceeding its quota, it returns **429 Too Many Requests** along with a `Retry-After` header telling the caller how many seconds to wait before trying again. <Src id="mdn-429" /> Well-behaved APIs also return informational headers on *allowed* responses — such as `RateLimit-Limit`, `RateLimit-Remaining`, and `RateLimit-Reset` — so clients can pace themselves proactively instead of hammering the server until rejected.

It is also worth distinguishing **rate limiting** from **concurrency limiting (load shedding)**. Rate limiting caps *requests per second per caller* to enforce fairness; concurrency limiting caps *in-flight requests* (or queue depth) to protect a backend from overload when slow database queries cause latency to spike even at normal RPS. <Src id="stripe-rl" />

## How it works

### The five core algorithms

Every rate-limiting algorithm trades off three things: **burst tolerance**, **boundary accuracy**, and **memory per key**. <Src id="wiki-tb" />

| Algorithm | Memory per key | Allows bursts? | Boundary accuracy | Best fit |
| --- | --- | --- | --- | --- |
| **Token bucket** | O(1) — 2 numbers | Yes, up to capacity `b` | Smooth | Default for most public APIs |
| **Leaky bucket / GCRA** | O(1) — queue or 1 timestamp | No (drains at fixed rate) | Exact steady pace | Protecting fragile downstream services |
| **Fixed window counter** | O(1) — 1 integer | Yes, up to 2× at edges | Weak (edge spike) | Coarse, ultra-cheap counters |
| **Sliding window log** | O(limit) timestamps | Controlled | Exact | Strict low-volume limits (e.g., 5 logins/15 min) |
| **Sliding window counter** | O(1) — 2 integers | Minimal | Very good (approx.) | High-scale APIs avoiding edge spikes |

- **Token bucket:** A bucket holds up to `b` tokens and refills continuously at `r` tokens per second. Each incoming request consumes one token (or `k` tokens for a weighted batch call). If the bucket is empty, the request is rejected with `429`. You do not even need a background timer to refill tokens — on each request, you compute `elapsed = now - last_refill_ts`, add `elapsed * r` capped at `b`, and deduct `1`. <Src id="wiki-tb" />
- **Leaky bucket (and GCRA):** Requests enter a fixed-capacity FIFO queue that drains at a constant rate `r`; if the queue is full, new arrivals are dropped. A timerless equivalent called **GCRA (Generic Cell Rate Algorithm)** tracks a single *theoretical arrival time (TAT)* timestamp per key and achieves identical pacing with O(1) memory and no actual queue.
- **Fixed window counter:** A **<Term id="fixed-window-counter">fixed window counter</Term>** buckets time into aligned intervals (such as `12:00:00–12:00:59`), increments a counter per key, and rejects requests once the count exceeds the limit.
- **Sliding window log:** Stores the exact timestamp of every accepted request in a sorted set (e.g., Redis `ZSET`), prunes timestamps older than `now - window`, and allows the request only if the set size is below the limit. Exact, but memory grows linearly with request volume.
- **Sliding window counter:** Keeps only two fixed-window counts — the previous window and the current window — and estimates the rolling count as `prev_count × (1 - elapsed_fraction) + curr_count`. It cuts memory to O(1) while eliminating almost all of the fixed-window edge spike.

<TokenBucketFlow />

<SocraticStep
	label="Spot the fixed-window edge spike"
	prompt="Your API uses a **fixed window counter** set to **100 requests per minute** aligned to clock minutes (`:00` to `:59`). A client sends 100 requests at `12:00:58` and another 100 requests at `12:01:02`. How many requests succeed across that 4-second span?"
	options={[
		'All 200 requests succeed — 100 in the `12:00` window and 100 in the `12:01` window, letting 2× the intended limit through in 4 seconds',
		'Only 100 requests succeed because the limiter automatically remembers the previous minute',
		'Only 10 requests succeed because fixed windows smooth traffic evenly'
	]}
	correct={0}
	nudge="In a fixed window counter, what happens to the counter at `12:01:00`? Does the `12:01` bucket know anything about requests that arrived at `12:00:58`?"
	devilsAdvocate={{
		prompt: "Why don't we just fix this by using a **Sliding Window Log** (storing every request's timestamp in a Redis sorted set) for a high-throughput API allowing 10,000 requests/minute across 1 million users?",
		options: [
			'Storing 10,000 timestamps × 8+ bytes per active user explodes Redis RAM into hundreds of gigabytes; a Token Bucket or Sliding Window Counter needs only 2 numbers (O(1) memory) per key',
			'Because Redis sorted sets cannot store timestamps'
		],
		correct: 0,
		note: 'Use Sliding Window Log only for low-volume, strict security limits (like 5 failed logins per 15 min). Use Token Bucket or Sliding Window Counter for high-throughput APIs.'
	}}
>

Fixed window counters are simple to implement (`INCR key` + `EXPIRE 60`), but resetting cleanly on clock boundaries allows up to **2× the configured rate** right across a boundary. Switching to a **Token Bucket** or **Sliding Window Counter** keeps O(1) memory per key while bounding bursts cleanly.

</SocraticStep>

### Distributed enforcement: Redis, atomicity, and race conditions

In a real deployment, you do not run one API server — you run dozens of stateless API gateway instances behind a <Term id="load-balancer">load balancer</Term>. If each gateway keeps rate-limit counters in its own local RAM, a client making requests round-robin across 20 gateways effectively receives **20× the intended limit** (and sticky sessions break down under autoscaling or failover).

To enforce a **global limit**, gateways share state in a fast in-memory store such as **Redis**. <Src id="wiki-rl" /> However, storing the bucket in Redis introduces a classic concurrency hazard:

<SocraticStep
	label="Fix the distributed race condition"
	prompt="A user has `1` token left in Redis. Two requests from that user arrive at the exact same millisecond on Gateway A and Gateway B. Both gateways run: (1) `tokens = redis.GET(key)`, (2) check `if tokens >= 1`, (3) `redis.SET(key, tokens - 1)`. What goes wrong, and how do you fix it?"
	options={[
		'Both gateways read `1`, both pass the check, and both write `0` — letting 2 requests through on 1 token; fix it by executing the refill, check, and decrement inside a single atomic **Redis Lua script** (`EVALSHA`)',
		'Redis automatically locks the key between `GET` and `SET` so only one succeeds',
		'Adding a 50 ms `sleep()` between `GET` and `SET` makes it atomic'
	]}
	correct={0}
	nudge="Redis processes each individual command atomically, NOT a multi-command sequence spread across two network round trips. How can you make read + refill + decrement run as one indivisible unit inside Redis?"
	devilsAdvocate={{
		prompt: "Now suppose your Redis rate-limiter cluster suffers a network partition and becomes unreachable. Should your API gateways **fail open** (let requests through) or **fail closed** (return 503/429)?",
		options: [
			'It depends on the endpoint: **fail open** (ideally falling back to conservative local in-memory limits) for general user-facing APIs to preserve availability, and **fail closed** on high-risk security or costly endpoints like `/login`, `/otp`, or paid SMS triggers',
			'Always fail closed so every user gets errors during a Redis hiccup'
		],
		correct: 0,
		note: 'Never treat fail-open vs. fail-closed as a single global switch — classify endpoints by outage impact vs. abuse risk.'
	}}
>

Redis executes a **Lua script** atomically on its single-threaded event loop: no other client command can interleave between reading `tokens` and `last_refill_ts`, computing the refill, and decrementing the count. Better still, `EVALSHA` does all of that in **one network round trip** (~0.5–1 ms inside a VPC), keeping added <Term id="latency">latency</Term> tiny.

</SocraticStep>

### Where to enforce and what to key on

Most mature architectures enforce rate limits in **layers** rather than one single place:

1. **Edge / <Term id="cdn">CDN</Term>:** Drops volumetric DDoS floods and obvious bad IPs before traffic even enters your VPC.
2. **API Gateway / <Term id="reverse-proxy">Reverse proxy</Term>:** The primary home for per-API-key, per-user, and per-route quotas (Nginx, Envoy, Kong, AWS API Gateway), keeping rate-limit boilerplate out of every microservice.
3. **Application / service layer:** Enforces domain-specific limits that the gateway cannot see — such as "at most 3 password-reset emails per email address per hour" or GraphQL query-cost points (where a deeply nested query costs 50 tokens instead of 1).

Choosing the **rate-limit key** matters just as much as the algorithm:

- **Authenticated traffic:** Key on `user_id`, `tenant_id`, or `api_key_id` extracted after <Term id="authentication">authentication</Term>.
- **Anonymous / pre-auth traffic:** Key on client IP (or `/64` IPv6 prefix), while keeping limits generous enough that a university campus or corporate office sharing one NAT IP is not unfairly locked out — and pairing strict IP limits with per-account limits on `/login`.
- **Composite keys (`key + route`):** Apply different buckets per endpoint tier so a user polling a cheap `GET /status` endpoint does not burn their quota for `POST /checkout`.

## Worked example

You are designing a distributed **Token Bucket** rate limiter for a public SaaS API:

- **Fleet:** 20 stateless API gateway instances behind a load balancer.
- **Traffic:** 50,000 requests/sec aggregate across **10 million active API keys**.
- **Quota rule:** 120 requests/min sustained (`r = 2 tokens/sec`), burst capacity `b = 20` tokens per API key.
- **Storage format in Redis:** Each active key stores a hash or compact string (`tokens`, `last_refill_ts`) with a <Term id="ttl">TTL</Term> of 60 seconds (idle keys expire automatically because a full bucket needs no stored state). Including the key name (`rl:k:<id>`), values, and Redis hash-table/expiry metadata, each active entry uses roughly **100 bytes**.

**Step 1, estimate Redis memory footprint.** Suppose all 10 million API keys are active within the same minute.

<Checkpoint
	prompt="If 10 million active API keys each occupy roughly 100 bytes in Redis (key name + 2 numbers + metadata overhead), how many GB of RAM do all 10 million buckets require?"
	answer={1}
	unit="GB"
	tolerance={0.05}
	nudge="Multiply `10,000,000 keys × 100 bytes/key` to get total bytes, then divide by `10^9` (1 billion bytes per GB)."
	explanation="`10,000,000 × 100 bytes = 1,000,000,000 bytes = 1 GB`. Even with 2× Redis overhead and a hot replica, the entire 10M-key state easily fits in a tiny 4–8 GB RAM cluster."
/>

**Step 2, check Redis throughput and sharding.**

- A single Redis primary comfortably handles ~80,000–100,000 simple Lua `EVALSHA` operations per second.
- At **50,000 RPS**, one Redis primary would already sit above 50% CPU with little headroom for traffic spikes or failover.
- Sharding across a **3-shard Redis Cluster** (hash-partitioned by `api_key_id`, each shard with a warm replica in another AZ) drops per-shard load to **~17,000 ops/sec**, giving 5× spike headroom and sub-millisecond p99 latency.

**Step 3, handle failure modes and client retries.**

- **Redis shard timeout (> 5 ms):** Gateways fail open for standard `GET` routes and fall back to a local in-memory token bucket sized at `limit / 10` per gateway so a Redis outage neither bricks the API nor leaves the backend completely unprotected. Security-sensitive routes (`/login`, `/tokens`) fail closed.
- **Client response:** Rejected requests receive `HTTP 429 Too Many Requests`, `Retry-After: 1`, and `RateLimit-Remaining: 0`, and SDKs retry with **exponential backoff + jitter** so thousands of throttled clients do not slam the API in unison on the exact second the bucket refills.

## In the real world

- **Stripe (layered rate limiting and load shedding).** Stripe does not rely on a single global rate limiter; their API runs four distinct limiters in sequence — a Redis-backed token-bucket **request rate limiter** (per-user RPS), a **concurrent request limiter** (capping in-flight calls per user), a **fleet usage load shedder** (reserving capacity for critical payment endpoints over low-priority reads), and a **worker utilization load shedder** that sheds low-priority work when backend workers saturate. <Src id="stripe-rl" />
- **Cloudflare (edge rate limiting at global scale).** Cloudflare mitigates massive HTTP floods across hundreds of global PoPs without forcing every packet to make a cross-continent Redis round trip. Each PoP enforces limits locally using fast in-memory counters and asynchronously gossips/aggregates counts for distributed attacks.
- **GitHub API (tiered quotas and cost-based limits).** GitHub enforces standard per-hour REST quotas (`5,000 req/hr` per authenticated user) with transparent `X-RateLimit-*` headers, plus a **point-based token bucket** for its GraphQL API where complex nested queries deduct more points than simple lookups.
- **Envoy Proxy + Lyft `ratelimit`.** Many microservice meshes run local token-bucket filters inside Envoy sidecars for cheap per-instance protection while delegating global per-tenant quotas over gRPC to a shared Redis-backed rate-limit service.

## Trade-offs

- **Global accuracy (central Redis) vs. latency and scale (local/batched counters).** Calling Redis on every request gives exact global enforcement across gateways, but adds a ~0.5–1 ms network hop and creates a shared dependency. At extreme scale (1M+ RPS) or across multiple geographic regions, gateways can **batch/lease tokens** from Redis (e.g., reserving 50 tokens at a time locally) or use eventually consistent local counters with async sync — trading slight over-admission (a few percent) for dramatically lower latency and Redis load.
- **Burst friendliness (Token Bucket) vs. strict pacing (Leaky Bucket / GCRA).** Token buckets feel natural to human users and mobile apps (a page load fires 10 parallel API calls cleanly, then stays quiet). Leaky buckets / GCRA enforce a rigid metronome-like output rate, which is better when protecting a legacy downstream database that collapses under any micro-burst.
- **Fail-open vs. fail-closed.** Failing open maximizes uptime when the rate-limit store hiccups, at the risk of temporarily exposing backends to abuse; failing closed protects security and budgets, at the risk of turning a Redis blip into a full API outage.
- **Hard limits vs. soft limits / shadow mode.** Launching a brand-new rate limit directly in blocking mode frequently breaks legitimate partner integrations. Production teams ship new rules in **shadow (log-only) mode** first to observe real traffic distributions before turning on `429` enforcement.

## Interview tips

- **Always state the full rule:** Name the **quota**, **window**, **burst**, and **key** — for example, *"120 requests/minute (`r = 2/sec`, burst `b = 20`) keyed by `api_key_id` for authenticated routes, and 30/min by IP + account on `/login`."*
- **Default to Token Bucket + Redis Lua (`EVALSHA`):** Explain *why* Token Bucket (O(1) memory, clean burst support) and *why* Lua (eliminates the `GET`/`SET` race condition in a single round trip).
- **Separate rate limiting from load shedding:** Mentioning that per-user rate limits do not stop 100,000 legitimate users from overwhelming a slow DB — and pairing them with concurrency limits / <Term id="back-pressure">back pressure</Term> — is a strong senior signal.
- **Cover the operational details:** Return `429` with `Retry-After` and `RateLimit-*` headers, decide fail-open vs. fail-closed per endpoint tier, and mention shadow mode before enforcement.

**Common mistakes:**

- **Keeping counters only in each API server's local RAM** when running 20 stateless gateways behind a load balancer.
- **Using non-atomic Redis `GET` followed by `SET`** instead of a Lua script, creating race conditions under concurrent bursts.
- **Picking a Sliding Window Log** for a 10,000 RPS API without noticing the O(N) memory explosion.
- **Keying exclusively on IP address** for authenticated endpoints, accidentally blocking an entire corporate office or mobile carrier behind one NAT gateway.

## Common follow-up questions

### Why isn't rate limiting by IP address enough for every endpoint?

<FollowUpProbe>

IP addresses do not map 1-to-1 to users. Thousands of legitimate users behind a corporate proxy, university Wi-Fi, or carrier-grade NAT (CGNAT) share a single public IPv4 address — so a strict per-IP limit causes painful collateral damage. Conversely, an attacker with a botnet or cloud IP pool rotates across thousands of IPs effortlessly. Use **authenticated `user_id` or `api_key_id`** wherever possible, and combine looser IP limits with per-account limits and CAPTCHA/proof-of-work challenges on pre-auth routes like `/login`.

</FollowUpProbe>

### What is the difference between rate limiting and concurrency limiting (load shedding)?

<FollowUpProbe>

**Rate limiting** caps *arrival rate per caller* (e.g., 100 req/sec per API key) to prevent abuse and ensure fairness, regardless of how long each request takes. **Concurrency limiting** caps *in-flight requests* (e.g., max 20 simultaneous requests per tenant or 500 across a server). If a slow database query stretches request latency from 10 ms to 5 seconds, a caller staying well under their 100 req/sec rate limit can still pile up 500 concurrent requests and exhaust every worker thread; concurrency limiting catches that immediately.

</FollowUpProbe>

### How do you scale a rate limiter past 1 million RPS without bottlenecking on Redis?

<FollowUpProbe>

First, shard Redis horizontally by the rate-limit key so no single shard handles all traffic. If a single hot tenant still saturates one Redis shard, switch from per-request Redis calls to **local token batching (quota leases)**: each API gateway fetches a small batch of tokens (say, 50 tokens or 100 ms of quota) from Redis in one Lua call, serves those 50 requests from local RAM with zero network overhead, and only contacts Redis again when its local batch runs dry. That cuts Redis traffic by 10×–50× while keeping global accuracy within a tiny bounded margin.

</FollowUpProbe>

### How should clients behave when they receive HTTP 429, and why does jitter matter?

<FollowUpProbe>

Well-behaved clients should inspect the `Retry-After` header (if present) and otherwise use **exponential backoff with random jitter** (for example, waiting a random duration between `0` and `min(cap, base × 2^attempt)`). Without jitter, thousands of clients throttled during the same second all compute the exact same retry timestamp and slam the server together in synchronized waves — creating a retry storm that keeps the system pinned in overload.

</FollowUpProbe>

## Go deeper

- [Stripe Engineering: Scaling your API with rate limiters](https://stripe.com/blog/rate-limiters): a real-world breakdown of combining request rate limiters, concurrency limiters, and priority load shedders in production.
- [MDN Web Docs: 429 Too Many Requests](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Status/429): standard HTTP semantics for `429` responses and the `Retry-After` header.
- [Cloudflare Blog: How we built rate limiting capable of scaling to millions of domains](https://blog.cloudflare.com/counting-things-a-lot-of-different-things/): how edge networks enforce sliding-window rate limits at massive global scale.

---
slug: handling-failure
title: Timeouts, retries and idempotency
section: availability
upgraded: true
socratic: true
readFirst:
  - latency-vs-throughput
  - http-https-tls
sources:
  - id: aws-retries
    title: AWS Builders' Library, Timeouts, retries, and backoff with jitter
    url: https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/
    license: All rights reserved
    use: reworded
  - id: stripe-idem
    title: Stripe API Docs, Idempotent requests
    url: https://docs.stripe.com/api/idempotent_requests
    license: All rights reserved
    use: reworded
  - id: sre-cascading
    title: Google SRE Book, Addressing Cascading Failures
    url: https://sre.google/sre-book/addressing-cascading-failures/
    license: CC BY-NC-ND 4.0
    use: reworded
quiz:
  - prompt: Why can a client never tell from a timeout alone whether a write succeeded on the server?
    options:
      - Timeouts only happen before the request leaves the client
      - The request may have dropped on the way in, failed mid-processing, or succeeded while the response dropped on the way back
      - TCP always rolls back timed-out HTTP requests
      - Servers never commit writes if a client disconnects
    correct: 1
    explanation: A timeout only means you did not receive a reply in time; the server may have already committed the write.
  - prompt: Why must exponential backoff include random jitter?
    options:
      - To encrypt retry headers
      - To spread retries over time so thousands of clients do not slam a recovering service in synchronized waves
      - To guarantee zero latency
      - To bypass rate limiters
    correct: 1
    explanation: Without jitter, clients that failed together back off for identical intervals and hammer the backend in lockstep waves.
  - prompt: Three services sit in a chain (A -> B -> C), and each layer retries 3 times on failure. How many attempts can hit C for a single user request?
    options:
      - 3
      - 9
      - 27
      - 64
    correct: 3
    explanation: 1 initial + 3 retries = 4 attempts per layer; across 3 layers that is 4^3 = 64 attempts (retry amplification).
  - prompt: How does an idempotency key make a POST /payments retry safe?
    options:
      - The server stores the key and outcome atomically with the payment and replays the saved response on duplicate keys
      - The client hashes the user's password
      - The load balancer drops every second POST request
      - The database disables transactions
    correct: 0
    explanation: Persisting the idempotency key with the side effect ensures repeating the request returns the original result without double-charging.
  - prompt: What is a retry budget?
    options:
      - A limit on how much money retries cost in cloud egress
      - A cap on the fraction of total traffic (for example 10%) that a client is allowed to spend on retries, preventing retry storms during outages
      - A maximum HTTP header size
      - A fixed 30-second timeout
    correct: 1
    explanation: Retry budgets let clients recover from isolated blips while preventing them from multiplying load during a real outage.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import RetryIdempotencyFlow from '#lib/diagrams/RetryIdempotencyFlow.svelte';
</script>

Over a network, requests do not just succeed or fail — they disappear into silence. Handling that silence without double-charging users or turning a small blip into a full outage requires three tools working together: **timeouts**, **bounded retries with backoff and jitter**, and **idempotency**.

## What it is

>

A **timeout** does not tell you a call failed; it only tells you **you stopped waiting**. In a distributed system, every remote call has three outcomes — success, explicit failure, and _unknown_ — and every safe retry design starts from accepting that ambiguity. <Src id="aws-retries" />

The three building blocks work as one unit:

- **Timeouts** put an upper bound on how long a caller holds a thread, socket, or connection waiting on a stuck peer.
- **Retries with exponential backoff and jitter** recover from brief transient blips without hammering an already-struggling dependency.
- **<Term id="idempotency-key">Idempotency keys</Term>** make retrying a state-changing request safe so repeating `POST /charges` returns the original outcome instead of charging twice. <Src id="stripe-idem" />

## How it works

### Timeouts: bound the wait, or lose the whole caller

Without a timeout, one stalled downstream dependency slowly pins every worker thread and <Term id="connection-pool">connection pool</Term> slot in the caller until the caller itself stops answering healthy requests. That is a **cascading failure**. <Src id="sre-cascading" />

Good timeouts follow two rules:

1. **Separate connect timeout from request timeout.** Failing to open a TCP connection should time out fast (e.g. 200–500 ms); waiting for a full response should match the downstream's normal <Term id="tail-latency">p99 latency</Term> plus a small buffer (not 60 seconds "just in case").
2. **Propagate deadlines down the call chain.** If the outer API has a 1,000 ms budget and already spent 700 ms, pass the remaining 300 ms deadline downstream (gRPC deadlines or HTTP deadline headers) so downstream services do not keep burning CPU on work the caller already abandoned.

### Retries, exponential backoff, and jitter

Retrying immediately on failure works for a single dropped packet, and fails catastrophically during an overload. If a database slows down and 10,000 clients all retry at once, traffic doubles instantly and keeps the database pinned down long after the original spike ended. <Src id="aws-retries" />

Three rules keep retries safe:

- **Retry only transient errors.** Retry timeouts, `429 Too Many Requests`, and `502`/`503`/`504`. Never retry `400 Bad Request`, `401 Unauthorized`, or `404 Not Found` — repeating an invalid request will fail forever.
- **Exponential backoff with full jitter.** Wait `random(0, min(cap, base × 2^attempt))` between attempts. Exponential growth gives an overloaded service room to recover; **jitter** (randomness) breaks up synchronized retry waves so thousands of clients do not wake up on the exact same millisecond. <Src id="aws-retries" />
- **Cap retries and add a retry budget.** Limit each request to 2–3 attempts AND cap retries globally to a small share of traffic (e.g. 10% of normal requests). When a dependency is genuinely down, a retry budget stops retries from multiplying load. <Src id="sre-cascading" />

>

Retries across nested services multiply, not add. A 3-hop chain with 3 retries per hop turns 1 user request into **64 backend calls** — a retry storm that can turn a minor slowdown into a complete outage. Keep retries at a single layer, enforce strict retry budgets, and trip a **circuit breaker** when error rates cross a threshold so callers fail fast while the dependency recovers. <Src id="aws-retries" />

### Idempotency: making retries safe for writes

`GET`, `PUT`, and `DELETE` are naturally idempotent when designed cleanly: calling `DELETE /items/42` twice leaves item 42 deleted. `POST /charges` is **not** naturally idempotent — calling it twice charges a card twice unless the server tracks an **<Term id="idempotency-key">idempotency key</Term>**. <Src id="stripe-idem" />

1. The client generates a unique key per logical user action (for example a UUIDv4) and sends it in a header (`Idempotency-Key: k42`) on the first attempt and every retry of that same action.
2. Inside the same database <Term id="transaction">transaction</Term> that applies the side effect (or via a unique constraint on `(client_id, idempotency_key)`), the server records the key and its serialized response.
3. If the key arrives again, the server skips executing the side effect and replays the stored response. If the key arrives with a _different_ request payload, the server rejects it with `422` / `409` so client bugs cannot silently reuse old keys.
4. Keys are retained for a bounded window (e.g. 24–72 hours) so the idempotency table does not grow forever.

<RetryIdempotencyFlow />

## Worked example

A checkout flow spans three hops: **API Gateway → Order Service → Payment Service**. Peak traffic is **1,000 checkouts/s**. Normal Payment Service latency is 40 ms (p99 is 150 ms).

**Step 1, set timeouts and deadlines.** The Gateway gives checkout a **1,000 ms** overall deadline. Order Service sets a **400 ms** timeout on Payment Service (comfortably above 150 ms p99, leaving room for 1 retry within the 1,000 ms budget). Without that 400 ms timeout, a hung payment provider would hold Order Service threads until all 200 worker threads filled up in 0.2 seconds.

**Step 2, compute retry amplification.** Suppose an engineer mistakenly configures **3 retries** (4 total attempts) at _both_ the Gateway and Order Service, and Payment Service starts timing out for 50% of calls.

<Checkpoint
	prompt="Estimate retry amplification: if Gateway makes up to 4 attempts to Order Service, and Order Service makes up to 4 attempts to Payment Service, how many attempts can hit Payment Service for 1 failing checkout?"
	answer={16}
	unit="attempts"
	tolerance={0.05}
	nudge="Each of the Gateway's 4 attempts triggers up to 4 attempts from Order Service. Multiply 4 × 4."
	explanation="4 × 4 = 16 attempts per failing checkout! Across 500 failing checkouts/s, that turns 1,000 req/s into 8,500 req/s hammering an already-sick Payment Service."
/>

Instead, the team removes retries from the Gateway, keeps **at most 2 retries** with exponential backoff + full jitter (`random(0, 100ms)`, `random(0, 200ms)`) at Order Service, and enforces a **10% retry budget** (at most 100 retries/s across the fleet) plus a **circuit breaker** that opens if Payment Service error rate exceeds 50% over 10 seconds.

**Step 3, guarantee zero double-charges.** Order Service generates `Idempotency-Key: order_98123` before calling Payment Service. Payment Service enforces `UNIQUE(merchant_id, idempotency_key)` in its relational database:

1. On attempt 1, Payment Service inserts `(merchant_id, 'order_98123', status='in_progress')`, charges the card, and updates the row with `status='succeeded', response_body=...`. The HTTP reply drops.
2. After 120 ms of jittered backoff, Order Service retries with `Idempotency-Key: order_98123`.
3. Payment Service hits the unique key, sees `status='succeeded'`, and returns the stored `200 OK` without calling the card network again. If attempt 1 were still running (`status='in_progress'`), Payment Service returns `409 Conflict` (retryable) so two concurrent attempts never charge simultaneously.

## In the real world

- **Stripe's Idempotency-Key header.** Stripe requires an `Idempotency-Key` header on mutating `POST` requests, stores keys for 24 hours, rejects parameter mismatches on reused keys, and uses atomic recovery points so partially completed multi-step charges resume cleanly on retry. <Src id="stripe-idem" />
- **AWS SDKs and "Full Jitter".** The AWS Builders' Library benchmarks showed that _Full Jitter_ (`sleep = random(0, min(cap, base * 2^attempt))`) cuts total server work dramatically compared to unjittered exponential backoff, and modern AWS SDKs include adaptive token-bucket retry budgets by default. <Src id="aws-retries" />
- **Envoy Proxy and gRPC.** Envoy supports per-route timeouts, `retry_budget` percentages (defaulting to 20% of active requests), and outlier detection (circuit breaking) out of the box; gRPC propagates end-to-end `grpc-timeout` deadlines automatically across every microservice hop.
- **Google SRE retry budgets.** Rather than hard-coding "always retry 3 times", Google services track a per-client retry budget (~10% of requests) so retries heal transient blips while automatically shutting off during real outages. <Src id="sre-cascading" />

## Trade-offs

| Mechanism             | Benefit                                                 | Cost / Failure Risk                                                                      |
| --------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| **Tight timeout**     | Frees stuck threads fast; prevents cascading exhaustion | False timeouts on slow-but-healthy tail requests (causing unnecessary retries)           |
| **Retries + jitter**  | Hides transient packet drops and brief failovers        | Adds latency; amplifies load without retry budgets or single-layer discipline            |
| **Idempotency store** | Guarantees exactly-once side effects across retries     | Extra DB write/lookup on every mutating call; requires key expiry and payload validation |
| **Circuit breaker**   | Stops hammering a dead dependency; lets it recover      | Can trip prematurely on noisy low-traffic endpoints if thresholds aren't tuned           |

## Interview tips

- Whenever you draw an RPC between two boxes, name **three things**: the timeout, the retry policy (exponential backoff + jitter + retry budget), and how writes stay idempotent.
- Never retry blindly at every hop in a microservice chain; put retries at one layer and propagate deadlines downstream.
- For payments, bookings, or orders, explicitly mention an `Idempotency-Key` stored with a unique constraint — interviewers listen for it.
- Call out the `in_progress` concurrent-retry race: a second retry arriving while attempt 1 is still running must not execute in parallel.

**Common mistakes:**

- **Retrying `POST` without an idempotency key**, causing duplicate charges or orders whenever a reply drops.
- **Using fixed-interval or unjittered backoff**, creating synchronized thundering herds against a recovering backend.
- **Setting infinite or 60-second timeouts**, letting one slow downstream freeze the caller's entire thread pool.
- **Retrying `4xx` client errors**, burning CPU and retry budgets on requests that can never succeed.

## Common follow-up questions

### What if a retry arrives while the first attempt is still in progress?

<FollowUpProbe>

Insert the idempotency record with `status = 'in_progress'` _before_ executing the side effect using a unique constraint on `(client_id, idempotency_key)`. If a concurrent retry hits that unique constraint while the first call is still running, return `409 Conflict` (or `425 Too Early`) telling the caller to back off and retry shortly, rather than running both in parallel.

</FollowUpProbe>

### How do you make an idempotent call to an external third-party API (like a bank) that doesn't share your database?

<FollowUpProbe>

Generate a deterministic idempotency key in your own database _before_ calling the external API, and pass that same key to the external provider (e.g. Stripe's `Idempotency-Key`). If the external API does not support idempotency keys, record the intent as `pending`, call the provider, and run an asynchronous reconciliation job that queries the provider's status endpoint before ever issuing a second charge.

</FollowUpProbe>

### How does a circuit breaker differ from a retry budget?

<FollowUpProbe>

A **retry budget** caps _retries_ (e.g. at most 10% extra traffic) while still allowing fresh primary requests through. A **circuit breaker** trips when downstream failures exceed a threshold and fast-fails _even primary requests_ for a cooldown period (sending occasional probe requests in half-open state) so an overloaded dependency can actually recover.

</FollowUpProbe>

### How long should you keep idempotency keys?

<FollowUpProbe>

Long enough to outlast any client retry window — typically 24 to 72 hours (Stripe uses 24 hours). Store a `created_at` / `expires_at` timestamp and prune old keys in background batches (or use TTL-backed storage) so the table stays small and fast.

</FollowUpProbe>

## Go deeper

- [AWS Builders' Library: Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/): Marc Brooker's definitive guide on retry amplification, full jitter, and retry budgets.
- [Stripe Engineering: Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency): atomic recovery points, concurrent request locking, and key expiry in a real payments API.
- [Google SRE Book: Addressing Cascading Failures](https://sre.google/sre-book/addressing-cascading-failures/): deadline propagation, load shedding, and why retries without budgets worsen outages.

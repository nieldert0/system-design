---
slug: reverse-proxies-api-gateways
title: Reverse proxies and API gateways
section: edge
upgraded: true
socratic: true
readFirst:
  - load-balancers
sources:
  - id: primer
    title: The System Design Primer, Reverse proxy (web server)
    url: https://github.com/donnemartin/system-design-primer#reverse-proxy-web-server
    license: CC BY 4.0
    use: reworded
  - id: wiki-gw
    title: Wikipedia, API management (API gateway)
    url: https://en.wikipedia.org/wiki/API_management
    license: CC BY-SA 4.0
    use: reworded
  - id: ms-gateway
    title: Microsoft Azure Architecture Center, API gateways
    url: https://learn.microsoft.com/en-us/azure/architecture/microservices/design/gateway
    license: CC BY 4.0
    use: reworded
  - id: nginx-rp
    title: NGINX Documentation, NGINX Reverse Proxy
    url: https://docs.nginx.com/nginx/admin-guide/web-server/reverse-proxy/
    license: All rights reserved
    use: reworded
quiz:
  - prompt: What is the core job of a reverse proxy?
    options:
      - Hiding outbound client identities from external websites
      - Sitting in front of internal servers as a single public front door, forwarding client requests to backends and returning their responses
      - Storing relational database tables
      - Resolving domain names into IP addresses
    correct: 1
    explanation: A reverse proxy represents your backend servers to clients, shielding internal topology while handling edge concerns.
  - prompt: Why can a reverse proxy still be valuable even when you have only ONE application server?
    options:
      - It cannot — reverse proxies require at least three servers
      - It provides TLS termination, response compression, caching, static-asset serving, header sanitization, and hides the backend's IP and stack details
      - It automatically shards your database
      - It replaces TCP with UDP
    correct: 1
    explanation: Load balancers only pay off with multiple replicas, whereas a reverse proxy delivers security, TLS, caching, and compression even in front of a single server.
  - prompt: What does an API gateway add on top of a general-purpose reverse proxy?
    options:
      - Object storage for user videos
      - API-specific cross-cutting controls such as authentication/JWT validation, per-client rate limiting, Layer 7 microservice routing, request transformation, and unified API telemetry
      - Primary-key indexing for SQL tables
      - Client-side JavaScript bundling
    correct: 1
    explanation: An API gateway is a Layer 7 reverse proxy specialized for managing, securing, and routing API traffic across microservices.
  - prompt: Which responsibility should you KEEP OUT of a shared API gateway?
    options:
      - TLS termination and header sanitization
      - Per-caller rate limiting and JWT signature verification
      - Complex domain business logic such as checkout pricing rules, inventory locking, and cross-service database joins
      - Injecting distributed trace IDs and structured access logs
    correct: 2
    explanation: Putting domain business logic in the gateway creates a "god gateway" bottleneck that couples every team's release cycle together.
  - prompt: Why is deploying a single API gateway instance in front of 20 microservices dangerous, and how do you fix it?
    options:
      - It becomes a single point of failure (SPOF) and throughput bottleneck; fix it by running a stateless fleet of gateway nodes across multiple AZs behind an L4 load balancer with per-upstream circuit breakers
      - A single gateway cannot terminate TLS
      - Microservices refuse traffic from gateways
      - It disables HTTP keep-alive
    correct: 0
    explanation: Run gateways as a horizontally scaled, stateless fleet across AZs with isolated upstream pools and circuit breakers so one failing service or node never takes down the edge.
  - prompt: Why do high-traffic API gateways validate JWT signatures locally using cached public keys (JWKS) instead of calling the Auth service synchronously on every request?
    options:
      - JWTs cannot be sent over HTTPS
      - Local cryptographic verification takes sub-millisecond CPU with zero network hops, preventing the Auth service from becoming a latency and availability bottleneck on every API call
      - Auth services do not support HTTP
      - Local verification automatically revokes tokens without expiry
    correct: 1
    explanation: Stateless signature validation keeps the gateway fast and resilient; short token TTLs (plus a small revocation list when needed) handle logout/compromise.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import GatewayFlow from '#lib/diagrams/GatewayFlow.svelte';
</script>

A **reverse proxy** is the single front door to your servers. An **API gateway** is a reverse proxy specialized for APIs — routing calls across <Term id="microservices">microservices</Term> while enforcing cross-cutting edge rules like <Term id="authentication">authentication</Term>, <Term id="rate-limiting">rate limiting</Term>, and telemetry in one place so every backend team does not rebuild them.

## What it is

People often blur four edge components together. Distinguishing them cleanly is one of the fastest ways to sound sharp in a system design interview:

- **Forward proxy (client-side):** Sits in front of _clients_ (for example a corporate office firewall) and fetches internet resources on their behalf, hiding the client's <Term id="ip-address">IP address</Term> from remote servers.
- **<Term id="reverse-proxy">Reverse proxy</Term> (server-side):** Sits in front of _your_ backend servers and acts as a unified public endpoint. Clients talk only to the reverse proxy, which forwards each request to an internal server and streams the response back — hiding internal hostnames, ports, and topology. <Src id="primer" /> <Src id="nginx-rp" />
- **<Term id="load-balancer">Load balancer</Term>:** Distributes traffic across a pool of _identical_ replicas serving the same role (for example 8 copies of the web app) using health checks and scheduling algorithms. A load balancer only makes sense when you have multiple replicas; a reverse proxy is useful even with **one** backend server. <Src id="primer" />
- **API gateway:** A Layer 7 reverse proxy built specifically for APIs and microservice architectures. It exposes one public hostname (such as `api.example.com`), routes paths like `/users` and `/orders` to _different_ backend services, and centralizes API-wide policies: auth, quotas, throttling, protocol translation, and <Term id="observability">observability</Term>. <Src id="wiki-gw" /> <Src id="ms-gateway" />

In practice, one piece of software — such as **NGINX**, **HAProxy**, or **Envoy** — often plays both Layer 7 reverse proxy and load balancer at the same time. <Src id="primer" />

## How it works

### What a reverse proxy offloads from your application servers

Placing a reverse proxy at the edge lets your application servers focus purely on business logic while a tuned C/C++/Rust proxy handles network plumbing: <Src id="primer" /> <Src id="nginx-rp" />

- **<Term id="tls">TLS</Term> termination:** Decrypts incoming HTTPS connections and encrypts outgoing responses at the edge, freeing application servers from expensive cryptographic handshakes and centralizing certificate rotation.
- **Connection management and pooling:** Absorbs thousands of slow mobile client connections (slowloris protection, HTTP/2 or HTTP/3 multiplexing) while maintaining a small, warm <Term id="connection-pool">connection pool</Term> of persistent HTTP/1.1 or gRPC connections to upstream backends.
- **Response compression and static assets:** Compresses JSON/HTML with gzip or Brotli and serves static files (images, JS bundles) directly without waking up application workers.
- **Edge <Term id="cache">caching</Term>:** Stores cacheable `GET` responses (`Cache-Control` headers) in memory or disk so repeated reads return in under a millisecond without touching backend services or databases.
- **Security and topology hiding:** Strips internal headers, blocks malicious IPs, enforces request size and header limits, and lets you swap or scale backend IPs freely because clients only ever see the proxy's address.

### How an API gateway routes and governs microservice traffic

When a product grows from one monolith into 15 <Term id="microservices">microservices</Term>, forcing mobile and web clients to talk directly to 15 different internal endpoints creates a nightmare: every client needs to track internal service addresses, every service must re-implement auth and throttling identically, and refactoring one service into two breaks deployed mobile apps. <Src id="ms-gateway" />

An API gateway solves this by sitting at the boundary and executing a fast, ordered **request pipeline** on every call: <Src id="wiki-gw" />

1. **TLS termination & request parsing:** Terminates HTTPS, validates HTTP syntax, enforces max payload sizes, and attaches a correlation / trace ID for <Term id="distributed-tracing">distributed tracing</Term>.
2. **Authentication & coarse authorization:** Verifies API keys, OAuth tokens, or <Term id="jwt">JWT</Term> signatures locally (using cached public keys via JWKS), rejecting invalid or expired callers immediately with `401 Unauthorized` before they ever reach internal services.
3. **Rate limiting & quotas:** Checks per-user, per-API-key, or per-IP limits (usually backed by an in-memory local counter synced with Redis) and rejects abusive spikes with `429 Too Many Requests`.
4. **Layer 7 routing & <Term id="service-discovery">service discovery</Term>:** Inspects path, HTTP method, host, or version headers (`/v2/orders`, `Accept-Version`) and forwards the request to a healthy instance of the target service (optionally translating external REST/JSON into internal gRPC).
5. **Resilience & response handling:** Enforces per-upstream timeouts, retries on safe idempotent calls, per-service circuit breakers, response caching, and unified access metrics (`status`, `latency`, `upstream`).

<GatewayFlow />

<SocraticStep
label="Spot the 'god gateway' anti-pattern"
prompt="Your company has 12 microservices behind a single API gateway. The Checkout team proposes adding cart discount math, inventory reservation calls, and fraud-scoring orchestration directly inside the API gateway plugins 'so the mobile app only makes one call.' Why is this a classic architectural trap?"
options={[
'Embedding domain business logic turns the shared gateway into a tightly coupled bottleneck ("god gateway") that every team must deploy together, bloating edge latency and widening the blast radius of any bug',
'API gateways cannot parse JSON bodies',
'Microservices are forbidden from calling each other'
]}
correct={0}
nudge="An API gateway should handle _cross-cutting_ infrastructure concerns (TLS, auth, rate limits, routing) that apply uniformly to every service. What happens to team velocity and reliability when Checkout's business rules live inside the single shared gateway?"
devilsAdvocate={{
		prompt: 'Wait — the mobile team genuinely needs one coarse-grained call instead of 5 round trips over cellular networks. If you keep domain orchestration out of the shared gateway, how do you solve mobile chatiness cleanly?',
		options: [
			'Use a **Backend for Frontend (BFF)** — a lightweight, client-specific aggregation service owned by the mobile team behind the edge gateway, isolating mobile orchestration from web/partner traffic',
			'Force the mobile app to make 15 sequential SQL queries directly'
		],
		correct: 0,
		note: 'Keep the shared edge gateway thin (cross-cutting concerns only); push client-specific response aggregation into dedicated BFF services.'
	}}
>

Keep the shared API gateway **dumb about business rules** and **smart about traffic**. Put TLS, auth verification, rate limiting, routing, and telemetry in the gateway; keep pricing, inventory, and domain workflows in backend services (or a dedicated **BFF** owned by the frontend team when mobile needs payload aggregation). <Src id="ms-gateway" />

</SocraticStep>

### High availability, blast radius, and the Backends for Frontends (BFF) pattern

Centralizing all inbound traffic through one logical front door creates two serious risks if you design it naively:

1. **Single point of failure (SPOF):** If one reverse proxy or gateway machine handles all traffic, a single kernel panic or bad config reload takes down every service behind it. <Src id="primer" /> In production, gateways run as a **<Term id="stateless">stateless</Term>, horizontally scaled fleet** (N+2 nodes across multiple Availability Zones) behind a Layer 4 network load balancer or Anycast IP, with canary config rollouts and automatic rollback.
2. **Shared fate (noisy-neighbor upstreams):** If `/reviews` suddenly hangs for 30 seconds and the gateway shares one unbounded worker pool across all upstreams, waiting `/reviews` requests can exhaust every connection slot and starve `/checkout` and `/payments`! Production gateways isolate each upstream with **strict timeouts, per-upstream connection limits, and circuit breakers** so a sick service fails fast without poisoning healthy routes.

<SocraticStep
label="Design for gateway dependency failure"
prompt="Your API gateway fleet checks a Redis cluster on every request to enforce per-user rate limits (100 req/min). At peak traffic, a network blip makes Redis unreachable for 45 seconds. If the gateway blocks waiting for Redis with a 5-second timeout and rejects requests on error (fail-closed), your entire site goes down. What is the safer default policy for most consumer APIs?"
options={[
'Use a tight Redis timeout (e.g. 10–20 ms), fall back to local per-node in-memory rate-limit counters (or fail-open for non-critical endpoints), and alert on-call so a Redis blip never causes a total outage',
'Increase the Redis timeout to 60 seconds so requests wait patiently',
'Remove rate limiting permanently from the architecture'
]}
correct={0}
nudge="Think about blast radius: should a hiccup in a secondary rate-limit store take down 100% of paying traffic, or can each gateway node degrade gracefully using fast timeouts and local fallback limits?"
devilsAdvocate={{
		prompt: 'Is fail-open ALWAYS right when a gateway dependency fails? What about an **authentication** check or a **payment-fraud** gate?',
		options: [
			'No — security-critical controls (like authentication/authorization) must **fail-closed** (reject on unknown validity, mitigated by local stateless JWT verification), whereas soft protections like rate limits often degrade to local limits or fail-open',
			'Yes — authentication should also fail-open so users never see errors'
		],
		correct: 0,
		note: 'Distinguish security gates (fail-closed, eliminate runtime network dependencies via local JWT/JWKS checks) from traffic-shaping gates (degrade to local limits or fail-open).'
	}}
>

Never let a secondary gateway dependency turn a minor blip into a total outage. Eliminate runtime hops from the auth hot path via local JWT signature checks, cap external plugin timeouts to a few milliseconds, and decide explicitly which gates **fail-closed** (security) versus **degrade gracefully** (rate limiting, analytics).

</SocraticStep>

## Worked example

You are designing the edge layer for an e-commerce platform serving **40,000 requests/second** at peak across 15 microservices (`/catalog`, `/users`, `/cart`, `/orders`, `/payments`).

**Traffic breakdown:**

- `/catalog` (public product pages & search): **30,000 req/s** (75% of all traffic), highly cacheable for 60 seconds.
- `/users`, `/cart`, `/orders`, `/payments`: **10,000 req/s** (25%), authenticated and uncacheable.

**Step 1, compute edge cache offload.** You enable response caching at the reverse proxy / API gateway for `GET /catalog/*` with a 60-second TTL, achieving an **80% <Term id="hit-ratio">hit ratio</Term>**.

<Checkpoint
	prompt="If `/catalog` receives 30,000 req/s at the gateway and the edge response cache achieves an 80% hit ratio, how many requests per second still reach the backend `/catalog` service?"
	answer={6000}
	unit="req/s"
	tolerance={0.05}
	nudge="An 80% hit ratio means 20% of requests miss the cache (`1 - 0.80 = 0.20`). Multiply `30,000` by `0.20`."
	explanation="`30,000 × (1 - 0.80) = 6,000 req/s`. Edge caching absorbs 24,000 req/s before they ever touch your catalog servers or database — cutting backend fleet size by 5x."
/>

**Step 2, budget the gateway's added <Term id="latency">latency</Term>.** For an authenticated `POST /orders` request (cache miss):

1. **TLS 1.3 termination:** ~0 ms amortized on an existing HTTP/2 keep-alive connection (~1 RTT only on initial handshake).
2. **Local JWT verification (RS256/EdDSA via cached JWKS):** ~0.2 ms CPU, zero network calls.
3. **Pipelined Redis rate-limit check (10 ms hard timeout, local fallback):** ~1.0 ms inside the same AZ.
4. **Upstream routing over warm pooled TCP connection to `/orders`:** ~0.5 ms proxy overhead.
   Total gateway overhead is under **2 ms** — negligible compared to a 40–100 ms database write, while offloading TLS, auth, compression, and 24,000 req/s of cached reads.

**Step 3, size for high availability and isolate blast radius.** Each stateless Envoy/NGINX gateway node comfortably handles ~10,000 req/s at <50% CPU. You deploy **6 nodes** (2 per AZ across 3 AZs -> 60,000 req/s capacity) behind an L4 Network Load Balancer so losing an entire AZ still leaves 40,000 req/s of capacity. Each upstream (`/catalog`, `/orders`, `/payments`) gets its own connection pool limit and circuit breaker so a slow `/catalog` query can never starve `/payments`.

## In the real world

- **NGINX and HAProxy:** The battle-tested workhorses of web infrastructure — widely used as high-throughput Layer 7 reverse proxies, TLS terminators, static-file servers, and load balancers capable of tens of thousands of connections per box. <Src id="nginx-rp" />
- **Envoy Proxy:** Built at Lyft and now a CNCF graduate, Envoy powers modern cloud-native API gateways (Ambassador/Emissary, Contour, Istio Ingress) with native HTTP/2 & gRPC routing, dynamic service discovery, circuit breaking, and rich OpenTelemetry tracing.
- **Kong, AWS API Gateway, Apigee, and Cloudflare:** Full API-management gateways that bundle routing with developer portals, API-key lifecycle, WAF rules, and plugin ecosystems for rate limiting and OAuth/JWT validation. <Src id="wiki-gw" />
- **Netflix Zuul & Backends for Frontends (BFFs):** Netflix pioneered programmable edge gateways (Zuul) for dynamic routing, canary testing, and adaptive concurrency limiting, while teams like SoundCloud and Spotify popularized splitting one monolithic gateway into separate **web**, **iOS**, and **Android BFFs** so each client optimizes its own payloads.

## Trade-offs

| Capability             | Forward proxy          | Reverse proxy              | Load balancer              | API gateway                         |
| ---------------------- | ---------------------- | -------------------------- | -------------------------- | ----------------------------------- |
| Sits in front of       | Clients                | Backend server(s)          | Pool of identical replicas | Multiple distinct microservices     |
| Useful with 1 backend? | N/A                    | Yes (TLS, cache, security) | No (needs >= 2 replicas)   | Yes (auth, rate limits, versioning) |
| Primary routing basis  | Outbound destination   | Host / URL path            | Health + spread algorithm  | L7 path, method, headers, version   |
| Auth & per-user quotas | Outbound access rules  | Rare / basic               | No                         | Core responsibility                 |
| Typical examples       | Squid, corporate proxy | NGINX, Varnish, Caddy      | AWS NLB/ALB, HAProxy       | Envoy, Kong, AWS API Gateway        |

- **Centralized consistency vs. single point of failure and coupling:** One gateway enforces auth, TLS, and logging uniformly across 50 services — zero duplicated boilerplate — but requires strict HA (multi-AZ stateless fleet), careful canary config rollouts, and discipline against creeping business logic.
- **Extra network hop vs. backend offload:** Every request pays ~1–3 ms of extra proxy hop, but backends gain massive savings from edge TLS termination, response caching, connection pooling, and dropping bad/abusive traffic (`401`/`429`) before it reaches application CPUs.
- **One shared gateway vs. multiple BFFs:** A single gateway is simplest to operate early on; once mobile, web, and third-party partner APIs diverge sharply in payload shape or auth schemes, splitting into separate **BFFs** prevents teams from blocking each other.
- **Stateless JWT validation vs. instant token revocation:** Checking JWTs locally at the gateway gives sub-millisecond latency and zero Auth-service coupling, at the cost of delayed revocation until token expiry (mitigated with short 5–15 minute access-token TTLs and refresh tokens).

## Interview tips

- **Draw the edge stack in the right order:** `<Term id="dns">DNS</Term> → <Term id="cdn">CDN</Term> → L4 Load Balancer → API Gateway / Reverse Proxy fleet → Microservices`.
- **State clearly what goes IN vs. OUT of the gateway:** Put TLS termination, JWT/API-key auth, rate limiting, L7 path routing, caching, compression, and trace-ID injection **in**; keep domain business logic and multi-service transactions **out**.
- **Proactively address HA and failure isolation:** Never draw a single gateway box without mentioning a stateless multi-AZ fleet, per-upstream circuit breakers/timeouts, and fail-open vs. fail-closed behavior for gateway dependencies.
- **Mention BFFs when designing multi-client apps** (web + mobile + TV) to show you know how to avoid a bloated "god gateway."

**Common mistakes:**

- **Confusing a load balancer with a reverse proxy or API gateway** (saying a reverse proxy is only needed when you have multiple servers).
- **Drawing a single gateway box as a SPOF** without scaling it horizontally behind an L4 load balancer.
- **Stuffing complex business workflows into the gateway** instead of keeping it thin or using a BFF.
- **Calling the Auth database synchronously on every request** through the gateway instead of validating signed JWTs locally with cached public keys.

## Common follow-up questions

### Should the API gateway validate JWTs locally or call the Auth service on every request?

<FollowUpProbe>

Validate **JWT signatures locally** at the gateway using the Auth service's cached public keys (JWKS endpoint refreshed periodically). Local cryptographic verification takes under 1 ms of CPU and adds **zero network hops**, so a blip in the Auth service does not knock out every API call. Pair local validation with **short access-token TTLs** (for example 5–15 minutes) and refresh tokens; only add a fast Redis denylist lookup for high-security endpoints where instant revocation (such as immediate logout or compromised-account lockout) is mandatory.

</FollowUpProbe>

### When should you split one API gateway into multiple Backends for Frontends (BFFs)?

<FollowUpProbe>

Start with **one shared API gateway** for uniform cross-cutting concerns (TLS, auth, rate limiting, routing). Introduce separate **BFFs** (for example Mobile BFF, Web BFF, Public Partner API) when different client platforms need markedly different payload shapes, aggregation calls, or release cadences — for instance, a mobile screen combining data from 4 microservices into one compact JSON response to save cellular round trips while the web dashboard wants richer pagination. Keeping the edge gateway thin and letting each client team own its BFF preserves team autonomy.

</FollowUpProbe>

### If one downstream microservice hangs for 30 seconds, can it take down unrelated routes on the API gateway?

<FollowUpProbe>

Yes — **if** all upstreams share one unbounded thread or connection pool without timeouts! Slow requests to `/reviews` will pile up and exhaust every gateway worker slot, starving `/checkout` and `/payments`. Prevent shared fate with **bulkheads**: enforce strict per-route timeouts, cap max in-flight connections per upstream service, and trip a **per-upstream circuit breaker** when error rates or latency spike so the gateway fails fast (`503`) on `/reviews` while keeping `/payments` completely healthy.

</FollowUpProbe>

### If TLS is terminated at the reverse proxy or API gateway, should internal traffic to microservices be plain HTTP or encrypted?

<FollowUpProbe>

It depends on your threat model and compliance bar. In small, tightly locked-down private VPCs, terminating TLS at the gateway and speaking plain HTTP over pooled internal connections saves CPU and simplifies debugging. In **zero-trust** or regulated environments (finance, healthcare, multi-tenant Kubernetes), you still terminate public TLS at the gateway to inspect L7 headers and routes, and then re-encrypt internal hops with **mutual TLS (mTLS)** — often handled transparently by a service mesh like Envoy/Istio — so a compromised internal pod cannot sniff or spoof service-to-service traffic.

</FollowUpProbe>

## Go deeper

- [The System Design Primer: Reverse proxy (web server)](https://github.com/donnemartin/system-design-primer#reverse-proxy-web-server): concise breakdown of reverse proxy benefits, load balancer differences, and HA trade-offs.
- [Microsoft Azure Architecture Center: API Gateways in Microservices](https://learn.microsoft.com/en-us/azure/architecture/microservices/design/gateway): deep guide to Gateway Routing, Gateway Aggregation, Gateway Offloading, and the BFF pattern.
- [NGINX Documentation: NGINX Reverse Proxy](https://docs.nginx.com/nginx/admin-guide/web-server/reverse-proxy/): practical reference on header forwarding, buffering, upstream pooling, and TLS termination.
- [Envoy Proxy Documentation: Architecture Overview](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/arch_overview): how modern cloud-native L7 edge proxies handle circuit breaking, rate limiting, retries, and observability.

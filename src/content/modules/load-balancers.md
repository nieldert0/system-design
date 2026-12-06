---
slug: load-balancers
title: Load balancers
section: edge
upgraded: true
socratic: true
readFirst:
  - performance-vs-scalability
  - how-the-internet-works
sources:
  - id: primer
    title: The System Design Primer, Load balancer
    url: https://github.com/donnemartin/system-design-primer#load-balancer
    license: CC BY 4.0
    use: copied
quiz:
  - prompt: What do load balancers do?
    options:
      - Store sessions on disk
      - Distribute incoming client requests to computing resources such as application servers and databases
      - Translate names to IPs
      - Compress images
    correct: 1
    explanation: They spread requests across servers and return each response to the right client.
  - prompt: What does a layer 4 load balancer look at?
    options:
      - Cookies and headers
      - Source and destination IP addresses and ports, not the packet contents
      - The request body
      - DNS records
    correct: 1
    explanation: Layer 4 works at the transport layer.
  - prompt: You want /video traffic on video servers and /billing on hardened servers. What do you need?
    options:
      - A layer 4 load balancer
      - A layer 7 load balancer
      - DNS round robin
      - UDP
    correct: 1
    explanation: Layer 7 reads the application message, so it can route by path, header or cookie.
  - prompt: What is SSL termination at the load balancer?
    options:
      - Blocking HTTPS
      - Decrypting requests and encrypting responses so backends skip that work
      - Expiring certificates
      - Closing idle connections
    correct: 1
    explanation: It also removes the need to install certificates on every server.
  - prompt: Why should servers behind a load balancer be stateless?
    options:
      - Stateless servers are cheaper per CPU
      - So any server can handle any request; sessions live in a shared store like Redis
      - Load balancers cannot route stateful traffic
      - To save disk
    correct: 1
    explanation: If user data lives on one server, losing or adding servers breaks sessions.
  - prompt: A single load balancer is a single point of failure. What is the common fix?
    options:
      - Remove it
      - Run multiple load balancers in active-passive or active-active mode
      - Use bigger hardware
      - Use UDP
    correct: 1
    explanation: Redundant load balancers remove the single point of failure, at some complexity.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import LoadBalancerFlow from '#lib/diagrams/LoadBalancerFlow.svelte';
</script>

A load balancer sits in front of a pool of servers and spreads traffic across them so you can add capacity horizontally, route around dead hosts in seconds, and deploy without downtime.

## What it is

**<Term id="load-balancer">Load balancers</Term>** distribute incoming client requests to computing resources such as application servers and databases. In each case, the load balancer returns the response from the computing resource to the appropriate client. Load balancers are effective at: <Src id="primer" />

- Preventing requests from going to unhealthy servers
- Preventing overloading resources
- Helping to eliminate a single point of failure

Load balancers can be implemented with dedicated hardware (expensive) or with software such as **HAProxy**, **Nginx**, or **Envoy**, or managed cloud services like AWS ALB/NLB. <Src id="primer" />

## How it works

### Health checks, TLS termination, and algorithms

Additional benefits include: <Src id="primer" />

- **SSL/TLS termination** - Decrypt incoming requests and encrypt server responses so backend servers do not have to perform these potentially expensive operations, and remove the need to install X.509 certificates on every backend.
- **Session persistence (sticky sessions)** - Issue cookies and route a specific client's requests to the same instance when a legacy app keeps state locally (though stateless backends are far preferable).
- **Active health checks & graceful draining** - Periodically probe `/healthz` on every backend; stop sending new requests to a failing host within seconds, and let in-flight requests finish before removing a server during a deploy.

Common routing algorithms:

- **Round robin / weighted round robin** — cycles through servers in order (simple, assumes uniform request cost and uniform servers unless weighted).
- **Least connections** — sends each new request to the server with the fewest active connections (much better when some requests take 5 ms and others take 5 seconds).
- **Power of Two Choices (P2C)** — picks two backends at random and routes to the less loaded one, avoiding herd behavior in large multi-LB fleets.
- **IP / consistent hash** — routes the same client or key to the same backend to boost local cache locality.

<LoadBalancerFlow />

### Layer 4 vs. Layer 7

>

**Layer 4.** Layer 4 load balancers look at info at the transport layer to decide how to distribute requests — source and destination <Term id="ip-address">IP addresses</Term> and ports in the header, never the packet contents. They forward packets using Network Address Translation (NAT) or Direct Server Return (DSR), making them ultra-fast and protocol-agnostic (HTTP, gRPC, PostgreSQL, raw TCP/UDP). <Src id="primer" />

**Layer 7.** Layer 7 load balancers look at the application layer: HTTP path, host, headers, and cookies. They terminate the client's TCP/TLS connection, read the HTTP request, choose a backend pool, and forward over a pooled backend connection. That unlocks path routing, auth checks, rate limiting, and per-request HTTP/2 load balancing (crucial because L4 would pin a long-lived HTTP/2 or gRPC connection to a single backend!). <Src id="primer" />

### Stateless backends and eliminating the LB as a SPOF

Load balancers make <Term id="horizontal-scaling">horizontal scaling</Term> work, which brings its own needs: <Src id="primer" />

- Servers should be **<Term id="stateless">stateless</Term>**: no user sessions or uploaded files in local server RAM or disk.
- Store sessions in a centralized store such as Redis or a database, or use signed stateless tokens (JWT).
- Downstream stores (databases, caches) must handle more simultaneous connections as app servers scale out.
- **Redundant load balancers:** A single load balancer is itself a single point of failure, so production runs multiple load balancers in **active-passive** (floating virtual IP / VRRP failover) or **active-active** mode (DNS or BGP ECMP/Anycast spreading traffic across a fleet of LBs). <Src id="primer" />

## Worked example

An API receives **12,000 requests/s** across 12 stateless app servers behind an **active-active Layer 7 load balancer** (2 LB nodes across 2 availability zones). Requests have mixed duration: 90% are fast catalog reads (10 ms), while 10% are heavy PDF export jobs (2,000 ms).

**Step 1, pick the routing algorithm.** Under plain **round robin**, Server 4 might happen to receive 40 heavy 2-second PDF exports while Server 5 gets fast 10 ms reads. Round robin keeps sending Server 4 an equal share of new requests even though its worker queue is backed up. Switching to **least connections** (or Power of Two Choices) automatically steers new traffic away from busy servers toward idle ones.

**Step 2, split workloads at Layer 7.** Better yet, because the LB operates at Layer 7, route `/exports/*` to a dedicated 4-server export pool and `/catalog/*` to an 8-server fast-read pool. Slow exports can no longer starve fast catalog reads.

<Checkpoint
	prompt="During a deploy, 2 of the 8 catalog servers are draining (leaving 6 active). Each catalog server safely handles 2,000 req/s at 60% busy. What is the maximum safe catalog throughput (req/s) across the 6 remaining servers?"
	answer={12000}
	unit="req/s"
	tolerance={0.05}
	nudge="Multiply 6 remaining active servers by 2,000 req/s per server."
	explanation="6 × 2,000 = 12,000 req/s — enough to absorb the full 10,800 req/s catalog share (90% of 12,000) during a rolling deploy without overloading any host."
/>

**Step 3, handle a crashed backend and a crashed LB.**

- When Catalog Server 3 hangs, the LB's `/healthz` check (every 5 seconds, unhealthy after 2 misses) pulls Server 3 out of rotation within 10 seconds, while clients only see a brief blip covered by retries.
- When LB Node 1 crashes in AZ-A, DNS health checks (or BGP ECMP in an NLB/Anycast tier) stop routing to LB Node 1 and LB Node 2 in AZ-B carries the full 12,000 req/s seamlessly (each LB node is sized to handle 100% of peak traffic).

## In the real world

- **AWS NLB (L4) vs. AWS ALB (L7).** AWS Network Load Balancer operates at Layer 4 with ultra-low latency, static IPs, and millions of connections per second (great for TLS passthrough, game servers, or fronting an Envoy fleet). Application Load Balancer operates at Layer 7 for HTTP/HTTPS/gRPC path routing, OIDC auth, and WAF integration.
- **Envoy Proxy and gRPC.** Because gRPC multiplexes thousands of RPCs over one long-lived HTTP/2 TCP connection, a Layer 4 load balancer pins the entire connection to one backend pod! Teams use Layer 7 proxies like Envoy (or client-side load balancing) to balance individual gRPC _requests_ across pods.
- **Google Maglev / Meta Katran.** Hyperscalers front their entire edge with **BGP ECMP + stateless Layer 4 software load balancers** (using consistent hashing so any LB node maps the same TCP 5-tuple to the same L7 proxy without syncing connection tables), which then fan out to Layer 7 proxies like Envoy or Proxygen.
- **HAProxy and Nginx.** The workhorses of self-hosted load balancing, supporting both L4 (`mode tcp` / `stream`) and L7 (`mode http`), active health checks, connection draining, and TLS termination.

## Trade-offs

- **Layer 4 vs. Layer 7.** L4 uses less CPU and adds negligible latency, but cannot read paths/headers or balance individual HTTP/2 streams inside one TCP connection. L7 unlocks rich routing, TLS termination, and per-request balancing at slightly higher CPU cost.
- **Sticky sessions vs. stateless backends.** Sticky sessions let legacy stateful apps sit behind an LB quickly, but break uneven load distribution and drop user sessions whenever a backend crashes or scales down. Shared session stores (Redis) keep every backend interchangeable.
- **Single LB vs. redundant active-active LBs.** A single LB is simple but becomes a single point of failure; active-active LBs across AZs eliminate the SPOF at the cost of extra infrastructure and DNS/BGP setup. <Src id="primer" />
- The load balancer itself can become a bottleneck if under-provisioned or misconfigured. <Src id="primer" />

## Interview tips

- Put a load balancer in front of every horizontally scaled tier (web servers, internal services, even read replicas) and state that it runs active health checks.
- Explicitly name **L4 vs. L7** and tie the choice to the workload: L7 for HTTP/gRPC path routing and TLS termination; L4 for raw TCP/UDP or ultra-high-throughput edge ingress.
- Mention **stateless servers + shared session store (Redis)** so horizontal scaling actually works.
- Remember **redundant LBs** (active-active across AZs) so the load balancer isn't a single point of failure.

**Common mistakes:**

- **Using Layer 4 load balancing for gRPC / HTTP/2** without realizing one persistent TCP connection sticks all traffic to a single backend pod.
- **Keeping sessions in app-server RAM** behind a round-robin load balancer.
- **Using round robin for wildly uneven request durations** instead of least-connections or isolated worker pools.
- **Forgetting connection draining**, causing 502 errors on every deploy when servers shut down mid-request.

## Common follow-up questions

### Why does a Layer 4 load balancer break load distribution for gRPC or HTTP/2?

<FollowUpProbe>

HTTP/2 and gRPC multiplex thousands of concurrent requests over a **single long-lived TCP connection**. A Layer 4 load balancer makes its routing decision once when the TCP connection opens, so all subsequent RPCs from that client stick to one backend server — even when new pods scale up. Use a **Layer 7 load balancer** (like Envoy or ALB) that understands HTTP/2 streams, or client-side load balancing via service discovery.

</FollowUpProbe>

### How do you avoid a single load balancer becoming a single point of failure or throughput bottleneck?

<FollowUpProbe>

Run multiple load balancer nodes in **active-active** mode across availability zones. At cloud scale, a Layer 4 BGP ECMP / Anycast tier (like AWS NLB, Maglev, or Katran) spreads packets across a horizontal fleet of Layer 7 proxies, and each AZ is sized to carry peak load if another AZ fails.

</FollowUpProbe>

### What is the difference between a load balancer and a reverse proxy / API gateway?

<FollowUpProbe>

They overlap heavily in software (Nginx and Envoy do both), but differ in role: a **load balancer** focuses on spreading traffic across multiple identical backends with health checks; a **reverse proxy / API gateway** sits in front of one or more distinct services to handle cross-cutting API concerns like authentication, rate limiting, request transformation, and caching.

</FollowUpProbe>

### What should a backend's `/healthz` endpoint check — and what should it NOT check?

<FollowUpProbe>

Check that the server process is alive, able to accept requests, and initialized (liveness/readiness). **Do not** make `/healthz` fail whenever a shared downstream database has a brief blip — otherwise the load balancer marks _every_ app server unhealthy at once and takes down the entire fleet instead of serving degraded/cached responses.

</FollowUpProbe>

## Go deeper

- [The System Design Primer: Load balancer](https://github.com/donnemartin/system-design-primer#load-balancer): overview of L4/L7, active-passive/active-active setups, and horizontal scaling requirements.
- [NGINX: Choosing an NGINX Load Balancing Method](https://docs.nginx.com/nginx/admin-guide/load-balancer/http-load-balancer/): round robin, least connections, IP hash, and active health checks in practice.
- [Google Maglev: A Fast and Reliable Software Network Load Balancer (NSDI 2016)](https://research.google/pubs/maglev-a-fast-and-reliable-software-network-load-balancer/): how hyperscalers build horizontally scalable L4 load balancers with ECMP and consistent hashing.

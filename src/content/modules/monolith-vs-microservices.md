---
slug: monolith-vs-microservices
title: Monolith vs microservices vs serverless
section: architecture
upgraded: true
socratic: true
readFirst:
  - performance-vs-scalability
  - api-design
  - reverse-proxies-api-gateways
sources:
  - id: primer-ms
    title: The System Design Primer, Microservices
    url: https://github.com/donnemartin/system-design-primer#microservices
    license: CC BY 4.0
    use: reworded
  - id: wiki-ms
    title: Wikipedia, Microservices
    url: https://en.wikipedia.org/wiki/Microservices
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-mono
    title: Wikipedia, Monolithic application
    url: https://en.wikipedia.org/wiki/Monolithic_application
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-sls
    title: Wikipedia, Serverless computing
    url: https://en.wikipedia.org/wiki/Serverless_computing
    license: CC BY-SA 4.0
    use: reworded
  - id: fowler-ms
    title: Martin Fowler & James Lewis, Microservices
    url: https://martinfowler.com/articles/microservices.html
    license: All rights reserved
    use: reworded
  - id: fowler-monolithfirst
    title: Martin Fowler, MonolithFirst
    url: https://martinfowler.com/bliki/MonolithFirst.html
    license: All rights reserved
    use: reworded
quiz:
  - prompt: What is a monolith?
    options:
      - An app split into many small services
      - One application deployed as a single unit, with all features in one codebase and process
      - A database with one table
      - A function that runs on demand
    correct: 1
    explanation: Every feature ships together; a change to one part redeploys the whole thing.
  - prompt: What is a key benefit of microservices?
    options:
      - Teams can deploy and scale each service independently
      - There is less to monitor
      - Transactions across services are easy
      - Calls between parts are faster
    correct: 0
    explanation: Independent deploys and scaling are the point; the cost is a distributed system.
  - prompt: Which problem do microservices add that a monolith does not have?
    options:
      - Code cannot be split into modules
      - You cannot use a database
      - You cannot scale horizontally
      - Function calls become network calls that can fail or be slow
    correct: 3
    explanation: Every remote call needs timeouts, retries and handling for partial failure.
  - prompt: A two-person startup is building its first product. What is the usual advice?
    options:
      - Write everything in one file
      - Start with 30 microservices
      - Start with a well-structured monolith and split out services when there is a clear reason
      - Use only serverless functions for everything, always
    correct: 2
    explanation: Service boundaries are hard to get right before you understand the domain.
  - prompt: In microservices, why should each service own its data?
    options:
      - Databases are cheap
      - So services stay decoupled; others go through its API instead of its tables
      - So joins are faster
      - It is required by HTTP
    correct: 1
    explanation: A shared database couples services' schemas and deploys back together.
  - prompt: What is a typical downside of serverless functions?
    options:
      - Cold starts add latency, and run time and vendor features are limited
      - You pay for idle servers
      - They cannot scale
      - You must patch the servers yourself
    correct: 0
    explanation: The provider manages servers and scales to zero, which brings cold starts and lock-in.
  - prompt: What is a "distributed monolith"?
    options:
      - A monolith running on two load-balanced servers
      - Microservices that are tightly coupled (sharing a database or synchronous call chains) so they still must be deployed together, combining monolith coupling with distributed-system failure modes
      - A serverless function that calls a relational database
      - A modular monolith with clean package boundaries
    correct: 1
    explanation: "A distributed monolith gives you the worst of both worlds: lockstep deployments plus network latency and partial failures."
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import MonolithVsMicroservices from '#lib/diagrams/MonolithVsMicroservices.svelte';
</script>

How you divide an application into deployable units is one of the highest-leverage decisions in software architecture. It shapes how fast teams ship, how the system scales under uneven load, how transactions stay consistent, and how failures propagate when something breaks at 3 a.m.

## What it is

A **<Term id="monolith">monolith</Term>** is an application built, tested, and deployed as a single unit. User-facing routes, business logic, background jobs, and data access live in one codebase and typically run inside one operating-system process, backed by one primary database. <Src id="wiki-mono" /> Crucially, "monolith" describes the **deployment unit**, not code quality: a **modular monolith** enforces clean internal module boundaries and interfaces while still shipping as one artifact.

**<Term id="microservices">Microservices</Term>** decompose an application into a suite of small, independently deployable services, each aligned around a single business capability (such as billing, inventory, or search). Services communicate over the network using <Term id="http">HTTP</Term>, <Term id="rpc">RPC</Term> (such as gRPC), or asynchronous events, and each service owns its private datastore. <Src id="primer-ms" /> <Src id="wiki-ms" /> <Src id="fowler-ms" />

**<Term id="serverless">Serverless</Term>** (specifically Function-as-a-Service, or FaaS, such as AWS Lambda or Cloudflare Workers) takes decomposition down to individual event-triggered functions. The cloud provider provisions compute on demand, scales automatically down to zero when idle, and bills per invocation and millisecond of execution. You write stateless handler code and manage no underlying servers. <Src id="wiki-sls" />

## How it works

### Monolith and modular monolith

In a monolith, a single build pipeline compiles and deploys the entire application. You still achieve <Term id="horizontal-scaling">horizontal scaling</Term> by running multiple identical replicas behind a <Term id="load-balancer">load balancer</Term>, but every replica carries the full codebase. <Src id="wiki-mono" />

Communication between domains — say, `Orders` calling `Inventory` — is an **in-process function call** that takes nanoseconds, is type-checked at compile time, and cannot drop packets or time out on the network. Even better, because both domains share one relational database, creating an order and decrementing stock can happen inside a single <Term id="acid">ACID</Term> <Term id="transaction">transaction</Term>: either both commit or both roll back cleanly.

The failure mode of a monolith is organizational and operational, not inherently technical. As dozens of engineers commit to one repository, build and test times stretch, merge conflicts mount, a memory leak in a minor reporting endpoint can crash checkout in the same process, and you cannot scale the CPU-heavy video encoder without also scaling the lightweight user-profile code bundled beside it.

### Microservices and bounded contexts

In a microservices architecture, an e-commerce platform splits into separate services such as Users, Catalog, Cart, Orders, and Payments. External clients enter through an API gateway (<Term id="reverse-proxy">reverse proxy</Term>), which handles routing, TLS termination, and rate limiting. Internally, services locate healthy peers through <Term id="service-discovery">service discovery</Term> backed by a <Term id="service-registry">service registry</Term> (or Kubernetes DNS/service mesh). <Src id="primer-ms" /> <Src id="wiki-ms" />

<MonolithVsMicroservices />

Two structural rules make microservices actually work:

1. **Database per service.** Each service owns its schema and tables privately. Other services never query another service's database directly — they call its API or subscribe to its published events. Sharing a database secretly re-couples deployments: a column rename in `Orders` breaks `Billing` at runtime. <Src id="fowler-ms" />
2. **Design for partial failure and eventual consistency.** Because an in-process call is now a network hop, every downstream dependency can stall or return errors. Services must enforce strict timeouts, bounded retries with jitter, circuit breakers, and <Term id="idempotency-key">idempotency keys</Term>. Multi-service workflows cannot use a single database transaction; instead, they use asynchronous <Term id="message-queue">message queues</Term>, <Term id="pub-sub">pub/sub</Term> events, and **sagas** (sequences of local transactions with compensating actions if a later step fails), accepting <Term id="eventual-consistency">eventual consistency</Term>. <Src id="wiki-ms" />

<SocraticStep
label="Avoid the distributed monolith trap"
prompt="A 12-person startup splits its monolith into 8 microservices so teams can 'move faster.' To save time, all 8 services still read and write the same PostgreSQL database, and a single checkout request synchronously chains HTTP calls through 6 services in sequence. What did the team actually build?"
options={[
'A **distributed monolith**: they kept tight schema and deployment coupling while adding network latency, cascading failures, and distributed debugging overhead',
'A clean cloud-native architecture that scales every team independently',
'A serverless event-driven system with zero operational cost'
]}
correct={0}
nudge="Ask two questions: Can the Payments team change a database column without coordinating with the other 7 teams? And if any 1 of the 6 synchronous services slows down, what happens to checkout?"
devilsAdvocate={{
		prompt: 'If splitting into microservices too early often creates a distributed monolith, why not enforce strict module boundaries inside one codebase first (a modular monolith)?',
		options: [
			'A modular monolith lets you discover the true domain boundaries cheaply — refactoring an in-process interface takes minutes, whereas refactoring a live network API and migrating databases takes months',
			'Because modular monoliths cannot run behind a load balancer'
		],
		correct: 0,
		note: 'This is Martin Fowler\'s MonolithFirst principle: earn your service boundaries before paying the distributed-systems tax.'
	}}
>

Splitting code across network boundaries before you truly understand the domain almost always creates a **distributed monolith** — services that still must be changed and deployed in lockstep, now cursed with network partitions, tail-latency amplification, and distributed debugging. Starting with a **modular monolith** gives you clean internal boundaries, fast compile-time refactoring, and simple ACID transactions, while making future extraction straightforward once a clear bottleneck emerges. <Src id="fowler-monolithfirst" />

</SocraticStep>

### Serverless (FaaS) and event-driven execution

In a serverless model, you deploy individual functions triggered by events: an HTTP call via an API gateway, a new image landing in <Term id="object-storage">object storage</Term>, a cron schedule, or a record arriving in a queue. <Src id="wiki-sls" /> When an event arrives and no warm execution environment is available, the cloud provider allocates a microVM or <Term id="container">container</Term>, initializes your runtime and dependencies (**cold start**), executes the handler, and keeps the instance warm briefly to reuse for subsequent requests.

Because functions are ephemeral and stateless, all durable state lives in external managed services (DynamoDB, Aurora Serverless, S3, SQS). Scaling is automatic per concurrent request — jumping from 0 to 1,000 concurrent executions in seconds and dropping back to 0 overnight — which makes serverless unbeatable for bursty, glue, and background workloads.

### Migrating safely: the Strangler Fig pattern

When a mature monolith genuinely outgrows a single deployable unit, successful teams rarely attempt a "big bang rewrite." Instead, they apply the **Strangler Fig pattern**:

1. Place a routing layer (API gateway or reverse proxy) in front of the monolith.
2. Extract **one** well-understood, high-pain capability — for example, PDF invoice generation or search indexing — into a standalone service with its own datastore.
3. Route traffic for that capability to the new service (using shadow traffic or a canary rollout) while the monolith continues serving everything else.
4. Repeat only when a concrete organizational or scaling bottleneck justifies the next split.

<SocraticStep
label="Choose the right compute model for uneven workloads"
prompt="Your SaaS platform runs a core REST API serving a steady 1,500 requests/second all day (with strict p99 latency under 40 ms), PLUS a monthly billing job that generates 200,000 PDF invoices over 20 minutes on the 1st of every month and sits completely idle the other 29 days. How should you architect these two workloads?"
options={[
'Run the steady, latency-sensitive core API on always-on servers/containers (monolith or coarse services) and run the spiky, bursty monthly PDF generation on serverless functions triggered by a queue',
'Run everything on serverless functions so you never manage a container, even at steady 1,500 RPS',
'Provision 50 dedicated always-on EC2 servers just for the PDF generator and leave them idle 99.9% of the month'
]}
correct={0}
nudge="Compare two costs: always-on compute is cheap per request at steady high utilization (and has zero cold starts), while serverless shines when idle time is 99% and bursts need instant concurrency."
devilsAdvocate={{
		prompt: 'If 1,000 serverless PDF workers spin up simultaneously and each opens a direct TCP connection to your primary Postgres database, what breaks?',
		options: [
			'Postgres hits its `max_connections` limit and starts rejecting core API traffic — serverless fan-out requires a connection pooler (like PgBouncer/RDS Proxy) or reading pre-fetched payloads from the queue/object storage',
			'Serverless functions cannot speak TCP'
		],
		correct: 0,
		note: 'Instant serverless concurrency can accidentally DDoS your own relational database if you do not bound concurrency and pool connections.'
	}}
>

Real production systems are almost always **hybrids**. Always-on containers or servers deliver predictable low latency and lower unit cost for steady baseline traffic, while serverless functions absorb spiky, asynchronous, or scheduled bursts without paying for idle hardware.

</SocraticStep>

## Worked example

Consider an e-commerce checkout request handled in two ways: first as a **modular monolith**, then split into a **synchronous chain of 5 microservices** (`Gateway -> Orders -> Inventory -> Pricing -> Payments -> Notifications`).

Suppose each individual microservice has **99.9% availability** (`0.999`) — meaning ~43 minutes of downtime per month — and each service's p99 response time is **30 ms** (including network serialization and local DB query).

**Step 1, calculate composite availability of a synchronous chain.** Because a synchronous chain fails if _any_ of the 5 services fails, the combined availability is the product of all 5 availabilities: `0.999^5`.

<Checkpoint
	prompt="If a checkout request synchronously calls 5 independent microservices in sequence and each service has 99.9% availability, what is the composite availability of checkout (as a percentage, e.g., 99.5)?"
	answer={99.5}
	unit="%"
	tolerance={0.05}
	nudge="Multiply 0.999 by itself 5 times: `0.999^5 ≈ 0.99501`, then convert to a percentage."
	explanation="`0.999^5 = 0.99501`, or **99.5%** — roughly **3.6 hours of downtime per month**, 5× worse than a single 99.9% service! That is why synchronous chains must stay shallow and non-critical steps (like Notifications) must move to async queues."
/>

**Step 2, compare tail latency.** In the monolith, calling Inventory, Pricing, and Orders happens in-process (~0.01 ms overhead) inside one database round trip (~15 ms total). In the 5-hop synchronous microservices chain, even if 4 services respond quickly, the caller waits for the sum of sequential hops plus network jitter — pushing p99 latency from ~15 ms to **150+ ms**.

**Step 3, compare serverless vs. container cost at steady load.** Suppose the core API handles **1,000 requests/second** continuously (`~2.59 billion` requests/month), each taking 50 ms on 512 MB RAM:

- **Serverless (AWS Lambda pricing ballpark):** At ~$0.20 per million requests plus compute duration (~$0.0000083 per GB-second), 2.59B requests × 0.025 GB-s ≈ 64.8M GB-s. Total ≈ `$518` (requests) + `$540` (compute) ≈ **$1,058/month** — plus API Gateway fees (~$2,590/month at $1/M HTTP API requests), totaling **~$3,600/month** before cold-start tuning.
- **Always-on containers (e.g., 4–6 small instances behind an ALB):** Roughly **$200–$400/month** with zero cold starts and warm database connection pools.

Now flip the traffic profile to **10,000 webhook events/day** (300,000/month): serverless costs **under $1/month** (well inside free tiers), whereas keeping even two redundant servers alive costs $60–$120/month plus patching.

## In the real world

- **Shopify (Modular Monolith at massive scale).** Shopify runs one of the largest Ruby on Rails codebases in the world, serving millions of requests per minute during Black Friday. Rather than fragmenting into hundreds of microservices, Shopify invested heavily in **Packwerk** to enforce strict internal module boundaries and domain APIs inside a modular monolith — extracting only a handful of truly distinct services where isolation mattered.
- **Amazon Prime Video (Microservices/Serverless back to Monolith).** In 2023, the Prime Video audio/video quality monitoring team publicly documented migrating a high-throughput media inspection pipeline _from_ distributed AWS Lambda functions and Step Functions _back into_ a single container-based monolith. Eliminating constant S3 intermediate writes and cross-service serialization cut infrastructure costs by **over 90%** and unlocked higher throughput.
- **Netflix and Uber (Microservices for organizational scale).** Both companies operate hundreds to thousands of microservices — not because a single request runs faster over 20 network hops, but because thousands of engineers cannot productively deploy one shared binary. They pair microservices with heavy platform investments: <Term id="distributed-tracing">distributed tracing</Term>, service meshes, automated <Term id="ci-cd">CI/CD</Term>, and chaos testing.
- **Stripe and Figma (Pragmatic coarse services + serverless edges).** Many high-growth companies keep their core transactional engine as a small number of coarse services (preserving simple ACID transactions and low latency) while pushing edge webhooks, image thumbnailing, and isolated customer plugins to serverless functions.

## Trade-offs

| Dimension           | Monolith / Modular Monolith    | Microservices                             | Serverless (FaaS)                 |
| ------------------- | ------------------------------ | ----------------------------------------- | --------------------------------- |
| Deployment unit     | Whole application at once      | Per service (independent pipelines)       | Per function                      |
| Scaling granularity | Whole app horizontally         | Per service independently                 | Automatic, per concurrent event   |
| Internal calls      | In-process (nanoseconds)       | Network RPC/HTTP or async events (ms)     | Events, queues, or HTTP           |
| Data consistency    | Single-DB ACID transactions    | Sagas, outbox pattern, eventual           | External managed DBs, eventual    |
| Operational burden  | Low (one deploy, one log stream)| High (discovery, mesh, tracing, CI/CD)    | Low infra ops, high vendor lock-in|
| Primary failure mode| Big ball of mud, slow deploys  | Distributed monolith, cascading failures  | Cold starts, DB connection storms |

- **Microservices trade code complexity for operational complexity.** You simplify each individual repository, but you now run a distributed system requiring <Term id="observability">observability</Term> (metrics, logs, traces), <Term id="service-discovery">service discovery</Term>, schema versioning, and fault-tolerant clients. <Src id="wiki-ms" />
- **Conway's Law rules service boundaries.** Organizations tend to design systems that mirror their communication structure. Microservices shine when you have **multiple autonomous teams** (often 30–50+ engineers) stepping on each other's deploys, not when 5 engineers want a résumé-driven architecture. <Src id="fowler-ms" />
- **Serverless economics invert at high steady utilization.** Pay-per-use is unbeatable when traffic is spiky or idle most of the day, and expensive (plus cold-start prone) when traffic is steady and high. <Src id="wiki-sls" />

## Interview tips

- **Default to a modular monolith (or a few coarse services) for greenfield products**, and state the exact triggers that would justify splitting later: independent team velocity, drastically different scaling/hardware profiles (e.g., GPU inference vs. CRUD web tier), or strict fault/security isolation (e.g., PCI-scoped payment vault).
- **When you draw microservices, draw the supporting infrastructure too:** API gateway, service discovery, **database per service** (never a shared DB), an async queue/event bus for decoupling non-critical work (like emails/notifications), and distributed tracing.
- **Explicitly call out the distributed-systems tax:** network timeouts, retries with idempotency keys, circuit breakers, and eventual consistency (sagas/outbox) instead of cross-service ACID transactions.
- **Use serverless surgically:** recommend FaaS for event-driven, spiky, or glue tasks (thumbnail generation, webhook processing, scheduled batch fan-out) — and mention cold starts, execution time limits (e.g., 15 min on AWS Lambda), and database connection pooling.

**Common mistakes:**

- **Jumping straight to 15 microservices for a brand-new MVP** without justifying why a modular monolith would fail.
- **Drawing microservices that all share one central SQL database**, which creates a distributed monolith.
- **Chaining 5+ synchronous RPC calls on the critical user path**, multiplying tail latency and slashing composite availability.
- **Recommending serverless for steady, high-QPS, ultra-low-latency APIs or long-running WebSocket servers** without addressing cold starts, cost, and connection limits.

## Common follow-up questions

### When is the exact right time to split a service out of a monolith?

<FollowUpProbe>

Split only when a concrete pain outweighs the distributed-systems tax. The four strongest triggers are: (1) **organizational friction** — multiple teams constantly block each other on deploys and merge conflicts; (2) **divergent scaling or hardware needs** — e.g., an ML inference or video transcoding workload needs GPUs and independent <Term id="autoscaling">autoscaling</Term> while the core CRUD API runs on cheap CPUs; (3) **fault or security isolation** — isolating a PCI-compliant payment service or an unstable third-party integration so it cannot crash the main process; and (4) **polyglot requirements** — needing a different runtime (e.g., Rust/Go for a high-throughput proxy alongside a Python/Ruby web app).

</FollowUpProbe>

### How do you keep data consistent across microservices without distributed 2-phase commit (2PC)?

<FollowUpProbe>

Most production microservices avoid distributed 2-phase commit because it holds locks across the network and blocks if the coordinator crashes. Instead, teams combine the **Transactional Outbox pattern** (write the business state change and an outbox event row in the _same_ local ACID transaction, then relay the outbox row to Kafka/SQS) with **Sagas** — a sequence of local transactions where each service publishes an event to trigger the next step, and executes a **compensating transaction** (like issuing a refund or releasing reserved inventory) if a downstream step fails. Every consumer uses an idempotency key so duplicate event deliveries are safe.

</FollowUpProbe>

### How do you mitigate serverless cold starts if you need low latency?

<FollowUpProbe>

Cold starts come from provisioning a fresh container/microVM and initializing the language runtime and dependencies. You can shrink them by: (1) choosing lightweight runtimes (Go, Rust, or stripped-down Node/Python rather than heavy JVM frameworks without snapshotting); (2) minimizing deployment bundle size and lazy-loading rarely used SDKs; (3) using **provisioned concurrency** (paying to keep a warm baseline pool ready, which trades away scale-to-zero for predictable latency); or (4) moving steady, latency-critical paths to always-on containers in <Term id="kubernetes">Kubernetes</Term>/ECS while keeping serverless for async event handlers where 200 ms of cold start is invisible to users.

</FollowUpProbe>

### What is the difference between a modular monolith and a "big ball of mud"?

<FollowUpProbe>

Both deploy as a single unit, but a **big ball of mud** lets any file import any internal helper or query any database table directly, turning every change into a game of Jenga. A **modular monolith** enforces strict boundaries at compile or lint time: each business domain exposes a narrow public interface, owns its own tables/schema logically, and forbids cross-module SQL joins or direct table writes. You get the operational simplicity and ACID transactions of one deployment today, with clean seams ready to extract into microservices if you ever need to.

</FollowUpProbe>

## Go deeper

- [Martin Fowler & James Lewis: Microservices](https://martinfowler.com/articles/microservices.html): the foundational essay defining microservices, bounded contexts, decentralized data management, and organizational alignment.
- [Martin Fowler: MonolithFirst](https://martinfowler.com/bliki/MonolithFirst.html): why almost every successful microservices architecture evolved out of a monolith that grew too big.
- [Prime Video Tech: Scaling up the Prime Video audio/video monitoring service and reducing costs by 90%](https://www.primevideotech.com/video-streaming/scaling-up-the-prime-video-audio-video-monitoring-service-and-reducing-costs-by-90): a famous real-world case study on when moving _back_ from serverless/microservices to a monolith wins dramatically.

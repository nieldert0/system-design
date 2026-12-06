---
slug: monolith-vs-microservices
title: Monolith vs microservices vs serverless
socratic: true
section: architecture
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
  - id: lambda-quotas
    title: "AWS Lambda quotas, Amazon Web Services"
    url: https://docs.aws.amazon.com/lambda/latest/dg/getting-started-limits.html
    license: cited
    use: reworded
  - id: aws-lambda-pricing
    title: "AWS Lambda pricing"
    url: https://aws.amazon.com/lambda/pricing/
    license: cited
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
  - prompt: In microservices, why should each service own its data?
    options:
      - Databases are cheap
      - So services stay decoupled; others go through its API instead of its tables
      - So joins are faster
      - It is required by HTTP
    correct: 1
    explanation: A shared database couples services' schemas and deploys back together.
  - prompt: In the worked example, checkout calls five services in a chain and each is up 99.9% of the time. Roughly how available is checkout?
    options:
      - 99.9%, the same as each service
      - About 99.5%, because the failures multiply (0.999^5)
      - 99.99%, because there are more servers
      - About 95%
    correct: 1
    explanation: A request succeeds only if every hop succeeds, so availabilities multiply. Five nines-of-three become about 99.5%, or roughly 3.6 hours down a month instead of 43 minutes.
  - prompt: In the worked example, why is splitting search out of the monolith a better first move than splitting checkout?
    options:
      - Search has the most code
      - Search needs very different scaling (it uses most of the CPU) and only reads data, so it can be cut out without a cross-service transaction
      - Checkout is never busy
      - Search cannot run in a monolith
    correct: 1
    explanation: A good first service has a clear scaling or team reason and a clean data boundary. Checkout touches orders, stock and payment in one transaction, so splitting it first forces sagas.
  - prompt: A function runs 1,000 times a second, all day, every day. Why might serverless be the wrong choice?
    options:
      - It cannot handle that many calls
      - At steady high load, paying per request and per GB-second costs several times more than a few always-on servers
      - Serverless functions cannot call databases
      - Cold starts happen on every call
    correct: 1
    explanation: Serverless wins on spiky or low traffic because idle costs nothing. Busy all the time, you pay a premium for capacity you could have rented flat.
  - prompt: Two services must both be redeployed together whenever either changes, and they share one database schema. What is this called?
    options:
      - A modular monolith
      - A distributed monolith
      - A service mesh
      - Serverless
    correct: 1
    explanation: It has the network costs of microservices and the coupling of a monolith, the worst of both.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import MonolithVsMicroservices from '#lib/diagrams/MonolithVsMicroservices.svelte';
</script>

How you cut an application into deployable pieces decides how teams ship, how the system scales, and how it breaks. It is also one of the decisions people most often make for fashion rather than for a reason.

## What it is

Here is the problem. A shop starts as one codebase run by five engineers, and that is fine. Three years later there are 120 engineers, the build takes 40 minutes, every release bundles changes from twelve teams, and one bad change to the recommendations widget takes down checkout. Search needs ten times the CPU of everything else, but the only way to give it more is to run more copies of the entire application. The question is where to draw the lines so that teams, scaling and failures stop being tangled together, without paying more than the lines are worth.

There are three broad answers.

A **<Term id="monolith">monolith</Term>** is one application built and deployed as a single unit. The UI, business logic and data access live in one codebase and usually run in one process, against one database. <Src id="wiki-mono" />

**<Term id="microservices">Microservices</Term>** split the application into many small services, each owned by one team, deployed on its own and built around one business capability (users, catalog, cart, orders, payments). Services talk over the network, usually <Term id="http">HTTP</Term> or <Term id="rpc">RPC</Term>, and each owns its own data store; nobody else reads its tables. <Src id="primer-ms" /> <Src id="wiki-ms" />

**<Term id="serverless">Serverless</Term>** goes further: you write functions, and the cloud provider runs them when an event arrives, scales them up and down to zero, and bills per call and per millisecond of run time. You never manage a server. <Src id="wiki-sls" />

Between the first two sits the option many teams should pick first: a **<Term id="modular-monolith">modular monolith</Term>**, one deployable with strict internal boundaries, so that a module can later be lifted out into a service without a rewrite.

## How it works

### Monolith

One build, one deploy, one database. A call from the order code to the stock code is an in-process function call: it takes nanoseconds and cannot time out on the network. Because everything shares one database, "reserve stock, create order, record payment" can be a single <Term id="transaction">transaction</Term> that either fully happens or fully does not. You scale by running more identical copies behind a <Term id="load-balancer">load balancer</Term>, which works well as long as the copies are <Term id="stateless">stateless</Term>. <Src id="wiki-mono" />

The costs show up with size. Builds and test suites slow down, one memory leak or bad deploy takes out every feature, and you cannot give one hot feature more resources without scaling all of them. Without discipline the code becomes a "big ball of mud" where everything calls everything, which is the real thing people are escaping when they move to microservices.

### Microservices

A shop might have separate user, catalog, cart, order and payment services. Clients usually come in through an [API gateway](/modules/reverse-proxies-api-gateways), which routes each path to the right service. Each service has its own database, team and release schedule, and finds the others through [service discovery](/modules/service-discovery) because instances come and go. <Src id="primer-ms" /> <Src id="wiki-ms" />

<MonolithVsMicroservices />

The diagram puts the two side by side. On the left, one box holds the user, catalog and order code over a single database, so a change to any of them ships together. On the right, the gateway fans out to three services and each one keeps its own database, so catalog can be rebuilt and deployed without touching orders.

What used to be a function call is now a network call, and that changes the engineering. Every call needs a timeout, retries that are safe to repeat (an *idempotent* retry, one that does not charge the card twice when the first attempt actually succeeded), and a <Term id="circuit-breaker">circuit breaker</Term> so one slow service does not tie up every caller's threads; [Timeouts, retries and idempotency](/modules/handling-failure) works through these. Debugging a slow request means following it across services with <Term id="distributed-tracing">distributed tracing</Term>. And because there is no transaction across two databases, a business operation that spans services becomes a <Term id="saga">saga</Term>: a sequence of local steps, each with a compensating step (refund, release stock) if a later one fails. The data across services is then only <Term id="eventual-consistency">eventually consistent</Term>, usually kept in sync with events on a [queue or stream](/modules/queues-and-back-pressure). <Src id="wiki-ms" />

<SocraticStep
label="Avoid the distributed monolith"
prompt="A 12-person startup splits its monolith into 8 services to move faster. All 8 still read and write the same PostgreSQL database, and checkout calls 6 of them in sequence over HTTP. What did they build?"
options={[
'A distributed monolith: schema and deploy coupling stay, and network latency and cascading failures are added on top',
'A sound first step: services can deploy separately now, and splitting the shared database can safely come later',
'A service mesh in all but name: the shared database acts as the control plane, so the coupling is only temporary'
]}
correct={0}
nudge="Can payments change a column without the other 7 teams? And if one of the 6 chained services slows down, what happens to checkout?"
devilsAdvocate={{
		prompt: 'Why not enforce module boundaries inside one codebase first?',
		options: [
			'A modular monolith finds the real boundaries cheaply: moving an in-process interface takes minutes, a live API takes months',
			'A modular monolith avoids the network, but its modules cannot be scaled separately, so it only delays the same split'
		],
		correct: 0,
		note: 'Martin Fowler’s MonolithFirst: earn your service boundaries before paying the distributed-systems tax.'
	}}
>

Splitting across the network before the domain is understood usually yields a distributed monolith: services that still change and deploy together, now with partitions, tail latency and harder debugging. A modular monolith gives clean internal boundaries and plain transactions, and makes extraction easy once a real reason appears. <Src id="wiki-ms" />

</SocraticStep>

### Serverless

An event (an HTTP request, a new file in <Term id="object-storage">object storage</Term>, a queue message, a timer) triggers a function. The provider finds or starts a small execution environment, runs your code, and keeps the environment warm for a while in case another event comes. If none is warm, the first call pays a <Term id="cold-start">cold start</Term>: tens of milliseconds for a small Node or Python function, up to seconds for a large Java one. Functions keep no state between calls, so long-lived state lives in managed databases, caches and storage. <Src id="wiki-sls" />

### Moving from one to another

Nobody should rewrite a monolith into fifty services in one go. The usual path is the <Term id="strangler-fig">strangler fig</Term> pattern: put a gateway or proxy in front of the monolith, build one new service, route its paths to it, and repeat, until the old code is either gone or small enough to keep. Each step is reversible, and the system keeps working throughout.

<SocraticStep
label="Match compute to the workload"
prompt="A core API serves a steady 1,500 requests a second all day with a p99 under 40 ms. A billing job makes 200,000 PDF invoices in 20 minutes on the 1st and is idle the rest of the month. How should each run?"
options={[
'The steady API on always-on servers or containers; the monthly PDF burst on serverless functions fed by a queue',
'Both on serverless, so nothing sits idle, with provisioned concurrency to keep the API’s cold starts off its p99',
'Both on one container fleet, scaled up on the 1st by a schedule, since mixing two compute models doubles the ops work'
]}
correct={0}
nudge="Always-on compute is cheap per request at steady high use; serverless wins when the work is idle most of the time."
devilsAdvocate={{
		prompt: '1,000 PDF functions start at once and each opens a connection to the primary Postgres. What breaks?',
		options: [
			'Postgres hits `max_connections` and starts refusing the core API too; cap concurrency and pool connections',
			'Nothing, since each function holds its connection for only a moment and Postgres queues the rest'
		],
		correct: 0,
		note: 'Instant serverless concurrency can overwhelm your own database unless you cap it and pool connections.'
	}}
>

Real systems are usually hybrids: always-on servers for steady, latency-sensitive traffic, where they are cheaper per request, and serverless functions for spiky, scheduled or asynchronous bursts, so you do not pay for idle machines. <Src id="wiki-sls" />

</SocraticStep>

## Worked example

A shop serves **3,000 requests a second** at peak from one monolith on 20 servers, each with 8 cores. Profiling shows search uses **60% of all CPU** even though it is only 30% of requests, and its traffic is spiky around sales.

**Step 1, scaling cost.** Search alone needs 0.6 × 20 = 12 servers' worth of CPU today, so a sale that triples search traffic needs about 24 more servers' worth of CPU either way. The split does not save CPU: the monolith adds 24 copies and the new copies mostly run search. What it saves is everything else a copy carries. Each monolith copy loads every feature, holds every connection pool and cache, and takes minutes to boot, so the 24 extra copies need full-size 8-core, high-memory machines and scale up slowly. A search service can run on smaller CPU-optimised instances, start in seconds, and autoscale on search load alone, without opening 24 more connection pools against the orders database. That, plus letting the search team deploy on its own, is the real reason to split.

<Checkpoint
	prompt="Checkout calls five services in sequence, each up 99.9% of the time, and succeeds only if all five answer. What is checkout’s availability, as a percentage?"
	answer={99.5}
	unit="%"
	tolerance={0.0005}
	nudge="In series every service must be up at once, so multiply."
	explanation="0.999⁵ ≈ 99.5%: from about 43 minutes of downtime a month to about 3.6 hours, unless you add retries, timeouts and fallbacks."
/>

**Step 2, the price of the split.** Now look at checkout if it were also split out. One checkout calls cart, stock, pricing, payment and order in sequence. In the monolith those are function calls, so their overhead is negligible. As services, each hop adds around 1 to 2 ms inside one data centre, so about 5 to 10 ms more per checkout, which is acceptable. Availability is the bigger cost. A request succeeds only if all five services answer, so if each is up 99.9% of the time, checkout is up about 0.999⁵ ≈ **99.5%**. That moves from about 43 minutes of downtime a month to about **3.6 hours**, unless you add retries, timeouts and fallbacks (see [Availability patterns](/modules/availability-patterns)).

**Step 3, consistency.** Checkout in the monolith is one transaction. Split across stock, payment and order services, it becomes a saga: reserve stock, charge the card, create the order. If creating the order fails after the charge, a compensating step refunds the card. For a few seconds a customer could see a charge without an order, and the code to handle every failure in between is real work.

**Step 4, the decision.** Split out search first: it has a clear scaling reason, it mostly reads (from its own index, fed by catalog change events), and it needs no cross-service transaction. Keep checkout inside the monolith, organised as a module, until a team or scaling reason forces the issue.

**Step 5, the serverless side job.** The shop also makes thumbnails for uploaded product photos, about **1 million a month**, at 512 MB of memory for 1 second each. On AWS Lambda's list price (roughly $0.20 per million requests plus about $0.0000167 per GB-second), that is 1,000,000 × 0.5 GB × 1 s = 500,000 GB-seconds ≈ **$8.30 a month**, plus $0.20 for the requests. No server sits idle waiting for uploads. Compare a function serving **1,000 requests a second around the clock** at 100 ms and 512 MB: about 2.6 billion calls and 130 million GB-seconds a month: 130,000,000 × $0.0000167 ≈ **$2,200** of compute plus 2,600 × $0.20 ≈ **$520** of request charges, so roughly **$2,700 a month**, far more than a few always-on servers that could handle the same load. Serverless is a good fit for spiky, event-driven work and a poor fit for steady heavy traffic. <Src id="aws-lambda-pricing" />

## In the real world

- **Shopify** runs one of the largest Ruby on Rails monoliths as a modular monolith. They split the code into components with enforced boundaries using their open-source tool Packwerk, which fails the build when one component reaches into another's private code. They kept one deploy and gained most of the team independence.
- **Amazon Prime Video**'s audio and video quality monitoring team wrote in 2023 that moving from AWS Step Functions and Lambda to a single process on EC2 cut that system's infrastructure cost by about 90%, because the serverless design passed every video frame through S3 between functions. The knob that mattered was data transfer between steps, not compute.
- **Segment** moved from more than 140 small per-destination services back into one service in 2018. The many services had near-identical code, each with its own queue and scaling settings, and a shared library change meant deploying all of them. It is the standard story of a <Term id="distributed-monolith">distributed monolith</Term>.
- **AWS Lambda** has the knobs interviewers ask about: memory from 128 MB to 10,240 MB (CPU scales with it), a default timeout of 3 seconds and a maximum of 1,800 seconds (30 minutes), a default regional concurrency limit of 1,000 simultaneous executions, and *provisioned concurrency* to keep environments warm and hide cold starts, at the price of paying for them while idle. <Src id="lambda-quotas" />

## Trade-offs

| | Monolith | Microservices | Serverless |
| --- | --- | --- | --- |
| Deploy | All at once | Per service | Per function |
| Scale | Whole app | Per service | Automatic, per call |
| Calls between parts | In-process | Network | Network or events |
| Transactions | Easy (one DB) | Hard (sagas, events) | Hard |
| Operations | Simple | Heavy: discovery, tracing, many pipelines | Light, but vendor lock-in |
| Cost shape | Flat | Flat, plus platform overhead | Per use; cheap idle, pricey busy |
| Watch out for | A big ball of mud, slow builds | A distributed monolith | Cold starts, run-time limits |

- **Microservices trade code complexity for operational complexity.** You need retries, timeouts, circuit breakers, tracing, a deploy pipeline per service, and someone who runs the platform. <Src id="wiki-ms" />
- **Team size is the strongest signal.** Microservices mostly solve an organisational problem: many teams stepping on each other in one codebase. With one or two teams, the overhead rarely pays back.
- **A modular monolith** keeps one deploy and one database while giving clear ownership, and makes a later split much easier because the boundaries already exist.
- **Serverless** removes server management and idle cost, but limits run time, adds cold starts, and ties you to one provider's event sources and APIs. <Src id="wiki-sls" />

## Interview tips

- Default to a monolith or a few coarse services for a new product, and say what would make you split later: team count, very different scaling needs, a different release cadence, or isolation of something risky such as payments.
- When you draw microservices, show the gateway, service discovery, a database per service, and a queue for async work, and mention timeouts and retries on the arrows.
- Translate the cost into numbers, as in the worked example: chained availability, added latency per hop, and what a saga's compensating step is.
- Reach for serverless for spiky, event-driven work such as thumbnails, webhooks or nightly jobs, and say when you would not.

**Common mistakes:**

- **Splitting by technical layer** (a "database service", a "UI service") instead of by business capability, so every feature change touches every service.
- **Sharing one database between services.** Any schema change couples their deploys again, and you get a distributed monolith.
- **Chatty services**: a page that makes 30 sequential internal calls, each adding latency and another chance to fail.
- **Choosing microservices for a small team** because big companies use them, then spending most of the time on infrastructure rather than product.

## Common follow-up questions

### How do you decide where to draw service boundaries?

<FollowUpProbe>

Around business capabilities that change together and own their own data: what domain-driven design calls *bounded contexts*, an area of the business with its own vocabulary and rules that you can model independently of its neighbours. A good test is whether a typical feature can be built and shipped by changing one service. If most features need three services to change in lockstep, the boundary is wrong. Team structure matters too: a service should be owned by one team.

</FollowUpProbe>

### How do you do a transaction across services?

<FollowUpProbe>

You mostly do not. Two-phase commit across services is slow and fragile: it holds a lock in every service until a coordinator has heard back from all of them, so one slow or dead participant blocks the whole operation. Most systems use a saga instead: each service commits its local step and publishes an event, and if a later step fails, earlier steps run compensating actions. To avoid losing events between the database write and the publish, write the event into an outbox table in the same local transaction and have a relay publish it. [Distributed transactions](/modules/distributed-transactions) compares sagas, two-phase commit and the outbox in full.

</FollowUpProbe>

### How do services find and call each other?

<FollowUpProbe>

Through [service discovery](/modules/service-discovery): instances register in a registry, or a platform such as <Term id="kubernetes">Kubernetes</Term> tracks them, and callers look up a healthy instance by name. Synchronous calls go over HTTP or gRPC with timeouts; anything that does not need an answer right away goes through a [message queue](/modules/queues-and-back-pressure) so a slow consumer cannot slow the caller.

</FollowUpProbe>

### When would you move back from microservices to a monolith?

<FollowUpProbe>

When services are always deployed together, share data, or are so small that the network and operational cost outweigh the independence, as at Segment. Merging them back is a legitimate fix, not a failure.

</FollowUpProbe>

### How do you handle cold starts in serverless?

<FollowUpProbe>

Keep functions small, choose a fast-starting runtime, initialise clients outside the handler so warm calls reuse them, and for latency-sensitive paths pay for pre-warmed capacity (Lambda provisioned concurrency). If the path must always answer in a few milliseconds, a long-running service may simply fit better.

</FollowUpProbe>

## Go deeper

- [Martin Fowler and James Lewis, Microservices](https://martinfowler.com/articles/microservices.html): the 2014 article that defined the term and its characteristics.
- [Martin Fowler, MonolithFirst](https://martinfowler.com/bliki/MonolithFirst.html): why most successful microservice systems started as monoliths.
- [Shopify, Deconstructing the monolith](https://shopify.engineering/deconstructing-monolith-designing-software-maximizes-developer-productivity): how a very large codebase got team boundaries without splitting the deploy.
- [AWS Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html): the memory, timeout and concurrency limits that shape a serverless design.

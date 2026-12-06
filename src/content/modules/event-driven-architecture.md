---
slug: event-driven-architecture
title: Event-driven architecture
section: architecture
upgraded: true
socratic: true
readFirst:
  - pub-sub-and-event-streaming
  - queues-and-back-pressure
  - handling-failure
sources:
  - id: fowler-eda
    title: Martin Fowler, What do you mean by "Event-Driven"?
    url: https://martinfowler.com/articles/201701-event-driven.html
    license: All rights reserved
    use: reworded
  - id: richardson-outbox
    title: Chris Richardson, Microservices Pattern — Transactional Outbox
    url: https://microservices.io/patterns/data/transactional-outbox.html
    license: All rights reserved
    use: reworded
  - id: kleppmann-logs
    title: Jay Kreps, The Log — What every software engineer should know about real-time data's unifying abstraction
    url: https://engineering.linkedin.com/distributed-systems/log-what-every-software-engineer-should-know-about-real-time-datas-unifying-abstraction
    license: All rights reserved
    use: reworded
quiz:
  - prompt: What is the core architectural difference between synchronous request/response (REST/gRPC) and event-driven architecture (EDA)?
    options:
      - EDA replaces TCP with UDP
      - In EDA, producers emit immutable facts about what happened to a broker without knowing who consumes them, decoupling services in time and availability
      - EDA guarantees zero latency
      - EDA eliminates the need for databases
    correct: 1
    explanation: Producers publish domain events (facts) to a broker; consumers subscribe independently, removing temporal coupling and cascading synchronous failures.
  - prompt: Why is naive dual-writing (`db.save(order); broker.publish(event);`) a classic bug in event-driven systems?
    options:
      - Brokers reject JSON payloads
      - If the process crashes or the network fails after the DB commit and before the publish, the database and downstream consumers silently diverge forever
      - SQL databases cannot run alongside Kafka
      - Dual-writing doubles encryption overhead
    correct: 1
    explanation: Without a single atomic boundary (like the transactional outbox pattern), crashes between the DB commit and broker publish lose events.
  - prompt: How does Event-Carried State Transfer (ECST) differ from lightweight Event Notification?
    options:
      - ECST carries the relevant entity fields inside the event payload so consumers can update local read copies without calling back to the producer; Event Notification carries only an ID and requires a callback lookup
      - ECST uses email instead of Kafka
      - Event Notification always uses 2PC
      - They are identical terms
    correct: 0
    explanation: ECST removes runtime read coupling back to the producer at the cost of larger events and eventual consistency across local copies.
  - prompt: What is the role of a Dead-Letter Queue (DLQ) in an event-driven consumer?
    options:
      - To delete all events older than 1 minute
      - To isolate poison-pill events that repeatedly fail processing after retries so they do not block healthy messages in the partition and can be inspected and replayed later
      - To sort events alphabetically
      - To replace consumer idempotency
    correct: 1
    explanation: Without a DLQ, one unparseable or buggy message can stall a consumer partition indefinitely.
  - prompt: When should you prefer **orchestration** over pure **choreography** for a multi-step business workflow?
    options:
      - Never — choreography is always better
      - When the workflow has complex branching, strict ordering, timeouts, or compensating rollbacks across 4+ services where tracking state across scattered event hops becomes opaque
      - Only when there is 1 service
      - Only when using GraphQL
    correct: 1
    explanation: Choreography shines for simple fan-out (notifications, analytics); orchestration shines for complex stateful workflows like checkout or onboarding.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import EventDrivenOutboxFlow from '#lib/diagrams/EventDrivenOutboxFlow.svelte';
</script>

In a synchronous <Term id="microservices">microservices</Term> chain, `Order Service` calls `Inventory`, then `Billing`, then `Email`, then `Analytics`, then `Loyalty`. If `Email` slows down or crashes, checkout hangs — and every time a new downstream team wants to react to an order, `Order Service` has to change its code and take on a new runtime dependency. **Event-driven architecture (EDA)** flips that dependency: services emit immutable facts (_"Order #42 was placed"_) to an event broker, and downstream consumers subscribe and react independently.

## What it is

**Event-driven architecture** is a system style where state changes are broadcast as immutable **events** (past-tense facts like `OrderPlaced`, `PaymentCaptured`, `UserAddressChanged`) over a <Term id="pub-sub">pub/sub</Term> broker or event log (Kafka, RabbitMQ, Amazon EventBridge, NATS). Producers never know — or wait for — who is listening.

Martin Fowler highlights four distinct patterns that teams often lump together under the single label "event-driven": <Src id="fowler-eda" />

1. **Event Notification:** The producer emits a tiny signal (`{ "event": "OrderPlaced", "orderId": "ord_42" }`). Interested consumers call back to the producer's API if they need full details. Simple and secure, but creates read-back load spikes on the producer.
2. **Event-Carried State Transfer (ECST):** The event includes the data consumers need (`orderId`, `items`, `customerEmail`, `totalCents`). Consumers maintain their own local read-only projection so they keep working even if the producer is temporarily offline — trading producer coupling for <Term id="eventual-consistency">eventual consistency</Term> and larger payloads.
3. **Event Sourcing:** Instead of storing only the latest row (`balance = $120`), the **append-only sequence of events itself** (`+$200`, `-$80`) _is_ the source of truth, and current state is computed by replaying events (with periodic snapshots). Ideal for financial ledgers and audit trails; overkill for ordinary CRUD.
4. **CQRS (Command Query Responsibility Segregation):** Separating the write model (optimized for validation and invariants) from one or more read models (denormalized views in Postgres, Redis, or Elasticsearch updated asynchronously from events).

Notice that you do **not** need Event Sourcing to build a great event-driven architecture! Most production systems use **Event Notification** or **Event-Carried State Transfer** backed by ordinary relational databases plus the transactional outbox pattern.

## How it works

### Solving the dual-write problem with the Transactional Outbox

The single most common production bug in event-driven systems is **naive dual-writing**:

```text
1. INSERT INTO orders (...) VALUES (...)   -- commits to Postgres
2. kafka.publish("OrderPlaced", payload)   -- process crashes or network blips here!
```

Because Postgres and Kafka do not share a single atomic <Term id="transaction">transaction</Term>, a crash between step 1 and step 2 leaves a **ghost order**: the customer's order exists in the database, but Inventory, Billing, and Email never hear about it. Flipping the order (`kafka.publish` first, then `INSERT`) is even worse: if Postgres rolls back, downstream services ship an order that does not exist!

The **Transactional Outbox pattern** fixes this cleanly without slow two-phase commit: <Src id="richardson-outbox" />

1. Inside **one local ACID database transaction**, the producer writes the business row (`orders`) AND inserts an event record into an `outbox` table (`event_id`, `aggregate_id`, `event_type`, `payload`, `created_at`). Either both commit or neither does.
2. A background **CDC connector** (e.g., Debezium reading the database WAL) or a polling relay reads committed `outbox` rows and publishes them to the event broker, marking them published.
3. Because the relay can crash _after_ publishing to Kafka and _before_ recording its checkpoint, delivery is **at-least-once** — meaning every consumer **must be idempotent**, tracking processed `event_id`s in a `processed_events` table (or using natural idempotency like `UPSERT`).

<EventDrivenOutboxFlow />

### Idempotent consumers, ordering, and Dead-Letter Queues (DLQs)

Once an event lands on the broker, three operational realities immediately show up:

- **Duplicate delivery:** Network timeouts and consumer rebalances guarantee you _will_ see the same event twice. Consumers wrap their business mutation and an `INSERT INTO processed_events (event_id)` (with a `UNIQUE` constraint) inside **one local DB transaction** — the exact mirror image of the outbox! If a duplicate arrives, the unique constraint rejects it cleanly (like an <Term id="idempotency-key">idempotency key</Term>).
- **Per-entity ordering:** Brokers like Kafka only preserve strict ordering **within a single partition**, never across partitions. Always set the partition key to the entity ID (e.g., `order_id` or `account_id`) so `OrderPlaced` always arrives before `OrderCancelled` for the same order.
- **Poison pills and DLQs:** Suppose a malformed event triggers a `NullPointerException` in `Email Service`. Retrying forever blocks every healthy order behind it in that partition! Instead, consumers retry transient errors (with exponential backoff), and after `N` failed attempts, route the unprocessable event + stack trace to a **Dead-Letter Queue (DLQ)**, alert on-call, and advance the offset so healthy traffic flows uninterrupted.

<SocraticStep
label="Catch the hidden coupling in choreography"
prompt="A team builds an 8-step e-commerce fulfillment pipeline using pure **choreography** (each service listens to the previous service's event and emits the next event, with no central coordinator). Six months later, product asks: 'When payment succeeds but shipping label generation times out after 5 minutes, automatically refund the user and show the exact stuck step in our admin UI.' Why is pure choreography painful here?"
options={[
'Business workflow state is scattered across 8 independent services with no single owner for cross-step timeouts, retries, or compensating rollbacks — a central **orchestrator** (e.g., Temporal or a Saga coordinator) makes the flow explicit and observable',
'Event brokers cannot deliver events to more than 3 services',
'Choreography requires synchronous HTTP calls between every step'
]}
correct={0}
nudge="Where would you put a 5-minute timeout timer that spans `PaymentCaptured` -> `LabelCreated` when no single service owns the end-to-end workflow?"
devilsAdvocate={{
		prompt: 'If orchestration is so clear for complex workflows, why not orchestrate EVERY downstream reaction (including analytics, audit logging, and marketing emails)?',
		options: [
			'Because coupling the core checkout orchestrator to every secondary side-effect forces you to modify and redeploy checkout every time Analytics or Marketing adds a new listener; use orchestration for the core stateful saga and choreography (pub/sub fan-out) for independent side-effects',
			'Because orchestrators cannot call more than 2 services'
		],
		correct: 0,
		note: 'Best-in-class systems hybridize: orchestrate core bounded workflows, and emit domain events for decoupled cross-domain fan-out.'
	}}
>

**Choreography** ("every service reacts to events") excels at loose fan-out: sending emails, updating search indexes, feeding analytics. **Orchestration** ("a workflow engine commands steps and tracks state") excels when a multi-step business process needs timeouts, branching, compensating rollbacks, and instant visibility into _"where is Order #42 stuck right now?"_.

</SocraticStep>

### Schema evolution and contracts

When 12 independent teams consume `OrderPlaced`, renaming `total_cents` to `amount` breaks production silently across the company. Mature event-driven organizations treat event schemas as **public APIs**:

- **Schema Registry (Protobuf / Avro / JSON Schema):** Enforces **backward compatibility** (new consumers can read old events from the log) and **forward compatibility** (old consumers ignore new optional fields).
- **Additive changes only:** Add new optional fields; never rename, delete, or change the type of an existing field in place. For breaking changes, publish a new versioned event type (`OrderPlacedV2`) and run dual-publishing during migration.

<SocraticStep
label="Predict the outbox + CDC failure mode"
prompt="Your Order Service uses the Transactional Outbox pattern with a Debezium CDC relay publishing to Kafka. The Kafka cluster suffers a 2-minute outage while Postgres stays healthy. What happens to customer checkouts during those 2 minutes, and what happens when Kafka recovers?"
options={[
'Checkouts still commit cleanly to Postgres (saving both the order and the outbox row); when Kafka recovers, Debezium resumes from its last WAL offset and drains the 2-minute backlog to consumers with zero lost events',
'All checkouts fail immediately because Kafka is down',
'Postgres deletes the uncommitted outbox rows after 30 seconds'
]}
correct={0}
nudge="Trace where the checkout HTTP request actually writes. Does the synchronous checkout path talk to Kafka directly, or only to Postgres?"
>

Because the synchronous checkout path only writes to local Postgres, a broker outage does **not** take down order intake! The outbox acts as a durable buffer; once the broker recovers, the relay catches up from its saved offset (as long as consumers handle the burst with proper <Term id="back-pressure">back pressure</Term>).

</SocraticStep>

## Worked example

You are designing an event-driven **E-Commerce Order Pipeline** handling **2,000 orders/second** at peak flash-sale traffic (normal baseline: 200 orders/sec). Each `OrderPlaced` event is **1.5 KB** (ECST payload) and is consumed independently by **4 consumer groups**: Inventory, Billing, Search/Analytics, and Notifications.

**Step 1, estimate broker ingress and egress bandwidth.**

- **Ingress (producer -> broker):** `2,000 events/s × 1.5 KB = 3 MB/s` (trivial for a single Kafka broker, which handles hundreds of MB/s).
- **Egress (broker -> 4 consumer groups):** `4 × 3 MB/s = 12 MB/s` (plus replication factor 3 internally = `6 MB/s` intra-cluster).

**Step 2, size Kafka partitions for consumer parallelism.** Suppose the slowest consumer (`Notifications`, calling external email/push APIs) takes **25 ms** per event per worker thread, meaning one single consumer instance processes `1,000 ms / 25 ms = 40 events/sec`. Because Kafka assigns at most **one consumer instance per partition** within a consumer group, your partition count sets the hard ceiling on horizontal parallelism.

<Checkpoint
	prompt="If each Notifications consumer instance processes 40 events/sec and must keep up with 2,000 events/sec peak traffic without building lag, what is the minimum number of topic partitions needed?"
	answer={50}
	unit="partitions"
	tolerance={0.05}
	nudge="Divide peak throughput (2,000 events/sec) by per-consumer throughput (40 events/sec)."
	explanation="`2,000 / 40 = 50` partitions (in practice, round up to 64 partitions to leave headroom for growth and uneven key skew)."
/>

**Step 3, trace partition keys, idempotency, and DLQ.**

- **Partition key:** `order_id` (or `customer_id` if per-customer ordering matters) — ensuring `OrderPlaced`, `OrderPaid`, and `OrderCancelled` for the same order always land on the same partition in strict order.
- **Outbox throughput:** `2,000 inserts/s` into Postgres `outbox` alongside `orders`. Debezium streams the WAL in ~20 ms end-to-end without running expensive `SELECT ... FOR UPDATE` polling queries against Postgres.
- **Poison-pill isolation:** If one malformed notification payload fails 3 retries (1 s, 4 s, 16 s backoff), the consumer publishes it to `orders.notifications.dlq` with the error stack trace and commits the offset, keeping all other 1,999 orders/sec moving on time.

## In the real world

- **LinkedIn & Apache Kafka.** LinkedIn created Kafka specifically to replace an unmaintainable tangle of point-to-point ETL and RPC pipelines with a single immutable distributed event log feeding search indexing, newsfeed updates, metrics, and Hadoop analytics independently. <Src id="kleppmann-logs" />
- **Stripe & Webhook / Ledger Events.** Stripe models every payment lifecycle step (`payment_intent.succeeded`, `charge.dispute.created`) as immutable, strongly typed, idempotent events with unique `evt_...` IDs, automatic retries with exponential backoff, and out-of-order safety so merchants can build resilient billing workflows.
- **Uber (Cadence / Temporal) & Hybrid EDA.** Uber learned firsthand that pure choreography across dozens of trip-lifecycle microservices became impossible to debug when edge-case timeouts occurred. They built Cadence (now open-source **Temporal**) to **orchestrate** durable stateful workflows while still using Kafka for asynchronous analytics, pricing signals, and cross-domain event fan-out.
- **Debezium + Transactional Outbox.** Widely adopted across fintech and e-commerce stacks (Shopify, Nubank, Grab) to bridge ACID PostgreSQL/MySQL transactions with Kafka streams without dual-write data loss.

## Trade-offs

- **Temporal decoupling & extensibility vs. eventual consistency & debugging complexity.** Adding a 5th consumer (say, Fraud Detection) requires zero changes to `Order Service`, and a slow consumer cannot crash checkout. The price is <Term id="eventual-consistency">eventual consistency</Term> (users may briefly see stale views) and harder end-to-end debugging unless you propagate correlation/trace IDs (<Term id="distributed-tracing">distributed tracing</Term>) inside every event header.
- **Event Notification vs. Event-Carried State Transfer (ECST).** Thin notifications keep payloads tiny and avoid stale copied data, but force every consumer to hammer the producer's API on bursts. Fat ECST events give consumers autonomy and resilience during producer outages, at the cost of larger messages, schema governance, and local stale copies.
- **Choreography vs. Orchestration.** Choreography avoids a central coordinator and keeps simple fan-out ultra-loose; orchestration prevents "distributed pinball" when multi-step workflows need timeouts, ordering, and compensating rollbacks.
- **Polling Outbox vs. WAL-based CDC (Debezium).** Polling is dead simple to deploy (just a cron/worker querying `WHERE published = false`) but adds DB read load and polling latency; CDC tails the database WAL with sub-50 ms latency and near-zero query overhead, at the cost of operating Kafka Connect + Debezium.

## Interview tips

- **Always name the Dual-Write Problem and the Transactional Outbox** the moment a service needs to update a database AND emit an event — interviewers actively look for this.
- **State "at-least-once delivery + idempotent consumers" as your default.** Explain _how_ idempotency works in practice (`processed_events` unique `event_id` in the same local DB transaction, or monotonic version checks).
- **Clarify Choreography vs. Orchestration** explicitly: use orchestration (Saga/Temporal) for complex stateful workflows with rollbacks, and choreography (pub/sub) for decoupled side-effects (emails, search indexing, analytics).
- **Mention Schema Registry + Dead-Letter Queues + Distributed Tracing (`trace_id` in event headers)** to show you know how to operate EDA safely in production.

**Common mistakes:**

- **Calling `db.save()` and `kafka.send()` sequentially** and assuming both always succeed together.
- **Assuming Kafka gives global ordering across all partitions** instead of per-partition ordering keyed by entity ID.
- **Retrying a poison-pill event infinitely in place**, halting the entire partition for every other user.
- **Using full Event Sourcing everywhere** when a standard relational table + Transactional Outbox gives 95% of the benefit with 10% of the complexity.

## Common follow-up questions

### How do you debug or trace a single user request that hops across 6 asynchronous services?

<FollowUpProbe>

Propagate a **W3C Trace Context (`traceparent` / `correlation_id`)** inside the **headers** of every emitted event (not just HTTP headers). When each consumer pulls a message from Kafka or RabbitMQ, it extracts the `trace_id`, starts a child span in OpenTelemetry/Jaeger/Datadog, and forwards the same `trace_id` on any downstream events it emits. That stitches synchronous API calls and asynchronous queue hops into one unified end-to-end flame graph.

</FollowUpProbe>

### Can you get "exactly-once" processing in an event-driven architecture?

<FollowUpProbe>

Across network boundaries and external side effects (like sending an email or charging a card), true end-to-end exactly-once _delivery_ is impossible due to crash/timeout ambiguity. Instead, production systems achieve **effectively-once processing** by combining **at-least-once delivery** (Transactional Outbox + broker acks) with **idempotent consumers** (deduplicating `event_id` atomically in the consumer's database, or passing deterministic idempotency keys to external APIs like Stripe). Kafka's own "exactly-once semantics" (EOS) only applies inside Kafka-to-Kafka stream pipelines.

</FollowUpProbe>

### What if events arrive out of order (e.g. `UserUpdated v2` arrives before `UserUpdated v1`)?

<FollowUpProbe>

First, partition by entity ID (`user_id`) so the broker delivers events for the same entity in strict order on a single partition. Second, as defense-in-depth (for replays, multi-region merges, or broker migrations), stamp every event with a **monotonic entity version or timestamp** and apply a conditional upsert on the consumer (`UPDATE users_view SET ... WHERE user_id = ? AND version < ?`), silently discarding any stale older event.

</FollowUpProbe>

### How do you safely replay events from a Dead-Letter Queue (DLQ) without corrupting newer state?

<FollowUpProbe>

Never blindly dump DLQ messages back onto the main topic! First inspect the failure reason, deploy the consumer bug fix (or patch the malformed payload), and ensure the consumer enforces **idempotency** (`processed_events`) AND **version/staleness checks** (so a 3-hour-old replayed `AddressUpdated v4` cannot overwrite a newer `AddressUpdated v5` that already succeeded). Then drain the DLQ at a rate-limited pace through a replay worker while monitoring error rates.

</FollowUpProbe>

## Go deeper

- [Martin Fowler: What do you mean by "Event-Driven"?](https://martinfowler.com/articles/201701-event-driven.html): the clearest taxonomy separating Event Notification, Event-Carried State Transfer, Event Sourcing, and CQRS.
- [Chris Richardson: Pattern — Transactional Outbox](https://microservices.io/patterns/data/transactional-outbox.html): concise reference on eliminating dual-write bugs via local ACID outbox tables and CDC/polling relays.
- [Jay Kreps: The Log — What every software engineer should know about real-time data's unifying abstraction](https://engineering.linkedin.com/distributed-systems/log-what-every-software-engineer-should-know-about-real-time-datas-unifying-abstraction): foundational essay on append-only event logs and decoupled data architectures.

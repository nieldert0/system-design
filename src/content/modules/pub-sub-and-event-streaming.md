---
slug: pub-sub-and-event-streaming
title: Pub/sub and event streaming
section: communication
upgraded: true
socratic: true
readFirst:
  - queues-and-back-pressure
sources:
  - id: wiki-pubsub
    title: Wikipedia, Publish–subscribe pattern
    url: https://en.wikipedia.org/wiki/Publish%E2%80%93subscribe_pattern
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-kafka
    title: Wikipedia, Apache Kafka
    url: https://en.wikipedia.org/wiki/Apache_Kafka
    license: CC BY-SA 4.0
    use: reworded
  - id: kafka-docs
    title: Apache Kafka Documentation, Introduction and Design
    url: https://kafka.apache.org/documentation/
    license: Apache 2.0
    use: reworded
  - id: kreps-log
    title: Jay Kreps, The Log — What every software engineer should know about real-time data's unifying abstraction
    url: https://engineering.linkedin.com/distributed-systems/log-what-every-software-engineer-should-know-about-real-time-datas-unifying
    license: All rights reserved
    use: reworded
quiz:
  - prompt: In pub/sub, how does a publisher know who receives a message?
    options:
      - It lists every subscriber in its config file
      - It does not; it publishes to a topic and every subscriber of that topic gets a copy
      - Subscribers poll the publisher directly over HTTP
      - Through DNS SRV records
    correct: 1
    explanation: Publishers and subscribers are decoupled by topics so new consumers can be added without modifying the producer.
  - prompt: How does a work queue differ from pub/sub?
    options:
      - They are identical
      - In a work queue each message goes to one worker; in pub/sub each subscriber receives its own copy of every message
      - Queues are always faster than pub/sub
      - Pub/sub never persists messages to disk
    correct: 1
    explanation: Work queues distribute jobs across competing workers; pub/sub broadcasts events to multiple independent subscribers.
  - prompt: What distinguishes a log-based event stream like Apache Kafka from a classic message broker?
    options:
      - Messages are deleted immediately once any consumer reads them
      - Messages are stored in an append-only, retained log so multiple consumer groups can read independently and replay from any offset
      - It only supports a single consumer per topic
      - It transmits events exclusively over UDP
    correct: 1
    explanation: Log retention and consumer-tracked offsets enable independent read speeds, historical replay, and easy onboarding of new services.
  - prompt: How does Kafka guarantee that all events for a single user are processed in order?
    options:
      - It enforces a strict global order across every partition in the cluster
      - Events with the same partition key (such as user_id) hash to the same partition, and each partition is strictly ordered
      - Consumers sort messages by client timestamp after reading
      - Kafka cannot preserve ordering
    correct: 1
    explanation: Ordering is guaranteed only within a single partition, so choosing the right partition key is essential.
  - prompt: A Kafka topic has 12 partitions. You scale a consumer group from 12 instances to 24 instances. What happens to maximum parallelism?
    options:
      - Throughput doubles immediately because all 24 consumers share the 12 partitions
      - Parallelism stays capped at 12; the extra 12 consumer instances sit idle as warm standbys
      - Kafka automatically splits the topic into 24 partitions
      - Messages are delivered twice to each consumer
    correct: 1
    explanation: Within a single consumer group, each partition is assigned to at most one consumer at a time, capping parallelism at the partition count.
  - prompt: An order service writes an order to PostgreSQL and then calls kafka.produce(OrderPlaced). If the service crashes right between the two calls, what goes wrong and how do you fix it?
    options:
      - Nothing goes wrong because PostgreSQL rolls back automatically
      - The order exists in PostgreSQL but the event is never published (dual-write bug); fix it with the transactional outbox pattern or CDC
      - Kafka automatically queries PostgreSQL to recover the missing event
      - Increasing the Kafka timeout solves the crash
    correct: 1
    explanation: Writing to two separate systems without coordination risks partial failure; writing the event to an outbox table in the same DB transaction makes persistence atomic.
  - prompt: In Kafka, what combination of settings prevents losing a committed event if the partition leader broker crashes right after acknowledging a write?
    options:
      - acks=0 and replication factor 1
      - acks=1 and replication factor 2
      - acks=all, replication factor 3, and min.insync.replicas=2
      - Disabling log retention
    correct: 2
    explanation: With acks=all and min.insync.replicas=2 across 3 replicas, at least two brokers persist the record before the producer receives an acknowledgement.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import PubSubReplayFlow from '#lib/diagrams/PubSubReplayFlow.svelte';
</script>

With **pub/sub**, a service announces that a domain event happened and any number of other services react, without the sender knowing who is listening. **Event streaming** takes this one step further by backing topics with a durable, partitioned, append-only log that consumers can read at their own pace and replay from any point in history.

## What it is

In the **<Term id="pub-sub">publish–subscribe</Term>** pattern, senders (**publishers** or **producers**) write messages to named channels called **topics** rather than addressing specific receivers. Receivers (**subscribers** or **consumers**) subscribe to the topics they care about, and each independent subscriber receives its own copy of every matching message. Neither side needs to know the other exists, which removes the tight coupling of direct service-to-service calls. <Src id="wiki-pubsub" />

A **log-based event stream** — popularized by **Apache Kafka** and mirrored by **Amazon Kinesis**, **Apache Pulsar**, and **Redpanda** — stores topic messages in an immutable, append-only, partitioned log kept on disk for a configured retention period (hours, days, or forever). Instead of deleting a message as soon as it is delivered, the broker keeps the log intact and lets each consumer track its own read cursor, called an **offset**. <Src id="wiki-kafka" /> <Src id="kreps-log" />

Comparing the three asynchronous messaging models clarifies when each one fits:

| Property | Work queue | Classic pub/sub | Log-based event stream |
| --- | --- | --- | --- |
| Who receives a message | One competing worker | Every subscriber | Every independent consumer group |
| After delivery | Deleted once acknowledged | Deleted per subscription | Retained until time/size limit or compaction |
| Ordering guarantee | Usually best-effort / none | Usually none | Strictly ordered per partition |
| Replay past events | No | No (unless bridged to storage) | Yes — rewind offset to any retained point |
| Typical examples | Amazon SQS, RabbitMQ queues | Amazon SNS, Google Cloud Pub/Sub | Apache Kafka, Amazon Kinesis, Pulsar |

Notice how a <Term id="message-queue">message queue</Term> answers "someone needs to do this job once," whereas pub/sub answers "something happened — anyone who cares should react," and an event stream answers "keep an authoritative, replayable history of everything that happened."

## How it works

### Topics, partitions, and key-based ordering

A single machine's disk and network card cannot absorb millions of events per second on its own. To achieve <Term id="horizontal-scaling">horizontal scaling</Term>, an event streaming broker splits every topic into multiple ordered **partitions** distributed across a cluster of brokers. Each partition is a physical append-only log file on disk; appending sequentially to the end of a file is extraordinarily fast even on spinning disks, and modern brokers serve consumers directly from the operating system's page cache using zero-copy transfers (`sendfile`). <Src id="kafka-docs" />

Every message can carry an optional **partition key** (such as `user_id` or `order_id`). The producer hashes that key modulo the partition count (`hash(key) % num_partitions`) to pick the destination partition. This gives two critical properties:

1. **Per-key ordering:** Every event with the same key lands in the same partition in the order it was produced, so a user's `OrderCreated`, `OrderPaid`, and `OrderShipped` events are always read in sequence.
2. **No global ordering:** Events with *different* keys land in different partitions and are consumed concurrently, so there is no total order across the entire topic.

Choosing the wrong partition key creates **hot-partition skew**. If you partition a social-media feed topic by `country` instead of `user_id`, a single partition holding `"US"` traffic will saturate one broker and one consumer while other partitions sit nearly idle.

### Consumer groups, offsets, and replay

Log-based event streams unify pub/sub and work queues through **consumer groups**. <Src id="kafka-docs" />

- **Across groups (pub/sub):** If `billing-service`, `analytics-service`, and `search-indexer` each use their own `group.id`, every group receives a full copy of the topic and tracks its own offsets independently. A slow analytics job cannot slow down billing.
- **Within a group (work queue):** If `billing-service` runs 8 instances sharing `group.id = billing`, the broker divides the topic's partitions among those 8 instances so each partition is owned by **at most one consumer** in that group at any moment.

Because each partition has a single owner inside a consumer group, consumers never race to process two events for the same key out of order. Each consumer periodically commits its highest processed **offset** back to the broker (for example, to Kafka's internal `__consumer_offsets` topic). The difference between the latest offset written to a partition and a group's committed offset is **consumer lag** — the single most important health metric for an event-driven system.

<PubSubReplayFlow />

Because the log is retained on disk, **replay** becomes a routine operational tool rather than a data-recovery nightmare. When you launch a brand-new fraud-detection service, it joins with a fresh `group.id`, starts at offset `0`, and builds its entire state from the last 7 days of history without asking the producer team for a one-off database dump. When a consumer ships a bug that corrupts its materialized view, you deploy the fix, reset that group's offset to the timestamp before the bad deploy, and reprocess cleanly. <Src id="kreps-log" />

<SocraticStep
	label="Reason about consumer parallelism"
	prompt="Your `orders` Kafka topic has 12 partitions. During a flash sale, consumer lag spikes for the `inventory-group` (currently running 12 consumer instances). An on-call engineer quickly scales `inventory-group` from 12 instances to 24 instances. What happens to the group's maximum processing throughput?"
	options={[
		'Throughput stays unchanged — 12 consumers each read 1 partition, and the 12 new instances sit completely idle because a partition can only be assigned to one consumer per group',
		'Throughput immediately doubles because Kafka splits each partition in half between two consumers',
		'Throughput increases by 50% after a rebalance completes'
	]}
	correct={0}
	nudge="Within a single consumer group, how many consumers are allowed to read from the same partition at the same time so that per-partition ordering is preserved?"
	devilsAdvocate={{
		prompt: "If partition count caps parallelism, why not just create every Kafka topic with 10,000 partitions from day one so you never run out of parallelism?",
		options: [
			'Every partition adds open file handles, broker metadata, leader-election overhead on broker failover, and smaller producer batches — hurting tail latency and recovery time',
			'Because Kafka has a hard limit of 16 partitions per cluster'
		],
		correct: 0,
		note: 'Pick a realistic headroom factor (e.g., 2×–4× peak consumer count, such as 32 or 64 partitions), not arbitrary thousands.'
	}}
>

Within a single consumer group, **parallelism is strictly bounded by the number of partitions**. Adding consumer instances beyond the partition count gives you warm standbys for fast failover, not extra <Term id="throughput">throughput</Term>. To actually scale past 12 consumers, you must either increase the topic's partition count (which changes key-to-partition hashing for new records) or speed up each consumer's per-message work (batching DB writes, async I/O).

</SocraticStep>

### Delivery semantics, idempotency, and the outbox pattern

Networks drop packets, brokers fail over, and consumers crash mid-batch. Messaging systems therefore describe delivery using three guarantees:

- **At-most-once:** Commit the offset *before* processing the message. Fast, zero duplicates, but if the consumer crashes mid-processing, the message is lost forever. Fine for noisy metrics, unacceptable for orders or payments.
- **At-least-once:** Process the message *first*, then commit the offset. If the consumer crashes after updating its database but before committing the offset, another consumer picks up the partition and delivers the same message again. This is the production default.
- **Effectively-once (idempotent consumers):** Combine at-least-once delivery with **idempotent** processing — storing a unique `event_id` (an <Term id="idempotency-key">idempotency key</Term>) or using conditional upserts (`INSERT ... ON CONFLICT DO NOTHING`) so reprocessing a duplicate event produces the exact same final state.

Even more subtle than duplicate delivery is the **dual-write problem** on the producer side.

<SocraticStep
	label="Catch the dual-write bug"
	prompt="When a user checks out, your Order service runs: (1) `INSERT INTO orders ...` in PostgreSQL and commits, then (2) `kafka.produce('orders', orderPlacedEvent)`. Everything works in staging. What goes wrong in production if the Order service pod is killed by an OOM error right after step 1 commits and before step 2 completes?"
	options={[
		'The order is permanently committed in PostgreSQL, but no `OrderPlaced` event is ever published — leaving billing, inventory, and email silently out of sync',
		'PostgreSQL automatically rolls back the committed transaction because the Kafka call never happened',
		'Kafka detects the crash and pulls the missing row from PostgreSQL'
	]}
	correct={0}
	nudge="Step 1 already committed to PostgreSQL before step 2 even sent bytes over the network. Can two independent systems (a database and a message broker) stay atomic without a shared commit mechanism?"
	devilsAdvocate={{
		prompt: "Why doesn't wrapping both steps in a Kafka producer transaction (`beginTransaction` / `commitTransaction`) fix this bug?",
		options: [
			'Kafka transactions only span Kafka topics and offsets — they cannot atomically commit or roll back a separate PostgreSQL transaction',
			'Because Kafka does not support transactions at all'
		],
		correct: 0,
		note: 'To keep a database and an event stream in sync, write the event to an outbox table inside the SAME database transaction, then relay it to Kafka via a poller or CDC (Debezium).'
	}}
>

Writing to a database and publishing to a broker in two separate network calls is an uncoordinated **dual write** — a crash or timeout between them permanently splits truth across systems. The standard fix is the **transactional outbox pattern**: inside the *same* <Term id="acid">ACID</Term> database <Term id="transaction">transaction</Term> that inserts the `orders` row, insert the serialized event into an `outbox` table. A lightweight relay process — or **Change Data Capture (CDC)** such as Debezium tailing the database write-ahead log — reads committed outbox rows and publishes them to Kafka with at-least-once delivery.

</SocraticStep>

### Replication, durability, and acknowledgement levels

To survive broker crashes without losing events, each partition uses leader-follower <Term id="replication">replication</Term> across brokers (typically a **replication factor of 3** across three availability zones). All reads and writes go through the partition leader; followers continuously fetch new records and form the **In-Sync Replicas (ISR)** set. <Src id="kafka-docs" />

Producers trade <Term id="latency">latency</Term> against durability with the `acks` setting:

- **`acks=0`:** Fire and forget. Lowest latency, highest loss risk — if the leader crashes or drops the packet, the producer never knows.
- **`acks=1`:** Leader writes to its local log and replies immediately before followers replicate it. If the leader crashes right after replying, the committed event can be lost on failover.
- **`acks=all` (with `min.insync.replicas=2` and `RF=3`):** The leader waits until at least one follower has replicated the record before acknowledging. Even if the leader broker dies instantly, an in-sync follower holds the record and takes over with zero data loss.

## Worked example

You are designing the `order-events` Kafka pipeline for an e-commerce platform:

- **Traffic:** 4,000 orders/sec average, **12,000 orders/sec** peak during flash sales.
- **Event payload:** 1 KB average (JSON/Protobuf with order metadata and line items).
- **Retention:** 7 days on disk, **replication factor = 3**, `acks=all`, `min.insync.replicas=2`.
- **Downstream consumer groups:** `billing`, `inventory`, `email`, and `analytics` (4 independent groups).
- **Consumer speed:** Each `inventory` consumer instance can process **500 events/sec** sustainably (including its PostgreSQL stock-reservation write).

**Step 1, size the partition count.** To handle the 12,000 events/sec flash-sale peak without building runaway consumer lag, how many `inventory` consumer instances — and therefore how many partitions at minimum — do you need?

<Checkpoint
	prompt="If peak traffic is 12,000 events/sec and each consumer instance processes 500 events/sec, what is the minimum number of partitions required so the consumer group can keep up with peak load?"
	answer={24}
	unit="partitions"
	tolerance={0.05}
	nudge="Divide peak arrival rate (12,000 events/sec) by per-consumer throughput (500 events/sec). Remember each partition can have at most one active consumer in the group."
	explanation="`12,000 / 500 = 24` partitions minimum. In practice, you would provision **32 or 48 partitions** so you have 1.5×–2× headroom for future growth or catch-up replay after an outage."
/>

**Step 2, estimate broker storage for 7-day retention.**

- **Raw ingress rate:** `4,000 events/sec × 1 KB = 4 MB/sec` average.
- **Daily raw volume:** `4 MB/sec × 86,400 sec/day ≈ 345.6 GB/day`.
- **7-day raw volume:** `345.6 GB/day × 7 ≈ 2.42 TB`.
- **With replication factor 3:** `2.42 TB × 3 ≈ 7.26 TB` total disk across the broker cluster (before compression; enabling `lz4` or `zstd` typically cuts JSON/Protobuf size by 2×–4×).

Notice how **fan-out is nearly free on storage**: adding 4, 10, or 20 independent consumer groups does *not* multiply disk usage, because every group reads the exact same retained log segments!

**Step 3, pick the partition key and handle a bad deploy.**

- **Partition key:** Use `order_id` (or `customer_id` if you need a customer's multiple orders serialized). Every `OrderCreated → OrderPaid → OrderCancelled` transition for the same order lands in the same partition and stays strictly ordered.
- **Bug recovery via replay:** Suppose a buggy `analytics` release miscalculates revenue for 3 hours before being caught. Because `orders` is retained for 7 days, you deploy the fixed `analytics` build, stop its consumer group, reset its committed offsets to 3 hours ago, and let it replay — while `billing`, `inventory`, and `email` continue uninterrupted.

## In the real world

- **LinkedIn (birthplace of Apache Kafka).** LinkedIn created Kafka to replace a tangled mesh of point-to-point data pipelines with a single distributed commit log feeding search, news feeds, metrics, and Hadoop warehouses — scaling past trillions of messages per day. <Src id="kreps-log" />
- **Uber.** Uber runs massive multi-region Kafka clusters to stream trip state changes, driver GPS pings, surge-pricing calculations, and fraud detection events, isolating mission-critical billing topics from best-effort telemetry topics.
- **Amazon SNS + SQS fan-out.** Many teams running on AWS avoid operating Kafka clusters altogether for moderate event volumes by publishing to an **SNS topic** that fans out copies into separate **SQS queues** — one queue per downstream <Term id="microservices">microservice</Term>. Each service gets durable buffering, dead-letter queues, and independent scaling with zero broker operations, trading away historical replay and strict key ordering.
- **Debezium + Kafka CDC.** Modern e-commerce and fintech stacks routinely stream row-level changes directly from PostgreSQL or MySQL write-ahead logs into Kafka using Debezium, keeping search indexes (Elasticsearch), caches, and data warehouses in sync without application-level dual writes.

## Trade-offs

- **Loose coupling vs. operational visibility.** Pub/sub lets teams add a new subscriber without touching the publisher, but debugging a business flow spread across six asynchronous events is much harder than stepping through one synchronous call stack. Distributed tracing (propagating trace IDs in message headers) and a **Schema Registry** (enforcing backward-compatible Avro/Protobuf schemas) are essential once more than a few teams share a topic.
- **Eventual consistency vs. immediate read-after-write.** Consumers update their own databases *after* the event arrives, so the overall system exhibits <Term id="eventual-consistency">eventual consistency</Term>. If a user places an order and immediately refreshes their order-history page backed by an async projection, they may briefly see stale data unless the UI handles optimistic updates or reads from the primary store.
- **Per-partition ordering vs. hot-key skew.** Partitioning by key preserves order for each entity, but celebrity keys (a mega-merchant generating 30% of all orders) can overload a single partition. Breaking up hot keys with salted suffixes (`merchant_id#0..9`) restores balance at the cost of losing strict ordering across the salted buckets.
- **Log retention & replay (Kafka) vs. zero-ops fan-out (SNS + SQS).** Kafka excels at high throughput (hundreds of thousands of events/sec), per-key ordering, stream processing, and replay, but demands cluster sizing, partition planning, and rebalance tuning. Managed SNS + SQS is simpler to operate when you only need decoupled fan-out and per-consumer buffering.

## Interview tips

- **Pick the right tool and justify it:** Recommend **SNS + SQS fan-out** for simple decoupled notifications/workflows with moderate volume, and **Kafka / Kinesis** when you explicitly need high throughput, per-key ordering, stream processing, or historical replay.
- **Always name your partition key and explain why:** Say "I will partition the `orders` topic by `order_id` so every lifecycle event for an order stays in strict order, while spreading load evenly across 32 partitions."
- **Proactively mention the dual-write bug and idempotency:** Mentioning the **transactional outbox** (or CDC) on the producer side and **idempotent consumers** (deduplicating by `event_id`) on the consumer side immediately signals production experience.
- **Monitor consumer lag and plan for back pressure:** Explain that alerting on consumer lag and routing unparseable poison pills to a Dead-Letter Queue (DLQ) prevents one broken message from stalling an entire partition.

**Common mistakes:**

- **Assuming Kafka gives global ordering across a topic** — ordering holds *only* within a single partition.
- **Scaling consumer instances past the partition count** and expecting throughput to grow (extra consumers just sit idle).
- **Forgetting consumer idempotency** — under at-least-once delivery, rebalances and retries *will* deliver duplicate messages.
- **Dual-writing to a database and Kafka** without an outbox or CDC, causing silent data divergence on crashes.

## Common follow-up questions

### When should I choose SNS + SQS fan-out instead of Apache Kafka?

<FollowUpProbe>

Choose **SNS + SQS fan-out** when you want decoupled, durable delivery to several independent services at low-to-moderate volume without managing brokers, partitions, or consumer rebalances, and you do **not** need historical replay or strict per-key ordering across millions of events. Choose **Kafka** when you need high sustained throughput, per-key ordering, stream joins/aggregations (Kafka Streams / Flink), or the ability for new services to replay days of event history.

</FollowUpProbe>

### How do you handle a "poison pill" message that crashes a consumer on every retry?

<FollowUpProbe>

Because a Kafka partition is strictly ordered, retrying a malformed message forever blocks every healthy event behind it (**head-of-line blocking**). Production consumers wrap deserialization and business logic in a bounded retry loop (for example, 3 exponential-backoff retries for transient errors); once retries are exhausted or a schema error is detected, the consumer publishes the offending record — along with its original topic, partition, offset, and stack trace — to a **Dead-Letter Topic (DLT / DLQ)**, commits the offset, and moves on while alerting engineers to inspect and replay it later.

</FollowUpProbe>

### What happens during a consumer group rebalance, and how do you avoid stop-the-world pauses?

<FollowUpProbe>

Whenever a consumer joins, crashes, or takes longer than `max.poll.interval.ms` to finish a batch, the group coordinator triggers a **rebalance** to redistribute partitions among the live members. Classic eager rebalancing revokes *all* partitions from *all* consumers before reassigning them, causing a brief stop-the-world pause and duplicate processing of uncommitted work. Modern Kafka mitigates this with **cooperative sticky rebalancing** (which migrates only the few partitions that actually need to move) and **static group membership** (`group.instance.id`) so rolling restarts don't trigger unnecessary rebalances.

</FollowUpProbe>

### What is log compaction, and when is it better than time-based retention?

<FollowUpProbe>

Time-based retention deletes old log segments after a fixed window (e.g., 7 days), which is ideal for immutable event streams like clicks or orders. **Log compaction** instead retains at least the *latest value for every message key* indefinitely while discarding older updates for the same key. It is ideal for **changelog topics** — such as user profiles, feature flags, or product catalog state — where a newly booted service needs to reconstruct the current snapshot of every key without replaying years of obsolete edits.

</FollowUpProbe>

## Go deeper

- [Jay Kreps: The Log — What every software engineer should know about real-time data's unifying abstraction](https://engineering.linkedin.com/distributed-systems/log-what-every-software-engineer-should-know-about-real-time-datas-unifying): the classic essay explaining why append-only logs unify databases, replication, and stream processing.
- [Apache Kafka Documentation: Introduction & Design](https://kafka.apache.org/documentation/#design): authoritative reference on partitions, zero-copy page-cache reads, ISR replication, and consumer groups.
- [Microservices.io: Transactional Outbox Pattern](https://microservices.io/patterns/data/transactional-outbox.html): concise walkthrough of eliminating dual-write bugs between relational databases and event brokers.

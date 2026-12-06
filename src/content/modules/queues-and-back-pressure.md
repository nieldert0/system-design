---
slug: queues-and-back-pressure
title: Queues and back pressure
section: communication
upgraded: true
socratic: true
readFirst:
  - api-design
sources:
  - id: primer
    title: The System Design Primer, Asynchronism
    url: https://github.com/donnemartin/system-design-primer#asynchronism
    license: CC BY 4.0
    use: copied
quiz:
  - prompt: Why put a slow operation on a message queue?
    options:
      - To make it run faster on the CPU
      - So the user is not blocked while a worker processes it in the background
      - To encrypt it
      - To avoid storing it
    correct: 1
    explanation: The app publishes the job, tells the user its status, and a worker does the work.
  - prompt: What is the difference between a message queue and a task queue?
    options:
      - None
      - A task queue receives tasks with their data, runs them and delivers results, often with scheduling
      - Message queues run code
      - Task queues cannot be scheduled
    correct: 1
    explanation: Celery is an example of a task queue.
  - prompt: What is back pressure?
    options:
      - Increasing queue size without limit
      - Limiting the queue size so jobs already queued keep good throughput and response times
      - Pushing messages faster
      - Compressing messages
    correct: 1
    explanation: Once full, new requests get a server busy / HTTP 503 to retry later.
  - prompt: How should clients retry after a 503 from a full queue?
    options:
      - Immediately in a tight loop
      - Later, with exponential backoff (and some jitter)
      - Never
      - By opening more connections
    correct: 1
    explanation: Backoff spreads retries out instead of hammering the server.
  - prompt: Amazon SQS may deliver a message twice. What must the worker be?
    options:
      - Fast
      - Idempotent, so processing a message twice has the same effect as once
      - Stateless only
      - Written in Python
    correct: 1
    explanation: At-least-once delivery means duplicates happen.
  - prompt: When is a queue a poor fit?
    options:
      - Sending email
      - Inexpensive calculations and real-time workflows that need an immediate answer
      - Video transcoding
      - Generating reports
    correct: 1
    explanation: Queues add delay and complexity.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import BackPressureFlow from '#lib/diagrams/BackPressureFlow.svelte';
</script>

A queue decouples **accepting** work from **doing** it — smoothing traffic bursts, isolating slow dependencies, and keeping user-facing APIs fast. **Back pressure** ensures that when consumers fall behind, the queue fails gracefully instead of growing until memory and latency collapse.

## What it is

Asynchronous workflows reduce user-facing request times for expensive or failure-prone operations (video transcoding, sending emails, generating PDFs, fan-out notifications) that would otherwise block HTTP threads. They also let you pre-compute expensive aggregations in the background. <Src id="primer" />

- **<Term id="message-queue">Message queues</Term>** (Amazon SQS, RabbitMQ) receive, durably buffer, and deliver messages from producers to competing worker consumers.
- **Task queues** (Celery, Sidekiq, BullMQ) layer job execution, retries, delayed scheduling, and result storage on top of a broker. <Src id="primer" />

## How it works

### Competing consumers, visibility timeouts, and dead-letter queues

If an operation is too slow to perform inline, the app publishes a job to the queue and immediately returns `202 Accepted` (with a job ID so the client can poll or receive a push notification). Background workers pull jobs from the queue, process them, and acknowledge (`ACK`) completion. <Src id="primer" />

To prevent losing jobs if a worker crashes mid-task, brokers like Amazon SQS use a **visibility timeout**:

1. Worker A pulls Message #99; the broker hides Message #99 from other workers for a visibility timeout (say 30 seconds) without deleting it yet.
2. If Worker A finishes and calls `ACK` (delete), the message is permanently removed.
3. If Worker A crashes — or simply takes 35 seconds (longer than the 30-second timeout!) — the broker makes Message #99 visible again and hands it to Worker B.

That gives **at-least-once delivery**, which means **every queue worker MUST be idempotent** (deduplicating via a unique `job_id` or database constraint), because a slow worker can finish right after the visibility timeout expires and cause two workers to process the same job!

If a malformed "poison pill" message crashes every worker that touches it, retrying it forever would waste all worker capacity and clog the queue. Brokers track a `receive_count` and move any message failing `N` times (e.g. 3–5 attempts) to a **Dead-Letter Queue (DLQ)** where engineers can inspect, fix, and replay it without blocking healthy traffic.

### Broker comparison

- **Amazon SQS:** Fully managed, durable across AZs, scales effortlessly. Standard queues give high throughput with **at-least-once** delivery and best-effort ordering; FIFO queues preserve strict order per message group and 5-minute deduplication at lower per-group throughput. <Src id="primer" />
- **RabbitMQ:** Feature-rich AMQP broker with flexible routing exchanges (direct, topic, fan-out), priority queues, and low latency, at the cost of operating and clustering your own nodes. <Src id="primer" />
- **Redis (Lists / Streams):** Very fast and simple for lightweight jobs, though pure in-memory setups can lose queued jobs on sudden crash unless AOF persistence is tuned carefully. <Src id="primer" />
- **Apache Kafka:** Durable partitioned commit log (covered in [Pub/sub and event streaming](/modules/pub-sub-and-event-streaming)) — choose Kafka when multiple independent consumer groups must read and replay the same event stream, and SQS/RabbitMQ when competing workers simply consume and delete tasks.

### Back pressure: bounded queues over infinite buffers

<SocraticStep
label="Predict what happens with an unbounded queue"
prompt="Your video-upload API receives 500 uploads/s during a viral surge, while your transcoding workers can only process 200 uploads/s. You set the queue limit to 'unlimited' so no upload is ever rejected. After 1 hour, what happens?"
options={[
'Queue backlog grows by 300/s to over 1,000,000 jobs — exhausting RAM/disk, stretching wait latency to hours, and making clients time out and retry (adding even more backlog)',
'The queue automatically speeds up transcoding workers to 500/s',
'Nothing bad happens because queues can grow infinitely with zero latency cost'
]}
correct={0}
nudge="If 500 items enter per second and only 200 leave per second, the queue grows by +300 items every single second. How many items are waiting after 3,600 seconds (1 hour)?"
devilsAdvocate={{
		prompt: 'If you bound the queue and return `503 Service Unavailable` (with `Retry-After`) when full, aren\'t you hurting user experience?',
		options: [
			'No — bounded back pressure protects the jobs already accepted so they finish quickly, signals callers to back off or shed low-priority load, and prevents a total OOM crash that breaks 100% of users',
			'Yes — crashing the whole broker with OOM is better than returning 503'
		],
		correct: 0,
		note: 'Controlled load shedding (503 + backoff) keeps the system healthy and responsive for accepted work instead of failing catastrophically for everyone.'
	}}
>

**<Term id="back-pressure">Back pressure</Term>** limits queue depth so accepted jobs maintain predictable <Term id="throughput">throughput</Term> and latency. When a bounded queue fills up, producers receive `503 Service Unavailable` or `429 Too Many Requests` (or slow down consumption/shed low-priority traffic) and retry later with exponential backoff and jitter. <Src id="primer" />

</SocraticStep>

<BackPressureFlow />

## Worked example

An invoicing platform generates PDF receipts and emails them after checkout. Normal traffic is **100 checkouts/s**; during a flash sale it spikes to **600 checkouts/s** for 5 minutes (300 seconds). Each PDF worker takes **50 ms** per invoice (20 jobs/s per worker).

**Step 1, size workers for steady state + burst absorption.** At normal load (100/s), 10 workers handle `10 × 20 = 200 jobs/s` (50% busy, clean headroom). During the 5-minute flash sale (600/s), incoming jobs exceed worker capacity by `600 - 200 = 400 jobs/s`.

<Checkpoint
	prompt="During that 5-minute (300 s) spike, 600 jobs/s arrive while 10 workers drain 200 jobs/s (+400 jobs/s net buildup). How many jobs accumulate in the queue by the end of the 5 minutes?"
	answer={120000}
	unit="jobs"
	tolerance={0.05}
	nudge="Multiply net buildup rate (400 jobs/s) by duration (300 seconds)."
	explanation="400 × 300 = 120,000 queued jobs! Once traffic returns to 100/s (leaving 100/s spare drain capacity), 10 workers need 120,000 / 100 = 20 minutes to drain the backlog — or autoscaling to 30 workers drains it in minutes."
/>

**Step 2, protect against sustained overload.** A queue absorbs _short_ spikes, never _permanent_ deficits. The team configures:

1. **Queue-depth autoscaling:** Scale workers from 10 up to 40 whenever queue depth exceeds 5,000 messages (or oldest message age > 30 s).
2. **Idempotent email/PDF delivery:** Each job carries `invoice_id`; workers check an `emails_sent(invoice_id PRIMARY KEY)` table so SQS redelivery never emails a customer twice.
3. **Poison-pill DLQ:** After 4 failed attempts, bad jobs route to `invoices-dlq` with an on-call alert.
4. **Priority separation:** Checkout receipts live in `high-priority-queue`; nightly marketing digests live in `low-priority-queue` so a 1-million-email marketing blast can never delay a single checkout receipt.
5. **Graceful shutdown and prefetch tuning:** Workers set a low prefetch count (e.g. pulling 1–5 jobs at a time rather than 500) so one slow worker never hoards messages while idle peers sit empty, and on deploy `SIGTERM` they stop pulling new messages and finish in-flight jobs cleanly before exiting.
6. **Observability metrics:** Alert on **queue depth**, **age of oldest message**, **DLQ message count > 0**, and **worker error rate** so engineers catch consumer stalls minutes before users notice missing receipts.

## In the real world

- **Amazon SQS + Lambda / ECS autoscaling.** AWS teams routinely scale worker fleets on **ApproximateAgeOfOldestMessage** rather than CPU alone, because CPU can look low while a queue backlog is growing due to slow downstream SMTP or third-party API calls. Scaling directly on backlog age keeps end-to-end delivery latency predictable during traffic spikes.
- **Stripe and Shopify priority queues.** Separating interactive/transactional jobs (receipts, webhooks) from bulk batch jobs (CSV exports, re-indexing) into distinct queues prevents noisy-neighbor starvation during bulk runs.
- **Celery and Sidekiq.** Dominant task queues in Python and Ruby ecosystems, supporting scheduled retries, exponential backoff, per-queue concurrency limits, and dead-letter sets out of the box.
- **TCP flow control as classic back pressure.** Back pressure is not unique to brokers — TCP's receive window (`rwnd`) literally tells the sender how many bytes of buffer space remain so a fast sender cannot overrun a slow receiver's memory.

## Trade-offs

- **Async decoupling vs. immediate feedback.** Queues protect latency and smooth bursts for slow/non-blocking tasks, but are a poor fit for cheap calculations or synchronous workflows where the user needs the exact computed result immediately (like checking password validity at login). <Src id="primer" />
- **At-least-once vs. exactly-once illusion.** Brokers easily guarantee at-least-once delivery; true end-to-end "exactly-once" is achieved by combining **at-least-once delivery + idempotent consumers** (deduplication key in the destination DB).
- **Throughput vs. strict ordering.** Standard unordered queues scale horizontally to millions of messages/s; strict FIFO ordering serializes consumers per partition/group and caps parallelism.

## Interview tips

- Put anything slow, spiky, or dependent on flaky third parties (email, SMS, webhooks, video transcoding, feed fan-out) behind a durable queue.
- Always pair a queue with **four production essentials**: (1) **idempotent workers** (for at-least-once duplicates), (2) **visibility timeout > max job time**, (3) a **Dead-Letter Queue (DLQ)** for poison pills, and (4) **back pressure** (bounded queue + 503/load shedding + worker autoscaling).
- Separate **high-priority** transactional queues from **low-priority** bulk queues so batch jobs never starve user-facing work.

**Common mistakes:**

- **Assuming a queue fixes sustained overload.** If arrival rate stays above drain rate indefinitely, the queue just delays the crash; you need autoscaling or back pressure.
- **Forgetting idempotency on queue consumers**, causing duplicate emails or double charges when a slow worker exceeds the visibility timeout.
- **Using one shared queue for both checkout receipts and bulk marketing jobs.**

## Common follow-up questions

### What happens if a job legitimately takes longer than the queue's visibility timeout?

<FollowUpProbe>

The broker assumes the worker died and hands the same message to a second worker while the first is still running — causing duplicate execution! Fix it by (1) setting the visibility timeout comfortably above p99 job duration, (2) having long-running workers **extend/heartbeat** the visibility timeout periodically while working, and (3) keeping the worker idempotent as a final safeguard.

</FollowUpProbe>

### When should you choose Amazon SQS / RabbitMQ vs. Apache Kafka?

<FollowUpProbe>

Choose **SQS / RabbitMQ** for **work/task queues** where each job is processed once by one competing worker and then deleted, and where you want per-message retries, visibility timeouts, and DLQs. Choose **Kafka** when you need an **event log** that multiple independent consumer groups read at their own pace, replay historical events, or run stream processing.

</FollowUpProbe>

### How do you guarantee a database write AND a queue publish both happen (avoiding lost jobs)?

<FollowUpProbe>

Never write to Postgres and then call `sqs.sendMessage()` blindly — if the process crashes in between, the order is saved in Postgres but the email/fulfillment job is lost forever. Instead, use the **Transactional Outbox pattern**: insert the order AND an `outbox_events` row inside the **same ACID database transaction**, and have a relay worker (or CDC via Debezium) publish outbox rows to the queue and mark them sent.

</FollowUpProbe>

### Why is `ApproximateAgeOfOldestMessage` often a better autoscaling metric than worker CPU?

<FollowUpProbe>

If workers spend 95% of their time waiting on slow network I/O (like an external SMTP or payment API), worker CPU stays at 10% even while the queue grows to 100,000 messages and users wait 30 minutes. Scaling on oldest message age (or queue depth per worker) reacts directly to real user-facing backlog delay.

</FollowUpProbe>

## Go deeper

- [The System Design Primer: Asynchronism](https://github.com/donnemartin/system-design-primer#asynchronism): overview of message queues, task queues, and back pressure.
- [Amazon SQS Best Practices: Visibility Timeout & Dead-Letter Queues](https://docs.aws.amazon.com/AWSSimpleQueueService/latest/SQSDeveloperGuide/sqs-visibility-timeout.html): practical mechanics of at-least-once delivery and poison-pill isolation.
- [AWS Builders' Library: Using load shedding to avoid overload](https://aws.amazon.com/builders-library/using-load-shedding-to-avoid-overload/): how bounded queues and priority load shedding keep systems alive during extreme surges.

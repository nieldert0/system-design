---
slug: notification-system
title: Design a notification system
section: case-studies
upgraded: true
socratic: true
readFirst:
  - queues-and-back-pressure
  - handling-failure
  - rate-limiting
sources:
  - id: primer-queues
    title: System Design Primer, Asynchronism and Message Queues
    url: https://github.com/donnemartin/system-design-primer#asynchronism
    license: CC BY 4.0
    use: reworded
  - id: wiki-push
    title: Wikipedia, Push technology
    url: https://en.wikipedia.org/wiki/Push_technology
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-dlq
    title: Wikipedia, Dead letter queue
    url: https://en.wikipedia.org/wiki/Dead_letter_queue
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: Why should a notification platform place login OTPs and marketing campaigns in separate queues and worker pools?
    options:
      - Marketing blasts can contain millions of messages; in a shared FIFO queue they cause head-of-line blocking and make time-sensitive OTPs expire before delivery
      - Message queues cannot store both JSON and plain text payloads
      - SMS providers forbid sending marketing messages through queues
      - Separate queues eliminate the need for database storage
    correct: 0
    explanation: Priority-lane isolation guarantees that bulk fan-out spikes never starve critical P0 alerts such as 2FA codes or fraud warnings.
  - prompt: Because message queues and third-party gateways provide at-least-once delivery, how do you prevent a user from receiving the same SMS twice on a retry?
    options:
      - Disable all retries in the worker pool
      - Require a caller-supplied idempotency key (event_id) and check a deduplication store before calling the external provider
      - Switch from TCP to UDP for provider calls
      - Use a shorter message template
    correct: 1
    explanation: Deduplicating by a deterministic idempotency key ensures that redelivered queue messages or retried API requests do not trigger duplicate sends.
  - prompt: An iOS push worker receives an APNs response stating that a device token is permanently unregistered (HTTP 410). What should the worker do?
    options:
      - Retry with exponential backoff for 24 hours
      - Mark the device token inactive in the device registry and stop retrying that token
      - Fall back immediately to sending an SMS for every marketing push
      - Restart the entire push worker cluster
    correct: 1
    explanation: Permanent 4xx errors like an unregistered token will never succeed on retry; disabling the token keeps queues clean and protects sender reputation.
  - prompt: Where should user opt-out preferences and per-user frequency caps be enforced?
    options:
      - Only in the mobile client after the push arrives
      - Centrally inside the notification pipeline before enqueuing or dispatching to external providers
      - Exclusively inside the billing database
      - Only during nightly batch clean-up jobs
    correct: 1
    explanation: Enforcing opt-outs and rate limits centrally before dispatch saves third-party SMS/email costs, respects legal compliance (CAN-SPAM/GDPR), and prevents spam across all product teams.
  - prompt: At 50 million notifications per day with a 10x peak burst multiplier, roughly how many notifications per second must the platform absorb at peak?
    options:
      - About 60 per second
      - About 600 per second
      - About 6,000 per second
      - About 60,000 per second
    correct: 2
    explanation: 50 million / 86,400 seconds is ~580 notifications/s on average; a 10x burst (such as a flash sale or breaking news push) reaches ~5,800 to 6,000 notifications/s.
  - prompt: What is the main purpose of a Dead-Letter Queue (DLQ) in a notification system?
    options:
      - To speed up normal P0 OTP delivery
      - To isolate messages that exhaust retries so they do not block healthy traffic while preserving error context for inspection and replay
      - To store user passwords and device encryption keys
      - To replace the primary user preferences database
    correct: 1
    explanation: A DLQ parks permanently failing or retry-exhausted notifications with error metadata so healthy messages keep flowing and engineers can inspect or replay failures later.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import NotificationFanoutFlow from '#lib/diagrams/NotificationFanoutFlow.svelte';
</script>

A notification system delivers timely messages—mobile push alerts, SMS text messages, emails, and in-app inbox items—from internal services to millions of users without letting traffic spikes, third-party outages, or duplicate retries degrade the user experience. It is a staple system design interview question because it tests asynchronous architecture, queue isolation, idempotency, rate limiting, and resilience against unreliable external vendors.

## What it is

Every modern product sends notifications across multiple channels: a 2FA login code over SMS, a shipping update over email, a breaking news alert via mobile push (Apple Push Notification service or Firebase Cloud Messaging), or a mention badge inside the app. <Src id="wiki-push" /> Early startups often wire each microservice directly to Twilio, SendGrid, or APNs. That works until ten teams start blasting users independently, a marketing campaign delays password resets by twenty minutes, an SMS vendor outage crashes the checkout API, and nobody can answer a simple support ticket asking why a customer never received their receipt. Worse still, unmanaged email bounces and spam complaints silently ruin your domain's sender reputation, causing even legitimate password-reset emails to land in spam folders.

A dedicated **notification platform** centralises these concerns behind one internal API. Product services describe _what_ happened and _who_ should be notified; the platform handles routing, user opt-out preferences, template rendering, localization, per-user throttling, priority isolation, retries, provider failover, compliance (such as honoring SMS `STOP` replies and one-click email unsubscribes), and delivery tracking. The hard parts are not formatting an email—they are keeping critical alerts fast during massive fan-out bursts, avoiding duplicate sends under at-least-once delivery, and surviving flaky third-party gateways without cascading failures back to callers.

## Requirements

Before sketching components, pin down the channels, latency targets, and delivery guarantees with the interviewer.

Functional requirements:

- **Multi-channel delivery:** Support mobile push (iOS via APNs, Android via FCM), SMS, email, and an in-app notification inbox.
- **Priority tiers:** Distinguish latency-critical transactional messages (P0: 2FA OTPs, fraud alerts), standard user updates (P1: order shipped, direct messages), and bulk campaigns (P2: weekly digests, promotional blasts).
- **User preferences and quiet hours:** Let users opt in or out per channel and category, and respect quiet hours (e.g., suppress non-urgent pushes between 10 PM and 8 AM in the user's local timezone). Transactional security alerts bypass marketing opt-outs.
- **Templates and localization:** Render versioned message templates with variable substitution and locale-specific copy.
- **Delivery tracking and audit log:** Record whether each notification was accepted, sent, delivered, bounced, or opened, and expose status for support and analytics.

Non-functional requirements:

- **Low latency for P0:** End-to-end delivery under 2–5 seconds at <Term id="percentile">p99</Term> for OTPs and security alerts, even during a 10-million-user marketing broadcast.
- **High availability and durability:** Accepting a notification request must stay available (99.99%) even if an external SMS or push vendor is down; once accepted, a notification must not be silently lost.
- **At-least-once delivery with deduplication:** Prefer bounded retries over silent drops, while deduplicating aggressively so users do not receive duplicate texts or pushes.
- **Pluggable providers and graceful degradation:** Swap or fail over between external vendors (e.g., Twilio and Vonage for SMS; SES and SendGrid for email) without changing upstream callers.
- **Rate limiting and abuse protection:** Cap notifications per user per channel to prevent fatigue, and throttle per-tenant bursts to protect vendor quotas and sender reputation.

Out of scope for the core 45-minute design: building a drag-and-drop campaign segmentation UI or running a custom SMTP mail server from scratch (we integrate with established external gateways).

## Capacity estimates

Let the numbers dictate queue sizing, database choices, and cache memory. Suppose our platform serves **50 million daily active users (DAU)** and sends **50 million notifications per day** across all channels (roughly 30M mobile push, 15M email, and 5M SMS).

<Checkpoint
	prompt="Estimate first: 50 million notifications/day average, with a 10x peak burst multiplier (such as a flash-sale blast or breaking-news push). Roughly how many notifications per second must the ingestion and dispatch pipeline handle at peak?"
	answer={5800}
	unit="msg/s"
	tolerance={0.25}
	nudge="Start with average QPS: 50,000,000 / 86,400 seconds per day ≈ 580/s. Now multiply by the 10x peak burst factor."
	explanation="50M / 86,400 s ≈ 579 msg/s average. At 10x peak, that is ~5,800 msg/s (call it ~6,000 msg/s) — easily handled by a modest Kafka cluster and horizontally scaled stateless workers."
/>

- **Throughput (QPS).** 50 million ÷ 86,400 seconds ≈ **580 notifications/s** on average. At a 10× burst (for example, a top-of-the-hour campaign or a major sports alert), peak ingestion reaches roughly **6,000 notifications/s**. During a celebrity-style breaking alert sent to 10 million users over 5 minutes, fan-out can spike to **33,000 deliveries/s**, which our queues buffer and pace smoothly.
- **Channel breakdown (average / peak).** Push: ~350/s avg (~3,500/s peak); Email: ~175/s avg (~1,750/s peak); SMS: ~58/s avg (~600/s peak). SMS is the smallest volume but the highest dollar cost per message (often $0.005–$0.05 per SMS depending on country), so preventing duplicate SMS sends directly saves real money.
- **Storage for notification logs.** Assume each notification record (metadata, rendered status, provider message ID, timestamps—not giant HTML bodies) takes **~1 KB**. 50 million × 1 KB = **50 GB/day**, or **~1.5 TB/month** and **~18 TB/year**. Keeping 90 days hot in a partitioned store requires **~4.5 TB**, while older audit records archive cheaply to <Term id="object-storage">object storage</Term> (such as S3).
- **User preferences and device tokens.** 50 million active users × 2 devices on average = 100 million device tokens. At ~300 bytes per user preference + token record, the entire active dataset is **~30 GB**. Caching the hot 20% of users (those receiving notifications today) takes only **~6 GB of Redis RAM**—tiny compared to the log volume.
- **Deduplication cache.** Keeping 24 hours of idempotency keys in Redis for 50 million daily notifications at ~80 bytes per key+overhead takes **~4 GB of RAM**. A small replicated Redis cluster holds both the hot preference cache and the 24-hour dedup window comfortably.
- **Worker concurrency sizing.** External provider calls are I/O-bound: an APNs HTTP/2 push takes ~30–50 ms, while an SMS or email HTTP API call averages ~150–250 ms. At 6,000 peak msg/s with an average 100 ms external round trip, Little's Law (`L = λW`) tells us we need roughly `6,000 × 0.1 s = 600` concurrent in-flight network requests across our worker fleet. With asynchronous I/O (or 50–100 worker goroutines/coroutines per pod), **10–20 modest worker pods** handle normal peak load with generous headroom, scaling out further during 10-million-user broadcasts.
- **Bandwidth.** At 6,000 msg/s peak × 1 KB payload, internal network traffic is **~6 MB/s**—nowhere near saturating modern network cards. The real bottleneck is **external provider latency and vendor rate limits**, not our own bandwidth.

## API

Upstream services call a clean internal <Term id="rest">REST</Term> or gRPC API. Keep the contract asynchronous: accepting a notification returns `202 Accepted` immediately after durable validation and enqueueing, never waiting for Twilio or APNs to respond.

**Send a single or multi-channel notification**

```http
POST /api/v1/notifications
Content-Type: application/json
Idempotency-Key: otp-user8821-20260412T101500Z

{
  "user_id": "usr_8821",
  "category": "auth.otp",
  "priority": "P0",
  "channels": ["sms", "push"],
  "template_id": "login_otp_v3",
  "params": { "code": "482910", "expires_min": 5 },
  "expires_at": "2026-04-12T10:20:00Z"
}
```

```http
202 Accepted
{
  "notification_id": "ntf_01J9X7K2M4",
  "status": "QUEUED"
}
```

Notice two crucial fields: the `Idempotency-Key` header prevents duplicate sends when the caller times out and retries, and `expires_at` (TTL) ensures that if an SMS provider is backed up for 15 minutes, a 5-minute OTP is dropped rather than arriving uselessly late.

**Update user notification preferences**

```http
PUT /api/v1/users/usr_8821/preferences
Content-Type: application/json

{
  "marketing": { "push": false, "email": true, "sms": false },
  "order_updates": { "push": true, "email": true, "sms": false },
  "quiet_hours": { "enabled": true, "start": "22:00", "end": "08:00", "tz": "America/New_York" }
}
```

**Register or refresh a device token**

```http
POST /api/v1/users/usr_8821/devices
Content-Type: application/json

{
  "platform": "ios",
  "device_token": "a4f9...9c2b",
  "app_version": "4.12.0"
}
```

**Query delivery status (for support tools or in-app inbox)**

```http
GET /api/v1/notifications/ntf_01J9X7K2M4

200 OK
{
  "notification_id": "ntf_01J9X7K2M4",
  "deliveries": [
    { "channel": "sms", "provider": "twilio", "status": "DELIVERED", "updated_at": "2026-04-12T10:15:02Z" }
  ]
}
```

**Submit a bulk campaign (internal fan-out)**

```http
POST /api/v1/campaigns
Content-Type: application/json

{
  "campaign_id": "cmp_spring_sale_2026",
  "audience_segment_id": "seg_active_us_30d",
  "category": "marketing.promo",
  "priority": "P2",
  "channels": ["push", "email"],
  "template_id": "spring_sale_v1",
  "max_rate_per_sec": 5000
}
```

Separating single-user transactional requests (`POST /api/v1/notifications`) from bulk audience broadcasts (`POST /api/v1/campaigns`) keeps callers from hammering the ingestion tier with millions of synchronous HTTP calls. Standard error codes keep client behavior predictable: `400 Bad Request` for schema or missing template variable errors, `409 Conflict` if an `Idempotency-Key` is reused with a mismatched payload, and `429 Too Many Requests` with a `Retry-After` header if a tenant exceeds its ingestion quota.

## Data model

Split the data into two distinct access patterns: **small, read-heavy configuration data** (preferences, device tokens, templates) and **large, write-heavy append logs** (notification deliveries and in-app inbox).

**Configuration store (PostgreSQL + Redis cache-aside)**

```sql
CREATE TABLE user_preferences (
  user_id       VARCHAR(64) PRIMARY KEY,
  channel_prefs JSONB       NOT NULL,   -- per-category opt-ins
  quiet_hours   JSONB,                  -- start, end, IANA timezone
  updated_at    TIMESTAMP   NOT NULL
);

CREATE TABLE user_devices (
  device_id     VARCHAR(64) PRIMARY KEY,
  user_id       VARCHAR(64) NOT NULL,
  platform      VARCHAR(16) NOT NULL,   -- 'ios' | 'android' | 'web'
  push_token    TEXT        NOT NULL,
  is_active     BOOLEAN     NOT NULL DEFAULT TRUE,
  last_seen_at  TIMESTAMP   NOT NULL
);
CREATE INDEX idx_user_devices_user ON user_devices (user_id) WHERE is_active = TRUE;

CREATE TABLE templates (
  template_id   VARCHAR(64) NOT NULL,
  locale        VARCHAR(16) NOT NULL,
  channel       VARCHAR(16) NOT NULL,
  subject       TEXT,
  body          TEXT        NOT NULL,
  version       INT         NOT NULL,
  PRIMARY KEY (template_id, locale, channel, version)
);
```

Because preferences and device tokens total only ~30 GB and are read on every notification while updated rarely, a relational database with read replicas and a <Term id="cache-aside">cache-aside</Term> Redis layer gives strong consistency for opt-outs and sub-millisecond reads. Tracking `is_active` and `last_seen_at` on `user_devices` is essential because mobile OS push tokens rotate or go stale when users uninstall the app or upgrade phones; a partial index on `is_active = TRUE` keeps lookups fast while stale tokens are pruned automatically. Similarly, immutable versioned rows in `templates` ensure that editing a template never breaks or corrupts notifications that are already sitting in a queue referencing `version = 3`.

**Delivery log & in-app inbox (Cassandra or DynamoDB)**

```text
Table: notification_deliveries
  Partition Key: user_id (or notification_id for lookup)
  Clustering Key: created_at DESC, delivery_id
  Columns: channel, category, priority, idempotency_key,
           provider, provider_msg_id, status, error_code, updated_at
  TTL: 90 days (archived asynchronously to S3 for long-term audit)
```

At 50 million writes per day plus delivery-status webhook updates (sent -> delivered -> opened), the delivery log is write-heavy and time-partitioned. A wide-column store like Cassandra or DynamoDB scales writes horizontally without hot-table bloat and expires old rows automatically via native TTL.

## High-level design

The architecture decouples **ingestion** from **external delivery** using durable <Term id="message-queue">message queues</Term> (such as Kafka or Amazon SQS), separated by priority tier and channel. <Src id="primer-queues" />

<NotificationFanoutFlow />

Walk through the end-to-end flow:

1. **Notification API servers** (behind a <Term id="load-balancer">load balancer</Term>) authenticate the calling microservice, validate schema fields, and check the `Idempotency-Key` in Redis/DB to reject duplicate retries immediately.
2. **Preference, rate-limit, and enrichment service** fetches the user's preferences, contact endpoints (email, phone, active device tokens), and quiet-hours settings from Redis (falling back to PostgreSQL). If the user opted out or exceeded their frequency cap, the request is dropped and logged as `SUPPRESSED`. If the user is in quiet hours and the message is P1/P2, it is deferred to a scheduled-delivery store until morning.
3. **Priority-isolated channel queues** receive the enriched jobs. Instead of one giant queue, we split topics/queues by `(channel, priority)`—for example, `sms-p0`, `sms-p1`, `push-p0`, `push-p2`, `email-p0`, `email-p2`.
4. **Channel worker pools** consume from their dedicated queues, render the localized template, enforce per-provider rate limits, and call external gateways (APNs over HTTP/2, FCM, Twilio/Vonage for SMS, AWS SES/SendGrid for email).
5. **Retry queues, fallback router, and Dead-Letter Queue (DLQ)** handle transient errors (HTTP 429/503, timeouts) with exponential backoff and jitter, fail over critical P0 traffic to a secondary vendor when a circuit breaker trips, and park exhausted or permanent failures in a DLQ. <Src id="wiki-dlq" />
6. **Webhook & analytics consumer** ingests asynchronous delivery receipts from providers (delivered, bounced, spam complaint, unregistered token), updates the delivery log, and automatically deactivates bounced emails or stale push tokens.

## How it works

Trace two contrasting journeys to see how the pieces fit together.

**Journey 1: A P0 login OTP over SMS.** The Auth service posts to `POST /api/v1/notifications` with `priority: "P0"`, `expires_at` set to 5 minutes from now, and an `Idempotency-Key`. The <Term id="stateless">stateless</Term> Notification API verifies the key has not been seen, checks the user's phone number from Redis, skips marketing opt-out and quiet-hours checks (because `auth.otp` is security-critical), and publishes to `sms-p0`. A dedicated P0 SMS worker picks it up within milliseconds, verifies `now < expires_at`, renders `"Your code is 482910"`, and dispatches to Twilio. Twilio accepts the message in ~150 ms, returns a provider message ID, and the worker records `SENT`. Two seconds later, Twilio posts a delivery receipt to our webhook endpoint, updating the log to `DELIVERED`.

**Journey 2: A P2 promotional broadcast to 5 million users.** The Marketing service submits a campaign job specifying a target audience segment and template ID. A **Campaign Fan-out Service** streams user IDs from the audience store in batches of 1,000, checks each user's opt-out flag and daily marketing cap, and pushes eligible jobs into `push-p2` and `email-p2` at a controlled rate. Even if `push-p2` builds a 4-million-message backlog taking 10 minutes to drain, P0 workers read from completely separate `push-p0` and `sms-p0` queues, so login codes and fraud alerts still clear in under 2 seconds.

**Journey 3: Surviving an SMS provider brownout.** Suppose Twilio's US-East gateway begins returning HTTP `503 Service Unavailable` on 40% of requests. The P0 SMS worker pool tracks rolling error rates per vendor in a lightweight shared health tracker; within 10 seconds, the circuit breaker for Twilio trips open. New P0 OTP jobs route immediately to the secondary vendor (Vonage) while the handful of failed Twilio attempts move to a 5-second delayed retry queue, where they are re-dispatched through Vonage once `now < expires_at` is verified. Meanwhile, a background probe sends one canary health check to Twilio every 30 seconds and gradually shifts traffic back once its error rate drops below 1%. Upstream services like Auth never notice the outage.

## Deep dives

### 1. Priority-lane isolation so bulk blasts never starve critical alerts

In an interview, one of the fastest ways to signal senior engineering judgment is to call out **head-of-line blocking** between bulk and transactional traffic.

<SocraticStep
label="Predict the failure under a marketing blast"
prompt="A team routes all push notifications—both 2FA security prompts and 5-million-user promo campaigns—into a single Kafka topic (`push-notifications`) consumed by one shared worker pool. At 9:00 AM sharp, Marketing fires a 5-million-user flash-sale alert. At 9:00:05 AM, a user tries to log in and needs a push approval within 30 seconds. What happens?"
options={[
'The 2FA push lands at the tail of the 5-million-message backlog and suffers severe head-of-line blocking, arriving minutes later after the login session has already timed out',
'Kafka automatically reorders messages by reading the JSON priority field inside each payload',
'The push workers pause marketing messages automatically without separate queues'
]}
correct={0}
nudge="Kafka partitions are strictly append-only FIFO logs. When 5 million messages are appended at 9:00:00 and 1 message is appended at 9:00:05, which ones do consumers read first?"
devilsAdvocate={{
		prompt: 'What if you use separate queues (`push-p0` and `push-p2`), but let ONE shared pool of worker threads read from both queues?',
		options: [
			'Still risky: if P2 traffic exhausts worker threads, HTTP connection pools to APNs/FCM, or vendor rate-limit quotas, P0 traffic still stalls; isolate both the queues AND the worker pools (bulkhead pattern), and reserve vendor quota for P0',
			'Sharing workers is always completely safe as long as queues are separate'
		],
		correct: 0,
		note: 'True isolation requires bulkheads end-to-end: separate queues, separate worker pools, and reserved rate-limit budgets at the external provider.'
	}}
>

Isolate traffic by **priority tier** (`P0` critical, `P1` transactional, `P2` bulk) across three layers:

1. **Separate queues/topics** per `(channel, priority)` so bulk backlogs never sit ahead of critical messages.
2. **Separate worker pools (bulkheads)** so a slow P2 template or memory leak in campaign workers cannot exhaust threads or sockets needed by P0 workers.
3. **Reserved provider rate-limit budgets** (for example, cap P2 workers at 70% of your APNs/Twilio quota, reserving 30% strictly for P0/P1 traffic).

</SocraticStep>

### 2. At-least-once delivery and idempotent deduplication

Distributed queues and HTTP calls to external gateways cannot guarantee true exactly-once delivery across network boundaries. If a worker calls Twilio, Twilio sends the SMS, and the network connection drops before Twilio's `200 OK` reaches our worker, the worker does not know whether the SMS went out. If it retries blindly, the user receives two identical texts.

<SocraticStep
label="Design deduplication across retries"
prompt="You want to guarantee that a flaky network timeout between an upstream service and your Notification API—or a Kafka consumer rebalance inside your SMS worker—never causes a user to receive the same order-confirmation SMS twice. Which design solves both?"
options={[
'Require a deterministic `Idempotency-Key` (e.g., `order_12345:confirmed:sms`) checked atomically with Redis `SET NX EX` (backed by a unique constraint in the delivery store) before enqueueing and again before dispatching to the provider',
'Switch the queue to at-most-once delivery so failed messages are never retried',
'Deduplicate solely by comparing the message text body across all users'
]}
correct={0}
nudge="At-most-once silently drops notifications during crashes, and two different users can share identical text ('Your order shipped!'). What unique token identifies one logical notification attempt?"
>

Use a **two-layer <Term id="idempotency-key">idempotency key</Term>** strategy:

- **Ingestion deduplication:** The caller supplies a deterministic key (such as `order_9912:shipped`). The Notification API executes `SET dedup:<key> 1 NX EX 86400` in Redis (and/or inserts a unique record in the database). Duplicate API retries return the original `notification_id` with `202 Accepted` without enqueueing a second job.
- **Worker-side deduplication:** Before invoking an external vendor, the worker checks whether `delivery_id` is already marked `SENT` or `IN_FLIGHT` in the delivery store. For providers that support native idempotency headers (or client-side message IDs), pass `delivery_id` through to the vendor as well.
- **Accept the narrow residual window:** If a worker crashes _between_ Twilio accepting the SMS and updating our DB, a rare duplicate can still occur if the vendor lacks native idempotency. For most notifications, at-least-once with a 99.99% dedup rate is vastly better than silently dropping an OTP or payment alert.

</SocraticStep>

### 3. User preferences, quiet hours, and per-user rate limiting

Nothing drives app uninstalls faster than notification spam. Enforcing user controls centrally—rather than trusting every product team to check flags—prevents bugs and satisfies legal requirements (CAN-SPAM, TCPA, GDPR).

<SocraticStep
label="Enforce quiet hours and frequency caps cleanly"
prompt="A user enables quiet hours from 22:00 to 08:00 local time and sets a marketing cap of 3 pushes per day. At 23:15, three events fire for this user: (A) a P0 2FA login OTP, (B) a P1 'package delivered' update, and (C) a 4th P2 promo push today. How should the notification pipeline handle A, B, and C?"
options={[
'Deliver A immediately (security bypasses quiet hours), defer B into a scheduled delay store for 08:00 local time, and drop/suppress C because the daily marketing cap is already reached',
'Defer all three until 08:00 local time',
'Deliver all three immediately and let the user mute their phone'
]}
correct={0}
nudge="Ask what happens if a user trying to log in at 11:15 PM has to wait until 8:00 AM for their 2FA code, versus whether a promo past its daily cap should ever be sent."
>

- **Preference & category matrix:** Every notification carries a `category` (`auth.otp`, `order.update`, `marketing.promo`). Categories marked `mandatory: true` bypass opt-outs and quiet hours; all others obey the user's `(category, channel)` preferences.
- **Per-user <Term id="rate-limiting">rate limiting</Term>:** Track sliding-window counters in Redis per `(user_id, channel, category)`—for instance, at most 3 marketing pushes per 24 hours and 1 per hour. If the counter exceeds the cap, mark the notification `SUPPRESSED_RATE_LIMIT` and stop.
- **Quiet-hours deferral:** Convert the current UTC timestamp to the user's stored IANA timezone. If a deferrable P1/P2 message falls inside quiet hours, write it to a **scheduled delivery store** (e.g., a time-bucketed table or Redis sorted set keyed by `deliver_at` epoch) with a small random jitter (0–15 minutes past 08:00) so millions of deferred messages do not create a 08:00:00 <Term id="thundering-herd">thundering herd</Term>.

</SocraticStep>

### 4. Retries, circuit breakers, provider failover, and DLQ

External gateways—APNs, FCM, Twilio, SendGrid—regularly experience regional brownouts, rate limits, and elevated <Term id="tail-latency">tail latency</Term>. Treating every failure the same way either drops important messages or hammers a struggling vendor into total collapse.

- **Classify errors strictly:**
  - _Transient errors_ (HTTP 429 Too Many Requests, 500/502/503, network timeout): retry via **delayed retry queues** (e.g., 5s, 30s, 2m, 10m) with **exponential backoff and jitter**. Never sleep inside a worker thread while holding a Kafka partition, or you stall every message behind it.
  - _Permanent errors_ (HTTP 400 malformed payload, APNs `410 Unregistered`, FCM `UNREGISTERED`, hard email bounce): **never retry**. Mark the delivery `FAILED_PERMANENT`, deactivate the dead device token or bounced email address in `user_devices`, and move on.
- **Circuit breakers and multi-vendor <Term id="failover">failover</Term>:** Maintain a rolling error-rate and latency window per provider (e.g., Twilio US-East). If Twilio's 5xx rate exceeds 20% over 30 seconds, the circuit breaker trips open and the **Provider Router** shifts new P0 SMS traffic to the secondary vendor (e.g., Vonage or AWS SNS) automatically. For ultra-critical alerts, you can even define a **cross-channel fallback** (if SMS fails twice for a login OTP, offer or trigger an email or push fallback).
- **Dead-Letter Queue (DLQ):** Once a message exceeds max retries or its `expires_at` TTL passes, move it to a dedicated DLQ with the full error trace, HTTP status, and attempt count. <Src id="wiki-dlq" /> Alert on-call when DLQ volume spikes, and provide an internal replay tool to re-inject messages after a vendor outage resolves (filtering out expired OTPs before replay!).

### 5. Template rendering, localization, and webhook reconciliation

Two operational details frequently come up in senior-level interviews: _where_ templates are rendered and _how_ asynchronous feedback loops keep your sender reputation healthy.

- **Render at worker time, not ingestion time.** When a 10-million-user email campaign runs, storing a fully rendered 25 KB HTML body inside every Kafka message multiplies broker storage and network traffic by 25× (`250 GB` for one campaign). Instead, enqueue a compact ~400-byte job containing `template_id`, `template_version`, `locale`, and `params`. Each channel worker caches immutable template versions in local memory and renders the final payload milliseconds before calling the external gateway. This keeps queues lean and lets each channel format its own constraints (e.g., 160-character GSM-7 segments for SMS vs. rich JSON payloads with deep links for APNs/FCM).
- **Close the loop with provider webhooks.** Sending a request to Twilio or SendGrid only proves the vendor _accepted_ it—not that the user received it. Expose a signed webhook endpoint that verifies provider HMAC signatures, deduplicates webhook retries by `(provider_msg_id, event_type)`, and updates `notification_deliveries`. Crucially, wire automated hygiene rules directly to these webhooks: a hard email bounce (`550 User Unknown`) or spam complaint immediately adds the address to a global suppression list, an SMS `STOP` reply flips the user's SMS marketing preference to `false`, and an APNs `410 Unregistered` marks that device token inactive. Protecting sender reputation is what keeps your emails out of spam folders and prevents carriers from filtering your SMS short codes.

## Bottlenecks and scaling

- **Campaign fan-out spikes.** A marketing blast to 20 million users must never dump 20 million individual API calls into the synchronous ingestion tier. Instead, accept a single campaign manifest (`POST /api/v1/campaigns`), have a **Fan-out Worker** stream user IDs in paginated chunks from the audience store, apply <Term id="back-pressure">back pressure</Term> based on `push-p2` queue depth, and pace enqueueing to match downstream worker capacity.
- **External provider rate limits and connection reuse.** APNs requires persistent multiplexed HTTP/2 connections; opening a new TLS connection per push destroys throughput. Maintain long-lived connection pools per worker and enforce a **distributed token bucket** per provider so your worker fleet stays just below the vendor's 429 ceiling.
- **Hot-user and noisy-tenant isolation.** If one internal team has a bug that loops and sends 100,000 notifications/s, enforce per-tenant rate limits at the Notification API gateway so one misbehaving service cannot starve the rest of the company.
- **Delivery log write scaling.** Partition `notification_deliveries` by `user_id` (for fast in-app inbox queries) or a time-bucketed key `(user_id, YYYY-MM)` so power users do not create unbounded wide partitions. Stream raw delivery events to Kafka -> ClickHouse/BigQuery for company-wide funnel analytics (sent -> delivered -> clicked) without running heavy scans on the operational store.
- **Scheduled and quiet-hours store scaling.** A single Redis sorted set holding millions of deferred notifications becomes a hot key and risks memory exhaustion. Instead, shard scheduled jobs into **minute-level time buckets** (for example, `bucket = floor(deliver_at / 60)` with a hash suffix `0..N` in DynamoDB or Cassandra). A small fleet of **Scheduler Pollers** claims the current minute's buckets using lightweight leases, reads due jobs in batches, and re-publishes them into the normal priority queues.
- **Observability and delivery SLIs.** Because notifications cross asynchronous queues and external third-party networks, failures can easily go silent unless instrumented end-to-end. Propagate `notification_id` as a correlation field across API logs, Kafka headers, worker spans, and provider webhook callbacks using <Term id="distributed-tracing">distributed tracing</Term>. Track four golden metrics per `(channel, priority, provider)`: (1) end-to-end delivery latency at p50/p99 (from `POST /notifications` to provider `DELIVERED` webhook), (2) queue consumer lag in seconds, (3) provider 4xx/5xx error and bounce rates, and (4) DLQ inflow rate. Set aggressive pages on P0 lag exceeding 10 seconds while keeping P2 lag alerts looser.
- **Multi-region resilience.** Deploy <Term id="horizontal-scaling">horizontally scaled</Term> API servers, queues, and channel workers across at least two availability zones (and multiple regions for global scale). Replicate user preferences asynchronously across regions (<Term id="eventual-consistency">eventual consistency</Term> of a few hundred milliseconds is fine for preferences), and keep vendor credentials active in every region so regional failover requires zero manual intervention.

## Trade-offs

| Decision             | Option A                                        | Option B                                                    | When to pick which                                                                                                              |
| -------------------- | ----------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Queue topology       | Single shared queue with priority tags          | Separate queues & worker pools per `(channel, priority)`    | Always pick separate queues/pools when mixing P0 OTPs with P2 bulk campaigns to eliminate head-of-line blocking                 |
| Delivery guarantee   | At-most-once (fire and forget)                  | At-least-once + idempotent dedup                            | Pick at-least-once + dedup for almost all notifications; reserve at-most-once only for ultra-high-volume ephemeral live tickers |
| Fan-out architecture | Upstream service loops over users and calls API | Platform accepts campaign/topic job and fans out internally | Internal fan-out gives centralized throttling, preference filtering, and back pressure                                          |
| Provider strategy    | Single vendor per channel                       | Multi-vendor router with circuit breaker                    | Single vendor is fine for early stage; multi-vendor is essential once SMS/email outages directly block logins or revenue        |
| Delivery log store   | Relational SQL (PostgreSQL)                     | Wide-column NoSQL (Cassandra / DynamoDB) + S3 archive       | SQL works up to a few million/day; wide-column + TTL scales effortlessly past 50M+/day                                          |

## Interview tips

- **Lead with priority isolation.** Separating P0 transactional traffic from P2 bulk marketing across queues, worker pools, and vendor quotas is the single highest-signal architectural point in this question.
- **Respect the external boundary.** Emphasize that you do not control APNs, FCM, or cellular SMS carriers—so asynchronous queues, TTL expiry (`expires_at`), error classification (4xx permanent vs 429/5xx transient), circuit breakers, and DLQs are mandatory.
- **Connect preferences and cost.** Pointing out that central deduplication and opt-out filtering before dispatch saves real SMS dollars and prevents spam complaints shows product awareness.
- **Mention observability.** Call out <Term id="distributed-tracing">distributed tracing</Term> (`notification_id` propagated from API -> queue -> worker -> webhook) and key SLIs: P0 end-to-end p99 latency, queue lag per priority tier, provider error rate, and DLQ inflow rate.

**Common mistakes:**

- Calling Twilio, SendGrid, or APNs synchronously inside the `POST /notifications` HTTP handler—any vendor slowdown cascades directly into upstream timeouts.
- Putting OTPs and marketing campaigns in the same queue.
- Retrying permanent errors (like `410 Unregistered` device tokens) forever, which clogs queues and can get your sender account throttled by Apple/Google.
- Forgetting `expires_at` on time-sensitive alerts, causing users to receive expired 2FA codes 20 minutes after an outage clears.
- Ignoring quiet-hours thundering herds at 08:00:00 local time.

## Common follow-up questions

### How do you ensure a user does not receive an expired 2FA code after a 15-minute SMS outage?

<FollowUpProbe>

Attach an explicit `expires_at` timestamp (for example, `created_at + 5 minutes`) to every time-sensitive notification. Workers check `now > expires_at` immediately before calling the external provider and again before replaying anything from a retry queue or DLQ. Expired messages are dropped and logged as `EXPIRED` rather than sent late.

</FollowUpProbe>

### How do you support an in-app notification bell with unread counts and "mark all as read"?

<FollowUpProbe>

Treat `in_app` as another channel consumer that writes rendered items into a user-partitioned inbox store (`user_id`, `created_at DESC`, `read_at`) and increments an `unread_count` counter in Redis (or pushes a live update over WebSocket/SSE if the user is online). For "mark all as read", store a per-user `last_read_all_at` watermark timestamp instead of updating thousands of old rows; any item older than the watermark renders as read automatically.

</FollowUpProbe>

### How do you handle millions of quiet-hours messages waking up at 8:00 AM in New York?

<FollowUpProbe>

Spread the wake-up load with deterministic or random **jitter**—for example, scheduling each deferred message at `08:00 + hash(user_id) % 15 minutes`—and feed deferred P1/P2 messages back through the same paced bulk queues with back pressure rather than dumping them straight into workers at 08:00:00.

</FollowUpProbe>

### What if a user has 5 devices (phone, tablet, laptop) and you send a push notification?

<FollowUpProbe>

The enrichment step resolves `user_id` to all active tokens in `user_devices` (filtered by `is_active = TRUE` and `last_seen_at` within the last 90 days) and fans out one delivery job per active device token. When APNs or FCM returns a permanent unregistered-token error for an old phone, the worker deactivates that token asynchronously so future pushes skip it.

</FollowUpProbe>

### How do you prevent a buggy internal microservice from spamming all users?

<FollowUpProbe>

Enforce defense-in-depth limits: (1) authenticate every caller with a service identity and apply per-tenant rate limits at the Notification API, (2) enforce per-user frequency caps per category/channel in Redis inside the pipeline, and (3) require explicit approval and canary rollout (send to 1% of the audience first and check opt-out/error rates) for bulk campaigns above a threshold size.

</FollowUpProbe>

### How do you optimize SMS costs and deliverability across international carriers?

<FollowUpProbe>

SMS pricing and delivery reliability vary dramatically by country and carrier—a message that costs $0.007 in the US can cost $0.10+ in parts of Europe or Asia, and one vendor may suffer carrier filtering in a specific country while another delivers cleanly. Maintain a **routing table** keyed by `(country_code, priority)` that weights multiple SMS aggregators by recent delivery-receipt success rate and cost per message. For non-urgent notifications, prefer free mobile push first and fall back to SMS only if the user has no active push token or fails to acknowledge a critical alert within a deadline.

</FollowUpProbe>

## Go deeper

- [Apple Developer Documentation, APNs Overview](https://developer.apple.com/documentation/usernotifications/setting_up_a_remote_notification_server): how Apple Push Notification service manages HTTP/2 connections, device tokens, and error codes.
- [Firebase Cloud Messaging (FCM) Architecture](https://firebase.google.com/docs/cloud-messaging/fcm-architecture): end-to-end architecture for Android and cross-platform push delivery.
- [AWS Builders' Library, Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/): why exponential backoff with jitter prevents retry storms against degraded downstream providers.
- [System Design Primer, Asynchronism and Message Queues](https://github.com/donnemartin/system-design-primer#asynchronism): foundational patterns for decoupling request intake from background workers.

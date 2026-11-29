---
slug: notification-system
title: Design a notification system
section: case-studies
readFirst:
  - queues-and-back-pressure
  - pub-sub-and-event-streaming
  - handling-failure
sources:
  - id: wiki-push
    title: Wikipedia, Push technology
    url: https://en.wikipedia.org/wiki/Push_technology
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-notification
    title: Wikipedia, Notification system
    url: https://en.wikipedia.org/wiki/Notification_system
    license: CC BY-SA 4.0
    use: reworded
  - id: apns-docs
    title: Apple Developer Documentation, Sending notification requests to APNs
    url: https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns
    license: Docs, cited
    use: reworded
  - id: fcm-docs
    title: Firebase Documentation, About FCM messages
    url: https://firebase.google.com/docs/cloud-messaging/concept-options
    license: Docs, cited
    use: reworded
quiz:
  - prompt: Why is a notification system usually built around queues rather than direct calls to providers?
    options:
      - Queues make each message arrive faster
      - Providers are slow and rate-limited, so work is buffered and retried
      - Queues encrypt each message in transit
      - Providers require a queue to accept traffic
    correct: 1
    explanation: A provider call can take hundreds of milliseconds and fail; a queue lets the producer return at once and gives each channel an independent, retryable pipeline.
  - prompt: A user has push enabled but has muted the "marketing" category and set quiet hours at night. Which component decides not to send?
    options:
      - The provider
      - The preference service, which resolves channel, category, and quiet hours before the message reaches a worker
      - The device token store
      - The analytics warehouse
    correct: 1
    explanation: Preferences are a policy decision made before fan-out, so muted messages never occupy provider throughput or retry budget.
  - prompt: The system handles 50M daily users at 20 notifications a day. Roughly what is the average send rate?
    options:
      - About 120 messages a second
      - About 1,200 messages a second
      - About 11,600 messages a second
      - About 116,000 messages a second
    correct: 2
    explanation: 50M × 20 = 1 billion a day; dividing by 86,400 seconds gives about 11,600 a second, and peaks run about 3× that.
  - prompt: What does an idempotency key on a notification request prevent?
    options:
      - Slow delivery
      - The same notification being sent twice when the producer retries
      - Messages being encrypted
      - Devices registering twice
    correct: 1
    explanation: A network timeout makes a producer retry; deduplicating on a key the producer chooses means the recipient still sees one message.
  - prompt: A marketing campaign must reach 10 million users at once. Why not write 10 million notification rows before sending?
    options:
      - It is cheaper to store nothing at all
      - The write burst would spike the database and queue, so workers page through recipients
      - Rows cannot hold ten million values each
      - Providers reject pre-written batches outright
    correct: 1
    explanation: A broadcast is a stream over a segment, not a materialised row per user; paging keeps the write rate and queue depth bounded.
  - prompt: Why send to a dead-letter queue after repeated retries fail?
    options:
      - To retry the same message until it succeeds
      - To set a poison message aside so its partition keeps flowing
      - To delete the message and free its partition
      - To route the message to a faster provider
    correct: 1
    explanation: Retries handle transient errors; after a bounded number the message moves aside so healthy traffic keeps flowing and the failure can be examined.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import NotificationFlow from '#lib/diagrams/NotificationFlow.svelte';
</script>

A notification system decides what to tell a user, over which channel, and delivers it reliably enough that a missed message is an exception. It touches queues, fan-out, third-party providers, retries, user preferences, and deduplication all at once, which is why it is a favourite interview case study. This walk-through follows the four steps from [How to approach a design interview](/modules/approach-a-design-interview).

## What it is

The problem: a product has something to tell a user, such as "your ride is here", "someone liked your post", or "your card was charged twice", and it must reach them even when they are not looking at the app. There are several channels: a **push notification** to a phone, an email, an SMS, or an in-app banner. Each has its own provider, its own latency, and its own failure modes. <Src id="wiki-push" /> <Src id="wiki-notification" />

The interesting parts are not the send itself but: how to route to the right channel without spamming someone on four of them, how to retry a provider that is down without duplicating a message, and how to absorb a broadcast to millions of users without melting the database.

## Requirements

**Step 1 is to pin down scope before drawing anything.** Ask the interviewer, then state what you will assume.

Functional requirements:

- A producer (an order service, a social service, a marketing tool) can request a notification to one user or a segment.
- Supported channels: mobile push (iOS and Android), email, SMS, and in-app.
- Users can control preferences per channel and per category, and set quiet hours.
- The system deduplicates and retries, and tracks each delivery's status.
- Optional: templates with variables, scheduling, and per-user frequency caps.

Non-functional requirements:

- **High throughput.** A service can burst: a marketing campaign is millions of messages in minutes.
- **Reliable delivery of important messages.** "Your payment failed" must not be silently dropped; <Term id="at-least-once-delivery">at-least-once delivery</Term> with deduplication is the right target.
- **Low latency for transactional messages.** "Your driver is 2 minutes away" should arrive in under a few seconds.
- **Providers are external and rate-limited.** The design must respect their limits and survive their outages.
- **Preferences are honoured always**, because a notification sent against a user's wishes is worse than none.

Out of scope for now: the analytics dashboard and the message-content moderation pipeline.

## Capacity estimates

Show the arithmetic; the numbers drive the design. See [Back-of-the-envelope numbers](/modules/back-of-the-envelope) for the method.

- **Users.** 50 million daily active users.
- **Volume.** 20 notifications per user per day = **1 billion notifications a day**. 1,000,000,000 ÷ 86,400 s ≈ **11,600 a second** on average, with peaks of about 3× ≈ **35,000 a second**.
- **Bursts.** A campaign to 10 million users sent over 10 minutes is another **16,700 a second** on top of the steady rate. Bursts, not the average, size the queues and worker pools.
- **Storage.** A notification record of about 300 bytes, plus an average of 1.3 delivery attempts as some retry, is about 400 bytes. 1 billion × 400 B ≈ **400 GB a day**. Keeping 30 days hot is **12 TB**; everything older moves to object storage.
- **Preferences and tokens.** 50 million users × a few kilobytes of preferences and 2 device tokens each is a few hundred gigabytes, easily handled by a relational database or a key-value store.
- **Provider throughput.** Email through a service like SES is cheap and high-limit. Push is near-free but rate-limited per app. SMS is the scarce one, often a few hundred a second per vendor and metered in cost, so SMS must be reserved for messages that truly need it.
- **Queue capacity.** At 35,000/s peak and a 60-second tolerable backlog, a channel queue holds about **2 million messages**, small enough for any standard broker.

The numbers say the system is throughput-bound and provider-bound, not storage-bound. That is why the whole design centres on queues and per-channel workers.

## API

**Request a notification** (called by internal services)

```http
POST /v1/notifications
Idempotency-Key: order-9f2c-failed
Content-Type: application/json

{ "to": { "user_id": 8842 },
  "category": "payments",
  "template_id": "payment_failed",
  "data": { "amount": "42.00", "currency": "USD" },
  "channels": ["push", "email"],
  "priority": "high" }
```

```http
202 Accepted
{ "notification_id": "ntf_01H...", "status": "queued" }
```

`channels` is a request, not a command: the preference service may drop one. `priority` selects a faster queue for transactional messages. The `Idempotency-Key` makes producer retries safe.

**Broadcast to a segment**

```http
POST /v1/campaigns
{ "segment_id": "us-inactive-30d", "template_id": "winback_v3",
  "schedule_at": "2026-11-30T17:00:00Z", "category": "marketing" }
```

**Manage preferences and devices**

```http
PUT /v1/users/8842/preferences
{ "channel": "push", "category": "marketing", "enabled": false }
{ "quiet_hours": { "start": "22:00", "end": "07:00", "timezone": "Asia/Taipei" } }

POST /v1/devices
{ "user_id": 8842, "token": "fcm:...", "platform": "android" }
```

**Read status**

```http
GET /v1/notifications/ntf_01H...
200 OK
{ "status": "delivered",
  "deliveries": [
    { "channel": "push", "status": "delivered", "attempts": 1 },
    { "channel": "email", "status": "bounced", "attempts": 1 } ] }
```

## Data model

Three tables carry the durable state: the notification, one row per channel attempt, and the user's preferences and devices.

```sql
CREATE TABLE notifications (
  id            VARCHAR(26) PRIMARY KEY,
  user_id       BIGINT      NOT NULL,
  category      TEXT        NOT NULL,
  template_id   TEXT        NOT NULL,
  priority      SMALLINT    NOT NULL DEFAULT 0,
  dedupe_key    TEXT,                    -- producer's idempotency key
  created_at    TIMESTAMP   NOT NULL,
  UNIQUE (user_id, dedupe_key)           -- NULL dedupe keys never collide
);

CREATE TABLE deliveries (
  id              BIGINT      PRIMARY KEY,
  notification_id VARCHAR(26) NOT NULL REFERENCES notifications(id),
  channel         TEXT        NOT NULL,  -- push / email / sms / inapp
  provider        TEXT,                  -- apns / fcm / ses / twilio
  status          TEXT        NOT NULL,  -- queued / sent / delivered / failed / bounced
  attempts        INT         NOT NULL DEFAULT 0,
  last_error      TEXT,
  updated_at      TIMESTAMP   NOT NULL
);
CREATE INDEX deliveries_status ON deliveries (status, updated_at);

CREATE TABLE preferences (
  user_id    BIGINT    NOT NULL,
  channel    TEXT      NOT NULL,
  category   TEXT      NOT NULL,
  enabled    BOOLEAN   NOT NULL,
  quiet_start TIME,
  quiet_end   TIME,
  timezone    TEXT,
  PRIMARY KEY (user_id, channel, category)
);
```

The unique `(user_id, dedupe_key)` constraint is what makes retries safe at the database level, not just in application logic. `deliveries` is the source of truth for status and the input to retry jobs, which query by `status` and `updated_at`.

## High-level design

**Step 2, draw the boxes.** The architecture is a chain of stages, each one a queue with workers in front of the next: ingest, resolve preferences, fan out per channel, and call providers. <Src id="apns-docs" />

<NotificationFlow />

The send path:

1. A producer calls `POST /v1/notifications`. The ingest service validates it, checks the dedupe key, writes a `notifications` row, and returns `202` immediately.
2. The notification id goes onto a routing queue.
3. The **preference service** loads the user's settings, drops channels they disabled or that fall in quiet hours (unless the message is marked urgent), applies frequency caps, and writes one `deliveries` row per surviving channel.
4. Each delivery goes onto its channel's queue: `push-queue`, `email-queue`, `sms-queue`.
5. A per-channel **worker** renders the template, calls the provider (APNs for iOS, FCM for Android, SES for email, Twilio for SMS), and records the result.
6. The provider's delivery receipt arrives later at a callback endpoint and updates `deliveries.status`.

The broadcast path differs only at the front: a campaign enqueues a [batch job](/modules/batch-and-stream-processing) that pages through the segment in chunks and produces one notification job per user, so the write rate and queue depth stay bounded.

## How it works

**Step 3, the core components.** Four ideas hold this design together.

*Every stage is a queue.* Providers are slow (tens to hundreds of milliseconds), rate-limited, and occasionally down. Calling them from the request path would make the producer wait and would tie its success to a third party. Putting a [queue](/modules/queues-and-back-pressure) between each stage gives independently scaled, retryable, back-pressured boundaries. The cost is that delivery becomes asynchronous and at-least-once, which the next idea handles.

*Deliver at least once, deduplicate everywhere.* A message can be lost if a worker crashes between calling a provider and recording success, so workers may retry a send that already happened. Producers therefore send an idempotency key, and the notification is deduplicated at ingest; within a worker, a retry of the same `delivery` row reuses the same provider request id where the provider supports it. The user sees one message even though the system may have tried twice.

*Preferences are policy, applied before fan-out.* Resolving preferences early means a muted message never consumes provider throughput, never enters a retry queue, and never risks a spam complaint. It is the cheapest place to drop work.

*Fan-out on write, bounded.* A notification addressed to one user is straightforward. A broadcast is [fanned out on write](/modules/pub-sub-and-event-streaming), but lazily: one campaign row, then a paging job, then per-user jobs. Materialising millions of rows up front would spike the database and queue in a single step.

**Step 4, scale.** Scale each stage on its own signal: ingest on request rate, preference workers on queue depth, channel workers on provider quota, and the status store on write throughput. The bottlenecks section goes through the failure cases.

## Deep dives

### 1. Retries, backoff, and provider outages

Provider calls fail in three flavours: a transient error (a 503, a timeout), a permanent error (an invalid device token, a hard email bounce), and a rate-limit rejection (a 429). Each needs a different response.

*Transient.* Retry with <Term id="exponential-backoff">exponential backoff</Term> and <Term id="jitter">jitter</Term>, so a burst of failures does not become a synchronised retry storm. Cap the attempts at, say, five over a few minutes. <Src id="fcm-docs" />

*Permanent.* Do not retry. A dead device token should be deleted, and a hard bounce should mark the address invalid so future sends skip it. Retrying a permanent error only burns quota.

*Rate limit.* Honour the provider's `Retry-After` and apply a [token bucket](/modules/rate-limiting) per provider so workers never exceed the quota in the first place.

*Outages.* Wrap the provider in a <Term id="circuit-breaker">circuit breaker</Term>: after a run of failures, stop calling it for a cooldown period and let queued messages accumulate or fail fast, the standard [failure-handling](/modules/handling-failure) toolkit. When the circuit is open, the system can fail over to a secondary provider if one exists, or hold messages for the primary to recover.

*Poison messages.* After the retry budget is spent, move the message to a <Term id="dead-letter-queue">dead-letter queue</Term> rather than retrying forever. That keeps one broken message from blocking a partition, and leaves it available for inspection and replay once the bug is fixed.

### 2. Broadcast fan-out without a thundering herd

A campaign to 10 million users is the hardest load pattern, because it arrives at once and targets a segment that spans many database rows. Millions of sends landing in the same instant is a <Term id="thundering-herd">thundering herd</Term>: many workers waking together and stampeding the same database and the same provider, so the fixes below all work by spreading the load out in time.

*Page the segment.* The campaign job reads recipients in pages of, say, 10,000 using a cursor, and for each page produces per-user notification jobs. The database sees a steady read rate, and the queue grows in controlled steps rather than one cliff.

*Throttle to provider quota.* Each channel queue has a consumer rate limit matching the provider's limit. If the queue grows faster than workers can drain it, that is expected during a campaign; the backlog is bounded by the campaign size and drains over minutes.

*Shard the queues.* Partition channel queues by user id so a hot partition, such as a very large segment, spreads across workers. Each partition is read by its own <Term id="consumer-group">consumer group</Term>, so one slow consumer does not stall the rest.

*Protect transactional traffic.* Marketing and transactional share providers but not queues. Give transactional messages a separate high-priority queue and a reserved share of provider quota, so a campaign can never delay "your ride is here".

*Respect the recipient.* Apply per-user frequency caps and quiet hours during resolution, and stagger sends across the user's timezone, so a global campaign does not fire at 3 a.m. local time.

### 3. Preferences, quiet hours, and deduplication

*Preference resolution.* A user may have no explicit preference, a channel-level one, and a category-level one; the most specific wins, with a product-defined default. Quiet hours require the user's timezone and are checked at send time, not at enqueue time, so a scheduled campaign respects the recipient's clock.

*Overrides.* Some categories bypass quiet hours and mutes, such as security alerts and payment failures. This must be an explicit, small allowlist, not a property of the category, or users lose the ability to silence a noisy sender.

*Deduplication.* Two kinds matter. Producer retries are deduplicated by the idempotency key at ingest. Content duplicates, such as two "someone liked your post" events for the same like, are deduplicated by a key built from the event, such as `(user, type, target_id, 5-minute window)`. Without the second, a busy social feed floods each user with near-identical pushes.

*A "too many" guard.* A per-user counter in Redis enforces frequency caps, such as at most five marketing pushes a day. The counter increments at send time and resets on a TTL, so it is cheap to check and cannot be bypassed by parallel workers.

## Bottlenecks and scaling

- **Provider rate limits.** The hard ceiling is not your servers but the provider's quota. Run one token bucket per provider, keep a reserved slice for transactional traffic, and consider a second vendor for the channel that matters most so a quota exhaustion or outage can fail over.
- **Queue backlog during a campaign.** Backlog is expected; the risk is letting it grow unbounded and delaying later messages. Bound each queue, shed or defer low-priority messages when it is full, and never let marketing crowd out transactional.
- **Database write throughput.** 1 billion notification rows plus about 1.3 billion delivery rows a day is roughly 26,600 inserts a second on average (2.3 billion ÷ 86,400), and several times that at peak. Partition both tables by time, write through a queue so ingest is not blocked on the database, and move old partitions to object storage.
- **Status updates.** Every provider receipt is an update to a `deliveries` row, which is a random write. Batch updates in a short window and keep only recent status hot; older status is for analytics, not for the user.
- **Device token churn.** Tokens expire and change. On every permanent push error, delete the token; periodically re-validate. A stale token set wastes quota and produces silent failures.
- **Availability.** Because every stage is a queue, each can fail and recover independently. The ingest path should stay up to accept work even when providers are down; the backlog drains when they return.

## Trade-offs

| | Single channel pipeline | Per-channel pipelines |
| --- | --- | --- |
| Simplicity | One code path | More queues and workers |
| Failure isolation | A push outage delays email | Each channel fails alone |
| Provider limits | Shared quota logic | Tuned per provider |
| Scaling | Coupled | Independent |

- **Fan-out on write versus on read.** Writing one row per recipient makes status trivial but spikes the database for a broadcast. A paged campaign job is lazier and smoother, at the cost of status being tracked per user job rather than in one place.
- **At-least-once versus exactly-once.** True exactly-once across an external provider is not achievable, so the design chooses at-least-once plus deduplication, which is enough to avoid visible duplicates.
- **Push versus in-app.** Push is cheap and immediate but easy to abuse; in-app is free and includes no provider but only shows when the app is open. Many products send both and deduplicate the in-app copy against the push.

## Interview tips

- State the target early: at-least-once delivery with deduplication, never exactly-once.
- Draw the per-channel queues; the interviewer is looking for failure isolation, not one giant queue.
- Mention preference resolution before fan-out as the cheapest place to drop work.
- Bring up provider rate limits and the reserved quota for transactional traffic; that is the production detail that separates a design from a sketch.
- Name dead-letter queues and invalid-token cleanup before you are asked.

**Common mistakes:**

- Calling providers synchronously from the producer's request, tying producer latency and success to a third party.
- Treating a broadcast as millions of inserts before sending, which spikes the database at exactly the wrong moment.
- Retrying permanent errors such as a bad token, wasting quota and never succeeding.
- Ignoring quiet hours or preferences, which is the fastest way to get a user to disable notifications entirely.

## Common follow-up questions

### How would you guarantee an urgent message is not delayed by a marketing campaign?

Separate queues by priority and give transactional traffic a reserved share of provider quota, enforced by its own token bucket. The marketing queue can back up arbitrarily without touching the transactional one.

### What happens if the email provider is down for an hour?

Email deliveries accumulate in the queue, their retries back off, and the circuit breaker stops hammering the provider. When it recovers, the backlog drains. If email is critical, a secondary provider can take over, deduplicated by the same delivery id.

### How do you stop sending to users who uninstalled the app?

Every permanent push error, such as FCM's `UNREGISTERED`, deletes that token. When no valid tokens remain, the user has no push channel until the app registers again, so pushes for that user are dropped at resolution. In-app and email continue.

### How do you schedule a notification for the recipient's local 9 a.m.?

Store `schedule_at` in UTC plus the user's timezone, and let the scheduler convert to the user's local time when it fires. Better, store the intended local time and compute the UTC instant per user, so a daylight-saving change does not shift everyone's morning.

### Would you use one queue or many?

Many, split by channel and priority, and partitioned by user id inside each. One queue couples every channel's throughput and failure together; many queues isolate a push outage from email and let each drain at its provider's pace.

## Go deeper

- [Apple Developer, Sending notification requests to APNs](https://developer.apple.com/documentation/usernotifications/sending-notification-requests-to-apns): request format, per-device tokens, and the response status codes that drive retry logic.
- [Firebase, About FCM messages](https://firebase.google.com/docs/cloud-messaging/concept-options): message types, targeting, and delivery behaviour on Android.
- [AWS Builders' Library, Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/): why jitter is essential once many workers retry in parallel.
- [Wikipedia, Push technology](https://en.wikipedia.org/wiki/Push_technology): the broader model of server-initiated delivery that notifications rely on.

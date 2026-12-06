---
slug: chat-system
title: Design a chat system
section: case-studies
upgraded: true
socratic: true
readFirst:
  - real-time
  - unique-id-generation
  - queues-and-back-pressure
  - storage-engines
sources:
  - id: mdn-websocket
    title: MDN Web Docs, The WebSocket API
    url: https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API
    license: CC BY-SA 2.5
    use: reworded
  - id: wiki-instant-messaging
    title: Wikipedia, Instant messaging
    url: https://en.wikipedia.org/wiki/Instant_messaging
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-snowflake-id
    title: Wikipedia, Snowflake ID
    url: https://en.wikipedia.org/wiki/Snowflake_ID
    license: CC BY-SA 4.0
    use: reworded
  - id: primer-realtime
    title: The System Design Primer, Asynchronism and real-time systems
    url: https://github.com/donnemartin/system-design-primer
    license: CC BY 4.0
    use: reworded
quiz:
  - prompt: Why is WebSocket preferred over HTTP short polling for an interactive chat system?
    options:
      - WebSockets keep a persistent, full-duplex TCP connection open so the server can push messages immediately without repeated HTTP header overhead
      - HTTP cannot carry UTF-8 text payloads
      - WebSockets automatically encrypt traffic without TLS
      - Short polling cannot pass through load balancers
    correct: 0
    explanation: Persistent full-duplex connections deliver messages in tens of milliseconds without millions of empty polling requests wasting CPU and bandwidth.
  - prompt: Why do chat systems separate stateful WebSocket gateways from stateless chat application services?
    options:
      - So connection management can be scaled and drained independently while business logic remains stateless and easy to deploy
      - Because WebSocket gateways cannot run on Linux
      - Because stateless services cannot talk to databases
      - To avoid using a load balancer
    correct: 0
    explanation: Keeping socket state isolated in a thin gateway tier lets you roll out chat logic freely and route messages to whichever gateway owns a recipient's socket.
  - prompt: Why is the sender's device clock unreliable for ordering messages in a chat channel?
    options:
      - Client clocks drift, can be skewed by minutes or hours, or can be manually altered, causing messages to jump backwards in history
      - Mobile phones do not have system clocks
      - Timestamps cannot be stored in wide-column databases
      - Client clocks only measure whole seconds
    correct: 0
    explanation: Server-assigned IDs (such as Snowflake IDs or per-channel monotonic sequences) give every participant a consistent, deterministic order.
  - prompt: Why do wide-column LSM-tree stores (like Cassandra or ScyllaDB) fit chat message history well?
    options:
      - Chat workloads are write-heavy and append-only, and queries always read recent slices of a single channel partition sorted by message_id
      - LSM-trees never use disk space
      - Wide-column stores support multi-table SQL joins across billions of rows
      - They eliminate the need for partitioning keys
    correct: 0
    explanation: Partitioning by channel_id and clustering by message_id turns both message inserts and paginated history fetches into fast sequential operations.
  - prompt: How does a chat system scale a 10,000-member channel compared with a 5-person group chat?
    options:
      - Store one copy of each message in the channel's timeline and deliver live updates via pub/sub to online subscribers, rather than writing 10,000 per-user inbox copies
      - Write 10,000 separate database rows synchronously before acknowledging the sender
      - Switch the large channel to HTTP short polling every 100 ms
      - Disable message persistence for large channels
    correct: 0
    explanation: Channel-centric storage avoids massive write amplification while letting clients pull history on demand using their last-read cursor.
  - prompt: Why does a presence service use periodic heartbeats with a TTL instead of relying solely on TCP disconnect events?
    options:
      - Mobile connections frequently die silently (tunnels, dead batteries, airplane mode) without sending a clean TCP FIN packet
      - TCP does not have a close handshake
      - Heartbeats compress chat messages by 50%
      - Presence keys cannot be stored in Redis without a TTL
    correct: 0
    explanation: A short TTL refreshed by periodic client heartbeats ensures abruptly vanished devices automatically flip to offline once the lease expires.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import ChatDeliveryFlow from '#lib/diagrams/ChatDeliveryFlow.svelte';
</script>

A real-time chat system lets people exchange messages with sub-second latency across phones, laptops, and flaky mobile networks. Unlike a read-heavy URL shortener or news feed, chat is **stateful, bidirectional, and write-heavy** — millions of clients hold open connections simultaneously, every message must be durably stored and ordered consistently across devices, and offline users must catch up seamlessly when they return. <Src id="wiki-instant-messaging" />

## What it is

At its core, a chat system (such as WhatsApp, Slack, or Discord) routes messages from a sender to one or more recipients in real time while preserving a durable, ordered conversation history. <Src id="wiki-instant-messaging" /> In an interview, "design a chat system" is deliberately broad: WhatsApp focuses on 1:1 messaging and small groups with strong mobile offline support, whereas Slack and Discord center on workspaces and channels that can hold tens of thousands of members.

Clarifying which flavor you are building is the first five minutes of the interview. Even so, the underlying architecture shares the same core challenges: holding millions of persistent <Term id="websocket">WebSocket</Term> connections, routing messages to whichever server owns a recipient's socket, guaranteeing consistent message ordering without a global bottleneck, scaling group fan-out, and tracking online presence without flooding the backend with heartbeat traffic.

## Requirements

Pin down the exact scope before drawing boxes. Here we design a general-purpose messaging system supporting 1:1 chats, small groups (up to ~500 members), and an extension path to large channels.

Functional requirements:

- **1:1 and group messaging**: users send text messages (and media attachments) to individual recipients or group channels.
- **Real-time delivery**: online recipients receive messages with low latency; offline recipients receive push notifications and sync missed messages upon reconnecting.
- **Persistent history**: users can scroll back through conversation history across multiple devices (phone, web, desktop).
- **Online presence**: users see whether contacts are online or when they were last active.
- **Delivery guarantees**: at-least-once delivery with client-side deduplication so no message is silently lost and retries never create duplicates.

Non-functional requirements:

- **Low latency**: under 200 ms end-to-end delivery for online users in the same region.
- **High availability**: messaging should stay up during single-node or single-zone failures; losing real-time presence temporarily is acceptable, losing messages is not.
- **Strict per-channel ordering**: every participant in a channel sees messages in the exact same order.
- **High durability**: once the sender sees a "sent" acknowledgement, the message must survive server crashes.

Out of scope for the core design (covered in follow-up questions): voice/video calling, end-to-end encryption key exchange, and full-text search across message history.

## Capacity estimates

Start with concrete traffic assumptions so the numbers guide your storage engine, gateway fleet size, and caching strategy. Suppose we have **50 million daily active users (DAU)**, each sending an average of **40 messages per day**, with an average message payload (text plus metadata) of **200 bytes**.

<Checkpoint
	prompt="Estimate first: 50 million DAU × 40 messages/day = 2 billion messages/day. At 200 bytes per message, roughly how many GB of new message data arrive every day?"
	answer={400}
	unit="GB"
	tolerance={0.2}
	nudge="Multiply 2 billion (2 × 10^9) by 200 bytes: 2 × 200 = 400 billion bytes. How many GB is 400 billion bytes?"
	explanation="2B × 200 B = 400 billion bytes ≈ 400 GB/day, or ~146 TB/year before replication — immediately telling us a single database node will not hold years of history."
/>

- **Message throughput (QPS).** 2 billion messages/day ÷ 86,400 seconds/day ≈ **23,000 messages/second** on average. Assuming a 3×–5× peak-to-average ratio (evening hours or New Year's Eve), plan for **~100,000 writes/second** at peak.
- **Storage.** 2 billion messages/day × 200 B ≈ **400 GB/day**, or **~146 TB/year** raw. With a <Term id="replication">replication</Term> factor of 3 and index overhead, that is roughly **450–500 TB/year** — firmly in sharded distributed storage territory. Media attachments (images, voice notes, videos) go to <Term id="object-storage">object storage</Term> behind a <Term id="cdn">CDN</Term>, not the message database.
- **Concurrent connections.** Suppose 20% of DAU are connected simultaneously during peak hours: **10 million concurrent WebSocket connections**. A well-tuned Linux server running an event-driven gateway (Go, Rust, Erlang, or Netty) can comfortably hold **50,000–100,000 open connections** (each socket consumes ~10–30 KB of kernel buffers plus application state, so 100k sockets take ~2–3 GB of RAM). At 50,000 connections per server with headroom for rolling restarts, you need **~200–250 gateway instances**.
- **Bandwidth.** At 100,000 peak messages/s × 200 B, inbound text traffic is only **~20 MB/s** (~160 Mbps) across the entire fleet. Even accounting for group fan-out (say 3× average recipients), raw text bandwidth is modest compared to the cost of maintaining 10 million stateful sockets and writing 100,000 rows/s durably.

These numbers tell a clear story: **chat is write-heavy and connection-heavy**. The architecture must optimize for cheap persistent connections, high-throughput append-only writes, and partitioned range scans for history.

## API

A chat system uses a **hybrid protocol**: a persistent <Term id="websocket">WebSocket</Term> connection for real-time bidirectional events (sending messages, receiving pushes, heartbeats, typing indicators), paired with standard HTTP/REST endpoints for bootstrapping, paginated history sync, channel membership, and media uploads. <Src id="mdn-websocket" />

**1. Establish WebSocket connection**

```http
GET /ws/v1/connect HTTP/1.1
Host: chat.example.com
Upgrade: websocket
Connection: Upgrade
Authorization: Bearer <jwt_token>
```

Once upgraded, the client and server exchange compact JSON or Protobuf frames over the open socket.

**2. Send a message (Client -> Server frame)**

```json
{
  "type": "message.send",
  "client_msg_id": "9f2c8b10-4e3a-4b11-9d2a-1c8e7a003f21",
  "channel_id": "ch_88412",
  "body": "Are we still on for 3pm?",
  "attachment_ids": []
}
```

The `client_msg_id` acts as an <Term id="idempotency-key">idempotency key</Term>: if the mobile network drops right before the acknowledgement arrives and the client retries, the server returns the original `message_id` instead of storing a duplicate.

**3. Server acknowledgement & push delivery (Server -> Client frames)**

```json
{
  "type": "message.ack",
  "client_msg_id": "9f2c8b10-4e3a-4b11-9d2a-1c8e7a003f21",
  "channel_id": "ch_88412",
  "message_id": "7192837465102938112",
  "created_at": "2026-12-06T14:30:01Z"
}
```

```json
{
  "type": "message.deliver",
  "channel_id": "ch_88412",
  "message_id": "7192837465102938112",
  "sender_id": "usr_42",
  "body": "Are we still on for 3pm?",
  "created_at": "2026-12-06T14:30:01Z"
}
```

**4. Cursor-based sync & history (REST)**

```http
GET /api/v1/channels/ch_88412/messages?after=7192837465102938000&limit=50
```

When a client reconnects after being offline, it passes the highest `message_id` it has stored locally (`after=...`) and pulls missed messages forward in batches. When scrolling upward through old history, it passes `before=<oldest_local_id>&limit=50`.

**5. Media upload (REST + pre-signed URL)**

```http
POST /api/v1/media/presign
{ "content_type": "image/jpeg", "size_bytes": 482100 }
```

The client uploads large files directly to <Term id="object-storage">object storage</Term> using a short-lived pre-signed URL, then references the returned `attachment_id` inside the lightweight chat message frame. Never tunnel megabytes of binary media through your WebSocket gateways.

## Data model

Chat data splits cleanly into two distinct access patterns, which usually call for two different storage engines:

1. **Metadata (users, channels, group memberships, device tokens).** Low write volume, relational structure, strong consistency requirements (for example, revoking a removed member's access immediately). A relational database such as PostgreSQL with read replicas and a Redis <Term id="cache">cache</Term> fits well.
2. **Messages (billions of append-only rows, ~500 TB/year).** Extremely high write throughput, almost no updates (only rare edits or tombstones for deletes), and queries that always fetch a contiguous range of messages within a single `channel_id`.

A wide-column <Term id="nosql">NoSQL</Term> store backed by an LSM-tree (such as Apache Cassandra, ScyllaDB, or HBase) is the standard choice for the message store (covered in depth in _Storage engines: B-trees and LSM-trees_). LSM-trees convert random inserts into sequential append-only log writes, sustaining hundreds of thousands of writes per second without B-tree page-split overhead.

```sql
-- Wide-column message table (CQL-style schema)
CREATE TABLE messages (
  channel_id     BIGINT,
  bucket         INT,        -- e.g., YYYYMM or 10-day time bucket to bound partition size
  message_id     BIGINT,     -- time-ordered Snowflake ID or channel sequence
  sender_id      BIGINT,
  client_msg_id  UUID,
  body           TEXT,
  attachments    list<text>,
  created_at     TIMESTAMP,
  PRIMARY KEY ((channel_id, bucket), message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);
```

Notice two deliberate choices in this primary key:

- **Composite partition key `(channel_id, bucket)`.** Partitioning by `channel_id` keeps a channel's messages co-located on the same shard so reading the last 50 messages is a single-partition sequential disk scan. Adding a time `bucket` (for instance, 10-day or monthly buckets) prevents an active multi-year channel from growing into an unbounded multi-gigabyte hot partition that slows down compaction.
- **Clustering key `message_id DESC`.** Rows within each partition are physically sorted newest-first on disk, making `LIMIT 50` history fetches and `message_id > cursor` catch-up queries fast and predictable.

For relational metadata and per-user unread tracking:

```sql
CREATE TABLE channel_members (
  channel_id         BIGINT NOT NULL,
  user_id            BIGINT NOT NULL,
  role               VARCHAR(16) NOT NULL,
  last_read_msg_id   BIGINT DEFAULT 0,
  joined_at          TIMESTAMP NOT NULL,
  PRIMARY KEY (channel_id, user_id)
);

CREATE INDEX idx_user_channels ON channel_members (user_id, channel_id);
```

Storing `last_read_msg_id` per `(channel_id, user_id)` — or keeping it in a fast key-value store synced periodically to disk — lets any device compute unread counts and sync read state across phone, tablet, and desktop.

## High-level design

Separate the system into two planes: a **stateful edge tier** (WebSocket Gateways) that only holds TCP sockets and speaks the framing protocol, and a **stateless application tier** (Chat Service, Presence Service, Push Service) that owns business logic, persistence, and routing. <Src id="primer-realtime" />

<ChatDeliveryFlow />

The key components are:

- **Load Balancer (L4 / L7):** Distributes incoming WebSocket upgrade handshakes across the WebSocket Gateway fleet. Once upgraded, each TCP connection stays pinned to that specific gateway instance.
- **WebSocket Gateways (Stateful):** Terminate TLS, authenticate the JWT on handshake, maintain an in-memory map of `user_id / device_id -> socket`, enforce per-connection rate limits, and forward frames via gRPC to backend services.
- **Session / Presence Registry (Redis Cluster):** Tracks which gateway instance holds each online user's active socket(s), e.g. `session:{user_id} -> { device_1: gw-042, device_2: gw-119 }`, along with a short heartbeat <Term id="ttl">TTL</Term>.
- **Chat Service (Stateless):** Validates channel membership, assigns ordered `message_id`s, persists messages to the Message Store, looks up recipient gateways in the Session Registry, and dispatches live delivery RPCs (or enqueues offline push notifications).
- **Message Store (Cassandra / ScyllaDB):** Durable, horizontally sharded storage for all chat messages, partitioned by `(channel_id, bucket)`.
- **Push Notification Service:** Integrates with Apple Push Notification service (APNs) and Firebase Cloud Messaging (FCM) via a <Term id="message-queue">message queue</Term> so slow external push providers never block the Chat Service.

## How it works

Walking through the full lifecycle of a message shows how every box earns its keep:

1. **Connecting and registering.** Alice opens the app. Her client establishes a TLS-encrypted WebSocket through the <Term id="load-balancer">load balancer</Term> to `WS Gateway A`. The gateway verifies her JWT, registers `user:alice:device_phone -> gw-A` in the Session Registry with a 60-second TTL, and returns a `session.ready` frame. Alice immediately sends her last known cursor per active channel to pull any messages that arrived while she was offline.
2. **Sending a message.** Alice sends a message to Bob with a client-generated UUID (`client_msg_id`). `WS Gateway A` forwards it to a stateless `Chat Service` instance.
3. **Persisting before routing.** `Chat Service` checks that Alice is a member of the channel, checks a short-lived deduplication cache for `client_msg_id`, generates a time-sortable `message_id`, and writes the row to `Message Store` with quorum durability (`LOCAL_QUORUM`). Only after the write commits does `Chat Service` send `message.ack` back to Alice through `WS Gateway A`.
4. **Routing to online recipients.** `Chat Service` queries the Session Registry for Bob. If Bob is connected to `WS Gateway B` (and perhaps also on his laptop via `WS Gateway C`), `Chat Service` sends a delivery RPC to both gateways, which push `message.deliver` down Bob's open WebSockets.
5. **Handling offline recipients.** If the Session Registry has no active entry for Bob (or if `WS Gateway B` reports the socket just closed), `Chat Service` publishes a notification job to the Push Queue. A Push Worker sends a lightweight alert via APNs/FCM. The message itself is already safely stored in `Message Store`, so when Bob taps the notification and reconnects, his client calls `GET /messages?after=last_seen_id` and catches up without losing a single message.

## Deep dives

### 1. Stateful WebSocket gateways, routing & connection draining

HTTP web servers are easy to scale because any instance can serve any request. WebSocket gateways break that assumption: Bob's <Term id="tcp">TCP</Term> socket lives in the kernel memory of `WS Gateway B`, and `WS Gateway A` cannot write bytes to it directly.

<SocraticStep
label="Reason it out first"
prompt="You need to deploy a new version of your WebSocket Gateway fleet across 200 servers holding 10 million active connections. If you simply restart all 200 servers at once, what happens?"
options={[
'All 10 million clients disconnect simultaneously and trigger a massive reconnect + auth + history-sync thundering herd that can knock out your auth service and database',
'TCP automatically migrates the live sockets to the new servers without dropping any clients',
'Nothing happens because WebSockets are stateless'
]}
correct={0}
nudge="A live TCP connection is bound to a specific server process's memory and file descriptors. When 10 million mobile clients lose their socket in the same second, what do all 10 million apps do immediately?"
devilsAdvocate={{
		prompt: 'To avoid a reconnect storm during rolling deploys, how should you drain a gateway holding 50,000 sockets?',
		options: [
			'Stop routing new handshakes to it, send a graceful reconnect hint to a few hundred clients per second with random jitter, and shut down only after sockets drain',
			'Kill the process with SIGKILL so clients notice faster',
			'Keep the old server running forever until every user closes their phone'
		],
		correct: 0,
		note: 'Staggered, jittered connection draining spreads the reconnect wave over minutes so auth, Redis, and the message store stay well within capacity.'
	}}
>

Because WebSocket gateways are stateful, **deployments and autoscaling require graceful connection draining**:

1. Remove the draining gateway from the load balancer's target pool so no new handshakes land on it.
2. Ramp down existing connections at a controlled rate (for example, 500–1,000 sockets/second) by sending an application-level `reconnect` frame with a randomized backoff jitter (e.g., 1–30 seconds).
3. Clients open a fresh WebSocket to a healthy gateway, transfer their session entry in Redis, and close the old socket cleanly — zero message loss and no <Term id="thundering-herd">thundering herd</Term>.

For cross-gateway message routing, there are two common patterns:

- **Direct RPC via Session Registry:** Chat Service looks up `user -> gateway_id` in Redis and calls that gateway over a pooled gRPC connection. Best for 1:1 chats and small groups where you already know the exact recipient list.
- **Internal Pub/Sub (Redis Pub/Sub, NATS, or Kafka):** Each gateway subscribes to a topic for its own `gateway_id` (or for active large `channel_id`s). Direct RPC avoids extra broker hops for 1:1 chats, while <Term id="pub-sub">pub/sub</Term> shines for large channels where one message fans out to dozens of gateways at once.

</SocraticStep>

### 2. Message ordering: Snowflake IDs vs per-channel sequences

Users expect messages in a conversation to appear in the exact same order on Alice's phone, Bob's laptop, and when scrolling back six months later. Client timestamps cannot provide this: phones routinely have clocks skewed by minutes, or users change time zones.

<SocraticStep
label="Reason it out first"
prompt="You want every message in a chat system to have a unique, time-sortable ID. Why shouldn't you use a single auto-incrementing SQL primary key across all channels?"
options={[
'A single global counter becomes a severe write bottleneck and single point of failure at 100,000 messages/second',
'Auto-incrementing integers cannot be sorted',
'SQL databases cannot store 64-bit integers'
]}
correct={0}
nudge="Remember our capacity estimate: 100,000 peak messages per second across millions of channels. What happens when every single write has to lock one central counter row?"
devilsAdvocate={{
		prompt: 'Snowflake IDs solve the global counter bottleneck, but they can have tiny clock-skew differences across servers (1–10 ms) and non-contiguous gaps. When do you actually need strict per-channel monotonic sequence numbers (1, 2, 3...) instead of Snowflake IDs?',
		options: [
			'When clients need to detect missing messages via gap detection (e.g., received seq 41 and 43 -> must fetch 42) or require strict causal total order inside a channel',
			'Never — Snowflake IDs are always strictly contiguous with zero gaps',
			'Only when messages are larger than 1 KB'
		],
		correct: 0,
		note: 'Snowflake IDs are great for globally unique, roughly time-ordered keys; per-channel sequence numbers (assigned by a channel-sharded sequencer) add exact gap detection at the cost of routing writes per channel.'
	}}
>

Two proven strategies handle ordering at scale; see [Unique ID generation](/modules/unique-id-generation):

- **Snowflake IDs (64-bit time-ordered IDs).** Combine a 41-bit millisecond timestamp, a 10-bit worker/datacenter ID, and a 12-bit per-millisecond sequence number. <Src id="wiki-snowflake-id" /> Any Chat Service instance generates IDs locally with zero coordination, producing globally unique, k-sorted IDs that sort cleanly in Cassandra/ScyllaDB. If two messages arrive in the same millisecond on different nodes, their relative order is still deterministic (broken by worker ID) and identical on every device.
- **Per-channel monotonic sequences (1, 2, 3…).** Route all writes for a given `channel_id` through a consistent-hashed sequencer (or a Redis/Raft-backed counter per channel) that stamps `seq_id = prev + 1`. Because sequences are contiguous, clients can immediately detect dropped frames: if Bob receives `seq 105` right after `seq 103`, he knows `seq 104` was lost and triggers a targeted sync.

In practice, many systems use **Snowflake IDs** as the primary `message_id` for simplicity and horizontal write scale, and layer **cursor-based sync** (`GET /messages?after=last_seen_id`) on reconnect and periodic reconciliation to guarantee no gaps are missed.

</SocraticStep>

### 3. 1:1 chats vs small groups vs large channels

Delivering a message to 1 recipient is trivial. Delivering a message to a 50-person team chat is still fast. Delivering a message to a 100,000-member Discord server or announcement channel will destroy a naive design.

<SocraticStep
label="Reason it out first"
prompt="Suppose you store a separate copy of every message in each recipient's personal inbox table (fan-out on write). A user posts one message in a 50,000-member channel. What happens?"
options={[
'One chat message triggers 50,000 database writes, causing massive write amplification, latency spikes, and storage bloat',
'Only 1 database write occurs because the database deduplicates rows automatically',
'The message is delivered faster to offline users'
]}
correct={0}
nudge="Count the rows written for a single message: 1 message × 50,000 members. Now imagine 20 people chatting rapidly in that channel at 50 messages/second."
>

The right storage and delivery pattern depends on group size:

- **Channel-centric storage (always store once per channel).** Even for 1:1 chats, model a DM as a 2-member channel. Every message is written **once** to `messages(channel_id, bucket, message_id)`. Storage never multiplies with group size.
- **Small groups (up to ~500 members) — direct fan-out on delivery.** When Alice posts to a 50-person group, Chat Service fetches the cached member list from Redis, pipelines a batch lookup in the Session Registry to find online members' gateways, and sends one batched RPC per gateway (if 12 members are on `WS Gateway B`, send 1 RPC with 12 target user IDs, not 12 separate RPCs). Offline members get push notifications.
- **Large channels (1,000 to 100,000+ members) — channel pub/sub + pull.** Do not look up 100,000 users in Redis on every message. Instead, when a user opens a large channel, their WebSocket Gateway subscribes to `channel:{id}` on a partitioned pub/sub layer (such as Redis Pub/Sub shards or NATS). When a message is persisted, Chat Service publishes **one** event to `channel:{id}`; each subscribed gateway fans it out in memory to the local sockets viewing that channel. Offline members do not receive push notifications for every message (only `@mentions`) and pull history lazily when they open the channel.

</SocraticStep>

### 4. Presence heartbeats & multi-device sync

Showing a green dot next to online contacts looks simple until you do the math. At 10 million concurrent users, if every client sends a heartbeat every 5 seconds, the presence service absorbs **2 million writes/second** just to say "still here." Worse, if a user has 500 friends, broadcasting every online/offline transition to all 500 friends creates a **100×–500× fan-out storm** whenever someone's subway train enters and exits a tunnel.

Three practical techniques keep presence cheap:

- **Lease-based heartbeats with sensible TTLs.** Clients send a lightweight heartbeat every 20–30 seconds over the existing WebSocket. The gateway refreshes `presence:{user_id}` in Redis with a 60-second <Term id="ttl">TTL</Term>. If a phone dies silently without a TCP `FIN`, the key expires naturally after 60 seconds and the user appears offline.
- **Debounce transitions.** Wait 5–10 seconds after a disconnect before marking a user offline. Brief mobile network switches (Wi-Fi to 5G) reconnect within seconds and never spam contacts with false offline/online flaps.
- **Pull / viewport-scoped subscriptions instead of global fan-out.** Never push presence updates for all 500 friends in the background. Only query or subscribe to presence for contacts **currently visible on screen** (for example, the 15 chats in the inbox list or the active DM header), and cache those statuses for 30 seconds.

For **multi-device sync** (phone + laptop + web logged into the same account), key the Session Registry by `(user_id, device_id)` rather than `user_id` alone. When Alice sends a message from her laptop, Chat Service fans out `message.deliver` to Alice's other active devices (her phone) as well as Bob's devices. Each device maintains its own local `last_synced_msg_id` cursor, while read receipts (`last_read_msg_id`) propagate as lightweight sync events across all of Alice's devices so unread badges clear everywhere simultaneously.

## Bottlenecks and scaling

- **Gateway connection limits & OS tuning.** Each TCP socket consumes a <Term id="file-descriptor">file descriptor</Term> (`ulimit -n`), kernel socket buffers (`rmem`/`wmem`), and ephemeral ports for outbound RPCs. Tune kernel limits (`fs.file-max`, `somaxconn`), use epoll/kqueue event loops, and keep gateway memory per socket lean (~15 KB) by offloading heavy parsing and business logic to stateless backend services.
- **Hot channels and celebrity rooms.** If 50,000 users pile into a single live-event channel, one Cassandra/ScyllaDB partition `(channel_id, bucket)` receives all writes and reads. Mitigate this by shortening the time bucket (e.g., hourly buckets for ultra-active channels), placing a short-TTL Redis read cache in front of the most recent 100 messages per hot channel, and applying per-channel <Term id="rate-limiting">rate limiting</Term> ("slow mode") with <Term id="back-pressure">back pressure</Term>.
- **Reconnect storms after outages.** If an availability zone fails and 2 million users reconnect simultaneously, the auth service, Redis Session Registry, and Message Store can all collapse under the burst. Enforce exponential backoff with full jitter on every client SDK, cache public JWT verification keys locally on gateways (zero auth DB calls on handshake), and shed non-essential work (presence, typing indicators) before dropping message delivery.
- **Message store compaction and <Term id="tail-latency">tail latency</Term>.** LSM-tree stores periodically compact SSTables on disk, which can spike p99 read latency. Size partitions to stay under ~100 MB using time buckets, use NVMe SSDs, isolate read/write pools where supported, and rely on <Term id="consistent-hashing">consistent hashing</Term> to add nodes smoothly as history grows past hundreds of terabytes.
- **Media bandwidth.** Images and videos are 1,000×–10,000× larger than text messages. Upload directly from the client to <Term id="object-storage">object storage</Term> via pre-signed URLs, generate thumbnails asynchronously in a background worker, and serve downloads from a <Term id="cdn">CDN</Term>.

## Trade-offs

| Protocol                     | Latency                        | Server overhead                             | Firewall / proxy support      | Best fit                                         |
| ---------------------------- | ------------------------------ | ------------------------------------------- | ----------------------------- | ------------------------------------------------ |
| **WebSocket**                | Very low (full-duplex)         | Stateful sockets; needs connection draining | Good (runs over port 443 TLS) | Interactive 1:1 & group chat                     |
| **Server-Sent Events (SSE)** | Low (server-to-client only)    | Stateful HTTP stream; separate POST to send | Excellent (standard HTTP)     | One-way feeds, notifications, AI token streaming |
| **HTTP Long Polling**        | Medium (reconnect per message) | High header & connection churn              | Universal                     | Legacy fallback when WebSockets are blocked      |

| Ordering scheme          | Write scalability                           | Strict gap detection        | Operational complexity                      |
| ------------------------ | ------------------------------------------- | --------------------------- | ------------------------------------------- |
| **Snowflake IDs**        | Unlimited (stateless local generation)      | No (IDs are non-contiguous) | Low (needs NTP clock monitoring)            |
| **Per-channel sequence** | High, but requires routing per `channel_id` | Yes (contiguous 1, 2, 3…)   | Medium (needs sharded sequencer / failover) |

- **Push-first vs pull-first delivery:** Pushing over WebSockets gives sub-200 ms latency for online users, while cursor-based REST pull guarantees completeness after offline gaps. Combining both gives you speed _and_ reliability.
- **Strong vs <Term id="eventual-consistency">eventual consistency</Term>:** Persist messages with quorum writes (`LOCAL_QUORUM`) so acknowledged messages are durable and immediately readable on reconnect, while keeping presence and typing indicators eventually consistent in memory for maximum throughput.

## Interview tips

- **Clarify WhatsApp vs Slack/Discord in minute one.** Group size (10 vs 100,000) and multi-device history change the storage and fan-out design completely.
- **Separate stateful gateways from stateless services early.** Draw the WebSocket Gateway tier explicitly and explain how the Session Registry maps `user_id -> gateway_id`.
- **Persist before pushing.** Always write the message durably to the Message Store before attempting live WebSocket delivery or sending `message.ack`.
- **Bring up idempotency and offline sync proactively.** Mentioning `client_msg_id` deduplication and `after=last_seen_id` cursor sync immediately signals production experience.
- **Address connection draining.** Showing that you know how to deploy 200 stateful gateways without causing a reconnect thundering herd separates strong candidates from average ones.

**Common mistakes:**

- Storing every message in a single unsharded relational table without partitioning by `channel_id` and time bucket.
- Doing fan-out on write into per-user inbox tables for large groups, causing 10,000× write amplification.
- Relying on client-side timestamps to sort chat history.
- Broadcasting presence heartbeats globally to all friends on every disconnect without debouncing or viewport scoping.
- Sending binary image or video payloads through the WebSocket gateway instead of using pre-signed URLs to object storage.

## Common follow-up questions

### How would you prevent duplicate messages on flaky mobile networks?

<FollowUpProbe>

Have the client generate a unique `client_msg_id` (UUIDv4) before sending and attach it to every retry of that message. On the server, check a short-lived Redis deduplication cache keyed by `(channel_id, sender_id, client_msg_id)` (or a lightweight unique constraint/LWT fallback) before inserting. If the retry matches an already-persisted message, skip the write and return the original `message_ack` with its assigned `message_id`. On the receiving client, also deduplicate incoming `message.deliver` frames by `message_id` so at-least-once delivery is completely invisible to the user.

</FollowUpProbe>

### How would you support end-to-end encryption (E2EE)?

<FollowUpProbe>

With E2EE (such as the Signal Protocol), the server never sees plaintext: clients encrypt message payloads locally using per-session ratchet keys before sending, and the server only routes and stores opaque ciphertext blobs alongside unencrypted routing metadata (`channel_id`, `sender_id`, `message_id`). You add a **Key Distribution Service** that stores each user's public identity key, signed pre-key, and batches of one-time pre-keys so a sender can establish an encrypted session even while the recipient is offline. Trade-offs to call out: server-side full-text search and server-side content moderation no longer work on message bodies, and multi-device sync requires encrypting for each recipient device (or using Sender Keys for efficient group encryption).

</FollowUpProbe>

### How would you add typing indicators and read receipts without overloading the database?

<FollowUpProbe>

Keep **typing indicators** purely ephemeral — never write them to the Message Store. Throttle them on the client (at most one `typing.start` frame every 3–5 seconds), route them straight through the Session Registry / pub-sub to online participants in the active channel, and auto-expire them on the client after 5 seconds if no refresh arrives. For **read receipts**, store only a single high-water mark `last_read_msg_id` per `(channel_id, user_id)` rather than a receipt row per message. Coalesce rapid updates in Redis and flush periodically to durable storage; in large groups (>50 members), disable per-user read receipts completely to avoid quadratic fan-out.

</FollowUpProbe>

### How would you run the chat system across multiple geographic regions?

<FollowUpProbe>

Place WebSocket Gateways in every region so users terminate TLS and TCP locally with low latency. Partition channels by a **home region** (typically the region where the channel was created or where most members live) so writes for a channel go to one primary region for clean ordering, while cross-region gateways forward frames over a private backbone. Replicate the Message Store asynchronously to other regions for disaster recovery and fast local history reads, and replicate the Session Registry (or route via regional gateway directories) so the home region's Chat Service can push delivered frames across the backbone to a recipient connected in another continent.

</FollowUpProbe>

### How would you add full-text search over chat history?

<FollowUpProbe>

Keep the primary Message Store focused on fast writes and `(channel_id, message_id)` range scans; never run `LIKE '%term%'` queries against Cassandra or ScyllaDB. Instead, stream committed messages asynchronously via Change Data Capture (CDC) or a <Term id="message-queue">message queue</Term> (Kafka) into a dedicated search cluster (Elasticsearch or OpenSearch) partitioned by `channel_id` or `workspace_id`; see [Search and inverted indexes](/modules/search-and-inverted-indexes). Enforce channel membership authorization on every search query so users only match messages in channels they belong to.

</FollowUpProbe>

## Go deeper

- [Discord Engineering, How Discord Stores Trillions of Messages](https://discord.com/blog/how-discord-stores-trillions-of-messages): why Discord moved from Cassandra to ScyllaDB, how time-bucketed partitions prevent hot spots, and how request coalescing protects storage.
- [MDN Web Docs, The WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API): protocol handshake, framing, back-pressure, and connection lifecycle fundamentals.
- [Slack Engineering, Real-Time Messaging Architecture](https://slack.engineering/flannel-application-level-edge-cache-to-make-slack-scale/): how edge caches and channel-scoped subscriptions keep large workspaces fast on reconnect.
- [Twitter Engineering, Announcing Snowflake](https://blog.x.com/engineering/en_us/a/2010/announcing-snowflake): the 64-bit time-sortable ID format widely used for distributed message ordering.

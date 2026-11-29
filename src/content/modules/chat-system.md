---
slug: chat-system
title: Design a chat system
section: case-studies
readFirst:
  - real-time
  - queues-and-back-pressure
  - consistent-hashing
sources:
  - id: mdn-ws
    title: MDN Web Docs, The WebSocket API
    url: https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API
    license: CC BY-SA 2.5
    use: reworded
  - id: wiki-chat
    title: Wikipedia, Online chat
    url: https://en.wikipedia.org/wiki/Online_chat
    license: CC BY-SA 4.0
    use: reworded
  - id: whatsapp-blog
    title: WhatsApp Engineering, 1 million is so 2011
    url: https://blog.whatsapp.com/1-million-is-so-2011
    license: All rights reserved
    use: reworded
  - id: wiki-xmpp
    title: Wikipedia, XMPP
    url: https://en.wikipedia.org/wiki/XMPP
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: Why does a chat system keep long-lived WebSocket connections instead of polling for new messages every second?
    options:
      - WebSockets encrypt messages automatically
      - A persistent connection lets the server push a message the moment it arrives, instead of the client asking repeatedly and getting mostly "nothing new"
      - Polling cannot send messages
      - WebSockets use no server memory
    correct: 1
    explanation: Polling at chat latency means a request a second per user for almost no data; a push connection inverts that to one message when there is one.
  - prompt: Why do messages need a per-conversation sequence number when every message already has a unique id?
    options:
      - Sequence numbers are shorter
      - A sequence number gives a gap-free order inside one conversation, so clients can detect a missing message and re-sync
      - Unique ids sort by sender
      - Providers require them
    correct: 1
    explanation: Timestamps collide and clock-skew; a per-conversation counter gives every member the same order and reveals gaps.
  - prompt: The estimate is 50M daily users at 40 messages a day. Roughly what is the average message write rate?
    options:
      - About 230 a second
      - About 2,300 a second
      - About 23,000 a second
      - About 230,000 a second
    correct: 2
    explanation: 50M × 40 = 2 billion a day; dividing by 86,400 seconds gives about 23,000 writes a second before peaks.
  - prompt: What does a "last read sequence" watermark save compared with storing one read receipt per message?
    options:
      - It hides messages
      - One row per user per conversation replaces a row per message, which is orders of magnitude less write traffic
      - It removes the need for a message store
      - It sorts messages
    correct: 1
    explanation: Receipts are monotonic; the latest read position implies all earlier messages were read, so a single watermark is enough.
  - prompt: A group of 5,000 members gets a message. Why not write a copy into each member's mailbox?
    options:
      - Mailboxes cannot hold 5,000 rows
      - Fan-out on write multiplies storage and write load by group size; large groups are better served by reading shared storage and fanning out only notifications
      - Messages cannot be copied
      - Groups never have that many members
    correct: 1
    explanation: Per-member copies cost group-size writes per message; a shared conversation log plus a lightweight notification scales far better.
  - prompt: A gateway holding 10,000 live connections crashes. What makes recovery possible without losing messages?
    options:
      - Clients retry and re-fetch anything after their last known sequence
      - The gateway persists every open socket to disk before it dies
      - Messages are buffered in the browser until the gateway returns
      - The load balancer replays the lost frames to a new gateway
    correct: 0
    explanation: Durable messages live in the store, not the gateway; on reconnect the client re-subscribes and catches up from its last sequence, so only connections are lost.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import ChatFlow from '#lib/diagrams/ChatFlow.svelte';
</script>

A chat system delivers messages between people in near real time, keeps them in the right order, and tells each person what the others have received and read. It is a hard case study because it combines persistent connections, strict ordering, fan-out, presence, and offline delivery. This walk-through follows the four steps from [How to approach a design interview](/modules/approach-a-design-interview).

## What it is

The problem: two or more people want a conversation that feels immediate. They type, and the other side sees the message within a fraction of a second, with the messages in the same order for everyone, and with an indication of whether each reached the recipient's device and was read. <Src id="wiki-chat" /> When a person is offline, the messages must be waiting when they return.

The interesting parts are not the text itself but: how to carry millions of long-lived connections, how to agree on message order across clients with unreliable clocks, how to make delivery and read receipts cheap enough to send for every message, and how to keep presence current without drowning the system in updates. <Src id="wiki-xmpp" />

## Requirements

**Step 1 is to pin down scope before drawing anything.** Ask the interviewer, then state what you will assume.

Functional requirements:

- One-to-one and group conversations.
- Any member can send a message, and all members see it in the same order.
- Messages are durable: they survive disconnects and are delivered when a user comes back online.
- Delivery receipts (reached the device) and read receipts (opened).
- Presence: online, offline, last seen.
- Optional: typing indicators, attachments, edit and delete, message search.

Non-functional requirements:

- **Low latency.** A message should reach an online recipient in well under 200 ms.
- **Ordering per conversation.** Everyone must see the same sequence; global ordering is not needed.
- **At-least-once delivery with client deduplication**, because reconnects and retries are unavoidable.
- **Availability over strict durability at the edge.** A message may arrive a moment late; it must not arrive twice or out of order without the client noticing.
- **Scale to millions of concurrent connections.**

Out of scope for now: end-to-end encryption key management, voice and video calls, and the full search stack.

## Capacity estimates

Show the arithmetic; the numbers drive the design. See [Back-of-the-envelope numbers](/modules/back-of-the-envelope) for the method.

- **Users.** 50 million daily active users, with about **10 million online at peak**.
- **Messages.** 40 messages per user per day = **2 billion messages a day**. 2,000,000,000 ÷ 86,400 s ≈ **23,000 messages a second** on average, peaks about 3× ≈ **70,000 a second**.
- **Connections.** 10 million concurrent WebSocket connections. A gateway process holding 50,000 connections with roughly 50 KB of per-connection state (buffers, TLS) uses about 2.5 GB, so the fleet needs around **200 gateway processes**, with headroom for failover.
- **Storage.** A message row of about 500 bytes (ids, text, timestamps, indexes) × 2 billion a day ≈ **1 TB a day**. Keeping 30 days hot is **30 TB**; older history moves to object storage.
- **Receipts.** If every message produced two receipt rows, that would add 4 billion writes a day. A monotonic watermark per user per conversation instead costs about one write per conversation-activity, orders of magnitude less (see the deep dives).
- **Presence.** 10 million clients sending a <Term id="heartbeat">heartbeat</Term> every 30 s is about **333,000 heartbeats a second**, so presence must be a write-cheap structure such as a TTL key in Redis, never a row in the message store.
- **Fan-out.** A group of 5,000 that is active writes **one** message row and notifies 5,000 members, but those members read the shared log rather than receiving 5,000 copies.

## API

The hot path is a WebSocket connection carrying small JSON frames; a REST API handles history, media, and the conversation list.

**WebSocket frames**

```json
{ "type": "send", "conversation_id": "c_18", "client_msg_id": "u-8842-7", "body": "on my way" }
{ "type": "ack",  "client_msg_id": "u-8842-7", "message_id": "m_01H...", "seq": 1042 }
{ "type": "msg",  "conversation_id": "c_18", "message_id": "m_01H...", "seq": 1042, "sender": "u_8842", "body": "on my way", "ts": "..." }
{ "type": "delivered", "conversation_id": "c_18", "user_id": "u_9001", "up_to_seq": 1042 }
{ "type": "read",      "conversation_id": "c_18", "user_id": "u_9001", "up_to_seq": 1042 }
{ "type": "presence",  "user_id": "u_9001", "state": "online" }
```

The `client_msg_id` is generated by the sender and echoed in the `ack`, so the client can replace its optimistic bubble with the acknowledged one and drop a duplicate on retry. `seq` is assigned by the server.

**History and conversations (REST)**

```http
GET /v1/conversations/c_18/messages?before_seq=1042&limit=50
200 OK
{ "messages": [ { "seq": 1041, "message_id": "m_01G...", "sender": "u_8842", "body": "..." } ],
  "has_more": true }

GET /v1/conversations
200 OK
{ "conversations": [ { "id": "c_18", "last_seq": 1042, "last_message_at": "..." } ] }
```

**Upload an attachment**

```http
POST /v1/attachments
200 OK
{ "upload_url": "https://.../presigned", "expires_at": "..." }
```

The client uploads to object storage directly, then sends a message referencing the attachment id.

## Data model

Messages are the bulk of the data and the only thing that must scale to terabytes per day, so they go in a wide-column store keyed by conversation and sequence.

```sql
-- Wide-column store (Cassandra or HBase). Partition by conversation, sort by seq.
CREATE TABLE messages (
  conversation_id  TEXT,
  seq              BIGINT,
  message_id       TEXT,
  sender_id        BIGINT,
  body             TEXT,
  attachments      LIST<TEXT>,
  created_at       TIMESTAMP,
  PRIMARY KEY ((conversation_id), seq)
);

-- Relational database is fine here: small, frequently read, transactional.
CREATE TABLE conversations (
  id           TEXT PRIMARY KEY,
  type         TEXT NOT NULL,          -- direct / group
  created_at   TIMESTAMP NOT NULL
);

CREATE TABLE conversation_members (
  conversation_id  TEXT,
  user_id          BIGINT,
  role             TEXT,
  last_read_seq    BIGINT DEFAULT 0,   -- the read watermark
  joined_at        TIMESTAMP,
  PRIMARY KEY (conversation_id, user_id)
);
```

The partition key `conversation_id` means every read of a conversation's history is local to one partition on one node; the sort key `seq` makes "the last 50 messages" a single range scan backwards. `last_read_seq` on the membership row is the read receipt: it is monotonic, so one row per user per conversation replaces a row per message.

## High-level design

**Step 2, draw the boxes.** The design separates connection handling from message logic: gateways hold the sockets, the chat service assigns order and writes messages, and a session registry tells the system which gateway each user is on. <Src id="whatsapp-blog" />

<ChatFlow />

The send path:

1. A client sends `send` over its WebSocket to the nearest [gateway](/modules/load-balancers).
2. The gateway authenticates the connection, looks up the user's session in the registry, and forwards the message to the chat service for that conversation.
3. The chat service assigns the next `seq` for the conversation, writes the message row, and acknowledges the sender with the `message_id` and `seq`.
4. It fans the message out to the other members' gateways, found through the session registry.
5. Each gateway pushes a `msg` frame to any connected member; for offline members, it triggers a [push notification](/modules/notification-system).
6. As recipients' devices acknowledge and the users open the conversation, clients send `delivered` and `read` watermarks, which the chat service stores.

The reconnect path, which matters as much as the send path:

1. The client reconnects and authenticates.
2. It sends its last known `seq` per conversation, or the server reads `last_read_seq`.
3. The gateway subscribes the connection to those conversations and the client fetches anything newer over REST.

## How it works

**Step 3, the core components.** Five ideas carry the design.

*Connections are stateful, logic is not.* A [WebSocket](/modules/real-time) connection is long-lived and pinned to one gateway process, but that gateway holds no business state. All durable state lives in the message store and the session registry, so a gateway can crash and clients simply reconnect elsewhere. <Src id="mdn-ws" />

*Order is per conversation, assigned by one owner.* Each conversation has a single logical owner (determined by [consistent hashing](/modules/consistent-hashing) of its id) that assigns sequence numbers, which is what makes order the same for everyone without a global clock.

*Messages are pushed, receipts are watermarks.* Delivery and read state is not a stream of per-message events; it is a monotonic position per user per conversation, which is why receipts are cheap at chat scale.

*Presence is ephemeral.* Online state is a TTL key that expires if the client stops heartbeating, not a durable row.

*Offline is a first-class state.* If a member has no live session, the message is still written and a push notification nudges their device; when they reconnect, history catch-up fills the gap.

**Step 4, scale.** Scale the gateway fleet with connections, the chat service with message rate, and storage with conversation count and history size. The bottlenecks section works through each.

## Deep dives

### 1. Ordering, idempotency, and gap detection

*Why a sequence, not a timestamp.* Client clocks disagree, and even server clocks can step backwards. Ordering by `created_at` would let two members see different orders. Instead, the conversation's owner assigns `seq = previous + 1` inside a single write. Because the owner is the only writer for that conversation, two sends arriving at the same instant are serialised one after another — neither can read the same previous value — so every member sees the same total order. This is [unique ID generation](/modules/unique-id-generation) scoped to one conversation.

*Idempotency.* A client that sends `send` and loses the connection may retry. The server deduplicates on `(conversation_id, client_msg_id)`, so a retry returns the original `message_id` and `seq` instead of creating a duplicate. This is an [idempotency key](/modules/handling-failure) at the message level.

*Gap detection.* A client that receives `seq` 1041 then 1043 knows it missed 1042 and can request it over REST. Without a gap-free counter, a dropped frame would be invisible. This is why the counter is contiguous even though the underlying store may be eventually consistent.

*Clock order within a device.* The client keeps its own optimistic copy until `ack` arrives, then replaces it with the server copy in sequence order. Opening the app after a long offline period fetches from `last_read_seq` upward, so the local view converges to the server's order.

### 2. Delivery, read receipts, and presence

*Receipts as watermarks.* Storing `last_delivered_seq` and `last_read_seq` per member per conversation means the sender can compute "delivered to" and "read by" from a small number of values. A read of 1042 implies 1 through 1041 were read, because reading is monotonic. This single change turns receipt traffic from a per-message fan-out into a per-conversation update.

*Presence.* Presence is one of the highest-write signals in a chat system, so it is kept deliberately cheap. Each client heartbeats every 30 s; the gateway refreshes a TTL key for the user in Redis. If the key expires, the user is offline. Presence updates fan out only to the people who are actually watching, such as the members of conversations currently open in the UI, not to every contact. This is a subscription on demand, not a broadcast on every heartbeat.

*Last seen.* Persisting "last seen" is a small durable write on disconnect or on TTL expiry, at a coarse granularity (last minute), to protect privacy and avoid a write per heartbeat.

### 3. Scaling connections and group fan-out

*The gateway fleet.* Gateways are stateless apart from the socket, so they scale horizontally behind a load balancer. The [session registry](/modules/service-discovery) maps `user_id → gateway` so the chat service knows where to push. When a gateway dies, its connections drop, clients reconnect to other gateways, and the registry is refreshed on the new connection. A short grace period on a user's old entry prevents a duplicate send while the new one establishes.

*Group fan-out.* Small groups can be fanned out on write: the chat service looks up members and pushes to each online gateway. Large groups cannot, because one message would trigger thousands of pushes. Instead the message is written once to the shared conversation log, and a lightweight notification (or nothing at all) is sent to members; each member's client reads the shared log as it needs. This is the same [fan-out on write versus read](/modules/pub-sub-and-event-streaming) trade as a social feed, with the group's size deciding which side to use.

*Hot conversations.* A celebrity group chat can concentrate traffic on one conversation partition. Replicating that partition's read path and using a separate sequencer for it keeps the write path from becoming the ceiling.

## Bottlenecks and scaling

- **Connection count.** Memory per connection and file descriptors per process limit a gateway. Tune the OS limits, keep per-connection buffers small, and run many moderate processes rather than few huge ones, so a crash loses fewer connections.
- **Presence write load.** 333,000 heartbeats a second must not hit the durable store. Use a TTL key per user and coalesce refreshes, and fan out presence only on demand. If heartbeats themselves are costly, let the client heartbeat less often when the app is backgrounded.
- **Message write throughput.** At 70,000 writes a second at peak, partition by conversation so each partition is a local write. Add shards by hashing the conversation id; a single conversation stays on one shard.
- **Receipt fan-out.** Receipts from a large group to every member are cheap as watermarks but can still be frequent. Batch watermark updates and send them on a short interval rather than per keystroke of reading.
- **History reads.** Backwards pagination by `seq` is a range scan, which is fast; the risk is clients requesting huge ranges. Cap the page size at 50 or 100 and use `before_seq` cursors.
- **Availability.** Gateways and chat service are horizontally scaled across zones. The store is replicated, and a conversation stays writable as long as its owner and a <Term id="quorum">quorum</Term> of replicas are up.

## Trade-offs

| | Fan-out on write (copy per member) | Shared log + notify |
| --- | --- | --- |
| Write cost | Multiplied by group size | One write per message |
| Read cost | Trivial, local mailbox | Read the shared log |
| Ordering | Per mailbox | Per conversation, shared |
| Best for | Small groups | Large groups and channels |

- **Watermarks versus per-message receipts.** Watermarks are dramatically cheaper and enough for "read up to here", but they cannot express "I read message 3 but not 2". Chat UIs do not need that, so watermarks win.
- **Push versus poll for history.** Live messages are pushed; history is pulled page by page. Mixing them keeps the connection light and the history correct.
- **Durability versus latency.** Acknowledging the sender after the write to a local replica, then replicating asynchronously, lowers latency; acknowledging after a quorum costs more but survives a node loss immediately. Most chat systems choose the former and rely on replication to close the gap.

## Interview tips

- Draw the split between gateways (connections) and the chat service (ordering and storage) early; that separation is the heart of the design.
- Say "per conversation" whenever you talk about ordering, and explain why timestamps fail.
- Bring up watermarks for receipts before you are asked; it is the detail that shows the estimate drove the design.
- Distinguish small-group fan-out from large-group fan-out explicitly.
- Explain what happens on reconnect, because most chat bugs live there.

**Common mistakes:**

- Ordering messages by client or server wall-clock time.
- Storing a read receipt row per message and watching writes explode.
- Treating presence as a durable row updated on every heartbeat.
- Keeping business state on the gateway process, so a crash loses messages that were "in flight".

## Common follow-up questions

### What happens to a message sent while the recipient is offline?

It is written to the conversation log immediately and acknowledged to the sender. The recipient's absence only affects the push: an offline member gets a push notification, and on reconnect their client fetches everything after their last `seq`. Nothing is lost, and the sender is not blocked.

### How would you support message search?

Ship each message to a search index, keyed by conversation and with per-member access control, so a member can only find messages in conversations they belong to. Search is a separate read path; it never sits in front of the send path.

### How do you handle editing and deleting a message?

Store an edit as a new version of the message with the same `message_id`, or emit an edit event that clients apply to the original. A delete <Term id="tombstone">tombstones</Term> the message: sequencer and ids stay stable, the body is cleared, and clients remove it. Keeping the id stable preserves ordering and receipts.

### Can one conversation be too large for a single partition?

A single conversation is one partition by design, which bounds its write rate. For very large channels, split the write path from the read path: the channel's messages go to a sharded log, and ordering is maintained per shard with a channel-wide logical clock. Most groups never approach this, so the simple single-owner sequencer is the right default.

### How do you prevent a duplicate message from appearing twice?

The client sends a `client_msg_id` and the server deduplicates on it, returning the same `message_id` and `seq` for a retry. On the receiving side, the client drops any `msg` whose `seq` it has already applied. Two cheap checks, one at each end, make duplicates invisible.

## Go deeper

- [MDN, The WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API): the protocol and API that chat connections are built on.
- [WhatsApp Engineering, 1 million is so 2011](https://blog.whatsapp.com/1-million-is-so-2011): how a chat system ran a million connections on a box, and the OS tuning that made it possible.
- [Wikipedia, XMPP](https://en.wikipedia.org/wiki/XMPP): the open messaging protocol whose ideas (presence, stanzas, routing) shaped most chat designs.
- [Wikipedia, Online chat](https://en.wikipedia.org/wiki/Online_chat): the feature's history and the shape of the product being designed.

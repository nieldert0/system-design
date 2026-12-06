---
slug: real-time
title: 'Real-time: polling, SSE and WebSockets'
section: networking
upgraded: true
socratic: true
readFirst:
  - http-https-tls
sources:
  - id: mdn-sse
    title: MDN Web Docs, Using server-sent events
    url: https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server_sent_events
    license: CC BY-SA 2.5
    use: reworded
  - id: mdn-ws
    title: MDN Web Docs, The WebSocket API
    url: https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API
    license: CC BY-SA 2.5
    use: reworded
  - id: wiki-push
    title: Wikipedia, Push technology (long polling)
    url: https://en.wikipedia.org/wiki/Push_technology#Long_polling
    license: CC BY-SA 4.0
    use: reworded
  - id: rfc6455
    title: IETF RFC 6455, The WebSocket Protocol
    url: https://datatracker.ietf.org/doc/html/rfc6455
    license: All rights reserved
    use: reworded
quiz:
  - prompt: What is the main weakness of short polling at scale?
    options:
      - It requires a custom binary transport protocol
      - Clients send requests on a fixed timer even when nothing changed, wasting server CPU, bandwidth, and HTTP headers on mostly empty replies
      - It cannot pass through standard HTTP proxies
      - It requires sticky load balancing
    correct: 1
    explanation: Short polling trades simplicity for wasted empty polls and latency up to one full polling interval.
  - prompt: How does long polling cut empty responses compared to short polling?
    options:
      - It upgrades the socket to a binary full-duplex protocol
      - The server holds the HTTP request open until new data arrives or a timeout expires, then the client immediately opens a new request
      - It uses UDP multicast to push updates
      - It caches responses in DNS
    correct: 1
    explanation: Long polling keeps the request waiting on the server so messages arrive as soon as they exist, though each message still costs a fresh HTTP request afterwards.
  - prompt: Which property is true of Server-Sent Events (SSE)?
    options:
      - They are full-duplex binary streams
      - They are one-way (server to client) text streams over a plain HTTP response, with built-in browser reconnection and Last-Event-ID resume
      - They require a non-HTTP port
      - They cannot work over HTTP/2
    correct: 1
    explanation: SSE streams text/event-stream events over plain HTTP and EventSource automatically reconnects with Last-Event-ID.
  - prompt: A live dashboard streams stock quotes and build logs from server to browser; users rarely send anything back. Which transport is the cleanest default?
    options:
      - Short polling every 100 ms
      - Server-Sent Events (SSE) over HTTP/2
      - Raw UDP datagrams
      - Periodic DNS lookups
    correct: 1
    explanation: One-way server push over standard HTTP/2 is exactly what SSE excels at, avoiding stateful WebSocket upgrade complexity while supporting automatic reconnects.
  - prompt: Why can opening seven browser tabs of an SSE app stall on HTTP/1.1, and how do you fix it?
    options:
      - Browsers cap HTTP/1.1 at about 6 concurrent connections per origin, so the 7th tab blocks; serving SSE over HTTP/2 or HTTP/3 multiplexes streams over one connection
      - SSE only allows one tab per computer
      - TLS forbids more than 6 tabs
      - EventSource does not support HTTPS
    correct: 0
    explanation: HTTP/1.1's 6-connection-per-origin browser limit is a classic SSE pitfall; HTTP/2 multiplexing removes it immediately.
  - prompt: Why does scaling WebSockets across multiple servers require a pub/sub or routing layer?
    options:
      - WebSockets cannot carry JSON
      - Each client holds a stateful, long-lived TCP connection pinned to one server, so a message produced on Server A must be fanned out to whichever server holds the recipient's socket
      - WebSockets only run on a single CPU core
      - Load balancers cannot forward TCP packets
    correct: 1
    explanation: Connection servers are stateful; a pub/sub layer (such as Redis Pub/Sub, NATS, or Kafka) bridges messages between whichever servers hold sender and receiver.
  - prompt: When a WebSocket server restarts and drops 50,000 clients at once, what prevents the fleet from collapsing?
    options:
      - Telling every client to reconnect immediately every 10 ms
      - Exponential backoff with random jitter on reconnects, plus durable cursor/offset replay so clients catch up on missed messages
      - Disabling TLS during restarts
      - Switching every client permanently to DNS polling
    correct: 1
    explanation: Jittered exponential backoff spreads out the reconnect thundering herd, while a server-side event log lets reconnecting clients fetch missed messages.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import RealTimeLanesFlow from '#lib/diagrams/RealTimeLanesFlow.svelte';
</script>

<Term id="http">HTTP</Term> was built around a client asking and a server answering. Real-time features — chat, collaborative docs, live sports scores, ride-tracking maps, and AI token streams — flip that assumption: the server needs to push fresh data the moment it happens. **Polling**, **Server-Sent Events (SSE)**, and **WebSockets** are the four main rungs on the ladder from simple request-response to full-duplex streaming.

## What it is

Every real-time web technique is a different answer to one question: _how long do we keep the connection open, and which side is allowed to talk?_

- **Short polling:** The client sends a normal HTTP request on a fixed timer (for example every 3 seconds) asking "anything new since timestamp `t`?" The server replies immediately, usually with an empty list. Simple and completely <Term id="stateless">stateless</Term>, but wastes bandwidth and CPU when updates are sparse.
- **Long polling:** The client sends an HTTP request, and the server deliberately _holds it open_ without replying until either a new event arrives or a timeout (say 30 seconds) expires. As soon as the client receives the response, it opens a brand-new request. <Src id="wiki-push" />
- **<Term id="sse">Server-Sent Events (SSE)</Term>:** The client opens one long-lived HTTP request and the server keeps the response open, flushing newline-delimited UTF-8 text events (`Content-Type: text/event-stream`) whenever new data is ready. It is strictly **one-way** (server to client), rides over ordinary HTTP, and browsers automatically reconnect and resume on drops. <Src id="mdn-sse" />
- **<Term id="websocket">WebSockets</Term>:** An HTTP request negotiates a protocol upgrade (`101 Switching Protocols`), turning the underlying <Term id="tcp">TCP</Term> socket into a **full-duplex**, persistent channel where both client and server can push framed text or binary messages at any instant with only 2–14 bytes of framing overhead per message. <Src id="mdn-ws" /> <Src id="rfc6455" />

## How it works

### Short polling and long polling: staying inside request-response

Short polling requires zero special infrastructure. Any <Term id="load-balancer">load balancer</Term>, <Term id="reverse-proxy">reverse proxy</Term>, or serverless function handles it because every poll is an ordinary short-lived HTTP request. The cost is a rigid trade-off between **<Term id="latency">latency</Term>** and **load**: polling every 5 seconds means users wait up to 5 seconds for news; cutting the interval to 500 ms multiplies request volume by 10x, even when nothing changed.

Long polling eliminates most empty responses by waiting on the server. When an event fires, the server writes the response and closes that HTTP request immediately, delivering near-real-time latency through corporate firewalls and legacy proxies that understand only standard HTTP. <Src id="wiki-push" /> However, long polling still pays a hidden tax:

1. **Per-message HTTP overhead:** Every single delivered event ends the request, forcing the client to send a fresh HTTP request with full headers, cookies, and authentication tokens before it can receive the next event.
2. **Ordering and burst races:** If two events arrive 5 ms apart while the client is between requests, the server must buffer events per client (using a sequence cursor or queue) so the second event is not lost in the gap.
3. **Open request slots:** The server still holds one open HTTP connection per waiting client, so you must use an event-driven runtime (epoll/kqueue, Go goroutines, Node.js, Netty) rather than a thread-per-request pool that exhausts memory.

### Server-Sent Events (SSE): streaming over plain HTTP

SSE keeps a single HTTP response open indefinitely using `Content-Type: text/event-stream`. Each event is plain text terminated by a blank line:

```text
id: 4821
event: score_update
data: {"home": 2, "away": 1}

```

In the browser, `new EventSource('/stream')` parses these frames natively. Two built-in features make SSE surprisingly ergonomic in production: <Src id="mdn-sse" />

- **Automatic reconnection with `Last-Event-ID`:** If the TCP connection drops, the browser waits a server-configurable `retry:` delay (default ~3 seconds), reconnects automatically, and sends the header `Last-Event-ID: 4821`. The server can immediately replay events after `4821` without custom client plumbing.
- **Plain HTTP compatibility:** Because SSE is just a chunked HTTP response, it works cleanly with standard <Term id="tls">TLS</Term>, HTTP/2 multiplexing, cookies, CORS, and most corporate proxies.

Watch out for two classic SSE traps:

1. **The HTTP/1.1 6-connection limit:** Browsers cap HTTP/1.1 at ~6 simultaneous connections per origin. If a user opens 6 tabs of your app, each holding an SSE stream, a 7th tab or normal API `fetch()` hangs waiting for a socket! Serving SSE over **HTTP/2 or HTTP/3** solves this completely because dozens of streams multiplex over one TCP/QUIC connection (or use `BroadcastChannel` / `SharedWorker` to share one stream across tabs).
2. **Proxy response buffering:** Reverse proxies like NGINX buffer upstream responses by default to optimize compression, which silently stalls SSE events until a buffer fills up. You must disable proxy buffering (`X-Accel-Buffering: no`) and send periodic comment heartbeats (`: keep-alive\n\n` every 15–30 seconds) so intermediate proxies do not kill idle connections.

### WebSockets: upgrading to a full-duplex framed socket

A WebSocket begins life as a standard HTTP/1.1 `GET` request carrying `Upgrade: websocket`, `Connection: Upgrade`, and a random `Sec-WebSocket-Key`. If the server agrees, it replies `101 Switching Protocols` with a hashed `Sec-WebSocket-Accept` header. <Src id="rfc6455" /> From that moment on, HTTP is finished: the same TCP (and TLS) connection switches to the WebSocket framing protocol, carrying lightweight binary or UTF-8 frames in both directions simultaneously. <Src id="mdn-ws" />

Because there are no repeated HTTP request headers per message, WebSockets deliver the lowest per-message overhead and lowest bidirectional latency — essential for multiplayer games, collaborative whiteboards, live trading terminals, and high-frequency chat. Unlike SSE, however, the browser `WebSocket` API does **not** automatically reconnect, does **not** track a `Last-Event-ID`, and requires explicit application-level **ping/pong heartbeats** to detect half-open dead sockets (such as a phone entering an elevator without sending a TCP `FIN`).

<RealTimeLanesFlow />

<SocraticStep
label="Choose the transport and catch the browser trap"
prompt="You are building an AI assistant web app that streams generated tokens from the server to the browser as they are produced. Users submit prompts every 20–30 seconds via normal clicks. A teammate proposes SSE over HTTP/1.1 because it is simpler than WebSockets, but during QA testers complain that opening 7 browser tabs freezes the entire app. What is the cleanest fix?"
options={[
'Serve the SSE endpoint over HTTP/2 (or HTTP/3) so all tabs multiplex over a single connection, and keep user prompt submissions as normal HTTP POST requests',
'Switch to short polling every 50 ms so connections close immediately',
'Keep HTTP/1.1 SSE and tell users never to open more than 5 tabs'
]}
correct={0}
nudge="Why did tab #7 freeze on HTTP/1.1? Remember the browser's per-origin connection cap (~6 sockets) — and which newer HTTP version removes that cap without forcing you to rewrite the transport into stateful WebSockets?"
devilsAdvocate={{
		prompt: 'Why not just use WebSockets for AI token streaming anyway so you never have to think about HTTP/1.1 connection limits?',
		options: [
			'You can, but WebSockets require upgrade-aware proxies, custom reconnect/resume logic, and stateful connection management — whereas SSE over HTTP/2 gives native reconnects, simpler load balancing, and effortless firewall traversal for one-way server streams',
			'Because WebSockets cannot send UTF-8 text'
		],
		correct: 0,
		note: 'Match protocol complexity to traffic shape: one-way server push + occasional client POSTs is SSE over HTTP/2 territory; high-frequency bidirectional messaging is WebSocket territory.'
	}}
>

One-way server streaming (AI tokens, live feeds, build logs, notifications) paired with occasional client `POST` requests is the textbook sweet spot for **SSE over HTTP/2** (and disabling proxy buffering with `X-Accel-Buffering: no`). Save **WebSockets** for genuinely bidirectional, high-frequency, or binary streams.

</SocraticStep>

### Scaling stateful connections horizontally: pub/sub fan-out and reconnect storms

A single stateless HTTP API server can be scaled behind a round-robin load balancer without servers ever talking to each other. Long-lived SSE and WebSocket connections break that simplicity: **every open socket is pinned to one specific server's memory and <Term id="file-descriptor">file descriptor</Term> table**.

Suppose User A is connected to **Gateway Server 1** and sends a chat message to User B, whose WebSocket is held by **Gateway Server 2**. Server 1 cannot write directly to Server 2's TCP socket. Production real-time systems solve this with a **two-tier stateful gateway + <Term id="pub-sub">pub/sub</Term> architecture**:

1. **Connection Gateways (edge fleet):** Thin, event-driven servers that terminate client WebSockets/SSE, hold socket state, run ping/pong heartbeats, and subscribe to channels for the users or rooms currently connected to them.
2. **Pub/Sub Backplane (Redis Pub/Sub, NATS, or Kafka):** When User A sends a message to `room:42`, Server 1 persists the message to durable storage (getting a monotonic sequence ID) and publishes an event to `room:42` on the pub/sub bus. Every gateway server holding at least one member of `room:42` receives the event and pushes it down the matching client sockets.
3. **Durable catch-up log:** Pub/sub buses like Redis Pub/Sub are fire-and-forget. If User B's phone drops signal for 10 seconds, they miss the live push. When User B reconnects, the client sends its last seen `cursor` (or `Last-Event-ID`), and the gateway fetches any missed messages from the durable store before resuming live pushes.

<SocraticStep
label="Debug the cross-server message drop and deploy storm"
prompt="Your chat app grows to 4 WebSocket servers behind an L7 load balancer. Alice connects to Server 1 and Bob connects to Server 2. Right now each server keeps an in-memory map `roomId -> localSockets` and broadcasts messages only to its own map. Two bugs hit in production: (1) Bob never sees Alice's messages, and (2) whenever you restart Server 1 for a deploy, all 50,000 clients reconnect at the exact same millisecond and knock over your Auth service. What fixes both?"
options={[
'Add a pub/sub backplane (e.g. Redis Pub/Sub or NATS) so servers fan out room messages across the fleet, and add random-jittered exponential backoff + graceful connection draining so reconnects spread over tens of seconds',
'Turn on sticky sessions on the load balancer so Alice and Bob both land on Server 1',
'Increase the TCP timeout to 24 hours so Server 1 never needs to restart'
]}
correct={0}
nudge="Sticky sessions keep _one_ user on the same server across requests, but they cannot put _every_ user in a million-person chat onto one server. How do servers exchange events, and how do you break synchronized reconnects?"
devilsAdvocate={{
		prompt: 'If you use Redis Pub/Sub to fan out messages across servers, what happens to messages sent during the 8 seconds while Bob is reconnecting in a subway tunnel?',
		options: [
			'Redis Pub/Sub is fire-and-forget and drops messages for disconnected subscribers, so you still need a durable message store + monotonic cursor/offset replay on reconnect',
			'Redis Pub/Sub automatically stores every message for 30 days per user'
		],
		correct: 0,
		note: 'Never confuse a live fan-out bus (ephemeral delivery) with a durable event log (catch-up after disconnect).'
	}}
>

Stateful connection fleets always need three companions: a **pub/sub bus** for cross-server fan-out, a **durable cursor/log** for missed-message catch-up, and **jittered exponential backoff** (plus graceful server draining) to prevent a reconnect <Term id="thundering-herd">thundering herd</Term> during deploys or crashes.

</SocraticStep>

## Worked example

You are sizing the real-time push layer for a **live sports scoreboard and chat app** with **1,000,000 concurrent users** during a championship final.

**Step 1, compare polling vs. push request rate.** Suppose you tried short polling every **2 seconds**:

- `1,000,000 users / 2 s = 500,000 HTTP requests/second` — almost all returning `200 OK []` (empty) while burning TLS, header parsing, auth checks, and database reads.
- With SSE or WebSockets, idle users send **zero** application requests (only tiny ~50-byte ping/pong heartbeats every 30 seconds: ~33,000 tiny frames/s total). Traffic happens only when a goal is scored or a chat message is posted.

**Step 2, size the stateful WebSocket gateway fleet.** Each open WebSocket consumes roughly **20 KB** of kernel TCP socket buffers + user-space session struct (~20 GB of RAM across 1,000,000 connections). To leave comfortable CPU, memory, and <Term id="file-descriptor">file descriptor</Term> headroom for bursts and rolling deploys, you cap each connection server at **50,000 concurrent connections** (~1 GB socket RAM per server, with `ulimit -n` raised above 100,000).

<Checkpoint
	prompt="With 1,000,000 concurrent WebSocket users and a safe cap of 50,000 connections per server, what is the minimum number of connection servers required?"
	answer={20}
	unit="servers"
	tolerance={0.05}
	nudge="Divide total concurrent connections (1,000,000) by the per-server connection cap (50,000)."
	explanation="`1,000,000 / 50,000 = 20` servers at cap; in practice you provision N+2 or N+3 (22–24 servers across 3 AZs) so losing one server or running a rolling deploy never pushes the survivors over their limit."
/>

**Step 3, trace a hot-room fan-out.** Suppose **200,000 users** are watching the same championship match (`match:99`) and a goal event (200 bytes) fires:

1. The scoring service writes the event (sequence `#504`) to the durable match log and publishes **one** message to `match:99` on the pub/sub bus.
2. Each of the ~22 gateway servers receives **one** copy from pub/sub (~9,000 local subscribers per server) and writes the 200-byte frame to its local sockets (~1.8 MB egress per server — roughly 15 Mbps for a 1-second burst, trivial on a 10 Gbps NIC).
3. If a single server crashes and drops 45,000 users, clients wait a random jittered backoff (for example `1–15 s`) before reconnecting to the remaining servers, sending `last_seq=503` so they immediately replay `#504` without missing the goal.

## In the real world

- **AI chat and LLM streaming (OpenAI, Anthropic, Google):** Token-by-token responses use **SSE over HTTP/2** (`text/event-stream`). Output is strictly server-to-client, user prompts are infrequent HTTP `POST` calls, and SSE passes cleanly through enterprise proxies and CDNs.
- **Slack and Discord:** Both run dedicated stateful **WebSocket gateway fleets** (Discord famously built its gateway in Elixir and Rust to handle millions of concurrent sessions) backed by internal pub/sub routing, session resume tokens, and compressed payloads (`zlib-stream`) to cut mobile <Term id="bandwidth">bandwidth</Term>.
- **Figma and Google Docs:** Real-time collaborative editing uses **WebSockets** for low-latency bidirectional binary frames (CRDT / operational transform deltas) combined with HTTP snapshots for initial document load and reconnect catch-up.
- **GitHub Actions & CI log viewers:** Live terminal logs stream over **SSE** (or WebSockets where interactive terminal input is needed), leveraging sequential line offsets to resume cleanly after a network hiccup.
- **Socket.IO and SignalR:** Real-world libraries that attempt a WebSocket upgrade first and transparently fall back to **HTTP long polling** when a strict corporate firewall blocks `Upgrade: websocket`.

## Trade-offs

| Dimension                         | Short polling                     | Long polling                        | SSE                                      | WebSockets                                 |
| --------------------------------- | --------------------------------- | ----------------------------------- | ---------------------------------------- | ------------------------------------------ |
| Direction                         | Client pulls                      | Client pulls                        | Server → client                          | Full-duplex (both ways)                    |
| <Term id="latency">Latency</Term> | High (up to 1 interval)           | Low                                 | Low                                      | Lowest                                     |
| Per-message overhead              | Very high (empty polls + headers) | Medium (new HTTP request per event) | Very low (1 open HTTP stream)            | Minimal (2–14 byte frame header)           |
| Data format                       | Any HTTP body                     | Any HTTP body                       | UTF-8 text only                          | Text and binary                            |
| Built-in reconnect & resume       | N/A (stateless)                   | Client loop                         | Native (`EventSource` + `Last-Event-ID`) | Manual (app must build)                    |
| Scaling model                     | Stateless                         | Held HTTP requests                  | Stateful connections + pub/sub           | Stateful connections + pub/sub             |
| Proxy / firewall ease             | Easiest                           | Easy                                | Easy over HTTP/2 (watch buffering)       | Needs L7 upgrade support & longer timeouts |

- **Simplicity vs. latency and efficiency:** Short polling is unbeatable when a 5–30 second delay is fine (for example an order-status page or background job progress bar). Don't introduce stateful WebSocket fleets when a 5-second poll solves the problem.
- **SSE vs. WebSockets:** Default to **SSE over HTTP/2** for one-way server push (feeds, alerts, LLM tokens, dashboards). Reach for **WebSockets** when clients also push frequently (chat, multiplayer games, collaborative editing) or when you need binary framing.
- **Stateless ease vs. stateful operational cost:** The moment you hold open SSE or WebSocket connections, deployments become connection-draining exercises, load balancers need tuned idle timeouts, and you need a pub/sub backplane + <Term id="back-pressure">back pressure</Term> for slow consumers so one stalled client does not bloat server memory.

## Interview tips

- **Always justify the simplest transport that meets the requirement.** State the direction and frequency explicitly: _"Notifications or LLM streaming are server-to-client, so I'll use SSE over HTTP/2. Two-way live chat or multiplayer cursors need WebSockets."_
- **Immediately draw the stateful scaling pattern.** Mention dedicated **Connection Gateways** decoupled from stateless API workers, connected via **Pub/Sub** (Redis Pub/Sub, NATS, or Kafka) for cross-server fan-out.
- **Proactively cover failure modes:** heartbeats (ping/pong) for detecting dead mobile sockets, **jittered exponential backoff** to stop reconnect thundering herds during deploys, and **durable sequence cursors** (`Last-Event-ID` or message offset) so reconnecting clients never lose messages.
- **Mention slow-consumer <Term id="back-pressure">back pressure</Term>:** Bound per-socket send buffers; if a client on 3G falls behind, drop/disconnect it and let it catch up via cursor pagination rather than letting its buffer OOM the gateway server.

**Common mistakes:**

- **Defaulting to WebSockets for every "real-time" feature** when SSE over HTTP/2 or 5-second polling would be far simpler and cheaper to operate.
- **Forgetting that WebSocket servers are stateful** and drawing a round-robin load balancer with no pub/sub layer between servers.
- **Assuming Redis Pub/Sub guarantees delivery** to temporarily disconnected mobile clients (it does not; you still need a durable log for catch-up).
- **Ignoring the HTTP/1.1 6-connection browser limit** or NGINX response buffering when proposing SSE.

## Common follow-up questions

### Why can opening 6 tabs of an SSE app freeze a browser on HTTP/1.1, and how do you fix it?

<FollowUpProbe>

Browsers limit **HTTP/1.1** to roughly **6 concurrent TCP connections per origin** (`scheme + host + port`). Because each SSE `EventSource` holds one HTTP response open indefinitely, 6 open tabs consume all 6 slots — causing a 7th tab or any normal `fetch()` API call to stall waiting for a free socket. The cleanest fix is serving SSE over **HTTP/2 or HTTP/3**, which multiplexes dozens of streams (often 100+ by default) over a single connection; as a client-side complement, apps can also share one `EventSource` across tabs using a `SharedWorker` or `BroadcastChannel`.

</FollowUpProbe>

### How do you guarantee no missed messages when a mobile client briefly loses signal in a tunnel?

<FollowUpProbe>

Treat the live WebSocket or SSE connection as a **best-effort fast path**, never the sole source of truth. Assign every event in a conversation or channel a **monotonic sequence ID** (or timestamp/offset) persisted in a durable store or log before publishing to pub/sub. When the mobile client drops offline and reconnects, it sends its last acknowledged ID (`Last-Event-ID` in SSE or a `resume` cursor frame in WebSockets); the server replays all events after that cursor from durable storage, deduplicates on the client by ID, and then resumes live streaming.

</FollowUpProbe>

### What happens during a rolling deploy of WebSocket servers, and how do you prevent a reconnect storm?

<FollowUpProbe>

If you terminate a gateway server abruptly, all 50,000 clients notice the dropped TCP socket simultaneously and hammer your load balancer, TLS handshakes, and Auth service in a **reconnect <Term id="thundering-herd">thundering herd</Term>**. Instead, perform **graceful draining**: stop sending new connections to the draining server, send clients a control frame (or close them in staggered batches over 30–60 seconds) instructing them to reconnect, and configure clients to use **exponential backoff with random jitter** so reconnects spread evenly across healthy servers.

</FollowUpProbe>

### When should you choose WebSockets over SSE + plain HTTP POST?

<FollowUpProbe>

Use **SSE + HTTP POST** when client-to-server messages are infrequent (for example submitting a prompt, clicking a reaction, or posting a comment every few seconds) and you want plain HTTP's caching, auth middleware, proxies, and built-in `Last-Event-ID` reconnects. Switch to **WebSockets** when clients send high-frequency updates (multiplayer game state, collaborative cursor positions, live audio/video signaling), when you need compact **binary frames** without base64 overhead, or when you want strict ordering over one shared bidirectional channel.

</FollowUpProbe>

## Go deeper

- [MDN Web Docs: Using Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server_sent_events): practical guide to `EventSource`, event formatting, `Last-Event-ID`, and HTTP/2 behavior.
- [MDN Web Docs: The WebSocket API](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API): browser API reference, lifecycle events, and security considerations.
- [IETF RFC 6455: The WebSocket Protocol](https://datatracker.ietf.org/doc/html/rfc6455): the official wire specification covering the HTTP Upgrade handshake, frame layout, masking, and ping/pong control frames.
- [High Performance Browser Networking (Ilya Grigorik): SSE & WebSockets](https://hpbn.co/): deep dive into TCP framing, proxy behavior, mobile radio power impact, and real-time transport trade-offs.

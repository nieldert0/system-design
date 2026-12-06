---
slug: tcp-and-udp
title: TCP and UDP
section: networking
upgraded: true
socratic: true
readFirst:
  - how-the-internet-works
sources:
  - id: primer
    title: The System Design Primer, TCP and UDP
    url: https://github.com/donnemartin/system-design-primer#transmission-control-protocol-tcp
    license: CC BY 4.0
    use: reworded
  - id: wiki-tcp
    title: Wikipedia, Transmission Control Protocol
    url: https://en.wikipedia.org/wiki/Transmission_Control_Protocol
    license: CC BY-SA 4.0
    use: reworded
  - id: rfc-9000
    title: IETF RFC 9000, QUIC — A UDP-Based Multiplexed and Secure Transport
    url: https://datatracker.ietf.org/doc/html/rfc9000
    license: IETF Trust
    use: reworded
  - id: hpbn
    title: Ilya Grigorik, High Performance Browser Networking (TCP & UDP)
    url: https://hpbn.co/building-blocks-of-tcp/
    license: CC BY-NC-ND 4.0
    use: reworded
quiz:
  - prompt: Which protocol guarantees that a byte stream arrives intact and in exact order?
    options:
      - UDP
      - TCP
      - IP
      - DNS
    correct: 1
    explanation: TCP uses sequence numbers, checksums, acknowledgements, and automatic retransmission to deliver an ordered, reliable byte stream.
  - prompt: How is a TCP connection established before application data flows?
    options:
      - It is not; TCP is connectionless
      - With a three-way handshake (SYN, SYN-ACK, ACK) costing 1 round trip
      - With a DNS broadcast
      - With an HTTP GET request
    correct: 1
    explanation: The client sends SYN, the server replies SYN-ACK, and the client sends ACK, synchronizing sequence numbers and options.
  - prompt: Which use case fits UDP best?
    options:
      - Transferring a financial ledger or bank statement
      - Real-time voice chat or fast-paced multiplayer games, where late data is worse than lost data
      - Sending transactional email
      - Interactive SSH terminal sessions
    correct: 1
    explanation: In live voice, video, or games, stalling playback to retransmit a 200 ms-old packet ruins interactivity, so UDP's low latency wins.
  - prompt: A web server tier keeps tens of thousands of short-lived TCP connections churning to a cache/database tier, burning CPU and hitting port limits. What helps most?
    options:
      - Opening a brand-new TCP connection for every single query
      - Connection pooling with persistent keep-alive connections
      - Disabling TCP checksums
      - Switching the database to DNS round robin
    correct: 1
    explanation: Connection pooling reuses warm, already-established TCP connections, avoiding repeated handshakes, slow start, and `TIME_WAIT` port exhaustion.
  - prompt: Why can DHCP use UDP when a laptop first joins a Wi-Fi network, whereas TCP cannot?
    options:
      - DHCP requires TLS encryption
      - The client does not have an IP address yet, and UDP supports subnet-wide broadcast without a prior handshake
      - TCP is too fast for Wi-Fi
      - DHCP runs on top of HTTP/2
    correct: 1
    explanation: TCP requires two known IP addresses to complete a handshake; UDP can broadcast a discovery datagram to the entire local subnet before the client has an IP.
  - prompt: What is TCP head-of-line (HoL) blocking?
    options:
      - A firewall blocking port 80
      - A single lost segment forcing the receiver's TCP stack to hold back all subsequent already-arrived segments until the missing one is retransmitted
      - A server running out of disk space
      - A DNS cache entry expiring
    correct: 1
    explanation: Because TCP presents a single ordered byte stream, one dropped packet stalls every multiplexed HTTP/2 stream sharing that TCP connection.
  - prompt: Why is HTTP/3 built on QUIC over UDP instead of TCP?
    options:
      - UDP encrypts traffic automatically without TLS
      - QUIC implements independent multiplexed streams and integrated TLS 1.3 in user space over UDP, eliminating cross-stream TCP head-of-line blocking and cutting handshake RTTs
      - TCP cannot carry JSON payloads
      - UDP has built-in congestion control that TCP lacks
    correct: 1
    explanation: QUIC runs over UDP so a dropped packet only pauses its own stream, combines transport + TLS 1.3 setup into 1 RTT (or 0 RTT on resume), and migrates cleanly across Wi-Fi and cellular networks.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import TcpFlow from '#lib/diagrams/TcpFlow.svelte';
	import UdpFlow from '#lib/diagrams/UdpFlow.svelte';
</script>

IP delivers packets between _machines_ on a best-effort basis; the **Transport layer (L4)** delivers data between specific _processes_ using 16-bit **ports**. **TCP** and **UDP** are the two foundational transport protocols: TCP builds a reliable, ordered, congestion-controlled byte stream at the cost of handshake and retransmission latency, while UDP hands you raw, minimal-overhead datagrams so you can prioritize speed or build custom transport behavior like QUIC.

## What it is

Both protocols sit directly above IP and add **port numbers** (0–65535) so a single server IP can run a web server on port `443`, SSH on port `22`, and Postgres on port `5432` simultaneously. Beyond ports, their philosophies diverge sharply:

- **<Term id="tcp">TCP</Term> (Transmission Control Protocol)** is **connection-oriented** and **stream-oriented**. Before exchanging data, client and server establish a tracked session identified by the 4-tuple `(src IP, src port, dst IP, dst port)`. TCP guarantees that every byte arrives intact, without duplicates, and in the exact order sent — automatically handling packet loss, reordering, and network congestion. <Src id="primer" />
- **<Term id="udp">UDP</Term> (User Datagram Protocol)** is **connectionless** and **message-oriented**. Each write produces one self-contained **datagram** wrapped in a tiny **8-byte header** (source port, destination port, length, checksum). UDP checks that a datagram was not corrupted in transit, and nothing else: datagrams can vanish, arrive duplicated, or arrive out of order, and UDP performs no congestion control on its own. <Src id="primer" />

| Property                  | TCP                                  | UDP                                   |
| ------------------------- | ------------------------------------ | ------------------------------------- |
| Connection setup          | 3-way handshake (1 RTT)              | None (0 RTT)                          |
| Header size               | 20–60 bytes                          | 8 bytes                               |
| Delivery & ordering       | Guaranteed, in-order byte stream     | Best-effort, independent datagrams    |
| Retransmission            | Automatic (RTO + fast retransmit)    | None (application decides)            |
| Flow & congestion control | Built in (`rwnd`, `cwnd`, CUBIC/BBR) | None (application must add if needed) |
| Broadcast / multicast     | Not supported                        | Supported (used by DHCP, mDNS)        |

## How it works

### TCP handshake, reliability, and retransmission

A TCP session opens with a **three-way handshake**: the client sends `SYN` with its initial sequence number, the server responds `SYN-ACK` with its own sequence number, and the client replies `ACK`. <Src id="wiki-tcp" /> That synchronization costs **1 full RTT** before the first application byte can be delivered (or 2 RTTs once TLS 1.3 is stacked on top).

Once open, TCP achieves reliability through four tightly coupled mechanisms: <Src id="primer" />

1. **Sequence numbers and checksums:** Every byte in the stream has a sequence number, and every segment carries a checksum to detect bit corruption.
2. **Acknowledgements (ACKs):** The receiver continuously reports the next contiguous byte offset it expects.
3. **Retransmission:** If an ACK does not arrive before the **Retransmission Timeout (RTO)** expires — or if the sender receives **3 duplicate ACKs** signaling a gap (**fast retransmit**) — the sender resends the missing segment. After repeated timeouts, TCP drops the connection and notifies the application.
4. **Ordered delivery:** If segment 2 is lost while segments 3 and 4 arrive safely, the receiver's kernel holds 3 and 4 in its receive buffer and refuses to expose them to the application until segment 2 arrives.

<TcpFlow />

### Flow control, congestion control, and head-of-line blocking

Reliability alone is not enough — a fast sender can still overwhelm either the receiver's memory or a shared router in the middle of the internet. TCP solves both separately: <Src id="hpbn" />

- **Flow control (protecting the receiver):** Every ACK advertises the receiver's free buffer space as the **receive window (`rwnd`)**. The sender never puts more unacknowledged bytes in flight than `rwnd`.
- **Congestion control (protecting the network):** The sender maintains a **congestion window (`cwnd`)** and caps in-flight bytes at `min(rwnd, cwnd)`. New connections start cautiously with **TCP Slow Start** — typically an **Initial Window of 10 segments (`IW10`, ~14.6 KB)** — and double `cwnd` every RTT until hitting a loss or delay threshold, where algorithms like **CUBIC** or **BBR** pace traffic smoothly.

The hidden cost of TCP's strict in-order byte stream is **head-of-line (HoL) blocking**. Even if you multiplex 50 independent HTTP/2 requests over a single TCP connection, TCP has no idea those streams are separate: one dropped packet stalls _all 50 streams_ inside the kernel buffer until the retransmission completes.

<SocraticStep
label="Predict TCP vs. UDP under packet loss"
prompt="You are building a live voice-and-video call app (like Zoom or Discord) for mobile users on spotty 4G networks with 2% packet loss and 80 ms RTT. Why does running raw live audio frames over TCP make calls feel laggy and stuttery compared to UDP?"
options={[
'When a single audio packet drops, TCP pauses delivery of all newer audio packets behind it (head-of-line blocking) and waits 1+ RTT to retransmit stale audio while cutting its congestion window — whereas UDP lets the app skip or interpolate the 20 ms glitch and keep playing fresh audio immediately',
'Because TCP cannot transmit binary audio bytes',
'Because UDP guarantees 0% packet loss on 4G networks'
]}
correct={0}
nudge="In a live conversation, is a 20 ms audio slice from 300 ms ago still useful by the time TCP retransmits it — and what happens to the _new_ audio packets waiting behind it in the kernel buffer?"
devilsAdvocate={{
		prompt: 'If UDP avoids head-of-line blocking, why did the web adopt **QUIC (HTTP/3)** over UDP instead of just using plain UDP for web pages?',
		options: [
			'Web pages STILL need reliability, encryption, and congestion control — QUIC implements those in user space over UDP *per stream*, so a lost packet only stalls its own stream instead of the whole connection',
			'Because plain UDP is illegal on port 443'
		],
		correct: 0,
		note: 'UDP is not just for "fire and forget" media — it is also the substrate for modern custom transports like QUIC that fix TCP’s ossified kernel limitations.'
	}}
>

In real-time media and fast-paced games, **freshness beats completeness**: a late packet is worse than a lost packet. Over UDP, the application controls its own jitter buffer, forward error correction, or selective retransmission without being held hostage by TCP's kernel-level ordering. <Src id="primer" />

</SocraticStep>

### How UDP works and why broadcast matters

UDP skips handshakes, sequence numbers, and per-connection kernel state completely. The sender simply hands a datagram to the OS, which attaches an 8-byte header and fires it straight into IP. If a router drops datagram 2, the receiver never knows it existed and immediately reads datagram 3.

<UdpFlow />

Because UDP is connectionless, it also supports **broadcast** (one-to-all on a local subnet) and **multicast** (one-to-many). That is why **DHCP** runs over UDP: when a laptop first connects to Wi-Fi, it has no <Term id="ip-address">IP address</Term> yet, so it broadcasts a UDP `DHCPDISCOVER` datagram to `255.255.255.255` — something impossible for TCP, which requires a handshake between two unicast IPs. <Src id="primer" />

### Connection state, memory, and connection pooling

Every open TCP connection consumes real kernel resources on both ends: a **<Term id="file-descriptor">file descriptor</Term>**, a socket control block, and send/receive buffers (often 16 KB–128 KB+ per socket depending on traffic and kernel autotuning). Keeping tens of thousands of connections open between web server worker threads and a cache like memcached or a database consumes gigabytes of RAM and triggers context-switching overhead. <Src id="primer" />

Conversely, opening and closing a _new_ TCP connection for every internal request is often even worse: each request pays a handshake RTT, starts cold at `IW10` slow start, and leaves closed client sockets lingering in the **`TIME_WAIT`** state for 30–60 seconds (preventing delayed packets from corrupting a future connection on the same port).

<SocraticStep
label="Diagnose a short-lived connection storm"
prompt="A fleet of API servers makes 15,000 requests/second to an internal Postgres/Redis proxy, opening a brand-new TCP connection for every single request and closing it right after. Within seconds, latency spikes and new connections fail with `EADDRNOTAVAIL`. What caused the outage and what fixes it?"
options={[
'Opening and closing 15,000 connections/s burns handshake CPU/RTT and rapidly fills all ~28,000–60,000 ephemeral ports with sockets lingering in `TIME_WAIT`; switching to a **persistent connection pool** (keep-alive) fixes both',
'TCP has a hard limit of 100 requests per second per server',
'Switching to IPv6 automatically removes the TCP three-way handshake'
]}
correct={0}
nudge="If a client opens 5,000 connections/s to the same backend IP:port and each closed socket stays in `TIME_WAIT` for 60 seconds, how many ephemeral ports are occupied at steady state (`5,000 × 60`)?"
devilsAdvocate={{
		prompt: 'Once you add a connection pool, why should you STILL cap its maximum size (say 50–200 connections per service instance) instead of letting it grow unbounded?',
		options: [
			'Unbounded pools let traffic spikes exhaust database memory, file descriptors, and CPU via lock contention — bounded pools enforce back pressure and keep the backend healthy',
			'Because TCP forbids more than 50 connections per machine'
		],
		correct: 0,
		note: 'Connection pooling solves both extremes: avoiding per-request handshake/TIME_WAIT storms AND capping peak concurrency on stateful backends.'
	}}
>

**Connection pooling** (and HTTP keep-alive) amortizes the TCP handshake and slow-start ramp across thousands of requests while capping socket memory and file descriptors on stateful backends like Postgres, MySQL, and memcached. <Src id="primer" />

</SocraticStep>

## Worked example

You are tuning a backend service that transfers **2 MB** product-catalog snapshots from an origin in Frankfurt to an edge cache in New York over a **100 Mbps** dedicated link with **80 ms RTT**.

**Step 1, compute the Bandwidth-Delay Product (BDP).** To keep a 100 Mbps pipe completely full across an 80 ms RTT, how many megabytes of unacknowledged data must be "in flight" on the wire at once? (Use `100 Mbps = 12.5 MB/s`.)

<Checkpoint
	prompt="A link has bandwidth 100 Mbps (12.5 MB/s) and round-trip time 80 ms (0.08 s). What is the Bandwidth-Delay Product (BDP) — the amount of data in flight needed to fill the pipe — in megabytes (MB)?"
	answer={1}
	unit="MB"
	tolerance={0.05}
	nudge="Multiply bandwidth in bytes per second (`12.5 MB/s`) by RTT in seconds (`0.08 s`)."
	explanation="`12.5 MB/s × 0.08 s = 1.0 MB` of unacknowledged data must stay in flight to saturate the 100 Mbps link. If TCP's receive window (`rwnd`) is capped at 64 KB, throughput stalls at `64 KB / 0.08 s = 6.4 Mbps` — wasting 93% of the link!"
/>

**Step 2, see how TCP Slow Start penalizes cold connections.** Even with TCP window scaling enabled (`rwnd >= 1 MB`), a **brand-new** TCP connection starts with `IW10` (~14.6 KB) and doubles `cwnd` once per 80 ms RTT:

| RTT           | Time elapsed |      Window (`cwnd`) | Cumulative bytes sent |
| ------------- | -----------: | -------------------: | --------------------: |
| 1 (Handshake) |        80 ms |   0 KB (`SYN`/`ACK`) |                  0 KB |
| 2             |       160 ms |               ~15 KB |                 15 KB |
| 3             |       240 ms |               ~30 KB |                 45 KB |
| 4             |       320 ms |               ~60 KB |                105 KB |
| 5             |       400 ms |              ~120 KB |                225 KB |
| 6             |       480 ms |              ~240 KB |                465 KB |
| 7             |       560 ms |              ~480 KB |                945 KB |
| 8             |       640 ms | ~960 KB (~1 MB BDP!) |             ~1,905 KB |

Notice the punchline: a 2 MB transfer on a 100 Mbps pipe _should_ take **160 ms** at line rate, yet on a cold TCP connection it takes **~640 ms** (4× longer!) just waiting for the handshake and Slow Start to ramp `cwnd` up to the 1 MB BDP. Reusing a **warm, persistent connection** skips both the handshake and Slow Start completely.

**Step 3, check connection-pool memory.** Suppose 200 application servers talk to a memcached cluster.

- Without pooling (250 worker threads per server × 200 servers = **50,000** open TCP sockets at ~64 KB kernel buffers each): `50,000 × 64 KB ≈` **3.2 GB** of kernel RAM spent purely on idle sockets.
- With a connection pool of 20 connections per server (4,000 total sockets): `4,000 × 64 KB ≈` **256 MB** — a **12.5×** drop in socket memory with zero cold-start latency penalty.

## In the real world

- **QUIC and HTTP/3 (Google, Cloudflare, Meta).** Built on UDP (RFC 9000), QUIC moves reliable delivery, congestion control, and mandatory TLS 1.3 into user space. <Src id="rfc-9000" /> It solves TCP's cross-stream head-of-line blocking by giving each HTTP/3 request an independent stream, cuts combined transport + TLS setup to **1 RTT** (or **0 RTT** on resumed sessions), and uses a **Connection ID** instead of `(IP, port)` so mobile downloads survive switching from Wi-Fi to 5G without dropping.
- **WebRTC (Zoom, Discord, Google Meet).** Interactive video and voice apps run RTP/SRTP media streams over UDP, pairing them with application-level jitter buffers, Forward Error Correction (FEC), and adaptive bitrate control so audio stays under ~150 ms end to end even on lossy Wi-Fi.
- **DNS and DHCP.** Standard <Term id="dns">DNS</Term> queries fit in a single UDP datagram (1 RTT total, zero handshake overhead), falling back to TCP only when responses exceed packet size limits or for zone transfers. DHCP relies on UDP broadcast to assign IPs to newly booted devices.
- **PgBouncer and Envoy connection pools.** Production Postgres deployments almost never expose the database directly to thousands of microservice containers; a pooler like **PgBouncer** multiplexes thousands of lightweight client connections onto a few dozen warm backend TCP connections to Postgres.

## Trade-offs

- **Reliability and ordering (TCP) vs. minimal latency and freshness (UDP).** TCP eliminates an entire class of data-corruption and ordering bugs for free, at the cost of handshake RTTs, retransmission stalls, and head-of-line blocking. UDP gives lowest latency and full control, at the cost of building your own reliability or accepting packet loss.
- **Built-in kernel congestion control (TCP) vs. custom transport (UDP/QUIC).** TCP is battle-tested and hardware-offloaded in every OS NIC, making it very CPU-efficient at 100 Gbps. User-space QUIC over UDP evolves rapidly and eliminates HoL blocking, but uses more CPU per gigabit and occasionally requires a TCP/HTTP/2 fallback when strict corporate firewalls block UDP port 443.
- **Persistent connection pools vs. per-request connections.** Pools eliminate handshakes, Slow Start, and `TIME_WAIT` exhaustion, but require careful sizing, idle-timeout tuning, and health checks so dead connections do not linger behind silent firewall drops.

## Interview tips

- **Default to TCP (via <Term id="http">HTTP</Term>, gRPC, or <Term id="websocket">WebSocket</Term>)** for APIs, databases, payments, and messaging. Reach for **UDP** specifically for real-time audio/video (WebRTC), fast-paced multiplayer games, telemetry/metrics firehoses, or DNS/DHCP — and state _why_ ("late data is worse than lost data").
- **Proactively mention connection pooling and keep-alive** whenever microservices talk to databases, caches, or downstream APIs. Call out the exact costs avoided: 1 RTT TCP handshake, 1 RTT TLS handshake, Slow Start ramp, and `TIME_WAIT` port exhaustion.
- **Bring up QUIC / HTTP/3** when discussing mobile clients or lossy networks: explain that QUIC runs over UDP to fix TCP's head-of-line blocking and enable Wi-Fi-to-cellular connection migration.
- **Keep flow control and congestion control distinct:** flow control (`rwnd`) protects the _receiver_; congestion control (`cwnd`) protects the _network_.

**Common mistakes:**

- **Assuming UDP is "faster" because its packets fly faster through fiber** — both ride the exact same IP/fiber links; UDP is lower-latency because it skips the handshake, ordering delays, and retransmissions.
- **Forgetting that HTTP/2 over TCP still suffers from TCP head-of-line blocking** — HTTP/2 fixed _application-layer_ HoL blocking, not _transport-layer_ HoL blocking.
- **Saying "just use UDP" for a chat or notification app** — text chat needs reliable, ordered delivery (use TCP / WebSocket / SSE); save UDP for live voice/video/games.
- **Ignoring socket limits (`ulimit -n`), `TIME_WAIT`, and kernel buffer memory** when designing a system with 100,000+ concurrent connections.

## Common follow-up questions

### What is TCP head-of-line blocking, and how does QUIC (HTTP/3) eliminate it?

<FollowUpProbe>

TCP exposes one single ordered byte stream to the application. When HTTP/2 multiplexes 20 parallel requests onto one TCP connection and a single IP packet carrying bytes for Stream #1 is dropped, the receiver's OS kernel must hold back already-arrived packets for Streams #2 through #20 until Stream #1's lost packet is retransmitted. **QUIC** runs over UDP and tracks sequence numbers **independently per stream**: if a packet for Stream #1 drops, only Stream #1 pauses while Streams #2 through #20 are delivered immediately.

</FollowUpProbe>

### What is the difference between TCP flow control and TCP congestion control?

<FollowUpProbe>

**Flow control** is an end-to-end mechanism that prevents a fast sender from overflowing a slow _receiver's_ memory buffer; the receiver advertises its remaining buffer space (`rwnd`) in every ACK header. **Congestion control** prevents a sender from overwhelming intermediate _routers and links_ in the shared network; the sender tracks a congestion window (`cwnd`) using algorithms like CUBIC (loss-based) or BBR (bottleneck-bandwidth and RTT-based) and caps unacknowledged in-flight bytes at `min(rwnd, cwnd)`.

</FollowUpProbe>

### What is `TIME_WAIT`, and why can short-lived TCP connections exhaust ports?

<FollowUpProbe>

When the active closer finishes a TCP connection (`FIN` / `ACK`), the OS keeps that 4-tuple `(src IP, src port, dst IP, dst port)` in **`TIME_WAIT`** for `2 × MSL` (typically 60 seconds on Linux) so any stray delayed packets from the old session cannot be mistaken for a brand-new connection on the same port. If a client opens and closes 2,000 short-lived connections per second to the same backend IP and port, `2,000 × 60 = 120,000` sockets try to occupy `TIME_WAIT` — exceeding the ~28,000–60,000 ephemeral port range and failing new connections with `EADDRNOTAVAIL`. Persistent connection pools eliminate the problem.

</FollowUpProbe>

### Why does DNS normally use UDP, and when does it fall back to TCP?

<FollowUpProbe>

A typical DNS query and answer fit inside a single tiny packet (under 512 bytes historically, or ~1,232 bytes with EDNS0). Using UDP completes the lookup in **1 RTT** with zero handshake or server-side connection state, allowing resolvers to answer millions of queries per second. DNS automatically falls back to **TCP** when a response is truncated (too large for one UDP packet, e.g., large DNSSEC signatures or many records) or for full zone transfers (`AXFR`) between nameservers.

</FollowUpProbe>

## Go deeper

- [Ilya Grigorik: High Performance Browser Networking — Building Blocks of TCP](https://hpbn.co/building-blocks-of-tcp/): thorough engineering breakdown of the 3-way handshake, Slow Start, BDP, and head-of-line blocking.
- [IETF RFC 9000: QUIC — A UDP-Based Multiplexed and Secure Transport](https://datatracker.ietf.org/doc/html/rfc9000): the official specification explaining how QUIC builds independent streams, 1-RTT/0-RTT setup, and connection migration on UDP.
- [Cloudflare Blog: The Road to QUIC](https://blog.cloudflare.com/the-road-to-quic/): practical production look at why TCP ossification pushed HTTP/3 onto UDP and the real-world latency gains.

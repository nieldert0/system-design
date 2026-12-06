---
slug: how-the-internet-works
title: How the internet works
section: networking
upgraded: true
socratic: true
readFirst:
  - latency-vs-throughput
sources:
  - id: mdn
    title: MDN Web Docs, How does the Internet work?
    url: https://developer.mozilla.org/en-US/docs/Learn_web_development/Howto/Web_mechanics/How_does_the_Internet_work
    license: CC BY-SA 2.5
    use: reworded
  - id: wiki-ip
    title: Wikipedia, Internet Protocol
    url: https://en.wikipedia.org/wiki/Internet_Protocol
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-osi
    title: Wikipedia, OSI model
    url: https://en.wikipedia.org/wiki/OSI_model
    license: CC BY-SA 4.0
    use: reworded
  - id: hpbn
    title: Ilya Grigorik, High Performance Browser Networking
    url: https://hpbn.co/
    license: CC BY-NC-ND 4.0
    use: reworded
quiz:
  - prompt: What does an IP address identify?
    options:
      - A web page
      - A network interface on a machine, so packets can be routed to it
      - A user account
      - A DNS server only
    correct: 1
    explanation: IP addresses label network interfaces so routers know which network and host to forward packets toward.
  - prompt: What does the Internet Protocol (IP) promise about packet delivery?
    options:
      - Every packet arrives intact and in order
      - Nothing; it is best effort, and packets can be lost, duplicated, or reordered
      - Packets arrive within 100 ms
      - Packets are encrypted end to end
    correct: 1
    explanation: IP is intentionally stateless and best effort. Reliability and ordering come from higher layers such as TCP or QUIC.
  - prompt: In which layer of the four-layer internet model does HTTP live?
    options:
      - Link
      - Internet (network)
      - Transport
      - Application
    correct: 3
    explanation: HTTP is an application-layer protocol that rides on top of a transport protocol like TCP or QUIC.
  - prompt: What does an intermediate internet router do when a packet arrives?
    options:
      - Decrypts the TLS payload to read the URL
      - Looks up the destination IP prefix in its routing table and forwards the packet one hop closer
      - Reserves a dedicated physical wire for the entire session
      - Translates domain names to IP addresses
    correct: 1
    explanation: Routers inspect the Layer 3 destination IP address and forward each packet independently to the next hop.
  - prompt: Why does the speed of light in fiber matter for system design?
    options:
      - It does not matter once you buy 100 Gbps links
      - It sets a hard physical floor on latency (~200 km per ms one way), so cross-ocean round trips cost tens to hundreds of milliseconds regardless of bandwidth
      - It limits CPU clock frequency
      - It determines how many IPv4 addresses exist
    correct: 1
    explanation: Buying more bandwidth widens the pipe but cannot shorten the propagation delay dictated by distance and the speed of light in glass.
  - prompt: What is encapsulation in a layered network stack?
    options:
      - Compressing JSON payloads with gzip
      - Each layer wrapping the payload from the layer above in its own header before handing it down
      - Hiding private fields in a class
      - Splitting a database across shards
    correct: 1
    explanation: An HTTP message is wrapped in a TCP segment, then an IP packet, then an Ethernet or Wi-Fi frame; the receiver unwraps each header in reverse.
  - prompt: Why can an L7 load balancer route `/api/*` and `/images/*` to different backend fleets while an L4 load balancer cannot?
    options:
      - L4 load balancers do not support IPv4
      - L7 load balancers terminate TLS and parse HTTP headers and paths, whereas L4 load balancers only inspect IP addresses and TCP/UDP ports
      - L4 load balancers can only route UDP traffic
      - L7 load balancers bypass routers
    correct: 1
    explanation: URL paths live in the Layer 7 HTTP header; an L4 proxy stops at Layer 3/4 (IP and port) and forwards raw byte streams without reading HTTP.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import PageLoadFlow from '#lib/diagrams/PageLoadFlow.svelte';
</script>

The internet is a global, packet-switched network of networks. Machines receive numeric addresses, messages are sliced into small packets, and independent routers forward each packet hop by hop until it reaches its destination — bounded always by the speed of light.

## What it is

At its core, the internet is not one giant wire or one company's network. It is millions of independently operated networks — home Wi-Fi LANs, corporate offices, university campuses, mobile carriers, and cloud data centers — stitched together by specialized forwarding machines called **routers**. <Src id="mdn" /> Each large organization's network is an **Autonomous System (AS)** that peers with neighboring networks to exchange traffic.

Rather than reserving a dedicated circuit between caller and receiver (the way old telephone networks worked), the internet uses **packet switching**: every message is broken into discrete chunks called **packets** (typically up to ~1,500 bytes on Ethernet). Packets from thousands of unrelated users share the same fiber links, and different packets from the same download can even take different paths if a link fails mid-transfer.

Every network interface needs an **<Term id="ip-address">IP address</Term>** so routers know where to deliver packets. Today two versions coexist:

- **IPv4** uses 32-bit addresses written as four octets (for example `203.0.113.42`), giving roughly 4.3 billion total addresses — far fewer than the world's devices. To stretch IPv4, private networks use reserved **RFC 1918** ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) behind **Network Address Translation (NAT)**, which rewrites private IP/port pairs onto a shared public IP at the network edge.
- **IPv6** uses 128-bit addresses (for example `2001:db8::1`), providing roughly `3.4 × 10^38` addresses so every device and container can have a globally routable address without NAT.

The **Internet Protocol (IP)** itself is deliberately **best effort**: it makes zero promises that a packet will arrive, arrive only once, or arrive in order. <Src id="wiki-ip" /> This design reflects the **end-to-end principle**: keep the core routers fast, stateless, and simple so they can forward billions of packets per second, and push reliability, ordering, and encryption out to the endpoints at the edges.

## How it works

### The four-layer model and why L4 vs. L7 matters

Networking is organized into **layers**, where each layer performs one well-defined job and builds on the layer below it without needing to know its internal mechanics. <Src id="wiki-osi" /> In practice, internet engineering uses the four-layer **TCP/IP model**:

| Layer       | OSI equivalent | Job                                                                | Examples                                                           |
| ----------- | -------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Application | L5–L7          | Application semantics, requests, and payloads                      | <Term id="http">HTTP</Term>, <Term id="dns">DNS</Term>, gRPC, SMTP |
| Transport   | L4             | Process-to-process ports, streams, reliability, congestion control | <Term id="tcp">TCP</Term>, <Term id="udp">UDP</Term>, QUIC         |
| Internet    | L3             | Logical addressing and hop-by-hop routing across networks          | IPv4, IPv6, ICMP                                                   |
| Link        | L1–L2          | Framing bits on one local physical medium                          | Ethernet, Wi-Fi, LTE/5G                                            |

The older seven-layer **OSI model** splits the top and bottom layers more finely. You rarely need to recite all seven names in an interview, but engineers use its layer numbers daily as shorthand: **L3** means IP routing, **L4** means TCP/UDP connections (IP + port), and **L7** means application-level protocols like HTTP. <Src id="wiki-osi" />

### Encapsulation, headers, and MTU

When your application sends an HTTP request, the operating system hands it down the stack. Each layer wraps the payload from the layer above in its own header — a process called **encapsulation**:

1. **Application (L7):** Produces the HTTP request bytes (`GET /orders HTTP/1.1 ...`), encrypted inside a <Term id="tls">TLS</Term> record for HTTPS.
2. **Transport (L4):** Slices the byte stream into segments and adds a TCP header (source port, destination port, sequence number, checksum).
3. **Internet (L3):** Wraps each segment in an IP header (source IP, destination IP, TTL hop limit).
4. **Link (L2):** Wraps the IP packet in an Ethernet or Wi-Fi frame (source/destination MAC addresses for the _next single hop_ only).

Standard Ethernet frames carry a **Maximum Transmission Unit (MTU)** of **1,500 bytes** of IP payload. Subtract a 20-byte IPv4 header and a 20-byte TCP header and you get a **Maximum Segment Size (MSS)** of **1,460 bytes** of application data per packet. At every router hop, the Link (L2) frame header is stripped and replaced with a new L2 header for the next wire, while the L3 IP addresses stay intact from source to destination (unless rewritten by NAT or a proxy). When the packet reaches the destination server, each layer strips its own header in reverse order until the application reads the original HTTP request.

<SocraticStep
label="Reason about L4 vs. L7 visibility"
prompt="You operate a fleet behind a single public endpoint. You want requests for `/api/payments` to route to your Payments cluster and requests for `/static/logo.png` to route to an object-storage proxy. Can an L4 (TCP) load balancer perform this routing?"
options={[
'No — URL paths live inside the encrypted L7 HTTP request; an L4 load balancer only sees L3/L4 headers (IPs and ports), so you need an L7 load balancer that terminates TLS and parses HTTP',
'Yes — TCP headers include a URL path field for routing',
'Yes — routers at L3 read the HTTP path automatically'
]}
correct={0}
nudge="Walk down the encapsulated packet from outside to inside. Which layer contains the HTTP path `/api/payments`, and is it even readable before TLS is decrypted?"
devilsAdvocate={{
		prompt: 'If L7 load balancers can inspect URLs, headers, and cookies, why do companies still put L4 load balancers in front of them?',
		options: [
			'L4 load balancers do not terminate TLS or parse HTTP, so they handle far higher packet rates with lower CPU and latency — and they work for non-HTTP protocols like raw database or game traffic',
			'Because L7 load balancers cannot use IP addresses'
		],
		correct: 0,
		note: 'Many production stacks layer both: an L4 balancer (like AWS NLB or Maglev) absorbs massive traffic and spreads TCP flows across an L7 reverse-proxy tier (like Envoy or NGINX).'
	}}
>

Because encapsulation hides upper-layer payloads inside lower-layer packets (and TLS encrypts L7 completely), a network device can only make decisions based on headers at or below its own layer. An **L4 <Term id="load-balancer">load balancer</Term>** routes solely on the 4-tuple `(src IP, src port, dst IP, dst port)` without decrypting TLS; an **L7 load balancer** terminates TLS, parses HTTP, and routes on hostnames, paths, headers, or cookies.

</SocraticStep>

### Hop-by-hop routing, BGP, and a full page load

How does a router in London know which fiber cable leads toward a server in Virginia? Inside a single organization, internal routing protocols (like OSPF) map local links. Across the global internet, Autonomous Systems exchange reachability announcements using the **Border Gateway Protocol (BGP)** — essentially advertising _"to reach IP prefix `198.51.100.0/24`, send packets through my network."_ Each router compiles these announcements into a fast hardware forwarding table and performs a **longest-prefix match** on every incoming packet's destination IP.

Putting every layer together, a typical browser page load unfolds in four stages:

1. **Name resolution:** The browser asks <Term id="dns">DNS</Term> to translate `api.example.com` into an IP address (for example `203.0.113.10`).
2. **Connection & security setup:** The browser opens a <Term id="tcp">TCP</Term> connection to port `443` on that IP (1 round trip) and negotiates a <Term id="tls">TLS</Term> 1.3 encrypted session (1 more round trip).
3. **Request forwarding:** The browser writes an encrypted HTTP `GET` request. Routers forward the resulting IP packets hop by hop across networks to the origin server.
4. **Response & render:** The server sends back the HTTP response packets, which traverse routers back to the browser.

<PageLoadFlow />

### Physics sets the latency floor

No networking trick can outrun physics. In a vacuum, light travels at roughly **300 km/ms**. Inside optical glass fiber (refractive index ~1.5), light slows to roughly **200 km/ms**, and real fiber routes curve around oceans and mountain ranges rather than following straight lines. <Src id="hpbn" />

That means a one-way trip across 5,000 km takes at least **25 ms**, and a full **round-trip time (RTT)** costs at least **50 ms** — often **80–150 ms** across oceans once router queuing and non-straight cable paths are included. Crucially, **<Term id="bandwidth">bandwidth</Term>** (bits per second, the width of the pipe) and **<Term id="latency">latency</Term>** (time for one bit to cross, the length of the pipe) are independent.

<SocraticStep
label="Diagnose a bandwidth vs. latency trap"
prompt="A mobile app in Sydney makes 8 sequential small JSON API calls (each 2 KB) to a backend in Virginia (160 ms RTT) to render its home screen, taking ~1.3 seconds. A teammate proposes upgrading the backend datacenter's internet uplink from 10 Gbps to 100 Gbps. How much faster will the home screen load?"
options={[
'Almost zero improvement — 2 KB takes microseconds to serialize at 10 Gbps, so 99%+ of the 1.3 seconds is spent waiting on 8 sequential 160 ms propagation round trips',
'10x faster (~130 ms) because bandwidth increased 10x',
'2x faster because TCP halves its handshake time on 100 Gbps links'
]}
correct={0}
nudge="Compare two times: how long does it take to push 2 KB onto a 10 Gbps wire vs. how long does light take to cross the Pacific Ocean 8 times?"
devilsAdvocate={{
		prompt: 'When DOES upgrading bandwidth from 10 Gbps to 100 Gbps dramatically improve user-visible completion time?',
		options: [
			'When transferring large bulk payloads (multi-gigabyte ML checkpoints, video backups, or saturated links with queuing) where serialization time dominates over RTT',
			'Whenever requests are under 1 KB'
		],
		correct: 0,
		note: 'Small chatty RPCs are RTT-bound (fix by batching, parallelizing, or moving servers closer); bulk transfers and congested links are bandwidth-bound.'
	}}
>

Once your link is not congested, adding bandwidth barely moves <Term id="latency">latency</Term> for small requests. To cut latency on geographically distant traffic, you must either **eliminate round trips** (connection reuse, HTTP/2 multiplexing, batching, TLS session resumption) or **shrink physical distance** by placing servers, read replicas, and <Term id="cdn">CDNs</Term> closer to users. <Src id="hpbn" />

</SocraticStep>

## Worked example

Suppose a user in **Tokyo** opens your web app for the first time, and your origin server runs in **us-east-1 (Virginia)**. The submarine fiber path between Tokyo and Virginia is roughly **11,000 km**. Assume light in fiber travels at **200 km/ms**, DNS is already cached at the local ISP (10 ms), and server compute takes **15 ms**.

**Step 1, compute the physical RTT floor.** First calculate how long a single round trip takes purely from fiber propagation delay (ignoring router queuing).

<Checkpoint
	prompt="At 200 km/ms in optical fiber, what is the minimum round-trip time (RTT, there and back) across an 11,000 km fiber path?"
	answer={110}
	unit="ms"
	tolerance={0.05}
	nudge="One-way propagation is `11,000 km / 200 km/ms = 55 ms`. A round trip travels there AND back, so multiply by 2."
	explanation="One-way delay is `11,000 / 200 = 55 ms`, so 1 RTT is `2 × 55 = 110 ms` (in practice ~150–170 ms with router hops and queuing)."
/>

**Step 2, count the cold-start round trips.** With an idealized 110 ms RTT (real-world ~150 ms), watch how quickly round trips stack up before the user sees a single byte of HTML:

| Step                                 | Network cost                      | Time (at 150 ms real RTT) |
| ------------------------------------ | --------------------------------- | ------------------------: |
| Local ISP DNS cache hit              | 1 local RTT                       |                     10 ms |
| TCP three-way handshake              | 1 origin RTT                      |                    150 ms |
| TLS 1.3 handshake                    | 1 origin RTT                      |                    150 ms |
| HTTP `GET /` + server render (15 ms) | 1 origin RTT + 15 ms              |                    165 ms |
| **Total Time to First Byte (TTFB)**  | **3 origin RTTs + DNS + compute** |                **475 ms** |

Half a second is already gone before the browser even starts parsing HTML or fetching CSS and JavaScript! And if those assets require a _second_ sequential round trip on a cold connection, TTFB easily crosses a full second.

**Step 3, terminate at a Tokyo edge PoP.** Now place a **CDN / edge <Term id="reverse-proxy">reverse proxy</Term>** in Tokyo (20 km from the user, ~6 ms local RTT):

- TCP and TLS handshakes now terminate in Tokyo: `2 × 6 ms = 12 ms` instead of `300 ms`.
- If the asset is cached at the edge, total TTFB drops from **475 ms** to **~28 ms**.
- Even for a dynamic uncacheable API call, the edge already holds **warm, persistent TCP/TLS connections** to Virginia, so it pays only **1 origin RTT** instead of 3 — dropping TTFB from **475 ms** to roughly **~185 ms**.

## In the real world

- **Cloudflare and Anycast BGP.** Global edge networks like Cloudflare, Fastly, and Google Public DNS (`8.8.8.8`) announce the _exact same IP prefix_ via BGP from hundreds of Points of Presence (PoPs) worldwide — a technique called **Anycast**. Internet routers automatically send each user's packets to the topologically closest PoP, giving automatic geographic routing and DDoS absorption without changing DNS records.
- **AWS VPCs, RFC 1918 subnets, and NAT Gateways.** Inside a cloud VPC, thousands of application servers and database nodes live on private IPv4 addresses (`10.x.x.x`) that are unreachable from the public internet. Outbound calls to external APIs flow through a **NAT Gateway**, which maps internal `(private IP, port)` pairs onto a public IP. At high concurrency, teams hit NAT port exhaustion (~55,000 concurrent connections per destination IP per public IP) and must attach additional Elastic IPs or move to IPv6.
- **Submarine cables and Netflix Open Connect.** Over 98% of intercontinental internet traffic rides on undersea fiber-optic cables. Because pushing 4K video across trans-oceanic links is both slow and expensive, Netflix deploys physical **Open Connect** cache appliances directly inside local ISPs so 95%+ of video bytes never cross the public backbone at all.
- **BGP route leaks and outages.** Because BGP historically trusted peer announcements, a single misconfigured router accidentally announcing another company's IP prefixes can blackhole global traffic for minutes to hours. Modern networks deploy **RPKI (Resource Public Key Infrastructure)** to cryptographically verify which Autonomous System is authorized to originate each IP prefix.

## Trade-offs

- **Layered abstraction vs. overhead and visibility.** Layering lets you swap Wi-Fi for 5G or Ethernet without rewriting a single line of HTTP code. The cost is per-packet header overhead (~40–60 bytes per segment) and information hiding — for example, TCP cannot tell whether a dropped packet was caused by network congestion or a noisy Wi-Fi radio.
- **Stateless best-effort core (IP) vs. endpoint complexity.** Keeping routers stateless is why the internet scales to billions of devices and automatically routes around cut cables. The trade-off is that endpoints must implement retransmission, congestion control, and encryption themselves (in TCP, TLS, or QUIC).
- **L4 vs. L7 proxies.** L4 proxies are blazingly fast and protocol-agnostic, but blind to application content. L7 proxies unlock URL routing, auth checks, rate limiting, and HTTP caching, at the cost of TLS termination CPU and slightly higher per-hop latency.
- **Geographic proximity (CDNs, multi-region) vs. consistency complexity.** Moving servers close to users is the only way to beat the speed of light, but replicating mutable data across continents immediately introduces replication lag and cross-region consensus trade-offs.

## Interview tips

- **Frame answers by layer.** When an interviewer asks where a component sits, state the layer explicitly: "NLB operates at L4 (TCP/UDP); Envoy/ALB operates at L7 (HTTP); BGP/IP operate at L3."
- **Count round trips out loud.** Whenever a design feels slow, add up the RTTs: DNS + TCP (1 RTT) + TLS 1.3 (1 RTT) + HTTP (1 RTT). Show how keep-alive, connection pooling, HTTP/2 multiplexing, and edge termination eliminate wasted RTTs.
- **Cite the fiber rule of thumb.** Remember **~200 km/ms** one way (so roughly **50–150 ms** for cross-continent or cross-ocean RTT). It immediately justifies CDNs, edge TLS termination, and regional deployments with real physics rather than hand-waving.
- **Know the "type a URL" walkthrough cold.** Be ready to trace browser cache -> OS/recursive DNS -> TCP 3-way handshake -> TLS handshake -> L3 router hops -> L4/L7 load balancer -> app server -> response -> DOM render cleanly in 90 seconds.

**Common mistakes:**

- **Confusing bandwidth with latency** — assuming a 10 Gbps or 100 Gbps pipe will make a chatty cross-ocean RPC fast.
- **Saying IP guarantees delivery or ordering** — IP is strictly best effort; TCP (or QUIC) provides reliability.
- **Expecting an L4 load balancer to inspect HTTP paths or cookies** — L4 stops at IP and port and never decrypts TLS.
- **Forgetting NAT and private IPs in cloud architectures** — assuming every backend pod or database instance needs a public IPv4 address.

## Common follow-up questions

### What happens step by step when you type `https://example.com` into a browser and press Enter?

<FollowUpProbe>

1. **DNS resolution:** The browser checks its own cache, OS cache, and recursive resolver (which walks root -> `.com` TLD -> authoritative nameserver if uncached) to get `example.com`'s IP address.
2. **TCP handshake (1 RTT):** The browser sends `SYN` to port `443`, receives `SYN-ACK`, and replies `ACK`.
3. **TLS 1.3 handshake (1 RTT):** Browser and server agree on a cipher suite, verify the server's X.509 certificate, and derive symmetric session keys.
4. **HTTP request over IP:** The browser sends an encrypted `GET /` request, encapsulated in TCP, IP, and Link frames; intermediate routers forward packets hop by hop using the destination IP.
5. **Response & render:** The server (often via an L4/L7 load balancer or CDN edge) returns HTML, which the browser parses and uses to fetch subresources (CSS, JS, images) over reused connections.

</FollowUpProbe>

### How does NAT let thousands of private servers share one public IPv4 address, and what breaks at high scale?

<FollowUpProbe>

A **NAT gateway** maintains a translation table mapping each internal `(private IP, ephemeral source port)` to `(public IP, translated source port)` on outbound packets, and rewrites the destination back to the private IP on inbound replies. Because TCP/UDP ports are 16-bit integers (~64k usable ephemeral ports), a single public IP can hold at most ~55,000–64,000 concurrent connections to the **same** `(destination IP, destination port)` tuple before hitting **SNAT port exhaustion** and dropping new connections. At scale, teams attach multiple public IPs to the NAT gateway, use VPC endpoints for cloud services, or adopt IPv6.

</FollowUpProbe>

### What is Anycast, and how do global networks like Cloudflare or `1.1.1.1` use it?

<FollowUpProbe>

With **Unicast**, one IP address belongs to one server location. With **Anycast**, the same IP prefix is announced via BGP from dozens or hundreds of data centers worldwide. Every internet router's BGP table automatically picks the shortest path to the nearest data center announcing that prefix. If a data center goes down, it withdraws its BGP route and traffic seamlessly shifts to the next-closest site within seconds — providing both low-latency geographic routing and distributed DDoS absorption.

</FollowUpProbe>

### Why does the OSI model have 7 layers if internet engineers mostly use 4?

<FollowUpProbe>

The OSI model (1984) was a formal committee standard that separated Physical (L1) from Data Link (L2) and split Application into Session (L5), Presentation (L6), and Application (L7). The internet's TCP/IP stack evolved from real running code and merged L1–L2 into Link and L5–L7 into Application because protocols like HTTP and TLS handle sessions, encoding, and semantics together. Today engineers build on the 4-layer TCP/IP stack while borrowing OSI numbers (L2 switch, L3 router, L4 load balancer, L7 proxy) as concise shorthand.

</FollowUpProbe>

## Go deeper

- [Ilya Grigorik: High Performance Browser Networking (HPBN)](https://hpbn.co/): free online book covering the physics of latency, TCP, TLS, HTTP/2, HTTP/3, and mobile networks.
- [MDN Web Docs: How does the Internet work?](https://developer.mozilla.org/en-US/docs/Learn_web_development/Howto/Web_mechanics/How_does_the_Internet_work): clear foundational overview of packet switching, routers, and internet infrastructure.
- [Cloudflare Learning Center: What is BGP?](https://www.cloudflare.com/learning/security/glossary/what-is-bgp/): practical explanation of Autonomous Systems, inter-domain routing, and Anycast.

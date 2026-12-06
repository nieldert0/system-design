---
slug: http-https-tls
title: HTTP, HTTPS and TLS
section: networking
upgraded: true
socratic: true
readFirst:
  - tcp-and-udp
  - dns
sources:
  - id: primer
    title: The System Design Primer, Hypertext transfer protocol (HTTP)
    url: https://github.com/donnemartin/system-design-primer#hypertext-transfer-protocol-http
    license: CC BY 4.0
    use: copied
  - id: mdn-tls
    title: MDN Web Docs, Transport Layer Security (TLS)
    url: https://developer.mozilla.org/en-US/docs/Web/Security/Transport_Layer_Security
    license: CC BY-SA 2.5
    use: reworded
  - id: mdn-http
    title: MDN Web Docs, Evolution of HTTP
    url: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Evolution_of_HTTP
    license: CC BY-SA 2.5
    use: reworded
quiz:
  - prompt: What kind of protocol is HTTP?
    options:
      - A broadcast protocol
      - A request/response protocol between client and server
      - A routing protocol
      - A peer-to-peer file protocol
    correct: 1
    explanation: Clients send requests; servers send responses with content and status.
  - prompt: Which verb is idempotent but not safe?
    options:
      - GET
      - POST
      - PUT
      - PATCH
    correct: 2
    explanation: PUT replaces a resource, so repeating it gives the same result, but it changes state.
  - prompt: Why does idempotency matter for retries?
    options:
      - It does not
      - An idempotent request can be safely retried after a timeout without doing the work twice
      - It makes requests faster
      - It encrypts the request
    correct: 1
    explanation: If you don't know whether a request landed, you can retry only when repeating it is harmless.
  - prompt: What does TLS add to HTTP?
    options:
      - Compression only
      - Encryption, integrity and server authentication
      - Load balancing
      - Caching
    correct: 1
    explanation: HTTPS is HTTP over TLS, which encrypts traffic and proves the server's identity with a certificate.
  - prompt: What does TLS termination at a load balancer mean?
    options:
      - The load balancer drops TLS traffic
      - The load balancer decrypts TLS, so backends receive plain HTTP and are spared the crypto work
      - Certificates expire
      - The server closes the connection
    correct: 1
    explanation: Terminating TLS at the edge centralises certificates and offloads crypto from app servers.
  - prompt: What is a key improvement of HTTP/2 over HTTP/1.1?
    options:
      - It uses UDP
      - It multiplexes many requests over one connection
      - It removes headers
      - It drops TLS
    correct: 1
    explanation: HTTP/2 multiplexes streams on one TCP connection. HTTP/3 moves to QUIC over UDP.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import TlsHandshakeFlow from '#lib/diagrams/TlsHandshakeFlow.svelte';
</script>

HTTP is how browsers and services ask for things and get answers. HTTPS wraps HTTP inside an encrypted TLS tunnel — and understanding its methods, handshake round trips, and protocol versions directly governs both API safety and page-load latency.

## What it is

**<Term id="http">HTTP</Term>** is a method for encoding and transporting data between a client and a server. It is a request/response protocol: clients issue requests and servers issue responses with relevant content and completion status info about the request. HTTP is self-contained, allowing requests and responses to flow through many intermediate routers and servers that perform load balancing, caching, encryption, and compression. <Src id="primer" />

**HTTPS** is HTTP sent over **<Term id="tls">TLS</Term>**, which provides three security guarantees: **encryption** (eavesdroppers cannot read payloads), **integrity** (tampering in flight is detected), and **authentication** (through a certificate signed by a trusted Certificate Authority, the client verifies it is talking to the real server). <Src id="mdn-tls" />

## How it works

### Methods, safety, and idempotency

A basic HTTP request consists of a verb (method), a resource (endpoint), headers, and an optional body. Below are common HTTP verbs: <Src id="primer" />

| Verb   | Description                              | Idempotent* | Safe | Cacheable                               |
| ------ | ---------------------------------------- | ----------- | ---- | --------------------------------------- |
| GET    | Reads a resource                         | Yes         | Yes  | Yes                                     |
| POST   | Creates a resource or triggers a process | No          | No   | Yes if response contains freshness info |
| PUT    | Creates or replaces a resource           | Yes         | No   | No                                      |
| PATCH  | Partially updates a resource             | No          | No   | Yes if response contains freshness info |
| DELETE | Deletes a resource                       | Yes         | No   | No                                      |

*Can be called many times without different outcomes. **Safe** means the method does not modify server state. <Src id="primer" />

>

Idempotency is not academic trivia — it tells load balancers, SDKs, and browsers which requests can be retried automatically after a network drop. `GET`, `PUT`, and `DELETE` are designed to be repeatable; `POST` requires an explicit <Term id="idempotency-key">idempotency key</Term> to retry safely (see [Timeouts, retries and idempotency](/modules/handling-failure)).

### The TLS handshake and asymmetric vs. symmetric crypto

HTTP is an application layer protocol relying on lower-level protocols such as **<Term id="tcp">TCP</Term>** and **<Term id="udp">UDP</Term>**. <Src id="primer" />

Before any HTTP is sent over HTTPS, client and server run the **TLS handshake**: they agree on a cipher suite, the server presents an X.509 certificate signed by a trusted Certificate Authority (CA), and both sides derive shared **symmetric session keys** using asymmetric key exchange (such as Ephemeral Diffie-Hellman / ECDHE). Once the handshake finishes, all HTTP data is encrypted with fast symmetric cryptography (e.g. AES-GCM or ChaCha20). **TLS 1.3** completes this handshake in **1 round trip** (down from 2 in TLS 1.2) and supports 0-RTT resumption for repeat visits. <Src id="mdn-tls" />

<TlsHandshakeFlow />

### HTTP/1.1 → HTTP/2 → HTTP/3

>

- **HTTP/1.1** sends one request at a time per TCP connection (application-level head-of-line blocking), forcing browsers to open ~6 parallel connections per host and repeat verbose text headers on every call.
- **HTTP/2** multiplexes many binary streams over a single TCP connection with HPACK header compression — huge win on clean networks, but a single lost TCP packet still stalls every stream on that connection (**TCP head-of-line blocking**).
- **HTTP/3** replaces TCP with **QUIC over UDP**, giving each stream independent packet loss recovery AND combining transport + TLS 1.3 into a **1-RTT** handshake (0-RTT on reconnect) with seamless Wi-Fi-to-cellular connection migration. <Src id="mdn-http" />

## Worked example

A user in London opens your web app hosted in New York (**80 ms round-trip time**). Let's count the round trips before the first byte of HTML arrives on a cold connection:

1. **DNS lookup** (recursive miss or edge hit): ~20 ms (assume cached at ISP resolver).
2. **TCP 3-way handshake** (`SYN → SYN-ACK → ACK`): **1 RTT = 80 ms** (the `ACK` piggybacks the TLS `ClientHello`).
3. **TLS 1.3 handshake** (`ClientHello → ServerHello + Cert`): **1 RTT = 80 ms** (TLS 1.2 would cost 2 RTT = 160 ms).
4. **HTTP `GET /` request + response**: **1 RTT = 80 ms** (+ 20 ms server render).

<Checkpoint
	prompt="Count the cold-connection latency: 20 ms DNS + 1 RTT TCP (80 ms) + 1 RTT TLS 1.3 (80 ms) + 1 RTT HTTP (80 ms) + 20 ms server render. What is the total time to first byte in milliseconds?"
	answer={280}
	unit="ms"
	tolerance={0.05}
	nudge="Add up: 20 + 80 + 80 + 80 + 20."
	explanation="280 ms total — and 240 ms of that (86%) is pure network round-trip waiting! Putting a CDN edge in London (10 ms RTT) cuts those 3 RTTs from 240 ms down to 30 ms."
/>

**Step 3, cut payload bytes with compression and conditional requests.** Even after shrinking round trips, sending a 500 KB uncompressed JSON or JavaScript payload takes multiple TCP congestion-window flights. Enabling **Brotli** (or `zstd`/`gzip`) via `Accept-Encoding` routinely shrinks text and JSON responses by 70–85%. Pairing that with `Cache-Control` and `ETag` / `If-None-Match` lets browsers and CDNs skip downloading unchanged responses altogether (`304 Not Modified`), saving both origin CPU and user data on mobile plans.

Now see how three engineering choices collapse that 280 ms:

- **HTTP Keep-Alive / HTTP/2 reuse:** Subsequent requests reuse the open TCP + TLS connection, dropping connection setup from 160 ms to **0 ms** (paying only the 1 HTTP RTT).
- **HTTP/3 (QUIC):** Merges transport + TLS 1.3 into **1 RTT** total setup (saving 80 ms on cold connections) and survives mobile packet loss without stalling sibling streams.
- **Edge TLS termination (<Term id="cdn">CDN</Term>):** Terminating TCP and TLS at a London edge PoP (10 ms RTT) instead of New York (80 ms RTT) saves `2 × 70 ms = 140 ms` on every cold handshake before a single byte of application code even runs.

## In the real world

- **Cloudflare and Google QUIC / HTTP/3.** Roughly a third of global web traffic now runs over HTTP/3, especially on mobile apps (YouTube, Instagram, Cloudflare-fronted sites) where 1–3% packet loss and Wi-Fi-to-5G handoffs are common.
- **Nginx & AWS ALB TLS termination.** Production deployments almost universally terminate public HTTPS at the edge load balancer (managing certificates via ACM or Let's Encrypt) and forward HTTP/2 or mTLS to internal app servers.
- **Zero-trust mTLS (Envoy / Istio).** In mutual TLS (mTLS), _both_ client and server present certificates, authenticating microservice-to-microservice identity inside a VPC so internal traffic is never plaintext.
- **HTTP status code semantics in REST APIs.** Well-behaved gateways and caches rely on exact status codes: `200`/`201` (success), `301`/`302`/`304` (redirects & cache validation), `400`/`401`/`403`/`404`/`409`/`429` (client errors — do not retry blindly except `429` with `Retry-After`), and `500`/`502`/`503`/`504` (server errors — retryable with backoff).

## Trade-offs

- **HTTPS overhead vs. security.** TLS adds 1 RTT on cold connections and modest symmetric CPU overhead (hardware-accelerated via AES-NI on modern CPUs). Connection reuse and TLS 1.3 make the cost tiny; plain HTTP is never justified for user traffic today, and setting the `Strict-Transport-Security` (HSTS) header forces browsers to refuse plaintext downgrade attempts automatically.
- **Edge TLS termination vs. end-to-end mTLS.** Terminating TLS at the <Term id="load-balancer">load balancer</Term> centralizes certificate rotation and spares app CPUs, but leaves internal VPC traffic unencrypted unless you re-encrypt (mTLS) inside the mesh.
- **HTTP/2 vs. HTTP/3.** HTTP/3 wins on lossy mobile networks and cold handshakes, but runs over UDP port 443 — which some legacy corporate firewalls throttle or block, so servers advertise HTTP/3 via `Alt-Svc` and fall back cleanly to HTTP/2 over TCP.
- **Stateless HTTP vs. sessions.** Stateless requests scale effortlessly behind load balancers and <Term id="cache">caches</Term>, but user state (auth, carts) must live in tokens or shared stores like Redis.

## Interview tips

- Count round trips out loud when latency matters: **DNS + TCP (1 RTT) + TLS 1.3 (1 RTT) + HTTP (1 RTT)**. Explain how keep-alive, HTTP/3, and edge TLS termination cut those RTTs.
- Always state where TLS terminates: _"TLS terminates at the CDN/ALB; internal service-to-service traffic uses mTLS."_
- Tie HTTP verbs directly to caching (`GET` + `Cache-Control` / `ETag` → `304 Not Modified`) and retries (`PUT`/`DELETE` idempotent vs. `POST` + `Idempotency-Key`).

**Common mistakes:**

- **Saying TLS uses asymmetric encryption for the whole HTTP body.** Asymmetric crypto (RSA/ECDHE) is only used during the handshake to agree on symmetric session keys; bulk payloads use fast symmetric encryption (AES-GCM / ChaCha20).
- **Forgetting TCP head-of-line blocking in HTTP/2.** HTTP/2 fixes HTTP-level blocking, not TCP-level packet loss blocking — that is why HTTP/3 moved to QUIC over UDP.
- **Assuming `POST` is idempotent** or returning `200 OK` with `{ "error": "..." }` instead of proper 4xx/5xx status codes that proxies and caches understand.

## Common follow-up questions

### Why does TLS use BOTH asymmetric and symmetric encryption?

<FollowUpProbe>

Asymmetric cryptography (ECDHE/RSA) solves the key-distribution problem over an untrusted network and verifies the server's certificate, but it is orders of magnitude slower than symmetric ciphers. So TLS uses asymmetric crypto **once during the handshake** to derive a shared secret, then switches to fast **symmetric encryption** (AES-GCM / ChaCha20) for all application data.

</FollowUpProbe>

### How do `ETag` and `Cache-Control` save bandwidth over HTTP?

<FollowUpProbe>

`Cache-Control: public, max-age=3600` lets browsers and CDNs serve cached responses with **zero network request** until expiry. Once expired, the client sends `If-None-Match: "<etag>"`; if the resource hasn't changed, the server replies **`304 Not Modified`** with an empty body, saving bandwidth and serialization work.

</FollowUpProbe>

### What is TLS 1.3 0-RTT resumption, and what is its security caveat?

<FollowUpProbe>

When a client reconnects to a server it recently visited, TLS 1.3 lets it send encrypted HTTP data in the very first packet (0 extra RTT) using a cached resumption secret. The caveat is **replay attacks**: an attacker on the network could capture and replay that 0-RTT packet, so servers must restrict 0-RTT data strictly to **safe/idempotent requests** like `GET`, never mutating `POST` writes.

</FollowUpProbe>

### Why might HTTP/3 fail on some enterprise networks, and how do browsers handle it?

<FollowUpProbe>

Some corporate firewalls block or rate-limit UDP port 443. Servers advertise HTTP/3 support via the `Alt-Svc` header on an initial HTTP/2 response, and browsers race QUIC against TCP (Happy Eyeballs), seamlessly falling back to HTTP/2 over TCP if UDP is blocked.

</FollowUpProbe>

## Go deeper

- [MDN Web Docs: Evolution of HTTP](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Evolution_of_HTTP): clear progression from HTTP/1.0 and 1.1 through HTTP/2 and HTTP/3 (QUIC).
- [The Illustrated TLS 1.3 Connection](https://tls13.xargs.org/): byte-by-byte walkthrough of every message in a real TLS 1.3 handshake.
- [RFC 9110: HTTP Semantics](https://httpwg.org/specs/rfc9110.html): the authoritative specification for safe/idempotent methods, status codes, and conditional requests (`ETag` / `304`).

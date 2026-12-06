---
slug: cdn
title: Content delivery networks
section: edge
upgraded: true
socratic: true
readFirst:
  - dns
  - reverse-proxies-api-gateways
sources:
  - id: primer
    title: The System Design Primer, Content delivery network
    url: https://github.com/donnemartin/system-design-primer#content-delivery-network
    license: CC BY 4.0
    use: copied
quiz:
  - prompt: What is a CDN?
    options:
      - A database
      - A globally distributed network of proxy servers, serving content from locations closer to the user
      - A message queue
      - A DNS record type
    correct: 1
    explanation: CDNs cache content near users.
  - prompt: How does a CDN improve performance?
    options:
      - It makes the database faster
      - Users get content from nearby data centers, and your servers skip requests the CDN fulfills
      - It compresses SQL queries
      - It adds more threads
    correct: 1
    explanation: Both lower latency and lower origin load.
  - prompt: In a pull CDN, when is content fetched from your server?
    options:
      - Whenever you upload it
      - When the first user requests it
      - Every second
      - Never
    correct: 1
    explanation: The first request is slower; later ones are served from the CDN cache until the TTL expires.
  - prompt: Which suits a push CDN best?
    options:
      - A site with heavy, constantly changing traffic
      - A small site whose content rarely changes
      - Real-time chat
      - Database writes
    correct: 1
    explanation: Push content once instead of having it re-pulled at intervals.
  - prompt: You update a file but users still see the old one. Why?
    options:
      - The CDN served a cached copy whose TTL had not expired
      - DNS is down
      - TCP lost packets
      - The file was too large
    correct: 0
    explanation: Content might be stale if it is updated before the TTL expires it. Use versioned file names or purge.
  - prompt: How do clients know which CDN server to contact?
    options:
      - They guess
      - The site's DNS resolution tells them
      - Through a WebSocket
      - Through a cookie
    correct: 1
    explanation: CDNs use DNS to direct users to a nearby edge server.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import CdnPullFlow from '#lib/diagrams/CdnPullFlow.svelte';
</script>

A CDN keeps cached copies of your content in edge data centres around the world, so users download from a server 10 ms away instead of crossing an ocean to your origin — slashing both latency and origin bandwidth costs.

## What it is

A **<Term id="cdn">content delivery network (CDN)</Term>** is a globally distributed network of proxy servers, serving content from locations closer to the user. Generally, static files such as HTML, CSS, JavaScript, photos, and video chunks are served from a CDN, although modern CDNs (Cloudflare, Fastly, Amazon CloudFront) also accelerate dynamic APIs via edge TLS termination, warm origin connections, and edge compute. The site's <Term id="dns">DNS</Term> resolution (or BGP Anycast) directs clients to the nearest edge Point of Presence (PoP). <Src id="primer" />

Serving content from CDNs significantly improves performance in two ways: <Src id="primer" />

- **Lower latency:** Users receive bytes (and complete TCP + TLS handshakes) against a nearby edge PoP rather than a distant origin.
- **Lower origin load:** Your origin servers never see requests the CDN fulfills from edge cache, cutting compute and egress bills dramatically.

## How it works

### Push vs. Pull CDNs

- **Push CDNs.** Push CDNs receive new content whenever changes occur on your server. You upload assets directly to the CDN (often to edge storage) and control exact expiry. Content is uploaded only when new or changed, minimizing origin pulls, at the cost of paying for CDN storage and managing upload pipelines. Small sites or rarely changing downloads (firmware releases, installers) fit push CDNs well. <Src id="primer" />
- **Pull CDNs.** Pull CDNs fetch content lazily from your origin when the first user in a PoP requests it. You keep content on your origin (e.g. Amazon S3 or your web tier) and point a domain at the CDN. The first request per PoP pays a cache miss; subsequent requests hit edge cache until the <Term id="ttl">TTL</Term> (`Cache-Control: max-age=...`) expires. High-traffic sites with large catalogues (images, video segments, web assets) almost universally use pull CDNs because only hot objects consume edge storage. <Src id="primer" />

<CdnPullFlow />

### Cache invalidation: versioned URLs vs. purge

>

Content-hashed filenames (`app.3f9a8c.js`) turn cache invalidation into a non-problem: every build produces a brand-new immutable URL, so old assets never collide with new deploys and both browsers and CDN edges can cache them for a full year. Reserve **active CDN purges** (invalidations by URL or surrogate key/cache tag) for mutable URLs like product pages, API responses, or legal takedowns.

### Protecting the origin: Origin Shield and Request Coalescing

On a global CDN with 200 PoPs, when a popular file expires or a new viral video drops, all 200 PoPs could miss and fetch the same file from your origin simultaneously. Production CDNs solve this with two layers:

- **Origin Shield (tiered caching):** Edge PoPs route misses through a small set of regional mid-tier shield caches before hitting your origin, collapsing 200 edge misses into ~3–5 shield fetches.
- **Collapsed forwarding (request coalescing):** If 500 users in one PoP request the same uncached URL simultaneously, the PoP sends **1** request upstream to the origin and streams the response to all 500 clients.
- **Stale-while-revalidate and stale-if-error:** Returning `Cache-Control: max-age=60, stale-while-revalidate=300, stale-if-error=86400` lets edge PoPs keep serving the last good cached copy instantaneously during background refreshes or even if your origin goes completely offline for hours — turning an origin outage into a silent, user-invisible degradation.

## Worked example

A global media site serves **50,000 image views/s** at peak, with each image averaging **50 KB** (**2.5 GB/s = 20 Gbps** total egress). The origin runs in US-East (`us-east-1`), while 60% of users are in Europe and Asia (100–180 ms RTT to US-East).

**Step 1, compute origin egress without vs. with a pull CDN.** Without a CDN, your origin servers (and S3 egress bill) must push all **20 Gbps** across oceans, and Asian users pay ~300 ms just for TCP + TLS handshakes before bytes even start.

With a pull CDN achieving a **95% cache hit ratio**:

<Checkpoint
	prompt="At 20 Gbps total egress and a 95% CDN hit ratio, how many Gbps of traffic actually reach your origin?"
	answer={1}
	unit="Gbps"
	tolerance={0.1}
	nudge="The origin sees the miss ratio (`1 - 0.95 = 5%`). What is 5% of 20 Gbps?"
	explanation="5% of 20 Gbps = 1 Gbps — a 20x reduction in origin bandwidth and compute, while users download from edge PoPs 10-20 ms away."
/>

**Step 2, tune caching headers.**

- Images are content-addressed (`/img/9f82a1.webp`) with `Cache-Control: public, max-age=31536000, immutable`. Zero stale-file bugs, maximum hit ratio.
- Product HTML pages use `Cache-Control: public, max-age=60, stale-while-revalidate=300` so edge PoPs serve slightly stale HTML instantly while refreshing in the background.
- Authenticated `/api/me` endpoints return `Cache-Control: private, no-store` so a shared CDN proxy **never** caches one user's private response and serves it to another user!

**Step 3, enable Origin Shield.** A viral post adds a new 2 MB hero image across 150 edge PoPs. With Origin Shield enabled in `us-east-1` + collapsed forwarding, instead of 150 PoPs pulling `150 × 2 MB = 300 MB` from S3 at once, the shield fetches the 2 MB object **once** and fans it out to all 150 PoPs.

## In the real world

- **Cloudflare (Anycast pull CDN).** Cloudflare operates 300+ cities on a single Anycast BGP network, absorbing multi-terabit DDoS attacks at the edge, terminating TLS 1.3 / HTTP/3 close to users, and supporting tiered caching + Workers at the edge.
- **Amazon CloudFront + S3 Origin Access Control (OAC).** A classic AWS pattern keeps the S3 bucket completely private and grants read access only to CloudFront via OAC, with **Origin Shield** enabled and **signed URLs / signed cookies** for paid or private media (like course videos).
- **Fastly and Surrogate Keys.** Fastly (built on Varnish) pioneered instant global purge (~150 ms) by **Surrogate-Key** tags — letting sites like GitHub and the New York Times cache dynamic HTML at the edge and purge every page mentioning `article-42` the instant an editor hits Save.
- **Netflix Open Connect.** At Netflix's scale, even third-party CDNs are too expensive, so Netflix places custom flash-storage caching appliances directly inside ISP data centres and pre-populates ("pushes") popular shows overnight during off-peak hours.

## Trade-offs

- **CDN cost vs. origin cost.** CDN egress pricing can be significant at high volume, though usually far cheaper than scaling origin compute and direct cloud egress (and you can combine CDNs or build custom PoPs at extreme scale). <Src id="primer" />
- **Hit ratio vs. freshness.** Long TTLs maximize hit ratio and slash origin load, but risk serving stale content unless you use content-hashed URLs or tag-based purges. <Src id="primer" />
- **Public caching vs. privacy risk.** Misconfiguring `Cache-Control` on personalized pages or ignoring the `Vary` header can accidentally leak User A's private data to User B from a shared edge cache.
- **Setup complexity.** Requires pointing DNS/URLs to the CDN, configuring TLS certificates, and managing cache keys (`Vary`, query-string normalization). <Src id="primer" />

## Interview tips

- Put images, video segments, and JS/CSS bundles on a **pull CDN** early — it is the highest-leverage latency and bandwidth win in almost every read-heavy design.
- Always pair CDN caching with **content-hashed filenames** (`app.3f9a.js`, `max-age=1y, immutable`) for static assets and **signed URLs** for private/paid media.
- Mention **Origin Shield** and **collapsed forwarding** when asked _"what happens when a viral asset misses across 200 edge PoPs at once?"_
- Call out that CDNs accelerate _even uncacheable dynamic APIs_ by terminating TCP + TLS close to users and routing over warm, optimized backbone connections to the origin.

**Common mistakes:**

- **Forgetting `Cache-Control: private, no-store` on user-specific responses**, creating catastrophic cross-user data leaks at the CDN edge.
- **Caching `index.html` for 1 year** alongside content-hashed JS bundles, locking users onto old releases.
- **Ignoring the miss ratio.** Dropping CDN hit ratio from 98% to 90% doesn't raise origin load by 8% — it raises origin load **5×** (from 2% to 10% misses).

## Common follow-up questions

### How do you serve private or paid videos through a CDN without making the S3 bucket public?

<FollowUpProbe>

Keep the origin S3 bucket private (accessible only to the CDN via Origin Access Control). When an authenticated user requests a video, your API verifies their subscription and generates a short-lived **signed URL** (or **signed cookie** for multi-segment HLS/DASH streams) containing an expiry timestamp and cryptographic signature. The CDN edge verifies the signature locally without calling your origin on every video chunk.

</FollowUpProbe>

### Can a CDN speed up dynamic, uncacheable API calls?

<FollowUpProbe>

Yes, in two ways: (1) **Edge TLS termination** moves the TCP + TLS handshake from an 80–150 ms cross-ocean path down to a 10–20 ms local PoP hop, and (2) the CDN forwards the request to your origin over **warm, persistent connections** across its private backbone with optimized routing, avoiding cold origin handshakes and public-internet congestion.

</FollowUpProbe>

### What is cache poisoning or cache key fragmentation, and how do you avoid it?

<FollowUpProbe>

**Cache key fragmentation** happens when irrelevant query parameters (like `?utm_source=twitter&fbclid=123`) are included in the CDN cache key, causing every social click to miss the cache and hammer the origin. Fix it by stripping marketing query params from the cache key. **Cache poisoning** happens when an unkeyed header (like `X-Forwarded-Host`) changes the origin's response and gets cached for everyone — ensure any header that changes output is either ignored or listed in `Vary`.

</FollowUpProbe>

### When does a push CDN make more sense than a pull CDN?

<FollowUpProbe>

When you have a **small, predictable set of large files** that rarely change (software releases, mobile game patches) or when you want **zero cold-start misses** during a known spike (like Netflix Open Connect pre-pushing a new season premiere overnight into ISP appliances before launch hour).

</FollowUpProbe>

## Go deeper

- [The System Design Primer: Content delivery network](https://github.com/donnemartin/system-design-primer#content-delivery-network): push vs. pull CDNs and core trade-offs.
- [MDN Web Docs: HTTP Caching](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Caching): authoritative reference on `Cache-Control`, `immutable`, `stale-while-revalidate`, `Vary`, and `private`/`no-store`.
- [Amazon CloudFront: Using Origin Shield](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/origin-shield.html): how tiered mid-tier caching collapses global edge misses into a single origin fetch.

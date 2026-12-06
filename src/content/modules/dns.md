---
slug: dns
title: DNS
section: networking
upgraded: true
socratic: true
readFirst:
  - how-the-internet-works
sources:
  - id: primer
    title: The System Design Primer, Domain name system
    url: https://github.com/donnemartin/system-design-primer#domain-name-system
    license: CC BY 4.0
    use: copied
  - id: wiki-dns
    title: Wikipedia, Domain Name System
    url: https://en.wikipedia.org/wiki/Domain_Name_System
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: What does DNS do?
    options:
      - Encrypts traffic
      - Translates a domain name such as www.example.com to an IP address
      - Balances CPU load
      - Stores cookies
    correct: 1
    explanation: DNS maps names to IP addresses.
  - prompt: Which record points a name to an IP address?
    options:
      - MX
      - NS
      - A
      - CNAME
    correct: 2
    explanation: An A record maps a name to an IP address.
  - prompt: Which record points one name to another name?
    options:
      - A
      - CNAME
      - MX
      - TXT
    correct: 1
    explanation: CNAME is the canonical-name record, an alias to another name.
  - prompt: You change a DNS record but some users still reach the old server for an hour. Why?
    options:
      - DNS is broken
      - Resolvers, the OS and browsers cached the old answer until its TTL expired
      - TCP is retransmitting
      - The CDN is down
    correct: 1
    explanation: Cached answers live until their time to live runs out. Lower the TTL before planned changes.
  - prompt: Which DNS routing helps send users to the nearest region?
    options:
      - Weighted round robin
      - Latency-based or geolocation-based routing
      - MX records
      - NS records
    correct: 1
    explanation: Managed DNS can answer with different IPs based on latency or the user's location.
  - prompt: What is a downside of DNS?
    options:
      - It cannot be cached
      - Lookups add a slight delay, and DNS providers can be targets of DDoS attacks
      - It only supports IPv6
      - It requires UDP broadcast
    correct: 1
    explanation: Lookups add delay (cut by caching), and a DNS outage can take sites offline.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import DnsLookupFlow from '#lib/diagrams/DnsLookupFlow.svelte';
</script>

DNS is the internet's phone book. It turns names people can remember into <Term id="ip-address">IP addresses</Term> machines can route to — and because every layer caches those answers, DNS shapes both startup latency and how fast you can fail over during an outage.

## What it is

A **<Term id="dns">Domain Name System (DNS)</Term>** translates a domain name such as `www.example.com` to an IP address. <Src id="primer" /> Without DNS, every user would need to know raw IP addresses, and moving a server to a new IP would break every bookmark and link on the internet.

Because DNS sits in front of nearly every first request, it is designed as a **globally distributed, hierarchical, heavily cached** key-value directory — not a single central database.

## How it works

### Hierarchical resolution and caching

DNS is hierarchical, with a few authoritative servers at the top level. Your router or ISP provides information about which DNS server(s) to contact when doing a lookup. Lower level DNS servers <Term id="cache">cache</Term> mappings, which could become stale due to DNS propagation delays. DNS results can also be cached by your browser or OS for a certain period of time, determined by the <Term id="ttl">time to live (TTL)</Term>. <Src id="primer" />

A lookup that is not cached walks down the hierarchy: the recursive resolver asks a **root server**, which points it to the servers for the **top-level domain** (such as `.com`), which point it to the domain's **authoritative nameserver**, which returns the record. The resolver caches the answer for its TTL, so the next lookup stops at the resolver. <Src id="wiki-dns" />

<DnsLookupFlow />

Before any packet leaves for the internet, the client checks caches in order: **browser cache → OS stub resolver cache → local router / ISP recursive resolver**. Only a cold miss walks all the way to the authoritative server.

### Common DNS records

Common records: <Src id="primer" />

- **NS record (name server)** - Specifies the authoritative DNS servers for your domain/subdomain.
- **MX record (mail exchange)** - Specifies the mail servers for accepting messages.
- **A record (address)** - Points a name to an IPv4 address (`AAAA` points to IPv6).
- **CNAME (canonical)** - Points a name to another name or `CNAME` (`www.example.com` to `cdn.provider.net`) or to an `A` record. Note that RFC rules forbid a `CNAME` at the zone apex (`example.com`), which is why providers like Route 53 and Cloudflare offer **ALIAS / ANAME / CNAME flattening** that resolves the target server-side and returns an `A` record.
- **TXT record** - Holds arbitrary text used for domain ownership verification, SPF, and DKIM email security.

### DNS-based traffic routing

Services such as Cloudflare and Route 53 provide managed DNS services. Some DNS services can route traffic through various methods: <Src id="primer" />

- **Weighted round robin** — split traffic (e.g. 95% old cluster, 5% canary), drain servers under maintenance, or balance clusters of different sizes.
- **Latency-based** — return the IP of the region with the lowest measured network latency to the user's resolver.
- **Geolocation-based** — route by country/continent for data residency, licensing, or regional storefronts.
- **Failover with health checks** — stop returning an unhealthy region's IP when active health probes fail.

>

DNS has **no push invalidation**. Changing a record at the authoritative server only affects _new_ queries after each downstream cache's TTL runs out. Even with a 60-second TTL, some ISP resolvers and older language runtimes ignore short TTLs — which is why DNS is great for coarse multi-region routing, while a <Term id="load-balancer">load balancer</Term> or BGP Anycast handles sub-second failover.

## Worked example

You are migrating `api.shop.com` from an old cloud load balancer (`198.51.100.10`) to a new one (`203.0.113.20`) with zero downtime. Today the `A` record has a **24-hour TTL (86,400 s)** and receives **50 million API requests/day**.

**Step 1, diagnose the naive cutover.** If you simply swap the IP at midnight while the TTL is 86,400 s, resolvers that queried `api.shop.com` at 23:55 will keep sending traffic to the old load balancer until **23:55 the next night**. Shutting down the old cluster early would break half your users.

**Step 2, pre-lower the TTL.** At least **24 hours before the migration** (one full old-TTL window), lower the TTL from `86,400` to **`60` seconds** while keeping the old IP (`198.51.100.10`). Over the next 24 hours, every cached 24-hour entry expires and gets replaced by a 60-second entry.

<Checkpoint
	prompt="If the old TTL was 86,400 s (24 hours) and you lower it to 60 s at Monday 09:00, what is the earliest safe time (in hours after Monday 09:00) to assume all well-behaved resolvers have picked up the 60 s TTL?"
	answer={24}
	unit="hours"
	tolerance={0.05}
	nudge="A resolver that cached the record at Monday 08:59 still holds a 24-hour timer. How many hours until its cache expires?"
	explanation="You must wait one full old TTL (24 hours -> Tuesday 09:00) before every resolver is guaranteed to hold the new 60-second TTL."
/>

**Step 3, weighted cutover.** At Tuesday 09:00, switch to weighted DNS: **10% new IP, 90% old IP**. Watch error rates and p99 latency on the new cluster. Ramp to 50%, then 100%. Keep the old cluster alive for several hours after 100% to drain stubborn resolvers that ignore 60-second TTLs.

**Step 4, restore normal TTL.** Once traffic on the old IP drops to zero and the new cluster is stable, raise the TTL back to `300` seconds (5 minutes) so resolver caching reduces lookup latency and authoritative query costs.

## In the real world

- **Amazon Route 53 Alias records.** Route 53 lets you point a zone apex (`shop.com`) directly to an AWS Load Balancer or CloudFront distribution using a proprietary `ALIAS` record. Under the hood, Route 53 tracks the target's changing IPs automatically and answers with `A` records at zero extra lookup hop.
- **Cloudflare 1.1.1.1 and Anycast DNS.** Major authoritative and recursive DNS providers announce the same IP address from hundreds of edge data centres worldwide using **BGP Anycast**. Your query routes to the closest PoP automatically, keeping cached lookups around 10–20 ms and absorbing massive DDoS floods across the global edge.
- **The 2016 Dyn DDoS outage.** When attackers overwhelmed Dyn's authoritative DNS servers with Mirai botnet traffic, major sites (Twitter, GitHub, Reddit, Spotify) became unreachable even though their origin servers were completely healthy. That incident pushed large enterprises toward **multi-provider DNS** (running two independent authoritative providers simultaneously).
- **DNS over HTTPS (DoH) and DNS over TLS (DoT).** Traditional DNS runs in plaintext over UDP port 53 (falling back to TCP for responses over 512 bytes or zone transfers), letting ISPs or Wi-Fi operators inspect or spoof queries. Modern browsers encrypt lookups via DoH/DoT while DNSSEC cryptographically signs records against tampering.

## Trade-offs

- **Caching vs. freshness (TTL).** Long TTLs (1–24 hours) cut lookup latency and authoritative query bills, but make migrations and failover slow. Short TTLs (30–60 s) react faster, but increase query volume and can still be ignored by non-compliant resolvers.
- **DNS routing vs. Load Balancer / Anycast.** DNS is cheap and works globally before TCP even connects, but it sees the _recursive resolver's_ IP (not always the exact user's IP, unless EDNS Client Subnet is enabled) and cannot shed load instantaneously when a single host crashes.
- **Single vs. multi-provider DNS.** One managed provider (e.g. Route 53) is simple and unlocks provider-specific features like Alias records; dual-provider DNS survives a full DNS vendor outage at the cost of syncing records and losing vendor-specific routing rules.
- Accessing a DNS server introduces a slight delay, although mitigated by caching; DNS server management can be complex and DNS providers are prime DDoS targets. <Src id="primer" />

## Interview tips

- DNS is the first hop in "what happens when you type a URL". Walk through the cache hierarchy (browser → OS → recursive resolver → root → TLD → authoritative).
- Use DNS for **coarse global routing** (nearest region, weighted migrations) and put a **<Term id="load-balancer">load balancer</Term>** behind it for fast per-host health checks and instant failover.
- Always mention **pre-lowering the TTL** by one old-TTL window ahead of planned migrations.
- Call out the `CNAME` apex limitation (`example.com`) and how `ALIAS` / CNAME flattening solves it.

**Common mistakes:**

- **Assuming DNS failover is instant.** Stale caches across ISPs and runtimes (like default JVM DNS caching) keep sending traffic to dead IPs past the TTL.
- **Forgetting that DNS runs over UDP port 53** (usually one small fast round trip, with TCP fallback for large responses or DNSSEC).
- **Putting a CNAME at the root domain (`example.com`)** alongside `NS`/`SOA` records, which violates DNS RFCs.

## Common follow-up questions

### Why can't you use DNS round robin instead of a load balancer?

<FollowUpProbe>

DNS round robin hands out a rotated list of IPs, but it has **no real-time awareness of server health or load**, and clients cache the first IP for the entire TTL. If one server dies, users who cached its IP keep hitting a dead host until the TTL expires. A load balancer sits in the active request path, runs sub-second health checks, and stops routing to a failed server immediately.

</FollowUpProbe>

### Why does DNS mostly use UDP instead of TCP?

<FollowUpProbe>

Typical DNS queries and responses are tiny (fit in a single packet under 512 bytes) and latency-sensitive. Using UDP avoids TCP's 3-way handshake round trip and connection state overhead on resolvers handling millions of queries per second. DNS falls back to TCP when a response is truncated (e.g. large DNSSEC payloads) or during zone transfers.

</FollowUpProbe>

### What happens if a CNAME points to another CNAME chain?

<FollowUpProbe>

Each `CNAME` hop can require an extra resolution step if the target lives in a different authoritative zone, adding lookup latency and failure points. Keep CNAME chains short (ideally 1 hop) and never create a cycle.

</FollowUpProbe>

### How does GeoDNS know where a user is located if the request comes from an ISP resolver?

<FollowUpProbe>

By default, the authoritative server only sees the recursive resolver's IP, which works when users use their local ISP resolver but breaks when a user in Europe uses a centralized resolver in the US. **EDNS Client Subnet (ECS)** solves this by letting the recursive resolver forward the user's truncated IP prefix (e.g. `/24`) so GeoDNS and CDNs can pick a nearby edge server without exposing the exact user IP.

</FollowUpProbe>

## Go deeper

- [Cloudflare Learning Center: What is DNS?](https://www.cloudflare.com/learning/dns/what-is-dns/): clear breakdown of root, TLD, authoritative servers, record types, and CNAME flattening.
- [Julia Evans: How DNS works (comic & guide)](https://howdns.works/): visual step-by-step walkthrough of recursive resolution and caching.
- [Amazon Route 53: Choosing a routing policy](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/routing-policy.html): real-world comparison of weighted, latency, geolocation, and failover DNS routing.

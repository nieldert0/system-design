---
slug: scaling-on-aws
title: Scale to millions of users on AWS
section: case-studies
upgraded: true
socratic: true
readFirst:
  - approach-a-design-interview
  - performance-vs-scalability
  - load-balancers
  - replication
  - where-to-cache
sources:
  - id: primer-aws
    title: System Design Primer, Design a system that scales to millions of users on AWS
    url: https://github.com/donnemartin/system-design-primer/blob/master/solutions/system_design/scaling_aws/README.md
    license: CC BY 4.0
    use: reworded
  - id: wiki-autoscaling
    title: Wikipedia, Autoscaling
    url: https://en.wikipedia.org/wiki/Autoscaling
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-cdn
    title: Wikipedia, Content delivery network
    url: https://en.wikipedia.org/wiki/Content_delivery_network
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: What is the first thing to split off a single server as traffic grows?
    options:
      - The DNS records, onto a managed provider
      - The database, onto its own managed instance
      - A load balancer, in front of the one server
      - The logs, onto a separate logging service
    correct: 1
    explanation: Web and database then scale independently, and the database gets managed backups and failover.
  - prompt: Why must web servers be stateless before adding a load balancer?
    options:
      - Any server can then handle any request
      - Stateless servers use much less CPU and memory
      - Load balancers reject servers that keep sessions
      - It removes the need for a shared database
    correct: 0
    explanation: Sessions and uploads move to a shared cache or object store so traffic can land on any healthy instance.
  - prompt: What do read replicas take off the primary database?
    options:
      - Writes
      - Backups only
      - Reads
      - Schema changes
    correct: 2
    explanation: The primary handles writes; replicas serve the read-heavy traffic.
  - prompt: Why serve static files from object storage behind a CDN?
    options:
      - It encrypts the files at rest by default
      - Databases cannot store binary image data
      - HTTPS requires static files on a separate domain
      - It frees web servers and serves users from nearby
    correct: 3
    explanation: Moving static assets to S3 and CloudFront frees app-server bandwidth and lowers global latency.
  - prompt: What does autoscaling do?
    options:
      - Adds or removes servers based on load metrics
      - Moves the server to a bigger instance type
      - Splits the database across more instances
      - Pre-warms the cache before traffic arrives
    correct: 0
    explanation: Capacity follows traffic, so you pay less at night and survive gradual or planned spikes.
  - prompt: Why can autoscaling a web tier from 10 to 80 servers suddenly break a healthy RDS database?
    options:
      - Each server's own pool adds up past `max_connections`
      - The burst of new queries exhausts the disk IOPS budget
      - Replicas fall behind and the primary stops accepting writes
      - New instances skip the security group and get refused
    correct: 0
    explanation: Connection-pool exhaustion is a classic scaling cliff; a proxy pooler multiplexes thousands of app connections onto a bounded pool of DB connections.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import AwsScalingFlow from '#lib/diagrams/AwsScalingFlow.svelte';
</script>

This case study is different from designing a single feature like a URL shortener or a chat app. It teaches the **evolutionary scaling playbook**: how a real production web application grows, one measured bottleneck at a time, from a single server serving 1 user to a multi-zone cloud architecture serving 10 million daily active users. It follows the disciplined four-step method from [How to approach a design interview](/modules/approach-a-design-interview).

## What it is

Every successful internet product starts tiny and breaks in predictable places as traffic grows by orders of magnitude: 1 user → 1,000 → 100,000 → 1 million → 10 million+. <Src id="primer-aws" />

If you draw sharded databases, Kafka clusters, and multi-region active-active failover on day one for a 500-user startup, you drown in operational complexity and cloud bills before finding product-market fit. Conversely, if you wait until traffic melts your single box before thinking about statelessness, you face painful downtime during your biggest growth spike.

The goal of this case study is therefore the **engineering habit**, not memorizing AWS product acronyms: **measure with observability, name the current bottleneck, apply the smallest architectural step that removes it, and repeat.** <Src id="primer-aws" /> We use AWS building blocks (Route 53, CloudFront, S3, ALB, EC2/ECS, ElastiCache, RDS, SQS, DynamoDB) as concrete examples, but every box maps 1-to-1 to GCP, Azure, or on-premise equivalents.

## Requirements

**Step 1 is to frame the workload and growth trajectory.**

Functional requirements (a representative read-heavy consumer web application, such as a content/community or e-commerce platform):

- Users register, log in, and maintain authenticated sessions.
- Users browse feeds, pages, and media-rich items (heavily read-dominated).
- Users create posts, comments, or uploads (writes + image/file uploads).
- Background jobs run slow tasks such as thumbnail generation, email notifications, and daily digests.

Non-functional requirements:

- **Smooth evolutionary path:** Grow from 1 user to 10 million daily active users (DAU) without a ground-up rewrite.
- **High availability:** Survive single-server crashes and entire Availability Zone (AZ) outages once past the prototype stage (target 99.9%–99.99%).
- **Low latency:** Dynamic API p99 under 200 ms; static assets served from nearby edge locations under 50 ms. <Src id="wiki-cdn" />
- **Cost efficiency:** Pay for capacity proportional to demand rather than provisioning 24/7 for peak spikes. <Src id="wiki-autoscaling" />
- **Measured scaling:** Every added component must be justified by a concrete metric (CPU, memory, disk IOPS, connection count, or latency).

Out of scope for the baseline ladder: active-active multi-region writes (touched on in bottlenecks/follow-ups) and custom bare-metal networking.

## Capacity estimates

At the 10-million-DAU target milestone, let's put concrete numbers on the board so we know *when* each bottleneck hits. See [Back-of-the-envelope numbers](/modules/back-of-the-envelope). <Src id="primer-aws" />

<Checkpoint
	prompt="Estimate first: at 10 million DAU making an average of 100 dynamic API requests per user per day (~1 billion requests/day, or ~11,600 req/s average), plan for a 3× peak (~35,000 req/s). If each stateless web/app server comfortably handles 500 req/s at 60% CPU headroom, roughly how many app servers do you need at peak?"
	answer={70}
	unit="servers"
	tolerance={0.2}
	nudge="Divide peak request rate (35,000 req/s) by per-server capacity (500 req/s)."
	explanation="35,000 ÷ 500 = 70 stateless app servers at peak (and roughly 24 at average load). That proves why horizontal scaling and autoscaling are mandatory — no single server can absorb 35,000 dynamic req/s."
/>

- **Dynamic API traffic (at 10M DAU):**
  - 10M DAU × 100 requests/day = **1 billion requests/day**.
  - Average: 1B ÷ 86,400 s ≈ **11,600 req/s**.
  - 3× Peak: **~35,000 req/s**.
- **Read vs write split (10:1 read-heavy):**
  - Reads: **~10,500 req/s** average (**~31,500 req/s** peak).
  - Writes: **~1,100 req/s** average (**~3,300 req/s** peak).
- **Static assets (JS/CSS/images):** Suppose each page load fetches 2 MB of static assets, mostly cached by browsers and edge nodes. Even a 10% uncached rate across 10M users is tens of terabytes of egress per day — serving that from EC2 web servers would saturate NICs and burn compute, which is why static files move to S3 + CloudFront early. <Src id="primer-aws" /> <Src id="wiki-cdn" />
- **Database reads with caching:** If ElastiCache (Redis) absorbs 85% of hot reads, database read traffic drops from 31,500 req/s peak to **~4,700 req/s** — easily served by a primary plus 2–3 RDS read replicas. Without a cache, 31,500 req/s would crush a single SQL instance.
- **Database storage:** If 10M users generate 100 million write records/day at ~1 KB each, that is **100 GB/day** (~36 TB/year). A single RDS instance tops out around 16–64 TB and a few thousand complex write IOPS, telling us *ahead of time* that write-heavy tables will eventually need federation, sharding, or DynamoDB.

## API

Even though this is an infrastructure-evolution case study, the API surface shapes how cleanly you can decouple tiers:

**Read dynamic content (cacheable / read-replica safe)**

```http
GET /api/v1/items?cursor=eyJpZCI6OTgyMX0&limit=20
Authorization: Bearer session_token
```

**Write user content (primary DB + async job)**

```http
POST /api/v1/posts
Authorization: Bearer session_token
Idempotency-Key: 7c9e6679-7425-40de-944b-e07fc1f90ae7
Content-Type: application/json

{ "title": "Launch day notes", "body": "...", "asset_key": "uploads/u42/img9.jpg" }
```

**Direct-to-S3 media upload (keeps web servers out of large binary transfers)**

```http
POST /api/v1/media/upload-url
{ "content_type": "image/jpeg", "size_bytes": 420000 }
```

```http
200 OK
{
  "upload_url": "https://app-media.s3.amazonaws.com/uploads/u42/img9.jpg?X-Amz-Signature=...",
  "asset_key": "uploads/u42/img9.jpg"
}
```

The client uploads the image directly to S3 using the short-lived pre-signed URL, so web-server worker threads never block on slow mobile uploads.

**Load-balancer health check**

```http
GET /healthz
200 OK { "status": "ok" }
```

Keeping `/healthz` fast and shallow (checking process liveness, not running heavy SQL joins) prevents cascading load-balancer flapping during brief database hiccups.

## Data model

Separating data by access pattern lets each tier scale independently:

**1. Core relational tables (Amazon RDS — PostgreSQL or MySQL)**

```sql
CREATE TABLE users (
  user_id       BIGINT PRIMARY KEY,
  email         VARCHAR(255) UNIQUE NOT NULL,
  password_hash TEXT         NOT NULL,
  created_at    TIMESTAMP    NOT NULL
);

CREATE TABLE posts (
  post_id       BIGINT PRIMARY KEY,
  user_id       BIGINT NOT NULL REFERENCES users(user_id),
  title         VARCHAR(200) NOT NULL,
  body          TEXT NOT NULL,
  asset_key     VARCHAR(255),
  created_at    TIMESTAMP NOT NULL
);
CREATE INDEX idx_posts_user_created ON posts (user_id, created_at DESC);
```

**2. Externalized sessions & hot-object cache (Amazon ElastiCache — Redis)**

- `session:{token}` → `{ user_id, roles, expires_at }` with TTL (makes the web tier 100% stateless).
- `post:{post_id}` and `feed:frontpage` → serialized JSON payloads with short TTLs (<Term id="cache-aside">cache-aside</Term>).

**3. Static assets & user uploads (Amazon S3 + CloudFront)**

- Immutable content-addressed keys (`assets/app.8f3a1c.js`, `uploads/u42/img9.jpg`) served with long `Cache-Control: public, max-age=31536000, immutable` headers.

**4. Asynchronous job payloads (Amazon SQS)**

- Lightweight JSON messages (`{ "job": "resize_image", "asset_key": "uploads/u42/img9.jpg" }`) consumed by autoscaled worker instances.

## High-level design

**Step 2, walk the architecture ladder.** Rather than jumping straight to the final diagram, watch each tier appear only when a concrete bottleneck demands it. <Src id="primer-aws" />

<AwsScalingFlow />

Every box in the final stage answers a specific failure mode:
- **Route 53 (DNS) + CloudFront (CDN) + S3:** Serve static JS/CSS/images from edge points of presence close to users, taking 80%+ of raw byte volume off your origin. <Src id="wiki-cdn" />
- **Application Load Balancer (ALB):** Terminates TLS, runs health checks, and spreads dynamic requests across stateless web/app servers in at least two Availability Zones.
- **Stateless Web / App Tier (Auto Scaling Group):** Runs identical app containers or EC2 instances that scale out and in automatically based on CPU or request-per-target metrics. <Src id="wiki-autoscaling" />
- **ElastiCache (Redis):** Holds shared user sessions and caches hot reads in memory so ~85% of reads never touch disk.
- **RDS Primary + Multi-AZ Standby + Read Replicas:** Primary handles writes with synchronous replication to a standby in another AZ for automatic <Term id="failover">failover</Term>; asynchronous read replicas absorb read queries.
- **SQS + Worker Fleet:** Decouples slow work (emails, image resizing, webhooks, analytics) from the HTTP request-response cycle.

## How it works

**Step 3, trace the five scaling milestones and name the bottleneck at each rung.** <Src id="primer-aws" />

### Stage 1: 1 to ~1,000 users — Single server

One EC2 instance runs the web app, the database, and serves static files, with Route 53 pointing `example.com` at its Elastic IP. It is cheap, deploys in minutes, and is easy to debug.
- **What breaks next:** The web process and database compete for the same CPU and RAM, backups and OS patches cause full downtime, and the server is a single point of failure. You can buy time with <Term id="vertical-scaling">vertical scaling</Term> (a bigger instance), but that hits a hardware ceiling and still leaves zero redundancy.

### Stage 2: ~1,000 to ~50,000 users — Split the database + offload static assets

Move the database onto managed **Amazon RDS** (with Multi-AZ synchronous standby and automated backups), and move static JS/CSS/images to **S3 behind CloudFront**. <Src id="primer-aws" />
- **Why this unlocks growth:** Web and database tiers now scale independently, and your web server stops burning CPU and bandwidth shipping megabytes of images.

### Stage 3: ~50,000 to ~500,000 users — Stateless web tier + Load Balancer + Multi-AZ

Make the web servers <Term id="stateless">stateless</Term> by moving user sessions to ElastiCache (or signed tokens) and file uploads to S3. Place an **Application Load Balancer (ALB)** in front of multiple web servers spread across 2–3 Availability Zones.
- **Why this unlocks growth:** You now have true <Term id="horizontal-scaling">horizontal scaling</Term> and survive single-instance or full-AZ failures without dropping traffic.

### Stage 4: ~500,000 to ~5 million users — Cache + Read Replicas

As dynamic traffic climbs into thousands of requests per second, the RDS primary's CPU and disk IOPS saturate on `SELECT` queries. Add **ElastiCache (Redis)** in front of the database for hot data (<Term id="cache-aside">cache-aside</Term>) and attach **RDS Read Replicas** for cache misses and heavy read endpoints. <Src id="primer-aws" />
- **Why this unlocks growth:** 80–90% of reads finish in ~1 ms in RAM, and the remaining misses hit replicas, leaving the primary free for writes.

### Stage 5: ~5 million to 10M+ users — Autoscaling, Queues, and Write Scaling

- **Autoscaling:** Put the stateless web tier in an Auto Scaling Group so capacity expands during daytime peaks and shrinks at night. <Src id="wiki-autoscaling" />
- **Async decoupling:** Push slow tasks (image resizing, emails, PDF exports) onto **SQS** queues consumed by a separate autoscaled worker tier, so web threads stay fast and predictable.
- **Database write ceiling:** Once writes exceed a single primary's capacity, split databases by domain (**federation**), move high-write key-value workloads (like sessions, activity feeds, or click logs) to **DynamoDB** (<Term id="nosql">NoSQL</Term>), or **[shard](/modules/federation-sharding-denormalization)** the largest relational tables by `user_id` or `tenant_id`. <Src id="primer-aws" />

## Deep dives

**Step 4, probe the subtle failure modes that separate textbook diagrams from production systems.**

### 1. Stateless web tiers vs sticky sessions

Adding a load balancer is deceptively easy — until users start getting randomly logged out on every second click.

<SocraticStep
	label="Reason it out first"
	prompt="You put an AWS Application Load Balancer in front of 4 web servers, but users complain they are logged out every few clicks because sessions are stored in each server's local RAM. A teammate suggests turning on ALB 'sticky sessions' (session affinity) as a quick permanent fix. Why is moving sessions to ElastiCache (Redis) far better than relying on sticky sessions?"
	options={[
		"Sticky sessions break even load distribution, lose user state whenever an instance crashes or scales in, and block clean rolling deployments; externalizing sessions to Redis makes every web server truly interchangeable",
		"AWS Application Load Balancers do not support cookies",
		"Redis is always faster than local server RAM"
	]}
	correct={0}
	nudge="Imagine Auto Scaling terminates 2 of your 4 web servers at 2 AM, or Server 1 crashes during a deploy. What happens to every user pinned to Server 1 under sticky sessions?"
	devilsAdvocate={{
		prompt: "Wait — if you move all sessions to Redis, doesn't Redis become a new single point of failure for logins?",
		options: [
			"Yes, unless you run ElastiCache in Multi-AZ Replication Group mode with automatic failover (or use short-lived signed JWTs alongside a replicated revocation/session store)",
			"No — a single Redis node never crashes",
			"Yes, so you should store passwords in browser localStorage instead"
		],
		correct: 0,
		note: "Never replace one single point of failure with another: externalized state stores must themselves be replicated across Availability Zones."
	}}
>

A **<Term id="stateless">stateless</Term>** web tier is the keystone of cloud scaling. Once no user session, cron lock, or uploaded file lives on a web server's local disk or RAM:
- Any server can serve any request.
- Unhealthy instances can be killed and replaced automatically with zero user impact.
- Autoscaling can freely add or terminate instances as traffic rises and falls.
- Zero-downtime rolling and blue-green deployments become routine.

</SocraticStep>

### 2. Read scaling, replication lag, and cache stampedes

Adding ElastiCache and RDS read replicas solves read throughput — and immediately introduces **<Term id="eventual-consistency">eventual consistency</Term>** and cache-expiry hazards.

<SocraticStep
	label="Spot the production bug"
	prompt="After adding RDS read replicas, a user updates their profile bio (written to the primary), the page reloads 20 ms later, and the GET request hits a read replica that is 150 ms behind. The user sees their old bio and thinks the save failed. What is the cleanest way to guarantee read-your-own-writes without routing all traffic back to the primary?"
	options={[
		"Route a user's own reads to the primary (or update/read from cache) for a brief window (e.g. 2–5 seconds) right after they perform a write, while all other users' reads continue using replicas and cache",
		"Turn off asynchronous replication and make every read replica synchronous across 5 nodes",
		"Tell users to wait 10 seconds before refreshing"
	]}
	correct={0}
	nudge="Does *every* user need to see the updated bio within 20 ms, or only the user who just clicked Save?"
	devilsAdvocate={{
		prompt: "Meanwhile, your homepage cache key `feed:frontpage` expires during a 30,000 req/s peak. Suddenly 5,000 requests miss Redis at the same millisecond and all query RDS simultaneously. What is this called and how do you stop it?",
		options: [
			"A thundering herd (cache stampede) — prevent it with request coalescing (single-flight lock per key), probabilistic early refresh before TTL expiry, or jittered TTLs",
			"Vertical scaling — fix it by deleting the cache",
			"SQL injection — fix it with prepared statements"
		],
		correct: 0,
		note: "A cache that absorbs 90% of traffic creates a 10× cliff if a hot key expires all at once; single-flight coalescing or background refresh keeps database load flat."
	}}
>

When introducing caches and read replicas, decide explicitly which reads tolerate staleness:
- **Public feeds, product catalogs, counts:** Eventual consistency (seconds of lag) is fine; serve from ElastiCache and read replicas.
- **Read-your-own-writes (profile edits, newly submitted posts):** Pin the writing user's reads to the primary for a few seconds (via a short-lived cookie/flag or write-through cache) so their own UI never jumps backward.
- **Billing, inventory decrements, authentication:** Always read and write on the primary with strong consistency.

</SocraticStep>

### 3. Autoscaling delays, connection pools, and database write scaling

Turning on <Term id="autoscaling">autoscaling</Term> is not magic. Two real-world traps bite teams scaling from 100k to 10M users:

1. **Warm-up lag:** Reactive autoscaling (e.g., scale out when average CPU > 70% for 2 minutes) takes 3–5 minutes to detect load, launch an instance or container, pull the image, boot the app, and pass ALB health checks. <Src id="wiki-autoscaling" /> Keep baseline headroom (target ~50–60% average CPU, not 90%), use fast container images or pre-baked AMIs, and layer **scheduled/predictive scaling** for known daily curves or marketing launches.
2. **Database <Term id="connection-pool">connection pool</Term> exhaustion:** Suppose each app server opens a pool of 50 PostgreSQL connections. At 10 servers, that is 500 connections — fine. During a spike, Auto Scaling launches 80 servers → **4,000 connections**, crashing RDS or thrashing memory. Place **Amazon RDS Proxy** (or PgBouncer) between the app tier and RDS to multiplex thousands of short-lived app connections onto a bounded pool of database connections.
3. **Breaking past the single-primary write ceiling:** When writes (not reads) saturate the RDS primary even on the largest instance:
   - **Federation (functional partitioning):** Split unrelated domains (e.g. `users`, `billing`, `analytics`) into separate RDS databases so each gets its own primary CPU and IOPS.
   - **Move suitable tables to NoSQL (DynamoDB):** High-write, simple-key workloads (sessions, clickstreams, shopping carts, rate-limit counters) scale horizontally out of the box in DynamoDB.
   - **Horizontal sharding:** Partition the remaining huge relational tables (e.g. `posts` or `orders`) across multiple RDS clusters by `user_id` or `tenant_id` using [consistent hashing](/modules/consistent-hashing). <Src id="primer-aws" />

## Bottlenecks and scaling

- **Single-AZ outage:** Run ALB, Auto Scaling web servers, ElastiCache, and RDS Multi-AZ across at least 2–3 Availability Zones. RDS Multi-AZ automatically promotes the synchronous standby and updates the DNS endpoint within ~60 seconds.
- **Hot database connections under autoscaling:** Insert RDS Proxy / PgBouncer so connection counts stay flat even when the web tier scales 10×.
- **Flash-crowd spikes faster than autoscaling:** Combine CloudFront edge caching for public pages, SQS buffering for write bursts, and <Term id="rate-limiting">rate limiting</Term> at the edge (AWS WAF / API Gateway) to shed abusive traffic before it hits origin servers.
- **Noisy background jobs:** Keep SQS worker fleets in a *separate* Auto Scaling Group scaled by queue depth (`ApproximateNumberOfMessagesVisible`), not CPU of the web tier, so a backlog of 500,000 emails never slows down live web requests.
- **Blind scaling without metrics:** Add <Term id="observability">observability</Term> (CloudWatch / Prometheus metrics, structured logs, distributed traces) at every stage. Track the four golden signals — latency, traffic, errors, and saturation — so you fix the *real* bottleneck instead of guessing. <Src id="primer-aws" />

## Trade-offs

| Scaling lever | What bottleneck it fixes | Pros | Cons / new failure modes |
| --- | --- | --- | --- |
| Vertical scaling | Early CPU / RAM / IOPS limits | Zero code changes, simple | Hard hardware ceiling, downtime on resize, single point of failure |
| Stateless + ALB + Autoscaling | Web-tier CPU and availability | Scales linearly, survives AZ loss | Requires externalized state; warm-up lag on sudden spikes |
| ElastiCache + Read Replicas | Read-heavy DB saturation | 10×–50× read capacity, sub-ms hits | Stale reads, replication lag, cache stampedes, invalidation bugs |
| SQS + Async Workers | Slow/bursty write tasks | Smooths spikes, fast HTTP responses | Eventual completion, duplicate-delivery handling (idempotency needed) |
| Federation / Sharding / NoSQL | Primary DB write & storage ceiling | Scales writes and TB+ datasets | No cross-shard joins/transactions, higher operational complexity |

- **Managed services vs self-hosted:** Managed AWS services (RDS, ElastiCache, ALB, SQS, S3) cost more per raw compute dollar than running PostgreSQL or RabbitMQ yourself on EC2, but they eliminate patching, failover engineering, and 3 AM paging for small teams. <Src id="primer-aws" />
- **Reactive vs predictive autoscaling:** Reactive scaling saves money on unpredictable traffic but lags sudden spikes; predictive/scheduled scaling eliminates lag for known peaks at the cost of slight over-provisioning. <Src id="wiki-autoscaling" />
- **Over-engineering vs incremental growth:** Every new box adds network hops, failure modes, and monitoring burden. Only introduce sharding or microservices when measurements prove simpler levers are exhausted.

## Interview tips

- **Grow the diagram live in stages.** Start with 1 box, state what breaks at 10k, 100k, 1M, and 10M users, and draw the next box only to fix that named bottleneck. Interviewers love seeing restraint as much as scale.
- **Call out statelessness before the load balancer.** Explicitly say "move sessions to Redis and uploads to S3 first" — it shows you have actually operated web fleets.
- **Anchor every step in observability.** Mention monitoring CPU, p99 latency, cache hit ratio, replication lag, and queue depth so your scaling decisions sound evidence-driven.
- **Name the hidden cliffs.** Mentioning RDS connection-pool exhaustion under autoscaling, read-your-own-writes lag, and autoscaling warm-up delay immediately signals senior-level cloud experience.

**Common mistakes:**

- Drawing a 15-box sharded microservices diagram in minute 2 before establishing traffic or bottlenecks.
- Putting a load balancer in front of stateful web servers without moving sessions or local file uploads out first.
- Assuming autoscaling handles instant 10× flash crowds with zero headroom or pre-warming.
- Forgetting that scaling out web servers multiplies open database connections.
- Treating AWS service names as magic without explaining the underlying distributed-systems mechanism (replication, caching, queueing, partitioning).

## Common follow-up questions

### How do you prevent autoscaled web servers from exhausting RDS database connections?

<FollowUpProbe>

Place a managed connection pooler such as **Amazon RDS Proxy** (or self-hosted PgBouncer) between the app tier and RDS. Each app server connects to the proxy, which multiplexes thousands of mostly idle client connections onto a small, bounded pool of active database connections. As a bonus, RDS Proxy holds connections open briefly during a Multi-AZ failover, reducing application error spikes by up to 60–70%.

</FollowUpProbe>

### A user updates their profile and immediately refreshes, seeing their old bio from a read replica. How do you fix this?

<FollowUpProbe>

Provide **read-your-own-writes** consistency without sending all global traffic to the primary. When a user performs a write, set a short-lived flag (for example, a 3-second cookie or Redis timestamp `last_write:{user_id}`) and route *that user's* reads to the primary (or update the cache directly on write) until the window expires. Every other user continues hitting caches and read replicas.

</FollowUpProbe>

### When should you federate or move a table to DynamoDB instead of sharding RDS?

<FollowUpProbe>

Almost always **before** sharding RDS. Sharding a relational database adds cross-shard join headaches, distributed transaction limits, and painful resharding. First split independent business domains into separate RDS instances (**federation**), and offload high-write, key-lookup tables that do not need SQL joins (such as sessions, event logs, or notifications) to **DynamoDB**. Only shard RDS when a single core relational table exceeds one primary's write or storage ceiling even after federation and caching.

</FollowUpProbe>

### What happens if an entire AWS Availability Zone goes dark?

<FollowUpProbe>

With Multi-AZ deployment: Route 53 and the Application Load Balancer detect failed health checks in the affected AZ and stop routing traffic there within seconds, shifting requests to healthy web servers in the remaining AZs (which Auto Scaling expands to cover the lost capacity). ElastiCache and RDS Multi-AZ automatically promote their standby nodes in another AZ within ~30–60 seconds. S3 and SQS are natively multi-AZ regional services and continue operating without intervention.

</FollowUpProbe>

### How do you handle a sudden 10× flash-crowd spike when EC2 autoscaling takes 3–4 minutes to warm up?

<FollowUpProbe>

Layer three defenses because reactive EC2 autoscaling alone is too slow for an instant 10× spike: (1) absorb read bursts at the edge with **CloudFront** caching and short TTLs; (2) buffer write bursts into **SQS** queues so web servers return `202 Accepted` quickly while workers drain the backlog at a steady pace; and (3) keep ~30–40% baseline headroom (or use **ECS/Fargate** containers with faster ~20–30 second startup plus scheduled/predictive scaling ahead of known launches).

</FollowUpProbe>

## Go deeper

- [System Design Primer, Design a system that scales to millions of users on AWS](https://github.com/donnemartin/system-design-primer/blob/master/solutions/system_design/scaling_aws/README.md): the classic step-by-step cloud scaling progression.
- [AWS Architecture Center, AWS Well-Architected Framework](https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html): official pillars for reliability, performance efficiency, and cost optimization on AWS.
- [Amazon Builders' Library, Avoiding Fallback in Distributed Systems](https://aws.amazon.com/builders-library/avoiding-fallback-in-distributed-systems/): how AWS engineers design resilient, predictable multi-AZ systems under overload.
- [AWS Documentation, Amazon RDS Proxy](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/rds-proxy.html): how connection pooling protects relational databases under elastic compute scaling.

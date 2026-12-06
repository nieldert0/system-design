---
slug: availability-patterns
title: Availability patterns
section: availability
upgraded: true
socratic: true
readFirst:
  - consistency-patterns
  - load-balancers
sources:
  - id: primer
    title: The System Design Primer, Availability patterns
    url: https://github.com/donnemartin/system-design-primer#availability-patterns
    license: CC BY 4.0
    use: reworded
  - id: sre-book
    title: Betsy Beyer et al., Google Site Reliability Engineering — Embracing Risk
    url: https://sre.google/sre-book/embracing-risk/
    license: CC BY-NC-ND 4.0
    use: reworded
  - id: aws-multiaz
    title: AWS Builders' Library, Static Stability Using Availability Zones
    url: https://aws.amazon.com/builders-library/static-stability-using-availability-zones/
    license: All rights reserved
    use: reworded
  - id: wiki-ha
    title: Wikipedia, High availability
    url: https://en.wikipedia.org/wiki/High_availability
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: What are the two complementary architectural patterns used to achieve high availability?
    options:
      - Caching and denormalization
      - Fail-over and replication
      - Polling and long-polling
      - Vertical scaling and compression
    correct: 1
    explanation: High availability relies on replication (keeping redundant copies of data and compute) paired with fail-over (detecting failure and routing traffic to healthy copies).
  - prompt: In active-passive failover, what triggers the passive standby to take over traffic, and what mainly controls downtime length?
    options:
      - Manual email alerts; CPU clock speed
      - Missed heartbeats between active and passive; whether the passive is in hot, warm, or cold standby
      - Weekly cron jobs; the number of database tables
      - Client-side JavaScript retries; TLS certificate length
    correct: 1
    explanation: When heartbeats stop arriving, failover begins; a hot standby is already running and warm, whereas a cold standby must boot and warm caches first.
  - prompt: Two active-active regions each run at 80% peak CPU utilization during normal operation. Region A goes dark and DNS shifts 100% of traffic to Region B. What happens?
    options:
      - Region B handles the traffic smoothly at 80% CPU
      - Region B is hit with 160% of its capacity and collapses in a cascading overload outage
      - DNS automatically doubles Region B's CPU cores
      - Traffic is buffered safely inside DNS resolvers until Region A recovers
    correct: 1
    explanation: Without static-stability headroom (running below 50% capacity in a 2-region active-active setup), failover overloads the surviving region and turns a partial outage into a total outage.
  - prompt: Three independent components, each 99.9% available, sit in sequence on every request path. What is the approximate overall availability?
    options:
      - 99.9%
      - About 99.7%
      - 99.9999%
      - 100%
    correct: 1
    explanation: "Components in series multiply: 0.999 × 0.999 × 0.999 ≈ 0.997 (99.7%), which allows over 26 hours of downtime per year."
  - prompt: Two independent, redundant components, each 99.9% available, run in parallel behind a load balancer. What is their combined theoretical availability?
    options:
      - 99.8%
      - 99.9%
      - 99.9999%
      - 99.95%
    correct: 2
    explanation: "In parallel, both must fail simultaneously: 1 − (0.001 × 0.001) = 0.999999 (six 9s), assuming failures are truly independent."
  - prompt: Roughly how much total downtime per year does a 99.99% ("four 9s") availability target allow?
    options:
      - 8 hours 45 minutes
      - About 52.6 minutes
      - 5 minutes 15 seconds
      - 3.65 days
    correct: 1
    explanation: "Four 9s allows 0.01% downtime: 525,600 minutes/year × 0.0001 ≈ 52.56 minutes per year."
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import FailoverFlow from '#lib/diagrams/FailoverFlow.svelte';
	import AvailabilitySeriesParallel from '#lib/diagrams/AvailabilitySeriesParallel.svelte';
</script>

Hardware fails, switches drop packets, disks die, and bad deployments happen. **High availability** is the discipline of keeping a service answering requests despite those failures—by eliminating single points of failure with spare capacity and automating the switch when something breaks.

## What it is

High availability rests on two complementary patterns: **<Term id="failover">fail-over</Term>** (detecting that a healthy component has died and shifting traffic to a backup) and **<Term id="replication">replication</Term>** (maintaining redundant copies of data and compute so the backup actually has what it needs to serve requests). <Src id="primer" /> <Src id="wiki-ha" />

Teams quantify availability as the percentage of time—or percentage of requests—a service succeeds, expressed in **"nines"** (for example, `99.99%` is called **four 9s**). <Src id="primer" /> Alongside uptime percentage, production availability designs always specify two recovery targets:

- **RTO (Recovery Time Objective):** The maximum tolerable downtime—how long it takes to detect a failure and restore service.
- **RPO (Recovery Point Objective):** The maximum tolerable data loss measured in time—how many seconds of recently written data could be lost if the active node dies before replicating to its standby.

## How it works

### Active-passive failover: heartbeats, standby modes, and split-brain

In **active-passive** (also called primary-standby) failover, only the **active** server handles live client traffic while one or more **passive** servers sit on standby. The active and passive nodes exchange periodic **heartbeats** (or a coordinator checks health). If heartbeats stop arriving for a configured threshold, the passive node promotes itself, takes over the active's virtual <Term id="ip-address">IP address</Term> (or updates <Term id="dns">DNS</Term> / the <Term id="load-balancer">load balancer</Term>), and resumes service. <Src id="primer" />

<FailoverFlow />

How long clients experience an outage (your RTO) depends on the standby's warmth:

- **Hot standby:** The passive server is already booted, running the application, and continuously receiving replicated state. Failover takes seconds (just heartbeat timeout + IP/DNS cutover).
- **Warm standby:** The server is running at reduced scale or with slightly lagging snapshots, requiring a brief catch-up or scale-up step (minutes).
- **Cold standby:** Hardware or VMs are only provisioned and started after failure is detected, loading from backups (tens of minutes to hours).

The classic danger in active-passive failover is **split-brain**: if the heartbeat cable breaks while the old active server is still alive and reachable by clients, _both_ servers may believe they are active and accept conflicting writes. Production systems prevent this using a majority-quorum consensus coordinator (such as etcd or ZooKeeper) and **fencing** (revoking storage tokens or powering off the old node via STONITH—Shoot The Other Node In The Head) before promoting the standby.

### Active-active failover: load sharing, headroom, and state sync

In **active-active** failover, two or more servers (or entire regions) handle live traffic simultaneously, spreading load across all of them. For public-facing tiers, <Term id="dns">DNS</Term> or a global <Term id="load-balancer">load balancer</Term> distributes traffic across every healthy pool; for internal tiers, clients or service discovery route across all active endpoints. <Src id="primer" />

Active-active eliminates idle standby hardware and cuts failover time dramatically because every node is already warm and serving traffic. However, it introduces two hard engineering requirements:

1. **Shared-state synchronization:** For <Term id="stateless">stateless</Term> web/API servers, active-active is straightforward. For stateful databases, active-active requires multi-primary replication and conflict resolution (or partitioning users to home regions) so concurrent writes do not corrupt data.
2. **Static-stability headroom:** Every surviving pool must have enough pre-provisioned spare capacity to absorb the dead pool's traffic immediately—without waiting for slow autoscaling during an outage. <Src id="aws-multiaz" />

<SocraticStep
label="Spot the active-active capacity trap"
prompt="You run an active-active API across two data centers (US-East and US-West) with 50/50 DNS load balancing. To save money, you size each data center so it runs at 80% CPU utilization during peak evening traffic. One night, US-East loses power and health checks shift 100% of traffic to US-West. What happens next?"
options={[
'US-West is suddenly hit with 160% of its capacity, queues back up, latency spikes, health checks fail, and US-West crashes too—turning a single-region failure into a total outage',
'US-West stays at 80% CPU because DNS caches half the requests',
'Autoscaling adds 200 new servers in 5 milliseconds with zero errors'
]}
correct={0}
nudge="If US-West is already at 80% utilization handling half of your traffic, what utilization does it need to handle 100% of your traffic when US-East disappears?"
devilsAdvocate={{
		prompt: 'Why is relying on a cloud provider\'s autoscaler (or spinning up new VMs) during a major AZ/region outage considered dangerous compared to pre-provisioned "static stability"?',
		options: [
			'During a real AZ outage, control-plane APIs are often degraded or flooded by every customer trying to launch replacement instances at once; static stability keeps pre-warmed N + 1 headroom already running so failover needs zero new launches',
			'Because autoscalers cannot run in Linux'
		],
		correct: 0,
		note: 'AWS calls this static stability: size a 2-AZ fleet at <= 50% peak utilization (or 3-AZ at <= 66%) so losing an entire zone requires zero control-plane scaling to survive.'
	}}
>

Active-active only delivers real availability if you provision **`N + 1` headroom** (at most **50% peak utilization** across 2 zones, or **66%** across 3 zones). Running at 80% across 2 zones gives you _cost efficiency_, not fault tolerance—the moment one zone fails, the surviving zone collapses under 2x load. <Src id="aws-multiaz" />

</SocraticStep>

### Measuring availability: nines, error budgets, and series vs. parallel math

Each additional "9" cuts your allowed downtime by a factor of 10—and typically increases engineering and infrastructure cost by roughly an order of magnitude. <Src id="primer" /> <Src id="sre-book" />

| Availability | Name                | Downtime / year | Downtime / month | Downtime / week | Downtime / day |
| ------------ | ------------------- | --------------- | ---------------- | --------------- | -------------- |
| 99%          | Two 9s              | 3d 15h 39m      | 7h 18m           | 1h 40m          | 14m 24s        |
| 99.9%        | Three 9s            | 8h 45m 57s      | 43m 49.7s        | 10m 4.8s        | 1m 26.4s       |
| 99.95%       | Three-and-a-half 9s | 4h 22m 58s      | 21m 54.8s        | 5m 2.4s         | 43.2s          |
| 99.99%       | Four 9s             | 52m 35.7s       | 4m 23s           | 1m 5s           | 8.6s           |
| 99.999%      | Five 9s             | 5m 15.6s        | 26.3s            | 6.0s            | 0.86s          |

Real systems are built from many components. Overall availability depends on whether components sit **in sequence (series)** or **in parallel (redundant)**: <Src id="primer" />

- **In sequence (series):** Every component on the critical path must succeed for the request to succeed, so availability _decreases_: `A_total = A_1 × A_2 × ... × A_n`. Two `99.9%` components in series yield `0.999 × 0.999 = 99.8%` (doubling your downtime).
- **In parallel (redundant):** The request succeeds as long as _at least one_ copy is up, so all copies must fail together for an outage: `A_total = 1 − (1 − A_1) × (1 − A_2)`. Two independent `99.9%` components in parallel yield `1 − (0.001 × 0.001) = 99.9999%` (six 9s).

<AvailabilitySeriesParallel />

<SocraticStep
label="Why six 9s on paper becomes three 9s in production"
prompt="You place two 99.9% web servers in parallel behind a load balancer. On paper, `1 - (0.001 × 0.001) = 99.9999%` (31 seconds of downtime per year). Yet in production, your service still suffers 8 hours of downtime (99.9%). Which explanation best accounts for the gap?"
options={[
'The parallel formula assumes independent failures, but both servers share correlated failure modes (the same bad config push, the same availability zone power grid, or a single downstream 99.9% database in series)',
'The parallel availability formula is mathematically incorrect',
'Load balancers reduce availability to 50%'
]}
correct={0}
nudge="Check the hidden assumption behind multiplying `(1 - A_1) × (1 - A_2)`: what if both servers run in the same rack, receive the same buggy deploy at the same second, or talk to one single database?"
devilsAdvocate={{
		prompt: 'Suppose your primary database uses asynchronous replication to a hot standby (100 ms replication lag) and fails over automatically in 5 seconds when the primary dies. What are your approximate RTO and RPO?',
		options: [
			'RTO ≈ 5 seconds of downtime, and RPO ≈ 100 ms (any writes committed on the primary in that last 100 ms before crash are lost)',
			'RTO = 0 and RPO = 0 because the standby is hot'
		],
		correct: 0,
		note: 'Hot standby shrinks RTO to seconds, but only synchronous replication shrinks RPO to zero.'
	}}
>

The parallel formula only holds when failures are **statistically independent**. In production, **correlated failures**—pushing a broken config to all servers simultaneously, placing both copies in the same power zone, or leaving a single un-replicated database in series—dominate real outages. True high availability requires isolating failure domains (multiple AZs, staged canary rollouts, and redundant tiers end to end). <Src id="sre-book" />

</SocraticStep>

### Replication, RPO, and RTO: the durability–availability link

Failover alone cannot protect data if the standby does not have the latest writes. If the active database crashes before newly committed rows are replicated asynchronously to the passive standby, those rows are lost (**RPO > 0**). <Src id="primer" /> To achieve **RPO = 0**, you must replicate **synchronously** to at least one standby in another Availability Zone before acknowledging the write—accepting a small cross-AZ <Term id="latency">latency</Term> increase (~1–3 ms) in exchange for zero data loss on failover.

## Worked example

You are tasked with designing an e-commerce checkout API with a **99.99% (four 9s)** availability SLA. Let's walk through the math and architecture step by step.

**Step 1, compute the downtime budget.** Before picking hardware, translate the target into concrete minutes so every architectural choice has a budget.

<Checkpoint
	prompt="A 99.99% (four 9s) availability target allows 0.01% downtime over a 365-day year (525,600 minutes). Roughly how many minutes of total downtime per year does four 9s allow?"
	answer={52.6}
	unit="minutes"
	tolerance={0.05}
	nudge="Multiply 525,600 minutes in a year by 0.0001 (which is 0.01% = 1 - 0.9999)."
	explanation="525,600 × 0.0001 = 52.56 minutes per year (about 4.4 minutes per month). A single manual failover that takes 30 minutes at 3 a.m. burns more than half your annual budget!"
/>

**Step 2, audit the serial dependency chain.** Suppose a checkout request currently flows in **sequence** through four single-instance components, each `99.9%` available:

1. Edge <Term id="load-balancer">Load Balancer</Term> (`0.999`)
2. Checkout API server (`0.999`)
3. Primary Postgres DB (`0.999`)
4. Product Recommendations microservice (`0.999`)

Multiplying them in series gives `0.999^4 ≈ 99.60%`—over **35 hours** of downtime per year, missing our 52.6-minute budget by 40x!

**Step 3, redesign to reach 99.99%.**

- **Decouple non-critical serial dependencies:** Product recommendations are nice to have, not required to take payment. Wrap that call in a 50 ms timeout and circuit breaker that falls back to an empty list on error—removing it from the serial availability formula completely.
- **Parallelize stateless tiers across 3 AZs:** Run redundant managed load balancers and a 3-AZ stateless API fleet provisioned at `<= 50%` peak CPU so losing an entire AZ requires zero autoscaling (**static stability**).
- **Eliminate the database SPOF:** Deploy Multi-AZ Postgres with **synchronous replication** (`RPO = 0`) and automated health-checked failover completing in `< 30 seconds` (`RTO < 30s`). Even two unexpected failovers per year consume only ~1 minute of our 52.6-minute budget.
- **Guard against correlated deploy failures:** Roll out code via canary deployments (1% -> 10% -> 50% -> 100%) with automatic rollback on elevated 5xx errors so a bad release never takes out all three zones simultaneously.

## In the real world

- **Amazon RDS Multi-AZ.** Maintains a hot standby in a physically separate Availability Zone with synchronous block-level replication (`RPO = 0`). If the primary host or AZ fails, AWS detects missed heartbeats and automatically flips the database DNS record to the standby in roughly 60 seconds without manual intervention.
- **Netflix Multi-Region Active-Active.** Operates stateless services and replicated Cassandra clusters across multiple AWS regions with pre-provisioned headroom. Using automated traffic evacuation ("Kong" / Zuul regional failover) and Chaos Kong drills, Netflix can evacuate an entire failed AWS region in minutes without interrupting viewers.
- **Cloudflare Anycast & BGP Failover.** Runs active-active edge <Term id="reverse-proxy">reverse proxies</Term> in 300+ cities advertising the same Anycast IP prefixes. If a data center loses power or fiber, BGP automatically withdraws its route and global internet routers shift user traffic to the next closest healthy PoP within seconds.
- **Google SRE Error Budgets.** Rather than chasing an impossible 100% uptime, Google SRE treats the complement of the SLO (e.g., `0.01%` for four 9s = 52.6 min/year) as an **error budget**. While budget remains, teams ship features rapidly; if outages burn the budget, feature launches freeze until reliability is restored. <Src id="sre-book" />

## Trade-offs

| Pattern                                 | Failover time (RTO)     | Hardware utilization                       | State complexity                        | Infrastructure cost |
| --------------------------------------- | ----------------------- | ------------------------------------------ | --------------------------------------- | ------------------- |
| Active-passive (cold)                   | Tens of minutes – hours | Low (standby off)                          | Low                                     | Lowest              |
| Active-passive (hot)                    | Seconds – 1 minute      | 50% (standby idle)                         | Low – Medium                            | Medium              |
| Active-active (single region, multi-AZ) | Near-zero               | High (must keep `N + 1` headroom)          | Medium                                  | Medium – High       |
| Active-active (multi-region)            | Near-zero               | High (keep <= 50% per region for 2-region) | Very high (multi-region sync/conflicts) | Highest             |

- **Every extra 9 costs roughly 10x more effort.** Jumping from `99.9%` to `99.99%` requires automated failover, multi-AZ redundancy, and zero-downtime deploys; jumping to `99.999%` (5 minutes/year) requires multi-region active-active, automated chaos testing, and hardware/network diversity that most businesses cannot justify.
- **Active-active utilization vs. simplicity.** Active-active uses all servers during normal traffic, but requires shared-state coordination and strict headroom discipline; active-passive leaves standby hardware idle, but keeps stateful database writes simple on one primary.
- **Automated failover vs. false-positive flaps.** Manual failover at 3 a.m. destroys a four-9s budget, but overly sensitive automated failover can trigger unnecessary flips during brief network blips—causing brief write stalls or split-brain if fencing is weak.

## Interview tips

- **Start from the availability target (the nines) and convert it to minutes.** Immediately translating `99.99%` into `~52 minutes/year` (~4.4 min/month) proves why manual failover is impossible and grounds every subsequent design choice.
- **Walk the request path and count serial dependencies.** Show the interviewer how every required synchronous service hop multiplies availability downward, and explicitly move non-critical features (analytics, recommendations, emails) off the critical path via timeouts, fallbacks, or async queues.
- **Mention static-stability headroom in active-active designs.** Pointing out that 2-region active-active must stay under 50% peak utilization (or 3-AZ under 66%) to survive failover without cascading overload is a strong senior signal.
- **State both RTO and RPO when discussing database failover.** Clarify whether replication to the standby is synchronous (`RPO = 0`, slight write latency cost) or asynchronous (`RPO > 0`, risk of losing recent commits on crash).

**Common mistakes:**

- **Assuming `1 - (1 - A)^2` applies when both servers share a failure domain.** Two servers in the same rack, on the same power supply, or receiving the same simultaneous deploy fail together.
- **Forgetting a single point of failure in the chain.** Putting 10 stateless web servers in parallel behind a single un-replicated database or single load balancer caps the whole system at that single component's availability.
- **Running active-active at 85% utilization and relying on autoscaling during an outage.** When one region fails, the surviving region melts down before autoscaling can finish booting new instances.
- **Ignoring split-brain in active-passive failover.** Always mention quorum-backed leader election and fencing so a temporarily unreachable old active cannot resume writing alongside the new active.

## Common follow-up questions

### Why doesn't putting two 99.9% servers in parallel always give you 99.9999% availability in production?

<FollowUpProbe>

Because the parallel formula `1 - (1 - A_1)(1 - A_2)` assumes failures are **statistically independent**. In real production systems, correlated failures dominate: a bad code deployment or config change pushed to both servers at once, a shared Availability Zone power/network outage, a poison-pill user request that crashes whichever server receives it, or a single shared database sitting in series behind both servers. Reaching four or five 9s requires isolating failure domains across AZs/regions, rolling out changes via canaries, and eliminating shared SPOFs.

</FollowUpProbe>

### How do you prevent split-brain during active-passive failover?

<FollowUpProbe>

Split-brain happens when heartbeats are interrupted by a network partition rather than a crash, causing the passive standby to promote itself while the old active is still alive and accepting writes. You prevent it by using an odd-sized **consensus quorum** (such as etcd or ZooKeeper) to grant leadership leases—so only one side of a partition can hold the lease—combined with **fencing** (monotonic fencing tokens verified by the storage tier, or STONITH power-off / network isolation of the old active) before the standby accepts writes.

</FollowUpProbe>

### Why do most production teams target 99.9% or 99.99% instead of 99.999% or 100%?

<FollowUpProbe>

First, **100% is impossible** because end-user ISPs, DNS resolvers, mobile networks, and client devices themselves have lower availability—your users cannot even perceive the difference between `99.999%` and `100%`. Second, every extra 9 multiplies infrastructure, multi-region complexity, and operational overhead by roughly an order of magnitude while shrinking your **error budget** to almost zero (5 minutes/year for five 9s), slowing down product velocity. Google SRE recommends picking the _lowest_ availability target that keeps users happy. <Src id="sre-book" />

</FollowUpProbe>

### How do you stop non-critical downstream services from dragging down your serial availability?

<FollowUpProbe>

Remove them from the synchronous critical path. For read dependencies like product recommendations, badges, or personalized banners, wrap calls in tight **timeouts**, **circuit breakers**, and **graceful fallbacks** (serving cached or default content when the dependency is degraded). For write side effects like sending confirmation emails, updating search indexes, or logging analytics, publish an event to a durable **message queue** asynchronously so an outage in the email service never blocks checkout.

</FollowUpProbe>

## Go deeper

- [Google SRE Book: Embracing Risk & Service Level Objectives](https://sre.google/sre-book/embracing-risk/): why 100% is the wrong target, how error budgets work, and how serial/parallel math shapes SLOs.
- [AWS Builders' Library: Static Stability Using Availability Zones](https://aws.amazon.com/builders-library/static-stability-using-availability-zones/): why pre-provisioned headroom beats reactive autoscaling during real AZ failures.
- [The System Design Primer: Availability patterns](https://github.com/donnemartin/system-design-primer#availability-patterns): concise interview cheat sheet for active-passive, active-active, and nines math.

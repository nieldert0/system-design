---
slug: cap-theorem
title: CAP theorem
section: availability
upgraded: true
socratic: true
readFirst:
  - how-the-internet-works
  - load-balancers
sources:
  - id: primer
    title: The System Design Primer, CAP theorem
    url: https://github.com/donnemartin/system-design-primer#cap-theorem
    license: CC BY 4.0
    use: copied
  - id: wiki-pacelc
    title: Wikipedia, PACELC design principle
    url: https://en.wikipedia.org/wiki/PACELC_design_principle
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: In CAP, what does consistency mean?
    options:
      - The data is valid according to the schema
      - Every read receives the most recent write or an error
      - Every request gets a response
      - Writes are fast
    correct: 1
    explanation: CAP consistency is about reads seeing the latest write. It is not the C in ACID.
  - prompt: Why must real distributed systems support partition tolerance?
    options:
      - It is required by law
      - Networks aren't reliable, so partitions will happen
      - It makes reads faster
      - It is free
    correct: 1
    explanation: Since partitions happen, the real choice is between consistency and availability during one.
  - prompt: During a partition, a CP system typically...
    options:
      - Returns possibly stale data
      - Returns an error or times out rather than risk stale data
      - Ignores writes
      - Drops the partition permanently
    correct: 1
    explanation: CP prefers correctness. Waiting for the partitioned node might result in a timeout error.
  - prompt: Which business need fits AP?
    options:
      - Bank balance transfers
      - A social feed where slightly stale likes are fine but downtime is not
      - Seat booking with no overselling
      - Unique username registration
    correct: 1
    explanation: AP suits cases that can accept eventual consistency.
  - prompt: What does PACELC add to CAP?
    options:
      - Nothing
      - Even without a partition, there is a trade-off between latency and consistency
      - A fourth guarantee called durability
      - That CAP is wrong
    correct: 1
    explanation: Else (no partition), choose Latency or Consistency.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import CapPartitionFlow from '#lib/diagrams/CapPartitionFlow.svelte';
</script>

When a network splits your servers apart, each side must choose: refuse to answer, or answer with data that might be out of date. Rather than memorizing acronyms, derive the CAP theorem from a real split.

## What it is

>

You just derived the **CAP theorem**. In a distributed computer system, you can only support two of the following guarantees: <Src id="primer" />

- **Consistency** - Every read receives the most recent write or an error (not ACID schema validity)
- **Availability** - Every request receives a response, without guarantee that it contains the most recent version of the information
- **Partition Tolerance** - The system continues to operate despite arbitrary partitioning due to network failures

_Networks aren't reliable, so you'll need to support partition tolerance. You'll need to make a software tradeoff between consistency and availability._ <Src id="primer" />

## How it works

**<Term id="cp">CP - consistency and partition tolerance</Term>.** Waiting for a response from the partitioned node might result in a timeout error. CP is a good choice if your business needs require atomic reads and writes. <Src id="primer" />

**<Term id="ap">AP - availability and partition tolerance</Term>.** Responses return the most readily available version of the data available on any node, which might not be the latest. Writes might take some time to propagate when the partition is resolved. AP is a good choice if the business needs to allow for <Term id="eventual-consistency">eventual consistency</Term> or when the system needs to continue working despite external errors. <Src id="primer" />

<CapPartitionFlow />

>

CAP only describes behaviour during a partition. The **PACELC** idea extends it: if there is a **P**artition, choose **A**vailability or **C**onsistency; **E**lse, even when all is well, choose **<Term id="latency">Latency</Term>** or **Consistency**, because waiting for replicas to agree takes time. <Src id="wiki-pacelc" />

## Trade-offs

>

- **CP** keeps data correct but some requests fail during a partition. Good for money, inventory, unique constraints.
- **AP** keeps serving but some reads are stale and conflicting writes must be merged later. Good for feeds, counters, carts.
- Most systems are not purely one or the other; you can choose per feature, or tune it (e.g. quorum reads and writes).

## Interview tips

- Do not say "we pick CA". Partitions are not optional, so the choice is C or A when one happens.
- Tie the choice to the product: "Payments must be CP; the like count can be AP."
- Mention PACELC to show you know the latency cost of consistency exists even without failures.
- Clarify the vocabulary: CAP consistency is linearizability (freshness across nodes), not ACID schema validity; CAP availability is per-request non-error liveness during a partition, not annual SLA uptime.

**Common mistakes:**

- **Treating CAP as a whole-system binary.** Real architectures mix CP and AP per feature — even inside one e-commerce checkout flow.
- **Forgetting conflict resolution in AP.** Accepting writes on both sides of a split creates divergent versions that must be merged via last-write-wins, vector clocks, CRDTs, or application rules when the partition heals.
- **Ignoring normal-operation latency.** Focusing only on rare partitions misses the everyday cross-region RTT cost (PACELC's Else branch) that governs 99.9% of requests.
- **Assuming a single un-replicated database proves CA exists.** A single machine avoids partitions only by not being distributed, and loses availability completely when that machine fails.

## Worked example

Consider a global e-commerce store running in two regions: **US-East** and **EU-West**, connected by a transatlantic link with an **80 ms round-trip time**. Three services share the checkout experience:

1. **Ticket inventory** (500 remaining seats for a concert — overselling causes manual refunds and angry customers).
2. **Product like counter** (a social proof number on the product page — 3 seconds of lag is invisible).
3. **Shopping cart** (adding items before checkout — a failed "Add to Cart" click directly loses sales).

**Step 1, normal operation (PACELC's Else branch).** No cables are cut. When an EU user reserves a ticket, the inventory service must coordinate with US-East so two buyers never claim seat #500. That synchronous cross-ocean round trip adds **at least 80 ms** to every reservation write, plus local database time (~10 ms), putting reservation latency around **90–120 ms**. That is **EC** (Else → Consistency): the team willingly pays 80 ms of network latency to guarantee zero overselling.

Meanwhile, the product like counter and user profile bios serve reads from local EU replicas in **~5 ms** and replicate asynchronously to US-East. That is **EL** (Else → Latency): normal reads never pay the transatlantic round trip.

<Checkpoint
	prompt="Suppose the EU checkout page makes 3 sequential strongly consistent writes to US-East (80 ms RTT each) instead of batching them into 1. What is the minimum network-only latency in milliseconds?"
	answer={240}
	unit="ms"
	tolerance={0.1}
	nudge="Multiply 3 sequential round trips by 80 ms per transatlantic round trip."
	explanation="3 × 80 ms = 240 ms of pure speed-of-light waiting before any database or application work runs — showing why strongly consistent cross-region workflows minimize round trips."
/>

**Step 2, a transatlantic partition hits (CAP's P branch).** A subsea fiber cut isolates EU-West from US-East for 6 minutes. Heartbeats time out in both regions; neither region can tell whether the other region crashed or only the network split.

- **Ticket inventory chooses CP (PC/EC).** EU-West cannot reach the quorum/primary in US-East, so ticket-reservation writes in EU return `503 Service Unavailable` (or queue for retry). Users in EU cannot buy the last seat during those 6 minutes, which is painful, but **zero seats are double-sold**.
- **Like counter chooses AP (PA/EL).** EU-West keeps accepting like increments locally and serving reads with its local count. For 6 minutes, US and EU show slightly different counts. Because increments are commutative (a grow-only counter CRDT), when the fiber heals, the two regions sum their deltas and converge cleanly with zero lost likes.
- **Shopping cart chooses AP with checkout-time validation (PA/EL).** Following Amazon's Dynamo design, EU-West keeps accepting "Add to Cart" writes during the split so users never see an error while browsing. If the same user added items in both regions, the system merges the union of items on heal (the rare annoyance of a deleted item reappearing beats dropping a paying customer's cart). Final stock deduction still runs through the CP inventory service at checkout.

**Step 3, partition heals.** Reconciliation runs: the CP inventory ledger has zero conflicts to resolve; the AP like counters merge their regional deltas; the AP cart service unions any divergent versions. One application used **two different CAP profiles** and **two different PACELC profiles** deliberately, each anchored to business risk.

## In the real world

- **ZooKeeper and etcd (PC/EC).** Coordination stores used by Kubernetes, Kafka, and distributed locks run consensus protocols (Zab and Raft) that require a majority quorum (e.g. 2 of 3 or 3 of 5 nodes). A minority partition refuses writes (and linearizable reads) rather than risk split-brain — classic CP behaviour.
- **Apache Cassandra and Amazon DynamoDB (tunable, default PA/EL).** Dynamo-style stores let you tune consistency per request with quorum parameters (`N` replicas, `W` write acks, `R` read acks). With `R + W > N` (e.g. `N=3, W=2, R=2`), reads overlap the latest write; with `W=1, R=1`, nodes answer locally for low latency and high availability during partitions, reconciling conflicts via timestamps or read repair.
- **Google Spanner (PC/EC).** Spanner provides external consistency (linearizability) across global datacentres using Paxos groups plus TrueTime (GPS and atomic clocks) to bound clock uncertainty. During a partition, minority replicas stop serving writes, and during normal operation cross-region commits pay the quorum RTT plus the tiny TrueTime commit-wait.
- **PostgreSQL replication.** Asynchronous streaming replication behaves like **EL** (low write latency, replicas can lag by milliseconds or lose unshipped transactions on primary crash). Synchronous replication (`synchronous_commit = on` or `remote_apply`) shifts toward **EC/CP**: writes block until the standby confirms, trading write latency and availability during a link cut for zero data loss.

## Common follow-up questions

### Does CAP mean a CP system is unavailable 100% of the time during a partition?

<FollowUpProbe>

No — only the **partitioned minority** (or nodes unable to reach a quorum) must reject requests. In a 5-node Raft cluster split 3 vs. 2, the 3-node majority keeps serving reads and writes normally while the 2-node minority refuses writes to prevent split-brain.

</FollowUpProbe>

### Can you get around CAP by tuning quorum reads and writes (`R + W > N`)?

<FollowUpProbe>

No — tunable quorums let you choose where to sit on the C/A spectrum, not escape CAP. If a partition leaves a node unable to reach `W` replicas, a strict quorum write (`W=2` of `N=3`) must fail (CP); if you fall back to sloppy quorums or hinted handoff (`W=1`), it stays available (AP) but can serve stale reads until hints replay.

</FollowUpProbe>

### How does CAP Consistency differ from ACID Consistency?

<FollowUpProbe>

They are unrelated concepts that share a word. **ACID C** means every transaction moves the database from one valid state to another (obeying foreign keys, `NOT NULL`, unique constraints, and balance invariants). **CAP C** (linearizability) means every read across distributed replicas sees the most recent committed write or returns an error.

</FollowUpProbe>

### What happens when an AP system's partition heals and two nodes modified the same key?

<FollowUpProbe>

The system must detect and resolve the conflict. Common strategies are **last-write-wins (LWW)** using timestamps (simple, but silently drops concurrent updates and suffers clock skew), **vector clocks / siblings** that hand both versions to the application to merge (like Dynamo's shopping cart), or **CRDTs** (conflict-free replicated data types) whose operations commute mathematically (like counters and add-only sets).

</FollowUpProbe>

## Go deeper

- [Eric Brewer, CAP Twelve Years Later: How the "Rules" Have Changed (IEEE Computer, 2012)](https://www.infoq.com/articles/cap-twelve-years-later-how-the-rules-have-changed/): Brewer's own nuance on why "2 of 3" is misleading and how real systems manage partitions and recovery.
- [Martin Kleppmann, A Critique of the CAP Theorem (2015)](https://arxiv.org/abs/1509.05393): why CAP's narrow formal definitions confuse engineers and how delay-sensitivity replaces binary availability.
- [Daniel Abadi, Problems with CAP, and Yahoo's Little Known NoSQL System (PACELC, 2012)](https://dbmsmusings.blogspot.com/2010/04/problems-with-cap-and-yahoos-little.html): the original formulation of PACELC and why normal-case latency vs. consistency matters.
- [Dynamo: Amazon's Highly Available Key-value Store (SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf): the landmark AP design showing tunable quorums, vector clocks, and mergeable shopping carts.

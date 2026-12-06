---
slug: consistency-patterns
title: Consistency patterns
section: availability
upgraded: true
socratic: true
readFirst:
  - cap-theorem
  - replication
sources:
  - id: primer
    title: The System Design Primer, Consistency patterns
    url: https://github.com/donnemartin/system-design-primer#consistency-patterns
    license: CC BY 4.0
    use: reworded
  - id: wiki-ec
    title: Wikipedia, Eventual consistency
    url: https://en.wikipedia.org/wiki/Eventual_consistency
    license: CC BY-SA 4.0
    use: reworded
  - id: vogels-ec
    title: Werner Vogels, Eventually Consistent — Revisited
    url: https://www.allthingsdistributed.com/2008/12/eventually_consistent.html
    license: All rights reserved
    use: reworded
  - id: jepsen-models
    title: Kyle Kingsbury (Jepsen), Strong Consistency Models
    url: https://jepsen.io/consistency
    license: All rights reserved
    use: reworded
quiz:
  - prompt: What does weak consistency promise after a write completes?
    options:
      - Every subsequent read is guaranteed to see the write immediately
      - Subsequent reads may or may not see the write; delivery is best effort
      - Reads will always converge within a strict 10-millisecond bound
      - Writes are synchronously replicated to every node before returning
    correct: 1
    explanation: Weak consistency makes a best-effort attempt without guaranteeing that replicas or readers will ever observe a given write, as in live VoIP audio or ephemeral caches.
  - prompt: What does eventual consistency guarantee when new writes stop?
    options:
      - Replicas will immediately reject all reads during replication
      - Given enough time without new updates, all replicas converge to the same latest value
      - Every client is guaranteed to see its own writes on the very next millisecond
      - Data is always replicated synchronously across regions
    correct: 1
    explanation: Eventual consistency replicates asynchronously, so reads can observe stale data briefly, but all replicas eventually converge once updates propagate.
  - prompt: A user updates their profile bio and immediately refreshes the page, only to see their old bio because the read hit a lagging replica. Which client-centric guarantee directly prevents this glitch?
    options:
      - Weak consistency
      - Read-your-writes consistency
      - Best-effort caching
      - Round-robin DNS
    correct: 1
    explanation: Read-your-writes ensures a user always observes their own recent updates—for example by routing that user's reads to the primary or to a replica caught up past their write's version token.
  - prompt: A user refreshes a comment thread twice and sees a brand-new comment on the first load, then sees it vanish on the second load because the second request hit a slower replica. Which guarantee was violated?
    options:
      - Monotonic reads
      - Write-behind caching
      - Referential integrity
      - Load balancing
    correct: 0
    explanation: Monotonic reads guarantees that once a client observes a state at time T, subsequent reads by that client will never move backward to an older state.
  - prompt: In a quorum-replicated store with N = 5 replicas, if writes wait for W = 2 acknowledgements, what is the minimum read quorum R required so that every read quorum overlaps with every write quorum (W + R > N)?
    options:
      - R = 2
      - R = 3
      - R = 4
      - R = 5
    correct: 2
    explanation: To satisfy W + R > N with N = 5 and W = 2, you need 2 + R > 5, so R must be at least 4.
  - prompt: Why is Last-Write-Wins (LWW) based on wall-clock timestamps risky for concurrent updates to a shopping cart or bank ledger?
    options:
      - Wall clocks cannot be stored in databases
      - Clock skew across servers can cause an older write with a slightly faster clock to silently overwrite and drop a newer write
      - LWW requires synchronous multi-region consensus on every read
      - LWW only works with relational SQL databases
    correct: 1
    explanation: Physical clocks drift across machines, so comparing wall-clock timestamps can discard genuine concurrent updates without warning.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import ConsistencyFlow from '#lib/diagrams/ConsistencyFlow.svelte';
</script>

The moment you copy data onto more than one machine for fault tolerance or read scaling, those copies can temporarily disagree. **Consistency patterns** define the contract between your storage system and its callers: how fresh a read is guaranteed to be, how long replicas may diverge, and what anomalies users can observe in the meantime.

## What it is

In distributed systems, **consistency** describes how synchronized multiple copies of the same data appear to concurrent readers and writers. <Src id="primer" /> Note that this is different from the "C" in <Term id="acid">ACID</Term>, which refers to application-defined database invariants (such as a foreign key or a non-negative balance). Distributed consistency—specifically **linearizability** at the strongest end of the spectrum—means that once a write succeeds, every subsequent read anywhere in the system returns that write or a newer one, as if there were only a single copy of the data. <Src id="jepsen-models" />

Because synchronizing replicas across a network takes time and fails when links partition, there is no single "best" consistency level for an entire application. Real systems choose consistency **per feature**: a payment ledger demands strict freshness so money is never double-spent, while a social-media like counter or <Term id="dns">DNS</Term> record happily tolerates seconds of staleness in exchange for lower <Term id="latency">latency</Term> and higher availability.

## How it works

### The three core levels: weak, eventual, and strong

At a high level, replicated systems fall into three broad consistency tiers depending on how writes propagate from a primary or coordinator to replicas. <Src id="primer" />

- **Weak consistency.** After a write completes, subsequent reads may or may not see it; the system makes a best-effort attempt without promising convergence. This pattern appears in ephemeral <Term id="cache">caches</Term> like memcached and in real-time media such as VoIP, live video streaming, and fast-paced multiplayer games. If your phone drops signal for two seconds during a voice call, the audio from those two seconds is discarded rather than replayed out of order when reception returns. <Src id="primer" />
- **<Term id="eventual-consistency">Eventual consistency</Term>.** Writes are acknowledged locally and replicated asynchronously in the background. A read immediately after a write may return an older value, but if no new writes arrive for a key, all replicas are guaranteed to converge to the same state—typically within milliseconds to a few seconds. <Src id="primer" /> Classic examples include <Term id="dns">DNS</Term>, email delivery, CDN edge caches, and social feeds. Eventual consistency prioritizes high availability and low write latency even when replicas lag or networks partition. <Src id="wiki-ec" />
- **<Term id="strong-consistency">Strong consistency</Term>.** A write is replicated synchronously to the required replicas (or a consensus quorum) before the system acknowledges success to the caller. Any read that begins after the write finishes is guaranteed to see the new value or an even newer one. <Src id="primer" /> Relational databases with synchronous <Term id="replication">replication</Term>, distributed consensus stores like etcd, and linearizable key-value stores provide this guarantee for financial ledgers, inventory locks, and authentication state. <Src id="jepsen-models" />

<ConsistencyFlow />

### Client-centric session guarantees: closing the gap between eventual and strong

Pure eventual consistency is fast and resilient, but it exposes jarring user-facing glitches: you edit your profile name, reload the page, and see the old name; or you refresh a comment thread twice and watch a comment appear and then disappear. Rather than paying the full latency and availability cost of global strong consistency on every request, distributed systems often layer **client-centric guarantees** on top of asynchronous replication. <Src id="vogels-ec" /> <Src id="wiki-ec" />

- **Read-your-writes (read-your-own-writes).** A user who updates a record is guaranteed to see their own update on subsequent reads, even if other users still see the previous value for a few hundred milliseconds.
- **Monotonic reads.** Once a user observes data at version `v2`, future reads by that user will never travel backward in time to version `v1`.
- **Monotonic writes.** Writes from the same client are applied to replicas in the exact order the client issued them, preventing a newer edit from being overwritten by a delayed earlier edit.
- **Causal consistency.** If operation B depends on operation A (for example, replying to a comment), every reader who sees B is guaranteed to see A first—even if unrelated concurrent events appear in different orders across replicas.

<SocraticStep
label="Fix the vanishing profile edit without tanking throughput"
prompt="Your social app runs one Postgres primary and five read replicas with ~150 ms of asynchronous replication lag. A user edits their profile bio, gets a 200 OK, and their browser immediately reloads `/profile`, hitting a lagging replica and showing the old bio. How do you guarantee read-your-writes for that user WITHOUT forcing all 50,000 reads/sec onto the primary?"
options={[
'Route reads for that user to the primary (or wait for a replica whose applied LSN/version is at least the write token) only for a short window after their write, while all other users keep reading from replicas',
'Switch all 50,000 reads/sec to synchronous reads on the primary',
'Add a 5-second sleep inside the browser before reloading the page'
]}
correct={0}
nudge="Only the user who just wrote expects to see their own edit immediately. How can you pin just their subsequent reads—using a timestamp cookie or database LSN token—while leaving the other 99.9% of read traffic on fast replicas?"
devilsAdvocate={{
		prompt: 'What if the user edits their profile on their phone and two seconds later opens their laptop? Why does a browser cookie fail here, and how do you preserve read-your-writes across devices?',
		options: [
			'A browser cookie only lives on the phone; to cover cross-device reads, store the user\'s last-write timestamp or LSN in a shared low-latency session/metadata store (or route all reads of a user\'s own editable profile to the primary)',
			'Browser cookies automatically synchronize across phones and laptops via TCP'
		],
		correct: 0,
		note: 'Client-side tokens handle single-device sessions cheaply; cross-device read-your-writes requires either server-side tracking of last-write timestamps or routing self-profile reads to the primary.'
	}}
>

Pinning a writer's reads to the primary for a brief window (for example, 2 seconds after a mutation) or passing the write's **log sequence number (LSN)** in the session so a replica only serves the read once it has caught up past that LSN delivers **read-your-writes** at almost zero cost. Pairing that with **sticky replica routing** (hashing `user_id` to a specific replica while healthy) also eliminates backward time-travel glitches, giving you **monotonic reads** without synchronous cross-node coordination. <Src id="vogels-ec" />

</SocraticStep>

### Tunable consistency with quorums (N, W, R)

Leaderless and Dynamo-style databases—such as Apache Cassandra, Amazon DynamoDB's underlying lineage, and Riak—let you tune consistency per operation using three parameters: <Src id="vogels-ec" />

- **`N`**: Total number of replicas storing each key (commonly `3` or `5`).
- **`W`**: Write quorum—the number of replicas that must acknowledge a write before it succeeds.
- **`R`**: Read quorum—the number of replicas queried on a read before returning the highest-versioned value.

Whenever **`W + R > N`**, the set of nodes that acknowledged the latest write and the set of nodes queried by a read **must overlap by at least one replica** (by the pigeonhole principle). That overlapping replica holds the latest write, so the coordinator can compare versions across the `R` responses and return the newest value. Conversely, when **`W + R <= N`**, reads and writes may touch completely disjoint subsets of replicas, giving you lower latency and higher fault tolerance in exchange for eventual consistency. <Src id="vogels-ec" />

<SocraticStep
label="Spot the hidden catch in quorum math"
prompt="A team configures Cassandra with N = 3 replicas, W = 2, and R = 2 (`2 + 2 > 3`). They claim: 'Because W + R > N, our cluster now provides strict strong consistency (linearizability) just like a single-leader synchronous database.' Is that claim true?"
options={[
'No—even with W + R > N, edge cases like sloppy quorums during partitions, concurrent writes racing with wall-clock timestamps, or a half-completed write visible to one reader before another can still violate strict linearizability',
'Yes—W + R > N mathematically guarantees linearizability in all failure modes',
'No—W + R must equal 2N for any overlap to exist'
]}
correct={0}
nudge="Think about what happens if a write succeeds on 1 of 2 nodes before timing out (partial write), or if two clients write concurrently to the same key using unsynchronized clocks."
devilsAdvocate={{
		prompt: 'When two clients write to the same key concurrently on different replicas in a leaderless store, why is Last-Write-Wins (LWW) using server wall-clock timestamps dangerous for a shopping cart or counter?',
		options: [
			'NTP clock skew means a slightly older write from a fast-clock server can carry a higher timestamp and silently overwrite a newer write, permanently losing items or increments',
			'Wall-clock timestamps cannot be compared as integers'
		],
		correct: 0,
		note: 'LWW is simple and converges cleanly for idempotent overwrite-only state (like a user\'s latest GPS ping), but for mergeable state you need vector clocks, version vectors, or CRDTs.'
	}}
>

Quorum overlap (`W + R > N`) dramatically narrows the staleness window, but in leaderless databases it is best understood as **stronger-than-eventual** rather than strict linearizability unless paired with synchronous read repair, no sloppy quorums, and a consensus protocol (like Paxos lightweight transactions) to order concurrent writes. <Src id="jepsen-models" />

</SocraticStep>

### Handling divergent replicas: LWW, vector clocks, and CRDTs

Whenever a system allows writes during a network partition (<Term id="ap">AP</Term> behavior) or accepts concurrent writes on multiple replicas, two replicas can end up with conflicting values for the same key. The system needs a deterministic **conflict resolution** strategy so replicas converge cleanly:

- **Last-Write-Wins (LWW).** Each write carries a timestamp, and replicas keep the highest timestamp while discarding lower ones. LWW is dead simple and requires zero application merge logic, making it fine for immutable logs or "latest sensor reading" telemetry—but because physical clocks skew, LWW can silently drop concurrent updates.
- **Version vectors / vector clocks.** Each replica tracks a logical counter per node so the database can tell whether version B strictly happened after version A (overwrite cleanly) or whether A and B were written concurrently (keep both as **siblings** and let the application merge them, as Amazon's original Dynamo shopping cart did by taking the union of items).
- **CRDTs (Conflict-Free Replicated Data Types).** Specialized data structures—such as grow-only counters (`G-Counter`), positive-negative counters (`PN-Counter`), and observed-remove sets (`OR-Set`)—whose merge function is mathematically commutative, associative, and idempotent. Replicas can exchange state in any order and are guaranteed to converge without coordination.

## Worked example

Suppose you are designing the data layer for a global e-commerce marketplace operating across 3 regions (US-East, EU-West, AP-South) with **40 ms** average one-way cross-region network delay (**80 ms** round-trip) and **50 ms** asynchronous replica lag inside a region.

**Step 1, assign consistency per feature instead of globally.**

- **Inventory reservation & payment capture:** **Strong consistency** (single-leader synchronous quorum or relational <Term id="transaction">transaction</Term> with row locking). Overselling the last concert ticket or double-charging a card is unacceptable, so paying ~80–100 ms write latency is worth it.
- **Product descriptions, user profiles & reviews:** **Eventual consistency + read-your-writes**. A seller editing a product price must see their own edit immediately (via LSN-pinned replica or 2-second primary sticky routing), while shoppers in another region seeing the updated description 100 ms later is completely invisible.
- **Live "42 people viewing this item right now" counter:** **Weak consistency**. Maintained in an in-memory <Term id="cache">cache</Term> or best-effort counter; dropping an increment during a node restart hurts nobody.

**Step 2, size a quorum-replicated metadata store.** You deploy a 5-replica (`N = 5`) metadata cluster for product catalog attributes across 5 availability zones. To keep catalog updates fast, you configure writes to wait for **`W = 2`** replicas.

<Checkpoint
	prompt="With N = 5 total replicas and write quorum W = 2, what is the minimum read quorum R needed to satisfy W + R > N so every read overlaps with the latest write quorum?"
	answer={4}
	unit="replicas"
	tolerance={0.05}
	nudge="Plug N = 5 and W = 2 into the inequality W + R > N: 2 + R > 5. What is the smallest integer R that makes the left side strictly greater than 5?"
	explanation="2 + 4 = 6 > 5. With W = 2 and R = 4, you get fast writes (only 2 acks needed) at the cost of slower, less fault-tolerant reads (4 of 5 replicas must be reachable). If reads dominate, teams flip this to W = 4, R = 2 or balanced W = 3, R = 3."
/>

**Step 3, compare latency budgets.**

- Under **eventual consistency** (`W = 1`, `R = 1` in the local region), a write finishes in ~3 ms (local disk + network), and reads hit local replicas in ~2 ms—with a ~50 ms window where remote readers may see stale data.
- Under **strong consistency** across regions (synchronous quorum spanning US-East + EU-West), every write pays at least one cross-region RTT (~80 ms) plus disk `fsync` (~5 ms), pushing p50 write latency to **~85 ms** and hurting <Term id="tail-latency">tail latency</Term> whenever a transatlantic link jitters.
- By scoping strong consistency strictly to checkout/inventory (~2% of traffic) and serving the remaining 98% of catalog/browse traffic with eventual consistency + read-your-writes, the marketplace keeps browsing snappy while protecting every dollar.

## In the real world

- **Amazon DynamoDB.** Exposes consistency directly in its API on a per-request basis: **eventually consistent reads** (default) read from any replica at half the Read Capacity Unit cost (`0.5 RCU`), while **strongly consistent reads** route to the partition leader at full cost (`1.0 RCU`) and return every write acknowledged prior to the read.
- **Apache Cassandra.** Lets callers choose tunable consistency per query (`ONE`, `LOCAL_QUORUM`, `QUORUM`, `ALL`) alongside background **read repair**, **hinted handoff**, and **anti-entropy Merkle tree** synchronization so lagging replicas converge automatically.
- **DNS and CDNs.** Global <Term id="dns">DNS</Term> resolvers and <Term id="cdn">CDN</Term> edge PoPs rely on <Term id="ttl">TTL</Term>-bounded eventual consistency. Updating a DNS record can take minutes or hours to propagate as caches expire—trading immediate global freshness for planetary-scale availability and sub-millisecond lookups.
- **Meta TAO (Social Graph).** Replicates the social graph asynchronously across global data centers so reads stay local and fast, while guaranteeing **read-your-writes** within a user's home region so people never see their own newly posted comment vanish on refresh.

## Trade-offs

| Dimension                               | Weak                               | Eventual                       | Eventual + Session Guarantees          | Strong (Linearizable)                           |
| --------------------------------------- | ---------------------------------- | ------------------------------ | -------------------------------------- | ----------------------------------------------- |
| Read sees latest write                  | Maybe never                        | Soon (ms to seconds)           | Always for own writes; soon for others | Always                                          |
| Write <Term id="latency">latency</Term> | Lowest                             | Low (local ack)                | Low (local ack + token)                | Highest (sync replicas / quorum)                |
| Availability under partition            | Highest (<Term id="ap">AP</Term>)  | High (<Term id="ap">AP</Term>) | High (degrades gracefully)             | Lower (<Term id="cp">CP</Term> blocks minority) |
| Implementation complexity               | Low                                | Low–Medium                     | Medium (sticky/LSN routing)            | High (consensus / sync replication)             |
| Typical use                             | Live audio/video, ephemeral caches | DNS, feeds, likes, analytics   | Profiles, comments, settings           | Payments, inventory, auth, locks                |

- **Freshness vs. normal-case latency (PACELC).** Even when there is _no_ network partition, strong consistency still pays a latency tax because writes must wait for synchronous replication across machines or regions. Eventual consistency returns immediately from the nearest node.
- **Availability vs. anomaly risk.** Under a network partition, <Term id="cp">CP</Term> strongly consistent stores refuse writes on the minority side rather than risk divergence; <Term id="ap">AP</Term> eventually consistent stores keep accepting writes and reconcile conflicts later.
- **Simple conflict resolution (LWW) vs. zero lost updates.** LWW converges effortlessly without app code, but risks silent data loss under clock skew; vector clocks and CRDTs preserve concurrent edits at the cost of extra metadata and merge logic.

## Interview tips

- **Never pick one consistency level for the whole system.** Break the product into data domains (e.g., payments = strong, user profile = read-your-writes, view counts = weak/eventual) and justify each choice by user impact.
- **Quantify the staleness budget.** Saying "eventual consistency is fine" is vague; saying "up to 2 seconds of replica lag is acceptable for other users, and we guarantee read-your-writes for the author via LSN pinning" signals real production experience.
- **Know your quorum trade-offs.** If you mention Cassandra or Dynamo-style quorums, state `W + R > N` and proactively note whether the workload is read-heavy (`W` high, `R` low), write-heavy (`W` low, `R` high), or balanced (`QUORUM` / `LOCAL_QUORUM`).
- **Tie consistency to replication and latency.** Explain _why_ strong consistency is slower (synchronous cross-AZ or cross-region round trips) and how that affects p99 <Term id="tail-latency">tail latency</Term>.

**Common mistakes:**

- **Confusing CAP consistency with ACID consistency.** ACID's C is about schema/business invariants inside one database; distributed consistency is about all replicas agreeing on the recency and order of writes.
- **Claiming `W + R > N` alone guarantees linearizability.** Without consensus or strict read-repair rules, partial writes, sloppy quorums, and concurrent LWW timestamps can still expose non-linearizable anomalies.
- **Forcing strong consistency everywhere "to be safe."** Global synchronous replication across continents adds 80–200 ms to every write and collapses availability during cross-region blips.
- **Ignoring read-your-writes on user-edited data.** Eventual consistency without read-your-writes creates the most common user bug reports ("I clicked Save and my change disappeared!").

## Common follow-up questions

### Does `W + R > N` guarantee strict linearizability (strong consistency)?

<FollowUpProbe>

No. While `W + R > N` ensures the read quorum overlaps with the write quorum by at least one replica, several edge cases in leaderless stores still break linearizability: a write that succeeds on only 1 node before timing out can be observed by one reader and missed by another; **sloppy quorums** can temporarily route writes to non-home nodes during a partition; and concurrent writes resolved via wall-clock **Last-Write-Wins (LWW)** can silently drop updates due to clock skew. True linearizability requires a consensus protocol (Raft/Paxos) or synchronous single-leader replication with quorum-verified reads.

</FollowUpProbe>

### What is the difference between linearizability and serializability?

<FollowUpProbe>

**Linearizability** is a recency guarantee on _individual_ operations (single-object reads/writes): once a write finishes in real time, every later read must see it. **Serializability** is an isolation guarantee on _multi-object transactions_: concurrent transactions produce the same final state as some sequential execution order, even if that order does not match real-time wall-clock completion. Combining both gives **strict serializability** (external consistency), which systems like Google Spanner provide at higher latency cost.

</FollowUpProbe>

### How do you guarantee read-your-writes when a user switches from mobile to desktop right after saving?

<FollowUpProbe>

Client-side tricks like storing a last-write timestamp or LSN in a browser cookie only work on the same device. To preserve **read-your-writes across devices**, you either store each user's `last_write_lsn` in a centralized low-latency metadata store (like Redis) checked on reads from any device, or simply route reads of a user's _own_ mutable account/profile records directly to the primary database (since self-profile reads are a tiny fraction of total traffic compared to public reads).

</FollowUpProbe>

### When is Last-Write-Wins (LWW) safe to use, and when should you avoid it?

<FollowUpProbe>

LWW is safe when each write replaces the entire value independently and losing a concurrent overwrite is acceptable—for example, updating a driver's latest GPS coordinates or a device's last-seen heartbeat timestamp. Avoid LWW for **read-modify-write** or collaborative state (shopping carts, inventory counts, shared documents, bank balances), where two concurrent clients modifying different fields or incrementing a counter would silently lose one client's update. For those workloads, use strong consistency (transactions/CAS) or conflict-free mergeable types like **CRDTs**.

</FollowUpProbe>

## Go deeper

- [Werner Vogels: Eventually Consistent — Revisited (ACM Queue / All Things Distributed)](https://www.allthingsdistributed.com/2008/12/eventually_consistent.html): Amazon CTO's classic breakdown of eventual consistency, client-centric session guarantees, and `W + R > N` quorum math.
- [Kyle Kingsbury (Jepsen): Strong Consistency Models](https://jepsen.io/consistency): visual hierarchy of linearizability, sequential consistency, causal consistency, and serializability with formal definitions.
- [The System Design Primer: Consistency patterns](https://github.com/donnemartin/system-design-primer#consistency-patterns): concise interview reference contrasting weak, eventual, and strong consistency.

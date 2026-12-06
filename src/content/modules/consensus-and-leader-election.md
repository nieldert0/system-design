---
slug: consensus-and-leader-election
title: Consensus and leader election
section: availability
upgraded: true
socratic: true
readFirst:
  - cap-theorem
  - replication
sources:
  - id: raft-paper
    title: Diego Ongaro & John Ousterhout, In Search of an Understandable Consensus Algorithm (Raft)
    url: https://raft.github.io/raft.pdf
    license: All rights reserved
    use: reworded
  - id: wiki-consensus
    title: Wikipedia, Consensus (computer science)
    url: https://en.wikipedia.org/wiki/Consensus_(computer_science)
    license: CC BY-SA 4.0
    use: reworded
  - id: kleppmann-fencing
    title: Martin Kleppmann, How to do distributed locking
    url: https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html
    license: CC BY 4.0
    use: reworded
quiz:
  - prompt: In a 5-node Raft cluster, what is the maximum number of simultaneous node failures the cluster can tolerate while still committing writes?
    options:
      - 1
      - 2
      - 3
      - 4
    correct: 1
    explanation: A majority quorum of 5 is 3 nodes, so up to 2 nodes can fail while 3 remain to form a quorum.
  - prompt: Why do Raft clusters almost always run an ODD number of nodes (3, 5, 7) instead of an even number (4, 6)?
    options:
      - Even numbers are forbidden by TCP
      - A 4-node cluster has quorum 3 (tolerating only 1 failure — the same as 3 nodes) while adding extra replication overhead and split-vote risk
      - Odd clusters double disk speed
      - Even clusters cannot elect a leader
    correct: 1
    explanation: 4 nodes tolerate only 1 failure (quorum 3), identical to 3 nodes, with higher cost and 2-vs-2 partition deadlock risk.
  - prompt: Why does Raft randomize each follower's election timeout (for example 150–300 ms)?
    options:
      - To encrypt vote messages
      - So one follower times out first and wins cleanly instead of all followers starting elections simultaneously and splitting votes
      - To slow down writes
      - To avoid using heartbeats
    correct: 1
    explanation: Randomized timeouts break symmetry and prevent repeated split-vote elections.
  - prompt: What is a fencing token used for when a leader holds a distributed lock or lease?
    options:
      - Encrypting TLS traffic
      - A monotonically increasing number checked by the storage layer so a stale leader waking from a GC pause cannot overwrite a newer leader's writes
      - Sharding a SQL table
      - Caching DNS records
    correct: 1
    explanation: Without a fencing token checked by the resource itself, a paused old leader can wake up and corrupt data after its lease expired.
  - prompt: Why do teams rarely implement Raft or Paxos from scratch in application code?
    options:
      - Consensus is easy to implement but slow
      - Getting edge cases (log compaction, membership changes, split-brain recovery) bug-free is notoriously hard, so teams delegate coordination to proven stores like etcd or ZooKeeper
      - Raft only works in C++
      - Paxos does not support leader election
    correct: 1
    explanation: Production systems rely on battle-tested coordination services (etcd, ZooKeeper, Consul) rather than hand-rolled consensus.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import RaftElectionFlow from '#lib/diagrams/RaftElectionFlow.svelte';
</script>

Whenever a distributed system needs **one single leader**, **one agreed order of commits**, or **one holder of a lock** across machines that crash and partition, it needs **consensus**. Consensus protocols like Raft and Paxos let a cluster agree safely even when nodes fail or networks split.

## What it is

**Consensus** is the problem of getting multiple independent nodes to agree on a single value or ordered sequence of log entries — even when messages are delayed, dropped, or nodes crash and restart. <Src id="wiki-consensus" />

In practice, you rarely need consensus on every user-facing cache lookup or like counter. You need it for the small, high-stakes **control plane** decisions where disagreement causes catastrophic **split-brain**:

- Electing which database replica is the one true primary after a crash.
- Assigning which broker owns a Kafka partition or which worker owns a shard.
- Holding distributed locks, leases, and configuration metadata (such as Kubernetes cluster state in **etcd**).

## How it works

### Majority quorums: why two leaders can never coexist

Consensus algorithms (Paxos, Raft, Zab) prevent split-brain using a simple mathematical invariant: **every election and every committed write requires a strict majority quorum (`⌊N / 2⌋ + 1`)**. Because any two majorities of a set of `N` nodes **must overlap by at least one node**, two different sides of a network partition can never both form a quorum at the same time. <Src id="raft-paper" />

That immediately explains why consensus clusters use **odd sizes (`3`, `5`, `7`)**:

| Cluster size (`N`) | Quorum needed | Failures tolerated (`f`) | Why pick it                                                              |
| ------------------ | ------------: | -----------------------: | ------------------------------------------------------------------------ |
| 3                  |             2 |                        1 | Smallest fault-tolerant cluster (survives 1 node crash/deploy)           |
| 4                  |             3 |                        1 | Same fault tolerance as 3, more cost + 2-vs-2 split deadlock             |
| 5                  |             3 |                        2 | Production standard: survives 1 planned maintenance + 1 unexpected crash |
| 7                  |             4 |                        3 | High fault tolerance, higher write latency (4 acks needed)               |

### Raft in four rules

**Raft** was designed specifically to be easier to understand and implement than raw Paxos while providing the exact same safety guarantees. <Src id="raft-paper" /> Every node is in one of three states — **Leader**, **Follower**, or **Candidate** — and time is divided into monotonically increasing **Terms** (logical election numbers: Term 1, Term 2, Term 3...):

1. **Leader election:** The leader sends periodic heartbeats to all followers. If a follower hears nothing for its **randomized election timeout** (e.g. 150–300 ms), it increments the term, becomes a Candidate, votes for itself, and sends `RequestVote` to peers. Randomizing timeouts ensures one node usually starts first and avoids split votes.
2. **Log completeness rule:** A candidate can only win a peer's vote if its own replicated log is _at least as up to date_ as the peer's log — guaranteeing the newly elected leader already holds every previously committed entry.
3. **Log replication:** Clients send writes to the leader. The leader appends the entry to its local log, replicates it to followers (`AppendEntries`), and **commits** it only once a majority quorum acknowledges persistence.
4. **Term fencing:** Every RPC carries the sender's term. If an old leader wakes up from a network partition carrying Term 1 and sees Term 2 from any peer, it immediately steps down to Follower.

<RaftElectionFlow />

### Log replication, commit index, and why uncommitted entries roll back

Electing a leader is only half the problem; the cluster must also keep every node's state machine identical across crashes and network partitions. In Raft, every client mutation is appended to the leader's replicated log as an entry tagged with `(index, term, command)`. The leader broadcasts `AppendEntries` RPCs to followers containing the new entry along with the `(prevLogIndex, prevLogTerm)` of the entry immediately preceding it. <Src id="raft-paper" />

A follower accepts the append **only** if its own log contains an entry at `prevLogIndex` with matching `prevLogTerm`. If it does not — because the follower crashed, missed earlier messages, or holds stale uncommitted entries from an old partitioned leader — the follower rejects the RPC. The leader then steps backward one index at a time until it finds the last matching entry and overwrites the follower's conflicting tail with its own authoritative log.

Once a strict majority of nodes confirm that an entry from the **current term** is persisted on disk, the leader advances its `commitIndex`, applies the command to its local state machine, replies to the client, and piggybacks the updated `commitIndex` on subsequent heartbeats so followers apply it too. Any entry that never reached a majority before a leader crashed is **not committed** and may be safely overwritten when the old leader rejoins a newer term. This is why clients must treat a timed-out consensus write as _ambiguous_ (it might have committed before the crash, or it might have rolled back) and pair retries with idempotency keys.

### Linearizable reads: ReadIndex vs. leader leases

A common subtle bug is assuming that because all writes go through the leader, any `GET` served directly from the leader's local memory is automatically linearizable. It is not: if the leader was silently partitioned from the majority 200 ms ago, the majority may already have elected a Term 2 leader and committed newer writes, leaving the old Term 1 leader serving stale reads until it hears a higher term.

Production Raft engines like **etcd**, **TiKV**, and **CockroachDB** solve this in two ways:

- **ReadIndex (quorum heartbeat, no disk write):** When a linearizable read arrives, the leader records its current `commitIndex`, sends a lightweight heartbeat round to confirm it is still recognized by a majority quorum, waits until its local state machine has applied up to `commitIndex`, and then serves the read. This avoids writing a dummy entry to the Raft log while remaining strictly safe even if clocks jump.
- **Leader leases (bounded clock drift):** If followers promise not to elect a new leader until an election timeout elapses after the last heartbeat, the leader can serve local reads without any network round trip for a shorter window (its lease). Leases cut read latency to local memory speed, but depend on **bounded clock drift** and no stop-the-world VM pauses exceeding the safety margin.

### Distributed locks and why leases alone are NOT safe (fencing tokens)

<SocraticStep
label="Spot the subtle GC-pause bug"
prompt="Worker A acquires a 10-second distributed lock from etcd/Redis to write to a shared file store. Right after acquiring the lock, Worker A freezes in a 15-second stop-the-world JVM GC pause. At t = 10 s, the lock expires and Worker B acquires it and writes cleanly. At t = 15 s, Worker A wakes up still believing it holds the lock and sends its delayed write to storage. How do you stop Worker A from corrupting Worker B's file?"
options={[
'Have the lock service issue a monotonically increasing **fencing token** (A gets token 33, B gets token 34) and have the storage server reject any write carrying a token lower than the highest token it has already seen',
'Make the lock lease 20 seconds instead of 10 seconds',
'Have Worker A check `isLockValid()` one millisecond before calling `write()`'
]}
correct={0}
nudge="Even if Worker A checks `isLockValid()` 1 ms before writing, a GC pause or network delay can happen _between_ the check and the packet reaching storage. Who is the ONLY party that can safely reject Worker A's stale packet when it arrives?"
devilsAdvocate={{
		prompt: 'Why is a single-node Redis `SET lock NX PX 10000` fine for **efficiency** (preventing duplicate cache recomputation) but unsafe for **correctness** (preventing double-charging or file corruption)?',
		options: [
			'Because async Redis failover can lose the lock key on crash (two clients hold it at once), AND without a monotonic fencing token verified by the storage tier, a paused client can still write after expiry',
			'Because Redis `SET NX` is not atomic'
		],
		correct: 0,
		note: 'Distinguish efficiency locks (best-effort dedup, Redis is great) from correctness locks (require consensus + storage-verified fencing tokens).'
	}}
>

Time-based leases alone can **never** guarantee strict mutual exclusion in an asynchronous network, because a process can pause or a packet can stall in flight right after checking the lease. True correctness requires a **monotonic fencing token** (such as etcd's revision number or ZooKeeper's `zxid`) attached to every request and **verified by the downstream storage server** — rejecting any write with a token older than the highest token already accepted. <Src id="kleppmann-fencing" />

</SocraticStep>

## Worked example

You are deploying **etcd** as the coordination store for a 5-AZ Kubernetes and Postgres-failover cluster. Each write requires consensus across the Raft cluster; cross-AZ round-trip latency inside the region is **2 ms**, and local SSD `fsync` takes **2 ms**.

**Step 1, choose cluster size.** You want to survive **1 planned host reboot (OS patching)** AND **1 unexpected simultaneous AZ crash** without losing write availability.

<Checkpoint
	prompt="What is the minimum odd Raft cluster size N needed to tolerate 2 simultaneous node failures (1 planned maintenance + 1 unexpected crash) while still keeping a majority quorum?"
	answer={5}
	unit="nodes"
	tolerance={0.05}
	nudge="To tolerate `f = 2` failures, you need `2f + 1` nodes so `f + 1 = 3` nodes still form a majority."
	explanation="`2 × 2 + 1 = 5` nodes (quorum = 3). With 3 nodes, losing 1 during patching leaves zero margin for a second failure."
/>

**Step 2, estimate commit latency.** A client writes a new leader-lease record to the Raft leader:

1. Leader appends to its local WAL and calls `fsync` (~2 ms) while sending `AppendEntries` in parallel to all 4 followers.
2. Each follower appends, calls `fsync` (~2 ms), and replies (~2 ms RTT).
3. As soon as **2 followers** reply (giving 3 of 5 = majority quorum — ignoring the 2 slowest followers!), the leader commits and answers the client in roughly **4–6 ms**.

Notice why **tail latency stays low**: Raft only waits for the **fastest majority** (2 of 4 followers), not all 4!

**Step 3, handle a 3-vs-2 network partition.** A rack switch splits `{Node 1, Node 2}` from `{Node 3, Node 4, Node 5}`. Suppose Node 1 was the old Term 1 leader.

- On the **2-node minority** side, Node 1 can only reach 1 follower (2/5 < quorum 3), so any new write sent to Node 1 blocks/times out (CP behavior — zero split-brain).
- On the **3-node majority** side, Node 3's election timeout fires first, it wins votes from Nodes 4 and 5 (3/5 = quorum), becomes Leader for Term 2, and serves reads and writes uninterrupted.
- When the switch heals, Node 1 sees Term 2 heartbeats, immediately steps down to Follower, rolls back any uncommitted Term 1 entries, and catches up from Node 3.

## In the real world

- **etcd (Raft) in Kubernetes.** Every Kubernetes cluster stores its entire desired state (pods, services, secrets, leader leases) in a 3- or 5-node etcd cluster running Raft, using monotonic `mod_revision` numbers as built-in fencing tokens.
- **Apache ZooKeeper (Zab) & Kafka KRaft (Raft).** Historically Kafka relied on ZooKeeper (Zab consensus) for broker registration and controller election; modern Kafka (**KRaft**) runs its own embedded Raft metadata quorum to remove the external ZooKeeper dependency and scale to millions of partitions.
- **Google Chubby (Paxos) & Spanner.** Google's Chubby lock service runs a 5-node Paxos cell that elects masters for GFS and Bigtable and issues sequencer (fencing) tokens. Spanner runs thousands of independent Paxos groups — one per shard — to keep global writes linearizable.
- **CockroachDB and TiKV (Multi-Raft).** Instead of running one Raft group for the whole database (which would bottleneck on one leader), Multi-Raft splits data into 64 MB ranges, each running its own independent Raft consensus group so write throughput scales horizontally across hundreds of nodes.

## Trade-offs

- **Safety (zero split-brain) vs. write throughput & latency.** Every consensus write pays a quorum network round trip and disk `fsync` through a single leader. That is why consensus stores hold **kilobytes to gigabytes of control-plane metadata**, never terabytes of user blobs or 100k/s analytics streams.
- **3 nodes vs. 5 nodes vs. 7 nodes.** Moving from 3 → 5 doubles fault tolerance (1 → 2 failures) with almost no latency cost; moving to 7+ slows writes and adds network chatter for diminishing availability returns.
- **Efficiency locks (Redis) vs. correctness locks (etcd/ZooKeeper + fencing).** Redis locks are fast and simple when an occasional duplicate execution is harmless (like avoiding redundant cache warming); consensus + fencing tokens are mandatory when duplicate execution corrupts money or state.
- **Linearizable reads vs. stale follower reads.** Reading from the leader (after confirming it still holds a valid quorum lease) guarantees linearizability; reading from followers scales read throughput at the risk of brief staleness.

## Interview tips

- **Never roll your own Paxos/Raft** in an interview — delegate leader election, service discovery, and locks to **etcd**, **ZooKeeper**, or **Consul**, and explain _what_ they guarantee underneath (majority quorum, terms, fencing tokens).
- Always pick an **odd cluster size (`2f + 1`)**, usually **5 nodes** across 3–5 AZs so maintenance + 1 failure never loses quorum.
- When asked about **distributed locking**, proactively bring up the **GC-pause / expired-lease bug** and **monotonic fencing tokens** checked by the storage layer — it is one of the strongest senior signals in distributed systems interviews.
- Explain **Multi-Raft** (many small Raft groups, one per shard) if asked how systems like Spanner or CockroachDB scale consensus beyond a single leader.

**Common mistakes:**

- **Picking a 4-node Raft cluster** thinking it survives 2 failures (quorum is 3, so it survives only 1!).
- **Using consensus stores like etcd/ZooKeeper for high-volume user data** instead of small control-plane metadata.
- **Assuming a Redis `SET NX` lock guarantees correctness** without fencing tokens or consensus durability.
- **Assuming a leader can serve linearizable reads locally without checking its quorum lease** (a partitioned old leader would return stale data!).

## Common follow-up questions

### Why can't a partitioned old leader just serve linearizable reads from its local memory?

<FollowUpProbe>

Because the old leader does not immediately know it has been partitioned from the majority! While isolated, the majority side may have already elected a new Term 2 leader and committed new writes. To serve a strictly **linearizable read**, a Raft leader must either exchange a lightweight heartbeat round with a majority quorum (`ReadIndex`) or rely on a bounded **leader lease** (assuming bounded clock drift) to prove no newer leader exists.

</FollowUpProbe>

### What is the FLP impossibility result, and how do Raft and Paxos work around it?

<FollowUpProbe>

The **FLP theorem** (Fischer, Lynch, Paterson, 1985) proves that in a purely asynchronous network where messages can be delayed arbitrarily, no _deterministic_ consensus protocol can guarantee termination (liveness) if even one node can crash. Raft and Paxos preserve **safety always** (never agreeing on two conflicting values) and achieve **liveness** in practice by using **randomized timeouts** (breaking symmetry) and assuming _partial synchrony_ (the network eventually behaves well enough long enough to elect a leader).

</FollowUpProbe>

### How does Multi-Raft (Spanner, CockroachDB, TiKV) scale writes past a single Raft leader?

<FollowUpProbe>

Instead of putting all data into one Raft log led by one machine, Multi-Raft splits the keyspace into thousands of small ranges (e.g. 64 MB each). Each range runs its own independent 3- or 5-node Raft group, and leaders for different ranges are spread evenly across every server in the cluster — so every machine leads some ranges and follows others, scaling consensus write throughput horizontally.

</FollowUpProbe>

### What is the difference between Raft and Paxos in an interview?

<FollowUpProbe>

Both solve crash-fault-tolerant consensus with the exact same `⌊N/2⌋ + 1` quorum math and safety guarantees. **Single-decree Paxos** agrees on one value and leaves multi-value log replication (Multi-Paxos), leader election, and cluster membership changes as underspecified implementation details. **Raft** decomposes the problem explicitly into leader election, log replication, and safety with a strong leader, making it far easier to reason about and implement cleanly.

</FollowUpProbe>

## Go deeper

- [Diego Ongaro & John Ousterhout: In Search of an Understandable Consensus Algorithm (Raft, USENIX ATC 2014)](https://raft.github.io/raft.pdf): the clearest consensus paper ever written, with interactive visualization at [raft.github.io](https://raft.github.io/).
- [Martin Kleppmann: How to do distributed locking (2016)](https://martin.kleppmann.com/2016/02/08/how-to-do-distributed-locking.html): why time-based leases fail under GC pauses and how monotonic fencing tokens guarantee correctness.
- [The Secret Lives of Data: Raft Visualization](https://thesecretlivesofdata.com/raft/): animated step-by-step guide to leader election, log replication, and network partitions.

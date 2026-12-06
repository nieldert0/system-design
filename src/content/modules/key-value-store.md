---
slug: key-value-store
title: Design a key-value store
section: case-studies
upgraded: true
socratic: true
readFirst:
  - consistent-hashing
  - replication
  - consistency-patterns
  - consensus-and-leader-election
sources:
  - id: wiki-dynamo
    title: Wikipedia, Dynamo (storage system)
    url: https://en.wikipedia.org/wiki/Dynamo_(storage_system)
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-chash
    title: Wikipedia, Consistent hashing
    url: https://en.wikipedia.org/wiki/Consistent_hashing
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-lsm
    title: Wikipedia, Log-structured merge-tree
    url: https://en.wikipedia.org/wiki/Log-structured_merge-tree
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-merkle
    title: Wikipedia, Merkle tree
    url: https://en.wikipedia.org/wiki/Merkle_tree
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-gossip
    title: Wikipedia, Gossip protocol
    url: https://en.wikipedia.org/wiki/Gossip_protocol
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-quorum
    title: Wikipedia, Quorum (distributed computing)
    url: https://en.wikipedia.org/wiki/Quorum_(distributed_computing)
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: Why use consistent hashing to place keys on nodes?
    options:
      - Adding a node moves only a small share of the keys
      - It keeps every key on every node in the cluster
      - It sorts keys so range scans run very fast
      - It removes the need to replicate any data
    correct: 0
    explanation: With hash mod N, changing N moves almost every key; on a ring only the neighbours' keys move.
  - prompt: With N = 3 replicas, which W and R make every read overlap the latest write?
    options:
      - W = 2 and R = 2
      - W = 1 and R = 1
      - W = 1 and R = 2
      - W = 3 and R = 0
    correct: 0
    explanation: R + W > N means every read set shares at least one replica with every write set.
  - prompt: What is hinted handoff?
    options:
      - A stand-in node keeps writes for a down replica and hands them back
      - The client tells the coordinator which replica to read from
      - A leader hands off its role during a planned restart
      - Each write is sent to all nodes, not just the replicas
    correct: 0
    explanation: Writes keep succeeding during short outages, and the hint is delivered when the replica recovers.
  - prompt: What do Merkle trees speed up in anti-entropy repair?
    options:
      - Finding which key ranges differ without comparing every key
      - Encrypting replicas so they can be stored safely
      - Electing a leader for each partition of keys
      - Compressing values before they go to disk
    correct: 0
    explanation: Replicas compare hashes top-down and only descend into ranges whose hashes differ.
  - prompt: Why do many key-value stores use an LSM tree on disk?
    options:
      - Writes become sequential appends, which disks handle fast
      - It makes every read touch exactly one file
      - It needs no memory at all to work
      - It stores keys in insertion order for scans
    correct: 0
    explanation: Writes go to a log and an in-memory table, then flush as sorted files that are merged in the background.
  - prompt: When would you replace leaderless quorums with Raft per partition?
    options:
      - When you need linearisable reads and writes
      - When you need writes to succeed during any partition
      - When you want the lowest possible write latency
      - When the dataset fits on one single machine
    correct: 0
    explanation: Consensus gives one agreed order per partition, at the cost of availability on the minority side.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import KvQuorumFlow from '#lib/diagrams/KvQuorumFlow.svelte';
</script>

Designing a distributed key-value store is the interview question that checks whether the distributed-systems modules fit together in your head. You already know [consistent hashing](/modules/consistent-hashing), [replication](/modules/replication), [quorums](/modules/consistency-patterns) and [consensus](/modules/consensus-and-leader-election). This walk-through does not re-teach them; it shows where each one goes, what it costs, and how they interact when nodes fail.

## What it is

A key-value store does two things: `put(key, value)` and `get(key)`. Amazon's Dynamo, Apache Cassandra, Riak, Redis Cluster, etcd and DynamoDB all offer this interface, and they disagree sharply on what happens under failure. <Src id="wiki-dynamo" />

The interesting part is not the API but the choices behind it. Where does each key live? How many copies? What does a read return while a replica is down? Who wins when two clients write the same key? A good answer makes each choice explicitly and connects it to the requirements.

## Requirements

**Step 1, pin down scope.** Ask which way the interviewer leans, then state assumptions. This walk-through designs a Dynamo-style store and then contrasts a consensus-based one.

Functional requirements:

- `put(key, value)` and `get(key)`, with keys up to 256 bytes and values up to 1 MB (typically a few KB).
- `delete(key)`.
- No range scans or multi-key transactions.

Non-functional requirements:

- **Scale:** billions of keys, tens of terabytes, growing.
- **Availability:** writes must succeed even when some nodes or a whole zone are down. A shopping cart that refuses to save is worse than one that briefly shows a stale item.
- **Latency:** single-digit milliseconds at the 99th percentile.
- **Tunable consistency:** callers can choose stronger reads when they need them.
- **Durability:** no acknowledged write is lost when a node dies.

## Capacity estimates

- **Data.** 2 billion keys × 5 KB average = **10 TB** of logical data.
- **Replication.** Three copies (N = 3) for durability across zones: 30 TB on disk.
- **Traffic.** 200,000 reads and 50,000 writes per second at peak.

<Checkpoint
	prompt="Each node has 4 TB of disk, and you fill disks only to 75% to leave room for compaction and growth. How many nodes hold 30 TB of replicated data?"
	answer={10}
	unit="nodes"
	tolerance={0}
	nudge="Usable space per node is 4 TB × 0.75. Divide 30 TB by that."
	explanation="4 × 0.75 = 3 TB usable per node; 30 ÷ 3 = 10 nodes, before adding headroom for failures."
/>

Add at least one node per zone of headroom, so a lost node does not push the rest past 75%. Throughput rarely decides the node count here: 250,000 operations a second over 10 to 12 nodes is about 20,000 to 25,000 per node, comfortable for a store that serves most reads from memory and writes sequentially.

## API

The client API is tiny:

```text
get(key, consistency = "quorum")        -> (value, context)
put(key, value, context, consistency = "quorum")
delete(key, context)
```

`consistency` lets a caller pick `one`, `quorum` or `all` per request. `context` carries version information (a vector clock or a version number) from a read into the following write, so the store can tell whether the write supersedes what the client saw or conflicts with someone else's write. <Src id="wiki-dynamo" />

Internally, nodes also expose replica-to-replica calls: store a replica, hand off a hint, and exchange Merkle tree hashes for repair.

## Data model

Each stored record is:

```text
key          bytes (up to 256 B)
value        bytes (up to 1 MB)
version      vector clock or (timestamp, node id)
tombstone    true if deleted
```

A **tombstone** marks a delete instead of removing the row at once. Without it, a replica that missed the delete would later "repair" the key back to life from its old copy. Tombstones are purged after a grace period longer than any repair cycle.

On disk, each node stores records in an **<Term id="lsm-tree">LSM tree</Term>**: writes go to a commit log and an in-memory sorted table (memtable); full memtables flush to immutable sorted files (SSTables), and background compaction merges them. <Src id="wiki-lsm" /> Writes are sequential and fast. Reads check the memtable, then SSTables from newest to oldest, using a per-file Bloom filter to skip files that cannot hold the key.

## High-level design

**Step 2, draw the boxes.** Every node is identical: no master. Any node can act as **coordinator** for a request.

1. **Partitioning.** Keys are hashed onto a ring; each node owns many small ranges (virtual nodes), so load spreads evenly and a new node takes a little from everyone. <Src id="wiki-chash" />
2. **Replication.** A key is stored on the first N distinct nodes clockwise from its hash: its **preference list**. Place them in different zones.
3. **Coordination.** The client (or a smart client library) sends the request to a node in the key's preference list. The coordinator forwards it to all N replicas and waits for W acknowledgements on a write or R responses on a read.
4. **Membership.** Nodes learn who is in the cluster and who is alive through a **gossip** protocol: every second, each node exchanges its view with a random peer. <Src id="wiki-gossip" />

<KvQuorumFlow />

## How it works

This is where the earlier modules meet. Consistent hashing decides **which** nodes hold a key. Replication decides **how many**. <Term id="quorum">Quorums</Term> decide **how many must answer** before the coordinator replies, and that choice decides the consistency a client sees. Under failure, sloppy quorums and hinted handoff trade some of that consistency for availability, and anti-entropy repair restores it later.

With N = 3, W = 2, R = 2, every read set shares at least one replica with every write set, because R + W > N. <Src id="wiki-quorum" /> A read then sees the latest acknowledged write as long as the quorum is made of the key's real replicas. [Consistency patterns](/modules/consistency-patterns) explains why that is still not full linearisability; here it is enough to know which knobs exist and what they cost.

<SocraticStep
	label="Predict the stale read"
	prompt="N = 3, W = 1, R = 1. A client writes `cart:42` and gets an acknowledgement. Its next read goes to a different coordinator. Can it see the old cart?"
	options={[
		'Yes; the read may hit a replica the write has not reached',
		'No; one acknowledgement means all replicas have the write',
		'No; reads always go to the replica that took the write'
	]}
	correct={0}
	nudge="With W = 1, how many replicas are guaranteed to have the write? With R = 1, how many are asked?"
	devilsAdvocate={{
		prompt: 'So should every store use W = 3 and R = 1?',
		options: [
			'Then one slow or dead replica blocks every write',
			'Yes, it is always the safest and fastest choice'
		],
		correct: 0,
		note: 'W = N makes writes wait for the slowest replica and fail when any is down. Quorum on both sides (2 and 2) balances latency, availability and freshness.'
	}}
>

R + W = 2, which is not more than N = 3, so the read and write sets may not overlap. The write is on one replica; the read asks another. Fast, but stale reads are possible until replication catches up. Raise R or W until R + W > N when callers need to see their own writes.

</SocraticStep>

## Deep dives

### 1. Partitioning and rebalancing

Hashing `key mod 10` would move about 90% of keys when an eleventh node joins. On a ring, a new node takes over only the ranges next to its positions, about 1/11 of the data. <Src id="wiki-chash" /> Virtual nodes (for example 256 positions per physical node) spread that transfer across every existing node instead of one neighbour, and let bigger machines take more positions.

Rebalancing streams whole ranges between nodes in the background, throttled so it does not starve live traffic. Until a range finishes moving, both old and new owners serve it.

### 2. Writes, reads and conflicts

On a write, the coordinator stamps a new version, sends the record to all N replicas, and replies once W have written it to their commit log. On a read, it asks all N (or R), returns the newest version among the R replies, and if replies disagree, writes the newest back to the stale replicas: **read repair**.

Concurrent writes to the same key from two clients produce versions neither of which supersedes the other. Two choices, both from [Consistency patterns](/modules/consistency-patterns):

- **Last write wins (LWW)**: keep the higher timestamp. Simple, and Cassandra's default, but it silently drops one write and depends on clocks.
- **Vector clocks**: detect the conflict and return both siblings to the client, which merges them (Dynamo's shopping cart takes the union of items). <Src id="wiki-dynamo" /> Nothing is lost, but every client must handle merging.

### 3. Handling failures

**Temporary failure: sloppy quorum and hinted handoff.** If one of a key's three replicas is down, the coordinator writes to the next healthy node on the ring instead, with a **hint** saying who the data really belongs to. The write still gets W acknowledgements and succeeds. When the real replica returns, the stand-in hands the data back and deletes its copy. <Src id="wiki-dynamo" /> The cost: during the outage, a quorum may include stand-ins, so R + W > N no longer guarantees the read overlaps the write.

**Permanent failure: anti-entropy.** Hints can be lost if the stand-in also fails. In the background, replicas compare their data using **Merkle trees**: a tree of hashes over key ranges. Two replicas compare root hashes; if they match, the range is identical. If not, they descend only into the children that differ, so finding a few mismatched keys among millions takes a handful of hash exchanges. <Src id="wiki-merkle" />

**Failure detection.** Gossip spreads heartbeats; a node that has not been heard from for several rounds is marked suspect. Marking a node down is a local decision for routing; removing it from the ring permanently is an operator or automation decision, so a brief network blip does not trigger a huge data migration.

### 4. The alternative: consensus per partition

If the requirement is "never return a stale read, and two writers must never both succeed", leaderless quorums are the wrong tool. Instead, give each partition a **Raft group** of three replicas: one leader orders all writes, a majority must acknowledge each, and reads go through the leader. This is how etcd, TiKV and CockroachDB's storage layer work. See [Consensus and leader election](/modules/consensus-and-leader-election).

The cost is the one [CAP](/modules/cap-theorem) predicts: during a partition, the minority side cannot accept writes for that range, and every write pays a round trip to the leader. Choose per use case: shopping carts and session data lean leaderless; configuration, locks and account balances lean consensus.

## Bottlenecks and scaling

- **Hot keys.** One celebrity key can overload its three replicas. Cache it in front of the store, or split the value into several keys (`key#1`…`key#8`) and merge on read.
- **Large values.** 1 MB values make every replica write and repair expensive. Put large blobs in [object storage](/modules/object-storage) and store the pointer.
- **Compaction.** LSM compaction competes with live I/O. Throttle it, and keep disks below about 75% full so merges have room.
- **Tail latency.** With R = 2 of 3, the coordinator can ask all three and use the first two replies, hiding one slow replica. Send to the fastest replicas first based on recent latency.
- **Zone failure.** With one replica per zone across three zones and W = R = 2, losing a whole zone still leaves a quorum of real replicas.
- **Adding capacity.** Add nodes before disks reach the threshold; each new node pulls a small share of ranges from all others.

## Trade-offs

- **Leaderless quorums vs consensus:** quorums stay writable through failures and have no leader bottleneck, but reads can be stale and conflicts need resolving; consensus gives one order and linearisable reads at the cost of availability on the minority side.
- **Quorum sizes:** low W and R give speed and availability; R + W > N gives fresher reads; W = N makes writes fragile.
- **LWW vs vector clocks:** LWW is simple but loses concurrent writes; vector clocks keep them but push merging to clients.
- **Sloppy quorum:** keeps writes flowing during outages, but weakens the overlap guarantee until hints are delivered.
- **LSM vs B-tree storage:** LSM trees write fast and compress well but cost read and compaction work; B-trees read faster but write in place.

## Interview tips

- Name the four pieces and their homes: consistent hashing (placement), replication (copies), quorums (consistency), gossip and Merkle trees (failure and repair).
- State N, W and R and say what R + W > N buys you, and what sloppy quorums take away.
- Explain deletes with tombstones.
- Contrast with a Raft-per-partition design, and say which you would pick for which data.
- Do the capacity arithmetic: logical data × N ÷ usable disk per node.

**Common mistakes:**

- Using `hash mod N` for placement.
- Claiming quorums give strong consistency under all failures.
- Deleting keys outright, so repair brings them back.
- Forgetting how conflicts are resolved.

## Common follow-up questions

### How would you support range scans?

<FollowUpProbe>

Hash partitioning scatters adjacent keys, so a range touches every node. For scans, partition by key range instead (as Bigtable, HBase and TiKV do), splitting ranges when they grow and moving them to balance load. The cost is hot spots for sequential keys such as timestamps, which you fix by prefixing or salting keys.

</FollowUpProbe>

### How do you add a node without downtime?

<FollowUpProbe>

The new node joins the ring with its virtual-node positions, announced through gossip. It streams the ranges it now owns from their current owners while those owners keep serving them, and writes during the move go to both. Once a range is copied and caught up, ownership switches and the old copy is dropped.

</FollowUpProbe>

### What happens to a write if the coordinator crashes mid-request?

<FollowUpProbe>

The client times out without knowing whether the write landed on zero, one or W replicas. It retries through another coordinator. Because the store keeps versions, a retried write with the same value is harmless; read repair and anti-entropy converge any replicas that got the first attempt. Clients that must not double-apply effects use idempotent values or a request ID.

</FollowUpProbe>

### Why does Redis Cluster not need any of this?

<FollowUpProbe>

It makes different choices: each hash slot has one primary and asynchronous replicas, with failover when the primary dies. That is simpler and faster, but an acknowledged write can be lost if the primary fails before replicating. It suits caches and data you can rebuild, not a source of truth that needs every write kept.

</FollowUpProbe>

## Go deeper

- [DeCandia et al., Dynamo: Amazon's highly available key-value store](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf): the paper behind leaderless quorums, hinted handoff and vector clocks.
- [Apache Cassandra documentation, Dynamo](https://cassandra.apache.org/doc/latest/cassandra/architecture/dynamo.html): how a production store implements these ideas.
- [Ongaro and Ousterhout, In search of an understandable consensus algorithm (Raft)](https://raft.github.io/raft.pdf): the consensus alternative.
- [Wikipedia, Log-structured merge-tree](https://en.wikipedia.org/wiki/Log-structured_merge-tree): the storage engine under most of these stores.

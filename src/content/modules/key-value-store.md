---
slug: key-value-store
title: Design a key-value store
section: case-studies
readFirst:
  - approach-a-design-interview
  - back-of-the-envelope
  - consistent-hashing
  - replication
sources:
  - id: dynamo
    title: "Dynamo: Amazon's Highly Available Key-value Store (SOSP 2007)"
    url: https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf
    license: ACM, cited
    use: reworded
  - id: cassandra-consistency
    title: Apache Cassandra docs, Consistency levels
    url: https://cassandra.apache.org/doc/latest/cassandra/developing/cql/dml/consistency.html
    license: Apache 2.0
    use: reworded
  - id: riak-vclock
    title: Riak docs, Vector clocks
    url: https://docs.riak.com/riak/kv/latest/learn/concepts/causal-context/index.html
    license: Apache 2.0
    use: reworded
  - id: merkle
    title: Wikipedia, Merkle tree
    url: https://en.wikipedia.org/wiki/Merkle_tree
    license: CC BY-SA 4.0
    use: reworded
  - id: judy
    title: Cassandra docs, Anti-entropy repair (Merkle trees)
    url: https://cassandra.apache.org/doc/latest/cassandra/managing/operating/repair.html
    license: Apache 2.0
    use: reworded
quiz:
  - prompt: With N=3, R=2 and W=2, why does a read always see the latest acknowledged write?
    options:
      - Because writes are serialised through a leader
      - Because R + W = 4 is greater than N = 3, so the read and write node sets must overlap by at least one node
      - Because replicas sync every second
      - Because the coordinator caches the value
    correct: 1
    explanation: "The pigeonhole argument: two sets of 2 nodes out of 3 must share a node, and that node holds the newest acknowledged version."
  - prompt: A node is down, so a sloppy quorum writes to the next node on the ring with a hint. What happens when the node returns?
    options:
      - The hint is discarded and the data is repaired by anti-entropy
      - The holder replays the hint to the recovered node, then deletes it
      - The write is undone
      - Nothing, the write never reached three replicas
    correct: 1
    explanation: Hinted handoff restores the intended replica quickly; anti-entropy covers whatever hints were lost.
  - prompt: Two concurrent writes produce two versions with neither descending from the other. What should a Dynamo-style store return?
    options:
      - The one with the larger timestamp
      - The lexicographically larger value
      - Both siblings, so the application can merge them
      - An error
    correct: 2
    explanation: Vector clocks detect concurrency but cannot order it causally; Dynamo surfaces the siblings and lets the application (a shopping cart, say) merge them.
  - prompt: Why is a Merkle tree used during anti-entropy instead of comparing every key?
    options:
      - It encrypts the keys
      - Two replicas compare hashes level by level, so they descend only into subtrees that differ
      - It stores the values
      - It replaces the ring
    correct: 1
    explanation: Comparing root hashes tells you in one comparison whether a range matches; only differing subtrees are walked, so repair costs track the divergence, not the dataset.
  - prompt: A single hot key takes 200,000 writes a second. Which approach actually helps?
    options:
      - Raising the replication factor to five so more nodes share it
      - Giving the key more replicas and batching its writes at the coordinator
      - Enlarging the vector clock so each write is easier to order
      - Waiting for larger SSTable files to make compaction rarer
    correct: 1
    explanation: The key's partition is one node's problem; replicas spread the read load and batching cuts the write rate, while more replicas alone make every write more expensive. A larger clock or bigger SSTables change nothing about one key's throughput.
  - prompt: Adding one node to a ring of 40 with 150 virtual nodes each moves roughly what share of the data?
    options:
      - All of it
      - About 1/41, the new node's share of the ring
      - About half
      - Nothing until compaction
    correct: 1
    explanation: Virtual nodes give each node many small ranges, so joining takes roughly its fair share from every existing node rather than one big block.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import KeyValueStoreFlow from '#lib/diagrams/KeyValueStoreFlow.svelte';
</script>

A key-value store is a database with one operation — get and put by key — and it earns its keep by being simple enough to spread over hundreds of machines and keep answering while machines fail. This walkthrough builds a Dynamo-style store: no leader, no single point of failure, always writable, and configurable consistency. It follows the four steps from [How to approach a design interview](/modules/approach-a-design-interview), and the whole walkthrough is the worked example.

## What it is

The problem: you need a store for session data, shopping carts, and feature values that must stay writable during a partition, must never lose an acknowledged write, and must serve a million reads a second. A single relational primary can do the first two but not the scale; a leader-based cluster can do the scale but refuses writes during an election.

A **Dynamo-style** store makes the opposite trade. Every node can accept a write, data is replicated to N nodes chosen by a hash ring, and consistency is a client choice: ask for enough replicas on each read and write (R and W) and you get strong consistency for that key at that moment; ask for fewer and you get speed. The cost is that concurrent writes can conflict, so the store needs a way to detect that and a policy for resolving it. <Src id="dynamo" /> [Consistent hashing](/modules/consistent-hashing) explains the ring and [Replication](/modules/replication) the general replica model; this case study puts them together.

## Requirements

**Step 1 is to pin down scope before drawing anything.** Ask the interviewer, then state what you will assume.

Functional requirements:

- `get(key)`, `put(key, value, conditions)`, and `delete(key)`, with values up to 1 MB.
- Conditional put: only write if the key is absent, or if the current version matches one the client has seen.
- Optional per-key TTL, and batch get for a list of keys.
- A client can tune consistency per request (a strong or a fast read/write).

Non-functional requirements:

- **Always writable**: a node, a rack, or an entire region being unreachable must not stop writes for keys whose replicas survive.
- **Durability**: an acknowledged write survives the loss of any single node, and ideally a whole rack.
- **Low tail latency**: p99 under about 100 ms inside a region, because one user request fans out to several store calls.
- **Elastic**: adding or removing a node moves a fraction of the data, not all of it.
- **Horizontally scalable**: a million requests a second on a thousand nodes, with throughput growing roughly linearly.

Out of scope: secondary indexes, range scans, transactions across keys, and multi-region active-active writes (the last one is its own design; see [Multi-region and disaster recovery](/modules/multi-region-and-disaster-recovery)).

## Capacity estimates

Show the arithmetic. See [Back-of-the-envelope numbers](/modules/back-of-the-envelope).

- **Requests.** 1,000,000 operations a second, split about **80% read, 20% write** — 800,000 gets and 200,000 puts. That ratio matters: read cost is what to optimise for.
- **Keys and values.** 100 billion keys at an average value of 1 KB is **100 TB of logical data**. At 40 bytes per key, the key space itself is 4 TB, which has to fit in memory as an index.
- **Replication.** Three replicas on commodity nodes with 8 TB of NVMe each: 100 TB × 3 = 300 TB raw, so **40 nodes** with a little headroom. If you use erasure coding instead, the overhead drops to about 1.5×, but repair traffic and latency get worse; replication wins for a latency-sensitive store.
- **Per-node index.** 100 billion keys ÷ 40 nodes = 2.5 billion keys per node × 40 bytes ≈ **100 GB of index**, which fits in 256 GB of RAM with room for the block cache.
- **Write bandwidth.** 200,000 puts/s × 1 KB = 200 MB/s of client data, and with three replicas about **600 MB/s of network traffic** spread over 40 nodes: 15 MB/s each, trivial for a 10 Gbps link.
- **Read bandwidth.** 800,000 gets/s × 1 KB = 800 MB/s, or 6.4 Gbps, with R=2 sending two copies: about **1.6 GB/s** of combined response traffic. This is the number that sizes the inter-node network links.
- **Per-node load.** 1M ÷ 40 = 25,000 requests a second per node, which is 25 requests every millisecond. The index is in RAM, so an index lookup is several microseconds and one indexed disk read is tens; the queue of 25 per millisecond is what the node schedules, and the ring must spread keys so no node gets far more than its share.

The dataset is small by big-data standards. The reasons this is a hard design are replication correctness under failure, conflict handling, and keeping the ring balanced as nodes come and go.

## API

Three operations, plus the consistency dial.

**Put**

```http
PUT /v1/kv/user:88213:cart
X-Consistency: strong
If-None-Match: *

{ "items": [ { "sku": "A-19", "qty": 2 } ], "ttl_s": 2592000 }

200 OK
{ "version": ["n3@184", "n7@91"], "quorum": { "acks": 3, "required": 2 } }
```

**Get**

```http
GET /v1/kv/user:88213:cart
X-Consistency: strong

200 OK
{ "value": { "items": [ { "sku": "A-19", "qty": 2 } ] },
  "context": { "version": ["n3@184", "n7@91"] } }
```

**Delete**

```http
DELETE /v1/kv/user:88213:cart
If-Match: {"version":["n3@184","n7@91"]}

204 No Content
```

The `context` is the vector clock of the value; the client sends it back on a read-modify-write so the store can detect a concurrent change. If a read finds two versions that cannot be ordered, it returns both as **siblings** with `"conflict": true`, and the client merges. `version` also carries the node id and counter, which is what makes a retried put idempotent: the same version sent twice is stored once.

## Data model

The store keeps no schema. What it does keep is a version vector and a durable log per key.

```text
key            ->  {
  value:        bytes,                  # up to 1 MB
  vclock:       [(node_id, counter), ...],
  ts:           wall-clock time,        # for expiry and debugging, never for ordering
  tombstone:    bool,                   # a delete is a write with no value
  expires_at:   timestamp | null
}
```

The ring is the index:

```text
position = md5(key) mod 2^128           # each node holds 150 vnodes on the ring
preference_list(key) = the first N distinct physical nodes clockwise from position
```

On disk each node is a log-structured store: a commit log for durability, a <Term id="memtable">memtable</Term> in memory that buffers recent writes, and immutable <Term id="sstable">SSTable</Term> files (sorted runs of key-value pairs) with a <Term id="bloom-filter">Bloom filter</Term> per file, exactly as [Storage engines](/modules/storage-engines) describes. A get checks the memtable, then each SSTable's Bloom filter, and reads only the files that might contain the key. [Probabilistic data structures](/modules/probabilistic-data-structures) covers the filter sizing.

## High-level design

**Step 3, the boxes.**

1. **Client library** — hashes the key, picks a coordinator, keeps the version context, and applies the consistency setting.
2. **Coordinator** — any node can act as one for a request: it looks up the key's preference list and fans out to those replicas.
3. **Replicas** — the N nodes that own the key's position on the ring; each holds the value, the vector clock, and a commit log.
4. **Hint store** — where a stand-in replica parks writes destined for an unreachable node.
5. **Anti-entropy service** — compares Merkle trees of key ranges between replicas and repairs divergences.
6. **Membership and gossip** — nodes exchange ring state and liveness; no external coordinator decides the ring.

<KeyValueStoreFlow />

**Step 4, the paths.**

A **write**: the client hashes the key and sends the put to a coordinator. The coordinator computes the preference list, sends the write to all N replicas in parallel with the new vector clock, and waits for W acknowledgements. Each replica appends to its commit log and memtable and returns its new version. If a replica is unreachable, the coordinator writes to the next node on the ring with a **hint** naming the intended owner; that is <Term id="sloppy-quorum">sloppy quorum</Term>-style availability in the Dynamo paper's terms. When W acks arrive, the client gets its answer.

A **read**: the coordinator asks the R replicas in the preference list. Each returns its value and vector clock. The coordinator picks the causally newest version, and if some responses were stale it sends the newest value back to them — **read repair**, which fixes divergence on the spot. If two versions are concurrent siblings, both are returned. If fewer than R replicas answer, a read that asked for a quorum fails loudly rather than return whatever the rest had, because the client paid for the guarantee and did not get it; a fast read at R=1 never hits this case, which is the trade the dial exists for.

## How it works

The design has one idea at its centre: **no node is special**. A request is routed by arithmetic (hash the key, walk the ring), so any node can coordinate any request, and any node can hold any key's replica. Nothing elects a leader, so nothing has to wait for an election. That is why the store stays writable while a machine, a rack, or a link is broken.

Around that idea sit three mechanisms that make it safe. **Quorums** let a client convert replication into a consistency guarantee per request. **Vector clocks** let the store notice that two writes happened concurrently, instead of silently picking one. And **anti-entropy** repairs the divergence that failures leave behind, using Merkle trees to find it without scanning the data. Each of the deep dives below takes one.

## Deep dives

### 1. The ring, replication, and quorum arithmetic

Consistent hashing gives every key a position on a 128-bit circle, and the key's replicas are the first N distinct physical nodes clockwise from it. With 150 virtual positions per node, the load is spread evenly — a node with one position would own a 1/n share *on average* but with wild variance, and virtual nodes cut the variance by an order of magnitude. Adding a node of 150 vnodes takes roughly 1/(n+1) of every other node's keys, so a 41st node takes about 2.4% of the data. That is the whole reason the ring beats `hash(key) % n`: modulo remaps almost every key, while the ring remaps only the new node's share.

Replication factor N and quorum sizes R and W are the consistency dial. The key inequality is **R + W > N**. With N=3, R=2, W=2, a read of 2 nodes and a write of 2 nodes must overlap on at least one node, and that node has the newest acknowledged write, so the read sees it. The cost is that one slow replica delays every read, and that with N=3 you tolerate exactly one failed replica for both reads and writes.

Other settings trade differently. N=3, R=1, W=3 is fast to read and slower to write, tolerates no write failure. N=3, R=1, W=1 is fastest both ways and gives no guarantee at all — good for session caches and view counters, unacceptable for a cart. N=5, R=3, W=3 tolerates two failures but pays five copies of every write. Cassandra exposes exactly these choices as `ONE`, `QUORUM`, `LOCAL_QUORUM`, and `ALL`, where `QUORUM` is `floor(N/2)+1`. <Src id="cassandra-consistency" />

The subtlety is that R + W > N presumes the replica sets in the read and the write are the same. A **sloppy quorum** breaks that premise: if a replica is down, the write goes to a stand-in node, so a normal read of the original replica set can miss it. That is why hinted handoff must complete before the guarantee holds, and why a client that needs the guarantee should combine it with read repair — the read repairs the stale replica it did find, but only if it also sees the newest value somewhere in its R responses. In practice, the guarantee is "after the hint is delivered" and "if at least R of the intended replicas are reachable".

### 2. Detecting conflicts: vector clocks and siblings

Two nodes can accept writes to the same key while a network partition isolates them. When the partition heals, which value wins? A wall-clock timestamp is the tempting answer: last-write-wins. It is wrong in a subtle way. Clocks on different machines drift by milliseconds, so a write that happened later can carry an earlier timestamp, and an older value silently overwrites a newer one. Cassandra accepts this risk, and its default conflict policy is LWW by timestamp, which is why it warns that clock drift matters. <Src id="cassandra-consistency" />

A vector clock detects concurrency without needing a global clock. Each node keeps a counter, and every stored value carries the set of counters it descends from. When a node receives a write, it increments its own counter. Comparing two clocks tells you one of three things: A dominates B (B happened before A), B dominates A, or neither dominates — they are **concurrent**, and the store cannot say which "wins" because there is no fact of the matter.

Dynamo chose to surface that ambiguity instead of hiding it. A read that sees concurrent versions returns both as siblings, and the application merges them. For a shopping cart, merging is the right semantic: union the item sets, and the customer never loses an item they added on either side of a partition. For a settings blob, "last writer wins by timestamp" might be acceptable. The store offers the facts; the application decides what they mean. <Src id="dynamo" /> <Src id="riak-vclock" />

Vector clocks have a cost: the clock grows with the number of nodes that have ever written the key. Real systems cap the clock and drop the oldest entries, which reintroduces a small ambiguity window, or use a dotted version vector that names the exact write rather than the whole history (Riak's approach). For a design interview, naming the growth problem and the cap is enough. <Src id="riak-vclock" />

### 3. Hinted handoff and anti-entropy

Two repair mechanisms, on different timescales.

**Hinted handoff** handles short outages in seconds. When a replica is unreachable, the coordinator writes to the next node on the ring and stores a hint in a local log: "this value belongs to node 7". The write count still reaches W, so the client is not blocked. When node 7 returns, each node holding hints for it replays them in order, then deletes them. Handoff is fast, bounded, and cheap — but it is best-effort. A node down for longer than the hint retention window (a few hours in practice) loses its hints, and the coordinator's disk fills if it is not bounded.

**Anti-entropy** handles long outages and silent corruption. Each replica keeps a **Merkle tree** over a key range: leaves are hashes of small chunks of sorted key-value data, and each parent is the hash of its children. <Src id="merkle" /> Comparing two replicas' roots takes one hash per range. If the roots match, the ranges agree and nothing is read. If they differ, the comparison descends only into the children that differ, so the work tracks the divergence rather than the data size.

The practical details are what make it work at scale. A tree covers a bounded range (Dynamo kept a separate Merkle tree for each key range, the keys of one virtual node) so a rebuild is affordable and two replicas can compare a range at a time. Repair runs on a schedule, one range at a time, to avoid loading the cluster. And it competes with live traffic, so a naive full-cluster repair during peak is a self-inflicted outage; Cassandra's `nodetool repair` documentation says much the same and recommends incremental repair. <Src id="judy" />

Anti-entropy is not optional. Without it, a long outage leaves replicas permanently diverged, and quorum reads return whichever version happens to dominate the R responses. It is also the only thing that catches a lost hint or a corrupted SSTable that did not produce an error.

## Bottlenecks and scaling

- **Hot keys.** One key taking 200,000 requests a second is one partition's problem. Replicate a hot key more widely and read from any replica, coalesce duplicate reads at the coordinator into one backend fetch, and add a small in-process cache in front of the coordinator for the few keys that dominate. Sharding the key itself (a counter into 10 sub-counters summed at read) is the extreme fix.
- **Fan-out amplification.** Each client read becomes R replica reads and each write N replica writes. At 1M client requests a second, replicas see several million. Keep the coordinator hop cheap and pipelined, and prefer R and W of 2 over 3 when the durability requirement allows; the network, not the disk, is usually the limit.
- **Rebalancing.** Adding a node moves its share of keys, and those keys are cold on the new node until it warms. Stream the data in ranges while the new node takes reads from the previous owners, then flip. With vnodes the move is many small ranges, so it proceeds without a latency cliff.
- **Hint floods.** A whole rack going down produces hints for every key it owned. Bound the hint store by size and age, drop the oldest when full, and rely on anti-entropy for what was dropped. Without a bound, the coordinator's disk fills and it fails too.
- **Large values.** A 1 MB value means a 1 MB write to three nodes and a 1 MB response from two. Cap values well below the intended page size (Dynamo capped values at 1 MB) and store large blobs in object storage with the key holding a pointer.
- **Tombstones.** Deletes are writes, and an old tombstone must outlive the longest possible repair gap or a deleted key can reappear. Expiring tombstones too early is a real and well-known bug; set the grace period longer than the repair window.

## Trade-offs

| | Dynamo-style (leaderless) | Leader-based (Raft / PostgreSQL) |
| --- | --- | --- |
| Writes during a partition | Accepted on the majority side, sometimes both | Only on the side with a quorum; the other side rejects |
| Consistency | Per-request choice (R, W) | Strong by default |
| Failover | No election, any node coordinates | Election or promotion, with a pause |
| Conflicts | Possible siblings; the app merges | Never; one writer |
| Operations | Repair, hints, ring balance | Backup, failover, follower lag |

- **Availability against simplicity.** Leaderless buys always-writable behaviour and pays in repair machinery, conflict semantics, and a client that must handle siblings. If the workload tolerates a brief failover, a Raft-based store such as etcd is far simpler to reason about — but it is not built for a million requests a second.
- **Replication against erasure coding.** Three replicas cost 3× storage but give instant failover and cheap repair. Erasure coding cuts storage to about 1.5× and makes every repair read many nodes.
- **Strong against eventual consistency.** Quorum reads at R=2 cost one extra round trip's worth of work but return the latest value; R=1 returns faster and can be stale. Exposing the dial is better than choosing one policy for every key.

## Interview tips

- Start with the ring, then say N, R, and W out loud with the R + W > N argument.
- Say "any node can be the coordinator" and explain why that removes failover.
- Raise conflicts before the interviewer does: vector clocks, siblings, and who merges.
- Name hinted handoff for short outages and Merkle-tree anti-entropy for long ones; they answer different questions.
- Quantify the elastic claim: adding node 41 moves about 1/41 of the data.

**Common mistakes:**

- Using `hash(key) % n` instead of a ring, which remaps every key when n changes.
- Assuming R + W > N still holds while writes go to stand-in nodes; the guarantee waits for hints.
- Resolving conflicts with wall-clock timestamps and calling it consistent.
- Letting the vector clock grow without bound.
- Skipping anti-entropy because hinted handoff exists; a long outage leaves replicas permanently parted.
- Expiring tombstones before the repair window closes, so deleted keys come back.

## Common follow-up questions

### How would you support range scans or secondary indexes?

A pure hash ring cannot answer "all keys between a and b": the hashes destroy order. Options are to store keys ordered within a partition (Cassandra's clustering columns), to maintain a second index as a derived column-family and query it by value with its own ring, or to keep the ordered access in a separate store such as Elasticsearch. Each trades write amplification for query flexibility.

### What happens to a write if the coordinator dies mid-request?

The client times out and retries against another coordinator. The retry is safe because the version is derived from the value's context, not from a fresh counter: the replica that already stored it recognises the same version and does not create a duplicate. If the client's retry uses the old context, the second write becomes a sibling and the app merges.

### How do you delete data reliably?

A delete writes a tombstone with a new version, replicated like any write, and the tombstone lives for a grace period longer than the maximum time any replica can be out of contact plus the repair interval. Only then is it purged during compaction. The grace period is the whole safety margin; shortening it for space savings is how keys regain deleted values.

### How does the store behave across two regions?

Dynamo's design assumed a single data centre with LAN latencies. For two regions, either write to one region and replicate asynchronously (losing the always-writable property across regions), or extend the ring so replicas live in both regions and accept cross-region quorum latency. Most production systems pick per-region quorums (`LOCAL_QUORUM`) and replicate between regions in the background, which is fast and eventually consistent across regions.

### Would you use this store for bank balances?

No. Quorum reads give you a per-request guarantee, not serialisable transactions, and sibling conflicts on money are unacceptable. Transactions and a double-entry ledger — as in [the payment system case study](/modules/payment-system) — need a leader or a [consensus protocol](/modules/consensus-and-leader-election). Use this design for data that can be merged or overwritten, such as carts, sessions, and feature flags.

## Go deeper

- [Dynamo: Amazon's Highly Available Key-value Store](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf): the paper this design is named after, covering the ring, vector clocks, hinted handoff, and Merkle trees.
- [Apache Cassandra, consistency levels](https://cassandra.apache.org/doc/latest/cassandra/developing/cql/dml/consistency.html): how R and W are exposed in a real store, and what `QUORUM` and `LOCAL_QUORUM` actually guarantee.
- [Riak, causal context](https://docs.riak.com/riak/kv/latest/learn/concepts/causal-context/index.html): vector clocks and siblings in a production system, with the practical limits on clock size.
- [Wikipedia, Merkle tree](https://en.wikipedia.org/wiki/Merkle_tree): the hash tree behind anti-entropy, and why comparing roots localises mismatch.
- [Cassandra docs, anti-entropy repair](https://cassandra.apache.org/doc/latest/cassandra/managing/operating/repair.html): how Merkle-tree repair is run at scale and why incremental repair exists.

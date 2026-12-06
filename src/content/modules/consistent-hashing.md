---
slug: consistent-hashing
title: Consistent hashing
section: databases
upgraded: true
socratic: true
readFirst:
  - federation-sharding-denormalization
sources:
  - id: wiki-ch
    title: Wikipedia, Consistent hashing
    url: https://en.wikipedia.org/wiki/Consistent_hashing
    license: CC BY-SA 4.0
    use: reworded
  - id: karger-1997
    title: David Karger et al., Consistent Hashing and Random Trees (STOC 1997)
    url: https://dl.acm.org/doi/10.1145/258533.258660
    license: All rights reserved
    use: reworded
  - id: dynamo-2007
    title: Giuseppe DeCandia et al., Dynamo — Amazon's Highly Available Key-value Store (SOSP 2007)
    url: https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf
    license: All rights reserved
    use: reworded
  - id: google-bounded
    title: Vahab Mirrokni, Mikkel Thorup & Morteza Zadimoghaddam, Consistent Hashing with Bounded Loads
    url: https://research.google/blog/consistent-hashing-with-bounded-loads/
    license: All rights reserved
    use: reworded
quiz:
  - prompt: With plain `server = hash(key) mod N`, what happens when you scale a 10-node cache cluster to 11 nodes?
    options:
      - Only about 9% of keys move
      - Roughly 91% (10/11) of keys remap to different servers, causing a massive cache miss storm
      - No keys move until TTL expires
      - Keys are automatically replicated to all 11 nodes
    correct: 1
    explanation: Changing the divisor N from 10 to 11 changes `hash(key) mod N` for nearly every key, invalidating most of the cache at once.
  - prompt: In a consistent hashing cluster of N nodes, roughly what fraction of keys needs to move when one node is added or removed?
    options:
      - Almost all keys (~100%)
      - Roughly 1/N (or 1/(N+1) when adding)
      - Exactly 50%
      - Zero keys
    correct: 1
    explanation: Only the keys in the single arc claimed by the new node (or orphaned by the departed node) change owner — about `K / N` keys total.
  - prompt: Why do production consistent hashing rings assign 100–200 virtual nodes (vnodes) per physical server?
    options:
      - To encrypt keys before hashing
      - To smooth out uneven arc sizes, spread a failed node's load across many peers instead of one neighbor, and weight stronger hardware with more vnodes
      - To eliminate the need for a hash function
      - To solve celebrity hot-key traffic spikes on a single key
    correct: 1
    explanation: Many virtual points per physical server reduce load variance (roughly `1 / sqrt(V)`) and prevent a single neighbor from absorbing 100% of a dead server's traffic.
  - prompt: When replicating a key to `R = 3` nodes on a virtual-node ring, what subtle bug must the router avoid?
    options:
      - Walking counter-clockwise instead of clockwise
      - Picking two virtual nodes that belong to the same physical server, which would leave fewer than 3 independent failure-domain replicas
      - Using binary search on the ring array
      - Hashing server IDs with the same hash function as keys
    correct: 1
    explanation: The preference list must walk clockwise and skip duplicate virtual nodes mapped to an already-selected physical server (or rack/AZ) so all `R` replicas sit on distinct physical hosts.
  - prompt: A single celebrity profile key receives 60,000 reads/sec on a 20-node consistent-hashed cache. Will adding 20 more servers and doubling virtual nodes relieve that single hot key?
    options:
      - Yes, virtual nodes split a single key across all 40 servers
      - No — a single key hashes to one exact point on the ring and still hits one owner node; you need read replication, local in-process caching, or key salting (`key#0..key#9`)
      - Yes, because `1/N` shrinks by half
      - No, unless you switch back to `hash(key) mod N`
    correct: 1
    explanation: Consistent hashing balances the *number of keys* across nodes, not disproportionate traffic on one individual key.
  - prompt: How does Consistent Hashing with Bounded Loads (used by Google and Vimeo) prevent cascading overload during sudden skew?
    options:
      - It drops all traffic above 50% CPU
      - It caps each server's load at `(1 + epsilon) * average_load` and walks clockwise to the next under-loaded server whenever the primary owner is at capacity
      - It disables hashing and uses round-robin
      - It doubles the hash space from 32 bits to 64 bits
    correct: 1
    explanation: Bounded loads enforce a hard per-server load ceiling and spill overflow deterministically to the next clockwise server with spare capacity.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import HashRingFlow from '#lib/diagrams/HashRingFlow.svelte';
</script>

Whenever you partition data across a fleet of <Term id="cache">caches</Term>, <Term id="sharding">sharded</Term> databases, or stateful <Term id="load-balancer">load-balanced</Term> workers, you need a fast, deterministic way to decide which server owns each key — without shuffling almost every key in the cluster whenever a machine is added or crashes. **Consistent hashing** solves this by placing both servers and keys onto a shared circular hash space so that topology changes remap only `~1/N` of the keys.

## What it is

**<Term id="consistent-hashing">Consistent hashing</Term>** is a distributed hashing scheme invented by David Karger and colleagues at MIT in 1997 (originally to route web cache traffic at Akamai) that maps both **servers** and **keys** onto the same fixed circular range of hash values — called the **hash ring** (for example, `0` to `2^32 - 1` or `2^128 - 1`). <Src id="wiki-ch" /> <Src id="karger-1997" />

Every key belongs to the **first server encountered walking clockwise** from the key's hash position around the ring (wrapping from the maximum hash value back to `0`). The defining property of consistent hashing is **minimal disruption**: when a cluster of `N` servers gains or loses one server, only `~1/N` of the keys change owner — the theoretical minimum possible — instead of nearly all of them. <Src id="wiki-ch" />

## How it works

### Why naive `hash(key) mod N` collapses under scaling

The simplest way to partition keys across `N` servers is modulo hashing:

```text
server_index = hash(key) mod N
```

Modulo hashing is `O(1)`, needs no routing table, and spreads keys uniformly — **as long as `N` never changes**. The moment a single server crashes or you add a server for <Term id="horizontal-scaling">horizontal scaling</Term>, `N` changes to `N - 1` or `N + 1`, and `hash(key) mod N` produces a completely different remainder for almost every key. <Src id="wiki-ch" />

In a 10-node cluster scaling to 11 nodes, roughly **`10/11` (~90.9%) of all keys remap** to different servers:
- For a distributed **cache** (Memcached, Redis), 91% of requests suddenly miss, unleashing a <Term id="thundering-herd">thundering herd</Term> onto the backing database and collapsing your <Term id="hit-ratio">hit ratio</Term>.
- For a **sharded database**, you must stream 91% of your entire dataset across the network before the cluster stabilizes.

### Placing servers and keys on the hash ring

Consistent hashing decouples key placement from the total server count `N`: <Src id="wiki-ch" /> <Src id="karger-1997" />

1. **Choose a circular hash space**, typically `0` to `2^32 - 1` (using a fast non-cryptographic hash like MurmurHash3, xxHash, or MD5/SHA-1 truncated).
2. **Hash each server** (`hash("server-a")`, `hash("server-b")`, ...) onto points around the ring and store those sorted positions in an in-memory array or balanced BST.
3. **Hash each incoming key** (`hash("user:4821")`) onto the same ring.
4. **Walk clockwise** — implemented in code as a binary search (`upper_bound` / `bisect_right`) in `O(log M)` time (where `M` is the number of ring points), wrapping around to index `0` if the key hashes past the highest server point.
5. **Add or remove a server:** Inserting Server D between C and A claims *only* the keys on the arc `(C, D]` that previously belonged to A. Removing Server B hands *only* B's arc `(A, B]` to C. Every other key on the ring stays put.

<HashRingFlow />

### Virtual nodes (vnodes): fixing uneven load and domino failures

Placing each physical server at just **one** point on the ring has two serious flaws in practice:

1. **Severe load imbalance:** With 3 or 5 servers hashed randomly onto a circle, one server can easily end up owning 45% of the ring while another owns 8%.
2. **Domino failover:** If Server B crashes, 100% of Server B's keys fall onto its single clockwise neighbor, Server C — instantly doubling Server C's load and potentially knocking C offline in a cascading failure.

**Virtual nodes (vnodes)** — popularized by Amazon's Dynamo paper — solve both problems cleanly. <Src id="dynamo-2007" /> Instead of placing `server-a` at one point, you hash it **`V` times** (`hash("server-a#0")`, `hash("server-a#1")`, ..., `hash("server-a#149")`), scattering 100–200 virtual tokens per physical host around the ring:

- **Even key distribution:** By the law of large numbers, load standard deviation shrinks roughly as `1 / sqrt(V)`. With 100–200 vnodes per server, key skew drops to ~5–10% across the fleet.
- **Smooth failover and rebalancing:** When Server B dies, its 150 small arcs are scattered around the ring, so its traffic spreads evenly across *all* surviving servers (`+1/(N-1)` each) instead of slamming one neighbor.
- **Heterogeneous hardware:** A machine with 2× the RAM and CPU simply receives 2× as many virtual nodes (300 instead of 150) and automatically takes twice the keys. <Src id="dynamo-2007" />

<SocraticStep
label="Predict the vnode failure mode"
prompt="You run a 10-node Memcached cluster with **1 point per server (no virtual nodes)**. Server 4 crashes during peak traffic (every server was already running at 65% CPU). What happens immediately after Server 4 is removed from the ring?"
options={[
'100% of Server 4\'s traffic jumps onto its single clockwise neighbor (Server 5), pushing Server 5 past 100% CPU and risking a cascading domino outage around the ring',
'Server 4\'s traffic automatically splits evenly across all 9 surviving servers (+7% CPU each)',
'90% of all keys across the entire 10-node cluster become cache misses'
]}
correct={0}
nudge="Without virtual nodes, all of Server 4's keys live in one contiguous arc. When Server 4 disappears, which server is the first clockwise stop for every single key in that arc?"
devilsAdvocate={{
		prompt: 'If more virtual nodes make key distribution smoother, why not assign 50,000 virtual nodes per server on a 500-node cluster?',
		options: [
			'500 × 50,000 = 25 million ring entries to store, sort, and gossip to every client/proxy on every membership change — burning RAM, slowing ring rebuilds, and exploding metadata overhead; 100–200 vnodes already gets variance down to ~5–10%',
			'Because 32-bit hash rings cannot hold more than 1,000 points'
		],
		correct: 0,
		note: 'Diminishing returns kick in fast: 100–200 vnodes per node hits the sweet spot between tight load balance and compact routing metadata.'
	}}
>

Virtual nodes turn a **single-neighbor shock** into a **fleet-wide ripple**: with 150 vnodes per server on a 10-node cluster, losing Server 4 adds only `~1/9` (~11%) of one server's load to each of the 9 survivors (pushing 65% CPU to ~72% instead of 130%). <Src id="dynamo-2007" />

</SocraticStep>

### Replication on the ring and the hot-key trap

For stateful databases like Dynamo and Cassandra, a key cannot live on just one machine or a single disk failure loses data. To achieve <Term id="replication">replication</Term> factor `R = 3`, the coordinator hashes the key and walks clockwise to build a **preference list** of the next 3 servers. <Src id="dynamo-2007" />

<SocraticStep
label="Catch two subtle production bugs"
prompt="Two production issues hit your consistent-hashed cluster on the same day: (1) A celebrity's profile key `user:taylor` suddenly gets 50,000 reads/sec, melting one node while the other 19 sit idle. (2) During a disk failure on Node A, a key with `R = 3` loses two replicas at once because two consecutive clockwise virtual nodes on the ring both belonged to Node A. How do you solve BOTH?"
options={[
'For the preference list, walk clockwise while **skipping virtual nodes whose physical server (or AZ/rack) is already in the list**; for the celebrity hot key, add read replicas/local caching or salt the key (`user:taylor#0..#9`) — because adding more vnodes or ring nodes never splits a single key',
'Double the number of virtual nodes per server from 150 to 300 — that fixes both the hot key and duplicate replicas',
'Switch from consistent hashing back to `hash(key) mod N`'
]}
correct={0}
nudge="Remember: a single key hashes to ONE fixed point on the ring no matter how many servers or vnodes exist. And when walking clockwise across vnodes for `R = 3`, what must you check before adding the next vnode to the replica list?"
devilsAdvocate={{
		prompt: 'If you salt a hot write/read key into 10 sub-keys (`user:taylor#0` through `user:taylor#9`) so it spreads across 10 ring nodes, what new trade-off do you introduce?',
		options: [
			'For reads, you either pay 10× write fan-out (writing every update to all 10 copies) or scatter-gather across 10 nodes to aggregate counters — so salt only explicitly detected hot keys, never every key in the system',
			'Salting breaks binary search on the hash ring'
		],
		correct: 0,
		note: 'Never salt every key blindly; apply salting, local L1 caching, or read replicas selectively to hot keys.'
	}}
>

Two rules every senior engineer pairs with consistent hashing:
1. **Distinct physical/rack preference lists:** When collecting `R` replicas clockwise on a vnode ring, always skip any vnode whose physical host (or availability zone) is already chosen. <Src id="dynamo-2007" />
2. **Consistent hashing balances *keys*, not *traffic per key*:** One viral key still maps to one primary point. Mitigate hot keys with **in-process L1 caching**, **read replicas**, or **selective key salting** (`key#0..key#k`).

</SocraticStep>

### Modern refinements: Bounded Loads, Rendezvous, and Hash Slots

While the classic virtual-node ring is the foundation, modern infrastructure adds three important refinements:

- **Consistent Hashing with Bounded Loads (Google / Vimeo):** Standard consistent hashing still lets a burst of traffic on a few keys overload one server. Google's bounded-load extension caps every server at `(1 + epsilon) × average_load` (e.g. `1.25×`); if a key's primary server is at its cap, the router simply walks clockwise to the next server with spare capacity. <Src id="google-bounded" />
- **Rendezvous Hashing (Highest Random Weight / HRW):** Instead of a ring, compute `score(key, server)` for every server and pick the highest score. Zero ring metadata to maintain, naturally uniform without vnodes, and `1/N` minimal movement — great when `N` is small (tens of nodes), though `O(N)` per lookup instead of `O(log(N × V))`.
- **Fixed Hash Slots (Redis Cluster, DynamoDB partitions):** Instead of placing nodes directly on a continuous ring, pre-divide the hash space into a fixed number of logical buckets (Redis Cluster uses **16,384 hash slots**: `CRC16(key) mod 16384`) and assign ranges of slots to nodes via a cluster map. Adding a node simply migrates whole slots, giving exact control over rebalancing and making key enumeration per slot trivial.

## Worked example

You operate a **10-node distributed Memcached cluster** storing **100 million cached user-profile objects** (average 1 KB each, ~10 GB per node), with a 95% cache hit ratio protecting a PostgreSQL primary. Traffic is growing, so you add an **11th Memcached node** during business hours.

**Step 1, compare key movement: modulo vs. consistent hashing.**
- With naive `hash(key) mod N`, changing `N` from `10` to `11` remaps roughly `10 / 11 ≈ 90.9%` of keys — **~90.9 million keys** suddenly miss, sending a tidal wave of reads to PostgreSQL.
- With **consistent hashing** (150 virtual nodes per physical server), adding the 11th node claims only `1 / 11` of the ring.

<Checkpoint
	prompt="Out of 100 million keys in the 10-node cluster, roughly how many keys (in millions) change owner when you add the 11th node under consistent hashing?"
	answer={9.1}
	unit="million keys"
	tolerance={0.15}
	nudge="With 11 nodes total after scaling, the new node claims roughly `1 / 11` of the ring. What is `100 / 11`?"
	explanation="`100 million / 11 ≈ 9.09 million keys` (~9.1%) — 10× fewer cache misses than modulo hashing (~90.9 million), and spread smoothly across all 10 existing nodes (~0.91 million keys shed per node)."
/>

**Step 2, size the routing table and lookup latency.** Each of the 11 nodes has `150` virtual nodes:
- Total ring entries: `11 × 150 = 1,650` sorted `(hash_u32, node_id)` pairs (~13 KB total — fits entirely inside every app server's **L1 CPU cache**!).
- Lookup cost per request: binary search over 1,650 entries takes at most `ceil(log2(1650)) = 11` comparisons, completing in **< 100 nanoseconds** — negligible compared to a ~0.5 ms network RTT to Memcached.

**Step 3, plan the warm-up.** Even a 9.1% cache miss bump can briefly raise DB load if all clients switch rings at the exact same millisecond. In production, you roll the updated ring config out across app servers over 2–5 minutes (canarying 5% -> 25% -> 100%) or briefly dual-read the old owner on a miss so PostgreSQL barely notices the scale-out.

## In the real world

- **Amazon Dynamo & Apache Cassandra.** Amazon's 2007 Dynamo paper popularized consistent hashing with virtual nodes (`tokens`) and clockwise distinct-host preference lists for `R = 3` replication. <Src id="dynamo-2007" /> Apache Cassandra adopted the exact same vnode ring architecture (defaulting to 16–256 tokens per node) to partition wide-column tables without a central routing bottleneck.
- **Memcached (Ketama) & CDNs (Akamai).** Ketama was the first widely deployed consistent hashing client library for Memcached, preventing cache-miss storms when cache nodes rebooted. Akamai used Karger's consistent hashing across global <Term id="cdn">CDN</Term> edge servers so popular video chunks stay pinned to the same edge machines even as servers come and go. <Src id="karger-1997" />
- **Vimeo & Google Cloud Load Balancing (Bounded Loads).** Vimeo applied Google's Consistent Hashing with Bounded Loads to its video-transcoding/caching proxy fleet (HAProxy), eliminating hot-node overload from viral videos while preserving high cache hit ratios. <Src id="google-bounded" />
- **Envoy Proxy & Google Maglev.** Layer-4/Layer-7 load balancers like Google's **Maglev** and **Envoy** use consistent-hash lookup tables so long-lived TCP connections and sticky sessions keep hitting the same backend even when another backend deploys or crashes.
- **Redis Cluster (Fixed Hash Slots contrast).** Redis Cluster deliberately uses **16,384 fixed hash slots** instead of a continuous vnode ring so that rebalancing can migrate one slot at a time cleanly with explicit slot-ownership metadata.

## Trade-offs

- **Minimal key movement vs. routing metadata.** Consistent hashing cuts remapping from `~90%+` down to `~1/N`, at the cost of maintaining a sorted ring table (or cluster map) in every client or proxy and keeping membership views consistent across clients.
- **Virtual node count (`V`).** Too few vnodes (`V < 20`) causes lopsided load and domino failovers; too many (`V > 1,000` on large clusters) bloats routing tables and slows gossip/rebalancing. `100–200` vnodes per node is the standard production sweet spot.
- **Stateless cache vs. stateful database rebalancing.** For a cache, remapped keys simply miss once and refill lazily; for a stateful database (Cassandra, Dynamo), adding or removing a node requires **streaming gigabytes of SSTables/blocks** across the network for every moved arc, which must be rate-limited so it doesn't saturate disk and NIC bandwidth.
- **Consistent hashing vs. fixed hash slots.** Continuous vnode rings need no central coordinator (every client computes the ring from a node list); fixed hash slots (like Redis Cluster's 16,384 slots) require a cluster map / coordinator but make slot-level migration, snapshotting, and hot-slot splitting much easier to operate.

## Interview tips

- **Bring up consistent hashing unprompted** whenever you shard a distributed cache, key-value store, stateful WebSocket gateway, or CDN edge tier that will scale dynamically.
- **Follow the 4-beat explanation:** (1) show why `hash(key) mod N` remaps ~90%+ of keys when `N` changes, (2) draw the clockwise ring with `~1/N` movement, (3) add **virtual nodes** for even load, smooth failover, and heterogeneous weights, and (4) mention **distinct physical-node preference lists** for `R = 3` replication.
- **Proactively call out the hot-key limitation.** Mentioning that consistent hashing balances *keys* — not a single viral celebrity key — and proposing L1 caching, read replicas, or selective key salting (`key#0..#9`) is a strong senior signal.
- **Know when to mention Bounded Loads or Fixed Hash Slots.** If the interviewer pushes on skew or stateful shard migration, reference Google's Bounded Loads (for caches/proxies) or fixed hash slots (like Redis Cluster's 16,384 slots) for stateful databases.

**Common mistakes:**

- **Claiming virtual nodes fix a single hot key** (they do not — one key still hashes to one point on the ring).
- **Forgetting to skip duplicate physical hosts/AZs** when walking clockwise for `R = 3` replicas on a vnode ring.
- **Ignoring client membership consistency:** if half your app servers think Server D is on the ring and the other half don't yet, clients route the same key to different nodes (causing split reads/stale cache entries).
- **Forgetting that stateful databases must physically stream data** when arcs change — consistent hashing minimizes *how much* moves (`1/N`), it does not make data teleport for free.

## Common follow-up questions

### What happens if two application servers briefly have different views of which nodes are on the ring?

<FollowUpProbe>

During a rolling membership change, App Server 1 (seeing Server D) routes `key 2` to D, while App Server 2 (not yet seeing D) routes `key 2` to A. For a **cache**, this causes temporary duplicate caching or stale reads until membership converges (via gossip, etcd, or a central proxy tier like Twemproxy/Envoy). For a **stateful database**, writes must go through a single coordinated topology version (or quorum reads/writes with hinted handoff and anti-entropy repair, as in Dynamo/Cassandra) so clients never silently split writes across two owners.

</FollowUpProbe>

### When should you choose fixed hash slots (like Redis Cluster) over a classic consistent hashing ring?

<FollowUpProbe>

Choose **classic consistent hashing** (with vnodes) for stateless/ephemeral caches and proxies (Memcached, CDN edges, Maglev L4 load balancers) where clients can compute routing purely from a server list with no central slot map. Choose **fixed hash slots** (or logical shards, e.g., 16,384 slots in Redis Cluster or virtual buckets in Couchbase) for **stateful databases** where you want deterministic, pauseable, one-slot-at-a-time data migration and explicit operational control over which physical server hosts which shard.

</FollowUpProbe>

### How does Rendezvous (HRW) hashing compare to a consistent hashing ring?

<FollowUpProbe>

**Rendezvous hashing** computes `weight = hash(key, server_id)` for every server and picks the maximum. It achieves the exact same `1/N` minimal movement and naturally uniform distribution **without** virtual nodes or a ring data structure, and picking `R` replicas is just taking the top `R` scores. The trade-off is lookup time: `O(N)` per request instead of `O(log(N × V))`, so Rendezvous shines for small-to-medium clusters (under ~100 nodes), while a ring or Maglev table wins at larger `N`.

</FollowUpProbe>

### Why is `O(log(N × V))` ring lookup fast enough to run on every single request?

<FollowUpProbe>

Even for a 100-node cluster with 150 virtual nodes each (`15,000` entries), a contiguous sorted array of `(uint32_hash, uint16_node_id)` takes under **100 KB** (fitting in L2 CPU cache) and a binary search takes at most `14` comparisons — a few hundred nanoseconds, compared to hundreds of microseconds for a single datacenter network hop.

</FollowUpProbe>

## Go deeper

- [David Karger et al.: Consistent Hashing and Random Trees (STOC 1997)](https://dl.acm.org/doi/10.1145/258533.258660): the original paper introducing consistent hashing for distributed web caching.
- [Giuseppe DeCandia et al.: Dynamo — Amazon's Highly Available Key-value Store (SOSP 2007)](https://www.allthingsdistributed.com/files/amazon-dynamo-sosp2007.pdf): the blueprint for virtual nodes, clockwise preference lists, and quorum replication on a hash ring.
- [Google Research: Consistent Hashing with Bounded Loads (2017)](https://research.google/blog/consistent-hashing-with-bounded-loads/): how capping per-server load prevents cascading overload under traffic skew.

---
slug: nearby-places
title: Design a nearby places service
section: case-studies
readFirst:
  - approach-a-design-interview
  - back-of-the-envelope
  - geospatial-indexing
sources:
  - id: primer-nearby
    title: System Design Primer, Design a proximity service (Yelp, Nearby Friends)
    url: https://github.com/donnemartin/system-design-primer/blob/master/solutions/system_design/proximity_search/README.md
    license: CC BY 4.0
    use: reworded
  - id: h3
    title: H3, Tables of Cell Statistics Across Resolutions
    url: https://h3geo.org/docs/core-library/restable/
    license: Docs, cited
    use: reworded
  - id: uber-h3
    title: "Uber Engineering, H3: Uber's Hexagonal Hierarchical Spatial Index"
    url: https://www.uber.com/blog/h3/
    license: All rights reserved
    use: reworded
  - id: wiki-geohash
    title: Wikipedia, Geohash
    url: https://en.wikipedia.org/wiki/Geohash
    license: CC BY-SA 4.0
    use: reworded
  - id: redis-geo
    title: Redis docs, GEOSEARCH
    url: https://redis.io/docs/latest/commands/geosearch/
    license: Docs, cited
    use: reworded
  - id: postgis
    title: PostGIS manual, Spatial indexes
    url: https://postgis.net/docs/using_postgis_dbmanagement.html#build-indexes
    license: Docs, cited
    use: reworded
quiz:
  - prompt: Why does the search read each cell's list from a cache instead of querying places by distance directly?
    options:
      - Caches store longitude before latitude
      - At the 3,500 searches a second the service plans for, filtering every place in the city per request would read far more rows than a cell list
      - Databases cannot compute the haversine formula
      - Radius searches are impossible in SQL
    correct: 1
    explanation: The cell list narrows thousands of places to a few hundred candidates before any exact distance work, and the list is small enough to cache whole.
  - prompt: A 1 km search returns 400 places but the service fetches 1,390 candidates. What caused the extra work?
    options:
      - The cell covering is a rectangle grid around a circle, so the corners lie outside the radius
      - The distance formula is approximate
      - The cells are the wrong precision
      - Duplicate place ids
    correct: 0
    explanation: Cells give a superset; the exact distance filter trims the corners and anything else outside the circle.
  - prompt: A food court in one cell holds 2,000 places. What is the sane fix?
    options:
      - Ask the client to send a smaller radius
      - Give up on cells and scan the database
      - Return a random 20
      - Split the busy cell into finer sub-cells once its count passes a threshold
    correct: 3
    explanation: Fixed cells cannot adapt to density; a per-cell split threshold behaves like a quadtree where it matters.
  - prompt: A business moves its address and must appear in search immediately. Which combination delivers that?
    options:
      - Rebuilding the whole cell index every minute
      - Writing a live overlay row that the read path merges over the batch index, with a version check
      - Disabling the cache
      - Waiting for the nightly rebuild
    correct: 1
    explanation: Batch lists stay cheap to read; recent changes go into a small overlay that is merged at request time and wins by version.
  - prompt: A stadium event makes one cell serve 100 times its usual traffic. What protects the rest of the system?
    options:
      - Sharding the cell index by place id
      - Larger result pages
      - Caching that cell's list in every search node and replicating the cell separately
      - Turning off ranking for that cell
    correct: 2
    explanation: A single hot cell is a hot key problem, solved with local copies and dedicated replicas rather than faster queries.
  - prompt: Why is the index keyed by cell and not by a hash of the full geohash?
    options:
      - A search needs every place in the cell, so the cell itself is the natural lookup key
      - Hash keys are longer
      - Geohashes cannot be hashed
      - Only one place can live per cell
    correct: 0
    explanation: One lookup should return the whole cell list; hashing per place would turn one read into hundreds.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import NearbyPlacesFlow from '#lib/diagrams/NearbyPlacesFlow.svelte';
</script>

A nearby places service answers one question: what is around me? A map app, a food delivery app, and a find-my-friends feature all ask it with a latitude, a longitude, and a radius, and expect a short ranked list in tens of milliseconds. The whole walkthrough is the worked example, and it follows the four steps from [How to approach a design interview](/modules/approach-a-design-interview).

## What it is

The problem: "the 20 cafés closest to me, sorted by how good they are" cannot be answered by scanning a table of places with a distance formula. A city has hundreds of thousands of places, and doing trigonometry on each one per request is both slow and wasteful when the user only wants what is within a kilometre.

The trick is to turn a location into an **id of a small area** — a <Term id="geohash">geohash</Term> prefix or an H3 hexagon — and store every place under the id of the cell it falls in. One lookup then returns a few hundred candidates instead of a whole city, and an exact distance check trims them to the ones inside the circle. [Geospatial indexing](/modules/geospatial-indexing) covers the cell systems themselves; this case study builds the service around them.

## Requirements

**Step 1 is to pin down scope before drawing anything.** Ask the interviewer, then state what you will assume.

Functional requirements:

- A client sends a latitude, a longitude, and a radius (default 1 km, maximum 5 km), plus optional filters such as category and open-now.
- The service returns up to 20 places, each with id, name, coordinates, distance, rating, and a one-line address.
- **Results are ranked by a blend of distance, rating, and estimated travel time**, and support pagination.
- A business owner can add a place and change its name, category, or location.
- Editing a place's location takes effect in search immediately.

Non-functional requirements:

- **Low latency**: the p95 response must stay under about 100 ms, because it feeds a map that the user is dragging.
- **Availability over freshness of ranking**: showing results one build old is fine; erroring is not.
- **Read-heavy**: searches outnumber place edits by thousands to one, so the read path must be the one that is optimised.
- **Correct at the edges**: places just across a cell boundary must still be found, and the service must not fail at the poles or the antimeridian.

Out of scope: reviews, photos, booking, and turn-by-turn routing.

## Capacity estimates

Show the arithmetic; the numbers decide where the complexity goes. See [Back-of-the-envelope numbers](/modules/back-of-the-envelope).

- **Searches.** Assume 100 million searches a day: 100M ÷ 86,400 s ≈ **1,160 searches a second** on average, and plan for **3,500 a second** at peak.
- **Places.** A worldwide directory holds on the order of **200 million places**. Each document with text fields is about 1 KB, so the base store is **200 GB**, and with two replicas **600 GB**. That is a handful of machines, not a cluster.
- **Edits.** 1 million profile edits and new places a day ≈ **12 writes a second**. Compare that with 3,500 searches a second: the ratio is roughly **300 reads per write**.
- **Index reads.** A 1 km search touches 19 cells (the ring-of-2 covering below), and a cached cell list is a small array, so the read path is 3,500 × 19 ≈ **66,500 cell reads a second** at peak.
- **Candidate volume.** At about 100 places per km², the 19 cells cover about 14 km² (19 × 0.74) and hold about 1,400 candidates per search. That is 4.9 million candidate points a second at peak, which is why cells are cached as whole lists and the distance filter runs in memory.
- **Result documents.** Only the top 40 of the 1,400 candidates are hydrated, so document reads are 3,500 × 40 = **140,000 a second**, served by a document cache with a high <Term id="hit-ratio">hit ratio</Term>.
- **Cell cache size.** About 100,000 inhabited cells at 2.4 KB per list is **240 MB**: every cell list fits in memory on each search node.

These are comfortable numbers. The hard parts are the geography (covering a circle with cells), density (one cell holding thousands of places), and freshness (an edit must show up at once), not raw throughput.

## API

Three endpoints cover the scope. A REST style with JSON bodies is the natural choice; see [API design](/modules/api-design).

**Search**

```http
GET /api/v1/places/search?lat=1.2834&lng=103.8607&radius_m=1000
    &category=cafe&limit=20&cursor=eyJkIjo0MjF9
```

```json
{
  "results": [
    { "id": "pl_88213", "name": "Common Man", "lat": 1.2839, "lng": 103.8612,
      "distance_m": 61, "rating": 4.5, "address": "51 Bras Basah Rd" }
  ],
  "next_cursor": "eyJkIjo5OTB9"
}
```

**Get one place**

```http
GET /api/v1/places/pl_88213
```

```json
{ "id": "pl_88213", "name": "Common Man", "category": "cafe",
  "lat": 1.2839, "lng": 103.8612, "address": "51 Bras Basah Rd",
  "rating": 4.5, "open_now": true, "version": 41 }
```

**Create or move a place**

```http
POST /api/v1/places
{ "name": "Common Man", "category": "cafe", "lat": 1.2839, "lng": 103.8612 }
```

```http
201 Created
{ "id": "pl_88213", "version": 1 }
```

A `PATCH` with `lat` and `lng` moves an existing place and returns the new `version`. The version matters: it is how the read path knows that a freshly written location beats the copy in the batch index.

## Data model

Two stores, because the access patterns differ. The **place document** holds everything a result card needs and is read by primary key. The **cell index** answers "who is in this cell" and is read as a whole list per cell.

```sql
-- The source of truth: one row per place.
CREATE TABLE places (
  id          TEXT PRIMARY KEY,        -- pl_88213
  name        TEXT NOT NULL,
  category    TEXT NOT NULL,
  lat         DOUBLE PRECISION NOT NULL,
  lng         DOUBLE PRECISION NOT NULL,
  cell_id     TEXT NOT NULL,           -- H3 cell at resolution 8
  address     TEXT,
  rating      NUMERIC(2,1),
  popularity  INTEGER,                 -- rolling 30-day views
  status      TEXT NOT NULL,           -- active | closed | pending
  version     BIGINT NOT NULL,         -- bumped on every edit
  updated_at  TIMESTAMP NOT NULL
);
CREATE INDEX places_cell ON places (cell_id);
```

The cell index itself is not a table in the serving path. It is a **materialised list per cell**, built in batches and stored where a single read returns it whole:

```text
cell_index/<cell_id>  ->  [ {place_id, lat, lng, score}, ... ]   # sorted by score, capped
cells/<resh8>         ->  [ cell_id, cell_id, ... ]               # the cells inside a coarser cell
```

Each entry in a cell list is compact — an int32 id, two float32 coordinates, and a float32 rank score, 16 bytes — so a list of 150 places is about 2.4 KB. The `cells` list exists so that covering a radius is also one read: fetch the coarse cell's member cells, then their lists.

A **live overlay** holds edits from the last hour:

```text
overlay/<cell_id>  ->  [ {place_id, lat, lng, score, version}, ... ]
```

Places are also copied into a document cache keyed by id. Documents are small and change rarely, so the cache takes the same [cache-aside](/modules/cache-strategies-and-eviction) treatment described in [Where to cache](/modules/where-to-cache).

## High-level design

**Step 3, the boxes.** Five services sit on the read path:

1. **Search API** — validates the request, computes the covering, merges index and overlay, filters by distance, hydrates, ranks, and paginates. Stateless; scale it horizontally behind a [load balancer](/modules/load-balancers).
2. **Cell cache** — an in-memory copy of recently used cell lists plus the coarse-cell membership lists. Each search node keeps a local LRU (roughly 250 MB) over a shared Redis tier.
3. **Cell index store** — the batch-built cell lists, in an object store as immutable snapshot files plus a key-value lookup for single cells. Rebuilt nightly and swapped atomically.
4. **Place documents** — the primary database, with a document cache in front of it and read replicas behind it.
5. **Index builder and overlay writer** — the builder turns the `places` table into snapshot files; the write path both updates the row and writes the overlay in the same transaction so a move is visible at once.

<NearbyPlacesFlow />

**Step 4, the read path.** A search for a point in Singapore at 1.2834, 103.8607 with a 1 km radius:

1. Convert the point to an H3 cell at resolution 8, where a cell averages **0.74 km²** (about 0.53 km on an edge, and roughly 0.92 km between neighbouring cell centres).
2. Cover the 1 km circle with that cell and its k-ring. A ring of 2 covers roughly 1.5 km radius, so it is enough with margin: **19 cells**.
3. Read the 19 cell lists from the cache, each one cache line or a small blob.
4. For every candidate, compute the great-circle distance with the haversine formula and drop anything over 1,000 m.
5. Sort the survivors by the precomputed score (distance decay and rating, with popularity as a tiebreaker), take the top 40, and hydrate their ids from the document cache. Then refine those 40 with the map provider's estimated travel time. The travel-time lookup costs a network call per place, so it runs on 40 candidates, never on 1,400.
6. Return the first 20, with a cursor that encodes the last score and id so the next page continues from there rather than from an offset.

The write path is short. Validate, update the `places` row and bump `version`, recompute `cell_id`, write the new entry into `overlay[cell_id]` and a tombstone into `overlay[old_cell_id]`, and publish an invalidation for the document cache. If any step fails, the transaction rolls back and the nightly rebuild corrects the index anyway.

## How it works

The join between a location and the places near it is the **cell id**. Every place carries the id of the small cell it falls in, and the cell index stores, per cell, the compact list of places inside it. A search becomes: turn the query point into a cell, list the cells that cover the radius, read those cells' lists, then filter and rank. Nothing walks the whole place table.

Two structures keep that cheap. The **batch index** is rebuilt nightly from the `places` table and swapped in as a set of immutable snapshot files, so a read never waits on fresh writes and a rebuild never serves a half-built list. The **overlay** catches edits made since the last build: it holds only the last hour of changes, is merged over the batch lists at read time, and is cleared by the next rebuild. [Storage engines](/modules/storage-engines) describes the same small-writes-on-top pattern for key ranges.

Caching is tiered for the same reason. Each search node keeps a local map of the cell lists it has seen recently, a shared Redis tier holds the rest, and the cell index is only touched on a miss. Because users cluster — everyone standing in the same mall searches the same 19 cells — the hit ratio is high and rises with traffic. The API servers hold no state beyond that cache, so capacity grows by adding nodes.

Writes are rare and small: update the row, bump `version`, write the overlay entry for the new cell and a tombstone for the old one, and invalidate the document cache. That is a handful of round trips, and at 12 writes a second it never competes with the read path.

## Deep dives

### 1. Covering a circle with cells, and staying cheap

The covering is the heart of the design. You want the fewest cells that guarantee no place inside the radius is missed, because each cell is a read and each candidate is a distance check.

The cover must be a **superset** of the circle: a cell list includes places outside the radius, and the exact filter removes them. Two properties make it work. Cells are hierarchical, so a coarse cell names its children and the covering can be computed once per coarse cell and cached. And rings are cheap to compute: H3's `gridDisk(cell, 2)` returns the 19 cells of a k-ring, and the same covering for neighbouring users is identical, which is what makes the cell cache effective — a coffee shop's street is searched by everyone standing in it.

The precision is chosen from the radius, not guessed. At resolution 8 a cell is about 0.53 km on an edge (roughly 0.92 km between cell centres), so a 1 km radius needs a k-ring of 2 to guarantee coverage of the furthest point of the circle (two rings reach about 1.5 km at the centre-to-centre distance). A 5 km radius uses resolution 7 (about 5 km² cells, roughly 2.4 km between cell centres, ring of 3) instead of 8, where it would need a ring of 6 and about 127 cell reads.

There is a second reason to cover coarsely and filter exactly: cells are not circles. A 1 km search in a 19-cell covering fetches about 14 km² of land to answer a 3.14 km² circle, so roughly 4.5× the area, and the distance filter throws that away. That overfetch is the price of not doing a 14,000-point scan; it is bounded and cheap arithmetic.

### 2. Dense cells and the split threshold

Fixed cells assume uniform density, and reality is not uniform. A mall, a food court, or a stadium can hold thousands of places inside one 0.74 km² cell. A user there reads 2,000 candidates while a suburban user reads 20, and the cost of a search varies by 100× with nothing in the query changing.

The fix is to let the index adapt locally. During the nightly build, any cell whose list exceeds a threshold (say **1,000 places**) is split into its H3 children or a quadtree sub-grid, and the parent's list stores child references instead of places. A split happens only on a re-build, so the serving path never mutates a list. At search time, if the covering lands on a split cell, the read descends one level and filters the denser list.

The alternative — capping each cell's list at the top 1,000 by score — looks simpler but loses places: a low-rated restaurant in a crowded cell becomes unsearchable even when the user is standing in front of it. Splitting costs an extra level of reads only where density demands it.

### 3. Freshness: batch index plus live overlay

A nightly rebuild gives a cheap, immutable index, but a business that moves during the day must not be invisible until 2 a.m. The overlay solves this with the same version number in both places.

On a write, the row is updated and an entry is written to `overlay[new_cell]` and a tombstone to `overlay[old_cell]`, inside one transaction. On a read, after loading a cell's batch list, the service applies that cell's overlay: tombstones remove ids, overlay entries replace batch entries with the same id, and new ids are appended. Because every entry carries `version`, merging is a max-by-version, so a stale overlay record can never overwrite a newer batch record.

The overlay is deliberately small — the last hour or two of edits — and is compacted into the batch index by the nightly rebuild, at which point it is cleared. Overlay entries are cached the same way as cell lists, with a short TTL of about 30 seconds, so a burst of edits to one busy cell does not turn the overlay into a hot key.

This is the same shape as a log-structured index's memtable and SSTables: small hot writes on top, big immutable runs underneath. [Storage engines](/modules/storage-engines) covers the general pattern; here it is applied to a list per cell rather than a key range.

## Bottlenecks and scaling

- **Hot cells.** A stadium on match day, or Times Square on New Year's Eve, sends every user in the area to the same handful of cells. The covering is a hot key problem, so solve it as one: keep the cell list in each search node's local memory, replicate the hottest cells across nodes instead of pinning them to one, and shard the search fleet by region so a Manhattan spike does not consume capacity in the rest of the world. [Consistent hashing](/modules/consistent-hashing) is what keeps a cell-to-node map stable as the fleet grows.
- **Covering reads and tail latency.** Nineteen cell reads happen in parallel, so the response waits for the slowest. At the 99th percentile one cache node is usually slow, which makes tails worse than the mean suggests; use <Term id="hedged-requests">hedged requests</Term> for the slowest cell and return partial results rather than failing when a cell times out, because a map with 18 of 19 cells is still useful.
- **Index rebuild cost.** A full rebuild of 100,000 cells from 200 million rows is a batch job. Run it partitioned by coarse cell (a handful of coarse prefixes per worker), write snapshots to object storage, and swap a version pointer when the whole set is written, so readers never see a half-built index. Incremental rebuilds for the cells that changed are enough on most nights.
- **Document hydration.** 140,000 document reads a second at peak is fine for a cache with a 95% <Term id="hit-ratio">hit ratio</Term> but would be 7,000 database reads a second on a miss-heavy day. Cache the hydrated card JSON, not the row, so the ranking step reads nothing extra.
- **Storage growth.** 200 GB of places is nothing, but the cell lists and their replicas multiply it. Keep the list entries compact (id, coordinates, score) and put the text fields only in the document store, so doubling the list count for a lower-latency covering does not double the memory.
- **Geographic balance.** People cluster, so sharding the index by cell id makes some shards far hotter than others. Partition by a coarse cell prefix with many fine cells per shard, and let the hot shards carry replicas. The worst case — the densest city in the world — sets the replica count.

## Trade-offs

| | Cell lists in a KV store | PostGIS / Elasticsearch | Redis GEO |
| --- | --- | --- | --- |
| Query shape | Read a few lists, filter | `ST_DWithin` / `geo_distance` | `GEOSEARCH` per key |
| Ranking | Full control, score stored | Needs a second pass | Distance only |
| Freshness | Overlay plus nightly build | Immediate | Immediate |
| Scale | Sharded by cell, cached | Vertical, then replicas | One node per key |
| Effort | Build and maintain the index | Little | Little |

- **Do not build this if the directory is small.** Under a few million places, PostGIS with a GiST index or Elasticsearch's `geo_point` answers the same query in milliseconds, with no custom index to keep fresh. The custom design earns its complexity at hundreds of millions of places and tens of thousands of searches a second. <Src id="postgis" />
- **Cells versus R-trees.** Cells are cheap to shard and cache because every lookup is one key. R-trees handle arbitrary shapes (delivery zones, polygons) better and come with the database. Use R-trees when regions, not points, are the query.
- **H3 versus geohash.** H3's hexagons make rings and neighbour expansion uniform, which suits "expand until you find enough". Geohash prefixes are simple strings that fit any B-tree and are still the default in smaller systems. <Src id="wiki-geohash" /> <Src id="h3" />

## Interview tips

- Say why a `(lat, lng)` index fails before proposing anything, then introduce the cell id as the fix.
- Do the covering arithmetic out loud: radius, cell size, rings, cell count.
- Name the two-step pattern — cells for candidates, exact distance for the answer — and say the covering is a superset.
- Bring up density (the split threshold) and freshness (the overlay) yourself; those are where real systems differ from whiteboards.
- Keep ranking and distance separate: distance is a filter, ranking is a score.

**Common mistakes:**

- Searching only the user's own cell, which misses every place across a boundary.
- Returning cell members without a distance filter, so users see places outside the radius at the corners.
- Fetching full documents for all 1,400 candidates instead of the top 40 after ranking.
- Swapping latitude and longitude, which every geo library takes as longitude first.
- Treating a radius as a rectangle. A bounding box overfetches at the corners unless a circle test follows.

## Common follow-up questions

### How do you handle a place that spans an area rather than a point?

Index the place once per cell its area covers, using an H3 polyfill of the polygon, and dedupe by place id when the covering returns it more than once. The document keeps the polygon, and the distance returned is the distance to the nearest edge, not to the centroid. Uses include delivery zones, malls, and parks.

### What if the user is a driver moving every few seconds?

Separate the two workloads. Place data is static and served from cell lists. Driver locations are high-write and low-history: keep only the current cell per driver in an in-memory geo store, such as Redis with `GEOADD`, updated every few seconds and sharded by region. Match riders against the driver cells 1 to 3 rings out, and send history to an append-only store off the hot path. See [Real-time](/modules/real-time) for the connection side.

### How would you include travel time instead of straight-line distance?

Precompute isochrone polygons (points reachable within 5, 10, and 15 minutes) per road-network node at build time, or store a small road graph and run a bounded shortest-path search at request time. The bounded search on a few thousand edges is tens of milliseconds, which is affordable for a top-20 list but not for 1,400 candidates, so apply it after the distance filter as part of ranking.

### How do you keep results stable while the user drags the map?

Snapshot the covering per request but reuse the cell cache, so a drag of 200 m mostly hits the same 19 cells. Debounce keystrokes to about 150 ms, cancel in-flight requests for stale coordinates, and serve results from the client's previous response while the new one loads. The backend sees a burst of overlapping searches; caching makes each one cheap.

### How does the system survive losing a region?

Each region runs its own cell index and document replicas for its own geography, so a lost region loses only local search. Rebuild a region's index from the replicated place tables (which are small at 200 GB) in hours rather than restoring index snapshots. Reads in the lost region fall back to the nearest region's covering at higher latency, the [multi-region and disaster recovery](/modules/multi-region-and-disaster-recovery) problem with a small, rebuildable dataset.

## Go deeper

- [System Design Primer, Proximity service](https://github.com/donnemartin/system-design-primer/blob/master/solutions/system_design/proximity_search/README.md): the primer's version of this problem with its own cells, quadtrees, and estimates.
- [Uber Engineering, H3](https://www.uber.com/blog/h3/): why Uber chose hexagons and how rings and polyfills behave, including the resolution table.
- [Elasticsearch docs, geo-distance query](https://www.elastic.co/guide/en/elasticsearch/reference/current/query-dsl-geo-distance-query.html): the off-the-shelf query shape, with `distance_type` and `plane` options that trade accuracy for speed.
- [PostGIS manual, Spatial relationships](https://postgis.net/docs/ST_DWithin.html): `ST_DWithin` and the `<->` operator, the two calls that make the database-based design work.
- [Redis docs, GEOSEARCH](https://redis.io/docs/latest/commands/geosearch/): radius and box search on a geo sorted set, including the coordinate limits and ordering options.

---
slug: nearby-places
title: Design a nearby places service
section: case-studies
upgraded: true
socratic: true
readFirst:
  - geospatial-indexing
  - where-to-cache
  - replication
sources:
  - id: wiki-lbs
    title: Wikipedia, Location-based service
    url: https://en.wikipedia.org/wiki/Location-based_service
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-geohash
    title: Wikipedia, Geohash
    url: https://en.wikipedia.org/wiki/Geohash
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-quadtree
    title: Wikipedia, Quadtree
    url: https://en.wikipedia.org/wiki/Quadtree
    license: CC BY-SA 4.0
    use: reworded
  - id: primer-cache
    title: The System Design Primer, Cache
    url: https://github.com/donnemartin/system-design-primer#cache
    license: CC BY 4.0
    use: reworded
  - id: primer-replication
    title: The System Design Primer, Master-slave replication
    url: https://github.com/donnemartin/system-design-primer#master-slave-replication
    license: CC BY 4.0
    use: reworded
quiz:
  - prompt: What dominates the load on a nearby places service?
    options:
      - Read-heavy searches; business edits are rare
      - Write-heavy check-ins that change every row
      - Equal reads and writes from business owners
      - Long-running batch jobs over every place
    correct: 0
    explanation: Millions of searches a day against a list of businesses that changes slowly.
  - prompt: Why can the geo index be held in memory on every search server?
    options:
      - 200 million places at about 32 bytes is only a few GB
      - Search servers have unlimited memory by design
      - The index is rebuilt for every single request
      - Only the places in one city are ever indexed
    correct: 0
    explanation: 200,000,000 × 32 bytes ≈ 6.4 GB, which fits comfortably in one server's RAM.
  - prompt: Why is caching search results by exact latitude and longitude a poor idea?
    options:
      - Almost no two users share exact coordinates, so hits are rare
      - Caches cannot store keys that contain decimal numbers
      - Results for one position change every few seconds
      - It leaks the business owners' home addresses
    correct: 0
    explanation: Cache by geohash cell instead, so everyone in the same cell shares an entry.
  - prompt: A user in the countryside gets 2 results within 1 km. What should the service do?
    options:
      - Widen the search ring by ring until enough results appear
      - Return the 2 results and stop searching there
      - Switch the whole system to a different geo index
      - Ask the user to move closer to a city first
    correct: 0
    explanation: Expanding to neighbouring cells or a larger radius fills sparse areas.
  - prompt: How do new businesses usually reach the search index?
    options:
      - In near-real time or on a schedule, since edits are rare
      - Synchronously, inside every single search request
      - By rebuilding the whole index for each edit
      - They never do; the index is built only once
    correct: 0
    explanation: A business added a few minutes late is acceptable, so updates can be batched or streamed.
  - prompt: Why split the location search service from the business details service?
    options:
      - Their load and data shapes differ, so they scale separately
      - Each service must be written in a different language
      - The business service cannot be read by the web tier
      - Splitting them removes the need for any database
    correct: 0
    explanation: Search is a read-only, in-memory, CPU-light lookup; details are rows in a database behind a cache.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import NearbySearchFlow from '#lib/diagrams/NearbySearchFlow.svelte';
</script>

A nearby places service answers "what restaurants, petrol stations or hotels are near me?", the core of apps like Yelp or the search box in a map. This walk-through follows the steps from [How to approach a design interview](/modules/approach-a-design-interview) and applies the indexes from [Geospatial indexing](/modules/geospatial-indexing) rather than re-teaching them.

## What it is

A **location-based service** uses the user's position to choose what to show. <Src id="wiki-lbs" /> Here the job is narrow: given a latitude, longitude and radius, return the best businesses nearby, then show details for the one the user taps.

What makes it interesting is the shape of the load. Searches are constant and latency-sensitive; the list of businesses barely changes. That lopsidedness drives almost every decision: hold the index in memory, replicate it freely, cache aggressively, and let edits arrive a little late.

## Requirements

**Step 1, pin down scope.** Ask, then state what you assume.

Functional requirements:

- Search for businesses within a radius (0.5, 1, 2, 5 or 20 km) of a position, optionally filtered by category.
- Return results ranked by a mix of distance and rating, a page at a time.
- Show a business's details: name, address, hours, photos, rating.
- Business owners add, update or remove a business. Changes need not appear instantly; within minutes or by the next day is fine.

Non-functional requirements:

- **Low latency:** searches return in under about 200 ms.
- **High availability:** search must keep working through server and zone failures.
- **Read-heavy scale:** 100 million daily active users.
- **Privacy:** user locations are used per request and not stored with identity longer than needed.

Out of scope: reviews and photos uploads, maps and routing, and moving objects such as drivers (see the follow-ups).

## Capacity estimates

See [Back-of-the-envelope numbers](/modules/back-of-the-envelope) for the method.

- **Search rate.** 100 million users × 5 searches a day = 500 million searches a day.

<Checkpoint
	prompt="About how many searches per second is 500 million a day, on average?"
	answer={5800}
	unit="searches/s"
	tolerance={0.05}
	nudge="Divide 500,000,000 by the 86,400 seconds in a day."
	explanation="500,000,000 ÷ 86,400 ≈ 5,800 searches per second, with peaks of perhaps 5× around lunch and dinner."
/>

- **Peak.** Meal times concentrate traffic; plan for about 5× the average, so roughly **29,000 searches per second**.
- **Businesses.** 200 million worldwide. At about 1 KB of core details each, the business table is **200 GB**, before photos and reviews.
- **Geo index.** Each entry needs a business ID (8 bytes), latitude and longitude (16 bytes) and a cell ID (8 bytes): 32 bytes. 200 million × 32 bytes = **6.4 GB**. That fits in memory on one server, so every search server can hold a full copy.
- **Writes.** Owners edit perhaps 1% of businesses a week: 2 million edits a week, about **3 a second**. Negligible next to searches.

The numbers say: reads outnumber writes by thousands to one, and the index is small. Both facts point to replicated, in-memory search.

## API

A REST API with two read endpoints and owner write endpoints. See [API design](/modules/api-design).

**Search nearby**

```http
GET /v1/search/nearby?lat=37.776&lng=-122.417&radius=2000&category=cafe&limit=20

200 OK
{ "businesses": [
    { "id": "b_8f3a", "name": "Blue Door Café", "distance_m": 140,
      "rating": 4.6, "lat": 37.7771, "lng": -122.4162 } ],
  "next_cursor": "c_2" }
```

The response carries just enough to draw a list and pins. `next_cursor` fetches the next page without repeating the geo query.

**Business details**

```http
GET /v1/businesses/:id
```

Returns the full record. This is a different access pattern (one key, rich data) and is served by a different service.

**Owner endpoints**

```http
POST   /v1/businesses
PUT    /v1/businesses/:id
DELETE /v1/businesses/:id
```

These are authenticated, rate-limited and rare.

## Data model

Two stores, each shaped for its access pattern:

```sql
CREATE TABLE businesses (
  id          BIGINT PRIMARY KEY,
  name        TEXT NOT NULL,
  category    TEXT NOT NULL,
  lat         DOUBLE PRECISION NOT NULL,
  lng         DOUBLE PRECISION NOT NULL,
  address     TEXT,
  rating      REAL,
  updated_at  TIMESTAMP NOT NULL
);

CREATE TABLE geo_index (
  geohash      CHAR(6) NOT NULL,
  business_id  BIGINT NOT NULL,
  PRIMARY KEY (geohash, business_id)
);
```

`businesses` is the source of truth, in a relational database with read replicas. <Src id="primer-replication" /> `geo_index` maps a 6-character <Term id="geohash">geohash</Term> cell to the businesses inside it, so "all businesses in cell `9q8yyk`" is a primary-key range scan. <Src id="wiki-geohash" /> Search servers load it, plus each business's coordinates, category and rating, into memory at start-up.

## High-level design

**Step 2, draw the boxes.** A load balancer in front of two stateless services:

- The **location search service** holds the in-memory geo index. It turns a position and radius into cells, collects candidate IDs, filters by exact distance and category, ranks, and returns a page.
- The **business service** serves details by ID from a cache in front of the database, and handles owner writes.

<NearbySearchFlow />

**Step 3, the search path:**

1. The client sends position, radius and category.
2. The search service picks a geohash precision for the radius and computes the user's cell plus neighbours.
3. It reads the business IDs in those cells from its in-memory index.
4. It computes exact distance to each candidate, drops those outside the radius or category, and ranks by distance and rating.
5. It returns the first page; the client fetches details for tapped businesses from the business service.

**The write path.** An owner's edit updates the `businesses` table, and a change event goes onto a queue. Search servers consume the events and update their in-memory index, or they pick up a fresh snapshot on a schedule. Either way, searches never wait on writes.

## How it works

The design leans on three ideas from earlier modules. The geo index comes from [Geospatial indexing](/modules/geospatial-indexing): cells, neighbours, then an exact distance filter. Read scaling comes from [replication](/modules/replication): every search server is a full replica of a small index, so adding servers adds capacity linearly. And latency comes from [caching](/modules/where-to-cache): popular cells and popular businesses are served from memory. <Src id="primer-cache" />

Search servers are stateless with respect to users: any server can answer any query, so the load balancer can spread traffic freely and a failed server is simply removed. They are stateful only in the sense that each holds a copy of the index, which it can rebuild from the database.

## Deep dives

### 1. Geohash table or in-memory quadtree?

Both work; the difference is operational.

- **Geohash table.** The `geo_index` table lives in the database, and search servers either query it directly or cache it. Updates are simple row inserts and deletes. Cells are fixed-size, so a dense downtown cell may hold thousands of businesses while a rural one holds none.
- **In-memory <Term id="quadtree">quadtree</Term>.** Each search server builds a quadtree from the business table at start-up, splitting cells until each holds at most about 100 businesses. <Src id="wiki-quadtree" /> Queries read a similar amount everywhere. The cost is start-up: building a tree from 200 million rows takes minutes, so servers must come up gradually, never all at once, and a deploy has to roll through the fleet a few servers at a time.

A common answer: geohash for simplicity unless the interviewer pushes on dense areas, then quadtree with gradual rebuilds.

### 2. Choosing precision and filling sparse areas

Pick the geohash precision whose cell size is near the radius: for a 0.5 km search, 6-character cells (about 1.2 km × 0.6 km); for 2 km, 5-character cells (about 4.9 km); for 20 km, 4-character cells (about 39 km × 20 km). Query the cell and its 8 neighbours, as [Geospatial indexing](/modules/geospatial-indexing) explains.

In the countryside a 1 km search may find nothing. If the candidates after filtering fall below the page size, widen: add the next ring of cells, or drop to a coarser precision, and repeat until there are enough results or a maximum radius is reached. Tell the user the radius was widened.

### 3. Ranking and pagination

Distance alone is a poor ranking: the closest café might be rated 2 stars. Score each candidate with something like `score = rating_weight × rating − distance_weight × distance`, plus boosts for open-now or relevance to the query. Because ranking happens on a small candidate set in memory, it costs little.

Pagination should not rerun the geo query with a shifted offset, because candidates can change between pages. Instead, keep the ranked candidate IDs for a few minutes under a cursor (in the search server's memory or a shared cache) and return slices of it.

<SocraticStep
	label="Predict the hit ratio"
	prompt="To save work, a team caches search results keyed by the exact `lat,lng,radius` in each request. Traffic is high, but the cache hit ratio stays near 0%. Why?"
	options={[
		'Almost no two requests share exact coordinates, so keys rarely repeat',
		'The cache evicts entries too quickly because they are too large',
		'Search results cannot be cached, since ratings change every second'
	]}
	correct={0}
	nudge="Two people on the same street send positions that differ in the fifth decimal place. Do their keys match?"
	devilsAdvocate={{
		prompt: 'So should search results not be cached at all?',
		options: [
			'Cache per cell, then filter by each exact position',
			'Never cache; every search must run from scratch'
		],
		correct: 0,
		note: 'Key the cache by geohash cell, radius bucket and category. Everyone in the cell shares the entry, and the cheap exact-distance filter runs per request.'
	}}
>

GPS positions are effectively unique. Round them to a cell first: cache the candidate list for `cell + category`, which many users share, and run the exact distance filter and ranking per request. That turns a useless cache into one with a high <Term id="hit-ratio">hit ratio</Term>, especially in busy downtown cells.

</SocraticStep>

### 4. Keeping the index fresh

Owners expect edits to show up "soon", not instantly. Two common approaches:

- **Streamed updates.** Each write emits an event; search servers apply it to their in-memory index within seconds. Fresh, but every server must process every event, and a server that misses events drifts.
- **Snapshots.** A nightly or hourly job builds the index from the database and publishes it; servers load the new snapshot one by one. Simple and self-healing, but staler.

Many systems combine them: periodic snapshots as the baseline, plus a stream of recent changes applied on top.

## Bottlenecks and scaling

- **Search capacity.** At 29,000 peak searches a second, if one server handles about 2,000 in-memory searches a second, you need about 15 servers per region, plus headroom across zones. Adding servers scales linearly because each holds a full index.
- **Business details.** Details are read far more than written, so put a cache in front of the database with business ID as key; popular businesses stay hot. Add read replicas for misses. <Src id="primer-cache" />
- **Hot cells.** Times Square or a stadium on game night concentrates queries on a few cells. The cell cache absorbs it, and because every search server holds the full index, there is no single shard to overload.
- **Database size.** 200 GB fits one primary with replicas. If it grows past a few terabytes with photos and reviews, shard by business ID; the geo index stays separate.
- **Multiple regions.** Deploy search servers near users in each region. Each region can hold the full index (6.4 GB is cheap to copy) or only its own part of the world, with a fallback for searches near region borders.
- **Failures.** Losing a search server costs only capacity. Losing the database stops edits but not searches, since servers keep their in-memory index.

## Trade-offs

- **In-memory index vs database queries:** memory gives fast searches and isolates search from the database, at the cost of rebuild time and every server needing the whole index.
- **Geohash vs quadtree:** geohash is simple and easy to update; a quadtree evens out dense and sparse areas but needs careful rebuilding.
- **Freshness vs simplicity:** streamed updates show edits in seconds; snapshots are simpler and self-healing but stale for hours.
- **Ranking quality vs cost:** richer ranking (personalisation, open-now, relevance) improves results but needs more data per candidate.
- **Full index per region vs regional slices:** full copies are simple and resilient; slices save memory but complicate border searches.

## Interview tips

- Lead with the read/write ratio and the 6.4 GB index; it justifies replicated in-memory search.
- Split the search service from the business service and say why.
- Reuse the geospatial index without re-deriving it: precision from radius, neighbours, exact filter.
- Cache by cell, not by exact position.
- Say how edits reach the index and how stale is acceptable.

**Common mistakes:**

- Querying the business table with a `lat`/`lng` range for every search.
- Caching results by exact coordinates.
- Rebuilding every search server's index at once during a deploy.
- Ranking by distance only.

## Common follow-up questions

### How would this change for moving objects like drivers?

<FollowUpProbe>

Drivers update their position every few seconds, so writes dominate instead of reads. Keep positions in an in-memory store keyed by cell (for example Redis GEO sets, sharded by region), update the cell only when a driver crosses a boundary, and expire drivers who stop reporting. Snapshots and nightly rebuilds no longer work; the index is live.

</FollowUpProbe>

### How do you protect user location privacy?

<FollowUpProbe>

Use the position only to answer the request. Do not log exact coordinates with user IDs; if analytics need location, round it to a coarse cell and aggregate. Use cell-keyed caches so no cache entry ties a person to a point, and keep any location history opt-in with a short retention period.

</FollowUpProbe>

### How would you add text search, like "vegan pizza near me"?

<FollowUpProbe>

Combine the geo filter with an inverted index. Either filter candidates from the geo index by matching their text fields, or use a search engine such as Elasticsearch that supports both text queries and geo-distance filters in one request. Rank by text relevance, distance and rating together.

</FollowUpProbe>

### What happens when a search server restarts?

<FollowUpProbe>

It is removed from the load balancer, loads the latest index snapshot (or rebuilds from the database), applies the change stream since that snapshot, and only then passes its readiness check and takes traffic. Because other servers hold full copies, users see no gap as long as servers restart a few at a time.

</FollowUpProbe>

## Go deeper

- [Redis documentation, Geospatial](https://redis.io/docs/latest/develop/data-types/geospatial/): geohash-based sets for nearby searches.
- [Elasticsearch reference, Geo-distance query](https://www.elastic.co/guide/en/elasticsearch/reference/current/query-dsl-geo-distance-query.html): combining text and distance in one query.
- [H3 documentation, Introduction](https://h3geo.org/docs/): hexagonal cells for location services at Uber.
- [Wikipedia, Location-based service](https://en.wikipedia.org/wiki/Location-based_service): uses, privacy and history.

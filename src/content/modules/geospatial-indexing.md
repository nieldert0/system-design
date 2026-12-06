---
slug: geospatial-indexing
title: Geospatial indexing
section: databases
upgraded: true
socratic: true
readFirst:
  - indexes-and-sql-tuning
  - search-and-inverted-indexes
sources:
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
  - id: wiki-rtree
    title: Wikipedia, R-tree
    url: https://en.wikipedia.org/wiki/R-tree
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-sfc
    title: Wikipedia, Space-filling curve
    url: https://en.wikipedia.org/wiki/Space-filling_curve
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-haversine
    title: Wikipedia, Haversine formula
    url: https://en.wikipedia.org/wiki/Haversine_formula
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-dggs
    title: Wikipedia, Discrete global grid
    url: https://en.wikipedia.org/wiki/Discrete_global_grid
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: Why is a normal index on latitude a poor fit for "places within 2 km"?
    options:
      - It finds a latitude band, then must filter its whole width
      - Database indexes cannot store decimal numbers at all
      - Latitude values change too often to be indexed well
      - It only works for places in the northern hemisphere
    correct: 0
    explanation: A one-dimensional index narrows one axis; every place in the band, around the whole globe, still has to be checked.
  - prompt: What does a shared geohash prefix tell you?
    options:
      - Both points lie inside the same grid cell
      - Both points are within exactly 1 km of each other
      - Both points belong to the same country
      - Both points were added at the same time
    correct: 0
    explanation: Each extra character narrows the cell, so a longer shared prefix means a smaller shared cell.
  - prompt: Why does a geohash proximity search also query the 8 neighbouring cells?
    options:
      - A nearby point can sit just across a cell edge
      - Each cell holds only one ninth of its own points
      - Neighbouring cells are cached so they are free
      - The geohash standard requires exactly nine cells
    correct: 0
    explanation: Two points metres apart can have different prefixes when a cell boundary runs between them.
  - prompt: What is a quadtree's main advantage over a fixed grid?
    options:
      - Cells split where points are dense, so each stays small
      - It needs no memory because it lives on disk only
      - It gives every point a unique short text code
      - It never has to be rebuilt as places change
    correct: 0
    explanation: A dense city block splits into small cells while an empty desert stays one big cell.
  - prompt: Why do H3 indexes use hexagons?
    options:
      - All six neighbours are the same distance from the centre
      - Hexagons tile the sphere with no special cases at all
      - Hexagons use less storage than squares per cell
      - Only hexagons can be stored in a relational table
    correct: 0
    explanation: Squares have edge and corner neighbours at different distances; hexagons do not, which simplifies radius and movement analysis.
  - prompt: After the index returns candidate places, what is the last step?
    options:
      - Compute exact distances and drop those outside the radius
      - Return every candidate, since the cells match the radius
      - Sort candidates by name before sending them back
      - Query the index again at a coarser precision
    correct: 0
    explanation: Cells only approximate the circle, so an exact distance check filters the candidates.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import GeoProximityFlow from '#lib/diagrams/GeoProximityFlow.svelte';
</script>

"Find restaurants within 2 km", "match a rider with the nearest driver", "which delivery zone is this address in": these are proximity queries, and an ordinary database index cannot answer them efficiently. Geospatial indexes turn two-dimensional positions into something an index can search, and the choice between them shapes how a location service scales.

## What it is

A **geospatial index** organises points (or shapes) by where they are, so a query for "everything near here" reads only a small part of the data. Most of them work the same way: divide the world into cells, give each cell an ID, and index places by the cell they fall in. A proximity query then becomes "look up a few cells, then check exact distances".

The main families you will meet:

- **<Term id="geohash">Geohash</Term>**: a fixed grid encoded as a short string, searchable with an ordinary index. <Src id="wiki-geohash" />
- **<Term id="quadtree">Quadtree</Term>**: a tree that splits busy cells into four, so cell size follows density. <Src id="wiki-quadtree" />
- **S2 and H3**: global grid systems from Google and Uber that map the sphere into hierarchical cells with 64-bit IDs. <Src id="wiki-dggs" />
- **R-tree**: a tree of bounding boxes, used by PostGIS and many databases for shapes as well as points. <Src id="wiki-rtree" />

## How it works

### Why a normal index is not enough

Suppose places have `lat` and `lng` columns with a B-tree index on each. "Within 2 km of here" becomes a bounding box: `lat BETWEEN a AND b AND lng BETWEEN c AND d`. The database can use one index to find the latitude band, but that band wraps around the entire planet; every place in it must then be checked for longitude. A composite index on `(lat, lng)` does not help much either, because rows are sorted by latitude first. In a dense dataset most of the work is wasted.

The fix is to map the two dimensions onto one in a way that keeps nearby points close together in the index. That mapping is a **space-filling curve**, and geohash, S2 and many database indexes are built on one. <Src id="wiki-sfc" />

### Geohash: a grid you can search by prefix

A geohash splits the world in half by longitude, then by latitude, then by longitude again, and so on, writing a 0 or 1 for each choice. The bits are encoded in base32, so every 5 bits become one character. <Src id="wiki-geohash" />

- Each extra character makes the cell 32 times smaller in area.
- A 5-character geohash is a cell of about 4.9 km × 4.9 km at the equator; 6 characters is about 1.2 km × 0.6 km.
- Points in the same cell share a prefix, so "all places in cell `9q8yy`" is a prefix (range) query on an ordinary string index.

The catch is the edges. Two cafés across a street can sit in different cells with very different prefixes, especially on a major boundary. So a proximity search computes the user's cell **and its 8 neighbours**, queries all 9, and filters by exact distance. Cells also narrow towards the poles, because lines of longitude converge, so a fixed precision covers less ground east-to-west as latitude rises.

<GeoProximityFlow />

### Quadtrees: cells that follow density

A **quadtree** starts with one cell for the whole map. When a cell holds more than a limit (say 100 places), it splits into four quadrants, and so on recursively. <Src id="wiki-quadtree" /> Manhattan ends up as thousands of tiny cells; the Sahara stays one large cell. Every leaf holds a similar number of places, so a query reads about the same amount of data wherever it lands.

To search, descend from the root to the leaf containing the user, and widen to neighbouring leaves until enough results are found or the radius is covered. Quadtrees usually live in memory and are rebuilt or updated as places change; they suit read-heavy data that changes slowly, such as business listings.

### S2, H3 and R-trees

**S2** (Google) projects the sphere onto the six faces of a cube and orders each face's cells along a Hilbert curve, giving every cell at every level a 64-bit ID. Nearby cells usually have nearby IDs, and a region can be covered by a small set of cells of mixed sizes. It handles poles and the antimeridian without the distortions of a flat grid. <Src id="wiki-sfc" />

**H3** (Uber) tiles the world with hexagons at 16 resolutions. Every hexagon's six neighbours are the same distance away, which makes "expand by one ring" and movement analysis simple; Uber uses it to aggregate supply and demand by area. <Src id="wiki-dggs" />

An **R-tree** groups nearby objects into bounding rectangles, and those into larger ones, like a B-tree for boxes. It indexes shapes (delivery zones, building outlines) as well as points, and is what PostGIS uses through its GiST indexes. <Src id="wiki-rtree" />

### The query: candidates, then exact distance

Every scheme ends the same way. Cells only approximate a circle, so the index returns **candidates**, and the service computes the real distance to each with the **haversine formula** (the great-circle distance on a sphere) and drops those outside the radius. <Src id="wiki-haversine" /> Then it sorts by distance, or by a score that mixes distance with rating, and returns the top results.

<SocraticStep
	label="Predict the miss"
	prompt="A service finds nearby cafés by querying only the user's own 6-character geohash cell. A user stands 20 metres from a café, but the café never shows up. Why?"
	options={[
		'The café is just across a cell edge, so it has a different geohash',
		'Geohash cannot represent places closer than 100 metres apart',
		'The café was indexed with a 5-character geohash by mistake'
	]}
	correct={0}
	nudge="Two points can be very close and still fall into different cells. What lies between them?"
	devilsAdvocate={{
		prompt: 'So why not just use bigger cells so edges matter less?',
		options: [
			'Edges still exist, and bigger cells return far more candidates',
			'Bigger cells have no edges, so the problem goes away'
		],
		correct: 0,
		note: 'Any grid has edges somewhere. Querying the 8 neighbours fixes the miss; choosing the cell size controls how many extra candidates you filter.'
	}}
>

Cell boundaries do not care how close two points are. Querying the user's cell plus its 8 neighbours guarantees that anything within one cell's width is found, wherever the user stands inside their cell.

</SocraticStep>

## Worked example

A city has about 100 places per km². A user wants everything within 2 km. Use 1 degree of latitude ≈ 111 km to sanity-check distances.

**The true answer.** A 2 km circle covers π × 2² ≈ **12.6 km²**, so about 1,260 places really qualify.

**Option A: 5-character geohash, 9 cells.** Each cell is about 4.9 km wide, so the 3 × 3 block is about 14.7 km × 14.7 km. That fully covers the 2 km circle wherever the user stands.

<Checkpoint
	prompt="About how many candidate places does the 14.7 km × 14.7 km block return at 100 places per km²?"
	answer={21600}
	unit="places"
	tolerance={0.05}
	nudge="Area of the block in km² (14.7 × 14.7), times 100 places per km²."
	explanation="14.7 × 14.7 ≈ 216 km², × 100 ≈ 21,600 candidates, of which only about 1,260 are within 2 km."
/>

So about 94% of the candidates are thrown away by the distance filter. That is a lot of rows to read and compute for every search.

**Option B: 6-character geohash, more cells.** Cells are about 1.2 km east-west and 0.6 km north-south. To reach 2 km in every direction you need 2 cells either side east-west (5 columns, about 6.0 km) and 4 cells either side north-south (9 rows, about 5.5 km). That is 45 cells covering about 33 km², or **3,300 candidates**, a sixth of option A.

The trade: option B issues 45 prefix lookups instead of 9, but reads far fewer rows. Most systems choose a precision whose cell size is close to the search radius, then pick the neighbours that touch the circle. Quadtrees and S2 coverings do this automatically: they pick cells of mixed sizes that hug the circle.

## In the real world

- **Redis** stores locations in a sorted set using a 52-bit geohash as the score; `GEOADD` and `GEOSEARCH` find members within a radius by scanning a few score ranges, then filtering by distance.
- **PostGIS** adds geometry types to PostgreSQL and indexes them with R-tree-style GiST indexes; `ST_DWithin` uses the index to find candidates and then checks exact distance. <Src id="wiki-rtree" />
- **Elasticsearch and Lucene** index `geo_point` fields with a block KD-tree, a different space-partitioning tree, and support distance and bounding-box queries.
- **Uber's H3** aggregates trips, surge pricing and supply by hexagon, and is open source; **Google's S2** underpins location features in Google products and is used in databases such as CockroachDB. <Src id="wiki-dggs" />

## Trade-offs

- **Geohash** is simple and works in any database with a string index, but cells are fixed-size, distort towards the poles, and need neighbour lookups at edges.
- **Quadtrees** adapt to density, so every query reads a similar amount, but they usually live in memory and need rebuilding or careful updates as data changes.
- **S2 and H3** handle the whole sphere evenly and support mixed-size coverings, at the cost of a library and IDs that are less human-readable.
- **R-trees** index shapes, not just points, and are built into spatial databases, but updates under heavy write load are costlier than updating a single cell ID.
- **Cell size** trades the number of lookups against the number of wasted candidates; there is no one right size for every radius.

## Interview tips

- Start by saying why a B-tree on latitude and longitude is not enough, then name geohash or quadtree.
- Always mention edges: query the 8 neighbours, then filter by exact distance.
- Tie the cell size to the search radius and the density, and show the candidate count.
- Separate static data (places: quadtree or geohash in a database) from moving data (drivers: in-memory cells updated every few seconds).

**Common mistakes:**

- Querying only the user's own cell.
- Returning index candidates without an exact distance check.
- Using Euclidean distance on raw latitude and longitude degrees.
- Forgetting that one longitude degree shrinks towards the poles.

## Common follow-up questions

### How do you index things that move, like drivers?

<FollowUpProbe>

Keep their positions in memory, keyed by cell, and update every few seconds. A driver who moves to a new cell is removed from the old one and added to the new one; within a cell, only the coordinates change. Redis GEO sets or an in-memory grid sharded by region handle this well. Writing every update to a disk-based spatial index would be far too slow.

</FollowUpProbe>

### How do you find the k nearest places instead of everything in a radius?

<FollowUpProbe>

Start with a small radius and expand ring by ring (more neighbour cells, or more quadtree leaves) until at least k candidates are found, then sort by exact distance and keep k. Expand once more before stopping, because a closer place can sit in the next ring than the farthest of your k candidates.

</FollowUpProbe>

### How would you shard a geospatial index?

<FollowUpProbe>

Shard by cell prefix or cell ID so nearby places live together and most queries hit one shard. Dense cities create hot shards, so split hot regions further (as a quadtree would) or replicate them. A query near a shard boundary has to fan out to both shards, just like a query near a cell edge.

</FollowUpProbe>

### When would you pick H3 over geohash?

<FollowUpProbe>

When you analyse areas rather than just find points: aggregating demand by neighbourhood, smoothing over adjacent areas, or measuring movement between cells. Equal-distance neighbours make those calculations even, while geohash cells have corner neighbours farther away than edge neighbours and change shape with latitude.

</FollowUpProbe>

## Go deeper

- [Redis documentation, Geospatial](https://redis.io/docs/latest/develop/data-types/geospatial/): GEOADD, GEOSEARCH and how geohash scores work.
- [H3 documentation, Introduction](https://h3geo.org/docs/): hexagonal cells, resolutions and why Uber built it.
- [S2 Geometry, Overview](https://s2geometry.io/about/overview): cube faces, Hilbert curves and cell coverings.
- [PostGIS documentation, Spatial indexing](https://postgis.net/workshops/postgis-intro/indexing.html): how GiST indexes speed up spatial queries.

---
slug: twitter-timeline
title: Design the Twitter timeline and search
section: case-studies
upgraded: true
socratic: true
readFirst:
  - approach-a-design-interview
  - back-of-the-envelope
  - where-to-cache
  - queues-and-back-pressure
  - search-and-inverted-indexes
sources:
  - id: primer-twitter
    title: System Design Primer, Design the Twitter timeline and search
    url: https://github.com/donnemartin/system-design-primer/blob/master/solutions/system_design/twitter/README.md
    license: CC BY 4.0
    use: reworded
  - id: wiki-inverted-index
    title: Wikipedia, Inverted index
    url: https://en.wikipedia.org/wiki/Inverted_index
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-snowflake-id
    title: Wikipedia, Snowflake ID
    url: https://en.wikipedia.org/wiki/Snowflake_ID
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: What does fan-out on write do when a user posts?
    options:
      - Nothing until a follower reads
      - Pushes the tweet ID into every follower's precomputed timeline
      - Deletes old tweets
      - Sends the tweet only to the search index
    correct: 1
    explanation: The work is done at write time so reads are a single cache lookup.
  - prompt: Why is fan-out on write a problem for users with millions of followers?
    options:
      - One tweet turns into millions of timeline writes, which is slow and costly
      - Their tweets are too long
      - Caches cannot store their tweets
      - Search stops working
    correct: 0
    explanation: The common fix is a hybrid that merges celebrity tweets in at read time.
  - prompt: Why store tweet IDs, not full tweets, in each timeline?
    options:
      - IDs are encrypted
      - Full tweets are not allowed in a cache
      - It keeps each timeline small; the tweet itself is stored once and looked up by ID
      - IDs sort alphabetically
    correct: 2
    explanation: Copying the whole tweet to every follower would multiply storage and make edits or deletes hard to propagate.
  - prompt: How does search find tweets that contain a word?
    options:
      - Scanning every tweet in the database
      - Asking each follower
      - Reading the home timeline cache
      - An inverted index that maps each word to the tweets containing it
    correct: 3
    explanation: Queries hit the index shards in parallel, and the results are merged and ranked.
  - prompt: Which way is the timeline workload skewed?
    options:
      - Far more reads than writes
      - Far more writes than reads
      - Equal reads and writes
      - Only writes
    correct: 0
    explanation: The primer estimates hundreds of billions of timeline reads a month against hundreds of millions of tweets a day.
  - prompt: Why are time-sortable 64-bit Snowflake IDs useful for tweets?
    options:
      - They encrypt the tweet text automatically
      - They let timelines sort and paginate by ID without a separate timestamp index or central auto-increment lock
      - They prevent celebrities from posting
      - They fit inside a single byte
    correct: 1
    explanation: Embedding a millisecond timestamp in the high bits makes tweet IDs roughly chronological across distributed shards.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import TimelineFanoutFlow from '#lib/diagrams/TimelineFanoutFlow.svelte';
</script>

Users post short messages and read a home timeline assembled from everyone they follow, while also searching the global stream of tweets by keyword. The engineering challenge is not storing 280 characters of text — it is serving hundreds of thousands of personalized timeline reads per second at sub-second latency while handling extreme skew between an everyday account with 150 followers and a celebrity with 50 million. This walk-through follows the four-step structure from [How to approach a design interview](/modules/approach-a-design-interview).

## What it is

A social microblogging platform combines two distinct data-access patterns in one product: **personalized feed assembly** and **global real-time search**. <Src id="primer-twitter" />

When Alice opens her app, she expects to see the newest posts from the few hundred accounts she follows — her **home timeline** — within a couple of hundred milliseconds. If she taps Bob's profile, she sees Bob's **user timeline**: just the posts Bob authored. If she types `"world cup"` into the search bar, she expects matching tweets from anyone on the platform, including posts sent seconds ago.

Naively joining a `follows` table with a `tweets` table on every home-timeline refresh collapses at scale. A user following 500 accounts would force the database to gather and sort recent tweets from 500 authors on every page load, repeated tens of thousands of times per second. The entire design therefore revolves around where you pay the computational bill: at **write time** (precomputing timelines), at **read time** (merging on the fly), or through a **hybrid** that splits normal users from celebrities. <Src id="primer-twitter" />

## Requirements

**Step 1 is to pin down scope before drawing any boxes.** Clarify the core user actions, traffic assumptions, and acceptable compromises with your interviewer.

Functional requirements:

- **Post a tweet:** A user publishes a short text message (up to 280 characters), optionally with images or video links.
- **Follow / unfollow:** A user follows or unfollows another account, forming a directed social graph.
- **Home timeline:** A user reads a reverse-chronological feed of recent tweets from everyone they follow, with cursor-based pagination.
- **User timeline:** Anyone views the reverse-chronological list of tweets posted by a specific user.
- **Keyword search:** A user searches all public tweets containing one or more keywords or hashtags and receives ranked, recent matches. <Src id="primer-twitter" />

Non-functional requirements:

- **Low read latency:** Home timeline and search p99 latency should stay under 200–300 ms.
- **High availability over strong consistency:** The feed should keep serving during network partitions or replica lag. <Term id="eventual-consistency">Eventual consistency</Term> is acceptable — if a follower sees a new tweet 2–5 seconds after it is posted, nobody notices.
- **High read-to-write ratio:** Reads outnumber writes by roughly 20:1 to 100:1, so optimizing the read path is the primary goal.
- **Durability for posted tweets:** Once a `POST` succeeds, the tweet should not be lost.

Out of scope for the core 45-minute design: direct messages, ad auctioning, full ML engagement ranking (addressed in follow-ups), and video transcoding pipelines.

## Capacity estimates

Put numbers on the board early so every storage and caching decision is justified. See [Back-of-the-envelope numbers](/modules/back-of-the-envelope) for the rounding habits. Using the scale from the System Design Primer: 100 million daily active users (DAU), 500 million tweets posted per day, and 250 billion home-timeline reads per month. <Src id="primer-twitter" />

<Checkpoint
	prompt="Estimate first: if we keep the 800 most recent tweet IDs (8 bytes each) cached in RAM for each of 100 million daily active users, roughly how many GB of memory do the home-timeline ID lists alone require?"
	answer={640}
	unit="GB"
	tolerance={0.2}
	nudge="Multiply 800 IDs × 8 bytes = 6,400 bytes per active user. Now multiply 6,400 bytes by 100 million users."
	explanation="100M × 800 × 8 B = 640 billion bytes ≈ 640 GB. With Redis list overhead and replication, that is ~1.5–2 TB of cluster RAM — easily served by a few dozen memory-optimized nodes."
/>

- **Write QPS (tweets):** 500 million tweets/day ÷ 86,400 s/day ≈ **5,800 tweets/s** average. Assuming 3× peak during major live events, plan for **~17,500 tweets/s**.
- **Read QPS (home timelines):** 250 billion reads/month ÷ 2.6 million s/month ≈ **96,000 reads/s** average, and **~290,000 reads/s** at 3× peak. <Src id="primer-twitter" />
- **Read-to-write ratio:** ~96,000 / 5,800 ≈ **16.5:1** on average (and much higher if you count every scroll pagination request).
- **Tweet storage (text + metadata):** Each tweet row holds an 8-byte `tweet_id`, 8-byte `user_id`, up to 280 bytes of text (say ~200 bytes average), timestamp, reply/media pointers, and index overhead — roughly **500 bytes per tweet**.
  - Daily: 500M × 500 B = **250 GB/day**.
  - Yearly: 250 GB × 365 ≈ **91 TB/year**.
  - Over 5 years: **~450 TB** of structured tweet data — far beyond a single database machine, so [sharding](/modules/federation-sharding-denormalization) is mandatory from day one.
- **Media storage:** If 20% of tweets attach an image (~300 KB average) and 5% attach a short video (~2 MB average), media adds ~30 TB/day for images and ~50 TB/day for video (~80 TB/day). Media binaries never touch the tweet database; they live in <Term id="object-storage">object storage</Term> (such as S3) behind a <Term id="cdn">CDN</Term>.
- **Home timeline cache RAM:** 100M active users × 800 tweet IDs × 8 bytes = **640 GB** of raw IDs. Adding Redis data-structure overhead (~2×) and replicas brings the timeline cache fleet to roughly **2–3 TB of RAM** — around 25–40 nodes with 128 GB RAM each.
- **Fan-out write amplification:** If the average user has 200 followers, 5,800 tweets/s × 200 = **1.16 million timeline cache pushes per second** average (~3.5M/s at peak). That is well within a sharded Redis cluster, *until* a single celebrity with 50 million followers posts.

## API

Keep the API clean, stateless, and cursor-paginated so inserting new tweets at the top of a timeline never causes duplicate or skipped rows while a user scrolls. See [API design](/modules/api-design).

**Post a tweet**

```http
POST /api/v1/tweets
Authorization: Bearer token_value
Idempotency-Key: 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d
Content-Type: application/json

{
  "text": "Watching the final match live!",
  "media_ids": ["med_88412"]
}
```

```http
201 Created
{
  "tweet_id": "1789421004512346112",
  "user_id": "44102",
  "created_at": "2026-06-14T18:22:01Z"
}
```

Including an `Idempotency-Key` prevents flaky mobile retries from posting duplicate tweets.

**Read home timeline**

```http
GET /api/v1/timelines/home?limit=20&before_id=1789421004512346112
Authorization: Bearer token_value
```

```http
200 OK
{
  "tweets": [
    {
      "tweet_id": "1789420991100231680",
      "author": { "user_id": "9012", "handle": "alex", "avatar_url": "..." },
      "text": "What a goal.",
      "created_at": "2026-06-14T18:21:48Z",
      "like_count": 412
    }
  ],
  "next_cursor": "1789420810002114048"
}
```

Because tweet IDs are monotonically increasing with time, `before_id` works as a stable cursor without fragile SQL `OFFSET` scans.

**Read user timeline**

```http
GET /api/v1/timelines/user/9012?limit=20&before_id=1789420991100231680
```

**Follow or unfollow a user**

```http
POST /api/v1/users/9012/follow
DELETE /api/v1/users/9012/follow
```

**Search tweets**

```http
GET /api/v1/search?q=world+cup&sort=recent&limit=20&cursor=eyJ0cyI6MTc4OTQyMDgwMH0
```

## Data model

Different access patterns justify different storage engines rather than forcing everything into one database.

**1. Tweet store (sharded relational or wide-column store)**

```sql
CREATE TABLE tweets (
  tweet_id    BIGINT      PRIMARY KEY,   -- 64-bit Snowflake ID (time-sortable)
  user_id     BIGINT      NOT NULL,
  text        VARCHAR(280) NOT NULL,
  media_urls  JSONB,
  reply_to_id BIGINT,
  created_at  TIMESTAMP   NOT NULL,
  is_deleted  BOOLEAN     NOT NULL DEFAULT FALSE
);
CREATE INDEX idx_tweets_user_time ON tweets (user_id, tweet_id DESC);
```

- **Why a 64-bit Snowflake ID?** A Snowflake ID packs a 41-bit millisecond timestamp, a 10-bit worker ID, and a 12-bit sequence number into a single 64-bit integer. <Src id="wiki-snowflake-id" /> It is globally unique without a central auto-increment lock, and sorting by `tweet_id DESC` automatically sorts chronologically. See [Unique ID generation](/modules/unique-id-generation).
- **Sharding key:** Sharding `tweets` by `tweet_id` distributes writes evenly and avoids hot shards when a celebrity posts, whereas sharding by `user_id` makes a user's profile timeline a single-shard query. Most designs shard `tweets` by `tweet_id` (or hash of `tweet_id`) for uniform write distribution and maintain a lightweight per-user index or cache for user timelines.

**2. Social graph (`follows` table / graph store)**

```sql
CREATE TABLE follows (
  follower_id BIGINT    NOT NULL,
  followee_id BIGINT    NOT NULL,
  created_at  TIMESTAMP NOT NULL,
  PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX idx_follows_followee ON follows (followee_id, follower_id);
```

We query the social graph in two directions:
- **"Who follows author X?"** (used by the fan-out service on write) — served by `(followee_id, follower_id)`.
- **"Which celebrities does reader Y follow?"** (used by the timeline service on read) — served by `(follower_id, followee_id)` filtered to high-follower accounts, or a dedicated cached set `celebrities_followed:{user_id}`.

**3. Home timeline cache (Redis)**

Each active user has a bounded list or sorted set in Redis keyed by `home_timeline:{user_id}` storing up to ~800 entries of `(tweet_id, author_id)` — just 8–16 bytes each. Using a sorted set (`ZADD` with `tweet_id` as score, trimmed via `ZREMRANGEBYRANK`) guarantees deduplication and chronological ordering even if fan-out workers deliver messages slightly out of order.

**4. Search inverted index (Elasticsearch / custom Lucene-style cluster)**

An **inverted index** maps each normalized token (lowercased, stemmed word or `#hashtag`) to a posting list of matching `tweet_id` values sorted by recency or relevance score:

```text
"world" -> [1789421004512346112, 1789420991100231680, ...]
"cup"   -> [1789421004512346112, 1789419820014512128, ...]
```

Intersecting the posting lists for `"world"` and `"cup"` returns tweets containing both terms in milliseconds. <Src id="wiki-inverted-index" />

## High-level design

**Step 2, draw the boxes.** Separate the system into four cooperating pipelines behind an API gateway and <Term id="load-balancer">load balancer</Term>:

1. **Write & Tweet Service:** Validates new tweets, generates a Snowflake `tweet_id`, writes durably to the sharded Tweet Store, populates the Tweet Object Cache, and publishes a `TweetCreated` event to a <Term id="message-queue">message queue</Term> (such as Kafka).
2. **Fan-out Service:** Consumes `TweetCreated` events asynchronously, queries the Social Graph Service for the author's followers, and pushes the `tweet_id` into each active follower's `home_timeline:{user_id}` cache in Redis. <Src id="primer-twitter" />
3. **Timeline Read Service:** Fetches the reader's precomputed list of `tweet_id` values from the Timeline Cache, merges in recent tweets from any celebrities the reader follows, and batch-hydrates full tweet objects and author profiles from the Tweet/User Cache (falling back to the Tweet Store on misses).
4. **Search Indexing & Query Service:** Consumes the same `TweetCreated` stream, tokenizes the text, and writes into sharded inverted indexes; search queries scatter across shards, merge top-K results, and hydrate tweets. <Src id="primer-twitter" /> <Src id="wiki-inverted-index" />

<TimelineFanoutFlow />

Notice why the message queue sits between the Write API and the Fan-out and Search services: posting a tweet returns `201 Created` as soon as the Tweet Store write and queue publish succeed (~20–40 ms). The author never waits for thousands of follower timelines or search index shards to finish updating.

## How it works

**Step 3, trace each request end to end.**

### Posting a tweet (write path)

1. The client sends `POST /api/v1/tweets`. If media is attached, the client has already uploaded images directly to S3 via a pre-signed URL and passes only the `media_ids`.
2. The Write API checks rate limits and idempotency, mints a 64-bit Snowflake `tweet_id`, and writes the tweet once to the sharded Tweet Store.
3. The Write API writes the tweet object into the Tweet Cache (write-through for fresh tweets, which get the most reads) and publishes `{tweet_id, user_id, text, created_at}` to the `tweets.created` Kafka topic.
4. The Write API immediately returns `201 Created` to the author.
5. **Fan-out workers** read the event. If the author is a regular user (below the celebrity threshold, e.g., < 50,000 followers), the worker fetches the author's active follower list from the Social Graph Service and pipelines `ZADD` commands to push `tweet_id` into each follower's Redis timeline, trimming each list to the latest 800 IDs.
6. **Search indexers** independently consume the same Kafka topic, tokenize the text (lowercasing, removing stop words, extracting `#hashtags` and `@mentions`), and append `tweet_id` to the posting lists on the tweet's assigned search shard. <Src id="wiki-inverted-index" />

### Reading the home timeline (read path)

1. A follower sends `GET /api/v1/timelines/home?limit=20`.
2. The Timeline Service reads the top 20–40 `tweet_id` values from `home_timeline:{user_id}` in Redis — a single sub-millisecond lookup.
3. In parallel, it checks `celebrities_followed:{user_id}` (usually a small list of 5–20 celebrity IDs) and fetches each celebrity's most recent tweet IDs from their cached **user timeline** (`user_timeline:{celebrity_id}`).
4. The Timeline Service performs an in-memory k-way merge (by descending Snowflake `tweet_id`) of the precomputed list and the celebrity lists, taking the top 20 IDs.
5. It batch-fetches (`MGET`) the full tweet objects and author profiles from the Tweet/User Cache, falling back to the Tweet Store on misses (<Term id="cache-aside">cache-aside</Term>). Any tweets marked deleted or from muted/blocked authors are filtered out during hydration.
6. The assembled JSON payload is returned to the client in ~50–120 ms.

### Searching tweets (search path)

1. A user sends `GET /api/v1/search?q=world+cup`.
2. The Search Aggregator normalizes the query tokens (`["world", "cup"]`) and fans the query out in parallel (**scatter-gather**) to all active index shards.
3. Each shard looks up the posting lists for `"world"` and `"cup"` in its local inverted index, intersects them, scores the matches by recency and engagement signals, and returns its top 20 `(tweet_id, score)` pairs.
4. The Aggregator merges the per-shard top-20 lists into a global top 20, hydrates the tweet objects from the Tweet Cache, and returns the page. <Src id="primer-twitter" /> <Src id="wiki-inverted-index" />

## Deep dives

**Step 4, probe the hard design decisions.**

### 1. Hybrid fan-out and the celebrity problem

Pure **<Term id="fan-out-on-write">fan-out on write</Term>** (push) makes reads effortless, while pure **fan-out on read** (pull) makes writes effortless. Neither works cleanly across the entire follower distribution.

<SocraticStep
	label="Reason it out first"
	prompt="A pop star with 50 million followers posts a tweet. Under pure fan-out on write, what breaks first, and how does a hybrid architecture solve it without slowing down normal users?"
	options={[
		"One post generates 50 million cache writes, saturating the fan-out queue and causing minutes of delivery lag for everyone; the hybrid skips push for high-follower accounts and merges their recent tweets into followers' feeds at read time",
		"The 50 million followers cannot read from Redis because Redis only supports 1,000 keys per cluster",
		"Switching every user on the platform to pure fan-out on read is always faster because merging 500 timelines on every refresh is free"
	]}
	correct={0}
	nudge="Calculate the fan-out work: 1 tweet × 50,000,000 followers = 50M Redis writes. Even at 200,000 writes/s, how long does that single tweet clog the fan-out workers while normal users wait?"
	devilsAdvocate={{
		prompt: "Wait — if you pull celebrity tweets at read time, what happens when 10 million fans refresh their home timeline at the exact same second after a celebrity posts?",
		options: [
			"All 10 million reads hit the celebrity's cached user timeline, creating a hot key in Redis — solve it by replicating celebrity user timelines across multiple cache nodes or caching them briefly in local web-server memory",
			"You must query the primary SQL database 10 million times",
			"You disable the celebrity's account during peak traffic"
		],
		correct: 0,
		note: "Hybrid fan-out trades a massive write storm for a concentrated read hot key, which is much easier to absorb with read-side replication and short local in-process caches."
	}}
>

In the **hybrid model**, accounts are classified by follower count (for example, a threshold around 10,000–50,000 followers, or dynamically by active-follower count):

- **Regular accounts (< threshold):** Fan-out on write pushes their `tweet_id` into every active follower's cached home timeline. Since 99%+ of accounts fall here, almost all timeline assembly is still precomputed.
- **Celebrity accounts (≥ threshold):** No fan-out on write occurs. Their tweets are simply appended to their own cached `user_timeline:{celebrity_id}`. When a follower opens their home timeline, the Timeline Service fetches the follower's precomputed list plus the small set of celebrities they follow, and merges them in memory. <Src id="primer-twitter" />

To prevent a single celebrity's `user_timeline` key from melting one Redis shard when millions of fans refresh at once, replicate hot celebrity timelines across multiple read-cache nodes or keep a 1–2 second in-process cache on the stateless Timeline Service servers.

</SocraticStep>

### 2. Tweet IDs in cache, inactive users, and cache misses

Even with hybrid fan-out, caching timelines for hundreds of millions of registered accounts is expensive if you are careless about *what* you store and *who* gets a cache slot.

<SocraticStep
	label="Spot the memory trap"
	prompt="A junior engineer proposes storing full hydrated tweet JSON (~1 KB each) inside every follower's Redis home timeline for all 500 million registered accounts (including users who haven't logged in for a year). What are the two biggest failures with this design?"
	options={[
		"Memory explodes into hundreds of terabytes (paying RAM for 400M inactive users and duplicating 1 KB payloads across every follower), and deleting or updating a tweet requires hunting it down in millions of cached lists",
		"Redis cannot store JSON strings",
		"Followers will see tweets from people they do not follow"
	]}
	correct={0}
	nudge="Compare 500M users × 800 tweets × 1 KB (= 400 TB of RAM) against 100M active users × 800 IDs × 8 bytes (= 640 GB). Also think about what happens when an author deletes a tweet."
	devilsAdvocate={{
		prompt: "If you skip fan-out for inactive users (say, anyone not seen in 14 days), what happens when an inactive user suddenly logs back in?",
		options: [
			"On a cache miss, the Timeline Service rebuilds their home timeline on demand via fan-out on read (fetching recent tweets from the accounts they follow), caches the result, and marks them active again",
			"Their home timeline stays permanently empty",
			"They have to unfollow and re-follow every account"
		],
		correct: 0,
		note: "Rebuilding on cache miss takes a few hundred milliseconds once — an invisible one-time cost for a returning user that saves 70–80% of your cache cluster."
	}}
>

Three simple rules keep timeline memory compact and maintainable:

1. **Store only IDs in timelines:** Each timeline entry is an 8-byte `tweet_id` (optionally paired with `author_id`). Full tweet text, like counts, and author profiles live once in the Tweet/User Cache and are hydrated in a single batched `MGET` at read time. <Src id="primer-twitter" />
2. **Skip inactive users during fan-out:** Track a lightweight `last_active_at` timestamp. If a follower has not opened the app in 14–30 days, the fan-out worker skips them. If they return later, a cache miss triggers an on-demand pull rebuild and re-activates their cache slot. <Src id="primer-twitter" />
3. **Bound timeline depth:** Keep only the newest ~800 tweet IDs in RAM. Almost nobody scrolls past 800 tweets; if someone does, fall back to a read-time merge from the database for older pages.

</SocraticStep>

### 3. Real-time search and sharding the inverted index

Running `SELECT * FROM tweets WHERE text LIKE '%world cup%'` across 450 TB of sharded tables is impossible at 100 ms latency. Search must be a dedicated service backed by an **inverted index**. <Src id="wiki-inverted-index" /> <Src id="primer-twitter" />

There are two classic ways to shard an inverted index across N search nodes:

- **Document-partitioned (shard by `tweet_id` or time bucket):** Each shard holds a full local inverted index for `1/N` of all tweets.
  - *Writes:* A new tweet goes to **one** shard (fast, simple indexing).
  - *Reads:* Every search query scatters to all N shards in parallel and merges top-K results (**scatter-gather**).
  - *Resilience:* If 1 of 50 shards is slow or down, you can still return 98% of results within a strict deadline instead of failing the query.
- **Term-partitioned (shard by keyword):** Each shard owns a slice of the dictionary (e.g. `"a"–"c"` on Shard 1).
  - *Writes:* A 20-word tweet must update up to 20 different shards.
  - *Reads:* Multi-word queries like `"world cup"` must transfer huge posting lists across the network to intersect them, and hot words like `"breaking"` or `"the"` create severe shard hotspots.

Because tweets are short, high-velocity, and heavily skewed toward trending words, production real-time search (like Twitter's Earlybird) uses **document-partitioned shards**, further segmented by **time** (e.g., an in-memory real-time tier for the last 7 days and a disk-backed archive tier for older tweets). Most users only care about recent tweets, so a query can hit the hot real-time tier first and only touch the archive tier if the user paginates deeply.

## Bottlenecks and scaling

- **Fan-out queue lag during live events:** During a World Cup goal or New Year's Eve, tweet write rates can spike 5–10×. Use partitioned Kafka topics with autoscaled fan-out consumer groups, prioritize active users first, and apply <Term id="back-pressure">back pressure</Term> (or temporarily lower the celebrity threshold so more accounts switch to pull) if queue lag grows beyond a few seconds.
- **Celebrity hot keys on read:** When a mega-celebrity posts, millions of Timeline Service calls read `user_timeline:{celebrity_id}` simultaneously. Replicate hot keys across read replicas in Redis or cache celebrity timelines for 1–2 seconds in each stateless Timeline Service's local memory.
- **Tweet hydration hot spots:** Viral tweets are hydrated by millions of readers. Front the Tweet Store with a distributed <Term id="lru">LRU</Term> Tweet Cache using <Term id="consistent-hashing">consistent hashing</Term>, plus a tiny in-process hot-tweet cache on app servers so a single viral tweet never saturates one cache node.
- **Search <Term id="tail-latency">tail latency</Term>:** In scatter-gather across 50 search shards, the slowest shard dictates total query latency. Mitigate this with strict per-shard timeouts (return partial results if 49 of 50 shards reply in 80 ms) and <Term id="hedged-requests">hedged requests</Term> to replica shards when a shard is slow.
- **Storage growth (91 TB/year):** Partition the Tweet Store by time or Snowflake `tweet_id` ranges. Move tweets older than 6–12 months to cheaper cold storage tiers while keeping the last 30 days on fast NVMe SSDs and in cache.
- **Social graph hot nodes:** A celebrity's follower list in the `follows` table has 50 million rows. Never load all 50 million followers into memory — and with hybrid fan-out, you never have to, because celebrities skip fan-out on write entirely.

## Trade-offs

| Dimension | Fan-out on write (push) | Fan-out on read (pull) | Hybrid (push + celebrity pull) |
| --- | --- | --- | --- |
| Write cost | O(followers) cache pushes per tweet | O(1) — single tweet write | O(followers) for normal users; O(1) for celebrities |
| Read cost | O(1) — single cache lookup | O(followees) k-way merge on every read | O(1) cache lookup + small merge for followed celebrities |
| Celebrity posts | Severe fan-out storm and minutes of lag | No write spike | No write spike; requires hot-key caching on read |
| Operational complexity | Moderate (async queue + workers) | Low on writes, high DB/cache read load | Higher (two code paths + threshold tuning) |

- **Eventual vs strong consistency:** Timelines embrace eventual consistency so posting stays fast and reads stay available during partitions. Strong consistency is reserved for actions like authentication, account settings, and preventing duplicate billing.
- **Document-sharded vs term-sharded search:** Document sharding trades higher fan-out per search query for uniform write scaling, zero hot-word bottlenecks, and graceful degradation under shard failure.
- **Chronological vs ranked timelines:** Precomputing a reverse-chronological timeline in Redis is simple and cheap; an ML-ranked feed requires fetching a larger candidate pool (say 200–500 recent tweets) and running a scoring service before returning the top 20.

## Interview tips

- **Lead with the read/write ratio.** Show ~96,000 reads/s vs ~5,800 writes/s first; that ratio is the entire justification for precomputing home timelines.
- **Introduce the celebrity problem yourself.** Do not wait for the interviewer to ask "what about Taylor Swift?" — bring up the follower-count skew right after explaining fan-out on write, and propose the hybrid.
- **Specify IDs-only in timeline caches.** Mentioning 8-byte Snowflake IDs + batched hydration immediately signals production maturity.
- **Keep search decoupled.** Draw Search as an independent consumer of the tweet event stream with its own inverted index, never a `LIKE` query against the Tweet Store.
- **Mention inactive-user optimization.** Skipping fan-out for users inactive for 14+ days and rebuilding on cache miss is a high-signal scaling insight.

**Common mistakes:**

- Copying full tweet bodies into every follower's Redis list instead of storing only `tweet_id` values.
- Running fan-out synchronously inside the `POST /api/v1/tweets` request, which makes posting slow and fragile.
- Forgetting how deletes, mutes, or unfollows behave once a `tweet_id` has already been fanned out into caches.
- Using `OFFSET` pagination on a live timeline, which shifts rows and duplicates tweets whenever a new post arrives.
- Sharding the search inverted index by keyword instead of by document, creating massive hotspots on trending terms.

## Common follow-up questions

### How do you handle deletes, edits, and muted or blocked users when tweet IDs are already fanned out?

<FollowUpProbe>

Do **not** try to scan millions of follower timelines in Redis to remove a deleted `tweet_id`. Instead, mark `is_deleted = true` in the Tweet Store and invalidate (or tombstone) that single key in the Tweet Cache. When any follower's timeline is hydrated at read time, the Timeline Service sees the tombstone (or checks the reader's cached mute/block list against `author_id`) and silently drops the tweet from the response. Because timelines store IDs rather than full text, one cache invalidation hides the tweet globally within milliseconds.

</FollowUpProbe>

### What happens when a user follows or unfollows someone?

<FollowUpProbe>

On **follow**, enqueue a lightweight async job to fetch the new followee's recent 20–50 `tweet_id` values from their user timeline and merge them into the follower's `home_timeline` sorted set (unless the followee is a celebrity, in which case simply add them to `celebrities_followed:{user_id}`). On **unfollow**, either asynchronously remove the followee's IDs from the follower's cache or — even simpler — filter out tweets from unfollowed authors during hydration using the reader's cached following/unfollow state so the unfollow takes effect immediately.

</FollowUpProbe>

### How do you support trending topics or hashtags in real time?

<FollowUpProbe>

Attach a stream-processing consumer (such as Flink or Kafka Streams) to the same `tweets.created` topic. Extract `#hashtags` and bigrams, count occurrences in sliding time windows (for example, 5-minute and 1-hour tumbling/sliding buckets), and score topics by **velocity** (current window rate divided by historical baseline rate) rather than raw volume alone — otherwise everyday words like `"good morning"` would trend forever. Store the top-K trending topics per region in Redis for fast reads.

</FollowUpProbe>

### How would you adapt this design from a reverse-chronological timeline to an ML-ranked feed?

<FollowUpProbe>

Keep the exact same hybrid fan-out and cache infrastructure as a **candidate generation** layer. Instead of returning the top 20 IDs directly, fetch the newest ~300–500 candidate `tweet_id` values from the precomputed cache plus followed celebrities (and optionally out-of-network recommendations from a separate index). Hydrate lightweight features (author affinity, recency, media type, engagement counts), pass the candidates to a stateless Ranking Service that scores them in parallel (~50 ms budget), and return the top 20. If the Ranking Service times out, degrade gracefully to the reverse-chronological order.

</FollowUpProbe>

### Should the search index be sharded by term (keyword) or by document (tweet ID)?

<FollowUpProbe>

Shard by **document** (`tweet_id` or time bucket). Term sharding turns every multi-word query into expensive cross-shard posting-list transfers and melts individual shards whenever a hashtag goes viral. Document sharding keeps indexing to a single shard per tweet, distributes trending words evenly across the fleet, and lets scatter-gather queries degrade gracefully if a single shard is slow.

</FollowUpProbe>

## Go deeper

- [System Design Primer, Design the Twitter timeline and search](https://github.com/donnemartin/system-design-primer/blob/master/solutions/system_design/twitter/README.md): the original walkthrough with high-level components and scaling trade-offs.
- [High Scalability, The Architecture Twitter Uses to Deal with 150M Active Users](https://highscalability.com/the-architecture-twitter-uses-to-deal-with-150m-active-users/): Raffi Krikorian's classic breakdown of Twitter's timeline cache, fan-out daemons, and hybrid celebrity handling.
- [Twitter Engineering, Announcing Snowflake](https://blog.x.com/engineering/en_us/a/2010/announcing-snowflake): why Twitter built 64-bit time-sortable unique IDs for sharded tweets.
- [Twitter Engineering, Earlybird: Real-Time Search at Twitter](https://blog.x.com/engineering/en_us/a/2011/the-engineering-behind-twitters-new-search-experience): how Twitter designed its in-memory, document-partitioned inverted index for sub-second search freshness.

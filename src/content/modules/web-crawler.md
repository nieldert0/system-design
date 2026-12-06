---
slug: web-crawler
title: Design a web crawler
section: case-studies
upgraded: true
socratic: true
readFirst:
  - approach-a-design-interview
  - queues-and-back-pressure
  - dns
sources:
  - id: primer-crawler
    title: System Design Primer, Design a web crawler
    url: https://github.com/donnemartin/system-design-primer/blob/master/solutions/system_design/web_crawler/README.md
    license: CC BY 4.0
    use: reworded
  - id: wiki-crawler
    title: Wikipedia, Web crawler
    url: https://en.wikipedia.org/wiki/Web_crawler
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-robots
    title: Wikipedia, robots.txt
    url: https://en.wikipedia.org/wiki/Robots.txt
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-bloom
    title: Wikipedia, Bloom filter
    url: https://en.wikipedia.org/wiki/Bloom_filter
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-simhash
    title: Wikipedia, SimHash
    url: https://en.wikipedia.org/wiki/SimHash
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-trap
    title: Wikipedia, Spider trap
    url: https://en.wikipedia.org/wiki/Spider_trap
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: What is the URL frontier?
    options:
      - The queue of URLs still waiting to be crawled
      - The fastest crawler worker in the fleet
      - The ranked results page shown to users
      - The robots.txt file of the seed sites
    correct: 0
    explanation: Workers take URLs from the frontier and add newly found links back to it.
  - prompt: Why does a crawler keep a set of URLs it has already seen?
    options:
      - To rank the pages it has fetched by popularity
      - To avoid refetching pages and looping forever
      - To keep the full text of each page it fetched
      - To cache the DNS answer for each host it visits
    correct: 1
    explanation: The web is full of cycles; without dedupe the crawl never ends.
  - prompt: Why does the frontier keep one queue per host?
    options:
      - So each site gets at most a polite request rate
      - So parsing can run faster on each worker
      - Because DNS only answers one host at a time
      - Because robots.txt requires a queue per host
    correct: 0
    explanation: A per-host queue with a next-allowed time stops the crawler hammering one server.
  - prompt: What does a Bloom filter trade for its small size?
    options:
      - It can say "seen" for a URL that was never seen
      - It can say "not seen" for a URL already seen
      - It must be rebuilt after every single insert
      - It can store URLs but cannot ever look them up
    correct: 0
    explanation: False positives are possible, false negatives are not, so a few new URLs are skipped.
  - prompt: How can a crawler spot near-duplicate pages under different URLs?
    options:
      - Compare fingerprints like SimHash by bit distance
      - Compare only the page titles of the two pages
      - Compare the HTTP status codes the pages return
      - It cannot, so it stores every copy it finds
    correct: 0
    explanation: Similar documents get fingerprints that differ in only a few bits.
  - prompt: What is a crawler trap?
    options:
      - A site that makes endless URLs, like a calendar
      - A robots.txt rule that blocks every crawler
      - A page that returns a 404 status code
      - A DNS server that answers slowly
    correct: 0
    explanation: Depth limits, per-host URL caps and URL normalisation keep traps from eating the crawl.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import CrawlerFlow from '#lib/diagrams/CrawlerFlow.svelte';
</script>

A web crawler downloads pages, finds their links, and follows them, building the copy of the web that a search engine indexes. This walk-through follows the steps from [How to approach a design interview](/modules/approach-a-design-interview).

## What it is

A crawler starts from a list of seed URLs and repeatedly fetches pages and adds the links it finds to its to-do list. <Src id="wiki-crawler" /> Search engines are the classic user, but the same design powers archives such as the Internet Archive, price monitors, SEO tools and the dataset builders behind language models.

The loop itself is a few lines of code. What makes it a design problem is everything around it: the web is huge, it changes all the time, it is full of duplicates and traps, and the servers you fetch from belong to other people who will block you if you are rude. A good answer spends most of its time on those problems, not on the loop.

## Requirements

**Step 1, pin down scope.** Ask, then state what you assume.

Functional requirements:

- Start from seed URLs and discover new pages by following links.
- Fetch HTML pages and hand their text and links to an indexer.
- Recrawl pages so the copy stays fresh, more often for pages that change often.
- Skip duplicate URLs and duplicate content.

Non-functional requirements:

- **Scale:** about a billion pages per crawl cycle, finished roughly once a month. <Src id="primer-crawler" />
- **Politeness:** obey robots.txt and never overload one site. This is not optional; a crawler that ignores it gets blocked and causes outages.
- **Robustness:** survive malformed HTML, slow servers, crawler traps and machine failures without losing the frontier.
- **Extensible:** new content types (PDFs, images) can be added later.

Out of scope for now: ranking, the search index itself, and rendering JavaScript-heavy pages (covered in the follow-ups).

## Capacity estimates

Show the arithmetic; it drives the design. See [Back-of-the-envelope numbers](/modules/back-of-the-envelope).

- **Fetch rate.** 1 billion pages ÷ 2.6 million seconds in a month ≈ **385 pages per second**; call it 400, and plan for peaks of 2×, so 800. <Src id="primer-crawler" />
- **Bandwidth.** At an average of 500 KB a page, 400 pages/s × 500 KB = 200 MB/s, or about **1.6 Gbit/s** of download.
- **DNS.** Every fetch needs a resolved host, so up to 400 lookups a second before caching.
- **Seen URLs.** Pages link to far more URLs than you will fetch. Assume 10 billion distinct URLs discovered over time.

<Checkpoint
	prompt="1 billion pages a month at 500 KB each. How many TB of raw page data is one month of crawling?"
	answer={500}
	unit="TB"
	tolerance={0}
	nudge="Multiply 1,000,000,000 by 500 KB, then convert: 1 TB = 1,000,000,000 KB."
	explanation="1,000,000,000 × 500 KB = 500,000,000,000 KB = 500 TB per month, before compression."
/>

HTML compresses well, often 5× or more, so stored size is closer to 100 TB a month. Keep a few months and you are in petabytes, which settles the page store: [object storage](/modules/object-storage), not a database.

The seen-URL set is the other big number. Storing an 8-byte hash for each of 10 billion URLs is 80 GB, before any index overhead. That fits on disk but is awkward in memory on every worker, which is what the Bloom filter in the deep dives solves.

## API

A crawler is mostly internal, but it still has interfaces. Two are worth naming:

**Seed and control**, used by operators:

```http
POST /api/v1/seeds
{ "urls": ["https://example.com/"], "priority": "high" }

PUT /api/v1/hosts/example.com
{ "max_rate_per_sec": 0.5, "blocked": false }
```

**Crawl output**, a stream the indexer consumes, one event per fetched page:

```json
{ "url": "https://example.com/a", "fetched_at": "2026-12-06T10:00:00Z",
  "status": 200, "content_hash": "9f2c…", "simhash": "a1b2c3d4e5f60718",
  "blob_key": "pages/2026/12/06/9f2c….html.gz",
  "links": ["https://example.com/b", "https://other.org/"] }
```

Publishing results to a [log or stream](/modules/pub-sub-and-event-streaming) decouples the crawler from the indexer: either can slow down or restart without losing pages.

## Data model

Three stores, each matched to its access pattern:

- **Page store** (object storage): compressed HTML under a key per fetch, with the URL, time and hashes as metadata. Written once, read by the indexer.
- **URL table** (a wide-column or key-value store such as Bigtable, Cassandra or HBase), keyed by a hash of the normalised URL:

```text
url_hash      -> url, host, last_fetched_at, last_status,
                 content_hash, simhash, change_count, next_fetch_at, priority
```

- **Host table**, keyed by host: cached robots.txt and when it was fetched, the crawl delay, the next allowed fetch time, error counts and the resolved IP.

The URL table is the crawler's memory between cycles. `next_fetch_at` is computed from how often the page has changed, which drives recrawling.

## High-level design

**Step 2, draw the boxes.** A **<Term id="url-frontier">URL frontier</Term>** (a queue of URLs to crawl), a pool of fetcher workers, a DNS cache, a parser, a seen-URL filter, a content-dedupe step and the stores above. <Src id="primer-crawler" />

<CrawlerFlow />

**Step 3, the crawl loop:**

1. A fetcher takes the next URL whose host is allowed to be hit now.
2. It resolves the host through the DNS cache, checks the cached robots.txt, and fetches the page with a timeout and a size cap.
3. It compresses the page into the page store and records the fetch in the URL table.
4. The parser extracts links, normalises them (lowercase host, drop fragments, sort or strip tracking parameters) and checks each against the seen-URL filter.
5. New URLs go into the frontier with a priority; seen ones are dropped. <Src id="primer-crawler" />
6. The content hash and SimHash are compared with known pages; duplicates are recorded but not indexed again.

A [queue](/modules/queues-and-back-pressure) between fetching and parsing lets each side scale on its own: fetchers are network-bound, parsers are CPU-bound.

## How it works

The design rests on four ideas, each expanded below: a frontier that is both prioritised and polite, a cheap way to remember billions of seen URLs, content dedupe, and recrawl scheduling. The fetchers themselves are simple; they spend most of their time waiting on the network, so each one keeps hundreds of requests in flight with asynchronous I/O rather than a thread per request.

**Politeness.** Before crawling a site, the crawler reads its **robots.txt**, which lists the paths crawlers should stay out of and sometimes a crawl delay. <Src id="wiki-robots" /> It caches the file per host (for about a day) and limits how often it hits each host, typically by giving each host its own queue in the frontier. <Src id="wiki-crawler" />

**Partitioning.** Split the frontier and the URL table by a hash of the host, so every URL of one site lands on the same worker. That worker alone enforces the site's rate limit, with no cross-machine coordination. When a parser finds a link to another host, it forwards the URL to the worker that owns that host. <Src id="primer-crawler" />

## Deep dives

### 1. A frontier that is fast, prioritised and polite

A single FIFO queue fails twice. It has no notion of importance, so a spam blog's pages wait alongside a news homepage. And links cluster by site: a page's links mostly point to the same host, so the next hundred URLs in the queue all hit one server at once.

The classic fix (from the Mercator crawler) splits the frontier in two: <Src id="wiki-crawler" />

- **Front queues by priority.** A prioritiser places each URL into one of, say, 10 queues by importance (link count, site quality, how often it changes). A selector draws more often from the higher queues.
- **Back queues by host.** Each back queue holds URLs for one host only. A min-heap keyed by "next allowed fetch time" tells fetchers which host is ready. After a fetch, the host's next time is pushed forward by its delay, often a multiple of how long the last fetch took.

The frontier is far larger than memory, so each queue keeps its head in memory and spills the rest to disk, and the whole thing is checkpointed so a crashed worker resumes rather than restarts.

<SocraticStep
	label="Predict the bottleneck"
	prompt="You want 400 pages a second, and politeness allows at most one request every 2 seconds to any host. At minimum, how many hosts must be ready to crawl at any moment?"
	options={[
		'800 hosts, because each host gives only 0.5 pages a second',
		'200 hosts, because each worker can fetch two at once',
		'1 host, if the server is large enough to handle it'
	]}
	correct={0}
	nudge="Each host contributes at most one page every 2 seconds. How many of those add up to 400 a second?"
	devilsAdvocate={{
		prompt: 'Big sites like Wikipedia can take far more load. Why not crawl them faster?',
		options: [
			'You can, if they allow it; set per-host rates, not one global limit',
			'No; every host must get exactly the same rate'
		],
		correct: 0,
		note: 'Politeness is per host. Large sites often publish higher limits or offer dumps, and a crawler can adapt its rate to how fast the server responds.'
	}}
>

Throughput comes from breadth, not from pushing harder on one site. 400 pages a second at 0.5 pages per host per second needs at least 800 hosts in rotation, and in practice many thousands, since some hosts are slow or have few URLs left. That is why the back queues and the ready-time heap matter more than raw fetcher speed.

</SocraticStep>

### 2. Remembering billions of seen URLs

Checking every discovered link against an exact set of 10 billion hashes means a disk or network lookup per link, and a page has dozens of links. A **Bloom filter** answers "have I seen this?" from memory: a bit array and several hash functions. Inserting sets k bits; checking reads them. If any bit is 0 the URL is definitely new; if all are 1 it is probably seen. <Src id="wiki-bloom" />

At a 1% false-positive rate a Bloom filter needs about 9.6 bits per element. For 10 billion URLs that is 96 billion bits, or **12 GB**, against 80 GB for exact hashes. Split by host hash, each worker holds only its share.

The cost is false positives: about 1 in 100 genuinely new URLs is wrongly judged "seen" and skipped. For a crawler that is acceptable, because important pages are linked from many places and get discovered again. The reverse error (refetching) never happens, since Bloom filters have no false negatives.

### 3. Duplicate content

A large share of the web is duplicate or near-duplicate: mirrors, printer-friendly versions, the same article with different tracking parameters.

- **URL normalisation** catches the easy cases before fetching: lowercase the host, remove default ports and fragments, strip known tracking parameters, and honour `rel="canonical"` hints.
- **Exact content hashes** (such as SHA-256 of the body) catch byte-identical pages after fetching.
- **SimHash** catches near-duplicates: it turns a page's features into a 64-bit fingerprint where similar pages differ in only a few bits. Pages whose fingerprints are within about 3 bits of each other are treated as duplicates. <Src id="wiki-simhash" /> Google's crawler has used this approach at web scale.

### 4. Freshness: what to recrawl, and when

A billion pages a month is a budget, and every recrawl spends some of it. Pages differ hugely: a news homepage changes every few minutes, a 2009 blog post never. Track how often each page changed between fetches (compare content hashes), and set its next fetch time to match: halve the interval when it changed, double it when it did not, within bounds such as one hour to six months. Weight by importance too, since a stale homepage hurts more than a stale archive page. <Src id="wiki-crawler" />

Conditional requests save bandwidth on unchanged pages: send `If-Modified-Since` or `If-None-Match` and a well-behaved server replies `304 Not Modified` with no body. Sitemaps, which list URLs with last-modified dates, let sites tell you what changed.

## Bottlenecks and scaling

- **DNS.** At 400 lookups a second, public resolvers will throttle you and each lookup adds tens of milliseconds. Run your own caching resolvers and keep a per-host cache that respects the record's TTL. <Src id="primer-crawler" />
- **Crawler traps.** Calendars with a "next month" link, session IDs in URLs and endlessly deep paths generate infinite URLs. <Src id="wiki-trap" /> Cap URL length and path depth, cap pages per host per cycle, and watch for hosts whose discovered URLs grow without new content.
- **Slow and hostile servers.** Set connect and read timeouts, cap page size (say 10 MB), and back off hosts that keep failing. One slow server must never block a fetcher; asynchronous I/O keeps hundreds of fetches in flight per worker.
- **Hot spots.** Partitioning by host puts a giant site on one worker. Split such hosts across several back queues on different workers, each with a share of the host's rate.
- **Failures.** Workers checkpoint their frontier slice and Bloom filter to durable storage; a replacement takes over the same host range. Fetch results go to a durable stream, so a crashed parser loses nothing.
- **Storage growth.** Compress pages, keep only the latest few versions per URL, and move older crawls to colder [object storage](/modules/object-storage) classes.

## Trade-offs

- **Freshness vs coverage:** recrawling popular pages often uses capacity that could fetch new ones; crawlers prioritise by how often a page changes and how important it is. <Src id="wiki-crawler" />
- **Politeness vs speed:** per-host limits slow the crawl but keep sites from blocking it. Breadth across hosts, not speed per host, gives throughput.
- **Bloom filter vs exact set:** a Bloom filter is several times smaller and in-memory, at the cost of skipping a small share of new URLs.
- **Exact vs near-duplicate detection:** exact hashes are cheap; SimHash catches more but costs more and occasionally merges pages that differ in meaningful ways. <Src id="primer-crawler" />
- **Breadth-first vs priority order:** breadth-first is simple and finds important pages early by accident; an explicit priority queue does it on purpose but needs signals to rank by.
- **Static fetch vs rendering:** fetching raw HTML is cheap; running a headless browser sees JavaScript content but costs far more CPU per page.

## Interview tips

- Draw the loop first: frontier → fetch → parse → dedupe → frontier.
- Say "robots.txt and per-host rate limits" before the interviewer asks, and explain the per-host back queues.
- Do the numbers: about 400 pages a second, 1.6 Gbit/s, about 500 TB a month before compression.
- Explain how you partition the frontier and the seen-set across machines: by host hash.
- Name the Bloom filter and say what its false positives cost.

**Common mistakes:**

- One global FIFO queue, which hammers a single site with its own links.
- Storing pages in a relational database.
- Forgetting crawler traps and URL normalisation.
- Treating every page as equally worth recrawling.

## Common follow-up questions

### How would you crawl JavaScript-heavy pages?

<FollowUpProbe>

Fetch the raw HTML first, and only send pages that look empty or app-like to a separate rendering tier that runs a headless browser. Rendering costs many times more CPU and time per page, so keep it as a second queue with its own budget, and cache shared scripts. Many sites also offer server-rendered pages or sitemaps that avoid rendering entirely.

</FollowUpProbe>

### How do you avoid being blocked by websites?

<FollowUpProbe>

Be the crawler sites want: obey robots.txt, keep per-host rates low and back off when responses slow or errors rise, identify yourself with a clear user agent and contact page, and use conditional requests so unchanged pages cost almost nothing. Trying to hide or rotate identities to evade blocks is both unethical and a fast way to get banned.

</FollowUpProbe>

### What happens if a worker crashes?

<FollowUpProbe>

Its host range is reassigned, for example through a coordinator or consistent hashing, and the replacement loads the last checkpoint of that frontier slice and Bloom filter. Some URLs fetched since the checkpoint are fetched again, which is harmless because results are deduplicated by URL and content hash. Fetched pages already went to a durable stream, so none are lost.

</FollowUpProbe>

### How would you prioritise which new pages to crawl first?

<FollowUpProbe>

Score each URL with cheap signals available before fetching: how many known pages link to it, the quality of its host, its depth from the site root, and whether a sitemap lists it. A link-based score in the spirit of PageRank, computed periodically over the link graph, ranks hosts and pages. The front queues of the frontier turn those scores into fetch order.

</FollowUpProbe>

## Go deeper

- [Heydon and Najork, Mercator: A scalable, extensible web crawler](https://www.cs.cornell.edu/courses/cs685/2002fa/mercator.pdf): the per-host back-queue frontier.
- [Manku, Jain and Das Sarma, Detecting near-duplicates for web crawling](https://research.google/pubs/detecting-near-duplicates-for-web-crawling/): SimHash at web scale.
- [RFC 9309, Robots Exclusion Protocol](https://www.rfc-editor.org/rfc/rfc9309): the standard robots.txt rules.
- [Manning, Raghavan and Schütze, Introduction to Information Retrieval, chapter 20](https://nlp.stanford.edu/IR-book/html/htmledition/web-crawling-and-indexes-1.html): web crawling and indexes.

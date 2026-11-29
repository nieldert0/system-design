---
slug: video-streaming
title: Design a video streaming service
section: case-studies
readFirst:
  - approach-a-design-interview
  - back-of-the-envelope
  - cdn
  - object-storage
sources:
  - id: apple-hls
    title: Apple, HTTP Live Streaming (HLS) authoring specification
    url: https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices
    license: Docs, cited
    use: reworded
  - id: dash-if
    title: DASH Industry Forum, Guidelines for Implementation
    url: https://dashif.org/guidelines/
    license: Docs, cited
    use: reworded
  - id: netflix-pertitle
    title: Netflix Technology Blog, Per-Title Encode Optimization
    url: https://netflixtechblog.com/per-title-encode-optimization-7e99442b62a2
    license: All rights reserved
    use: reworded
  - id: aws-s3-durability
    title: AWS docs, Amazon S3 data durability
    url: https://docs.aws.amazon.com/AmazonS3/latest/userguide/DataDurability.html
    license: Docs, cited
    use: reworded
  - id: mdn-range
    title: MDN Web Docs, HTTP range requests
    url: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Range_requests
    license: CC BY-SA 2.5
    use: reworded
quiz:
  - prompt: Why is a video split into chunks before transcoding instead of encoding each rendition end to end?
    options:
      - Chunking improves compression on its own
      - Chunks are the only thing workers can write to object storage
      - A long video becomes hundreds of short independent jobs that run in parallel and can be retried individually
      - Chunking removes the need for a bitrate ladder
    correct: 2
    explanation: Parallel chunks turn a 45-minute single-machine job into a few minutes on a pool, and a crashed worker only loses its own chunk.
  - prompt: A 10-minute video becomes 60 chunks times 6 renditions. Which chunk boundaries should you use?
    options:
      - Cuts every 10 seconds, regardless of keyframes
      - Cuts only at keyframes, so each chunk decodes independently and joins cleanly
      - Cuts at the audio sample rate
      - One chunk per minute
    correct: 1
    explanation: Encoding must start at a keyframe or the first frames of a chunk reference frames in the previous chunk and the join glitches.
  - prompt: What does the player actually download with HLS or DASH?
    options:
      - One video file
      - A manifest listing segment URLs at several bitrates, then one segment at a time
      - A torrent of peers
      - The whole rendition in a single range request
    correct: 1
    explanation: The manifest describes renditions and segment lists, and the player fetches short segments, choosing a bitrate per segment.
  - prompt: The origin serves 5% of requests and the CDN 95%. What is the main reason the service can afford 40 Tbps of egress?
    options:
      - Objects are compressed
      - Segments are immutable and cacheable for a long time, so each edge node serves many viewers from one fetch
      - HTTP/2 multiplexing
      - The playlists are small
    correct: 1
    explanation: Popular segments are fetched once per edge and reused for every viewer behind it, which is what turns viewer count into CDN capacity instead of origin load.
  - prompt: A newly published video goes viral within minutes. What causes the origin spike?
    options:
      - Manifest files are large
      - Every edge misses the same brand-new segments at once, so the first requests for each segment fall through to the origin
      - Segment URLs expire
      - The player ignores the cache
    correct: 1
    explanation: Cache misses for a new object arrive in a burst; an origin shield collapses thousands of those misses into a handful of fetches.
  - prompt: Why keep the master file and low-view renditions in cheaper storage classes?
    options:
      - Object storage bills egress only
      - Viewing is concentrated on a small share of videos, so most stored bytes are almost never read
      - Cheaper tiers have lower latency
      - The CDN requires it
    correct: 1
    explanation: With a long tail, paying hot-storage prices for cold bytes is waste; a storage class and lifecycle rule move them down.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import VideoStreamingFlow from '#lib/diagrams/VideoStreamingFlow.svelte';
</script>

A video streaming service takes an uploaded file and turns it into something millions of people can watch on a phone, a laptop, and a television without buffering. The hard parts are not storage: they are the transcoding pipeline that turns one master into many renditions, and the delivery path that pushes bits to the edge of the network instead of through a central server. This walkthrough follows the four steps from [How to approach a design interview](/modules/approach-a-design-interview), and the whole walkthrough is the worked example.

## What it is

The problem: a creator uploads a 2 GB file shot on a phone in 4K at a variable bitrate, and a viewer on a train with 2 Mbps of mobile data wants to watch it. One file cannot serve both. The service must re-encode the source into a **ladder** of renditions — several resolutions and bitrates — cut each into short **segments**, and let the player switch between renditions segment by segment as the network changes.

That is the difference between a file host and a streaming service. A file host returns bytes; a streaming service spends minutes of CPU on every upload so that the player can always pick a rendition it can download faster than it plays. The delivery side is then a [CDN](/modules/cdn) problem, and storage is an [object storage](/modules/object-storage) problem.

## Requirements

**Step 1 is to pin down scope before drawing anything.** Ask the interviewer, then state what you will assume.

Functional requirements:

- A creator uploads a video, resumably, and gets a video id.
- The service transcodes it into several renditions and publishes it when encoding finishes.
- A viewer requests playback and receives a manifest and a short-lived playback token.
- The player streams with adaptive bitrate: it may switch rendition at any segment boundary.
- Viewers can resume, seek, and watch on mobile, web, and TV clients.
- Optionally: private videos, captions, and thumbnails.

Non-functional requirements:

- **Startup latency**: under about 2 seconds to the first frame on a broadband connection.
- **Smooth playback**: rebuffering below about 0.5% of watch time.
- **Durability**: source and published renditions must never be lost; this is user-generated content with no other copy.
- **Egress scale**: delivery is orders of magnitude larger than upload, so it must not depend on a single origin.
- **Publish time**: a 10-minute upload should be playable within a few minutes, not an hour.

Out of scope: live streaming, recommendations, comments, and payments.

## Capacity estimates

Show the arithmetic; it decides where the cost lives. See [Back-of-the-envelope numbers](/modules/back-of-the-envelope).

- **Uploads.** 100,000 hours of video a day ÷ 86,400 s ≈ **1.16 hours uploaded a second**. At an average source size of 1 GB per hour, that is about **1.2 GB/s of ingest**, or roughly 10 Gbps.
- **Storage growth.** Encoding a source into six renditions produces about **4.3 GB per hour of output** (1080p at 5 Mbps is 2.25 GB, 720p at 2.5 Mbps is 1.13 GB, and the four smaller rungs from 240p to 480p add about 0.9 GB). 100,000 h/day × 4.3 GB ≈ **430 TB a day**, about **157 PB a year**. That number is the reason storage classes exist below.
- **Watching.** 100 million daily viewers each watch about an hour: **100 million hours watched a day**, which is 100M × 3,600 ÷ 86,400 ≈ **4.2 million concurrent streams** on average and roughly **8 million at peak**.
- **Egress.** 8 million streams × 5 Mbps ≈ **40 Tbps**. No origin serves that; a CDN with a few thousand edge locations does. A 95% edge hit ratio already sends only 5% of that to the origin, and an origin shield collapses thousands of edge misses into one fetch each, so the origin should see well under 1% of it.
- **Transcoding compute.** Take a 1080p source that encodes at a few times real time on one core with x264 at its medium preset, so roughly 4.5 core-hours per hour of source; each smaller rung is downscaled, so it costs a fraction of that, and the six rungs together come to about **8 core-hours per hour of source**, more than half of it the 1080p pass. 100,000 h/day × 8 = 800,000 core-hours a day, which is about **33,000 cores busy around the clock**. Chunk-parallel encoding and preemptible machines are what make that affordable; a burst of uploads after a creator event is absorbed by spot capacity.
- **Metadata.** 100,000 videos a day of a few KB each is under a gigabyte a day. Trivial next to the video bytes, and it is the only part that belongs in a relational database.

## API

Four calls cover the lifecycle. Files never pass through the API servers; they go straight to object storage with a <Term id="presigned-url">presigned URL</Term>.

**Start an upload**

```http
POST /api/v1/videos
{ "title": "Trip to Kyoto", "visibility": "public", "size_bytes": 2147483648 }

201 Created
{ "video_id": "vid_01H9", "upload_id": "upl_77c1",
  "parts": [{ "part_number": 1, "url": "https://ingest.example.com/upl_77c1/1?sig=..." }] }
```

**Finish an upload**

```http
POST /api/v1/videos/vid_01H9/complete
{ "upload_id": "upl_77c1", "etags": ["\"9b2cf5\""] }

202 Accepted
{ "video_id": "vid_01H9", "status": "processing" }
```

**Check status**

```http
GET /api/v1/videos/vid_01H9

{ "video_id": "vid_01H9", "status": "ready",
  "duration_ms": 612000, "renditions": ["360p", "480p", "720p", "1080p"] }
```

**Get playback**

```http
GET /api/v1/videos/vid_01H9/playback

{ "manifest_url": "https://cdn.example.com/vid_01H9/master.m3u8?token=eyJ...",
  "token_expires_at": "2026-11-29T06:00:00Z",
  "thumbs": "https://cdn.example.com/vid_01H9/thumbs.vtt" }
```

`status` is one of `uploading`, `processing`, `ready`, or `failed`. The playback token is signed and short-lived so a leaked URL cannot be used indefinitely; the CDN validates it on every segment request.

## Data model

The metadata is small and relational; the media is not.

```sql
CREATE TABLE videos (
  id          TEXT PRIMARY KEY,          -- vid_01H9
  owner_id    BIGINT NOT NULL,
  title       TEXT NOT NULL,
  visibility  TEXT NOT NULL,             -- public | private | unlisted
  status      TEXT NOT NULL,             -- uploading | processing | ready | failed
  duration_ms INTEGER,
  source_key  TEXT,                      -- object storage key of the master
  created_at  TIMESTAMP NOT NULL
);

CREATE TABLE renditions (
  video_id    TEXT NOT NULL REFERENCES videos(id),
  name        TEXT NOT NULL,             -- 360p | 480p | 720p | 1080p
  codec       TEXT NOT NULL,             -- h264 | hevc | av1
  width       INTEGER NOT NULL,
  height      INTEGER NOT NULL,
  bitrate_kbps INTEGER NOT NULL,
  playlist_key TEXT NOT NULL,            -- .../1080p/index.m3u8
  status      TEXT NOT NULL,             -- pending | encoding | ready | failed
  PRIMARY KEY (video_id, name)
);

CREATE TABLE upload_sessions (
  upload_id   TEXT PRIMARY KEY,
  video_id    TEXT NOT NULL,
  parts_total INTEGER NOT NULL,
  parts_done  INTEGER NOT NULL DEFAULT 0,
  expires_at  TIMESTAMP NOT NULL
);
```

Object storage holds, per video, `source/master.mp4`, and per rendition a playlist plus numbered segments, `vid_01H9/1080p/seg_00042.ts`. Segment names are derived from the video id, rendition, and index, so they are **immutable**: a published segment never changes, which is what lets the CDN cache it for a year.

## High-level design

**Step 3, the boxes.** Six pieces:

1. **Ingest API** — issues multipart presigned URLs, records the upload session, and on completion writes the `videos` row and enqueues a job. Stateless; the bytes never touch it.
2. **Transcode queue** — a durable queue (see [queues and back-pressure](/modules/queues-and-back-pressure)) holding one job per video to split, and one per chunk-rendition pair.
3. **Worker pool** — preemptible machines that run ffmpeg (or an SVT-AV1/x265 equivalent), one chunk at a time, and write results back to object storage.
4. **Packager** — stitches the encoded chunks into playlists, generates thumbnails and a trick-play sprite (a grid of still frames the player shows under the scrub bar), and flips the video to `ready`.
5. **Origin** — object storage behind a small caching layer that serves manifests and segments to the CDN.
6. **CDN** — thousands of edge nodes that hold popular segments near viewers and validate playback tokens.

<VideoStreamingFlow />

**Step 4, the write path.** The client asks the ingest API for an upload, uploads parts in parallel, and calls `complete`. The API verifies the part list against storage, writes the row, and enqueues `split(vid_01H9)`. The splitter downloads or streams the master, finds keyframes, and emits **chunk tasks**: for a 10-minute video at a 10-second chunk, 60 chunks × 6 renditions = **360 tasks**. Each task encodes one chunk to one rendition. When all tasks for a rendition finish, the packager joins the chunk files, writes the playlist, and marks the rendition ready; when the last rendition is ready, the video becomes `ready` and its manifest is published.

**Step 5, the read path.** The player asks for playback, receives a signed manifest URL, and fetches `master.m3u8`. That manifest lists the rendition playlists, each of which lists segment URLs and durations. The player estimates bandwidth from its first fetches, picks a starting rung, buffers about 30 seconds, and then fetches segment by segment, switching rendition when the buffer shrinks or grows. Every segment request goes to the nearest CDN edge; the edge either has the bytes or fetches them from the origin.

## How it works

Two pipelines, with different scaling laws, meet at object storage. Upload and transcoding are **write-heavy and bursty**: they are queue-driven, they tolerate minutes of latency, and they are the only part that needs CPU. Delivery is **read-heavy and latency-critical**: it is cache-driven, it tolerates no queueing, and it needs no CPU at all beyond token validation.

The contract between them is the **immutable segment**. Once a rendition is published, every segment has a permanent name and permanent bytes. That single property is what makes the delivery side simple: segments can be cached for a year, served from any edge, replicated lazily, and prefetched without any risk of stale content. A correction is a new video id or a new rendition version, never an edit to an existing segment.

The metadata database stays small because only the pointers live there. Video ids, renditions, playlists, and status fit in a few hundred gigabytes for years; the media is in object storage, where durability is the provider's problem (S3 advertises 99.999999999% durability across three availability zones). <Src id="aws-s3-durability" />

## Deep dives

### 1. The transcoding DAG

The naive pipeline encodes each rendition start to finish on one machine. For a 45-minute video that is a 45-minute job per rendition, six in parallel, each holding a full machine, and a crash 40 minutes in throws it away. Real pipelines break the work into a DAG instead.

The splitter cuts the source at **keyframes**, typically every 2 seconds for a source at 30 fps with a 2-second GOP (group of pictures). It cuts a little differently: because each worker must produce segments that join seamlessly, chunks are **GOP-aligned**, and each chunk carries its own headers so ffmpeg can start decoding at its first frame. Cutting mid-GOP leaves the first frames referencing a frame the worker never saw, and the join glitches.

Chunk size trades parallelism against overhead. Ten-second chunks on a 10-minute video give 60 per rendition; too short and the per-chunk startup cost (reading headers, warming the encoder) dominates; too long and a straggler chunk stalls the rendition. A common starting point is **one chunk per 10–30 seconds of video**, or a fixed target of a few hundred tasks per job.

Two properties fall out of the DAG. **Retries are per chunk**, so a preemptible instance disappearing costs one 10-second task, not the whole video. And **priority is expressible**: a premium creator's job gets a higher queue weight and its chunks are scheduled first, so a popular upload is playable in minutes while a background backlog drains behind it. Chunk tasks are idempotent because their output keys are deterministic (`vid/1080p/chunk_0007.ts`), so a duplicated message just overwrites the same object with the same bytes.

Bitrate ladders are chosen per title rather than fixed. Netflix's per-title encoding tries a few encodes at different quality targets, measures them with VMAF (a perceptual quality score that compares each encode frame by frame against the original, aiming to match what viewers actually notice), and keeps only the points on the **convex hull** of quality against bitrate: a rung is worth adding only if no cheaper rung already reaches that quality, so the useless middles are dropped. <Src id="netflix-pertitle" /> An animated film with flat colours compresses far better than a concert with strobe lighting, so the same title gets a different ladder, and the platform saves bits on the easy content without hurting the hard content.

### 2. Adaptive bitrate and the manifest

HLS and DASH solve the same problem with the same shape: a **manifest** that lists renditions, and per-rendition playlists that list short segments. HLS uses `.m3u8` text playlists and MPEG-TS or fMP4 segments, and is the default on Apple devices. DASH uses an XML `.mpd` and works everywhere else. <Src id="apple-hls" /> <Src id="dash-if" /> Encoding one **CMAF** (fragmented MP4) set and referencing it from both manifests avoids storing two copies.

Segment duration is a trade-off the service makes once. Shorter segments (2 seconds) switch bitrate faster and cut startup time, but multiply the number of requests and the manifest size, and each request is a round trip that the player cannot overlap as easily. Longer segments (6 seconds) are more efficient and more resilient to request overhead but react slowly to a bandwidth drop. VOD commonly uses **4 to 6 seconds**; low-latency live uses 1 to 2 with chunked transfer.

The player's buffer is the control loop. It downloads the next segment estimated to arrive before the buffer drains: with 30 seconds buffered and 5 Mbps measured, it can afford a 1080p segment; if throughput drops to 1.5 Mbps it steps down to 480p for the next segment and only steps back up after a few good segments, to avoid oscillation. Because the switch happens at a segment boundary, each segment must be independently decodable — the same keyframe rule as the transcoder — and every rendition's segment *n* must start at the same media timestamp in the source. Holding those two properties together is the packaging contract, and it is what makes a rendition switch invisible: the player swaps the URL for the next segment and the picture continues from the same frame.

### 3. Delivery: caches, tiers, and the long tail

The origin never aims at viewers. It aims at edges. Each edge node holds the recent segments requested by viewers behind it, and cache hit ratios of **95% or more** are normal for popular content because thousands of viewers behind one edge want the same segments. The remaining misses go to an **origin shield**, a mid-tier cache that aggregates the misses of many edges so the origin sees one fetch per segment per region rather than one per edge.

Cacheability depends on the URL. Manifests are per-video and change when a video is re-published, so they get a short TTL (minutes). Segments are immutable, so they get a long TTL (a year) and `Cache-Control: public, max-age=31536000, immutable`. Playback tokens go in the query string or a cookie; the CDN validates the token but keeps it out of the cache key, so two viewers with different tokens share one cached segment. Putting the token in the cache key would explode the cache into one copy per viewer, which is a classic and expensive mistake.

The long tail changes the economics of storage. A small share of videos gets most views, so most stored bytes are almost never read. Published renditions stay in a hot storage class only while they are receiving views; a lifecycle policy moves the master and cold renditions to a cheaper <Term id="storage-class">storage class</Term> after 30 days without a view, and the first viewer after that pays a slightly higher first-byte latency. Keeping everything hot would cost several times more for bytes nobody watches.

Range requests matter for the tail and for seeking. A player seeking to 40 minutes requests a byte range in the segment it needs; with the manifest's segment index it can request exactly the right segment instead of downloading from the start. <Src id="mdn-range" /> For clients that download whole files, range requests let a resume continue where it stopped.

## Bottlenecks and scaling

- **Egress.** 40 Tbps at peak cannot come from one place. Solve it with many CDN edges, controls on concurrency, and cache-friendly immutable segments. The origin's capacity is sized to the *miss* rate, not the view rate, which is the single most important number in the design.
- **A viral new upload.** A video that goes viral minutes after publishing has no warm cache: every edge misses the same fresh segments at once. An origin shield turns thousands of simultaneous misses into a handful of fetches, and the transcode pipeline should prioritise the popular creator so the video exists sooner.
- **Transcoding bursts.** Uploads arrive unevenly, and a creator event can triple them for an hour. Queue the jobs, scale workers on queue depth, and keep a small on-demand pool to protect publish latency when spot capacity dries up. Long-tail videos can wait; the priority queue is what keeps the promise.
- **Storage cost.** 157 PB a year is the biggest bill. Erasure coding and deduplication of identical sources help at the margins; lifecycle tiering and deleting refused uploads help more. Also consider storing only the renditions actually watched: a rarely viewed 4K rung is a lot of bytes for a handful of views.
- **Manifest requests.** Every playback starts with a manifest fetch and a segment or two; at 8 million concurrent streams during a peak premiere, manifest traffic alone is millions of requests a second. Cache the manifest at the edge with a short TTL and keep it small: bundling a video's renditions in one manifest avoids a dozen sub-requests.
- **Metadata hot spots.** A celebrity's video page and its view counter get heavy writes. Aggregate view counts in a [stream](/modules/batch-and-stream-processing) and write them periodically; never update one row per view.

## Trade-offs

| | Single-file download | HLS / DASH adaptive streaming |
| --- | --- | --- |
| Startup | Whole file or range | One small segment |
| Network changes | Stalls or rebuffers | Switches rendition per segment |
| Caching | File-level | Segment-level, immutable |
| Complexity | Low | Packaging, manifests, player logic |

- **More renditions versus encoding cost.** Each rung costs CPU and storage but gives the player finer choices. Six rungs is typical; beyond that the gain in quality per viewer is small.
- **Short versus long segments.** Short switches fast and starts fast; long is more efficient. VOD picks 4 to 6 seconds and stops thinking about it.
- **Transcode everything versus transcode on demand.** Pre-encoding all rungs is predictable and cacheable; encoding on demand saves storage for the long tail but adds minutes of latency to a first view and breaks the immutable-segment guarantee for concurrent viewers.
- **Own CDN versus public CDN.** Netflix and Google build their own caches inside ISPs because their traffic justifies it; everyone else rents a CDN and pays per byte.

## Interview tips

- State early that the two halves scale differently: CPU-bound ingestion and bandwidth-bound delivery.
- Do the egress arithmetic and use it to justify a CDN, not a bigger origin.
- Say "immutable segments" and explain why it makes caching trivial; this is the idea that unlocks the delivery design.
- Bring up chunk-parallel transcoding with per-chunk retries, and name the keyframe alignment requirement.
- Mention the long tail and storage tiers before the interviewer asks about cost.

**Common mistakes:**

- Encoding the whole video on one machine, which makes publish time proportional to video length and loses all work on a crash.
- Cutting chunks at arbitrary timestamps instead of keyframes, which produces visible glitches at the joins.
- Putting the playback token in the CDN cache key, which destroys the hit ratio.
- Serving video from application servers instead of object storage and a CDN.
- Counting views by updating a row per request, turning a read-heavy page into a write-heavy hotspot.

## Common follow-up questions

### How do you support live streaming?

Live swaps the pipeline for a short pipeline. The encoder pushes RTMP or SRT (the two common push protocols from encoder software to an ingest server) to an ingest point, which segments in real time (1 to 2 second chunks), writes a rolling playlist, and publishes it; the DVR window is the last N minutes of segments. Latency comes from segment length plus player buffer, so a 6-second segment with three buffered segments is 18 seconds behind. For lower latency, use chunked transfer and partial segments, or WebRTC for sub-second interactive use, at much higher cost per viewer.

### How does seeking work in the middle of a stream?

The player reads the segment durations from the manifest and computes the segment containing the target time, then requests that segment and one or two after it. The manifest lists every segment's duration, so the mapping is arithmetic. For fast scrubbing, thumbnail sprites and WebVTT thumbnails give a preview without decoding video.

### How do you deal with DRM and piracy?

Encrypt each rendition with a content key (typically AES-128 for HLS or CENC for DASH), keep the key in a licence server, and require a licence request with the playback token before the player can decrypt. Rotate keys per title and revoke them on abuse. No design stops screen recording; the goal is to make bulk downloading hard rather than impossible. Watermarking per viewer helps trace leaks.

### What happens if a transcoding worker dies mid-chunk?

The message stays unacknowledged and is redelivered after its visibility timeout — the window the queue waits before assuming the worker died and handing the message to another — and the chunk task is idempotent because the output key is fixed, so the retry overwrites a partial object. A chunk task that fails repeatedly (corrupt source range, unsupported codec) goes to a dead-letter queue and marks the rendition `failed`, and the video still publishes with the renditions that succeeded.

### How would you cut the cost in half?

Attack the three biggest items: storage (tier by views, delete unviewed 4K rungs, keep one master), CPU (encode at the lowest quality target that still looks right with per-title ladders, use newer codecs like AV1 for the top rungs where the saving justifies the encode cost), and egress (push more traffic to cheaper CDN tiers or your own appliances, and cap the highest rung on mobile networks).

## Go deeper

- [Apple, HLS authoring specification](https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices): the segment durations, bitrate ladder, and playlist rules Apple expects players to handle.
- [DASH-IF, Guidelines for implementation](https://dashif.org/guidelines/): the MPD structure and adaptive switching rules, with the CMAF alignment requirements.
- [Netflix Technology Blog, Per-Title Encode Optimization](https://netflixtechblog.com/per-title-encode-optimization-7e99442b62a2): how per-title ladders are chosen from measured quality curves.
- [MDN, HTTP range requests](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/Range_requests): the mechanics of byte ranges for seeking and resuming.
- [AWS docs, S3 data durability](https://docs.aws.amazon.com/AmazonS3/latest/userguide/DataDurability.html): what object storage actually promises, and how replication differs from durability.

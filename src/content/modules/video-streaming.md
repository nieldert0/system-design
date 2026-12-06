---
slug: video-streaming
title: Design a video streaming service
section: case-studies
upgraded: true
socratic: true
readFirst:
  - object-storage
  - cdn
  - queues-and-back-pressure
sources:
  - id: wiki-abr
    title: Wikipedia, Adaptive bitrate streaming
    url: https://en.wikipedia.org/wiki/Adaptive_bitrate_streaming
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-hls
    title: Wikipedia, HTTP Live Streaming
    url: https://en.wikipedia.org/wiki/HTTP_Live_Streaming
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-dash
    title: Wikipedia, Dynamic Adaptive Streaming over HTTP
    url: https://en.wikipedia.org/wiki/Dynamic_Adaptive_Streaming_over_HTTP
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-transcode
    title: Wikipedia, Transcoding
    url: https://en.wikipedia.org/wiki/Transcoding
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-cdn
    title: Wikipedia, Content delivery network
    url: https://en.wikipedia.org/wiki/Content_delivery_network
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-codec
    title: Wikipedia, Video codec
    url: https://en.wikipedia.org/wiki/Video_codec
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: Why is an uploaded video transcoded into several renditions?
    options:
      - So each device and connection gets a size and bitrate it can play
      - So the original file can be deleted the moment it arrives
      - So the video can be stored in a relational database table
      - So the upload finishes faster on the user's own phone
    correct: 0
    explanation: A phone on 3G and a TV on fibre need very different resolutions and bitrates.
  - prompt: What does adaptive bitrate streaming let the player do?
    options:
      - Switch quality between segments as bandwidth changes
      - Download the whole video once before it starts
      - Re-encode the video on the device while playing
      - Keep one open connection to a single server
    correct: 0
    explanation: The player measures throughput and buffer, and picks the next segment's rendition accordingly.
  - prompt: Why split a video into chunks before transcoding?
    options:
      - Many encoders work in parallel and a crash redoes one chunk
      - Encoders refuse any file longer than a few seconds
      - Chunks need no compression at all after splitting
      - It lets viewers skip the upload step entirely
    correct: 0
    explanation: A 2-hour film finishes in minutes when thousands of chunks encode at once.
  - prompt: What serves almost all video bytes to viewers?
    options:
      - CDN edge servers close to the viewers
      - The origin object store in one region
      - The API servers behind the load balancer
      - The metadata database's read replicas
    correct: 0
    explanation: Segments are static files that cache perfectly at the edge; origin sees only misses.
  - prompt: What is in an HLS or DASH manifest?
    options:
      - The list of renditions and the URLs of their segments
      - The full encoded video for every resolution
      - The viewer's watch history and preferences
      - The encryption keys for every single segment
    correct: 0
    explanation: The player reads the manifest, then fetches segments over plain HTTP.
  - prompt: Why does a large service store popular and unpopular videos differently?
    options:
      - A few videos get most views; the long tail is rarely watched
      - Unpopular videos must be deleted after a month by law
      - Popular videos are always longer than the others
      - CDNs can only cache videos older than a year
    correct: 0
    explanation: Popular titles are pushed to edges and kept in every rendition; the tail can use fewer renditions and colder storage.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import PresignedUploadFlow from '#lib/diagrams/PresignedUploadFlow.svelte';
	import TranscodePipelineFlow from '#lib/diagrams/TranscodePipelineFlow.svelte';
	import CdnPullFlow from '#lib/diagrams/CdnPullFlow.svelte';
</script>

A video streaming service lets people upload videos and lets millions watch them smoothly on any device and connection. YouTube, Netflix and Twitch are the famous examples. This walk-through follows the steps from [How to approach a design interview](/modules/approach-a-design-interview) and reuses [object storage](/modules/object-storage), [CDNs](/modules/cdn) and [queues](/modules/queues-and-back-pressure).

## What it is

The system has two very different halves:

- **The upload pipeline** takes one large file, checks it, and turns it into many small files at several qualities. It is write-heavy, CPU-heavy and can take minutes.
- **The playback path** serves those small files to viewers worldwide. It is read-heavy, bandwidth-heavy and must start in a second or two.

Almost every decision follows from one fact: bandwidth, not compute or storage, is the dominant cost and the dominant scaling problem. A good design gets video bytes out of your data centre and onto networks close to viewers.

## Requirements

**Step 1, pin down scope.** Ask, then state assumptions.

Functional requirements:

- Users upload videos (up to a few GB).
- Viewers watch on phones, laptops and TVs, with quality that adapts to their connection.
- Viewers can seek, pause and resume.
- Basic metadata: title, description, view counts.

Non-functional requirements:

- **Smooth playback:** start in under 2 seconds and rarely stall (rebuffer).
- **Scale:** 100 million daily active viewers; 500,000 uploads a day.
- **Availability:** playback must survive data-centre and network failures.
- **Cost:** bandwidth is the biggest bill, so minimise bytes served from origin.

Out of scope: live streaming (see the follow-ups), recommendations, comments, and DRM details.

## Capacity estimates

See [Back-of-the-envelope numbers](/modules/back-of-the-envelope).

- **Watch time.** 100 million viewers × 25 minutes a day = 2.5 billion minutes watched a day.

<Checkpoint
	prompt="On average, how many million people are watching at the same moment? (1,440 minutes in a day.)"
	answer={1.74}
	unit="million viewers"
	tolerance={0.05}
	nudge="Total minutes watched per day, divided by minutes in a day."
	explanation="2,500,000,000 ÷ 1,440 ≈ 1,740,000 concurrent viewers on average, and about 3× that in the evening peak."
/>

- **Egress.** At an average of 3 Mbit/s per stream, 1.74 million × 3 Mbit/s ≈ **5.2 Tbit/s** on average, around 15 Tbit/s at peak. No single data centre serves that; a CDN must.
- **Upload storage.** 500,000 uploads a day × 5 minutes average. A 1080p source at 8 Mbit/s is 8 × 300 s ÷ 8 = 300 MB, so about **150 TB a day** of originals.
- **Renditions.** A ladder of 0.4, 0.8, 1.5, 3 and 6 Mbit/s adds up to 11.7 Mbit/s; for 300 seconds that is about 440 MB per video, or **about 220 TB a day**. Encoded copies outweigh the originals.
- **Transcoding.** Cut each video into 4-second chunks: 75 chunks × 5 renditions = **375 encode jobs per video**, about 190 million jobs a day.

## API

```http
POST /v1/videos
{ "title": "My trip", "size_bytes": 312000000, "content_type": "video/mp4" }

201 Created
{ "video_id": "v_91c2", "upload_url": "https://uploads.example.com/...signed...",
  "status": "uploading" }
```

The client uploads straight to object storage with the signed URL, in parts, and then calls:

```http
POST /v1/videos/:id/complete
GET  /v1/videos/:id            -> metadata, status, manifest URL
```

Playback uses plain HTTP against the CDN, not the API:

```http
GET https://cdn.example.com/v_91c2/master.m3u8
GET https://cdn.example.com/v_91c2/720p/seg_00042.m4s
```

## Data model

```sql
CREATE TABLE videos (
  id            TEXT PRIMARY KEY,
  owner_id      BIGINT NOT NULL,
  title         TEXT NOT NULL,
  status        TEXT NOT NULL,      -- uploading, processing, ready, failed
  duration_s    INT,
  source_key    TEXT,               -- object storage key of the original
  manifest_key  TEXT,               -- master manifest once ready
  created_at    TIMESTAMP NOT NULL
);

CREATE TABLE transcode_jobs (
  video_id   TEXT NOT NULL,
  chunk      INT  NOT NULL,
  rendition  TEXT NOT NULL,         -- e.g. 720p-3000k
  status     TEXT NOT NULL,         -- queued, running, done, failed
  attempts   INT  NOT NULL DEFAULT 0,
  PRIMARY KEY (video_id, chunk, rendition)
);
```

Video bytes never touch the database. Originals, segments and manifests live in object storage under keys like `v_91c2/720p/seg_00042.m4s`. View counts are high-volume writes and go to a separate counter store or a stream aggregated in batches.

## High-level design

**Step 2, draw the boxes.** Upload: client → API → object storage → transcoding pipeline → object storage. Playback: player → CDN edge → origin (object storage) on a miss. Metadata lives in a database behind a cache.

**Upload.** The API checks the user and returns a pre-signed URL; the client sends the file directly to object storage, so gigabytes never pass through your servers. <Src id="wiki-transcode" />

<PresignedUploadFlow />

**Transcoding.** When the upload completes, the pipeline validates the file, splits it into chunks, and queues one job per chunk per rendition. A large pool of encoders works through the queue in parallel. When all jobs for a video are done, a final step writes the manifests and marks the video ready. <Src id="wiki-transcode" />

<TranscodePipelineFlow />

**Playback.** The player fetches the manifest, then segment after segment from the nearest CDN edge. A miss at the edge pulls the segment from origin once and caches it for everyone after. <Src id="wiki-cdn" />

<CdnPullFlow />

## How it works

### Codecs, renditions and the bitrate ladder

A **codec** such as H.264, H.265 or AV1 compresses video; newer codecs need fewer bits for the same quality but more CPU to encode and are not supported on every device. <Src id="wiki-codec" /> **<Term id="transcoding">Transcoding</Term>** decodes the upload and re-encodes it into a **ladder** of renditions: for example 240p at 0.4 Mbit/s up to 1080p at 6 Mbit/s and 4K at 16 Mbit/s. Many services encode popular content in more than one codec and serve the best one each device supports.

### Adaptive bitrate streaming

Each rendition is cut into short **segments** of 2 to 6 seconds, all aligned at the same timestamps. A **manifest** (an `.m3u8` playlist for HLS, an `.mpd` file for DASH) lists the renditions and their segment URLs. <Src id="wiki-hls" /> <Src id="wiki-dash" />

The player downloads segments one at a time over ordinary HTTP. After each one it measures how fast it arrived and how full its buffer is, and picks the rendition for the next segment: up when bandwidth is plentiful, down before the buffer runs dry. That is **<Term id="adaptive-bitrate">adaptive bitrate streaming</Term>** (ABR). <Src id="wiki-abr" /> Because segments are aligned, switching is seamless. Because they are plain static files, any CDN can cache them.

<SocraticStep
	label="Predict the stall"
	prompt="A player always requests the 1080p rendition (6 Mbit/s). A viewer on a train drops to 2 Mbit/s for 30 seconds. With a 10-second buffer, what happens?"
	options={[
		'The buffer drains and playback stalls, since segments arrive slower than real time',
		'Nothing; the CDN compresses segments further on the fly to fit',
		'The video skips ahead, so playback stays smooth but loses footage'
	]}
	correct={0}
	nudge="Each 4-second segment at 6 Mbit/s takes how long to download at 2 Mbit/s?"
	devilsAdvocate={{
		prompt: 'So should players always pick the lowest rendition to be safe?',
		options: [
			'No; pick the highest the measured bandwidth and buffer allow',
			'Yes; low quality is better than any risk of a stall'
		],
		correct: 0,
		note: 'Viewers leave over both stalls and blurry video. ABR players climb when the buffer is healthy and drop early when throughput falls.'
	}}
>

A 4-second segment at 6 Mbit/s is 24 Mbit; at 2 Mbit/s it takes 12 seconds to download. Each segment costs 8 seconds more than it plays, so a 10-second buffer is gone after two segments and the video freezes. An ABR player would have dropped to 1.5 Mbit/s after the first slow segment and kept playing.

</SocraticStep>

## Deep dives

### 1. A transcoding pipeline that scales and survives

Encoding a 2-hour film in one process takes hours. Splitting it into 4-second chunks gives 1,800 chunks per rendition; with enough encoders, all of them run at once and the film is ready in minutes. The steps:

1. **Validate.** Check the format, duration and content policy before spending compute.
2. **Split.** Cut on keyframes so each chunk decodes on its own.
3. **Fan out.** Queue one job per chunk per rendition. The `transcode_jobs` table tracks each one.
4. **Encode.** Workers pull jobs, encode, write the segment to object storage, and acknowledge. A crashed worker never acknowledges, so the queue redelivers the job after a timeout. Writes are idempotent (same key, same output), so a retry is harmless.
5. **Assemble.** When the last job for a video completes, write the manifests and set `status = ready`.

Encoders are the biggest compute cost, so they run on cheaper spot or preemptible machines where a lost worker only means a retried chunk. Prioritise: a new upload from a creator with millions of followers goes ahead of a backlog of re-encodes.

### 2. Delivering bytes: the CDN does the work

At 5 to 15 Tbit/s, the CDN is the system. Segments are immutable (a segment key never changes content), so they can be cached for a long time. With a 95% edge hit ratio, origin serves about 5% of 5.2 Tbit/s, roughly 260 Gbit/s on average: still large, which is why big services add a **mid-tier cache** (a regional shield between edges and origin) so a miss at 100 edges becomes one request to origin. <Src id="wiki-cdn" />

The largest services go further and place their own cache servers inside internet providers' networks (Netflix calls this Open Connect), filling them overnight with what each region is expected to watch.

### 3. Popular videos vs the long tail

Views are very uneven: a small share of videos gets most of the watch time, and most uploads are rarely watched. Treat them differently:

- **Popular:** encode every rendition and several codecs, push to edges ahead of demand, keep in hot storage.
- **Long tail:** encode a smaller ladder at first; encode more renditions only if views grow. Move originals to colder [object storage](/modules/object-storage) classes after a while.

This saves both encoding compute and storage, the two costs that grow with uploads rather than with views.

### 4. Start-up time and seeking

To start fast, the player begins with a modest rendition and short first segments, then climbs. The manifest and first segments of popular videos are already at the edge. Seeking jumps straight to the segment for the target time; with 4-second segments, the player never downloads more than 4 seconds it does not need. Thumbnails for the scrub bar are a separate small image sprite, generated during transcoding.

## Bottlenecks and scaling

- **Egress bandwidth.** The dominant cost. Maximise CDN hit ratio with long cache lifetimes on immutable segments, a mid-tier shield, and pre-positioning popular titles.
- **Transcoding backlog.** Upload spikes (a big event) can swamp encoders. The queue absorbs them; autoscale encoders on queue depth, and prioritise by expected views. See [Queues and back-pressure](/modules/queues-and-back-pressure).
- **Metadata reads.** Every play reads the video's metadata; cache it, since it rarely changes once the video is ready.
- **View counts.** Hundreds of thousands of increments a second: send events to a stream and aggregate, rather than updating a database row per view.
- **Origin failures.** Store segments in multi-zone object storage; CDNs keep serving cached segments even if origin is briefly unreachable.
- **Storage growth.** About 370 TB a day of originals and renditions. Use lifecycle rules, drop unused renditions for cold videos, and consider re-encoding old popular content with newer codecs to cut its delivery cost.

## Trade-offs

- **More renditions vs cost:** a richer ladder gives smoother quality changes but multiplies encoding and storage.
- **Newer codecs vs reach:** AV1 or H.265 cut bandwidth, but take more encode CPU and not every device decodes them, so you store several versions.
- **Segment length:** short segments adapt and start faster; long segments mean fewer requests and better compression.
- **Commercial CDN vs own edge:** buying CDN capacity is simple; building your own inside ISPs is cheaper only at enormous scale.
- **Encode everything vs on demand:** encoding the full ladder up front costs compute on videos nobody watches; encoding on demand saves it but risks slow first plays.

## Interview tips

- Split the design into upload pipeline and playback path immediately.
- Do the bandwidth arithmetic; it shows why the CDN is the heart of the design.
- Explain ABR: renditions, aligned segments, manifest, player-side switching.
- Make the transcoding pipeline parallel and retry-safe with chunks, a queue and idempotent outputs.
- Mention popular vs long-tail handling for cost.

**Common mistakes:**

- Streaming video through the API servers.
- Serving one fixed-quality file to everyone.
- Transcoding a whole video in one job.
- Updating a view-count row on every play.

## Common follow-up questions

### How would you change this for live streaming?

<FollowUpProbe>

The pipeline must keep up in real time. The broadcaster sends a stream (often over RTMP or SRT) to an ingest server that transcodes each few-second segment as it arrives and appends it to a manifest that keeps growing. Viewers' players poll the manifest for new segments. Latency is the new constraint: shorter segments and low-latency HLS bring delay from 20 to 30 seconds down to a few seconds, at more requests and less compression.

</FollowUpProbe>

### How do you protect paid content?

<FollowUpProbe>

Encrypt segments and serve keys only to authorised players through a DRM licence service (Widevine, FairPlay, PlayReady), so a copied segment is useless. Pair that with signed, expiring CDN URLs or cookies so only logged-in viewers can fetch segments at all.

</FollowUpProbe>

### How would you resume an upload that fails at 90%?

<FollowUpProbe>

Use multipart upload: the client sends the file in parts, and each finished part is kept. After a failure it asks which parts arrived and sends only the rest. With 10 MB parts, a dropped connection costs at most one part, not the whole file.

</FollowUpProbe>

### How do you count views accurately at this scale?

<FollowUpProbe>

Players send view events to a stream; a stream processor deduplicates (one view per viewer per video per time window), filters bots, and aggregates counts in short windows into a counter store. The number shown is a little behind real time, which viewers do not notice, and the database never sees per-view writes.

</FollowUpProbe>

## Go deeper

- [Netflix Technology Blog, Per-title encode optimization](https://netflixtechblog.com/per-title-encode-optimization-7e99442b62a2): tailoring the bitrate ladder to each video.
- [Netflix Open Connect](https://openconnect.netflix.com/en/): caches placed inside ISP networks.
- [Apple, HTTP Live Streaming](https://developer.apple.com/streaming/): the HLS specification and authoring guidance.
- [Wikipedia, Adaptive bitrate streaming](https://en.wikipedia.org/wiki/Adaptive_bitrate_streaming): how players choose renditions.

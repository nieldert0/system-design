---
slug: object-storage
title: Object storage
section: databases
upgraded: true
socratic: true
readFirst:
  - sql-vs-nosql
  - cdn
sources:
  - id: wiki-obj
    title: Wikipedia, Object storage
    url: https://en.wikipedia.org/wiki/Object_storage
    license: CC BY-SA 4.0
    use: reworded
  - id: primer
    title: The System Design Primer, SQL tuning (avoid storing large BLOBs)
    url: https://github.com/donnemartin/system-design-primer#sql-tuning
    license: CC BY 4.0
    use: copied
  - id: wiki-s3
    title: Wikipedia, Amazon S3
    url: https://en.wikipedia.org/wiki/Amazon_S3
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-erasure
    title: Wikipedia, Erasure code
    url: https://en.wikipedia.org/wiki/Erasure_code
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-block
    title: Wikipedia, Block-level storage
    url: https://en.wikipedia.org/wiki/Block-level_storage
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: What is object storage?
    options:
      - A relational database tuned for storing very large rows
      - Whole objects addressed by key, with metadata, in a flat namespace
      - A virtual disk that is attached to a single virtual machine
      - An in-memory cache that spills to disk when it gets full
    correct: 1
    explanation: S3, Google Cloud Storage and Azure Blob Storage all store whole objects under keys in buckets.
  - prompt: Where should user-uploaded photos usually live?
    options:
      - In a BLOB column in the main database
      - In object storage, with the key in the database
      - On the local disk of the app server that got them
      - In Redis, so they can be served quickly
    correct: 1
    explanation: Avoid storing large BLOBs in the database; store the location of the object instead.
  - prompt: How do you change one byte of a 2 GB object?
    options:
      - Seek to the byte and overwrite it in place
      - Write a new version of the whole object
      - Run an UPDATE statement against the bucket
      - Append a patch that the store merges later
    correct: 1
    explanation: Objects are written whole. Data that changes in small pieces belongs in a database or on a block device.
  - prompt: How can clients upload large files without passing them through your servers?
    options:
      - Stream them over a WebSocket to the app server
      - Use a short-lived pre-signed URL for one key
      - Give every client the bucket's access keys
      - Make the bucket publicly writable for uploads
    correct: 1
    explanation: A pre-signed URL grants time-limited permission for one operation on one key, signed by your server.
  - prompt: Why do large stores use erasure coding instead of three full copies?
    options:
      - Similar durability for much less raw disk
      - It makes every single read faster
      - It removes the need for spare disks
      - It lets objects be edited in place
    correct: 0
    explanation: Splitting an object into data and parity fragments survives several lost disks at around 1.4× overhead instead of 3×.
  - prompt: Why is a 5 GB video uploaded with multipart upload?
    options:
      - A failed part is retried alone and parts go in parallel
      - Object stores refuse any request larger than 1 MB
      - It compresses the video before it is stored
      - It makes the object editable after upload
    correct: 0
    explanation: Parts upload in parallel and independently, so a dropped connection costs one part, not the whole file.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import PresignedUploadFlow from '#lib/diagrams/PresignedUploadFlow.svelte';
</script>

Object storage is where large files live: images, videos, backups, logs, data-lake tables. It is cheap, very durable and scales almost without limit, but you cannot edit an object in place, and each request is slower than a local disk. Knowing where those limits bite is what separates "put it in S3" from a design that works.

## What it is

**<Term id="object-storage">Object storage</Term>** keeps data as whole objects. Each object has its data, some metadata and a unique key, and lives in a flat namespace (a bucket) rather than a folder tree. Amazon S3, Google Cloud Storage and Azure Blob Storage are common examples, and MinIO and Ceph offer the same model on your own hardware. <Src id="wiki-obj" />

It helps to place it next to the other two kinds of storage: <Src id="wiki-block" />

- **Block storage** is a raw disk (an EBS volume, a local SSD). One machine mounts it, a filesystem or database sits on top, and any byte can be rewritten. Lowest <Term id="latency">latency</Term>, but tied to one host and sized in advance.
- **File storage** (NFS, EFS) shares a folder tree between machines, with locks, renames and partial writes. Convenient, but hard to scale to billions of files.
- **Object storage** gives up in-place edits, renames and real directories in exchange for an HTTP API, practically unlimited size and very high durability.

The "folders" you see in a bucket browser are an illusion: `photos/2026/cat.jpg` is one key that happens to contain slashes, and the console groups keys by prefix. Renaming a "folder" means copying and deleting every object under it.

## How it works

### The API: put, get, delete, list

You `PUT` an object under a key, `GET` it back by key (optionally a byte range), `DELETE` it, and `LIST` keys by prefix. There is no in-place edit: to change an object you write a new one under the same key, which replaces it whole. Metadata such as content type, cache headers and custom tags travel with the object. <Src id="wiki-obj" />

Databases should not hold large files. Avoid storing large BLOBs, store the location of where to get the object instead. <Src id="primer" /> The database row keeps the key, size, owner and checksum; the bytes live in the bucket.

Since late 2020, S3 gives strong read-after-write consistency: once a `PUT` returns, any `GET` or `LIST` sees the new object. Older guides describe eventual consistency for overwrites and listings; that changed, but other stores and S3-compatible systems may still differ, so check before you rely on it. <Src id="wiki-s3" />

### Durability: replication and erasure coding

Behind the API, the service splits and copies each object across many disks and, in most regions, across several data centers (availability zones). That is how providers quote durability figures such as eleven nines (99.999999999%) per year. <Src id="wiki-s3" />

The simple way is <Term id="replication">replication</Term>: three full copies, so three disks can hold the object and two can fail. It costs 3× the raw disk. Large stores mostly use **erasure coding** instead. The object is cut into *k* data fragments and the system computes *m* parity fragments; any *k* of the *k + m* rebuild the object. With 10 data and 4 parity fragments, any 4 can be lost, and the overhead is 14 / 10 = 1.4×. <Src id="wiki-erasure" />

The trade is CPU and repair traffic: reading a lost fragment back means fetching *k* others and recomputing. That is fine for large, rarely rewritten objects, which is exactly what object storage holds.

### Uploads: pre-signed URLs and multipart

Sending every upload through your app servers wastes their bandwidth and memory. Instead, a typical upload flow:

1. The client asks your API for permission to upload.
2. The API checks who the user is and returns a short-lived **pre-signed URL** for one key.
3. The client uploads the file directly to object storage.
4. The API saves the key and metadata in the database (after the client confirms, or when the bucket emits an "object created" event).
5. Reads go through a <Term id="cdn">CDN</Term> with object storage as the origin.

<PresignedUploadFlow />

A pre-signed URL embeds the operation, the key, an expiry and a signature made with your server's credentials. Whoever holds it can do that one thing until it expires, so keep expiries short (minutes) and never sign a key the user chose freely.

Large files use **multipart upload**: the client splits the file into parts, uploads them in parallel, and then asks the store to stitch them into one object. A dropped connection costs one part, not the whole file. On S3, parts are at least 5 MB (except the last), and one upload can have up to 10,000 parts. <Src id="wiki-s3" /> Abandoned multipart uploads still take space until you abort them, so add a lifecycle rule that cleans them up.

### Storage classes, lifecycle and versioning

Not all data is read equally often. Storage classes trade storage price against retrieval cost and speed: a hot class for data read daily, an infrequent-access class that is cheaper to keep but charges per retrieval, and archive classes (such as S3 Glacier) that are cheapest to keep but can take minutes to hours to restore. **Lifecycle rules** move objects between classes by age, for example "after 30 days go to infrequent access, after a year go to archive, after seven years delete". <Src id="wiki-s3" />

**Versioning** keeps every past version of an object when it is overwritten or deleted. It protects against bugs and ransomware that overwrite data, at the cost of paying to store old versions, so pair it with a rule that expires non-current versions after a while.

<SocraticStep
	label="Predict the bill"
	prompt="A team moves 500 TB of logs to the archive class to save money. A month later, an incident review needs to scan all of them twice. What surprises them?"
	options={[
		'Archive retrieval is slow and charged per GB, so the scans cost more than the savings',
		'Archive objects are deleted after 30 days, so the logs are gone',
		'Nothing, because archive classes cost less for every operation'
	]}
	correct={0}
	nudge="Cheap to keep is one half of the price. What does it cost to get the data back out?"
	devilsAdvocate={{
		prompt: 'So should logs never go to an archive class?',
		options: [
			'Archive data you rarely read; keep the recent window hot',
			'Never archive; standard storage is always cheaper overall'
		],
		correct: 0,
		note: 'Most log reads hit the last few weeks. Keep that window in a hot class, archive the rest, and budget for the rare full restore.'
	}}
>

Colder classes are cheaper per GB-month because the provider expects you not to read the data. They charge for retrieval, often have a minimum storage duration, and archive tiers need a restore step before you can read at all. Pick the class from the read pattern, not only from the size.

</SocraticStep>

## Worked example

A photo-sharing app gets 10 million uploads a day, averaging 2 MB each after resizing.

- New data per day: 10,000,000 × 2 MB = 20,000,000 MB = **20 TB** (using 1 TB = 1,000,000 MB).
- New data per year: 20 TB × 365 = **7,300 TB**, about 7.3 PB.

<Checkpoint
	prompt="If the store kept three full copies of every object, how many TB of raw disk would one day of uploads use?"
	answer={60}
	unit="TB"
	tolerance={0}
	nudge="Multiply one day of logical data by the number of copies."
	explanation="20 TB × 3 copies = 60 TB of raw disk per day."
/>

With 10 + 4 erasure coding, the same day uses 20 TB × 1.4 = **28 TB**, saving 32 TB of disk every day while surviving four lost fragments instead of two lost copies. That is why providers can sell durable storage cheaply.

Now the request side. If the average photo is viewed 50 times, that is 500 million `GET`s a day, or 500,000,000 / 86,400 ≈ **5,800 reads per second** on average, more at peak. Object stores handle that, but each request is billed and each one is tens of milliseconds away. A <Term id="cdn">CDN</Term> in front with a 95% <Term id="hit-ratio">hit ratio</Term> cuts origin reads to about 290 per second and serves the rest from edges near users.

Finally, the lifecycle. Most photos are viewed in their first week. A rule that moves photos older than 90 days to an infrequent-access class cuts the per-GB price of most of the 7.3 PB, while recent photos stay hot.

## In the real world

- **Amazon S3** launched in 2006 and became the default model; Google Cloud Storage, Azure Blob Storage, Cloudflare R2 and MinIO all speak an S3-compatible API, so the same client code often works against each. <Src id="wiki-s3" />
- **Data lakes** keep tables as Parquet files in buckets and query them with engines such as Spark, Trino or Athena. Table formats like Apache Iceberg and Delta Lake add transactions on top, because the store itself only offers whole-object writes.
- **Backups and databases** use object storage as the cheap durable tier: Postgres write-ahead log archiving, snapshot exports and many streaming systems' tiered storage all push older data to buckets.
- **Public-bucket leaks** are a common breach: a bucket left world-readable exposes everything in it. Providers now block public access by default, and serving through a CDN with signed URLs keeps the bucket itself private.

## Trade-offs

- **Cheap and durable at any scale,** but higher <Term id="latency">latency</Term> per request than a local disk or a database row, and every request is billed.
- **Whole-object writes only.** Fine for media, backups and logs, wrong for data that changes in small pieces; put that in a database or on block storage.
- **Simple key lookups.** Listing by prefix works, but searching by owner, date or tag needs the database or an index you maintain.
- **Storage classes** trade a lower monthly price for slower or pricier retrieval; the wrong class for the read pattern costs more, not less.
- **Replication vs erasure coding.** Copies are simple and fast to repair; erasure coding saves most of the disk but costs CPU and repair traffic.
- **Direct uploads** take load off your servers but move trust to the URL you sign, so expiries, key choice and size limits matter.

## Interview tips

- Any time users upload media, put it in object storage and the key in the database.
- Use pre-signed URLs so big files skip your servers, and multipart for anything large.
- Put a CDN in front for reads, and use lifecycle rules to move old data to colder classes.
- Do the size math: uploads per day × average size, then decide copies vs erasure coding and hot vs cold.

**Common mistakes:**

- Storing images as BLOBs in the main database.
- Saving uploads on an app server's local disk, which breaks <Term id="stateless">stateless</Term> scaling.
- Treating a bucket like a filesystem: renaming "folders" or appending to a log object.
- Archiving data that is still read often, then paying more to retrieve it.

## Common follow-up questions

### How do you keep the database and the bucket in sync?

<FollowUpProbe>

Treat the bucket as the source of bytes and the database as the source of truth about which objects matter. Write the object first under a fresh key, then commit the database row; if the row never commits, the object is an orphan that a cleanup job can delete later. Many teams also listen for "object created" events from the bucket to mark uploads complete, and use lifecycle rules to remove uploads that never got a row.

</FollowUpProbe>

### Why not put user photos on a shared filesystem like NFS?

<FollowUpProbe>

It works at small scale, but shared filesystems struggle with billions of files, cost more per GB, and live in one region. Object storage gives HTTP access that a CDN can cache, built-in durability across data centers and per-object permissions through signed URLs. Use a filesystem when software needs real file semantics such as locks, renames and partial writes.

</FollowUpProbe>

### How do you prevent abuse of pre-signed upload URLs?

<FollowUpProbe>

Sign only after you have authenticated the user, choose the key on the server (for example a random ID under the user's prefix), and keep the expiry short. Restrict the content type and maximum size in the signed policy where the store supports it. After upload, scan or validate the file before marking it live, because the client could send anything.

</FollowUpProbe>

### How do you serve private files through a CDN?

<FollowUpProbe>

Keep the bucket private and let only the CDN read from it. The app then gives users signed CDN URLs or signed cookies that expire, so the edge checks the signature before serving. This keeps cache hits fast while still letting you revoke access by letting the signatures expire.

</FollowUpProbe>

## Go deeper

- [Amazon S3 User Guide, Uploading objects using presigned URLs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/PresignedUrlUploadObject.html): the canonical direct-upload pattern.
- [Amazon S3 User Guide, Multipart upload overview](https://docs.aws.amazon.com/AmazonS3/latest/userguide/mpuoverview.html): part sizes, limits and cleanup.
- [Amazon S3 strong consistency announcement](https://aws.amazon.com/s3/consistency/): what changed in 2020 and what it guarantees.
- [Wikipedia, Erasure code](https://en.wikipedia.org/wiki/Erasure_code): the math behind cheap durability.

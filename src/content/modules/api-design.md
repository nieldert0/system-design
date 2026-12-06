---
slug: api-design
title: 'API design: REST, gRPC and GraphQL'
section: communication
upgraded: true
socratic: true
readFirst:
  - http-https-tls
sources:
  - id: primer
    title: The System Design Primer, RPC and REST
    url: https://github.com/donnemartin/system-design-primer#remote-procedure-call-rpc
    license: CC BY 4.0
    use: copied
  - id: wiki-graphql
    title: Wikipedia, GraphQL
    url: https://en.wikipedia.org/wiki/GraphQL
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-grpc
    title: Wikipedia, gRPC
    url: https://en.wikipedia.org/wiki/GRPC
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: REST is focused on exposing what?
    options:
      - Behaviours
      - Data, as resources identified by URIs
      - Database tables directly
      - Binary streams only
    correct: 1
    explanation: RPC exposes behaviours; REST exposes resources.
  - prompt: Which REST call reads a person's items?
    options:
      - GET /readUsersItemsList?personid=1234
      - GET /persons/1234/items
      - POST /persons/items/read
      - DELETE /persons/1234
    correct: 1
    explanation: REST nests resources in the path and uses the verb for the action.
  - prompt: Why is gRPC popular for internal service-to-service calls?
    options:
      - Browsers support it natively everywhere
      - It is fast, with compact binary messages over HTTP/2 and generated typed clients
      - It needs no schema
      - It is easier to cache on CDNs
    correct: 1
    explanation: Protobuf schemas and HTTP/2 make it efficient; public APIs still favour REST.
  - prompt: What problem does GraphQL mainly solve?
    options:
      - Encryption
      - Over- and under-fetching; the client asks for exactly the fields it needs in one request
      - Database sharding
      - DNS lookups
    correct: 1
    explanation: REST views often need several round trips or return unused fields.
  - prompt: Why prefer cursor pagination over offset pagination for a large, changing feed?
    options:
      - Offsets are not allowed in SQL
      - Cursors stay stable when rows are inserted and do not slow down on deep pages
      - Cursors return more data
      - Offsets need GraphQL
    correct: 1
    explanation: OFFSET 100000 scans and skips rows, and new inserts shift pages.
  - prompt: A client retries a POST /payments after a timeout. How do you avoid charging twice?
    options:
      - Use GET instead
      - Require an idempotency key and return the stored result for repeats
      - Disable retries
      - Use UDP
    correct: 1
    explanation: The server remembers each key and replays the first result.
  - prompt: How should you ship a breaking change to a public API?
    options:
      - Change the existing endpoint in place
      - Release a new version (e.g. /v2) and keep the old one until clients move
      - Rename the domain
      - Remove fields silently
    correct: 1
    explanation: Versioning lets old clients keep working.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import RestVsGraphqlFlow from '#lib/diagrams/RestVsGraphqlFlow.svelte';
</script>

An API is the contract between services and clients. Picking the right paradigm (REST, gRPC, or GraphQL) is only half the job — production APIs stand or fall on pagination, idempotency, versioning, webhooks, and backwards compatibility.

## What it is

- **<Term id="rest">REST</Term>** is an architectural style enforcing a client/server model where clients act on resources identified by URIs using standard HTTP verbs (`GET`, `POST`, `PUT`, `PATCH`, `DELETE`). Communication is stateless and integrates naturally with HTTP caching and CDNs. <Src id="primer" />
- **<Term id="rpc">RPC</Term>** lets a client invoke a remote procedure as if it were a local function call, abstracting away network serialization. **gRPC** is Google's modern RPC framework: services and payloads are defined in `.proto` (Protocol Buffers) schemas, strongly typed clients/servers are code-generated across languages, and calls run over <Term id="http">HTTP</Term>/2 with unary and bidirectional streaming support. <Src id="primer" /> <Src id="wiki-grpc" />
- **GraphQL** is a query language and runtime for APIs. Instead of fixed resource endpoints, the client sends one structured query naming the exact fields and nested relations it needs, and the server returns that exact JSON shape. <Src id="wiki-graphql" />

<RestVsGraphqlFlow />

## How it works

### REST vs. RPC call shapes

Four qualities of a clean RESTful interface: <Src id="primer" />

- **Identify resources (URI)** — use noun paths (`/persons/1234/items`) rather than verb paths (`/getItems`).
- **Change state with HTTP verbs** — `GET` reads, `POST` creates, `PUT` replaces, `PATCH` partially updates, `DELETE` removes.
- **Self-descriptive status codes** — use standard HTTP codes (`200`, `201`, `400`, `401`, `404`, `409`, `429`, `503`) rather than wrapping errors inside `200 OK`.
- **Stateless & cacheable** — every request carries all auth/context needed so any backend behind a load balancer can serve it.

| Operation             | RPC                                     | REST                      |
| --------------------- | --------------------------------------- | ------------------------- |
| Signup                | `POST /signup`                          | `POST /persons`           |
| Read a person         | `GET /readPerson?personid=1234`         | `GET /persons/1234`       |
| Read a person's items | `GET /readUsersItemsList?personid=1234` | `GET /persons/1234/items` |
| Update an item        | `POST /modifyItem`                      | `PUT /items/456`          |
| Delete an item        | `POST /removeItem`                      | `DELETE /items/456`       |

### Pagination: why cursor beats offset

Never return an unbounded list — one user with 500,000 orders would OOM your server and blow up p99 latency.

<SocraticStep
label="Spot the pagination bug"
prompt="A social feed uses SQL `OFFSET 100000 LIMIT 20` (`?page=5001&limit=20`). Users complain that scrolling deep is painfully slow AND they keep seeing duplicate posts on consecutive pages. Why do BOTH bugs happen?"
options={[
'The database must scan and discard 100,000 rows on every deep page (`O(offset)`), AND any new post inserted at the top shifts every row down so items from page N reappear on page N+1',
'SQL `OFFSET` only works on primary keys',
'Browsers cannot parse page numbers above 1,000'
]}
correct={0}
nudge="Picture 20 rows on Page 1. Before you click Next, 3 new posts are inserted at position 1. Where did rows 18, 19, and 20 just shift to?"
>

**Cursor (keyset) pagination** (`?after=eyJpZCI6OTg1fQ&limit=20`) replaces `OFFSET` with an indexed `WHERE (created_at, id) < (?, ?) ORDER BY created_at DESC, id DESC LIMIT 20`. Because the database jumps straight to the cursor in the B-tree index, page 5,000 is just as fast (`O(limit)`) as page 1, and new inserts never cause duplicate or skipped items. The trade-off is that users cannot jump directly to arbitrary "page 47" — which almost no infinite feed needs anyway.

</SocraticStep>

### Idempotency, versioning, and webhooks

- **<Term id="idempotency-key">Idempotency</Term>:** Networks time out and clients retry. `GET`, `PUT`, and `DELETE` are naturally idempotent; mutating `POST` endpoints (`POST /payments`, `POST /orders`) must accept an `Idempotency-Key` header so the server stores and replays the first outcome instead of executing twice.
- **Versioning and backwards compatibility:** Adding optional response fields or optional request parameters is backwards-compatible (safe without a new version). Removing fields, renaming keys, or changing types/semantics is a breaking change — ship it under a new major version (`/v2/...` or `API-Version: 2026-01-01` header) and keep `/v1` alive with deprecation headers (`Sunset`) until clients migrate.
- **Webhooks (server-to-server push):** Instead of forcing partners to poll `GET /payments/42` every second, let them register an HTTPS callback URL. Sign every webhook payload with an **HMAC-SHA256** header + timestamp (preventing spoofing and replay attacks), deliver asynchronously via a queue with exponential backoff, and include a unique `event_id` so receivers can process webhooks **idempotently** (since at-least-once delivery sends duplicates!).
- **Consistent error envelopes and correlation IDs:** Return one predictable JSON error shape (`code`, `message`, `details`, `request_id`) across every endpoint so SDKs can parse validation errors programmatically, and echo a `X-Request-Id` / trace ID header on every response so support engineers can jump straight to the matching distributed trace in seconds.
- **Rate limiting and bulk endpoints:** Protect public endpoints with explicit rate-limit headers (`X-RateLimit-Remaining`, `Retry-After`) and offer batch endpoints (`POST /v1/items/batch`) when partners need to update hundreds of records without firing hundreds of sequential round trips.

## Worked example

You are designing the API layer for an e-commerce platform serving three distinct callers:

1. **External third-party developers** integrating order exports and webhooks.
2. **Mobile iOS/Android & web apps** rendering a rich product screen that needs product details, seller rating, top 3 reviews, and shipping estimate in one screen load.
3. **Internal microservices** (Checkout Service calling Inventory Service and Fraud Scoring Service at 15,000 RPCs/s).

**Step 1, pick the right style per boundary.**

- **Public partner API → REST + JSON (`/v1/orders`)** with cursor pagination, `Idempotency-Key` on `POST`, `429` + `Retry-After` rate limiting, and HMAC-signed webhooks (`order.paid`). Easy for any developer with `curl`, cacheable on CDNs, and clean to version. OpenAPI (Swagger) specifications generate interactive docs and client SDKs directly from the REST contract.
- **Mobile & Web BFF (Backend-for-Frontend) → GraphQL (or tailored REST BFF endpoints).** Instead of making a mobile app on 3G fire 4 sequential REST round trips (`/products/42`, `/sellers/9`, `/products/42/reviews`, `/shipping?zip=94107`), GraphQL fetches the exact fields for all four in **1 round trip** — protected by persisted queries, max depth limit (e.g. 5), query-cost budgeting, and **DataLoader batching** so resolving 50 products doesn't fire 50 separate SQL queries (**the N+1 problem**).
- **Internal Checkout → Inventory / Fraud → gRPC over HTTP/2.** Binary Protobuf payloads are ~3–5× smaller than JSON, serialization CPU drops sharply, `.proto` files enforce strict contracts across Go/Java/Python services, and gRPC propagates `grpc-timeout` deadlines automatically. Remember to place a Layer 7 proxy (such as Envoy) between gRPC services so individual multiplexed HTTP/2 streams balance across every healthy pod rather than sticking to one backend.

<Checkpoint
	prompt="Suppose a GraphQL query fetches 50 orders, and each order's `customer` resolver runs a separate SQL query without DataLoader batching. How many total SQL queries fire for that single GraphQL request (1 for orders + 50 for customers)?"
	answer={51}
	unit="queries"
	tolerance={0.05}
	nudge="1 query fetches the 50 orders, plus 1 query per order for its customer (`1 + N`). What is 1 + 50?"
	explanation="51 SQL queries (classic N+1)! DataLoader batches all 50 customer IDs into a single `WHERE id IN (...)` query — turning 51 queries into 2."
/>

## In the real world

- **Stripe (REST + dated versions + webhooks).** Stripe's public API is the gold standard of REST design: resource-oriented paths, cursor pagination (`starting_after`), mandatory `Idempotency-Key` support, HMAC-signed webhooks, and **date-based API versions** (`Stripe-Version: 2024-06-20`) pinned per merchant account so upgrades never break existing integrations.
- **GitHub (REST v3 + GraphQL v4).** GitHub runs both: REST for simple integrations, webhooks, and CDN-cacheable endpoints, and GraphQL v4 for complex nested queries (repos → pull requests → reviews → comments) protected by a strict **points-based query cost rate limiter**.
- **Google and Netflix (gRPC + Protobuf).** Internal microservices across Google, Netflix, Uber, and Square standardize on gRPC over HTTP/2 for compact binary encoding, bidirectional streaming, and code-generated clients — fronted by Envoy L7 proxies (since L4 load balancers pin HTTP/2 connections to one pod).
- **Meta (GraphQL + Relay + Persisted Queries).** Meta invented GraphQL for its mobile apps to stop shipping bloated JSON payloads over cellular networks, and locks production traffic to **persisted query hashes** (clients send a query ID instead of arbitrary GraphQL strings) for security, bandwidth savings, and CDN caching via `GET`.

## Trade-offs

| Dimension               | REST                                   | gRPC                                     | GraphQL                                                 |
| ----------------------- | -------------------------------------- | ---------------------------------------- | ------------------------------------------------------- |
| **Best for**            | Public APIs, CRUD, CDN-cacheable reads | Internal service-to-service & streaming  | Mobile/web BFFs with varied nested views                |
| **Payload**             | Human-readable JSON                    | Compact binary Protobuf                  | Client-shaped JSON                                      |
| **HTTP/CDN caching**    | Easy (`GET` + URL + `ETag`)            | Hard (POST + binary)                     | Hard (usually `POST /graphql`, needs persisted queries) |
| **Over/under-fetching** | Common on complex views                | Fixed per RPC method                     | Eliminated — client picks exact fields                  |
| **Main footgun**        | Chatty multi-round-trip mobile screens | Poor native browser support; needs L7 LB | N+1 resolvers & unbounded nested query DoS              |

## Interview tips

- Write **2–3 concrete endpoints** early in any case study (verb, path, request/response fields, status codes) to anchor the conversation.
- Default stack: **REST** for public APIs, **gRPC** for internal service-to-service, **GraphQL** (with DataLoader + depth/cost limits) when diverse web/mobile clients fetch deeply nested views.
- Always specify **cursor pagination** on list endpoints and **`Idempotency-Key`** on mutating `POST` endpoints.
- If the system notifies external partners, specify **HMAC-signed webhooks** with async retries and unique `event_id` for receiver idempotency.

**Common mistakes:**

- **Using `OFFSET` pagination** on a growing feed or million-row table.
- **Recommending GraphQL without mentioning N+1 (DataLoader), query depth/cost limits, and lost URL caching.**
- **Returning unbounded arrays** (`GET /messages` with no `limit` or cursor).
- **Putting gRPC behind a Layer 4 load balancer** without realizing HTTP/2 connections pin to one backend.

## Common follow-up questions

### How do you protect a GraphQL API from a malicious or accidental deeply nested query (`user -> friends -> friends -> friends...`)?

<FollowUpProbe>

Combine four defenses: (1) **Max query depth limit** (reject queries nested deeper than e.g. 5 levels), (2) **Query complexity / cost analysis** (assign each field/list a cost score and reject queries exceeding a budget before execution), (3) **Persisted queries** in production (allowlist pre-approved query hashes so arbitrary client queries are blocked), and (4) **DataLoader batching** + timeouts on resolvers.

</FollowUpProbe>

### How do Protocol Buffers (gRPC) evolve schemas safely without breaking older clients?

<FollowUpProbe>

Protobuf encodes fields by **numeric field tags** (`string email = 2;`), not field names. Adding a new optional field with a new tag number is backwards- and forwards-compatible (old clients ignore unknown tags). Never reuse a deleted field's tag number (`reserve` it instead) and never change an existing tag's wire type.

</FollowUpProbe>

### How do you secure and reliably deliver webhooks to partner servers?

<FollowUpProbe>

Sign each webhook body + timestamp with a shared secret (`HMAC-SHA256`) in a header so the partner verifies authenticity and rejects stale timestamps (>5 min old) to block replay attacks. Enqueue deliveries asynchronously with exponential backoff + jitter (e.g. retry over 24 hours), enforce tight timeouts (5–10 s) so a slow partner doesn't tie up your workers, disable broken endpoints after repeated failures, and send a unique `event_id` so partners deduplicate retries.

</FollowUpProbe>

### When is offset pagination actually okay?

<FollowUpProbe>

On small, mostly static datasets (like an internal admin table of 200 items or paginated search results where users explicitly click "Jump to Page 5") where deep offsets aren't reached and brief shifts during edits are harmless. For feeds, timelines, logs, or large tables, always use cursor pagination.

</FollowUpProbe>

## Go deeper

- [The System Design Primer: RPC and REST](https://github.com/donnemartin/system-design-primer#remote-procedure-call-rpc): foundational comparison of REST vs. RPC trade-offs.
- [Stripe Engineering: APIs as infrastructure — future-proofing Stripe with versioning](https://stripe.com/blog/api-versioning): how date-based API versioning lets Stripe ship changes without breaking existing merchants.
- [GraphQL Official Docs: Security & Caching](https://graphql.org/learn/best-practices/): depth limiting, query cost analysis, DataLoader batching, and persisted queries.

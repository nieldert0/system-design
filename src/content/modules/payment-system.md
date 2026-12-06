---
slug: payment-system
title: Design a payment system
section: case-studies
upgraded: true
socratic: true
readFirst:
  - handling-failure
  - distributed-transactions
  - relational-and-acid
sources:
  - id: wiki-double-entry
    title: Wikipedia, Double-entry bookkeeping
    url: https://en.wikipedia.org/wiki/Double-entry_bookkeeping
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-idempotence
    title: Wikipedia, Idempotence
    url: https://en.wikipedia.org/wiki/Idempotence
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-pci-dss
    title: Wikipedia, Payment Card Industry Data Security Standard
    url: https://en.wikipedia.org/wiki/Payment_Card_Industry_Data_Security_Standard
    license: CC BY-SA 4.0
    use: reworded
  - id: stripe-idempotency
    title: Stripe Engineering, Designing robust and predictable APIs with idempotency
    url: https://stripe.com/blog/idempotency
    license: Cited, not copied
    use: reworded
quiz:
  - prompt: Why is floating-point arithmetic (such as IEEE 754 `FLOAT` or `DOUBLE`) forbidden for storing monetary amounts in a payment ledger?
    options:
      - Floating-point numbers cannot represent values above 1 million
      - Binary floating-point cannot represent many base-10 fractions like 0.10 or 0.20 exactly, causing silent rounding drift across debits and credits
      - Databases cannot index floating-point columns
      - PSPs only accept strings in XML format
    correct: 1
    explanation: Storing amounts as 64-bit integers in the currency's minor unit (such as cents for USD, so $19.99 is 1999) makes addition and subtraction exact.
  - prompt: A client submits a payment with an `Idempotency-Key`, and the request times out before a response returns. What should happen when the client retries with the same `Idempotency-Key`?
    options:
      - The server creates a new payment intent and charges the card a second time
      - The server looks up the existing key, refuses to create a duplicate charge, and returns either the stored final result or an in-progress status
      - The server deletes the original payment row and starts fresh
      - The server returns 404 Not Found
    correct: 1
    explanation: An idempotency key binds retries to the same payment intent, preventing double charges across network retries and double clicks.
  - prompt: What is the core invariant of a double-entry ledger?
    options:
      - Every account balance must always be positive
      - Every transaction posts balanced debit and credit entries whose signed sum equals zero, and entries are append-only (never updated or deleted)
      - Each payment writes to two different SQL databases in two regions
      - Ledger rows are deleted after 30 days to save disk space
    correct: 1
    explanation: Balanced debits and credits summing to zero guarantee money is never created or destroyed, and append-only entries preserve a complete audit trail.
  - prompt: Your Payment Executor calls an external PSP to capture a charge, and the TCP connection times out after 10 seconds. What state should the payment intent stay in?
    options:
      - Mark it FAILED immediately and tell the user to pay again
      - Mark it SUCCEEDED immediately and credit the merchant
      - Keep it in PROCESSING (pending) until a verified webhook, status poll, or reconciliation confirms whether the PSP captured the funds
      - Delete the payment intent row
    correct: 2
    explanation: A timeout is ambiguous — the PSP may have already captured the card. Resolving via signed webhooks, status polling, or reconciliation prevents both double charges and lost revenue.
  - prompt: Why does a payment system run an end-of-day reconciliation job even when real-time webhooks and ACID transactions are in place?
    options:
      - Webhooks replace the need for a database
      - To detect silent discrepancies between the internal ledger and the PSP settlement file caused by missed webhooks, bugs, chargebacks, or fee adjustments
      - Because SQL transactions are only eventually consistent
      - To compress old JSON payloads
    correct: 1
    explanation: External PSPs and card networks are separate systems outside your ACID boundary; reconciliation is the financial safety net that proves every cent matches.
  - prompt: Why do most applications delegate raw card-number collection to a hosted PSP SDK (tokenization) rather than sending PAN and CVV through their own backend?
    options:
      - It keeps raw cardholder data off your servers, dramatically shrinking PCI-DSS compliance scope and breach liability
      - HTTPS cannot encrypt 16-digit card numbers
      - Tokenized cards do not require idempotency keys
      - Tokenization eliminates interchange fees
    correct: 0
    explanation: By letting the browser send card details directly to the PSP and passing only an opaque payment token to your backend, your servers stay out of heavy PCI-DSS scope.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import PaymentLedgerFlow from '#lib/diagrams/PaymentLedgerFlow.svelte';
</script>

A payment system moves real money between buyers, merchants, and external payment service providers (PSPs) without ever losing a cent or charging a customer twice. Unlike a social feed or a URL shortener, where raw throughput dominates the design, a payment system is a study in **correctness under failure**: network timeouts, duplicate clicks, out-of-order webhooks, and partial crashes across systems you do not control.

## What it is

Whenever a buyer clicks "Pay $49.99" on an e-commerce store or marketplace, two distinct money movements happen behind the scenes. First, the **pay-in** flow authorizes and captures funds from the buyer's card or bank account via an external PSP (such as Stripe, Adyen, or Braintree) into the platform's merchant account. Second, on a marketplace, the **pay-out** flow later settles the merchant's share (minus platform fees) to the merchant's bank account.

Your backend never talks directly to Visa or Mastercard's core clearing rails. Instead, it coordinates three worlds that do not share a single database transaction: the buyer's client, your internal order and accounting database, and the external PSP. Bridging those worlds safely requires four pillars:

1. **Idempotent payment execution** so retries never double-charge a customer. <Src id="wiki-idempotence" /> <Src id="stripe-idempotency" />
2. **A strict state machine** that tracks every payment intent from creation to settlement or failure.
3. **An immutable double-entry ledger** that records every cent moved as balanced debits and credits. <Src id="wiki-double-entry" />
4. **Asynchronous reconciliation** that checks your internal books against the PSP's daily settlement file.

## Requirements

Pin down scope before drawing boxes. Payment interviews can easily sprawl into fraud ML models, FX conversion engines, and tax compliance if you do not bound the problem early.

Functional requirements:

- **Pay-in**: accept a payment request for an order, execute the charge through an external PSP, and record the outcome.
- **Pay-out (marketplace scope)**: track each merchant's payable balance so a scheduled settlement job can disburse funds to merchants.
- **Refunds**: support full or partial refunds tied to an original succeeded payment.
- **Payment status & ledger queries**: let clients and internal services inspect payment state and account balances with an auditable history.
- **Reconciliation**: ingest daily settlement reports from the PSP and flag any mismatch against the internal ledger.

Non-functional requirements:

- **Exactly-once financial effect**: a customer must never be charged twice for one order, and every captured dollar must appear in the ledger exactly once.
- **<Term id="strong-consistency">Strong consistency</Term> and <Term id="acid">ACID</Term> durability**: ledger writes and payment state transitions cannot be lost or partially applied.
- **Auditability**: financial records must be append-only and retained for 7+ years to satisfy accounting and regulatory audits.
- **High availability (~99.99%)**: checkout downtime directly loses revenue (~52 minutes/year budget).
- **Security and PCI-DSS compliance**: raw credit card numbers (PANs) and CVVs must never touch your application servers or logs. <Src id="wiki-pci-dss" />

Out of scope for the core 45-minute design: card-network clearing internals, real-time ML fraud scoring, and multi-currency FX hedging (mention where they plug in, then stay focused).

## Capacity estimates

Payment traffic is surprisingly modest in transactions per second (TPS) compared to consumer reads, which is a critical insight to voice out loud in an interview.

Assume a mid-to-large marketplace processing **1 million payments per day**.

<Checkpoint
	prompt="Estimate first: 1 million payments/day at ~2 KB per transaction (payment intent, idempotency record, double-entry ledger rows, and indexes). Roughly how many GB of storage does the system accumulate in one year (365 days)?"
	answer={730}
	unit="GB"
	tolerance={0.2}
	nudge="Multiply 1 million transactions/day by 2 KB = 2 GB/day. Now multiply 2 GB/day by 365 days."
	explanation="1M × 2 KB = 2 GB/day × 365 ≈ 730 GB/year (~5.1 TB over 7 years of regulatory retention). A single vertically scaled, replicated relational database handles years of growth before partitioning or sharding is required."
/>

- **Average write throughput.** 1,000,000 payments/day ÷ 86,400 seconds/day ≈ **12 TPS**.
- **Peak write throughput.** Flash sales, Black Friday, or ticket drops spike 10×–20× above average, so plan for **120–240 TPS** peak (and provision 500 TPS headroom).
- **External latency.** An external PSP call typically takes **300 ms to 2 seconds** (card network authorization + 3DS/issuer round trip). Because latency is dominated by the PSP, connection pooling and non-blocking I/O matter far more than shaving 1 ms off SQL queries.
- **Storage per transaction.** Each payment writes 1 `payment_intents` row (~400 B), 1 `idempotency_keys` row (~300 B), and 2–4 `ledger_entries` rows (~200 B each, e.g., buyer receivable, merchant payable, platform fee). Including B-tree <Term id="index">indexes</Term> and audit metadata, budget **~2 KB per transaction**.
- **Yearly and 7-year storage.** 1M × 2 KB = **2 GB/day** → **~730 GB/year** → **~5.1 TB over 7 years** of financial retention.
- **Bandwidth.** 12 TPS × 2 KB ≈ 24 KB/s average (~1 MB/s at 500 TPS peak) — negligible.

The numbers prove the central architectural thesis: **12 TPS average and 730 GB/year do not require exotic NoSQL sharding on day one.** A strongly consistent relational database (PostgreSQL or MySQL) with synchronous standby <Term id="replication">replication</Term> and time-based partitioning easily carries this load while giving you real <Term id="acid">ACID</Term> transactions.

## API

Every mutating endpoint requires an `Idempotency-Key` header (a client-generated UUIDv4 tied to a specific checkout attempt) and runs over <Term id="tls">TLS</Term>. Notice that **all monetary amounts are integers in minor units** (cents for USD, yen for JPY) paired with an ISO 4217 currency code — never floats.

**Create and execute a payment**

```http
POST /api/v1/payments
Authorization: Bearer <token>
Idempotency-Key: 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d
Content-Type: application/json

{
  "order_id": "ord_88412",
  "buyer_id": "usr_1029",
  "merchant_id": "mrc_4410",
  "amount_minor": 4999,
  "currency": "USD",
  "payment_method_token": "pm_tok_visa_4242"
}
```

```http
200 OK
{
  "payment_id": "pay_01J9X7K2M4",
  "status": "SUCCEEDED",
  "amount_minor": 4999,
  "currency": "USD",
  "psp_reference": "ch_3Q1aBcDeFg",
  "created_at": "2026-05-01T14:22:10Z"
}
```

If the PSP call is still in flight or timed out, return `202 Accepted` with `"status": "PROCESSING"` so the client polls `GET /api/v1/payments/pay_01J9X7K2M4` or waits for a push notification rather than submitting a new charge. If a client reuses an `Idempotency-Key` with a _different_ request payload (for example, a different `amount_minor`), reject immediately with `422 Unprocessable Entity` — never silently return a mismatched response. <Src id="stripe-idempotency" />

**Fetch payment status**

```http
GET /api/v1/payments/pay_01J9X7K2M4
```

**Receive PSP webhook**

```http
POST /api/v1/webhooks/psp
X-PSP-Signature: t=1714573330,v1=5257a869e7ecebeda32affa62cdca3fa51cad7e77a0e56ff536d0ce8e108d8bd
Content-Type: application/json

{
  "event_id": "evt_9918273",
  "type": "charge.succeeded",
  "psp_reference": "ch_3Q1aBcDeFg",
  "idempotency_key": "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
  "amount_minor": 4999,
  "currency": "USD"
}
```

The webhook endpoint verifies the HMAC signature and timestamp window, records `event_id` for deduplication, and returns `200 OK` quickly after durably enqueueing or committing the state transition.

## Data model

Four relational tables anchor the design. Every monetary amount is stored as `BIGINT` in minor units, and the ledger tables are strictly **append-only** (no `UPDATE` or `DELETE` privileges granted to the application role).

```sql
CREATE TABLE idempotency_keys (
  idempotency_key  VARCHAR(64) PRIMARY KEY,
  merchant_id      VARCHAR(32) NOT NULL,
  request_hash     CHAR(64)    NOT NULL,  -- SHA-256 of canonical payload
  payment_id       VARCHAR(32) NOT NULL,
  status           VARCHAR(16) NOT NULL,  -- IN_PROGRESS, COMPLETED
  response_code    SMALLINT,
  response_body    JSONB,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at       TIMESTAMPTZ NOT NULL
);

CREATE TABLE payment_intents (
  payment_id       VARCHAR(32) PRIMARY KEY,
  order_id         VARCHAR(32) NOT NULL UNIQUE,
  buyer_id         VARCHAR(32) NOT NULL,
  merchant_id      VARCHAR(32) NOT NULL,
  amount_minor     BIGINT      NOT NULL CHECK (amount_minor > 0),
  currency         CHAR(3)     NOT NULL,
  status           VARCHAR(16) NOT NULL,  -- CREATED, PROCESSING, SUCCEEDED, FAILED, REFUNDED
  psp_reference    VARCHAR(64) UNIQUE,
  version          INT         NOT NULL DEFAULT 1, -- optimistic lock
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE ledger_transactions (
  tx_id            VARCHAR(32) PRIMARY KEY,
  payment_id       VARCHAR(32) NOT NULL REFERENCES payment_intents(payment_id),
  tx_type          VARCHAR(16) NOT NULL,  -- CAPTURE, REFUND, PAYOUT, FEE
  description      TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (payment_id, tx_type)            -- prevents posting the same capture twice
);

CREATE TABLE ledger_entries (
  entry_id         BIGSERIAL   PRIMARY KEY,
  tx_id            VARCHAR(32) NOT NULL REFERENCES ledger_transactions(tx_id),
  account_id       VARCHAR(64) NOT NULL,  -- e.g. 'psp:stripe:clearing', 'merchant:mrc_4410:payable'
  direction        VARCHAR(6)  NOT NULL CHECK (direction IN ('DEBIT', 'CREDIT')),
  amount_minor     BIGINT      NOT NULL CHECK (amount_minor > 0),
  currency         CHAR(3)     NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_ledger_entries_account ON ledger_entries (account_id, created_at);
```

Notice two defensive constraints baked directly into the schema:

1. `UNIQUE (order_id)` on `payment_intents` (or a partial unique index `WHERE status IN ('PROCESSING', 'SUCCEEDED')`) stops two different idempotency keys from paying for the same order twice.
2. `UNIQUE (payment_id, tx_type)` on `ledger_transactions` guarantees that even if a webhook and a synchronous PSP response race to record the same capture, the ledger can only ever post that capture once.

## High-level design

A <Term id="load-balancer">load balancer</Term> routes checkout traffic to <Term id="stateless">stateless</Term> **Payment API** instances. The Payment API validates inputs, enforces idempotency against the relational database, and hands execution to the **Payment Executor**, which talks to the **External PSP** (using tokenized card credentials collected directly by the PSP's client SDK so raw card numbers never touch your servers). Once the PSP confirms capture, the executor posts balanced debit and credit entries to the **Double-Entry Ledger** and emits a `PaymentSucceeded` event via a transactional outbox to notify the Order Service and Receipt Service. Overnight, a **Reconciliation Job** pulls the PSP settlement file and compares every transaction against the ledger.

<PaymentLedgerFlow />

Notice why the Payment Executor is separated from the Payment API: external PSP calls have unpredictable tail latency (hundreds of milliseconds to several seconds) and can fail or stall. Isolating PSP communication with dedicated connection pools, strict timeouts, and circuit breakers prevents a slow PSP from exhausting web-server threads across the rest of your platform.

## How it works

Trace a single $49.99 marketplace purchase (with a $2.50 platform fee) end to end:

1. **Client tokenization.** The buyer enters card details into the PSP's hosted iframe/SDK. The PSP returns an opaque `payment_method_token` (`pm_tok_visa_4242`), keeping your servers out of raw cardholder data scope. <Src id="wiki-pci-dss" />
2. **Atomic intent creation.** The client calls `POST /api/v1/payments` with an `Idempotency-Key`. Inside one local database <Term id="transaction">transaction</Term>, the Payment API inserts the `idempotency_keys` row (`IN_PROGRESS`) and the `payment_intents` row (`CREATED`). If the key already exists, it verifies `request_hash` and returns the cached response (if `COMPLETED`) or `202 PROCESSING` (if `IN_PROGRESS`).
3. **Transition to `PROCESSING` before external I/O.** Before sending a single byte over the network to the PSP, the Payment Executor commits `status = 'PROCESSING'` (using optimistic locking on `version`). Never hold a database transaction open across an external HTTP call — a 2-second PSP call would pin a database connection and lock rows, quickly collapsing your connection pool under load.
4. **PSP charge with forwarded idempotency key.** The executor calls the PSP's charge endpoint, passing the same `Idempotency-Key` (or `payment_id`) so the PSP also deduplicates retries on its side.
5. **Atomic settlement and ledger posting.** When the PSP returns `200 CAPTURED` (or later via a verified webhook), the executor opens a second short database transaction that:
   - Updates `payment_intents.status` from `PROCESSING` to `SUCCEEDED` (`WHERE status = 'PROCESSING' AND version = ?`).
   - Inserts one `ledger_transactions` row (`CAPTURE`).
   - Inserts balanced `ledger_entries` rows: **Debit** `psp:stripe:clearing` for `4999`, **Credit** `merchant:mrc_4410:payable` for `4749`, and **Credit** `platform:fee:revenue` for `250`. Total debits (`4999`) equal total credits (`4749 + 250 = 4999`).
   - Marks `idempotency_keys.status = 'COMPLETED'` with the serialized response and inserts a `PaymentSucceeded` row into an outbox table for downstream consumers (Order Service, Email Service).
6. **End-of-day reconciliation.** Every night, the Reconciliation Job downloads the PSP's settlement CSV/JSON report, joins it by `psp_reference` against `ledger_entries`, and alerts finance/on-call if any transaction is missing, duplicated, or off by even 1 cent.

## Deep dives

### 1. Exactly-once payment intent via idempotency keys & state machines

In distributed systems, networks only provide at-least-once delivery: a client cannot tell whether a timed-out request failed before reaching your server or succeeded right before the response packet dropped. <Src id="wiki-idempotence" /> You cannot eliminate retries, so you must make retries harmless.

<SocraticStep
label="Reason it out first"
prompt="A buyer double-clicks 'Pay' on a flaky mobile connection, sending two identical POST /api/v1/payments requests with the same Idempotency-Key 15 ms apart to two different Payment API servers. How do you guarantee only one request calls the external PSP?"
options={[
"Insert the Idempotency-Key into the relational database with a PRIMARY KEY constraint first; only the server whose INSERT succeeds proceeds to call the PSP, while the second hits a unique-key conflict and reads the existing state",
"Check if the key exists in Redis with GET; if not, call the PSP and then SET the key in Redis",
"Sleep 500 ms on the second server and then call the PSP"
]}
correct={0}
nudge="With a separate Redis GET followed by calling the PSP and then SET, what happens when both servers run GET during that 15 ms window before either has called SET?"
devilsAdvocate={{
		prompt: "Wait — what if the winning server commits the `idempotency_keys` row and calls the PSP, and then crashes before saving the final response?",
		options: [
			"Because the intent was marked `PROCESSING` and the same idempotency key was sent to the PSP, a retry or webhook/reconciliation job resolves the outcome safely without charging twice",
			"You delete the `idempotency_keys` row on startup and let the buyer try a brand-new charge",
			"You hold the database transaction open during the PSP HTTP call so the row rolls back on crash"
		],
		correct: 0,
		note: "Never hold a DB transaction open across external network I/O, and never blindly delete an in-flight key — the PSP may have already captured the card."
	}}
>

The database's `PRIMARY KEY` constraint on `idempotency_keys` acts as an atomic distributed lock. Only one concurrent request can win the `INSERT`. Every losing request catches the unique-violation error, compares `request_hash` to guard against buggy clients reusing a key with different amounts, and returns `409 Conflict` / `202 PROCESSING` (if in flight) or the stored `response_body` (if already `COMPLETED`). <Src id="stripe-idempotency" />

Pair this with a strict **finite state machine** on `payment_intents`:

- `CREATED` → `PROCESSING` → `SUCCEEDED` → `REFUNDED` (or `PARTIALLY_REFUNDED`)
- `CREATED` → `PROCESSING` → `FAILED`

Terminal states (`SUCCEEDED`, `FAILED`) can never transition back to `PROCESSING`, and `FAILED` can never flip to `SUCCEEDED` without an explicit reconciliation override (for example, a late capture). Enforcing valid transitions in SQL (`WHERE payment_id = $1 AND status = 'PROCESSING'`) prevents race conditions between synchronous responses, retries, and webhooks.

</SocraticStep>

### 2. Double-entry immutable ledger using integer minor units

A naive payment system stores a single `balance` column on a `merchants` table and runs `UPDATE merchants SET balance = balance + 4749`. That design breaks down the moment an auditor asks _why_ a merchant's balance is $12,480.50, when a retry runs the `UPDATE` twice, or when a partial refund and a chargeback overlap.

<SocraticStep
label="Reason it out first"
prompt="Why do production payment systems use an append-only double-entry ledger with integer minor units (e.g., `4999` cents) instead of updating a mutable `DECIMAL` or `FLOAT` balance column in place?"
options={[
"Balanced debit/credit rows enforce zero-sum conservation of money, append-only history makes every balance auditable and reversible via offsetting entries, and integer cents eliminate binary floating-point rounding drift",
"Because SQL databases do not support `UPDATE` statements on numeric columns",
"Because double-entry ledgers automatically prevent credit card fraud"
]}
correct={0}
nudge="Suppose a bug adds $10 twice to a mutable `balance` column, or a `FLOAT` addition turns $0.10 + $0.20 into $0.30000000000000004. How would you prove where every cent came from or fix the error without erasing history?"
>

In **double-entry bookkeeping**, every financial event is recorded as a transaction with at least two entries — a **debit** and a **credit** — whose amounts sum to zero. <Src id="wiki-double-entry" /> Money never appears out of thin air; it only moves from one account to another:

| Account                     | Direction | Amount (minor units) | Meaning                       |
| --------------------------- | --------- | -------------------- | ----------------------------- |
| `psp:stripe:clearing`       | `DEBIT`   | `4999`               | Cash owed to us by Stripe     |
| `merchant:mrc_4410:payable` | `CREDIT`  | `4749`               | Liability we owe the merchant |
| `platform:fee:revenue`      | `CREDIT`  | `250`                | Platform commission earned    |

Look at what this gives you for free:

- **Zero-sum invariant.** Across the entire ledger, `SUM(debits) - SUM(credits)` must equal `0` for every currency at every moment. Any bug that drops half a transaction is caught immediately by a transaction-level check.
- **Immutability and reversals.** You never `UPDATE` or `DELETE` a ledger entry. A refund does not erase the original capture; it appends a new `REFUND` transaction with the opposite debits and credits. Auditors can reconstruct any account's balance at any historical timestamp.
- **Exact integer arithmetic.** Storing `$49.99` as `BIGINT 4999` with `currency = 'USD'` avoids IEEE 754 floating-point drift (`0.1 + 0.2 = 0.30000000000000004`). For currencies with zero minor units (like `JPY`, where ¥500 is stored as `500`) or three minor units (like `KWD`), a currency metadata table maps each ISO 4217 code to its exponent.

</SocraticStep>

### 3. PSP timeout handling & webhook verification

External PSP calls fail in two very different ways:

- **Definitive decline (`402` / `card_declined`, `insufficient_funds`).** The PSP explicitly told you the card was not charged. Transition the intent to `FAILED` and let the buyer try another payment method (with a new `Idempotency-Key`).
- **Ambiguous failure (`502`, `504`, TCP reset, read timeout).** You do **not** know whether the PSP charged the card before the connection died. Keep the intent in `PROCESSING` and resolve it asynchronously through two channels:
  1. **Signed webhooks.** The PSP pushes a `charge.succeeded` or `charge.failed` event to `/api/v1/webhooks/psp`. Always verify the **HMAC-SHA256 signature** over the raw request body using a shared webhook secret, reject timestamps older than a few minutes (replay protection), and deduplicate by `event_id` because PSPs deliver webhooks at-least-once and sometimes out of order.
  2. **Status polling fallback.** Webhooks can be delayed or dropped during outages. A background sweeper periodically finds `payment_intents` stuck in `PROCESSING` for more than a few minutes and polls the PSP's `GET /charges?idempotency_key=...` API to pull the ground-truth status.

### 4. End-of-day reconciliation

Even with idempotency keys, ACID ledgers, and signed webhooks, distributed systems still drift. A webhook endpoint can have a bug, a PSP can deduct a dispute fee or reverse a settlement, or a manual refund in the PSP dashboard can bypass your API.

Every night, the PSP drops a **settlement file** (SFTP or S3) listing every captured charge, refund, chargeback, and processing fee settled that day. Your **Reconciliation Job** runs an automated three-way check:

1. **Internal ledger vs. PSP settlement file:** Does every `psp_reference` match in both status and exact minor-unit amount?
2. **PSP settlement file vs. bank statement:** Did the net cash wired into your bank account equal `captures - refunds - chargebacks - fees`?
3. **Ledger self-check:** Does `SUM(debits) == SUM(credits)` across every currency?

Classify mismatches into three buckets: **auto-resolvable** (e.g., a missed webhook where the PSP confirms capture, so the job posts the missing ledger entry), **timing differences** (a payment captured at 23:59 UTC that lands in tomorrow's settlement batch), and **hard exceptions** (amount mismatch or unknown charge) that page on-call and open a finance ticket.

## Bottlenecks and scaling

- **Hot ledger accounts (platform fee / clearing accounts).** Even at 500 TPS, appending rows to `ledger_entries` is fast, _unless_ you also synchronously `UPDATE` a single `platform:fee:revenue` balance row in every transaction. Updating one shared row serializes all 500 TPS behind one row lock. Fix: keep `ledger_entries` strictly append-only (no row lock contention), and compute hot-account balances asynchronously via periodic rollup snapshots (`account_balance_snapshots`) plus a delta query over recent entries — or shard internal clearing accounts into N sub-accounts (`platform:fee:revenue:0..15`) and sum them on read.
- **PSP outages and tail latency.** If Stripe degrades from 400 ms to 8 seconds, synchronous checkout threads pile up. Use bounded worker pools, strict timeouts, circuit breakers, and **multi-PSP routing** (failing over new payment intents to a secondary PSP like Adyen when primary error rates spike).
- **Ledger table growth.** At 730 GB/year (~5 TB over 7 years), `ledger_entries` will eventually outgrow a single table's comfortable B-tree index cache. **Partition `ledger_entries` by `created_at` month** so active partitions stay hot in RAM while partitions older than 12 months are archived to cold tablespaces or <Term id="object-storage">object storage</Term> (still queryable for audits).
- **Database availability.** Run the primary relational database with **synchronous replication** to a standby in another availability zone so a primary crash loses zero committed financial transactions (`RPO = 0`), with automated <Term id="failover">failover</Term> keeping `RTO` under a minute.
- **Abuse and card testing.** Attackers probe stolen card lists by firing thousands of $1 charges. Protect `POST /api/v1/payments` with per-IP, per-account, and per-card-fingerprint <Term id="rate-limiting">rate limiting</Term>, velocity checks, and 3D Secure (3DS) step-up challenges.

## Trade-offs

| Decision             | Option A                                                  | Option B                                                              | Recommendation                                                                                                                                |
| -------------------- | --------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary ledger store | Relational DB (PostgreSQL / MySQL) with ACID transactions | NoSQL (Cassandra / DynamoDB)                                          | **Relational DB**: 12–500 TPS fits easily on one replicated primary, and multi-row ACID transactions enforce double-entry invariants natively |
| Balance calculation  | Mutable `balance` column updated in place                 | Append-only double-entry ledger + async balance snapshots             | **Append-only ledger**: avoids hot-row lock contention on platform accounts and guarantees full auditability                                  |
| Money representation | Floating-point (`DOUBLE`)                                 | 64-bit integer minor units (`BIGINT` cents) + ISO currency            | **Integer minor units**: exact arithmetic with zero binary rounding drift                                                                     |
| PSP timeout handling | Mark `FAILED` immediately and retry with new key          | Keep `PROCESSING`, resolve via webhook + status poll + reconciliation | **Keep `PROCESSING`**: prevents double-charging customers when the PSP already captured the card                                              |
| Card data handling   | Collect PAN/CVV on your backend (full PCI-DSS Level 1)    | Client-side PSP tokenization (hosted fields / SDK)                    | **Client-side tokenization**: keeps raw card data off your servers and slashes compliance scope                                               |

## Interview tips

- **Lead with correctness, not QPS.** State the capacity estimate early (~12 TPS average, ~730 GB/year) to prove you know a single replicated relational database is plenty — then spend your time on idempotency, state machines, double-entry accounting, and reconciliation.
- **Draw the failure path, not just the happy path.** Interviewers love hearing what happens when the PSP times out after 10 seconds, or when the process crashes _after_ the PSP returns 200 but _before_ the ledger commits.
- **Never hold a DB transaction open during a PSP HTTP call.** Explicitly call out the two-transaction pattern: commit `PROCESSING` first, release the DB connection, call the PSP, then commit `SUCCEEDED` + ledger entries in a second transaction.
- **Speak in minor units.** Writing `"amount_minor": 4999, "currency": "USD"` in your API and `BIGINT` in your schema immediately signals real production experience.
- **Mention PCI-DSS tokenization in one sentence.** Showing you know _not_ to pass raw credit card numbers through your backend earns instant credibility.

**Common mistakes:**

- Checking idempotency with a non-atomic `SELECT` then `INSERT` (or Redis `GET` then `SET`), leaving a race window for concurrent double clicks.
- Using `FLOAT` or `DOUBLE` for money.
- Updating a single merchant or platform balance row in place without an immutable ledger, causing both audit gaps and hot-row lock contention.
- Marking timed-out PSP calls as `FAILED` immediately, causing customers to retry and get double-charged.
- Skipping reconciliation because "we already use ACID transactions and webhooks."

## Common follow-up questions

### What if the Payment Executor crashes _after_ the PSP charges the card but _before_ we write the ledger entry?

<FollowUpProbe>

Because the intent was committed as `PROCESSING` before calling the PSP, the system does not lose track of it. Within seconds, the PSP's signed `charge.succeeded` webhook arrives (or the background status-polling job queries the PSP using the `idempotency_key`), sees the intent is still `PROCESSING`, and atomically writes the balanced ledger rows and flips the status to `SUCCEEDED`. If even that fails, the nightly reconciliation job catches the gap from the PSP settlement file.

</FollowUpProbe>

### How do you support partial refunds and chargebacks without mutating the ledger?

<FollowUpProbe>

Never edit the original `CAPTURE` entries. For a $15.00 partial refund on a $49.99 charge, create a new `ledger_transactions` row of type `REFUND` (with its own idempotency key and a check that total refunded amount does not exceed the captured amount) and append reversing entries: debit `merchant:payable` (and `platform:fee` if refunded) and credit `psp:clearing` for `1500`. Chargebacks work identically via a `CHARGEBACK` transaction type plus a separate `DISPUTE_FEE` entry if the PSP charges a fee.

</FollowUpProbe>

### How do you prevent a slow or failing PSP from taking down checkout?

<FollowUpProbe>

Isolate PSP calls behind dedicated HTTP connection pools, strict timeouts, and a circuit breaker per PSP. For high-availability marketplaces, integrate a secondary PSP (for example, Stripe primary + Adyen secondary) behind a unified internal adapter interface. When the circuit breaker trips on the primary PSP, route _new_ payment intents to the secondary PSP while existing `PROCESSING` intents continue resolving against the original PSP via webhooks and polling.

</FollowUpProbe>

### How would you scale the ledger if transaction volume grew 100× (to 100M payments/day)?

<FollowUpProbe>

At 100M payments/day (~1,200 TPS average, ~12,000 TPS peak, ~73 TB/year), a single primary database hits write and storage limits. Keep the same double-entry and idempotency semantics, but <Term id="sharding">shard</Term> the payment and ledger databases by `merchant_id` (or `account_group_id`) so every payment intent and its merchant-payable ledger entries live on the same shard for single-shard ACID transactions. Shard platform-wide clearing accounts into sub-accounts per shard, and aggregate global platform totals asynchronously in a data warehouse.

</FollowUpProbe>

### Why can't you use a distributed two-phase commit (2PC) between your database and the external PSP?

<FollowUpProbe>

External PSPs are independent companies exposed over stateless HTTP APIs — they do not participate in your database's XA/2PC coordinator, and holding locks across wide-area network calls would destroy availability. Instead, you achieve eventual convergence with exactly-once financial effect by combining local ACID transactions, idempotency keys forwarded to the PSP, explicit `PROCESSING` state transitions, signed webhooks, and end-of-day reconciliation.

</FollowUpProbe>

## Go deeper

- [Stripe Engineering, Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency): Stripe's real-world blueprint for atomic idempotency keys, recovery points, and request-hash validation.
- [Martin Fowler, Accounting Patterns](https://martinfowler.com/eaaDev/AccountingNarrative.html): foundational patterns for immutable double-entry ledgers, accounts, and reversing entries.
- [Square Engineering, Books: an immutable double-entry accounting database service](https://developer.squareup.com/blog/books-an-immutable-double-entry-accounting-database-service/): how Square built an immutable, strongly consistent ledger at scale.
- [Modern Treasury, Enforcing Immutability in Your Double-Entry Ledger](https://www.moderntreasury.com/journal/enforcing-immutability-in-your-double-entry-ledger): practical schema design and reconciliation patterns for production payment systems.

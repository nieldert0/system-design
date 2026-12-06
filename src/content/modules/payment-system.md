---
slug: payment-system
title: Design a payment system
section: case-studies
readFirst:
  - approach-a-design-interview
  - back-of-the-envelope
  - handling-failure
  - distributed-transactions
sources:
  - id: stripe-idem
    title: Stripe, Designing robust and predictable APIs with idempotency
    url: https://stripe.com/blog/idempotency
    license: All rights reserved
    use: reworded
  - id: stripe-ledger
    title: "Stripe Engineering, Ledger: A highly available, scalable, and immutable ledger"
    url: https://stripe.com/blog/ledger
    license: All rights reserved
    use: reworded
  - id: tigerbeetle
    title: TigerBeetle docs, Double-entry accounting
    url: https://docs.tigerbeetle.com/concepts/two-phase-transfers/
    license: Docs, cited
    use: reworded
  - id: visa-rules
    title: Visa, Core Rules and Visa Product and Service Rules
    url: https://usa.visa.com/dam/VCOM/download/about-visa/visa-rules-public.pdf
    license: Docs, cited
    use: reworded
  - id: helland
    title: Pat Helland, Immutability Changes Everything
    url: https://queue.acm.org/detail.cfm?id=2884038
    license: All rights reserved
    use: reworded
quiz:
  - prompt: A client retries POST /payments after a network timeout. What stops the customer being charged twice?
    options:
      - The payment row's unique constraint on amount
      - The idempotency key, stored with the request hash and the original response
      - Database transactions
      - A rate limiter
    correct: 1
    explanation: The key is the only thing that identifies the retry as the same request, so the second call returns the first call's stored result instead of authorising again.
  - prompt: The PSP call times out. Why is retrying with a new idempotency key dangerous?
    options:
      - It costs an extra API call
      - The original call may have succeeded, so a new request can double-charge the card
      - It breaks the ledger invariant
      - The PSP rejects duplicate keys
    correct: 1
    explanation: A timeout means unknown, not failed. The safe move is to query the PSP for the original request id, or let reconciliation settle it.
  - prompt: In a double-entry ledger, what must hold for every transaction?
    options:
      - Debits equal credits, so the signed sum over all entries is zero
      - Every account's balance is positive
      - Every transaction touches exactly two accounts
      - Amounts are stored as floats
    correct: 0
    explanation: "Balanced entries make the books self-checking: a bug that loses one side breaks the sum immediately."
  - prompt: Why store money as integers in minor units rather than floating point?
    options:
      - Integers compress better
      - Rounding errors in floats accumulate and break reconciliation to the cent
      - Databases do not support decimals
      - Integers are required by the card networks
    correct: 1
    explanation: A cent must be exact; binary floats cannot represent 0.1 exactly, and a million additions drift.
  - prompt: The processor clearing account is shared by every merchant, so writes queue behind each other. Which fix keeps the ledger correct?
    options:
      - Drop the ledger entries for the clearing account
      - Shard the clearing account by merchant prefix and reconcile the per-shard totals
      - Use eventual consistency for balances
      - Increase the connection pool
    correct: 1
    explanation: Splitting a hot control account into many sub-accounts keeps each row's lock local, and a total over the sub-accounts still matches the PSP balance.
  - prompt: What is the purpose of daily reconciliation against the PSP settlement file?
    options:
      - To speed up authorisations
      - To find states our system cannot know locally, such as a timeout that succeeded, a fee we did not book, or a chargeback
      - To refresh the card tokens
      - To compute the exchange rate
    correct: 1
    explanation: The settlement file is the external source of truth for what actually moved; reconciliation posts corrections that the live path could not.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import PaymentFlow from '#lib/diagrams/PaymentFlow.svelte';
</script>

A payment system moves money between accounts and never loses or duplicates a cent. That constraint changes everything else: it is why every request carries an idempotency key, why money is written as balanced pairs in an append-only ledger, and why a nightly file from the card network decides whether the day was right. This walkthrough follows the four steps from [How to approach a design interview](/modules/approach-a-design-interview), and the whole walkthrough is the worked example.

## What it is

The problem: when a customer clicks Pay, several systems fail in ways that are invisible from the outside. The network can drop the response after the card was charged, the processor can time out after taking the money, or the request can be retried by a mobile client that never saw the result. Add refunds, payouts to merchants, fees, chargebacks (a cardholder dispute that the network pulls back out of our settlement), and a regulator who wants an auditable trail, and "insert a row with the amount" stops being a design.

A payment system is therefore two things at once: an **orchestrator** that talks to external processors and settles outcomes, and a **ledger** that records every movement of money as balanced, immutable, double-entry bookings. [Handling failure](/modules/handling-failure) covers the retries and idempotency primitives; [Distributed transactions](/modules/distributed-transactions) covers sagas and the outbox. This case study assembles both into a system that can survive a timeout and an audit.

## Requirements

**Step 1 is to pin down scope before drawing anything.** Ask the interviewer, then state what you will assume.

Functional requirements:

- A merchant charges a customer's card: an **authorisation** holds the amount on the card without moving money, and a **capture** moves it, either at the same moment or later.
- A merchant refunds a payment, fully or partly.
- The platform records fees and pays merchants out to their bank account on a schedule.
- Every payment, refund, fee, and payout is queryable by merchant and by customer.
- Money movement is recorded in a ledger whose history can be audited and reconstructed.

Non-functional requirements:

- **Exactly once, visibly**: a retried request must never move money twice, and a duplicate must return the original result.
- **Correctness over availability for money**: it is acceptable to report "pending" under uncertainty; it is never acceptable to record a movement that did not happen, or miss one that did.
- **Low latency on the authorisation path**: the customer is waiting at checkout, so the API must answer within a second or two.
- **Durability and auditability**: entries are append-only, retained for years, and every state change is attributable.
- **Regional compliance**: card data never touches our servers (tokenised by the processor), and ledger data may have to stay in a region.

Out of scope: card issuing, lending, multi-currency FX (foreign exchange) conversion, and fraud scoring beyond a pass-through risk call.

## Capacity estimates

Show the arithmetic. See [Back-of-the-envelope numbers](/modules/back-of-the-envelope).

- **Payments.** 100 million a day ÷ 86,400 s ≈ **1,160 payments a second** on average, and about **3,000 a second** at peak (lunch, payday, Black Friday).
- **Ledger writes.** Each payment posts a balanced set: debit the processor clearing account, credit the merchant's receivable; then a fee entry and a merchant payable entry, so about **4 ledger entries per payment**. That is 4 × 3,000 ≈ **12,000 entries a second** at peak, each a small append.
- **Storage.** An entry holds a transaction id, account id, signed amount in minor units, currency, timestamp, and a reference: about **200 bytes**, and an API metadata row about 1 KB. 100M × (4 × 200 B + 1 KB) ≈ **180 GB a day**, roughly **65 TB a year**. Partition by month, keep three months hot, and archive the rest to object storage.
- **Reads.** Merchant dashboards and support tools read far more than they write. A payment query is a primary-key lookup; a balance is a sum over one account's entries since its last snapshot. Balance reads are served from a cache, not summed per request.
- **Idempotency table.** Every mutating request writes a row: 3,000/s × 86,400 ≈ **260 million rows a day** at 200 bytes ≈ **52 GB a day**, retained for 24 to 48 hours. It is a high-write table with short retention, so give it its own storage with TTL.
- **Processor calls.** One authorisation call per payment attempt, plus a query on every timeout. The processor's own rate limits (often hundreds to a few thousand a second per account) are a real constraint and the reason for multiple acquiring accounts.

These figures say the system is not big-data scale. The difficulty is correctness under failure, and the cost of getting it wrong is measured in customer trust and regulatory findings.

## API

Four calls, all of which take an idempotency key on writes. This is a REST design; see [API design](/modules/api-design).

**Charge**

```http
POST /api/v1/payments
Idempotency-Key: 7d2f3c9e-8b11-4c6a-9a51-2f0b7e1d4c33
{ "merchant_id": "mch_441", "amount": 4999, "currency": "USD",
  "payment_method": "pm_9d2c", "capture": true,
  "description": "Order 8891" }

201 Created
{ "id": "pay_01H9X", "status": "succeeded", "amount": 4999, "currency": "USD",
  "fee": 175, "net": 4824, "created_at": "2026-11-29T02:14:07Z" }
```

**Refund**

```http
POST /api/v1/payments/pay_01H9X/refunds
Idempotency-Key: 2b7a1f40-3f0e-4f9c-b6a2-1c9a2d5e8f77
{ "amount": 1500, "reason": "damaged_item" }

201 Created
{ "id": "ref_01H9Y", "payment_id": "pay_01H9X", "status": "succeeded", "amount": 1500 }
```

**Read**

```http
GET /api/v1/payments/pay_01H9X
{ "id": "pay_01H9X", "status": "succeeded", "entries": [ ... ] }
```

**Balance and payout**

```http
GET  /api/v1/merchants/mch_441/balance
{ "available": 128400, "pending": 91200, "currency": "USD" }

POST /api/v1/payouts
Idempotency-Key: 5c2d8a11-...
{ "merchant_id": "mch_441", "amount": 120000, "currency": "USD" }
```

Amounts are always **integers in the currency's minor unit** — 4,999 means $49.99 — because floating point cannot represent a cent exactly and a million additions of a rounded number drift. A mismatch on `currency` returns `422`; a reused idempotency key with a different body returns `409` rather than a silent success.

## Data model

Two families of tables: the **state machine** of each payment, and the **immutable ledger** of money movements.

```sql
CREATE TABLE payments (
  id           TEXT PRIMARY KEY,
  merchant_id  TEXT NOT NULL,
  amount       BIGINT NOT NULL,        -- minor units
  currency     CHAR(3) NOT NULL,
  status       TEXT NOT NULL,          -- requires_action | pending | succeeded | failed | refunded
  processor_ref TEXT,                  -- the processor's own payment id
  risk_score   NUMERIC(4,2),
  created_at   TIMESTAMP NOT NULL,
  updated_at   TIMESTAMP NOT NULL
);

CREATE TABLE payment_attempts (
  id            BIGSERIAL PRIMARY KEY,
  payment_id    TEXT NOT NULL REFERENCES payments(id),
  attempt_no    INTEGER NOT NULL,
  request_id    TEXT NOT NULL UNIQUE,  -- our idempotency key sent to the processor
  outcome       TEXT NOT NULL,         -- approved | declined | unknown | error
  processor_code TEXT,
  created_at    TIMESTAMP NOT NULL
);

CREATE TABLE idempotency_keys (
  key          TEXT PRIMARY KEY,       -- client-supplied
  request_hash TEXT NOT NULL,          -- guards against key reuse with a new body
  status_code  INTEGER,                -- the original response
  response     JSONB,
  created_at   TIMESTAMP NOT NULL
);
```

The ledger stores only bookings, each belonging to a transaction that must balance:

```sql
CREATE TABLE ledger_entries (
  id           BIGSERIAL,
  txn_id       UUID NOT NULL,          -- groups balanced entries
  account_id   TEXT NOT NULL,          -- "merchant:mch_441:payable", "clearing:card:usd"
  amount       BIGINT NOT NULL,        -- signed: debit positive, credit negative
  currency     CHAR(3) NOT NULL,
  kind         TEXT NOT NULL,          -- charge | refund | fee | payout | adjustment
  ref          TEXT NOT NULL,          -- payment/refund/payout id
  created_at   TIMESTAMP NOT NULL,
  PRIMARY KEY (created_at, id)
);
CREATE INDEX ledger_account ON ledger_entries (account_id, created_at);
CREATE UNIQUE INDEX ledger_dedupe ON ledger_entries (ref, kind, txn_id);  -- replay is a no-op
```

An outbox table holds events written in the same transaction as a state change, so publishing to the merchant's webhook is reliable even if the process dies after commit, the outbox at the heart of [event-driven architecture](/modules/event-driven-architecture). <Src id="stripe-ledger" />

## High-level design

**Step 3, the boxes.**

1. **Payments API** — validates, checks the idempotency key, calls the processor, and writes state and bookings in one database transaction.
2. **Idempotency store** — a small key-value table with a unique constraint on the client's key; it is the gate that stops duplicate money movement.
3. **Ledger** — an append-only, partition-by-time table, plus account snapshots for fast balances.
4. **Outbox and event publisher** — turns committed state changes into webhooks and reconciliation inputs.
5. **Processor adapters** — one per card acquirer (the bank on our side that submits charges into the card networks) or local payment method, each with its own retry, timeout, and idempotency semantics.
6. **Reconciliation** — a [daily batch job](/modules/batch-and-stream-processing) that ingests the processor's settlement file and matches it against the ledger.
7. **Payouts** — a scheduled saga that moves a merchant's payable balance to its bank account.

<PaymentFlow />

**Step 4, the write path.** The client posts a payment with an idempotency key. The API inserts a row into `idempotency_keys`; the unique constraint decides whether this is a new request or a duplicate. For a new request it calls the processor with its own `request_id`, then **in a single local transaction** writes the payment row, the balanced ledger entries, and the outbox event. That transaction is the atomic boundary: either the payment is recorded with its ledger effect and its event, or none of it is. The processor call sits outside the transaction, which is unavoidable, and is why the state machine has an `unknown` outcome.

**Step 5, the read path.** Reading a payment is a primary-key lookup. Reading a balance is a snapshot plus the entries after it. Merchant dashboards read from a replica that lags by seconds; the merchant's exact balance for a payout is read from the primary.

## How it works

The design rests on three separations.

**The request gate is separate from the money.** The idempotency key makes a mutating request a named thing. The first request claims the name; every retry, from any server, sees the stored response and returns it. That is what turns "at least once" delivery into "exactly once" effect without needing a distributed lock.

**The state machine is separate from the ledger.** The `payments` row says what happened to this attempt. The ledger says what money moved. A payment can be `succeeded` with its entries already written, or `pending` with no entries yet, but never `succeeded` with half its bookings. One database transaction writes both, so they cannot disagree.

**Our books are separate from the processor's books.** We record movements in our ledger when we instruct them, and we learn what actually happened from the processor's settlement file. Reconciliation is not an error path; it is the normal way the two ledgers are kept equal, because a timeout, a fee, or a chargeback often only becomes visible there.

## Deep dives

### 1. Exactly once across a processor you cannot transact with

The hard case is the timeout. You sent an authorisation, the connection dropped, and you do not know whether the card was charged. Retrying with the *same* request id is safe if the processor honours idempotency keys; retrying with a new one can double-charge. Most processors support a request-level idempotency key for a window of about 24 hours, so the adapter always sends the same key for the same attempt and never invents a new one on retry. <Src id="stripe-idem" />

If the processor has no idempotency support, the adapter must not retry blind. It records the attempt as `unknown`, and either queries the processor by its reference or waits for reconciliation. The customer sees "pending" for a few seconds or a few minutes, which is honest; the alternative is a duplicate charge.

Duplicate *requests from the client* are handled by the idempotency table, and the details matter. The key is claimed with an insert, not a read then write, so two servers racing the same key cannot both proceed. The row holds a hash of the request body: a retry with the same key and body returns the stored response, with the same status code; a reuse with a different body is a client bug and returns `409`. In-flight duplicates return `409 Conflict` or block briefly rather than starting a second authorisation. Keys expire after 24 hours, matching the processor's window; beyond that a request is new again by definition.

The ledger side of exactly-once uses the same idea one level down: every booking carries a `ref` and a `kind`, and the unique index on `(ref, kind, txn_id)` makes replaying a transaction a no-op instead of a double entry.

### 2. A double-entry ledger that can be audited and rebuilt

Money is recorded as **transfers between accounts**, never as a mutation of a balance. Every transaction writes entries that sum to zero: a $49.99 charge debits `clearing:card:usd` by 4,999 and credits `merchant:mch_441:payable` by −4,999. A fee is another balanced pair from the merchant's payable to `revenue:fees:usd`. A payout moves money from payable to `clearing:payout:usd` and then out to the bank. <Src id="tigerbeetle" />

Balanced entries buy three things at once. **Self-checking**: a bug that forgets one side of a transfer shows up as a non-zero sum for that transaction, and an assertion in the write path rejects it. **Debuggability**: to explain any balance, list the account's entries; nothing is implicit. **Reconstructability**: since entries are never updated or deleted, a balance is a fold over history, so a corrupted cache or a bad migration cannot destroy the truth. There is no `UPDATE` in the ledger, and corrections are new entries that reverse the wrong one. <Src id="helland" />

Performance comes from separating the fold from the read. Balances are cached, and each account has a **snapshot** — the balance as of a known entry id — so a balance read is the snapshot plus a short tail. Snapshots are rebuilt periodically, and a full rebuild from the entries is the disaster recovery path.

Hot accounts are the real scaling problem. Every card charge touches the shared clearing account, so every write locks the same row and throughput collapses to one row's lock rate. The fix is to shard the control account into many sub-accounts (`clearing:card:usd:07`), picking the shard by a hash of the payment id; the totals over the shards still match the processor's balance, and reconciliation checks the sum rather than one row. Accounts per merchant shard naturally by merchant id, and a payout reads only that merchant's sub-tree.

### 3. Sagas across systems we do not control

Moving money across the processor, the ledger, and the bank cannot be one transaction: you cannot ask Visa to prepare and hold. So the flow is a <Term id="saga">saga</Term> of local transactions with <Term id="compensating-transaction">compensating actions</Term>. Charge, then book, then notify; if booking fails permanently, refund. Refund, then book the reversal; if the reversal booking fails, retry it from the outbox until it succeeds, because the external money already moved.

The outbox is what makes this safe. A saga step writes its state change and its next event in one transaction, so a crash after commit still publishes the event. The consumer deduplicates on event id, and the whole chain is retried by the outbox's lease until it is acknowledged. [Distributed transactions](/modules/distributed-transactions) covers the mechanics.

Timeouts need a limit that is shorter than the customer's patience and longer than the processor's normal response. A card authorisation usually answers in a second or two, so a 5-second timeout is generous; after that the attempt is `unknown`, not failed. Retries use an idempotent key and <Term id="exponential-backoff">exponential backoff</Term> with jitter, and a <Term id="circuit-breaker">circuit breaker</Term> per processor stops hammering an acquirer that is clearly down.

### 4. Reconciliation: the external source of truth

Once a day, each processor sends a settlement file: every transaction it processed, its amount, its fee, its currency, and its state (settled, refunded, charged back). The reconciliation job performs a three-way match:

1. **Ledger against report**: for each settlement line, does our ledger have a matching entry with the same reference and amount?
2. **Report against ledger**: for each of our entries, did the money actually appear in the report?
3. **Bank against settlement**: did the net amount reach our bank account?

Each mismatch becomes a typed exception. A charge we recorded but the report never mentions is investigated (was the authorisation cancelled before it was ever captured?). A fee on the report we did not book becomes an adjustment entry. A chargeback arrives as a debit we never initiated, and posts as a reversal against the merchant's payable plus a dispute entry. Everything unmatched has an owner and an age, and the aggregate difference is the number that must go to zero.

Reconciliation also fixes the timeouts. A payment left `pending` because of an unknown outcome is resolved from the settlement file rather than guessed, which is far safer than a background job that assumes success.

## Bottlenecks and scaling

- **Hot ledger accounts.** Covered above: shard control accounts, keep one lock per shard, and verify totals, not rows. Without this, peak throughput is one account's write rate.
- **Database write throughput.** 12,000 ledger appends a second is fine for a sharded PostgreSQL with a fast disk, but the append rate grows with refunds and fees. Partition by month for retention, and consider a purpose-built ledger engine if the write path needs single-digit milliseconds at tens of thousands of appends a second.
- **The idempotency table.** It takes one insert per mutating request and grows by hundreds of millions of rows a day. Give it its own store with a TTL, and shard by key hash; it is a write-heavy cache, not an archive.
- **Processor rate limits and outages.** One acquirer failing should not take down checkout. Route by issuer or by cost across several acquiring accounts, keep per-processor circuit breakers, and fail over to another path where the rules allow.
- **Payouts.** A payout is a batch of instructions that must be atomic per merchant and idempotent per file. Build a payout file with a stable id, submit it once, and let reconciliation prove each line landed; never resubmit on a timeout without checking the bank's file status.
- **Audit and retention.** Seven-year retention with cheap archival is a legal requirement in many jurisdictions. Keep monthly partitions, move to object storage after the hot window, and keep the indexes needed for an audit query rather than the full primary-key structure.

## Trade-offs

| | Single transaction, one database | Saga with compensating actions |
| --- | --- | --- |
| Correctness | Simple ACID, no partial states | Needs idempotency, outbox, and a compensation per step |
| Cross-system | Impossible with an external processor | Works across processor, ledger, and bank |
| Failure mode | Deadlock or rollback | A visible pending state that reconciliation resolves |
| Latency | One round trip | Several, some asynchronous |

- **Strong consistency in the ledger versus availability.** Bookings must be immediately visible to the balance they affect, so the ledger stays strongly consistent within a shard. Cross-shard reporting can lag.
- **Authorise and capture together versus separately.** Immediate capture is simpler and matches most online retail; separate capture suits hotels and pre-orders, but doubles the state machine and introduces expiring authorisations.
- **Build versus buy a ledger.** Owning the ledger means owning the audit trail and the fee accounting; buying means the general ledger (and the tax treatment) is someone else's problem until it is not.

## Interview tips

- Lead with exactly-once and the timeout case: that is what makes this problem different from a CRUD app.
- Show the ledger as balanced signed pairs, and state the invariant out loud.
- Explain the local transaction boundary and what is deliberately outside it (the processor call).
- Bring up reconciliation as a normal path, not damage control; interviewers look for it.
- Name one hot-account fix so the design does not collapse under a single lock.

**Common mistakes:**

- Storing amounts as floats, or as decimals without fixing the currency's scale.
- Updating a balance column instead of appending entries, which loses history and invites lost updates.
- Retrying a timed-out authorisation with a fresh key.
- Marking a payment failed on timeout, then having reconciliation find the money moved.
- Treating the processor's report and our ledger as the same truth, with no reconciliation to compare them.
- Emitting webhooks inside the same external call, so a slow consumer blocks the payment transaction.

## Common follow-up questions

### How do you handle a chargeback?

A chargeback arrives from the network as a debit plus a case. Post it as an adjustment that debits the merchant's payable and credits the processor clearing account, so the money is accounted for immediately, then attach the dispute record for evidence submission. The merchant's available balance drops at once, even though the funds may be recovered if the dispute is won.

### What if the same card is used for two legitimate payments that look identical?

Amount, card, and merchant are not identity. The idempotency key is, because the client generates it per logical payment. Two separate clicks produce two keys and two charges; a retried click produces one key and one charge. Never deduplicate on the request body.

### How do you keep the ledger fast when balances must be exact?

Keep the append path the only write, and compute balances from snapshots plus a short tail. A snapshot is written whenever the tail passes a few thousand entries, inside the same shard, so it is invisible to readers. For dashboards, accept a read replica's lag; for a payout, read from the primary with the snapshot and tail.

### How do you support multiple currencies?

One account tree per currency: you cannot debit USD and credit EUR inside a balanced transaction without an FX transfer between them, which is its own pair of entries at a recorded rate. Keep the rate and the pre- and post-FX amounts on the transfer so an auditor can recompute it later.

### How do you recover if the ledger database is restored from a backup?

Replay the outbox and any processor reports from the backup's timestamp, then reconcile against the settlement files to find transactions that committed after the backup. Because entries are append-only and every booking carries its external reference, a replay is idempotent and reconciliation names exactly what is missing. This is why the reference field is mandatory, not decoration.

## Go deeper

- [Stripe, Designing robust and predictable APIs with idempotency](https://stripe.com/blog/idempotency): the practical rules for keys, request hashes, and in-flight duplicates.
- [Stripe Engineering, Ledger](https://stripe.com/blog/ledger): how a production double-entry ledger keeps entries immutable while serving reads at scale.
- [TigerBeetle, two-phase transfers](https://docs.tigerbeetle.com/concepts/two-phase-transfers/): a purpose-built ledger engine, and what a transfer looks like as a primitive.
- [Pat Helland, Immutability Changes Everything](https://queue.acm.org/detail.cfm?id=2884038): why append-only state is the practical route to audits and replay.
- [Stripe docs, Idempotent requests](https://docs.stripe.com/api/idempotent_requests): the exact retry and expiry behaviour of a real processor API.

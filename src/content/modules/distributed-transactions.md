---
slug: distributed-transactions
title: Distributed transactions
section: availability
upgraded: true
socratic: true
readFirst:
  - relational-and-acid
  - queues-and-back-pressure
sources:
  - id: wiki-2pc
    title: Wikipedia, Two-phase commit protocol
    url: https://en.wikipedia.org/wiki/Two-phase_commit_protocol
    license: CC BY-SA 4.0
    use: reworded
  - id: microservices-saga
    title: Chris Richardson, Microservices.io — Saga pattern
    url: https://microservices.io/patterns/data/saga.html
    license: All rights reserved
    use: reworded
  - id: microservices-outbox
    title: Chris Richardson, Microservices.io — Transactional Outbox
    url: https://microservices.io/patterns/data/transactional-outbox.html
    license: All rights reserved
    use: reworded
quiz:
  - prompt: What is the main operational weakness of Two-Phase Commit (2PC) across microservices?
    options:
      - It does not guarantee atomicity
      - It is a blocking protocol — if the coordinator crashes after participants vote YES, participants hold locks indefinitely until the coordinator recovers
      - It only works over UDP
      - It skips disk durability
    correct: 1
    explanation: After voting YES in Phase 1, participants are in doubt and must hold locks until the coordinator tells them to commit or abort.
  - prompt: How does the Saga pattern handle a failure halfway through a multi-service workflow?
    options:
      - It issues a global SQL ROLLBACK
      - It executes compensating transactions in reverse order to semantically undo the local transactions that already committed
      - It locks every database until an engineer fixes it manually
      - It deletes all databases
    correct: 1
    explanation: Each local step commits immediately; failures trigger explicit compensating actions (e.g. refund card, release seat).
  - prompt: Why is writing to Postgres and then publishing an event to Kafka inside the same HTTP handler unsafe?
    options:
      - Kafka cannot read from Postgres
      - A crash or network error between the DB commit and the Kafka publish leaves the two systems permanently out of sync (dual-write problem)
      - HTTP handlers can only touch one network socket
      - Postgres locks Kafka partitions
    correct: 1
    explanation: Use the Transactional Outbox pattern (or CDC) so the event is saved in the same local ACID transaction as the domain row.
  - prompt: What does a Saga give up compared to a single-database ACID transaction?
    options:
      - Durability
      - Isolation — intermediate uncommitted workflow states (like a pending order or reserved seat) are visible to other concurrent requests until the saga finishes or compensates
      - Atomicity
      - Network encryption
    correct: 1
    explanation: Sagas trade strict Isolation (I in ACID) for high availability and lock-free scalability, using semantic locks like `status = PENDING`.
  - prompt: When is Choreography preferable to Orchestration for a Saga?
    options:
      - When a workflow has 12 complex branching steps and strict auditability
      - When a workflow has only 2–3 simple linear steps and teams want loose event-driven coupling without a central orchestrator
      - When strict 2PC locking is required
      - Never
    correct: 1
    explanation: Simple 2-3 step flows stay clean with choreography; complex multi-step workflows with branching/retries are far easier to trace with an orchestrator.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import TwoPhaseCommitSagaFlow from '#lib/diagrams/TwoPhaseCommitSagaFlow.svelte';
</script>

Inside a single relational database, `BEGIN ... COMMIT` gives you atomic, isolated <Term id="acid">ACID</Term> transactions for free. The moment a business action spans **multiple microservices or database shards** (create order → reserve inventory → charge card), you lose single-DB transactions and must choose between **Two-Phase Commit (2PC)**, **Sagas**, and the **Transactional Outbox**.

## What it is

A **distributed transaction** coordinates state changes across two or more independent databases or services so they either all succeed together or cleanly undo partial work. <Src id="wiki-2pc" />

In modern system design, you have three core patterns — and the first rule is always: **avoid distributed transactions if you can keep related data in one database or co-located on one shard!** When you truly cannot, pick the right tool:

1. **Two-Phase Commit (2PC):** Strong atomic locking across databases (coordinated prepare → commit). Rare across microservices because it is slow and blocking.
2. **Saga pattern:** A sequence of fast **local** ACID transactions, paired with **compensating actions** that semantically undo earlier steps if a later step fails. <Src id="microservices-saga" />
3. **Transactional Outbox (+ CDC):** Guarantees a database write and an emitted queue/Kafka event happen atomically without fragile dual-writes. <Src id="microservices-outbox" />

## How it works

### Two-Phase Commit (2PC) and why it blocks

2PC introduces a **Coordinator** and multiple **Participants** (e.g. Order DB and Inventory DB): <Src id="wiki-2pc" />

1. **Phase 1 (Prepare / Vote):** Coordinator asks every participant: _"Can you commit transaction T?"_ Each participant acquires row locks, writes the changes to its durable WAL, and replies `YES` (promising it _will_ commit if asked — it can no longer abort unilaterally!) or `NO`.
2. **Phase 2 (Commit / Abort):** If **all** participants voted `YES`, the coordinator writes `COMMIT` to its own log and tells every participant to commit and release locks. If **any** voted `NO` or timed out, the coordinator tells everyone to `ABORT`.

Why is 2PC avoided across internet-scale microservices?

- **It is a blocking protocol:** If the coordinator crashes _after_ participants voted `YES` in Phase 1 but _before_ Phase 2 arrives, participants are stuck **in doubt** — holding row locks indefinitely until the coordinator recovers.
- **Latency and availability multiply:** Every transaction waits on multiple network round trips across the slowest participant, and if _any_ single participant is down, 100% of distributed transactions fail.
- **Heterogeneous systems don't support it:** External APIs (like Stripe or an airline booking API) do not expose XA/2PC prepare locks.

### The Saga pattern: local commits + compensating actions

A **Saga** replaces one big locked transaction with a chain of independent **local ACID transactions** (`T1 → T2 → T3`). Each step commits immediately and releases its database locks. If `T3` fails (for example, the credit card is declined), the saga executes explicit **compensating transactions** in reverse order (`C2 → C1`: release inventory seat, then mark order `CANCELLED`). <Src id="microservices-saga" />

There are two ways to coordinate a Saga:

- **Choreography (event-driven):** Each service listens for the previous service's event (`OrderCreated` → Inventory reserves & emits `InventoryReserved` → Payment charges). Great for 2–3 simple steps; turns into a tangled spaghetti web with cyclic dependencies and hard-to-debug failures beyond 4–5 steps.
- **Orchestration (central state machine):** A dedicated **Saga Orchestrator** (such as Temporal, AWS Step Functions, or an Order Orchestrator service) explicitly tells each service what to do next, tracks the exact step in a durable log, retries transient errors, and drives compensations in reverse on failure.

<TwoPhaseCommitSagaFlow />

<SocraticStep
label="Spot the missing ACID property"
prompt="An e-commerce checkout runs as a Saga: Step 1 commits `order_42` with `status = CREATED`, Step 2 decrements `inventory` from 1 to 0, and Step 3 is still talking to Stripe. While Step 3 is in flight, another request reads `order_42` and sees it committed — then Stripe declines the card and the saga compensates. Which ACID property does a Saga give up, and how do engineers guard against it?"
options={[
'Sagas give up **Isolation** (intermediate states are visible to concurrent readers); guard against it with **semantic locks** (`status = PENDING` / `RESERVED`) so other workflows know the order is not final yet',
'Sagas give up **Durability** (committed rows vanish on reboot)',
'Sagas give up **Availability** by locking all databases until Stripe replies'
]}
correct={0}
nudge="Because Step 1 and Step 2 already committed locally, other transactions can immediately see those rows before Step 3 finishes. Which letter of ACID normally hides uncommitted intermediate state from other transactions?"
devilsAdvocate={{
		prompt: 'What if Step 3 (charging the card) already SUCCEEDED, and Step 4 (sending the confirmation email) fails — should you refund the customer\'s credit card?',
		options: [
			'No — order steps so the **pivot transaction** (charging the card) runs last among compensatable steps, and steps after the pivot (like sending email) are **retriable** until they succeed rather than rolling back a completed payment',
			'Yes — always refund the customer whenever an SMTP server blips'
		],
		correct: 0,
		note: 'Every Saga divides steps into: compensatable steps (before the pivot), the pivot step (point of no return), and retriable steps (after the pivot).'
	}}
>

Sagas trade strict **Isolation (I in ACID)** for high availability and lock-free throughput. You manage that lack of isolation with **countermeasures**:

- **Semantic locks:** Mark rows `status = PENDING` or `RESERVATION_HELD` until the saga completes so concurrent readers never ship an unpaid order.
- **Pivot transaction ordering:** Put compensatable steps first (reserve inventory), the **pivot** (charge card) at the point of no return, and **retriable** steps (email receipt, earn loyalty points) after the pivot so they simply retry with backoff instead of undoing a valid sale.
- **Idempotent steps & compensations:** Because retries happen, every `T_i` AND every `C_i` must be idempotent (and `C_i` must even handle arriving _before_ `T_i` finished in out-of-order networks!).

</SocraticStep>

### The Transactional Outbox (solving the dual-write bug)

Even inside a single Saga step, a microservice must update its local database AND publish an event (`OrderCreated`) to Kafka or SQS. Writing to Postgres and calling `kafka.publish()` sequentially in app code is a **dual-write bug**: if the pod crashes right after Postgres commits, the event is never published and the saga hangs forever!

The **Transactional Outbox** solves this cleanly: <Src id="microservices-outbox" />

1. Inside the **exact same local Postgres transaction**, insert the `orders` row AND insert an event row into an `outbox_events(id, aggregate_id, payload, created_at)` table.
2. Either both rows commit together or neither commits — zero dual-write window!
3. A separate **relay process** (polling `outbox_events` or tailing Postgres's WAL via **Debezium CDC**) publishes each row to Kafka/SQS with at-least-once delivery, and downstream consumers deduplicate by `event_id`.

## Worked example

You are designing a flight + hotel + car booking checkout spanning three independent services (**Flight Service**, **Hotel Service**, **Payment Service**). Peak traffic is **500 bookings/s**, and each external airline/hotel API takes **300–800 ms**.

**Step 1, reject 2PC.** Holding database locks across three services for 800 ms external API calls (which don't even support 2PC prepare!) would cap throughput and freeze the entire site if the coordinator restarted.

**Step 2, design an Orchestrated Saga with a clear pivot.**

1. `T1` _(compensatable)_: Create `booking_77` in Booking DB (`status = PENDING`).
2. `T2` _(compensatable)_: Place a 10-minute hold on the flight seat (`C2`: release hold).
3. `T3` _(compensatable)_: Place a 10-minute hold on the hotel room (`C3`: release hold).
4. `T4` _(pivot)_: Charge the customer's card via Payment Service using `Idempotency-Key: booking_77`.
5. `T5` _(retriable)_: Confirm flight + hotel tickets and mark `booking_77` as `CONFIRMED`, then emit receipt email.

<Checkpoint
	prompt="If 500 bookings/s each hold locks for 800 ms (0.8 s) under a naive 2PC design, how many concurrent distributed transactions are holding locks simultaneously by Little's law?"
	answer={400}
	unit="transactions"
	tolerance={0.1}
	nudge="Apply Little's law (`L = throughput × latency`): multiply 500 bookings/s by 0.8 seconds."
	explanation="500 × 0.8 = 400 concurrent cross-service locked transactions — and if the coordinator crashes, all 400 stay blocked holding inventory locks! A Saga commits each local step in ~5 ms with zero cross-service locks."
/>

**Step 3, guarantee reliable messaging & idempotency.** Each service uses a **Transactional Outbox** (Debezium CDC → Kafka) so no saga reply is ever lost on pod crash. If Payment Service declines at `T4`, the orchestrator durably logs `COMPENSATING`, calls `C3` (release hotel) and `C2` (release flight) with idempotent keys, and marks `booking_77` as `CANCELLED`. If `T5` (confirming the held flight) experiences a transient network timeout after `T4` already charged the card, the orchestrator retries `T5` with exponential backoff (and alerts ops if it exhausts retries) rather than silently abandoning a paid booking.

## In the real world

- **Temporal & AWS Step Functions.** Production teams rarely hand-roll saga state machines from scratch — **Temporal** (evolved from Uber's Cadence) and **AWS Step Functions** persist every workflow step, survive worker crashes, schedule backoff retries, and execute compensating activities deterministically.
- **Debezium (CDC Outbox).** Debezium reads PostgreSQL's WAL or MySQL's binlog directly and streams `outbox_events` rows into Kafka with millisecond latency and zero polling load on the primary database.
- **Google Spanner & CockroachDB (2PC + Paxos/Raft).** Why does Spanner succeed with 2PC where microservices fail? Because Spanner eliminates the **single-point-of-failure coordinator** by replicating both the coordinator and every participant shard as **Paxos/Raft consensus groups** — so a single machine crash never leaves participants blocked in doubt!
- **Uber & Airbnb booking/payment workflows.** Both use orchestrated sagas with idempotent steps, semantic holds (`PENDING` / `RESERVED`), and automated reconciliation jobs to verify external PSP ledgers against internal booking state.

## Trade-offs

| Pattern                  | Consistency / Isolation                             | Availability & Latency                     | Best for                                                |
| ------------------------ | --------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------- |
| **Single-DB ACID**       | Full ACID (strict isolation)                        | Best (1 DB, ms)                            | Whenever data can live in 1 DB or co-located shard      |
| **2PC (XA)**             | Atomic + isolated (locks held)                      | Low (blocking on coordinator crash, slow)  | Tightly coupled Raft-replicated DB shards (Spanner)     |
| **Saga (Orchestrated)**  | Eventual consistency (no isolation; semantic locks) | High (lock-free, works with external APIs) | Multi-microservice workflows (orders, travel, payments) |
| **Transactional Outbox** | At-least-once atomic DB + event                     | High (local ACID + async relay)            | Every microservice that updates a DB and emits events   |

## Interview tips

- **First, try to avoid distributed transactions** by keeping tightly coupled tables in one database or co-located on one shard key.
- When a workflow truly spans services (Orders → Inventory → Payments), propose an **Orchestrated Saga** (explicitly naming **compensating actions**, the **pivot transaction**, and **semantic locks** like `PENDING`).
- Always pair Saga steps with the **Transactional Outbox (or CDC)** to eliminate the DB-plus-queue dual-write bug, and require **idempotent steps and compensations**.
- If asked _"Why not 2PC?"_, give the crisp answer: **2PC is a blocking protocol** (participants hold locks if the coordinator crashes after Phase 1) and external APIs don't support XA prepare locks — unless both coordinator and participants are consensus-replicated like Spanner.

**Common mistakes:**

- **Forgetting that Sagas lack Isolation** — allowing another request to act on a `PENDING` order before payment clears.
- **Compensating steps that cannot actually be undone** (like an already-sent email) instead of ordering them _after_ the pivot transaction as retriable steps.
- **Writing to DB + publishing to Kafka directly in code** without a Transactional Outbox.
- **Assuming compensations can never fail** — compensations must be retried with backoff until they succeed (and must be idempotent).

## Common follow-up questions

### How does Google Spanner use Two-Phase Commit without suffering 2PC's blocking coordinator problem?

<FollowUpProbe>

Classic 2PC blocks when the single coordinator machine crashes between Phase 1 and Phase 2. Spanner replicates **every participant shard AND the transaction coordinator** as a **Paxos consensus group** (3–5 replicas). If the coordinator leader machine dies mid-commit, the Paxos group elects a new leader within seconds from its replicated log and finishes Phase 2 — making the coordinator highly available rather than a blocking SPOF.

</FollowUpProbe>

### What if a compensating transaction (`C2`: release inventory) fails due to a network timeout?

<FollowUpProbe>

A Saga **cannot abort a compensation** — you cannot give up halfway through undoing a failed checkout! Compensating actions must be **retried indefinitely with exponential backoff** (stored durably by the orchestrator), designed to be **strictly idempotent**, and routed to an on-call dead-letter alert if a bug prevents completion after N retries so an operator can intervene.

</FollowUpProbe>

### Orchestration vs. Choreography: when should you choose each for a Saga?

<FollowUpProbe>

Use **Choreography** (services reacting to domain events on Kafka/SQS) for very simple **2–3 step** flows where loose coupling matters and branching is minimal. Use **Orchestration** (Temporal, Step Functions, or an orchestrator service) as soon as a workflow has **4+ steps, conditional branching, timeouts, or complex compensations** — having one readable state machine beats tracing 6 invisible event hops across logs.

</FollowUpProbe>

### What is the "empty compensation" or out-of-order race in a Saga, and how do you handle it?

<FollowUpProbe>

Suppose the orchestrator sends `T2` (reserve seat), `T2` times out over a slow network, and the orchestrator immediately sends `C2` (cancel reservation). If `C2` arrives at Inventory Service _before_ the delayed `T2` packet arrives, `C2` finds nothing to cancel — and then `T2` arrives 1 second later and reserves a seat nobody will ever release! Fix it by recording `saga_id = ABORTED` when `C2` arrives early, so when the delayed `T2` finally shows up, Inventory sees `ABORTED` and rejects `T2` cleanly.

</FollowUpProbe>

## Go deeper

- [Chris Richardson: Microservices.io — Saga Pattern](https://microservices.io/patterns/data/saga.html): orchestration vs. choreography, pivot transactions, and isolation countermeasures.
- [Martin Kleppmann, Designing Data-Intensive Applications — Chapter 9: Consistency and Consensus (2PC)](https://dataintensive.net/): deep dive into why 2PC blocks and how consensus-replicated coordinators fix it.
- [Temporal Documentation: Sagas & Durable Execution](https://temporal.io/blog/saga-pattern-made-easy): how modern durable execution engines implement crash-proof orchestrated sagas.

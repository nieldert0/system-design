<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'svc', label: 'Order Service', x: 20, y: 90, w: 120 },
		{ id: 'db', label: 'Orders DB + Outbox', x: 185, y: 90, w: 145 },
		{ id: 'relay', label: 'CDC / Outbox Relay', x: 375, y: 90, w: 145 },
		{ id: 'broker', label: 'Event Broker', x: 565, y: 90, w: 115 },
		{ id: 'inv', label: 'Inventory Svc', x: 710, y: 20, w: 110 },
		{ id: 'mail', label: 'Email Svc', x: 710, y: 90, w: 110 },
		{ id: 'dlq', label: 'Dead-Letter Queue', x: 710, y: 160, w: 110 }
	];

	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: transactional outbox fan-out',
			steps: [
				{
					caption: 'Order Service writes the new order AND an `OrderPlaced` event row into the `outbox` table inside ONE atomic database transaction — eliminating the dual-write crash window.',
					moves: [
						{ from: 'svc', to: 'db', label: 'TX: order + outbox' }
					],
					visible: ['svc', 'db', 'relay', 'broker', 'inv', 'mail']
				},
				{
					caption: 'CDC (Debezium tailing the DB WAL) or a polling relay reads committed outbox rows and publishes them to the Event Broker with at-least-once delivery.',
					moves: [
						{ from: 'db', to: 'relay', label: 'WAL / poll' },
						{ from: 'relay', to: 'broker', label: 'OrderPlaced' }
					],
					visible: ['svc', 'db', 'relay', 'broker', 'inv', 'mail']
				},
				{
					caption: 'Independent consumer groups (Inventory, Email) consume `OrderPlaced` at their own pace, deduplicating by `event_id` so redeliveries are safe.',
					moves: [
						{ from: 'broker', to: 'inv', label: 'reserve stock' },
						{ from: 'broker', to: 'mail', label: 'send receipt' }
					],
					visible: ['svc', 'db', 'relay', 'broker', 'inv', 'mail']
				}
			]
		},
		{
			kind: 'failure',
			name: 'Failure case: poison-pill event routed to DLQ',
			steps: [
				{
					caption: 'Email Service receives a malformed `OrderPlaced` event (or hits a persistent downstream schema error). Inventory Service succeeds independently.',
					moves: [
						{ from: 'broker', to: 'inv', label: 'ok' },
						{ from: 'broker', to: 'mail', fail: true, label: '3x retry fail' }
					],
					visible: ['svc', 'db', 'relay', 'broker', 'inv', 'mail', 'dlq']
				},
				{
					caption: 'After max retries with exponential backoff, Email Service parks the failing event in the Dead-Letter Queue (DLQ) with error metadata so the main partition keeps moving without blocking other orders.',
					moves: [
						{ from: 'mail', to: 'dlq', label: 'park poison pill' }
					],
					visible: ['svc', 'db', 'relay', 'broker', 'inv', 'mail', 'dlq']
				}
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 1,
			prompt: 'Why does Order Service write the event into a local `outbox` table in the SAME database transaction instead of calling `db.save(order)` followed by `kafka.publish(event)`?',
			options: [
				'Because a crash or network error between `db.save()` and `kafka.publish()` creates a dual-write split: the order is saved, but downstream services never hear about it',
				'Because Kafka cannot accept messages from application servers',
				'Because SQL databases are faster than Kafka'
			],
			correct: 0,
			nudge: 'Imagine the process gets killed by an OOM error 2 ms *after* Postgres commits the order, right *before* the Kafka publish completes. What state is the system left in?'
		}
	];
</script>

<FlowWalkthrough
	title="Transactional outbox, fan-out & dead-letter queue"
	desc="Order Service commits state and an outbox row atomically; a relay publishes to the broker for independent consumers, parking poison pills in a DLQ."
	viewBox="0 0 835 220"
	{boxes}
	{cases}
	{checkpoints}
/>

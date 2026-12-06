<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'orch', label: 'Saga Orchestrator', x: 20, y: 90, w: 150 },
		{ id: 'order', label: 'Order Service', x: 230, y: 20, w: 140 },
		{ id: 'inv', label: 'Inventory Service', x: 230, y: 160, w: 140 },
		{ id: 'pay', label: 'Payment Service', x: 430, y: 90, w: 140 }
	];

	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: all local steps succeed',
			steps: [
				{
					caption: 'Orchestrator runs three local ACID commits in order: create pending order, reserve seat, charge card — then marks the order confirmed.',
					moves: [
						{ from: 'orch', to: 'order', label: 'create' },
						{ from: 'orch', to: 'inv', label: 'reserve' },
						{ from: 'orch', to: 'pay', label: 'charge' }
					],
					sequence: true
				}
			]
		},
		{
			kind: 'failure',
			name: 'Payment declines, compensations undo prior commits',
			steps: [
				{
					caption: 'Step 1: Orchestrator creates a pending order in Order Service (local ACID commit).',
					moves: [
						{ from: 'orch', to: 'order', label: 'create' },
						{ from: 'order', to: 'orch', label: 'ok' }
					],
					sequence: true
				},
				{
					caption: 'Step 2: Orchestrator reserves 1 seat in Inventory Service (local ACID commit).',
					moves: [
						{ from: 'orch', to: 'inv', label: 'reserve' },
						{ from: 'inv', to: 'orch', label: 'ok' }
					],
					sequence: true
				},
				{
					caption: 'Step 3: Payment Service declines the card! Because steps 1 and 2 already committed locally, we cannot SQL ROLLBACK them.',
					moves: [
						{ from: 'orch', to: 'pay', label: 'charge' },
						{ from: 'pay', to: 'orch', fail: true, label: 'declined' }
					],
					sequence: true
				},
				{
					caption: 'Compensation: Orchestrator runs backward compensating actions — release seat in Inventory, then mark Order cancelled.',
					moves: [
						{ from: 'orch', to: 'inv', label: 'release' },
						{ from: 'orch', to: 'order', label: 'cancel' }
					],
					sequence: true
				}
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 3,
			prompt: 'Order Service and Inventory Service already committed their local database transactions. Payment Service just declined the card. How does a Saga undo Steps 1 and 2?',
			options: [
				'Send a single SQL ROLLBACK across all three microservices',
				'Execute compensating transactions in reverse order (release inventory, then mark order cancelled)',
				'Leave the seat reserved forever'
			],
			correct: 1,
			nudge: 'Once a local ACID transaction commits, it can no longer be rolled back at the DB level — you must run explicit semantic undo operations.'
		}
	];
</script>

<FlowWalkthrough
	title="Saga orchestration with compensating actions"
	desc="An order saga commits local transactions in Order and Inventory services, then runs compensating actions in reverse when Payment declines."
	viewBox="0 0 590 220"
	{boxes}
	{cases}
	{checkpoints}
/>

<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'client', label: 'Client (key=k42)', x: 20, y: 90, w: 140 },
		{ id: 'api', label: 'Payment API', x: 220, y: 90, w: 130 },
		{ id: 'store', label: 'Idempotency DB', x: 420, y: 20, w: 140 },
		{ id: 'ledger', label: 'Charge Ledger', x: 420, y: 160, w: 140 }
	];

	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: one attempt',
			steps: [
				{ caption: 'Normal flow: POST /charges with Idempotency-Key: k42 charges the card once, saves k42 -> 200 OK, and the reply arrives.', moves: [{ from: 'client', to: 'api', label: 'k42' }, { from: 'api', to: 'ledger', label: 'charge $50' }, { from: 'api', to: 'store', label: 'save k42' }, { from: 'api', to: 'client', label: '200 OK' }], sequence: true }
			]
		},
		{
			kind: 'failure',
			name: 'The reply is lost, then retried',
			steps: [
				{
					caption: 'Attempt 1: client sends POST /charges with Idempotency-Key: k42.',
					moves: [{ from: 'client', to: 'api', label: 'k42' }]
				},
				{
					caption: 'API charges the card and records k42 -> 200 OK in the same transaction, but the reply drops in the network.',
					moves: [
						{ from: 'api', to: 'ledger', label: 'charge $50' },
						{ from: 'api', to: 'store', label: 'save k42' },
						{ from: 'api', to: 'client', fail: true, label: 'timeout' }
					],
					sequence: true
				},
				{
					caption: 'Attempt 2: client retries after backoff with the exact same Idempotency-Key: k42.',
					moves: [{ from: 'client', to: 'api', label: 'retry k42' }]
				},
				{
					caption: 'API finds k42 in the idempotency store and replays the saved 200 OK — the ledger is never charged twice.',
					moves: [
						{ from: 'api', to: 'store', label: 'hit k42' },
						{ from: 'store', to: 'api', label: 'saved 200' },
						{ from: 'api', to: 'client', label: '200 OK' }
					],
					sequence: true
				}
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 3,
			prompt: 'Attempt 1 charged $50 on the server, then the HTTP response dropped before reaching the client. When the client retries with the same Idempotency-Key, what should the server do?',
			options: [
				'Charge $50 again because it is a new HTTP request',
				'Look up the key, see it already succeeded, and return the stored response without charging again',
				'Return 500 Internal Server Error so the user tries tomorrow'
			],
			correct: 1,
			nudge: 'The whole point of an idempotency key is making retries safe when the client cannot tell whether Attempt 1 succeeded.'
		}
	];
</script>

<FlowWalkthrough
	title="Safe retry with an idempotency key"
	desc="A client retries a timed-out payment request using the same idempotency key; the API returns the stored result instead of charging twice."
	viewBox="0 0 580 220"
	{boxes}
	{cases}
	{checkpoints}
/>

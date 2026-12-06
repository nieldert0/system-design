<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'refill', label: 'Refill: r tokens/s', x: 20, y: 20, w: 160 },
		{ id: 'b3', label: 'Bucket: 3 tokens', x: 220, y: 90, w: 160 },
		{ id: 'b2', label: 'Bucket: 2 tokens', x: 220, y: 90, w: 160 },
		{ id: 'b0', label: 'Bucket: 0 tokens', x: 220, y: 90, w: 160 },
		{ id: 'b1', label: 'Bucket: 1 token', x: 220, y: 90, w: 160 },
		{ id: 'req', label: 'Requests', x: 20, y: 160, w: 120 },
		{ id: 'api', label: 'Service', x: 440, y: 90, w: 110 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: within the rate',
			steps: [
				{ caption: 'The bucket holds up to b tokens (here 3) and refills at r tokens per second.', moves: [{ from: 'refill', to: 'b3' }], visible: ['refill', 'b3', 'req', 'api'] },
				{ caption: 'Each request takes a token and passes.', moves: [{ from: 'req', to: 'b2' }, { from: 'b2', to: 'api' }], visible: ['refill', 'b2', 'req', 'api'] }
			]
		},
		{
			kind: 'failure',
			name: 'A burst empties the bucket',
			steps: [
				{ caption: 'A burst uses the remaining tokens: bursts up to b are allowed.', moves: [{ from: 'req', to: 'b0' }, { from: 'b0', to: 'api' }], visible: ['refill', 'b0', 'req', 'api'] },
				{ caption: 'The bucket is empty, so the next request is rejected with 429.', moves: [{ from: 'b0', to: 'req', fail: true, label: '429' }], visible: ['refill', 'b0', 'req', 'api'] },
				{ caption: 'A token refills, and requests pass again at the average rate r.', moves: [{ from: 'refill', to: 'b1' }], visible: ['refill', 'b1', 'req', 'api'] }
			]
		}
	];
	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 1,
			prompt: 'A full bucket holds b = 3 tokens and refills at r = 1 token/s. A client fires 4 requests in the same millisecond. What happens?',
			options: [
				'3 requests pass immediately (emptying the bucket), and the 4th is rejected with HTTP 429 until a new token refills',
				'Only 1 request passes because the refill rate is 1 token/s',
				'All 4 requests are queued and served smoothly at 1 per second'
			],
			correct: 0,
			nudge: 'A token bucket separates burst capacity (b) from sustained average rate (r). How many tokens are already sitting in the bucket when the 4 requests arrive?'
		}
	];
</script>

<FlowWalkthrough
	title="Token bucket rate limiting"
	desc="A bucket of tokens that refills at a steady rate; requests take tokens or are rejected."
	viewBox="0 0 570 220"
	{boxes}
	{cases}
	{checkpoints}
/>

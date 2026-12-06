<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'sign', label: '0 (1 bit)', x: 20, y: 30, w: 90 },
		{ id: 'ts', label: 'Timestamp (41 bits)', x: 120, y: 30, w: 170 },
		{ id: 'node', label: 'DC + Worker (10 bits)', x: 300, y: 30, w: 160 },
		{ id: 'seq', label: 'Seq (12 bits)', x: 470, y: 30, w: 110 },
		{ id: 'id', label: '64-bit Sortable Unique ID', x: 180, y: 150, w: 230 }
	];

	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: assembling a 64-bit Snowflake ID',
			steps: [
				{
					caption: 'Bit 0 is always 0 so the 64-bit integer stays positive across signed SQL BIGINT types.',
					moves: [{ from: 'sign', to: 'id', label: 'sign' }]
				},
				{
					caption: 'Bits 1-41 hold milliseconds since a custom epoch (~69 years), making IDs roughly time-sortable for append-friendly B-tree indexes.',
					moves: [{ from: 'ts', to: 'id', label: 'ms' }]
				},
				{
					caption: 'Bits 42-51 encode Datacenter (5 bits) + Worker ID (5 bits) = up to 1,024 independent nodes generating IDs with zero per-request coordination.',
					moves: [{ from: 'node', to: 'id', label: 'node' }]
				},
				{
					caption: 'Bits 52-63 hold a 12-bit per-millisecond sequence counter (0..4,095), yielding up to 4,096 IDs/ms (4.09M/s) per single worker.',
					moves: [{ from: 'seq', to: 'id', label: '0..4095' }]
				}
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 3,
			prompt: 'With 12 bits for the per-millisecond sequence counter on each worker node, how many unique IDs can ONE worker generate in a single millisecond?',
			options: [
				'12 IDs/ms',
				'1,024 IDs/ms',
				'4,096 IDs/ms (2^12)'
			],
			correct: 2,
			nudge: '12 binary bits represent values 0 through 2^12 - 1. What is 2^12?'
		}
	];
</script>

<FlowWalkthrough
	title="Twitter Snowflake 64-bit ID layout"
	desc="A 64-bit Snowflake ID packs a sign bit, 41-bit timestamp, 10-bit datacenter/worker ID, and 12-bit per-millisecond sequence number."
	viewBox="0 0 600 220"
	{boxes}
	{cases}
	{checkpoints}
/>

<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'client', label: 'Client Query', x: 20, y: 90, w: 120 },
		{ id: 'coord', label: 'Coordinator Node', x: 185, y: 90, w: 145 },
		{ id: 's1', label: 'Shard 1 (Seg A/B)', x: 385, y: 20, w: 145 },
		{ id: 's2', label: 'Shard 2 (Seg C/D)', x: 385, y: 90, w: 145 },
		{ id: 's3', label: 'Shard 3 (Seg E/F)', x: 385, y: 160, w: 145 },
		{ id: 's3slow', label: 'Shard 3 (Timeout)', x: 385, y: 160, w: 145 },
		{ id: 'merge', label: 'Top-K Merge & Fetch', x: 580, y: 90, w: 155 }
	];

	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: scatter-gather query & fetch',
			steps: [
				{
					caption: 'Client searches for "distributed consensus" (top 10). Coordinator analyzes the query into tokens ["distribut", "consensus"] and fans out to every shard.',
					moves: [
						{ from: 'client', to: 'coord', label: 'q=distributed consensus' }
					],
					visible: ['client', 'coord', 's1', 's2', 's3', 'merge']
				},
				{
					caption: 'Query phase (scatter): Coordinator asks all 3 shards for their local top-10 (docId, BM25 score) pairs — never full documents yet.',
					moves: [
						{ from: 'coord', to: 's1', label: 'top 10 ids' },
						{ from: 'coord', to: 's2', label: 'top 10 ids' },
						{ from: 'coord', to: 's3', label: 'top 10 ids' }
					],
					visible: ['client', 'coord', 's1', 's2', 's3', 'merge']
				},
				{
					caption: 'Each shard intersects posting lists for both tokens across its immutable Lucene segments, computes BM25 scores, and sends its top 10 (docId, score) pairs to the merge queue.',
					moves: [
						{ from: 's1', to: 'merge', label: '10 scores' },
						{ from: 's2', to: 'merge', label: '10 scores' },
						{ from: 's3', to: 'merge', label: '10 scores' }
					],
					visible: ['client', 'coord', 's1', 's2', 's3', 'merge']
				},
				{
					caption: 'Fetch phase: Coordinator picks the global top 10 docIds from the 30 candidates, fetches only those 10 full JSON bodies from their owning shards, and returns the page.',
					moves: [
						{ from: 'merge', to: 'coord', label: 'global top 10' },
						{ from: 'coord', to: 'client', label: '10 docs' }
					],
					visible: ['client', 'coord', 's1', 's2', 's3', 'merge']
				}
			]
		},
		{
			kind: 'failure',
			name: 'Failure case: one slow shard triggers tail latency',
			steps: [
				{
					caption: 'Coordinator fans out the search to all 3 shards. Shards 1 and 2 answer in 12 ms, but Shard 3 is stuck in a heavy segment merge and times out.',
					moves: [
						{ from: 'coord', to: 's1', label: '12 ms' },
						{ from: 'coord', to: 's2', label: '14 ms' },
						{ from: 'coord', to: 's3slow', fail: true, label: 'timeout' }
					],
					visible: ['client', 'coord', 's1', 's2', 's3slow', 'merge']
				},
				{
					caption: 'With partial results enabled (or a replica retry), Coordinator merges top-K from Shards 1 and 2 and returns partial hits flagged with `timed_out: true` rather than failing the whole search.',
					moves: [
						{ from: 's1', to: 'merge', label: '10 scores' },
						{ from: 's2', to: 'merge', label: '10 scores' },
						{ from: 'merge', to: 'coord', label: 'partial top 10' }
					],
					visible: ['client', 'coord', 's1', 's2', 's3slow', 'merge']
				}
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 2,
			prompt: 'A search index has 5 shards and the user asks for page 1 (top 10 results). In the Query phase, why does each shard return only (docId, score) pairs instead of full JSON documents?',
			options: [
				'To avoid transferring 50 full document bodies when 40 of them will be discarded after global top-10 ranking',
				'Because shards do not store document bodies',
				'Because BM25 can only score 1 shard at a time'
			],
			correct: 0,
			nudge: 'Across 5 shards, 5 × 10 = 50 candidates come back, but the user only sees 10. What happens to network bandwidth if every shard ships full multi-KB documents before merging?'
		}
	];
</script>

<FlowWalkthrough
	title="Distributed inverted index: query-then-fetch"
	desc="A coordinator scatters a tokenized search query across 3 shards, merges local top-K BM25 scores, and fetches only the winning documents."
	viewBox="0 0 755 220"
	{boxes}
	{cases}
	{checkpoints}
/>

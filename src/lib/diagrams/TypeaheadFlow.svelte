<script lang="ts">
	import FlowWalkthrough, { type FlowBox, type FlowCases } from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'client', label: 'Client', x: 10, y: 100, w: 100 },
		{ id: 'lb', label: 'Load balancer', x: 150, y: 100, w: 140 },
		{ id: 'suggest', label: 'Suggest server (trie in RAM)', x: 330, y: 100, w: 190 },
		{ id: 'log', label: 'Query log', x: 200, y: 220, w: 140 },
		{ id: 'builder', label: 'Batch builder', x: 380, y: 220, w: 140 },
		{ id: 'storage', label: 'Snapshot store', x: 560, y: 100, w: 150 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'The normal path',
			steps: [
				{ caption: 'The user types "fac"; after a 100 ms pause the client sends GET /suggest?q=fac.', moves: [{ from: 'client', to: 'lb' }] },
				{ caption: 'The load balancer routes the request to a server that owns the "f" shard.', moves: [{ from: 'lb', to: 'suggest' }] },
				{ caption: 'The server walks the trie f → a → c and reads the top-10 list already stored at that node.', moves: [], visible: ['client', 'lb', 'suggest', 'log', 'builder', 'storage'] },
				{ caption: 'It returns the ranked suggestions. No database or disk is touched, which keeps the lookup in microseconds.', moves: [{ from: 'suggest', to: 'client' }] },
				{ caption: 'When the user finishes a search, the client posts it to the query log, which appends it asynchronously.', moves: [{ from: 'client', to: 'log' }] },
				{ caption: 'Every hour the batch builder folds the log into popularity counts and rebuilds the trie.', moves: [{ from: 'log', to: 'builder' }] },
				{ caption: 'It writes a new snapshot per shard to object storage, and each server swaps it in atomically.', moves: [{ from: 'builder', to: 'storage' }, { from: 'storage', to: 'suggest' }] }
			]
		}
	];
</script>

<FlowWalkthrough
	title="Typeahead: serve a prefix from memory, then rebuild it in the background"
	desc="A client, a load balancer, trie servers, a query log, an hourly builder and a snapshot store."
	viewBox="0 0 720 300"
	{boxes}
	{cases}
/>

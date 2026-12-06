<script lang="ts">
	import FlowWalkthrough, { type FlowBox, type FlowCases } from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'client', label: 'Map client', x: 20, y: 100, w: 120 },
		{ id: 'api', label: 'Search API', x: 180, y: 100, w: 130 },
		{ id: 'cover', label: 'Cover the radius', x: 360, y: 20, w: 160 },
		{ id: 'cache', label: 'Cell cache', x: 360, y: 100, w: 160 },
		{ id: 'index', label: 'Cell index', x: 570, y: 100, w: 120 },
		{ id: 'rank', label: 'Rank and ETA', x: 570, y: 20, w: 130 },
		{ id: 'docs', label: 'Place documents', x: 360, y: 190, w: 160 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'The normal path',
			steps: [
				{ caption: 'A client sends a latitude, longitude, and radius to the search API.', moves: [{ from: 'client', to: 'api' }], visible: ['client', 'api'] },
				{ caption: 'The API converts the point to a cell and covers the circle with that cell and its rings.', moves: [{ from: 'api', to: 'cover' }], visible: ['client', 'api', 'cover'] },
				{ caption: 'It reads the whole list for each covered cell from the cell cache.', moves: [{ from: 'cover', to: 'cache' }, { from: 'api', to: 'cache' }], visible: ['client', 'api', 'cover', 'cache'] },
				{ caption: 'On a miss, the batch-built list comes from the cell index and warms the cache.', moves: [{ from: 'cache', to: 'index', fail: true, label: 'miss' }, { from: 'index', to: 'cache' }], visible: ['client', 'api', 'cover', 'cache', 'index'] },
				{ caption: 'Candidates are filtered by exact great-circle distance, so cell corners fall away.', moves: [{ from: 'cache', to: 'api', label: '~1,400' }], visible: ['client', 'api', 'cover', 'cache', 'index'] },
				{ caption: 'Only the top 40 ids are hydrated to full result cards from the document store.', moves: [{ from: 'api', to: 'docs', label: 'top 40' }], visible: ['client', 'api', 'docs'] },
				{ caption: 'Scores blend distance, rating, and travel time; the API returns the top 20.', moves: [{ from: 'docs', to: 'rank' }, { from: 'rank', to: 'api' }, { from: 'api', to: 'client', label: '20' }], visible: ['client', 'api', 'docs', 'rank'] }
			]
		}
	];
</script>

<FlowWalkthrough
	title="Nearby places: cover a radius with cells, then filter exactly"
	desc="A map client, a search API, a cell cache, the batch cell index, place documents and a ranking step."
	viewBox="0 0 720 260"
	{boxes}
	{cases}
/>

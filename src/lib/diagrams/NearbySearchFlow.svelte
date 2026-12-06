<script lang="ts">
	import FlowWalkthrough, { type FlowBox, type FlowCases } from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'user', label: 'User', x: 20, y: 80, w: 100 },
		{ id: 'search', label: 'Search service', x: 160, y: 20, w: 140 },
		{ id: 'index', label: 'In-memory index', x: 340, y: 20, w: 140 },
		{ id: 'biz', label: 'Business service', x: 160, y: 140, w: 140 },
		{ id: 'db', label: 'Cache + DB', x: 340, y: 140, w: 140 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Search, then open one',
			steps: [
				{ caption: 'The user sends position, radius and category to the search service.', moves: [{ from: 'user', to: 'search' }] },
				{ caption: 'It picks a cell size for the radius and reads the IDs in the cell and its neighbours from memory.', moves: [{ from: 'search', to: 'index', label: '9 cells' }, { from: 'index', to: 'search' }] },
				{ caption: 'It filters by exact distance and category, ranks by distance and rating, and returns a page.', moves: [{ from: 'search', to: 'user' }] },
				{ caption: 'The user taps a result; the business service serves its details from the cache, or the database on a miss.', moves: [{ from: 'user', to: 'biz' }, { from: 'biz', to: 'db' }, { from: 'db', to: 'biz' }, { from: 'biz', to: 'user' }] }
			]
		},
		{
			kind: 'variant',
			name: 'A sparse area',
			steps: [
				{ caption: 'A rural search finds only 2 places within 1 km.', moves: [{ from: 'user', to: 'search' }, { from: 'search', to: 'index' }, { from: 'index', to: 'search', fail: true, label: 'too few' }] },
				{ caption: 'The service widens by a ring of cells, or a coarser cell size, and searches again.', moves: [{ from: 'search', to: 'index', label: 'wider' }, { from: 'index', to: 'search' }] },
				{ caption: 'It returns a full page and tells the user the radius was widened.', moves: [{ from: 'search', to: 'user' }] }
			]
		}
	];
</script>

<FlowWalkthrough
	title="Nearby places: search and details"
	desc="A user, a search service with an in-memory geo index, and a business service with a cache and database."
	viewBox="0 0 500 200"
	{boxes}
	{cases}
/>

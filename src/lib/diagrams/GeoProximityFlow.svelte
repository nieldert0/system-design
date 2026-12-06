<script lang="ts">
	import FlowWalkthrough, { type FlowBox, type FlowCases } from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'user', label: 'User', x: 20, y: 80, w: 100 },
		{ id: 'cells', label: 'Cell + 8 neighbours', x: 160, y: 20, w: 160 },
		{ id: 'index', label: 'Cell index', x: 360, y: 20, w: 120 },
		{ id: 'cands', label: 'Candidates', x: 360, y: 140, w: 120 },
		{ id: 'filter', label: 'Distance filter', x: 160, y: 140, w: 160 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Places within 2 km',
			steps: [
				{ caption: 'The user sends their position and a radius.', moves: [{ from: 'user', to: 'cells' }] },
				{ caption: 'The service computes the geohash cell they stand in, plus its 8 neighbours.', moves: [{ from: 'cells', to: 'index', label: '9 cells' }] },
				{ caption: 'A prefix lookup per cell returns every place inside those cells.', moves: [{ from: 'index', to: 'cands' }] },
				{ caption: 'Cells only approximate a circle, so exact distances are computed and places outside 2 km dropped.', moves: [{ from: 'cands', to: 'filter' }, { from: 'filter', to: 'filter', fail: true, label: 'too far' }] },
				{ caption: 'The rest are sorted by distance and returned.', moves: [{ from: 'filter', to: 'user' }] }
			]
		},
		{
			kind: 'failure',
			name: 'Only the user’s own cell',
			steps: [
				{ caption: 'The service looks up only the cell the user stands in.', moves: [{ from: 'user', to: 'cells' }, { from: 'cells', to: 'index', label: '1 cell' }] },
				{ caption: 'A café 20 m away sits across the cell edge, so it never becomes a candidate.', moves: [{ from: 'index', to: 'cands', fail: true, label: 'missed' }] },
				{ caption: 'The user gets results that skip the closest place. Query the neighbours too.', moves: [{ from: 'cands', to: 'filter' }, { from: 'filter', to: 'user' }] }
			]
		}
	];
</script>

<FlowWalkthrough
	title="Geospatial index: a proximity query"
	desc="A user, the cell and its neighbours, a cell index, candidate places and an exact distance filter."
	viewBox="0 0 500 200"
	{boxes}
	{cases}
/>

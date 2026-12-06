<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'app', label: 'Application', x: 20, y: 80, w: 130 },
		{ id: 'cache', label: 'Cache', x: 260, y: 20, w: 120 },
		{ id: 'db', label: 'Database', x: 260, y: 150, w: 120 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: a hit',
			steps: [
				{ caption: 'The application looks for the entry in the cache, and finds it.', moves: [{ from: 'app', to: 'cache' }] },
				{ caption: 'The cache returns it straight away. The database is never touched.', moves: [{ from: 'cache', to: 'app', label: 'hit' }] }
			]
		},
		{
			kind: 'failure',
			name: 'Cache miss',
			steps: [
				{ caption: 'This time the entry is not in the cache: a miss.', moves: [{ from: 'app', to: 'cache', fail: true, label: 'miss' }] },
				{ caption: 'The application loads the entry from the database itself.', moves: [{ from: 'app', to: 'db' }, { from: 'db', to: 'app' }], sequence: true },
				{ caption: 'It writes the entry into the cache and returns it, so the next read is a hit.', moves: [{ from: 'app', to: 'cache', label: 'set' }] }
			]
		}
	];
	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 3,
			prompt: 'The application just got a cache miss. Who queries the database in cache-aside?',
			options: [
				'The cache queries the database automatically',
				'The application queries the database, then writes the result back to the cache',
				'The database pushes the missing row to the cache'
			],
			correct: 1,
			nudge: 'In cache-aside, the cache never talks to the database — the application owns both calls.'
		}
	];
</script>

<FlowWalkthrough
	title="Cache-aside: a hit, then a miss"
	desc="An application, a cache and a database."
	viewBox="0 0 400 210"
	{boxes}
	{cases}
	{checkpoints}
/>

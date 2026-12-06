<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'client', label: 'Browser (Debounce)', x: 15, y: 90, w: 135 },
		{ id: 'cdn', label: 'CDN / Edge Cache', x: 185, y: 90, w: 135 },
		{ id: 'trie', label: 'Trie Service', x: 365, y: 25, w: 140 },
		{ id: 'trieSlow', label: 'Trie Shard (Slow)', x: 365, y: 25, w: 140 },
		{ id: 'replica', label: 'Trie Replica', x: 365, y: 155, w: 140 },
		{ id: 'queue', label: 'Query Log Queue', x: 545, y: 90, w: 120 },
		{ id: 'builder', label: 'Offline Builder', x: 695, y: 90, w: 110 }
	];

	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: debounced lookup & async rebuild',
			steps: [
				{
					caption: 'User types "sys". After a 150 ms debounce pause, the browser checks its local prefix cache and sends GET /api/v1/suggest?q=sys to the nearest CDN edge.',
					moves: [
						{ from: 'client', to: 'cdn', label: 'q=sys (debounced)' }
					],
					visible: ['client', 'cdn', 'trie', 'queue', 'builder']
				},
				{
					caption: 'On a CDN miss, the edge forwards the prefix to the Trie Service. The service walks 3 character edges (s -> y -> s) in O(p) time and reads the precomputed top-10 list stored directly on that node.',
					moves: [
						{ from: 'cdn', to: 'trie', label: 'prefix lookup' }
					],
					visible: ['client', 'cdn', 'trie', 'queue', 'builder']
				},
				{
					caption: 'Trie Service returns the top-10 suggestions in under 10 ms. The CDN caches popular short prefixes with a short TTL and replies to the browser within the 50 ms budget.',
					moves: [
						{ from: 'trie', to: 'cdn', label: 'top 10 (6 ms)' },
						{ from: 'cdn', to: 'client', label: '200 OK (cached)' }
					],
					visible: ['client', 'cdn', 'trie', 'queue', 'builder']
				},
				{
					caption: 'Async write path: when the user submits "system design", the completed query is appended to a log queue. Offline builders aggregate frequencies and periodically publish immutable trie snapshots to Trie Service nodes.',
					moves: [
						{ from: 'client', to: 'queue', label: 'submitted query' },
						{ from: 'queue', to: 'builder', label: 'hourly batch' },
						{ from: 'builder', to: 'trie', label: 'atomic snapshot' }
					],
					visible: ['client', 'cdn', 'trie', 'queue', 'builder']
				}
			]
		},
		{
			kind: 'failure',
			name: 'Failure case: hot prefix miss & slow trie shard',
			steps: [
				{
					caption: 'A breaking news prefix misses the CDN cache. The edge routes the request to the primary Trie Shard, which stalls during a garbage-collection pause and crosses the 25 ms hedge deadline.',
					moves: [
						{ from: 'client', to: 'cdn', label: 'q=eclip' },
						{ from: 'cdn', to: 'trieSlow', fail: true, label: 'slow / GC stall' }
					],
					visible: ['client', 'cdn', 'trieSlow', 'replica']
				},
				{
					caption: 'Because every trie shard serves an identical read-only snapshot, the router immediately fires a hedged request to a healthy Trie Replica and cancels the slow call.',
					moves: [
						{ from: 'cdn', to: 'replica', label: 'hedged retry' }
					],
					visible: ['client', 'cdn', 'trieSlow', 'replica']
				},
				{
					caption: 'The replica returns the precomputed top-10 list in 5 ms. The CDN caches the response with request coalescing so thousands of concurrent keystrokes for the same trending prefix never stampede the origin.',
					moves: [
						{ from: 'replica', to: 'cdn', label: 'top 10 (5 ms)' },
						{ from: 'cdn', to: 'client', label: '200 OK' }
					],
					visible: ['client', 'cdn', 'trieSlow', 'replica']
				}
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 2,
			prompt: 'The Trie Service just reached the node for prefix "sys". Why does it read a precomputed top-10 list stored on that node instead of traversing all descendant nodes at query time?',
			options: [
				'Walking every descendant under a short prefix like "s" or "sys" could visit millions of nodes and blow past the 50 ms latency budget',
				'Tries cannot be traversed downward from an internal node',
				'Storing top-10 lists on each node uses less memory than storing only leaf frequencies'
			],
			correct: 0,
			nudge: 'Think about how many completed queries start with the single letter "a" or "s". How long would a full subtree traversal and sort take on every keystroke?'
		}
	];
</script>

<FlowWalkthrough
	title="Typeahead autocomplete: debounced prefix lookup and offline trie rebuild"
	desc="Keystrokes are debounced at the client, served from CDN or read-only Trie Service nodes with precomputed top-K lists, while completed searches flow asynchronously into an offline trie builder."
	viewBox="0 0 820 230"
	{boxes}
	{cases}
	{checkpoints}
/>

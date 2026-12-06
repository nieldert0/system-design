<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCases,
		type FlowCheckpoint
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'author', label: 'Author', x: 20, y: 80, w: 100 },
		{ id: 'api', label: 'Write API', x: 150, y: 80, w: 120 },
		{ id: 'db', label: 'Tweet store', x: 300, y: 20, w: 130 },
		{ id: 'fan', label: 'Fan-out service', x: 300, y: 140, w: 130 },
		{ id: 't1', label: 'Follower A timeline', x: 460, y: 20, w: 170 },
		{ id: 't2', label: 'Follower B timeline', x: 460, y: 140, w: 170 },
		{ id: 'reader', label: 'Follower A reads', x: 460, y: 240, w: 170 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Fan-out on write',
			steps: [
				{ caption: 'Post: the author sends a tweet to the write API.', moves: [{ from: 'author', to: 'api' }] },
				{ caption: 'The tweet is saved once in the tweet store, and a fan-out job is queued.', moves: [{ from: 'api', to: 'db' }, { from: 'api', to: 'fan' }] },
				{ caption: "Fan-out: the service looks up the author's followers and pushes the tweet ID into each follower's timeline in the cache.", moves: [{ from: 'fan', to: 't1' }, { from: 'fan', to: 't2' }] },
				{ caption: 'Read: a follower opens their home timeline, which is already built in the cache, so it is one fast read.', moves: [{ from: 't1', to: 'reader' }] }
			]
		}
	];
	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 2,
			prompt:
				'Before the fan-out service writes to each follower timeline in the cache, what should it push into those timeline lists?',
			options: [
				'Only the 8-byte tweet ID, so timelines stay tiny in RAM and tweet text or deletes are resolved in one place at read time',
				'The entire tweet JSON, author profile, and embedded image bytes so no extra lookup is ever needed',
				'A SQL query string that each follower runs against the tweet database'
			],
			correct: 0,
			nudge:
				'If an author has 50,000 followers and edits or deletes a tweet, compare copying 500 bytes 50,000 times versus copying an 8-byte ID.'
		},
		{
			beforeStep: 3,
			prompt:
				'Suppose the author is a celebrity with 50 million followers. What goes wrong if we run pure fan-out on write for their tweet?',
			options: [
				'One tweet explodes into 50 million cache writes, saturating the fan-out queue and delaying delivery for minutes',
				'The tweet cannot be saved to the tweet store',
				'Followers can no longer read from the cache'
			],
			correct: 0,
			nudge:
				'Multiply one post by 50 million follower timelines: even at 100,000 cache writes per second, how long does that single tweet tie up the fan-out workers?'
		}
	];
</script>

<FlowWalkthrough
	title="Twitter timeline: fan-out on write"
	desc="An author, a write API, a tweet store, a fan-out service, and two followers' cached timelines."
	viewBox="0 0 650 300"
	{boxes}
	{cases}
	{checkpoints}
/>

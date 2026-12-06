<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'n1', label: 'Node 1 (Leader T1)', x: 20, y: 20, w: 150 },
		{ id: 'n1dead', label: 'Node 1 (Down)', x: 20, y: 20, w: 150 },
		{ id: 'n2', label: 'Node 2 (Follower)', x: 220, y: 90, w: 150 },
		{ id: 'n2cand', label: 'Node 2 (Cand T2)', x: 220, y: 90, w: 150 },
		{ id: 'n2lead', label: 'Node 2 (Leader T2)', x: 220, y: 90, w: 150 },
		{ id: 'n3', label: 'Node 3 (Follower)', x: 420, y: 20, w: 150 },
		{ id: 'n4', label: 'Node 4 (Follower)', x: 420, y: 160, w: 150 },
		{ id: 'n5', label: 'Node 5 (Follower)', x: 20, y: 160, w: 150 }
	];

	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: steady-state heartbeats',
			steps: [
				{
					caption: 'Term 1: Node 1 is Leader and sends periodic heartbeats to all four followers, resetting their election timers.',
					moves: [
						{ from: 'n1', to: 'n2', label: 'T1 hb' },
						{ from: 'n1', to: 'n3' },
						{ from: 'n1', to: 'n4' },
						{ from: 'n1', to: 'n5' }
					],
					visible: ['n1', 'n2', 'n3', 'n4', 'n5']
				}
			]
		},
		{
			kind: 'failure',
			name: 'Leader crashes, majority elects Term 2 leader',
			steps: [
				{
					caption: 'Node 1 crashes and stops sending heartbeats. Followers wait for their randomized election timeouts.',
					moves: [{ from: 'n1dead', to: 'n2', fail: true, label: 'no hb' }],
					visible: ['n1dead', 'n2', 'n3', 'n4', 'n5']
				},
				{
					caption: 'Node 2 times out first, increments to Term 2 as Candidate, votes for itself (1/5), and sends RequestVote(Term 2) to peers.',
					moves: [
						{ from: 'n2cand', to: 'n3', label: 'vote?' },
						{ from: 'n2cand', to: 'n4', label: 'vote?' },
						{ from: 'n2cand', to: 'n5', label: 'vote?' }
					],
					visible: ['n1dead', 'n2cand', 'n3', 'n4', 'n5']
				},
				{
					caption: 'Nodes 3 and 4 grant their votes for Term 2 (3/5 = majority quorum).',
					moves: [
						{ from: 'n3', to: 'n2cand', label: 'yes' },
						{ from: 'n4', to: 'n2cand', label: 'yes' }
					],
					visible: ['n1dead', 'n2cand', 'n3', 'n4', 'n5']
				},
				{
					caption: 'Node 2 becomes Leader for Term 2 and broadcasts heartbeats. If Node 1 recovers with stale Term 1, peers reject it and Node 1 steps down.',
					moves: [
						{ from: 'n2lead', to: 'n3', label: 'T2 hb' },
						{ from: 'n2lead', to: 'n4', label: 'T2 hb' },
						{ from: 'n2lead', to: 'n5', label: 'T2 hb' }
					],
					visible: ['n1dead', 'n2lead', 'n3', 'n4', 'n5']
				}
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 2,
			prompt: 'In a 5-node Raft cluster, Node 1 dies and Node 2 becomes a Candidate (voting for itself). How many additional votes from peers does Node 2 need to win a majority quorum?',
			options: [
				'1 more vote (2 of 5)',
				'2 more votes (3 of 5 total)',
				'All 4 remaining peers (5 of 5)'
			],
			correct: 1,
			nudge: 'A strict majority of 5 nodes is floor(5/2) + 1 = 3. Since Node 2 already voted for itself, how many more peer votes make 3?'
		}
	];
</script>

<FlowWalkthrough
	title="Raft leader election and quorum"
	desc="A 5-node cluster elects a new leader in Term 2 after Node 1 fails, using a 3-of-5 majority quorum."
	viewBox="0 0 590 220"
	{boxes}
	{cases}
	{checkpoints}
/>

<script lang="ts">
	import FlowWalkthrough, { type FlowBox, type FlowCases } from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'client', label: 'Client', x: 20, y: 80, w: 100 },
		{ id: 'coord', label: 'Coordinator', x: 160, y: 80, w: 120 },
		{ id: 'a', label: 'Replica A', x: 340, y: 10, w: 120 },
		{ id: 'b', label: 'Replica B', x: 340, y: 80, w: 120 },
		{ id: 'c', label: 'Replica C', x: 340, y: 150, w: 120 },
		{ id: 'd', label: 'Stand-in D', x: 160, y: 170, w: 120 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Quorum write, N = 3, W = 2',
			steps: [
				{ caption: 'The client sends put(cart:42) to a node in the key’s preference list, which coordinates.', moves: [{ from: 'client', to: 'coord' }], visible: ['client', 'coord', 'a', 'b', 'c'] },
				{ caption: 'The coordinator stamps a version and sends the write to all three replicas.', moves: [{ from: 'coord', to: 'a' }, { from: 'coord', to: 'b' }, { from: 'coord', to: 'c' }], visible: ['client', 'coord', 'a', 'b', 'c'] },
				{ caption: 'As soon as two replicas acknowledge, W = 2 is met; the slow third catches up later.', moves: [{ from: 'a', to: 'coord' }, { from: 'b', to: 'coord' }], visible: ['client', 'coord', 'a', 'b', 'c'] },
				{ caption: 'The coordinator acknowledges the write to the client.', moves: [{ from: 'coord', to: 'client' }], visible: ['client', 'coord', 'a', 'b', 'c'] }
			]
		},
		{
			kind: 'failure',
			name: 'Replica C is down',
			steps: [
				{ caption: 'The write reaches A and B, but C does not answer.', moves: [{ from: 'client', to: 'coord' }, { from: 'coord', to: 'a' }, { from: 'coord', to: 'b' }, { from: 'coord', to: 'c', fail: true, label: 'down' }] },
				{ caption: 'Sloppy quorum: the next healthy node, D, stores C’s copy with a hint saying who it belongs to.', moves: [{ from: 'coord', to: 'd', label: 'hint for C' }] },
				{ caption: 'W = 2 is met by A and B, so the client gets its acknowledgement.', moves: [{ from: 'a', to: 'coord' }, { from: 'b', to: 'coord' }, { from: 'coord', to: 'client' }] },
				{ caption: 'When C recovers, D hands the write back and deletes its copy: hinted handoff.', moves: [{ from: 'd', to: 'c', label: 'handoff' }] }
			]
		}
	];
</script>

<FlowWalkthrough
	title="Key-value store: quorum writes and hinted handoff"
	desc="A client, a coordinator node, three replicas of the key and a stand-in node that holds hints."
	viewBox="0 0 480 210"
	{boxes}
	{cases}
/>

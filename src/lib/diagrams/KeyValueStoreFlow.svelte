<script lang="ts">
	import FlowWalkthrough, { type FlowBox, type FlowCases } from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'client', label: 'Client', x: 20, y: 95, w: 100 },
		{ id: 'coord', label: 'Coordinator', x: 160, y: 95, w: 130 },
		{ id: 'ring', label: 'Hash ring (N=3)', x: 160, y: 15, w: 150 },
		{ id: 'a', label: 'Replica A', x: 350, y: 20, w: 120 },
		{ id: 'b', label: 'Replica B', x: 350, y: 95, w: 120 },
		{ id: 'c', label: 'Replica C', x: 350, y: 170, w: 120 },
		{ id: 'hint', label: 'Hint store', x: 520, y: 170, w: 120 },
		{ id: 'merkle', label: 'Merkle repair', x: 520, y: 20, w: 130 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'The normal path',
			steps: [
				{ caption: 'The client hashes the key and sends the request to any node, which becomes the coordinator.', moves: [{ from: 'client', to: 'coord' }], visible: ['client', 'coord'] },
				{ caption: 'The coordinator walks the ring to the first three distinct nodes: the preference list.', moves: [{ from: 'coord', to: 'ring' }], visible: ['client', 'coord', 'ring'] },
				{ caption: 'A write fans out to all three replicas in parallel, each bumping its counter in the vector clock.', moves: [{ from: 'ring', to: 'a' }, { from: 'ring', to: 'b' }, { from: 'ring', to: 'c' }], visible: ['client', 'coord', 'ring', 'a', 'b', 'c'] },
				{ caption: 'The write returns once W = 2 replicas have acknowledged, so one slow replica cannot block it.', moves: [{ from: 'b', to: 'coord', label: 'ack' }, { from: 'coord', to: 'client', label: 'W=2' }], visible: ['client', 'coord', 'a', 'b', 'c'] },
				{ caption: 'A read asks R = 2 replicas; R + W > N means the sets overlap, so the newest value is in one of them.', moves: [{ from: 'coord', to: 'a' }, { from: 'coord', to: 'b' }], visible: ['client', 'coord', 'a', 'b', 'c'] },
				{ caption: 'If a replica was stale, the coordinator repairs it with the newest value on the way back.', moves: [{ from: 'coord', to: 'c', label: 'repair' }], visible: ['client', 'coord', 'a', 'b', 'c'] },
				{ caption: 'A replica that is down gets its writes parked as hints elsewhere, then replayed when it returns.', moves: [{ from: 'coord', to: 'hint', fail: true, label: 'down' }], visible: ['coord', 'a', 'b', 'c', 'hint'] },
				{ caption: 'For anything hints missed, replicas compare Merkle trees and repair only the ranges that differ.', moves: [{ from: 'a', to: 'merkle' }, { from: 'merkle', to: 'c', label: 'diff' }], visible: ['a', 'b', 'c', 'merkle'] }
			]
		}
	];
</script>

<FlowWalkthrough
	title="A leaderless key-value store: quorum write, quorum read, then repair"
	desc="A client, a coordinator, a hash ring, three replicas, a hint store and Merkle-tree anti-entropy."
	viewBox="0 0 680 240"
	{boxes}
	{cases}
/>

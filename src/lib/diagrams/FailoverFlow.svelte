<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'c', label: 'Clients', x: 20, y: 80, w: 100 },
		{ id: 'a', label: 'Active (owns IP)', x: 200, y: 20, w: 160 },
		{ id: 'ax', label: 'Active ✕', x: 200, y: 20, w: 160 },
		{ id: 'p', label: 'Passive', x: 200, y: 140, w: 160 },
		{ id: 'pa', label: 'New active (owns IP)', x: 200, y: 140, w: 160 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow',
			steps: [
				{ caption: 'The active server handles traffic and sends heartbeats to the passive one on standby.', moves: [{ from: 'c', to: 'a' }, { from: 'a', to: 'p', label: 'heartbeat' }], visible: ['c', 'a', 'p'] }
			]
		},
		{
			kind: 'failure',
			name: 'The active server dies',
			steps: [
				{ caption: 'The active server dies, and the heartbeats stop.', moves: [{ from: 'ax', to: 'p', fail: true, label: 'silence' }], visible: ['c', 'ax', 'p'] },
				{ caption: 'The passive server takes over the active\'s IP address and resumes service.', moves: [{ from: 'c', to: 'pa' }], visible: ['c', 'ax', 'pa'] }
			]
		}
	];
	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 1,
			prompt: 'In active-passive failover, the active server crashes and heartbeats stop. What determines how long clients experience downtime before the passive server takes over?',
			options: [
				'Heartbeat timeout detection plus whether the passive server is in hot standby (already running) or cold standby (must boot and warm up)',
				'Only the number of clients currently connected',
				'Active-passive failover always has zero milliseconds of downtime'
			],
			correct: 0,
			nudge: 'First the standby must detect missed heartbeats, then it must be ready to serve traffic—compare a pre-warmed hot standby to a cold machine that has to boot.'
		}
	];
</script>

<FlowWalkthrough
	title="Active-passive failover"
	desc="Clients, an active server and a passive standby exchanging heartbeats."
	viewBox="0 0 380 200"
	{boxes}
	{cases}
	{checkpoints}
/>

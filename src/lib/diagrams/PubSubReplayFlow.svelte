<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'pub', label: 'Publisher', x: 20, y: 90, w: 110 },
		{ id: 't', label: 'Topic (retained log)', x: 190, y: 90, w: 180 },
		{ id: 's1', label: 'Email service', x: 440, y: 20, w: 150 },
		{ id: 's2', label: 'Analytics', x: 440, y: 90, w: 150 },
		{ id: 's3', label: 'New service', x: 440, y: 160, w: 150 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: fan-out',
			steps: [
				{ caption: 'A service publishes an event to a topic, without knowing who listens.', moves: [{ from: 'pub', to: 't' }], visible: ['pub', 't', 's1', 's2'] },
				{ caption: 'The broker fans it out to every subscription.', moves: [{ from: 't', to: 's1' }, { from: 't', to: 's2' }], visible: ['pub', 't', 's1', 's2'] }
			]
		},
		{
			kind: 'variant',
			name: 'Replay for a new service',
			steps: [
				{ caption: 'Replay: because the log is retained, a new service starts from offset 0 and reads every past event to build its own view.', moves: [{ from: 't', to: 's3', label: 'from offset 0' }], visible: ['pub', 't', 's1', 's2', 's3'] }
			]
		}
	];
	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 1,
			prompt: 'A brand-new fraud-detection service joins the topic 3 days after launch (retention is 7 days). What happens when it starts reading from offset 0?',
			options: [
				'It reads all retained historical events at its own pace without stealing or deleting messages from Email or Analytics',
				'It steals messages from Email and Analytics because each message can only be delivered once',
				'It only sees events published after it subscribed, because older events were deleted once Email read them'
			],
			correct: 0,
			nudge: 'Unlike a work queue that deletes a message once acknowledged, an event log retains records until the retention window expires and tracks each consumer group\'s offset independently.'
		}
	];
</script>

<FlowWalkthrough
	title="Pub/sub fan-out and replay"
	desc="A publisher, a topic stored as a log, and three subscribers, one of them new."
	viewBox="0 0 610 220"
	{boxes}
	{cases}
	{checkpoints}
/>

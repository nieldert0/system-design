<script lang="ts">
	import FlowWalkthrough, { type FlowBox, type FlowCases } from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'producer', label: 'Producer', x: 10, y: 60, w: 110 },
		{ id: 'ingest', label: 'Ingest API', x: 160, y: 60, w: 120 },
		{ id: 'prefs', label: 'Preference service', x: 300, y: 60, w: 160 },
		{ id: 'pushq', label: 'Push queue', x: 500, y: 20, w: 120 },
		{ id: 'emailq', label: 'Email queue', x: 500, y: 90, w: 120 },
		{ id: 'smsq', label: 'SMS queue', x: 500, y: 160, w: 120 },
		{ id: 'workers', label: 'Channel workers', x: 670, y: 60, w: 150 },
		{ id: 'providers', label: 'APNs / FCM / SES / Twilio', x: 640, y: 190, w: 190 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'The normal path',
			steps: [
				{ caption: 'A producer requests a notification with an idempotency key. The ingest API validates, deduplicates, stores the row and returns 202 at once.', moves: [{ from: 'producer', to: 'ingest' }] },
				{ caption: 'The notification id goes onto a routing queue for the preference service.', moves: [{ from: 'ingest', to: 'prefs' }] },
				{ caption: 'Preferences resolve channel, category, quiet hours and frequency caps, and one delivery row is written per surviving channel.', moves: [] },
				{ caption: 'Each delivery is placed on its own channel queue, so a push outage never delays email or SMS.', moves: [{ from: 'prefs', to: 'pushq' }, { from: 'prefs', to: 'emailq' }, { from: 'prefs', to: 'smsq' }] },
				{ caption: 'Channel workers render the template and call the right provider, respecting its token-bucket rate limit.', moves: [{ from: 'pushq', to: 'workers' }, { from: 'emailq', to: 'workers' }, { from: 'smsq', to: 'workers' }] },
				{ caption: 'The provider accepts the message. On failure the worker retries with backoff, or moves it to a dead-letter queue after the retry budget.', moves: [{ from: 'workers', to: 'providers' }] },
				{ caption: 'The provider calls back with a delivery receipt, which updates the delivery status. Permanent errors delete or invalidate the token.', moves: [{ from: 'providers', to: 'ingest', label: 'receipt' }] }
			]
		}
	];
</script>

<FlowWalkthrough
	title="Notification system: ingest, resolve preferences, fan out, deliver"
	desc="A producer, an ingest API, a preference service, one queue per channel, workers and external providers."
	viewBox="0 0 840 260"
	{boxes}
	{cases}
/>

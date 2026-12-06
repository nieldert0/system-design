<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'api', label: 'Notification API', x: 15, y: 105, w: 120 },
		{ id: 'filter', label: 'Pref / Dedup / Limit', x: 170, y: 105, w: 145 },
		{ id: 'p0', label: 'P0 Critical Queue', x: 355, y: 45, w: 135 },
		{ id: 'p2', label: 'P2 Bulk Queue', x: 355, y: 165, w: 135 },
		{ id: 'workers', label: 'Channel Workers', x: 525, y: 105, w: 130 },
		{ id: 'providers', label: 'APNs / FCM / SMS', x: 695, y: 35, w: 125 },
		{ id: 'retry', label: 'Retry / Fallback', x: 695, y: 115, w: 125 },
		{ id: 'dlq', label: 'Dead-Letter Queue', x: 695, y: 195, w: 125 }
	];

	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: priority fan-out across channels',
			steps: [
				{
					caption: 'An upstream service (Auth for an OTP, or Marketing for a promo) sends a notification request with an `idempotency_key` and priority tier to the Notification API.',
					moves: [
						{ from: 'api', to: 'filter', label: 'validate + enrich' }
					],
					visible: ['api', 'filter', 'p0', 'p2', 'workers', 'providers']
				},
				{
					caption: 'The filtering layer checks deduplication (Redis/DB), user opt-out preferences, quiet hours, and per-user frequency caps before routing into isolated priority queues.',
					moves: [
						{ from: 'filter', to: 'p0', label: 'OTP (P0)' },
						{ from: 'filter', to: 'p2', label: 'promo (P2)' }
					],
					visible: ['api', 'filter', 'p0', 'p2', 'workers', 'providers']
				},
				{
					caption: 'Dedicated channel worker pools drain P0 and P2 independently — a 10 million-message promo blast in P2 never delays a 2-second login OTP in P0.',
					moves: [
						{ from: 'p0', to: 'workers', label: 'fast lane' },
						{ from: 'p2', to: 'workers', label: 'paced drain' }
					],
					visible: ['api', 'filter', 'p0', 'p2', 'workers', 'providers']
				},
				{
					caption: 'Channel workers render templates, attach device tokens or phone numbers, and dispatch to external gateways (APNs, FCM, Twilio SMS, SES Email), logging delivery status.',
					moves: [
						{ from: 'workers', to: 'providers', label: 'dispatch' }
					],
					visible: ['api', 'filter', 'p0', 'p2', 'workers', 'providers']
				}
			]
		},
		{
			kind: 'failure',
			name: 'Failure case: provider outage, retry & fallback / DLQ',
			steps: [
				{
					caption: 'The primary SMS provider returns HTTP 429 (rate-limited) or 503 (outage) for a P0 OTP worker. The worker does not block the main queue partition.',
					moves: [
						{ from: 'p0', to: 'workers', label: 'OTP event' },
						{ from: 'workers', to: 'providers', fail: true, label: '503 / 429' }
					],
					visible: ['api', 'filter', 'p0', 'workers', 'providers', 'retry', 'dlq']
				},
				{
					caption: 'The worker routes the failed job to a delayed retry queue with exponential backoff + jitter, or fails over immediately to a secondary SMS vendor / email fallback for critical OTPs.',
					moves: [
						{ from: 'workers', to: 'retry', label: 'backoff / failover' },
						{ from: 'retry', to: 'providers', label: 'secondary vendor' }
					],
					visible: ['api', 'filter', 'p0', 'workers', 'providers', 'retry', 'dlq']
				},
				{
					caption: 'If all retries and fallback vendors fail (or the error is permanent, like an unregistered device token), the worker parks the event in the Dead-Letter Queue (DLQ) with error metadata and alerts on-call.',
					moves: [
						{ from: 'retry', to: 'dlq', label: 'exhausted -> DLQ' }
					],
					visible: ['api', 'filter', 'p0', 'workers', 'providers', 'retry', 'dlq']
				}
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 2,
			prompt: 'Marketing triggers a 5-million-user promo campaign at the exact moment a user requests a 2FA login OTP. Why do we route them into separate P0 and P2 queues instead of one shared FIFO queue?',
			options: [
				'In a shared FIFO queue, the OTP sits behind millions of promo messages (head-of-line blocking) and arrives after the 60-second login code expires',
				'Message queues cannot hold more than one message type',
				'Promo messages can only be sent over SMS while OTPs use email'
			],
			correct: 0,
			nudge: 'Think about FIFO order: if 5 million promo jobs enter the queue at 12:00:00 and an OTP enters at 12:00:01, when do workers reach the OTP?'
		}
	];
</script>

<FlowWalkthrough
	title="Priority-isolated notification fan-out & failover"
	desc="Requests pass deduplication, preference, and rate-limit checks before fanning into isolated priority queues, channel workers, retry/fallback lanes, and a DLQ."
	viewBox="0 0 835 255"
	{boxes}
	{cases}
	{checkpoints}
/>

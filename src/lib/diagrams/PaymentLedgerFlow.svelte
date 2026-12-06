<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'client', label: 'Client / Checkout', x: 15, y: 95, w: 120 },
		{ id: 'api', label: 'Payment API', x: 165, y: 95, w: 110 },
		{ id: 'exec', label: 'Payment Executor', x: 305, y: 95, w: 130 },
		{ id: 'psp', label: 'External PSP', x: 470, y: 25, w: 125 },
		{ id: 'ledger', label: 'Double-Entry Ledger', x: 470, y: 155, w: 145 },
		{ id: 'recon', label: 'Reconciliation Job', x: 660, y: 95, w: 155 }
	];

	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: idempotent charge, ledger & reconciliation',
			steps: [
				{
					caption:
						'Client submits `POST /api/v1/payments` with an `Idempotency-Key`. Payment API atomically records the key and a `CREATED` payment intent, then hands work to the Payment Executor.',
					moves: [
						{ from: 'client', to: 'api', label: 'Idempotency-Key' },
						{ from: 'api', to: 'exec', label: 'execute intent' }
					],
					visible: ['client', 'api', 'exec', 'psp', 'ledger', 'recon']
				},
				{
					caption:
						'Payment Executor moves the intent to `PROCESSING` and calls the External PSP with the same idempotency key. The PSP authorizes and captures the card.',
					moves: [
						{ from: 'exec', to: 'psp', label: 'charge (key)' },
						{ from: 'psp', to: 'exec', label: '200 CAPTURED' }
					],
					visible: ['client', 'api', 'exec', 'psp', 'ledger', 'recon']
				},
				{
					caption:
						'Payment Executor writes balanced debit and credit entries (in integer cents) to the immutable Double-Entry Ledger, marks the intent `SUCCEEDED`, and returns the receipt.',
					moves: [
						{ from: 'exec', to: 'ledger', label: 'debit + credit' },
						{ from: 'api', to: 'client', label: '200 SUCCEEDED' }
					],
					visible: ['client', 'api', 'exec', 'psp', 'ledger', 'recon']
				},
				{
					caption:
						'End-of-day, the async Reconciliation Job compares the PSP settlement file against the Double-Entry Ledger to verify every cent matches and flag discrepancies.',
					moves: [
						{ from: 'psp', to: 'recon', label: 'settlement file' },
						{ from: 'ledger', to: 'recon', label: 'ledger entries' }
					],
					visible: ['client', 'api', 'exec', 'psp', 'ledger', 'recon']
				}
			]
		},
		{
			kind: 'failure',
			name: 'Failure case: PSP timeout, safe retry & async resolution',
			steps: [
				{
					caption:
						'Payment Executor calls the External PSP, but the request times out. The outcome is ambiguous: the PSP may have already charged the card, so the intent stays `PROCESSING`.',
					moves: [
						{ from: 'client', to: 'api', label: 'Idempotency-Key' },
						{ from: 'api', to: 'exec', label: 'execute intent' },
						{ from: 'exec', to: 'psp', fail: true, label: 'timeout (unknown)' }
					],
					visible: ['client', 'api', 'exec', 'psp', 'ledger', 'recon']
				},
				{
					caption:
						'Client retries with the exact same `Idempotency-Key`. Payment API sees the in-flight `PROCESSING` intent and returns its pending status instead of issuing a second charge.',
					moves: [
						{ from: 'client', to: 'api', label: 'retry (same key)' },
						{ from: 'api', to: 'client', label: '202 PROCESSING' }
					],
					visible: ['client', 'api', 'exec', 'psp', 'ledger', 'recon']
				},
				{
					caption:
						'The PSP delivers a signed webhook (or Reconciliation polls the PSP status API). Payment Executor verifies the signature, posts the balanced ledger rows once, and marks `SUCCEEDED`.',
					moves: [
						{ from: 'psp', to: 'api', label: 'signed webhook' },
						{ from: 'psp', to: 'recon', label: 'status poll / file' },
						{ from: 'exec', to: 'ledger', label: 'post once' }
					],
					visible: ['client', 'api', 'exec', 'psp', 'ledger', 'recon']
				}
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 1,
			prompt:
				'If the External PSP call times out after 10 seconds with no response, why must Payment Executor leave the intent in `PROCESSING` instead of marking it `FAILED` immediately?',
			options: [
				'Because a timeout is ambiguous — the PSP may have already captured the card, and marking it `FAILED` could let the client create a second charge',
				'Because SQL databases cannot update a status column to `FAILED`',
				'Because PSPs always retry the HTTP connection automatically within 100 ms'
			],
			correct: 0,
			nudge:
				'Think about where the network packet could have been dropped: on the way to the PSP, or on the way back *after* the PSP charged the card?'
		}
	];
</script>

<FlowWalkthrough
	title="Idempotent payment execution, double-entry ledger & reconciliation"
	desc="Clients attach an Idempotency-Key; Payment API and Executor coordinate with the External PSP, post balanced debit/credit rows to an immutable ledger, and resolve timeouts via webhooks and reconciliation."
	viewBox="0 0 835 230"
	{boxes}
	{cases}
	{checkpoints}
/>

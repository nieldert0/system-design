<script lang="ts">
	import FlowWalkthrough, { type FlowBox, type FlowCases } from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'client', label: 'Merchant app', x: 20, y: 95, w: 130 },
		{ id: 'api', label: 'Payments API', x: 190, y: 95, w: 130 },
		{ id: 'idem', label: 'Idempotency keys', x: 190, y: 15, w: 140 },
		{ id: 'psp', label: 'Card processor', x: 370, y: 15, w: 140 },
		{ id: 'ledger', label: 'Ledger', x: 370, y: 95, w: 140 },
		{ id: 'outbox', label: 'Outbox', x: 370, y: 175, w: 140 },
		{ id: 'recon', label: 'Reconciliation', x: 550, y: 15, w: 140 },
		{ id: 'payout', label: 'Payouts', x: 550, y: 175, w: 140 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'The normal path',
			steps: [
				{ caption: 'The merchant posts a charge with an idempotency key.', moves: [{ from: 'client', to: 'api', label: 'key' }], visible: ['client', 'api'] },
				{ caption: 'The key is claimed by one insert. A retry finds the stored response and returns it unchanged.', moves: [{ from: 'api', to: 'idem' }], visible: ['client', 'api', 'idem'] },
				{ caption: 'A new request authorises the card with the processor, using the same request id on every retry.', moves: [{ from: 'api', to: 'psp', label: 'auth' }], visible: ['client', 'api', 'idem', 'psp'] },
				{ caption: 'On an approval, one database transaction writes the payment, its balanced ledger entries, and the outbox event.', moves: [{ from: 'psp', to: 'api', label: 'approved' }, { from: 'api', to: 'ledger' }, { from: 'api', to: 'outbox' }], visible: ['client', 'api', 'psp', 'ledger', 'outbox'] },
				{ caption: 'A timeout is recorded as unknown, never as failed: retrying blind is how cards get charged twice.', moves: [{ from: 'api', to: 'psp', fail: true, label: 'timeout' }], visible: ['api', 'psp', 'ledger'] },
				{ caption: 'The nightly settlement file is matched against the ledger, and fees or chargebacks post as adjustments.', moves: [{ from: 'psp', to: 'recon' }, { from: 'recon', to: 'ledger', label: 'adjust' }], visible: ['psp', 'ledger', 'recon'] },
				{ caption: 'Payouts move a merchant payable balance to its bank through another idempotent saga.', moves: [{ from: 'ledger', to: 'payout' }, { from: 'payout', to: 'ledger', label: 'batch' }], visible: ['ledger', 'outbox', 'payout'] }
			]
		}
	];
</script>

<FlowWalkthrough
	title="Taking a card payment, exactly once"
	desc="A merchant app, the payments API, an idempotency store, the card processor, an append-only ledger, an outbox, reconciliation and payouts."
	viewBox="0 0 710 240"
	{boxes}
	{cases}
/>

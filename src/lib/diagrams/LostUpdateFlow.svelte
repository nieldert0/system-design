<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 't1', label: 'Transaction 1', x: 20, y: 20, w: 140 },
		{ id: 't2', label: 'Transaction 2', x: 20, y: 160, w: 140 },
		{ id: 'row', label: 'stock = 10', x: 300, y: 90, w: 140 },
		{ id: 'row9', label: 'stock = 9', x: 300, y: 90, w: 140 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: one after the other',
			steps: [
				{ caption: 'Run one after the other: transaction 1 reads stock = 10.', moves: [{ from: 'row', to: 't1', label: 'read 10' }], visible: ['t1', 't2', 'row'] },
				{ caption: 'It writes 9 before transaction 2 starts, so transaction 2 reads 9 and goes on to write 8. Two sales, two fewer in stock.', moves: [{ from: 't1', to: 'row9', label: 'write 9' }, { from: 'row9', to: 't2', label: 'read 9' }], visible: ['t1', 't2', 'row9'], sequence: true }
			]
		},
		{
			kind: 'failure',
			name: 'Interleaved: a lost update',
			steps: [
				{ caption: 'Transaction 1 reads stock = 10.', moves: [{ from: 'row', to: 't1', label: 'read 10' }], visible: ['t1', 't2', 'row'] },
				{ caption: 'Transaction 2 also reads stock = 10, before transaction 1 writes.', moves: [{ from: 'row', to: 't2', label: 'read 10' }], visible: ['t1', 't2', 'row'] },
				{ caption: 'Transaction 1 sells one and writes 9.', moves: [{ from: 't1', to: 'row9', label: 'write 9' }], visible: ['t1', 't2', 'row9'] },
				{ caption: 'Transaction 2 also writes 9, overwriting it. Two items sold, stock dropped by one: an update was lost.', moves: [{ from: 't2', to: 'row9', fail: true, label: 'write 9' }], visible: ['t1', 't2', 'row9'] }
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 3,
			prompt: 'In Case B (interleaved under Read Committed), both Transaction 1 and Transaction 2 read stock = 10. Transaction 1 decrements in application memory and writes stock = 9. What value does Transaction 2 write next?',
			options: [
				'stock = 8 (it automatically re-reads 9 before writing)',
				'stock = 9 (it writes based on the stale 10 it read, silently overwriting Transaction 1)',
				'The database automatically rolls back both transactions'
			],
			correct: 1,
			nudge: 'Transaction 2 already computed 10 - 1 = 9 in application memory before Transaction 1 committed. Under Read Committed without row locking or an atomic SQL decrement, what does its UPDATE SET stock = 9 do?'
		}
	];
</script>

<FlowWalkthrough
	title="A lost update from two interleaved transactions"
	desc="Two transactions read the same row and both write it back."
	viewBox="0 0 460 220"
	{boxes}
	{cases}
	{checkpoints}
/>

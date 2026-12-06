<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'c', label: 'Client', x: 20, y: 70, w: 120 },
		{ id: 's', label: 'Server', x: 400, y: 70, w: 120 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: connect and deliver',
			steps: [
				{ caption: 'Handshake: the client sends SYN to open a connection.', moves: [{ from: 'c', to: 's', label: 'SYN' }] },
				{ caption: 'The server answers SYN-ACK, and the client replies ACK. The connection is open.', moves: [{ from: 's', to: 'c', label: 'SYN-ACK' }] },
				{ caption: 'Data goes out with sequence numbers, and each segment is acknowledged.', moves: [{ from: 'c', to: 's', label: 'seq 1' }, { from: 's', to: 'c', label: 'ACK' }], sequence: true }
			]
		},
		{
			kind: 'failure',
			name: 'A packet is lost',
			steps: [
				{ caption: 'Data goes out with sequence numbers, but a packet is lost on the way.', moves: [{ from: 'c', to: 's', fail: true, label: 'seq 2 lost' }] },
				{ caption: 'No acknowledgement arrives before the timeout, so the sender resends the packet.', moves: [{ from: 'c', to: 's', label: 'resend seq 2' }] },
				{ caption: 'The receiver acknowledges it, and the data arrives complete and in order.', moves: [{ from: 's', to: 'c', label: 'ACK' }] }
			]
		}
	];
	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 1,
			prompt: 'Suppose segment `seq 2` is dropped by a congested router while `seq 3` and `seq 4` arrive safely at the server. What does TCP do next?',
			options: [
				'The server buffers `seq 3` and `seq 4` without delivering them to the app, and the sender retransmits `seq 2` so the stream is delivered in exact order',
				'The server delivers `seq 3` and `seq 4` immediately and skips `seq 2` permanently',
				'TCP immediately tears down the connection after the first dropped packet'
			],
			correct: 0,
			nudge: 'TCP guarantees an ordered, gap-free byte stream. Can the receiver hand `seq 3` to the application before `seq 2` arrives?'
		}
	];
</script>

<FlowWalkthrough
	title="TCP: handshake, then a lost packet is resent"
	desc="A client and a server exchange a handshake, then data with acknowledgements."
	viewBox="0 0 540 180"
	{boxes}
	{cases}
	{checkpoints}
/>

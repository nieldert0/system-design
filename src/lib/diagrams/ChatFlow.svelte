<script lang="ts">
	import FlowWalkthrough, { type FlowBox, type FlowCases } from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'sender', label: 'Sender', x: 10, y: 120, w: 100 },
		{ id: 'gw1', label: 'Gateway A', x: 160, y: 120, w: 120 },
		{ id: 'chat', label: 'Chat service (seq + write)', x: 320, y: 120, w: 190 },
		{ id: 'registry', label: 'Session registry', x: 320, y: 20, w: 170 },
		{ id: 'store', label: 'Message store', x: 540, y: 200, w: 140 },
		{ id: 'gw2', label: 'Gateway B', x: 550, y: 120, w: 120 },
		{ id: 'receiver', label: 'Receiver', x: 710, y: 120, w: 100 },
		{ id: 'push', label: 'Push (offline)', x: 700, y: 30, w: 120 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'The normal path',
			steps: [
				{ caption: 'The sender opens a WebSocket to a gateway and sends {"type":"send"} with a client_msg_id.', moves: [{ from: 'sender', to: 'gw1' }] },
				{ caption: 'The gateway authenticates and forwards the frame to the chat service that owns this conversation.', moves: [{ from: 'gw1', to: 'chat' }] },
				{ caption: 'The chat service assigns the next sequence number, writes the message once, and acknowledges the sender with the message_id and seq.', moves: [{ from: 'chat', to: 'store' }, { from: 'chat', to: 'gw1', label: 'ack' }] },
				{ caption: 'It looks up which gateway each other member is connected to.', moves: [{ from: 'chat', to: 'registry' }] },
				{ caption: 'Online members get the message pushed through their own gateway, in sequence order.', moves: [{ from: 'registry', to: 'chat' }, { from: 'chat', to: 'gw2' }, { from: 'gw2', to: 'receiver' }] },
				{ caption: 'Members with no live session get a push notification; their client catches up from its last sequence on reconnect.', moves: [{ from: 'chat', to: 'push', fail: true, label: 'offline' }] },
				{ caption: 'As devices acknowledge and users open the chat, read and delivered watermarks advance, stored per user per conversation.', moves: [{ from: 'receiver', to: 'chat', label: 'read' }] }
			]
		}
	];
</script>

<FlowWalkthrough
	title="Chat: one message, ordered once, pushed to every live member"
	desc="Senders and receivers on gateways, a chat service that assigns order, a session registry and a message store."
	viewBox="0 0 830 260"
	{boxes}
	{cases}
/>

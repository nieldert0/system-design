<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCheckpoint,
		type FlowCases
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'sender', label: 'Sender Client', x: 15, y: 90, w: 105 },
		{ id: 'gw1', label: 'WS Gateway A', x: 150, y: 90, w: 110 },
		{ id: 'chat', label: 'Chat Service', x: 290, y: 90, w: 110 },
		{ id: 'store', label: 'Message Store', x: 435, y: 20, w: 115 },
		{ id: 'presence', label: 'Session / Presence', x: 435, y: 90, w: 125 },
		{ id: 'gw2', label: 'WS Gateway B', x: 595, y: 90, w: 110 },
		{ id: 'recip', label: 'Recipient Client', x: 730, y: 90, w: 100 },
		{ id: 'push', label: 'Push Service', x: 595, y: 165, w: 110 }
	];

	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow: 1:1 delivery to an online recipient',
			steps: [
				{
					caption:
						'Sender sends a chat frame with a client-generated `client_msg_id` over its persistent WebSocket to WS Gateway A, which forwards the payload to the stateless Chat Service.',
					moves: [
						{ from: 'sender', to: 'gw1', label: 'WS frame' },
						{ from: 'gw1', to: 'chat', label: 'send RPC' }
					],
					visible: ['sender', 'gw1', 'chat', 'store', 'presence', 'gw2', 'recip']
				},
				{
					caption:
						'Chat Service assigns an ordered `message_id`, persists the message durably in Message Store (deduplicating retries by `client_msg_id`), and acknowledges the sender.',
					moves: [
						{ from: 'chat', to: 'store', label: 'write msg' },
						{ from: 'chat', to: 'gw1', label: 'ack (msg_id)' }
					],
					visible: ['sender', 'gw1', 'chat', 'store', 'presence', 'gw2', 'recip']
				},
				{
					caption:
						'Chat Service checks Session / Presence (Redis) to find which gateway currently holds the recipient’s active WebSocket connection.',
					moves: [{ from: 'chat', to: 'presence', label: 'lookup recipient' }],
					visible: ['sender', 'gw1', 'chat', 'store', 'presence', 'gw2', 'recip']
				},
				{
					caption:
						'Presence returns WS Gateway B. Chat Service routes the message to WS Gateway B, which pushes it down the recipient’s open WebSocket.',
					moves: [
						{ from: 'chat', to: 'gw2', label: 'deliver' },
						{ from: 'gw2', to: 'recip', label: 'WS push' }
					],
					visible: ['sender', 'gw1', 'chat', 'store', 'presence', 'gw2', 'recip']
				}
			]
		},
		{
			kind: 'failure',
			name: 'Offline variant: push notification & cursor sync on reconnect',
			steps: [
				{
					caption:
						'Chat Service persists the message to Message Store first, then queries Session / Presence — which reports no active WebSocket for the recipient.',
					moves: [
						{ from: 'sender', to: 'gw1', label: 'WS frame' },
						{ from: 'gw1', to: 'chat', label: 'send RPC' },
						{ from: 'chat', to: 'store', label: 'write msg' },
						{ from: 'chat', to: 'presence', fail: true, label: 'offline' }
					],
					visible: ['sender', 'gw1', 'chat', 'store', 'presence', 'gw2', 'recip', 'push']
				},
				{
					caption:
						'Because the recipient is offline, Chat Service hands a lightweight alert to Push Service (APNs / FCM), which wakes the user’s phone.',
					moves: [
						{ from: 'chat', to: 'push', label: 'enqueue push' },
						{ from: 'push', to: 'recip', label: 'APNs / FCM' }
					],
					visible: ['sender', 'gw1', 'chat', 'store', 'presence', 'gw2', 'recip', 'push']
				},
				{
					caption:
						'When the recipient reopens the app and connects to WS Gateway B, the client sends its last seen `message_id` cursor; Chat Service streams missed messages from Message Store in order.',
					moves: [
						{ from: 'recip', to: 'gw2', label: 'sync(cursor)' },
						{ from: 'gw2', to: 'chat', label: 'fetch missed' },
						{ from: 'store', to: 'chat', label: 'rows > cursor' }
					],
					visible: ['sender', 'gw1', 'chat', 'store', 'presence', 'gw2', 'recip', 'push']
				}
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 1,
			prompt:
				'Why does Chat Service write the message to Message Store BEFORE looking up the recipient’s gateway or pushing over WebSocket?',
			options: [
				'So the message is durable and can be synced later if the recipient drops offline or a gateway crashes mid-delivery',
				'Because WebSocket gateways cannot read messages unless they are stored in SQL',
				'Because writing to disk is faster than sending a TCP packet'
			],
			correct: 0,
			nudge:
				'Suppose Chat Service pushed to WS Gateway B first, and the recipient’s phone lost signal 1 ms later before the database write happened. What happens when the phone reconnects?'
		}
	];
</script>

<FlowWalkthrough
	title="Real-time chat delivery & offline sync"
	desc="Stateful WebSocket gateways terminate client connections; Chat Service persists messages first, routes via Session / Presence when online, or falls back to push notifications and cursor-based sync."
	viewBox="0 0 840 225"
	{boxes}
	{cases}
	{checkpoints}
/>

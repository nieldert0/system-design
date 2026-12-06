<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCases,
		type FlowCheckpoint
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'c', label: 'Client', x: 20, y: 90, w: 100 },
		{ id: 'gw', label: 'Gateway: TLS, auth, rate limit', x: 160, y: 90, w: 230 },
		{ id: 'u', label: '/users service', x: 440, y: 20, w: 150 },
		{ id: 'o', label: '/orders service', x: 440, y: 160, w: 150 },
		{ id: 'cache', label: 'Response cache', x: 200, y: 200, w: 150 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Normal flow',
			steps: [
				{ caption: 'A request for /users arrives at the gateway, the one endpoint clients know.', moves: [{ from: 'c', to: 'gw' }] },
				{ caption: 'The gateway terminates TLS, checks the caller\'s credentials and its rate limit.', moves: [{ from: 'gw', to: 'gw' }] },
				{ caption: 'It routes by path: /users goes to the users service.', moves: [{ from: 'gw', to: 'u', label: '/users' }] },
				{ caption: 'The response is cached and returned; the same request next time is served from the cache.', moves: [{ from: 'u', to: 'gw' }, { from: 'gw', to: 'cache' }, { from: 'gw', to: 'c' }] }
			]
		},
		{
			kind: 'failure',
			name: 'Bad credentials',
			steps: [
				{ caption: 'A request with a missing or expired token is rejected at the gateway with 401; the users service never sees it.', moves: [{ from: 'c', to: 'gw' }, { from: 'gw', to: 'c', fail: true, label: '401' }], sequence: true }
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 2,
			prompt: 'The request for /users passed TLS termination, auth verification, and rate-limit checks at the gateway. What happens next?',
			options: [
				'The gateway returns the /users service IP so the client connects directly',
				'The gateway routes the request internally by path to the /users service while keeping backend topology hidden',
				'The gateway broadcasts the request to both /users and /orders'
			],
			correct: 1,
			nudge: 'Clients only know the gateway endpoint; an API gateway uses Layer 7 path routing to forward each request to the matching backend service.'
		}
	];
</script>

<FlowWalkthrough
	title="API gateway: TLS, auth, routing and caching"
	desc="A client, a gateway, two services and a response cache."
	viewBox="0 0 610 260"
	{boxes}
	{cases}
	{checkpoints}
/>

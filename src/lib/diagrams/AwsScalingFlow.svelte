<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCases,
		type FlowCheckpoint
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'user', label: 'Users', x: 20, y: 120, w: 100 },
		{ id: 'one', label: 'One server: web + DB', x: 170, y: 120, w: 180 },
		{ id: 'web', label: 'Web server', x: 170, y: 120, w: 140 },
		{ id: 'cdn', label: 'CDN + S3', x: 170, y: 20, w: 140 },
		{ id: 'lb', label: 'Load balancer', x: 170, y: 120, w: 140 },
		{ id: 'webs', label: 'Web servers ×N', x: 350, y: 120, w: 150 },
		{ id: 'db', label: 'SQL primary', x: 540, y: 120, w: 130 },
		{ id: 'rep', label: 'Read replicas', x: 540, y: 220, w: 130 },
		{ id: 'cache', label: 'Memory cache', x: 350, y: 220, w: 150 },
		{ id: 'q', label: 'Queue + workers', x: 350, y: 20, w: 150 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Growing the design',
			steps: [
				{ caption: '1 user: one server runs the web app and the database, with a DNS name pointing at it.', moves: [{ from: 'user', to: 'one' }], visible: ['user', 'one'] },
				{ caption: 'Split the database onto its own managed SQL instance, and serve static files from S3 behind a CDN.', moves: [{ from: 'user', to: 'cdn' }, { from: 'web', to: 'db' }], visible: ['user', 'web', 'cdn', 'db'] },
				{ caption: 'Scale out: a load balancer spreads traffic over several stateless web servers in more than one zone.', moves: [{ from: 'user', to: 'lb' }, { from: 'lb', to: 'webs' }, { from: 'webs', to: 'db' }], visible: ['user', 'cdn', 'lb', 'webs', 'db'] },
				{ caption: 'Reads dominate: add a memory cache and read replicas so the primary only handles writes.', moves: [{ from: 'webs', to: 'cache' }, { from: 'webs', to: 'rep' }], visible: ['user', 'cdn', 'lb', 'webs', 'db', 'rep', 'cache'] },
				{ caption: 'Millions of users: autoscale the web tier and move slow work to a queue with workers.', moves: [{ from: 'webs', to: 'q' }], visible: ['user', 'cdn', 'lb', 'webs', 'db', 'rep', 'cache', 'q'] }
			]
		}
	];
	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 2,
			prompt:
				'Before adding a load balancer in front of multiple web servers, what must change inside the web application itself?',
			options: [
				'Move user sessions and local uploads out to a shared cache or object store so any web server can serve any request',
				'Shard the SQL database across 16 regions first',
				'Disable HTTPS so the load balancer can route faster'
			],
			correct: 0,
			nudge:
				'If User A logs in on Web Server 1 and their session is stored only in Server 1 memory, what happens when the load balancer sends their next request to Server 2?'
		},
		{
			beforeStep: 4,
			prompt:
				'Once CPU-based autoscaling is enabled on the web tier, why can a sudden 5× traffic spike still cause brief errors?',
			options: [
				'New instances take minutes to boot, pass health checks, and warm up, so autoscaling reacts with a delay unless you keep headroom',
				'Autoscaling deletes the primary database during spikes',
				'Load balancers stop forwarding traffic whenever a new server starts'
			],
			correct: 0,
			nudge:
				'Think about the clock between CPU crossing 70% and a freshly launched instance actually serving HTTP traffic.'
		}
	];
</script>

<FlowWalkthrough
	title="Scaling on AWS: from one server to millions of users"
	desc="The architecture grows step by step: one server, a separate database and CDN, a load balancer and web servers, then a cache, read replicas and a queue."
	viewBox="0 0 690 280"
	{boxes}
	{cases}
	{checkpoints}
/>

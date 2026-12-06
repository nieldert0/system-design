<script lang="ts">
	import FlowWalkthrough, {
		type FlowBox,
		type FlowCases,
		type FlowCheckpoint
	} from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'dev', label: 'Dockerfile + code', x: 20, y: 20, w: 160 },
		{ id: 'image', label: 'Image', x: 20, y: 140, w: 160 },
		{ id: 'reg', label: 'Registry', x: 210, y: 80, w: 140 },
		{ id: 'host', label: 'Server', x: 390, y: 20, w: 160 },
		{ id: 'ctr', label: 'Running container', x: 390, y: 140, w: 160 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Build, push, pull, run',
			steps: [
				{
					caption: 'Build: docker build reads the Dockerfile and produces a layered, read-only image.',
					moves: [{ from: 'dev', to: 'image', label: 'layers' }]
				},
				{
					caption: 'Push: the image is tagged (or digest-pinned) and pushed to a registry such as Docker Hub or ECR.',
					moves: [{ from: 'image', to: 'reg', label: 'push' }]
				},
				{
					caption: 'Pull: any server pulls the image manifest and only the layers it does not already cache locally.',
					moves: [{ from: 'reg', to: 'host', label: 'pull' }]
				},
				{
					caption: 'Run: the runtime mounts the read-only layers with a thin writable layer and starts an isolated process.',
					moves: [{ from: 'host', to: 'ctr', label: 'start' }]
				}
			]
		},
		{
			kind: 'variant',
			name: 'Code-only rebuild: layer cache hit',
			steps: [
				{
					caption: 'Rebuild: base OS and dependency layers hit the build cache; only the final app-code layer is rebuilt.',
					moves: [{ from: 'dev', to: 'image', label: '1 new layer' }]
				},
				{
					caption: 'Delta push & pull: registry already stores the unchanged layer digests, so CI pushes and servers pull only the small changed layer.',
					moves: [
						{ from: 'image', to: 'reg', label: 'delta' },
						{ from: 'reg', to: 'host', label: 'delta' }
					],
					sequence: true
				},
				{
					caption: 'Replace: the server starts a fresh container from the new image; any unmounted writes in the old container are discarded.',
					moves: [{ from: 'host', to: 'ctr', label: 'new ctr' }]
				}
			]
		}
	];

	const checkpoints: FlowCheckpoint[] = [
		{
			beforeStep: 2,
			prompt: 'You edit one line of app code and rebuild an image whose Dockerfile installs dependencies before copying source files. When a production server pulls the new image, what does it download from the registry?',
			options: [
				'The entire image from the OS base layer up, every single deploy',
				'Only the newly built top layer(s) whose content digest changed — unchanged base and dependency layers are reused from local cache',
				'The running container writable layer from the build machine'
			],
			correct: 1,
			nudge: 'Image layers are immutable and content-addressed by SHA-256 digest. If the server already has the base and dependency layers cached on disk, does it need to fetch them again?'
		}
	];
</script>

<FlowWalkthrough
	title="Docker: build, push, pull, run"
	desc="Source code and a Dockerfile, the layered image built from them, a registry, a server, and a container running on it."
	viewBox="0 0 570 200"
	{boxes}
	{cases}
	{checkpoints}
/>

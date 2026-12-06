<script lang="ts">
	import FlowWalkthrough, { type FlowBox, type FlowCases } from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'creator', label: 'Creator', x: 20, y: 90, w: 110 },
		{ id: 'ingest', label: 'Ingest API', x: 160, y: 90, w: 120 },
		{ id: 'store', label: 'Object storage', x: 310, y: 20, w: 150 },
		{ id: 'queue', label: 'Transcode queue', x: 310, y: 90, w: 150 },
		{ id: 'workers', label: 'Encoder pool', x: 310, y: 160, w: 150 },
		{ id: 'pack', label: 'Packager', x: 500, y: 160, w: 120 },
		{ id: 'edge', label: 'CDN edge', x: 500, y: 20, w: 120 },
		{ id: 'player', label: 'Player', x: 650, y: 20, w: 90 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'The normal path',
			steps: [
				{ caption: 'The creator asks to upload and gets a presigned multipart URL, so the bytes skip the API.', moves: [{ from: 'creator', to: 'ingest' }, { from: 'ingest', to: 'creator' }], visible: ['creator', 'ingest'] },
				{ caption: 'Parts upload straight into object storage, resumable, in parallel.', moves: [{ from: 'creator', to: 'store', label: 'parts' }], visible: ['creator', 'ingest', 'store'] },
				{ caption: 'On complete, the API records the video and enqueues a split job.', moves: [{ from: 'ingest', to: 'queue' }, { from: 'store', to: 'queue', label: 'source' }], visible: ['creator', 'ingest', 'store', 'queue'] },
				{ caption: 'The splitter cuts the source at keyframes into chunk tasks, one per chunk per rendition.', moves: [{ from: 'queue', to: 'workers' }], visible: ['queue', 'workers', 'store'] },
				{ caption: 'Workers encode chunks in parallel; a failed chunk is retried on its own.', moves: [{ from: 'store', to: 'workers', label: 'chunk' }, { from: 'workers', to: 'store', label: 'segment' }], visible: ['queue', 'workers', 'store'] },
				{ caption: 'The packager joins chunks into playlists and flips the video to ready.', moves: [{ from: 'workers', to: 'pack' }, { from: 'pack', to: 'store', label: 'manifest' }], visible: ['store', 'workers', 'pack'] },
				{ caption: 'A player fetches the manifest and segments, adapting its rendition per segment.', moves: [{ from: 'store', to: 'edge', label: 'miss' }, { from: 'player', to: 'edge' }, { from: 'edge', to: 'player', label: 'segments' }], visible: ['store', 'edge', 'player'] }
			]
		}
	];
</script>

<FlowWalkthrough
	title="Video streaming: ingest, transcode in parallel, deliver from the edge"
	desc="A creator, an ingest API, object storage, a transcode queue, an encoder pool, a packager, a CDN edge and a player."
	viewBox="0 0 760 240"
	{boxes}
	{cases}
/>

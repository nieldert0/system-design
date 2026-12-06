<script lang="ts">
	import FlowWalkthrough, { type FlowBox, type FlowCases } from '#lib/components/FlowWalkthrough.svelte';

	const boxes: FlowBox[] = [
		{ id: 'raw', label: 'Raw upload', x: 20, y: 20, w: 120 },
		{ id: 'split', label: 'Splitter', x: 180, y: 20, w: 120 },
		{ id: 'queue', label: 'Job queue', x: 340, y: 20, w: 120 },
		{ id: 'workers', label: 'Encoders', x: 340, y: 140, w: 120 },
		{ id: 'store', label: 'Segments', x: 180, y: 140, w: 120 },
		{ id: 'meta', label: 'Manifest + DB', x: 20, y: 140, w: 120 }
	];
	const cases: FlowCases = [
		{
			kind: 'normal',
			name: 'Transcode in parallel',
			steps: [
				{ caption: 'A new upload lands in object storage and triggers the pipeline.', moves: [{ from: 'raw', to: 'split' }] },
				{ caption: 'The splitter cuts the video into short chunks and queues one job per chunk per rendition.', moves: [{ from: 'split', to: 'queue', label: 'chunk × rendition' }] },
				{ caption: 'Many encoders take jobs at once, each producing one chunk at one bitrate.', moves: [{ from: 'queue', to: 'workers' }] },
				{ caption: 'Encoded segments are written back to object storage.', moves: [{ from: 'workers', to: 'store' }] },
				{ caption: 'When every job is done, the manifest is written and the video is marked ready.', moves: [{ from: 'store', to: 'meta' }] }
			]
		},
		{
			kind: 'failure',
			name: 'An encoder crashes',
			steps: [
				{ caption: 'An encoder dies halfway through one chunk.', moves: [{ from: 'queue', to: 'workers' }, { from: 'workers', to: 'workers', fail: true, label: 'crash' }] },
				{ caption: 'Its job was never acknowledged, so the queue hands it to another encoder after a timeout.', moves: [{ from: 'queue', to: 'workers', label: 'retry' }] },
				{ caption: 'Only that one chunk is redone; the rest of the video is untouched.', moves: [{ from: 'workers', to: 'store' }, { from: 'store', to: 'meta' }] }
			]
		}
	];
</script>

<FlowWalkthrough
	title="Video pipeline: chunked transcoding"
	desc="A raw upload, a splitter, a job queue, a pool of encoders, the encoded segments and the manifest."
	viewBox="0 0 480 200"
	{boxes}
	{cases}
/>

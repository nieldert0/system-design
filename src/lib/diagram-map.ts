import type { Component } from 'svelte';

// Lazy registry of each module's diagrams, so the recap drawer loads them only when opened.
export type DiagramEntry = {
  name: string;
  label: string;
  load: () => Promise<{ default: Component }>;
};

export const diagramMap: Record<string, DiagramEntry[]> = {
  'api-design': [
    {
      name: 'RestVsGraphqlFlow',
      label: 'REST vs GraphQL flow',
      load: () => import('#lib/diagrams/RestVsGraphqlFlow.svelte'),
    },
  ],
  'api-rate-limiter': [
    {
      name: 'RateLimiterFlow',
      label: 'Rate limiter flow',
      load: () => import('#lib/diagrams/RateLimiterFlow.svelte'),
    },
  ],
  'approach-a-design-interview': [
    {
      name: 'InterviewGrowsFlow',
      label: 'Interview grows flow',
      load: () => import('#lib/diagrams/InterviewGrowsFlow.svelte'),
    },
  ],
  'authentication-and-authorization': [
    {
      name: 'OAuthCodeFlow',
      label: 'OAuth code flow',
      load: () => import('#lib/diagrams/OAuthCodeFlow.svelte'),
    },
    {
      name: 'TokenAuthFlow',
      label: 'Token auth flow',
      load: () => import('#lib/diagrams/TokenAuthFlow.svelte'),
    },
  ],
  'availability-patterns': [
    {
      name: 'FailoverFlow',
      label: 'Failover flow',
      load: () => import('#lib/diagrams/FailoverFlow.svelte'),
    },
    {
      name: 'AvailabilitySeriesParallel',
      label: 'Availability in series vs parallel',
      load: () => import('#lib/diagrams/AvailabilitySeriesParallel.svelte'),
    },
  ],
  'batch-and-stream-processing': [
    {
      name: 'StreamWindowFlow',
      label: 'Stream window flow',
      load: () => import('#lib/diagrams/StreamWindowFlow.svelte'),
    },
  ],
  'cache-strategies-and-eviction': [
    {
      name: 'CacheAsideFlow',
      label: 'Cache-aside flow',
      load: () => import('#lib/diagrams/CacheAsideFlow.svelte'),
    },
    {
      name: 'WriteThroughBehindFlow',
      label: 'Write-through vs write-behind flow',
      load: () => import('#lib/diagrams/WriteThroughBehindFlow.svelte'),
    },
    {
      name: 'LruFlow',
      label: 'LRU flow',
      load: () => import('#lib/diagrams/LruFlow.svelte'),
    },
  ],
  'cap-theorem': [
    {
      name: 'CapPartitionFlow',
      label: 'CAP partition flow',
      load: () => import('#lib/diagrams/CapPartitionFlow.svelte'),
    },
  ],
  cdn: [
    {
      name: 'CdnPullFlow',
      label: 'CDN pull flow',
      load: () => import('#lib/diagrams/CdnPullFlow.svelte'),
    },
  ],
  'chat-system': [
    {
      name: 'ChatFlow',
      label: 'Chat flow',
      load: () => import('#lib/diagrams/ChatFlow.svelte'),
    },
  ],
  'ci-cd-and-deployment': [
    {
      name: 'CiCdFlow',
      label: 'CI/CD flow',
      load: () => import('#lib/diagrams/CiCdFlow.svelte'),
    },
    {
      name: 'CanaryFlow',
      label: 'Canary flow',
      load: () => import('#lib/diagrams/CanaryFlow.svelte'),
    },
  ],
  'consensus-and-leader-election': [
    {
      name: 'RaftElectionFlow',
      label: 'Raft election flow',
      load: () => import('#lib/diagrams/RaftElectionFlow.svelte'),
    },
  ],
  'consistency-patterns': [
    {
      name: 'ConsistencyFlow',
      label: 'Consistency flow',
      load: () => import('#lib/diagrams/ConsistencyFlow.svelte'),
    },
  ],
  'consistent-hashing': [
    {
      name: 'HashRingFlow',
      label: 'Hash ring flow',
      load: () => import('#lib/diagrams/HashRingFlow.svelte'),
    },
  ],
  'distributed-transactions': [
    {
      name: 'SagaOutboxFlow',
      label: 'Saga outbox flow',
      load: () => import('#lib/diagrams/SagaOutboxFlow.svelte'),
    },
  ],
  dns: [
    {
      name: 'DnsLookupFlow',
      label: 'DNS lookup flow',
      load: () => import('#lib/diagrams/DnsLookupFlow.svelte'),
    },
  ],
  docker: [
    {
      name: 'DockerFlow',
      label: 'Docker flow',
      load: () => import('#lib/diagrams/DockerFlow.svelte'),
    },
  ],
  'event-driven-architecture': [
    {
      name: 'EventChoreographyFlow',
      label: 'Event choreography flow',
      load: () => import('#lib/diagrams/EventChoreographyFlow.svelte'),
    },
  ],
  'federation-sharding-denormalization': [
    {
      name: 'FederationSplit',
      label: 'Federation split',
      load: () => import('#lib/diagrams/FederationSplit.svelte'),
    },
    {
      name: 'ShardRoutingFlow',
      label: 'Shard routing flow',
      load: () => import('#lib/diagrams/ShardRoutingFlow.svelte'),
    },
  ],
  'files-permissions-shell': [
    {
      name: 'FilePermissions',
      label: 'File permissions',
      load: () => import('#lib/diagrams/FilePermissions.svelte'),
    },
    {
      name: 'PipeFlow',
      label: 'Pipe flow',
      load: () => import('#lib/diagrams/PipeFlow.svelte'),
    },
  ],
  'geospatial-indexing': [
    {
      name: 'GeohashFlow',
      label: 'Geohash flow',
      load: () => import('#lib/diagrams/GeohashFlow.svelte'),
    },
  ],
  'handling-failure': [
    {
      name: 'RetryIdempotencyFlow',
      label: 'Retry idempotency flow',
      load: () => import('#lib/diagrams/RetryIdempotencyFlow.svelte'),
    },
  ],
  'how-the-internet-works': [
    {
      name: 'PageLoadFlow',
      label: 'Page load flow',
      load: () => import('#lib/diagrams/PageLoadFlow.svelte'),
    },
  ],
  'http-https-tls': [
    {
      name: 'TlsHandshakeFlow',
      label: 'TLS handshake flow',
      load: () => import('#lib/diagrams/TlsHandshakeFlow.svelte'),
    },
  ],
  'indexes-and-sql-tuning': [
    {
      name: 'BTreeFlow',
      label: 'B-Tree flow',
      load: () => import('#lib/diagrams/BTreeFlow.svelte'),
    },
  ],
  'key-value-store': [
    {
      name: 'KeyValueStoreFlow',
      label: 'Key-value store flow',
      load: () => import('#lib/diagrams/KeyValueStoreFlow.svelte'),
    },
  ],
  kubernetes: [
    {
      name: 'KubernetesHealFlow',
      label: 'Kubernetes heal flow',
      load: () => import('#lib/diagrams/KubernetesHealFlow.svelte'),
    },
  ],
  'latency-vs-throughput': [
    {
      name: 'LatencyThroughput',
      label: 'Latency vs throughput',
      load: () => import('#lib/diagrams/LatencyThroughput.svelte'),
    },
    {
      name: 'QueueWalkthrough',
      label: 'Queue walkthrough',
      load: () => import('#lib/diagrams/QueueWalkthrough.svelte'),
    },
  ],
  'load-balancers': [
    {
      name: 'LoadBalancerFlow',
      label: 'Load balancer flow',
      load: () => import('#lib/diagrams/LoadBalancerFlow.svelte'),
    },
  ],
  'monolith-vs-microservices': [
    {
      name: 'MonolithVsMicroservices',
      label: 'Monolith vs microservices',
      load: () => import('#lib/diagrams/MonolithVsMicroservices.svelte'),
    },
  ],
  'multi-region-and-disaster-recovery': [
    {
      name: 'RegionFailoverFlow',
      label: 'Region failover flow',
      load: () => import('#lib/diagrams/RegionFailoverFlow.svelte'),
    },
  ],
  'nearby-places': [
    {
      name: 'NearbyPlacesFlow',
      label: 'Nearby places flow',
      load: () => import('#lib/diagrams/NearbyPlacesFlow.svelte'),
    },
  ],
  'nosql-types': [
    {
      name: 'NoSqlShapes',
      label: 'NoSQL shapes',
      load: () => import('#lib/diagrams/NoSqlShapes.svelte'),
    },
  ],
  'notification-system': [
    {
      name: 'NotificationFlow',
      label: 'Notification flow',
      load: () => import('#lib/diagrams/NotificationFlow.svelte'),
    },
  ],
  'object-storage': [
    {
      name: 'PresignedUploadFlow',
      label: 'Presigned upload flow',
      load: () => import('#lib/diagrams/PresignedUploadFlow.svelte'),
    },
  ],
  observability: [
    {
      name: 'TraceFlow',
      label: 'Trace flow',
      load: () => import('#lib/diagrams/TraceFlow.svelte'),
    },
  ],
  'payment-system': [
    {
      name: 'PaymentFlow',
      label: 'Payment flow',
      load: () => import('#lib/diagrams/PaymentFlow.svelte'),
    },
  ],
  'performance-vs-scalability': [
    {
      name: 'ScaleUpOutFlow',
      label: 'Scale up vs out flow',
      load: () => import('#lib/diagrams/ScaleUpOutFlow.svelte'),
    },
  ],
  'probabilistic-data-structures': [
    {
      name: 'BloomFilterFlow',
      label: 'Bloom filter flow',
      load: () => import('#lib/diagrams/BloomFilterFlow.svelte'),
    },
  ],
  'processes-threads-memory': [
    {
      name: 'ConcurrencyModelsFlow',
      label: 'Concurrency models flow',
      load: () => import('#lib/diagrams/ConcurrencyModelsFlow.svelte'),
    },
  ],
  'pub-sub-and-event-streaming': [
    {
      name: 'PubSubReplayFlow',
      label: 'Pub/sub replay flow',
      load: () => import('#lib/diagrams/PubSubReplayFlow.svelte'),
    },
  ],
  'queues-and-back-pressure': [
    {
      name: 'BackPressureFlow',
      label: 'Back pressure flow',
      load: () => import('#lib/diagrams/BackPressureFlow.svelte'),
    },
  ],
  'rate-limiting': [
    {
      name: 'TokenBucketFlow',
      label: 'Token bucket flow',
      load: () => import('#lib/diagrams/TokenBucketFlow.svelte'),
    },
  ],
  'real-time': [
    {
      name: 'RealTimeLanesFlow',
      label: 'Real-time lanes flow',
      load: () => import('#lib/diagrams/RealTimeLanesFlow.svelte'),
    },
  ],
  'relational-and-acid': [
    {
      name: 'RollbackFlow',
      label: 'Rollback flow',
      load: () => import('#lib/diagrams/RollbackFlow.svelte'),
    },
    {
      name: 'LostUpdateFlow',
      label: 'Lost update flow',
      load: () => import('#lib/diagrams/LostUpdateFlow.svelte'),
    },
  ],
  replication: [
    {
      name: 'PromoteReplicaFlow',
      label: 'Promote replica flow',
      load: () => import('#lib/diagrams/PromoteReplicaFlow.svelte'),
    },
    {
      name: 'AsyncReplicaFlow',
      label: 'Async replica flow',
      load: () => import('#lib/diagrams/AsyncReplicaFlow.svelte'),
    },
  ],
  'reverse-proxies-api-gateways': [
    {
      name: 'GatewayFlow',
      label: 'Gateway flow',
      load: () => import('#lib/diagrams/GatewayFlow.svelte'),
    },
  ],
  'scaling-on-aws': [
    {
      name: 'AwsScalingFlow',
      label: 'AWS scaling flow',
      load: () => import('#lib/diagrams/AwsScalingFlow.svelte'),
    },
  ],
  'search-and-inverted-indexes': [
    {
      name: 'InvertedIndexFlow',
      label: 'Inverted index flow',
      load: () => import('#lib/diagrams/InvertedIndexFlow.svelte'),
    },
  ],
  'security-basics': [
    {
      name: 'TransitVsRest',
      label: 'In transit vs at rest',
      load: () => import('#lib/diagrams/TransitVsRest.svelte'),
    },
  ],
  'service-discovery': [
    {
      name: 'ServiceDiscoveryFlow',
      label: 'Service discovery flow',
      load: () => import('#lib/diagrams/ServiceDiscoveryFlow.svelte'),
    },
  ],
  'storage-engines': [
    {
      name: 'StorageEngineFlow',
      label: 'Storage engine flow',
      load: () => import('#lib/diagrams/StorageEngineFlow.svelte'),
    },
  ],
  'tcp-and-udp': [
    {
      name: 'TcpFlow',
      label: 'TCP flow',
      load: () => import('#lib/diagrams/TcpFlow.svelte'),
    },
    {
      name: 'UdpFlow',
      label: 'UDP flow',
      load: () => import('#lib/diagrams/UdpFlow.svelte'),
    },
  ],
  'twitter-timeline': [
    {
      name: 'TimelineFanoutFlow',
      label: 'Timeline fanout flow',
      load: () => import('#lib/diagrams/TimelineFanoutFlow.svelte'),
    },
  ],
  typeahead: [
    {
      name: 'TypeaheadFlow',
      label: 'Typeahead flow',
      load: () => import('#lib/diagrams/TypeaheadFlow.svelte'),
    },
  ],
  'unique-id-generation': [
    {
      name: 'SnowflakeIdFlow',
      label: 'Snowflake ID flow',
      load: () => import('#lib/diagrams/SnowflakeIdFlow.svelte'),
    },
  ],
  'url-shortener': [
    {
      name: 'UrlShortenerFlow',
      label: 'URL shortener flow',
      load: () => import('#lib/diagrams/UrlShortenerFlow.svelte'),
    },
  ],
  'video-streaming': [
    {
      name: 'VideoStreamingFlow',
      label: 'Video streaming flow',
      load: () => import('#lib/diagrams/VideoStreamingFlow.svelte'),
    },
  ],
  'web-crawler': [
    {
      name: 'CrawlerFlow',
      label: 'Crawler flow',
      load: () => import('#lib/diagrams/CrawlerFlow.svelte'),
    },
  ],
  'where-to-cache': [
    {
      name: 'CacheLayersFlow',
      label: 'Cache layers flow',
      load: () => import('#lib/diagrams/CacheLayersFlow.svelte'),
    },
  ],
};

export const hasDiagrams = (slug: string): boolean =>
  Boolean(diagramMap[slug]?.length);

export const getDiagrams = (slug: string): DiagramEntry[] =>
  diagramMap[slug] ?? [];

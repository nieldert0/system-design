// Maps the chapters of "System Design on AWS" (Kumar & Singh, O'Reilly) to outline topics.
// Pure, so Node scripts and tests can import it.

export const BOOK_TITLE = 'System Design on AWS';
export const BOOK_AUTHORS = 'Jayanth Kumar & Mandeep Singh (O’Reilly)';

export type BookPart = {
  id: 'part-1' | 'part-2' | 'part-3';
  number: string;
  title: string;
};

export type BookChapter = {
  id: string;
  number: number;
  part: BookPart['id'];
  title: string;
  summary: string;
  slugs: string[];
  focusTags: string[];
};

export const bookParts: BookPart[] = [
  { id: 'part-1', number: 'I', title: 'System Design Basics' },
  { id: 'part-2', number: 'II', title: 'Deep Dive into AWS Services' },
  { id: 'part-3', number: 'III', title: 'System Design Use Cases on AWS' },
];

const ch = (
  number: number,
  part: BookPart['id'],
  title: string,
  summary: string,
  slugs: string[],
  focusTags: string[]
): BookChapter => ({
  id: `ch-${String(number).padStart(2, '0')}`,
  number,
  part,
  title,
  summary,
  slugs,
  focusTags,
});

export const bookChapters: BookChapter[] = [
  ch(
    1,
    'part-1',
    'System Design Trade-offs and Guidelines',
    'Scalability, latency, estimation, CAP and the consistency and availability patterns behind every design.',
    [
      'approach-a-design-interview',
      'performance-vs-scalability',
      'latency-vs-throughput',
      'back-of-the-envelope',
      'cap-theorem',
      'consistency-patterns',
      'availability-patterns',
    ],
    ['trade-offs', 'CAP', 'estimation']
  ),
  ch(
    2,
    'part-1',
    'Storage Types and Relational Stores',
    'ACID, replication, sharding, indexing and how storage engines lay data out.',
    [
      'relational-and-acid',
      'replication',
      'federation-sharding-denormalization',
      'indexes-and-sql-tuning',
      'storage-engines',
    ],
    ['ACID', 'replication', 'sharding']
  ),
  ch(
    3,
    'part-1',
    'Nonrelational Stores',
    'NoSQL families, consistent hashing, search, geospatial and probabilistic structures, object storage.',
    [
      'nosql-types',
      'sql-vs-nosql',
      'consistent-hashing',
      'search-and-inverted-indexes',
      'geospatial-indexing',
      'probabilistic-data-structures',
      'object-storage',
    ],
    ['NoSQL', 'consistent hashing']
  ),
  ch(
    4,
    'part-1',
    'Caching Policies and Strategies',
    'Where to cache, write and eviction policies, and CDNs.',
    ['where-to-cache', 'cache-strategies-and-eviction', 'cdn'],
    ['caching', 'eviction', 'CDN']
  ),
  ch(
    5,
    'part-1',
    'Load Balancing and Rate Limiting',
    'Load balancer algorithms, reverse proxies and gateways, and rate limiting.',
    ['load-balancers', 'reverse-proxies-api-gateways', 'rate-limiting'],
    ['load balancing', 'rate limiting']
  ),
  ch(
    6,
    'part-1',
    'Communication Networks and Protocols',
    'TCP/UDP, DNS, HTTP and TLS, real-time transport and API design.',
    [
      'how-the-internet-works',
      'tcp-and-udp',
      'dns',
      'http-https-tls',
      'real-time',
      'api-design',
    ],
    ['protocols', 'APIs']
  ),
  ch(
    7,
    'part-1',
    'Containerization, Orchestration and Deployments',
    'Processes, containers, Kubernetes, CI/CD and service boundaries.',
    [
      'processes-threads-memory',
      'files-permissions-shell',
      'docker',
      'kubernetes',
      'ci-cd-and-deployment',
      'monolith-vs-microservices',
    ],
    ['containers', 'deployments']
  ),
  ch(
    8,
    'part-1',
    'Architectural Designs and Patterns',
    'Queues, streams, event-driven design, failure handling, consensus and disaster recovery.',
    [
      'queues-and-back-pressure',
      'pub-sub-and-event-streaming',
      'batch-and-stream-processing',
      'event-driven-architecture',
      'handling-failure',
      'distributed-transactions',
      'consensus-and-leader-election',
      'service-discovery',
      'unique-id-generation',
      'multi-region-and-disaster-recovery',
    ],
    ['patterns', 'messaging', 'resilience']
  ),
  ch(
    9,
    'part-2',
    'AWS Network Services',
    'VPC, Route 53, Elastic Load Balancing and CloudFront.',
    ['aws-networking', 'dns', 'load-balancers', 'cdn'],
    ['VPC', 'Route 53', 'ELB', 'CloudFront']
  ),
  ch(
    10,
    'part-2',
    'AWS Storage and Database Services',
    'S3, EBS, EFS, RDS, Aurora and DynamoDB.',
    [
      'aws-storage-and-databases',
      'object-storage',
      'replication',
      'nosql-types',
    ],
    ['S3', 'RDS', 'DynamoDB']
  ),
  ch(
    11,
    'part-2',
    'AWS Compute Services',
    'EC2, Lambda, ECS and EKS.',
    ['aws-compute', 'docker', 'kubernetes', 'monolith-vs-microservices'],
    ['EC2', 'Lambda', 'ECS', 'EKS']
  ),
  ch(
    12,
    'part-2',
    'AWS Messaging, Orchestration, Monitoring and IAM',
    'SQS, SNS, Step Functions, CloudWatch and IAM.',
    [
      'aws-messaging-and-ops',
      'queues-and-back-pressure',
      'observability',
      'authentication-and-authorization',
      'security-basics',
    ],
    ['SQS', 'SNS', 'CloudWatch', 'IAM']
  ),
  ch(
    13,
    'part-2',
    'AWS Big Data, Analytics and ML Services',
    'Kinesis, EMR, Glue, Athena, Redshift and SageMaker.',
    [
      'aws-analytics-and-ml',
      'batch-and-stream-processing',
      'pub-sub-and-event-streaming',
    ],
    ['Kinesis', 'Redshift', 'SageMaker']
  ),
  ch(
    14,
    'part-3',
    'Designing a URL Shortener Service',
    'Key generation, redirects and read-heavy scaling.',
    ['url-shortener', 'unique-id-generation'],
    ['case study']
  ),
  ch(
    15,
    'part-3',
    'Designing a Web Crawler and Search Engine',
    'Frontier, politeness, dedup and inverted indexes.',
    ['web-crawler', 'search-and-inverted-indexes'],
    ['case study']
  ),
  ch(
    16,
    'part-3',
    'Designing a Social Network and Newsfeed System',
    'Fan-out, timelines and notifications.',
    ['twitter-timeline', 'notification-system'],
    ['case study']
  ),
  ch(
    17,
    'part-3',
    'Designing a Real-Time Chat Application',
    'Persistent connections, delivery and presence.',
    ['chat-system', 'real-time'],
    ['case study']
  ),
  ch(
    18,
    'part-3',
    'Designing an Online Game Leaderboard & Scaling on AWS',
    'Sorted sets, ranking at scale, and growing an AWS deployment.',
    ['online-leaderboard', 'scaling-on-aws'],
    ['case study']
  ),
];

/** Case studies the book doesn't cover, kept as extra drills. */
export const bonusCaseStudySlugs = [
  'api-rate-limiter',
  'typeahead',
  'nearby-places',
  'video-streaming',
  'payment-system',
  'key-value-store',
];

export const findChapter = (id: string) =>
  bookChapters.find((c) => c.id === id);

export const chaptersForSlug = (slug: string) =>
  bookChapters.filter((c) => c.slugs.includes(slug));

/** Topic slugs for the given chapters, deduplicated in chapter order. */
export function slugsForChapters(chapterIds: string[]): string[] {
  const out: string[] = [];
  for (const id of chapterIds)
    for (const s of findChapter(id)?.slugs ?? [])
      if (!out.includes(s)) out.push(s);
  return out;
}

/** Production deep dives beyond the book, each drilled from its own bank. */
export type DeepDiveModule = {
  id: string;
  title: string;
  summary: string;
  tag: string;
  slugs: string[];
};

export const deepDiveModules: DeepDiveModule[] = [
  {
    id: 'dd-observability',
    title: 'Observability, SLOs & Postmortems',
    summary:
      'Error budgets, burn-rate alerts, high-cardinality metrics, tail-based tracing and blameless postmortems.',
    tag: 'Reliability',
    slugs: ['observability', 'handling-failure'],
  },
  {
    id: 'dd-security-auth',
    title: 'Auth, Zero-Trust & Cloud Security',
    summary:
      'OAuth 2.0 + PKCE, JWT revocation, mTLS, SSRF and IMDSv2 defense, WAF and threat modeling.',
    tag: 'Security',
    slugs: ['authentication-and-authorization', 'security-basics'],
  },
  {
    id: 'dd-locking-coordination',
    title: 'Distributed Locking, Leases & Job Scheduling',
    summary:
      'Fencing tokens, why Redis locks fail on GC pauses, DynamoDB/etcd leases, timer buckets and worker heartbeats.',
    tag: 'Distributed',
    slugs: [
      'consensus-and-leader-election',
      'distributed-transactions',
      'queues-and-back-pressure',
    ],
  },
  {
    id: 'dd-preventing-overselling',
    title: 'Flash Sales, Inventory & Preventing Overselling',
    summary:
      'TTL seat holds, hot-SKU lock contention, atomic inventory decrement, virtual waiting rooms and timezone spikes.',
    tag: 'Concurrency',
    slugs: ['relational-and-acid', 'cache-strategies-and-eviction'],
  },
  {
    id: 'dd-serving-llms',
    title: 'Serving LLMs, RAG & AI Systems on AWS',
    summary:
      'Prefill vs decode, KV-cache batching, HNSW vector search, semantic caching, token rate limits and Bedrock routing.',
    tag: 'AI Systems',
    slugs: ['aws-analytics-and-ml', 'search-and-inverted-indexes'],
  },
  {
    id: 'dd-crdts-file-sync',
    title: 'Real-Time Sync: CRDTs, OT & File Chunking',
    summary:
      'OT vs CRDTs, offline conflict merges, content-defined chunking, block deduplication and delta sync to S3.',
    tag: 'Sync & Storage',
    slugs: ['object-storage', 'real-time'],
  },
  {
    id: 'dd-devops-finops',
    title: 'Production DevOps: GitOps, Service Mesh & AWS Cost',
    summary:
      'GitOps drift reconciliation, sidecar vs ambient mesh, cross-AZ/NAT cost traps and design review checklists.',
    tag: 'DevOps & FinOps',
    slugs: ['kubernetes', 'ci-cd-and-deployment', 'aws-networking'],
  },
  {
    id: 'dd-caching-deep',
    title: 'Caching Incidents, Stampedes & Invalidation',
    summary:
      'Thundering herds, singleflight coalescing, cache avalanche, dual-write races, negative caching and CDN stale-while-revalidate.',
    tag: 'Caching',
    slugs: ['cache-strategies-and-eviction', 'where-to-cache', 'cdn'],
  },
  {
    id: 'dd-web-security',
    title: 'Web Application Attacks & API Abuse',
    summary:
      'SQLi, XSS and strict CSP, CSRF/SameSite, IDOR/BOLA, mass assignment, CORS traps, JWT alg attacks and API rate-limit bypasses.',
    tag: 'Cybersecurity',
    slugs: ['security-basics', 'api-design', 'rate-limiting'],
  },
  {
    id: 'dd-cryptography-netsec',
    title: 'Cryptography Essentials & Network Security',
    summary:
      'AES-GCM vs CBC padding oracles, TLS 1.3 and key exchange, Argon2id password hashing, HMAC timing attacks, mTLS and zero-trust networks.',
    tag: 'Cybersecurity',
    slugs: ['security-basics', 'http-https-tls', 'tcp-and-udp'],
  },
  {
    id: 'dd-cloud-security',
    title: 'Cloud Security, Threat Modeling & SecOps',
    summary:
      'STRIDE threat modeling, IAM permission boundaries and SCPs, KMS envelope encryption, VPC PrivateLink egress, SBOM supply chain and DDoS defense.',
    tag: 'Cloud Security',
    slugs: ['security-basics', 'aws-networking', 'aws-messaging-and-ops'],
  },
  {
    id: 'dd-rag-agents-evals',
    title: 'Embeddings, RAG, Evals & AI Agents',
    summary:
      'Chunking strategies, hybrid BM25 + dense RRF search, reranking budgets, faithfulness evals, prompt injection and safe idempotent agent tools.',
    tag: 'AI Engineering',
    slugs: ['aws-analytics-and-ml', 'search-and-inverted-indexes'],
  },
  {
    id: 'dd-iac-and-resilience',
    title: 'Infrastructure as Code & Resilience Patterns',
    summary:
      'Terraform state locking and drift, progressive delivery and rollbacks, circuit breakers, bulkheads, adaptive load shedding and chaos game days.',
    tag: 'DevOps',
    slugs: [
      'ci-cd-and-deployment',
      'handling-failure',
      'multi-region-and-disaster-recovery',
    ],
  },
];

export const findDeepDive = (id: string) =>
  deepDiveModules.find((d) => d.id === id);

/* Tracks & Units: the Devmaxx catalog. Every chapter, deep dive and bonus
   case study is exactly one unit in exactly one track. */

export type UnitLevel = 'beginner' | 'intermediate' | 'advanced';

export type TrackIconName =
  | 'layers'
  | 'cpu'
  | 'shield'
  | 'cloud'
  | 'terminal'
  | 'sparkles'
  | 'compass'
  | 'database'
  | 'zap'
  | 'network'
  | 'lock'
  | 'server';

export type TrackId =
  | 'intro-system-design'
  | 'advanced-system-design'
  | 'system-design-interviews'
  | 'aws-architecture'
  | 'cybersecurity'
  | 'devops-reliability'
  | 'ai-engineering';

export type TrackUnit = {
  id: string;
  trackId: TrackId;
  trackTitle: string;
  number: number;
  title: string;
  summary: string;
  level: UnitLevel;
  icon: TrackIconName;
  questionCount: number;
  kind: 'chapter' | 'deep-dive' | 'bonus';
  chapterNumber?: number;
  statsSlugs: string[];
  topics: string[];
  incidentLabel: string;
};

export type Track = {
  id: TrackId;
  title: string;
  tagline: string;
  level: UnitLevel;
  icon: TrackIconName;
  units: TrackUnit[];
};

type UnitSpec = [
  id: string,
  level: UnitLevel,
  icon: TrackIconName,
  topics: string[],
  incidentLabel: string,
];

const BONUS_TITLES: Record<string, [string, string]> = {
  'api-rate-limiter': [
    'Designing an API Rate Limiter',
    'Token buckets, sliding windows and distributed counters at the edge.',
  ],
  typeahead: [
    'Designing Typeahead Autocomplete',
    'Prefix tries, top-k caching and low-latency suggestion serving.',
  ],
  'nearby-places': [
    'Designing a Nearby Places Service',
    'Geohashes, quadtrees and proximity search at scale.',
  ],
  'video-streaming': [
    'Designing a Video Streaming Platform',
    'Transcoding pipelines, adaptive bitrate and CDN delivery.',
  ],
  'payment-system': [
    'Designing a Payment System',
    'Idempotency keys, double-entry ledgers and reconciliation.',
  ],
  'key-value-store': [
    'Designing a Distributed Key-Value Store',
    'Partitioning, quorum replication and conflict resolution.',
  ],
};

function makeUnit(
  trackId: TrackId,
  trackTitle: string,
  number: number,
  [id, level, icon, topics, incidentLabel]: UnitSpec
): TrackUnit {
  const base = {
    trackId,
    trackTitle,
    number,
    level,
    icon,
    topics,
    incidentLabel,
  };
  const chapter = findChapter(id);
  if (chapter)
    return {
      ...base,
      id,
      title: chapter.title,
      summary: chapter.summary,
      questionCount: 16,
      kind: 'chapter',
      chapterNumber: chapter.number,
      statsSlugs: [chapter.id, ...chapter.slugs],
    };
  const dive = findDeepDive(id);
  if (dive)
    return {
      ...base,
      id,
      title: dive.title,
      summary: dive.summary,
      questionCount: 16,
      kind: 'deep-dive',
      statsSlugs: [dive.id],
    };
  const bonus = BONUS_TITLES[id];
  if (bonus && bonusCaseStudySlugs.includes(id))
    return {
      ...base,
      id,
      title: bonus[0],
      summary: bonus[1],
      questionCount: 12,
      kind: 'bonus',
      statsSlugs: [id],
    };
  throw new Error(`Unknown track unit: ${id}`);
}

function track(
  id: TrackId,
  title: string,
  tagline: string,
  level: UnitLevel,
  icon: TrackIconName,
  specs: UnitSpec[]
): Track {
  return {
    id,
    title,
    tagline,
    level,
    icon,
    units: specs.map((spec, i) => makeUnit(id, title, i + 1, spec)),
  };
}

export const tracks: Track[] = [
  track(
    'intro-system-design',
    'Intro to System Design',
    'Trade-offs, protocols, storage and caching: the foundations every design rests on.',
    'beginner',
    'layers',
    [
      [
        'ch-01',
        'beginner',
        'cpu',
        [
          'CAP theorem',
          'Latency vs throughput',
          'Back-of-envelope math',
          'Availability patterns',
        ],
        'Capacity miscalculation',
      ],
      [
        'ch-06',
        'beginner',
        'network',
        ['TCP vs UDP', 'DNS resolution', 'TLS handshakes', 'API design'],
        'DNS outage',
      ],
      [
        'ch-02',
        'beginner',
        'database',
        [
          'ACID transactions',
          'Replication lag',
          'Sharding keys',
          'Index tuning',
        ],
        'Replica lag',
      ],
      [
        'ch-04',
        'beginner',
        'zap',
        ['Cache placement', 'Write policies', 'Eviction policies', 'CDN edges'],
        'Stale cache reads',
      ],
      [
        'ch-03',
        'beginner',
        'server',
        [
          'NoSQL families',
          'Consistent hashing',
          'Inverted indexes',
          'Bloom filters',
        ],
        'Hot partition',
      ],
    ]
  ),
  track(
    'advanced-system-design',
    'Advanced System Design',
    'Stampedes, coordination, overselling and sync: the failure modes of real systems.',
    'intermediate',
    'zap',
    [
      [
        'dd-caching-deep',
        'intermediate',
        'zap',
        [
          'Thundering herds',
          'Singleflight coalescing',
          'Dual-write races',
          'Stale-while-revalidate',
        ],
        'Cache stampede',
      ],
      [
        'ch-05',
        'intermediate',
        'network',
        ['LB algorithms', 'Reverse proxies', 'API gateways', 'Rate limiting'],
        'Uneven load',
      ],
      [
        'ch-08',
        'intermediate',
        'layers',
        [
          'Queues & back-pressure',
          'Event streaming',
          'Consensus',
          'Disaster recovery',
        ],
        'Queue backlog',
      ],
      [
        'dd-locking-coordination',
        'advanced',
        'lock',
        [
          'Fencing tokens',
          'Lease expiry',
          'GC pause hazards',
          'Job heartbeats',
        ],
        'Split-brain lock',
      ],
      [
        'dd-preventing-overselling',
        'intermediate',
        'database',
        [
          'TTL seat holds',
          'Atomic decrements',
          'Hot-SKU contention',
          'Waiting rooms',
        ],
        'Inventory oversold',
      ],
      [
        'dd-crdts-file-sync',
        'advanced',
        'server',
        [
          'OT vs CRDTs',
          'Offline merges',
          'Content-defined chunking',
          'Delta sync',
        ],
        'Sync conflict',
      ],
    ]
  ),
  track(
    'system-design-interviews',
    'System Design Interviews',
    'End-to-end case studies, from URL shorteners to payments, drilled interview-style.',
    'intermediate',
    'compass',
    [
      [
        'ch-14',
        'beginner',
        'zap',
        [
          'Key generation',
          'Redirect codes',
          'Read-heavy caching',
          'Collision handling',
        ],
        'Key collision',
      ],
      [
        'ch-15',
        'intermediate',
        'compass',
        [
          'URL frontier',
          'Crawl politeness',
          'Content dedup',
          'Inverted indexes',
        ],
        'Crawler trap',
      ],
      [
        'ch-16',
        'intermediate',
        'layers',
        [
          'Fan-out on write',
          'Timeline caching',
          'Celebrity problem',
          'Notifications',
        ],
        'Celebrity fan-out',
      ],
      [
        'ch-17',
        'intermediate',
        'network',
        ['WebSockets', 'Delivery receipts', 'Presence', 'Message ordering'],
        'Lost messages',
      ],
      [
        'ch-18',
        'intermediate',
        'cpu',
        ['Sorted sets', 'Rank queries', 'Score sharding', 'Scaling on AWS'],
        'Hot leaderboard',
      ],
      [
        'api-rate-limiter',
        'intermediate',
        'shield',
        [
          'Token bucket',
          'Sliding window',
          'Distributed counters',
          'Edge enforcement',
        ],
        'Limiter bypass',
      ],
      [
        'typeahead',
        'intermediate',
        'sparkles',
        ['Prefix tries', 'Top-k caching', 'Ranking signals', 'Latency budgets'],
        'Slow suggestions',
      ],
      [
        'nearby-places',
        'intermediate',
        'compass',
        ['Geohashing', 'Quadtrees', 'Radius queries', 'Hot regions'],
        'Dense-city hotspot',
      ],
      [
        'video-streaming',
        'intermediate',
        'server',
        [
          'Transcoding pipeline',
          'Adaptive bitrate',
          'CDN delivery',
          'Upload resumption',
        ],
        'Buffering storm',
      ],
      [
        'payment-system',
        'advanced',
        'lock',
        [
          'Idempotency keys',
          'Double-entry ledger',
          'Reconciliation',
          'Exactly-once effects',
        ],
        'Double charge',
      ],
      [
        'key-value-store',
        'advanced',
        'database',
        [
          'Partitioning',
          'Quorum reads/writes',
          'Vector clocks',
          'Hinted handoff',
        ],
        'Quorum loss',
      ],
    ]
  ),
  track(
    'aws-architecture',
    'AWS Architecture',
    'VPCs, storage, compute, messaging and analytics: building the designs on AWS.',
    'intermediate',
    'cloud',
    [
      [
        'ch-09',
        'beginner',
        'network',
        [
          'VPC design',
          'Route 53 routing',
          'Elastic Load Balancing',
          'CloudFront',
        ],
        'Misrouted traffic',
      ],
      [
        'ch-10',
        'beginner',
        'database',
        ['S3 storage classes', 'EBS vs EFS', 'RDS & Aurora', 'DynamoDB keys'],
        'Throttled table',
      ],
      [
        'ch-11',
        'intermediate',
        'cpu',
        ['EC2 sizing', 'Lambda cold starts', 'ECS tasks', 'EKS clusters'],
        'Cold-start spike',
      ],
      [
        'ch-12',
        'intermediate',
        'cloud',
        ['SQS & SNS', 'Step Functions', 'CloudWatch alarms', 'IAM policies'],
        'Poison message',
      ],
      [
        'ch-13',
        'advanced',
        'server',
        ['Kinesis streams', 'Glue & Athena', 'Redshift', 'SageMaker'],
        'Shard throttling',
      ],
    ]
  ),
  track(
    'cybersecurity',
    'Cybersecurity',
    'Auth, web attacks, cryptography and cloud security, defended in depth.',
    'intermediate',
    'shield',
    [
      [
        'dd-security-auth',
        'beginner',
        'lock',
        ['OAuth 2.0 + PKCE', 'JWT revocation', 'SSRF & IMDSv2', 'WAF rules'],
        'Token theft',
      ],
      [
        'dd-web-security',
        'beginner',
        'shield',
        ['SQLi & XSS', 'CSRF & SameSite', 'IDOR / BOLA', 'CORS traps'],
        'Account takeover',
      ],
      [
        'dd-cryptography-netsec',
        'intermediate',
        'lock',
        ['AES-GCM vs CBC', 'TLS 1.3', 'Argon2id hashing', 'mTLS'],
        'Padding oracle',
      ],
      [
        'dd-cloud-security',
        'advanced',
        'shield',
        [
          'STRIDE modeling',
          'IAM boundaries & SCPs',
          'KMS envelopes',
          'Supply chain SBOM',
        ],
        'Leaked credentials',
      ],
    ]
  ),
  track(
    'devops-reliability',
    'DevOps & Reliability',
    'Containers, observability, delivery and resilience for systems that stay up.',
    'intermediate',
    'terminal',
    [
      [
        'ch-07',
        'beginner',
        'terminal',
        ['Processes & threads', 'Containers', 'Kubernetes', 'CI/CD pipelines'],
        'Bad deploy',
      ],
      [
        'dd-observability',
        'intermediate',
        'cpu',
        [
          'Error budgets',
          'Burn-rate alerts',
          'Tail-based tracing',
          'Postmortems',
        ],
        'Silent SLO burn',
      ],
      [
        'dd-devops-finops',
        'advanced',
        'cloud',
        [
          'GitOps drift',
          'Service mesh',
          'NAT & cross-AZ cost',
          'Review checklists',
        ],
        'Surprise AWS bill',
      ],
      [
        'dd-iac-and-resilience',
        'advanced',
        'server',
        [
          'Terraform state',
          'Progressive delivery',
          'Circuit breakers',
          'Chaos game days',
        ],
        'Cascading failure',
      ],
    ]
  ),
  track(
    'ai-engineering',
    'AI Engineering',
    'Serving LLMs, retrieval, evals and agents in production.',
    'intermediate',
    'sparkles',
    [
      [
        'dd-serving-llms',
        'intermediate',
        'cpu',
        [
          'Prefill vs decode',
          'KV-cache batching',
          'Vector search',
          'Semantic caching',
        ],
        'GPU saturation',
      ],
      [
        'dd-rag-agents-evals',
        'beginner',
        'sparkles',
        [
          'Chunking',
          'Hybrid search & RRF',
          'Faithfulness evals',
          'Prompt injection',
        ],
        'Hallucinated answer',
      ],
    ]
  ),
];

export const findTrack = (id: string) => tracks.find((t) => t.id === id);

export const allTrackUnits = (): TrackUnit[] => tracks.flatMap((t) => t.units);

export const findTrackUnit = (id: string) =>
  allTrackUnits().find((u) => u.id === id);

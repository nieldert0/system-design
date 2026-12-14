// Single source of truth for section order, module order, titles and slugs.
// What a written module must show: the content check fails the build when it is missing.
export type Visual = 'walkthrough' | 'diagram' | 'none';
export type OutlineModule = { slug: string; title: string; visual: Visual };
// Learners see a section as a "module" and its modules as "lessons" (docs/adr/0003).
export type OutlineSection = {
  slug: string;
  title: string;
  /** One sentence for the module's landing page and the home page. */
  summary: string;
  modules: OutlineModule[];
};

const m = (slug: string, title: string, visual: Visual): OutlineModule => ({
  slug,
  title,
  visual,
});

export const outline: OutlineSection[] = [
  {
    slug: 'start-here',
    title: 'Start here',
    summary:
      'How to run a design interview, and the trade-offs and rough numbers every later module leans on.',
    modules: [
      m(
        'approach-a-design-interview',
        'How to approach a design interview',
        'walkthrough'
      ),
      m(
        'performance-vs-scalability',
        'Performance vs scalability',
        'walkthrough'
      ),
      m('latency-vs-throughput', 'Latency vs throughput', 'walkthrough'),
      m('back-of-the-envelope', 'Back-of-the-envelope numbers', 'none'),
    ],
  },
  {
    slug: 'networking',
    title: 'Networking',
    summary:
      'How a request crosses the internet: TCP and UDP, DNS, HTTP and TLS, and connections that stay open.',
    modules: [
      m('how-the-internet-works', 'How the internet works', 'walkthrough'),
      m('tcp-and-udp', 'TCP and UDP', 'walkthrough'),
      m('dns', 'DNS', 'walkthrough'),
      m('http-https-tls', 'HTTP, HTTPS and TLS', 'walkthrough'),
      m('real-time', 'Real-time: polling, SSE and WebSockets', 'walkthrough'),
    ],
  },
  {
    slug: 'linux',
    title: 'Linux & the OS',
    summary:
      'What the machine under your service is doing: processes, threads, memory, files and permissions.',
    modules: [
      m(
        'processes-threads-memory',
        'Processes, threads and memory',
        'walkthrough'
      ),
      m(
        'files-permissions-shell',
        'Files, permissions and the shell',
        'diagram'
      ),
    ],
  },
  {
    slug: 'edge',
    title: 'Edge & traffic',
    summary:
      'The layer that meets traffic first: load balancers, reverse proxies and gateways, and CDNs.',
    modules: [
      m('load-balancers', 'Load balancers', 'walkthrough'),
      m(
        'reverse-proxies-api-gateways',
        'Reverse proxies and API gateways',
        'walkthrough'
      ),
      m('cdn', 'Content delivery networks', 'walkthrough'),
    ],
  },
  {
    slug: 'availability',
    title: 'Distributed systems',
    summary:
      'Keeping many machines correct when parts fail: CAP, consistency, retries, consensus, transactions and IDs.',
    modules: [
      m('cap-theorem', 'CAP theorem', 'walkthrough'),
      m('consistency-patterns', 'Consistency patterns', 'walkthrough'),
      m('availability-patterns', 'Availability patterns', 'walkthrough'),
      m('handling-failure', 'Timeouts, retries and idempotency', 'walkthrough'),
      m(
        'consensus-and-leader-election',
        'Consensus and leader election',
        'walkthrough'
      ),
      m('distributed-transactions', 'Distributed transactions', 'walkthrough'),
      m('unique-id-generation', 'Unique ID generation', 'walkthrough'),
    ],
  },
  {
    slug: 'databases',
    title: 'Databases',
    summary:
      'Storing data and scaling it: relational and NoSQL stores, replication, sharding, indexes and storage engines.',
    modules: [
      m(
        'relational-and-acid',
        'Relational databases, ACID and isolation levels',
        'walkthrough'
      ),
      m('replication', 'Replication', 'walkthrough'),
      m(
        'federation-sharding-denormalization',
        'Federation, sharding and denormalization',
        'walkthrough'
      ),
      m('consistent-hashing', 'Consistent hashing', 'walkthrough'),
      m('indexes-and-sql-tuning', 'Indexes and SQL tuning', 'walkthrough'),
      m(
        'storage-engines',
        'Storage engines: B-trees and LSM-trees',
        'walkthrough'
      ),
      m('nosql-types', 'NoSQL types', 'diagram'),
      m('sql-vs-nosql', 'SQL vs NoSQL', 'none'),
      m(
        'search-and-inverted-indexes',
        'Search and inverted indexes',
        'walkthrough'
      ),
      m('geospatial-indexing', 'Geospatial indexing', 'walkthrough'),
      m(
        'probabilistic-data-structures',
        'Probabilistic data structures',
        'walkthrough'
      ),
      m('object-storage', 'Object storage', 'walkthrough'),
    ],
  },
  {
    slug: 'caching',
    title: 'Caching',
    summary:
      'Where a cache can sit between the user and the database, and how to keep it fresh and small.',
    modules: [
      m('where-to-cache', 'Where to cache', 'walkthrough'),
      m(
        'cache-strategies-and-eviction',
        'Cache strategies and eviction',
        'walkthrough'
      ),
    ],
  },
  {
    slug: 'communication',
    title: 'Communication',
    summary:
      'How services talk: API styles, queues, pub/sub, batch and stream processing, and rate limits.',
    modules: [
      m('api-design', 'API design: REST, gRPC and GraphQL', 'walkthrough'),
      m('queues-and-back-pressure', 'Queues and back pressure', 'walkthrough'),
      m(
        'pub-sub-and-event-streaming',
        'Pub/sub and event streaming',
        'walkthrough'
      ),
      m(
        'batch-and-stream-processing',
        'Batch and stream processing',
        'walkthrough'
      ),
      m('rate-limiting', 'Rate limiting', 'walkthrough'),
    ],
  },
  {
    slug: 'architecture',
    title: 'Architecture',
    summary:
      'How to split a system into services, find them, connect them with events, and survive losing a region.',
    modules: [
      m(
        'monolith-vs-microservices',
        'Monolith vs microservices vs serverless',
        'diagram'
      ),
      m('service-discovery', 'Service discovery', 'walkthrough'),
      m(
        'event-driven-architecture',
        'Event-driven architecture',
        'walkthrough'
      ),
      m(
        'multi-region-and-disaster-recovery',
        'Multi-region and disaster recovery',
        'walkthrough'
      ),
    ],
  },
  {
    slug: 'security',
    title: 'Security',
    summary:
      'The basics attackers try first, and how to prove who a caller is and what they may do.',
    modules: [
      m('security-basics', 'Security basics', 'diagram'),
      m(
        'authentication-and-authorization',
        'Authentication and authorization',
        'walkthrough'
      ),
    ],
  },
  {
    slug: 'devops',
    title: 'DevOps',
    summary:
      'Packaging, running, shipping and watching software: containers, Kubernetes, CI/CD and observability.',
    modules: [
      m('docker', 'Docker', 'walkthrough'),
      m('kubernetes', 'Kubernetes', 'walkthrough'),
      m(
        'ci-cd-and-deployment',
        'CI/CD and deployment strategies',
        'walkthrough'
      ),
      m('observability', 'Observability', 'walkthrough'),
    ],
  },
  {
    slug: 'aws-services',
    title: 'AWS Services',
    summary:
      'Core AWS building blocks from System Design on AWS: networking, storage, databases, compute, messaging and analytics.',
    modules: [
      m(
        'aws-networking',
        'AWS networking: VPC, Route 53, ELB & CloudFront',
        'none'
      ),
      m(
        'aws-storage-and-databases',
        'AWS storage & databases: S3, EBS, EFS, RDS & DynamoDB',
        'none'
      ),
      m('aws-compute', 'AWS compute: EC2, Lambda, ECS & EKS', 'none'),
      m(
        'aws-messaging-and-ops',
        'AWS messaging, orchestration, monitoring & IAM',
        'none'
      ),
      m(
        'aws-analytics-and-ml',
        'AWS analytics, streaming & ML services',
        'none'
      ),
    ],
  },
  {
    slug: 'case-studies',
    title: 'Case studies',
    summary:
      'Full designs that put the earlier modules together, the way an interview question does.',
    modules: [
      m('url-shortener', 'Design a URL shortener', 'walkthrough'),
      m('api-rate-limiter', 'Design an API rate limiter', 'walkthrough'),
      m('typeahead', 'Design typeahead autocomplete', 'walkthrough'),
      m('notification-system', 'Design a notification system', 'walkthrough'),
      m('chat-system', 'Design a chat system', 'walkthrough'),
      m(
        'twitter-timeline',
        'Design the Twitter timeline and search',
        'walkthrough'
      ),
      m('web-crawler', 'Design a web crawler', 'walkthrough'),
      m('nearby-places', 'Design a nearby places service', 'walkthrough'),
      m('video-streaming', 'Design a video streaming service', 'walkthrough'),
      m('payment-system', 'Design a payment system', 'walkthrough'),
      m('key-value-store', 'Design a key-value store', 'walkthrough'),
      m('scaling-on-aws', 'Scale to millions of users on AWS', 'walkthrough'),
      m('online-leaderboard', 'Design an online game leaderboard', 'none'),
    ],
  },
];

export const allModules = outline.flatMap((s) =>
  s.modules.map((mod) => ({ ...mod, section: s.slug, sectionTitle: s.title }))
);

export const findSection = (slug: string) =>
  outline.find((s) => s.slug === slug);

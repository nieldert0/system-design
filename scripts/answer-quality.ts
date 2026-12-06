// Answer-quality rules for multiple-choice questions (tutor banks and quizzes).
// The right answer must not give itself away by being much longer than the
// wrong ones, and socratic modules need at least one inline <SocraticStep>.
// Modules written before these rules are listed in the baselines below and
// skipped until fixed: fix a module, remove it from its list.

/** A right answer longer than this multiple of the longest wrong one fails. */
export const MAX_LENGTH_RATIO = 1.5;
/** ...and at least this many characters longer, so `'2,400'` vs `'240'` passes. */
export const MIN_EXTRA_CHARS = 10;

type Choice = { options: unknown[]; correct: number };
const text = (o: unknown) =>
  typeof o === 'string' ? o : ((o as { text?: string })?.text ?? '');

function choices(node: unknown, path: string, out: [string, Choice][]) {
  if (Array.isArray(node))
    node.forEach((n, i) => choices(n, `${path}[${i}]`, out));
  else if (node && typeof node === 'object') {
    const c = node as Choice & { id?: string };
    if (
      Array.isArray(c.options) &&
      c.options.length > 1 &&
      Number.isInteger(c.correct)
    )
      out.push([c.id ? `${path} (${c.id})` : path, c]);
    for (const [k, v] of Object.entries(node))
      if (k !== 'options') choices(v, path ? `${path}.${k}` : k, out);
  }
}

/** Questions whose right answer is over MAX_LENGTH_RATIO × the longest wrong one. */
export function lengthTells(
  file: string,
  data: unknown
): { where: string; ratio: number }[] {
  const found: [string, Choice][] = [];
  choices(data, '', found);
  return found.flatMap(([where, c]) => {
    const lengths = c.options.map((o) => text(o).length);
    const right = lengths[c.correct] ?? 0;
    const longestWrong = Math.max(
      1,
      ...lengths.filter((_, i) => i !== c.correct)
    );
    const ratio = right / longestWrong;
    return ratio > MAX_LENGTH_RATIO && right - longestWrong >= MIN_EXTRA_CHARS
      ? [{ where: `${file} ${where}`, ratio: Math.round(ratio * 10) / 10 }]
      : [];
  });
}

export function checkAnswerLengths(file: string, data: unknown): string[] {
  return lengthTells(file, data).map(
    ({ where, ratio }) =>
      `${where}: right answer is ${ratio}× the longest wrong one (max ${MAX_LENGTH_RATIO}×); make the wrong options plausible and similar in length`
  );
}

export function checkInlineStep(file: string, body: string): string[] {
  return /<SocraticStep\b/.test(body)
    ? []
    : [
        `${file}: socratic modules need at least one inline <SocraticStep> (predict before the worked example or a deep dive is revealed)`,
      ];
}

/** Modules whose questions still give the answer away by length. Shrink only.
 * Merging main brought back its unbalanced quizzes for 17 modules; re-balance each when its tutor mode returns. */
export const LENGTH_TELL_BASELINE = new Set([
  'api-design',
  'api-rate-limiter',
  'approach-a-design-interview',
  'authentication-and-authorization',
  'availability-patterns',
  'back-of-the-envelope',
  'batch-and-stream-processing',
  'cache-strategies-and-eviction',
  'cap-theorem',
  'cdn',
  'chat-system',
  'ci-cd-and-deployment',
  'consensus-and-leader-election',
  'consistency-patterns',
  'consistent-hashing',
  'distributed-transactions',
  'dns',
  'docker',
  'event-driven-architecture',
  'federation-sharding-denormalization',
  'files-permissions-shell',
  'geospatial-indexing',
  'handling-failure',
  'how-the-internet-works',
  'http-https-tls',
  'indexes-and-sql-tuning',
  'key-value-store',
  'kubernetes',
  'latency-vs-throughput',
  'load-balancers',
  'monolith-vs-microservices',
  'multi-region-and-disaster-recovery',
  'nearby-places',
  'nosql-types',
  'notification-system',
  'object-storage',
  'observability',
  'payment-system',
  'performance-vs-scalability',
  'probabilistic-data-structures',
  'processes-threads-memory',
  'pub-sub-and-event-streaming',
  'queues-and-back-pressure',
  'rate-limiting',
  'real-time',
  'relational-and-acid',
  'replication',
  'reverse-proxies-api-gateways',
  'scaling-on-aws',
  'search-and-inverted-indexes',
  'security-basics',
  'service-discovery',
  'sql-vs-nosql',
  'storage-engines',
  'tcp-and-udp',
  'twitter-timeline',
  'typeahead',
  'unique-id-generation',
  'url-shortener',
  'video-streaming',
  'web-crawler',
  'where-to-cache',
]);

/** Socratic modules with no inline <SocraticStep> yet. Shrink only. */
export const INLINE_STEP_BASELINE = new Set([
  'approach-a-design-interview',
  'back-of-the-envelope',
  'cache-strategies-and-eviction',
  'cap-theorem',
  'cdn',
  'dns',
  'federation-sharding-denormalization',
  'handling-failure',
  'http-https-tls',
  'latency-vs-throughput',
  'load-balancers',
  'performance-vs-scalability',
  'replication',
  'sql-vs-nosql',
  'url-shortener',
  'where-to-cache',
]);

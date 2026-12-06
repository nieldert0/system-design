---
slug: observability
title: Observability
section: devops
upgraded: true
socratic: true
readFirst:
  - monolith-vs-microservices
  - availability-patterns
sources:
  - id: otel-obs
    title: OpenTelemetry Documentation, Observability primer
    url: https://opentelemetry.io/docs/concepts/observability-primer/
    license: CC BY 4.0
    use: reworded
  - id: otel-signals
    title: OpenTelemetry Documentation, Signals
    url: https://opentelemetry.io/docs/concepts/signals/
    license: CC BY 4.0
    use: reworded
  - id: otel-traces
    title: OpenTelemetry Documentation, Traces
    url: https://opentelemetry.io/docs/concepts/signals/traces/
    license: CC BY 4.0
    use: reworded
  - id: otel-ctx
    title: OpenTelemetry Documentation, Context propagation
    url: https://opentelemetry.io/docs/concepts/context-propagation/
    license: CC BY 4.0
    use: reworded
  - id: otel-sampling
    title: OpenTelemetry Documentation, Sampling
    url: https://opentelemetry.io/docs/concepts/sampling/
    license: CC BY 4.0
    use: reworded
  - id: wiki-sre
    title: Wikipedia, Site reliability engineering
    url: https://en.wikipedia.org/wiki/Site_reliability_engineering
    license: CC BY-SA 4.0
    use: reworded
  - id: sre-book
    title: Google, Site Reliability Engineering, Monitoring Distributed Systems
    url: https://sre.google/sre-book/monitoring-distributed-systems/
    license: All rights reserved
    use: reworded
  - id: wiki-sli
    title: Wikipedia, Service level indicator
    url: https://en.wikipedia.org/wiki/Service_level_indicator
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: What are the three classic signals of observability?
    options:
      - Logs, metrics and traces
      - Logs, alerts and dashboards
      - Metrics, uptime and backups
      - Traces, pings and core dumps
    correct: 0
    explanation: Logs record events, metrics record numbers over time, and traces follow one request across services.
  - prompt: What is a span in distributed tracing?
    options:
      - One full request from client to the database
      - One timed operation inside a single trace
      - One log line tagged with the service name
      - One metric sample taken every few seconds
    correct: 1
    explanation: A trace is a tree of spans; each span records one operation with its start time, duration and attributes.
  - prompt: How does a trace ID reach every service a request touches?
    options:
      - Each service looks it up in a shared database
      - The collector guesses it from timestamps later
      - Each service generates its own and they are merged
      - It is passed along in request headers
    correct: 3
    explanation: Context propagation, usually the W3C `traceparent` header, carries the trace ID from service to service.
  - prompt: Why should you avoid `user_id` as a metric label?
    options:
      - Labels cannot hold numbers, only short strings
      - Metric systems reject labels that look personal
      - Every unique value creates a new time series
      - It makes dashboards slower to load in browsers
    correct: 2
    explanation: Millions of users means millions of series, which explodes cost and memory; put per-user detail in logs or traces.
  - prompt: What does a 99.9% availability SLO over 30 days allow?
    options:
      - About 43 minutes of failure in 30 days
      - About 4 hours of failure in 30 days
      - About 9 minutes of failure in 30 days
      - No failure at all during the 30 days
    correct: 0
    explanation: 30 days is 43,200 minutes, and 0.1% of that is 43.2 minutes. That allowance is the error budget.
  - prompt: Which alert is most useful to wake someone up at night?
    options:
      - CPU on one server is above 90%
      - A disk is 70% full on a database replica
      - The error budget is burning 14× too fast
      - Garbage collection paused for 200 ms
    correct: 2
    explanation: Alert on symptoms users feel, measured against the SLO. CPU and GC are causes worth a dashboard, not a page.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import TraceFlow from '#lib/diagrams/TraceFlow.svelte';
</script>

When a request is slow or failing in a system of many services, you need to find out why from the outside, without adding new code first. Observability is what makes that possible, and SLOs decide when it is worth waking someone up.

## What it is

**<Term id="observability">Observability</Term>** is the ability to understand a system's internal state by looking at what it outputs: its telemetry. A system is observable when you can answer new questions about it, such as "why is checkout slow for users in Europe?", without shipping new code. <Src id="otel-obs" />

Telemetry comes in three main signals: logs, metrics and traces. <Src id="otel-signals" />

Monitoring answers questions you planned for: is the error rate above 1%? Observability also covers the ones you did not: which customers, which region, which version, which downstream call. In a monolith you could attach a debugger; across 50 services and thousands of containers, telemetry is all you have.

## How it works

### Logs, metrics and traces

**Logs** are timestamped records of events. Structured logs (JSON with fields such as `level`, `user_id` and `trace_id`) can be searched and filtered, and joined to traces. They are detailed but costly to store at high volume. <Src id="otel-obs" />

**Metrics** are numbers measured over time: request rate, error rate, <Term id="percentile">latency percentiles</Term>, queue depth, CPU. They are cheap to store and query, so they drive dashboards and alerts. Keep label values bounded: each unique combination is a new time series. <Src id="otel-signals" />

**Traces** follow one request through every service it touches. A **<Term id="distributed-tracing">trace</Term>** is a tree of **spans**; each span records one operation with its start time, duration and attributes. <Src id="otel-traces" />

### Context propagation

The trace ID travels with the request in headers (context propagation, usually the W3C `traceparent` header), so every service adds its span to the same trace. Each service sends its spans to a collector, which joins them by trace ID into one timeline. For example, a request enters at a gateway, which calls an orders service, which calls payments: one trace, three spans. <Src id="otel-ctx" />

<TraceFlow />

If one service in the chain drops the header, for example a message queue consumer that does not copy it from the message, the trace breaks in two and the slow part becomes invisible. Propagation has to cover queues and async jobs, not just HTTP calls.

### Sampling

Tracing every request at high volume is expensive, so systems sample. **Head sampling** decides at the start of a request, for example keep 1%. It is cheap but blind: it cannot know the request will be slow. **Tail sampling** buffers spans until the trace finishes, then keeps every error and every slow trace plus a small share of the rest. It costs more to run but keeps the traces you actually want. <Src id="otel-sampling" />

### SLIs, SLOs and alerting

Pick a few service level indicators (SLIs) that users feel, such as the share of requests that succeed within 300 ms, set objectives (SLOs) for them, and alert when you are at risk of missing them. <Src id="wiki-sli" /> <Src id="wiki-sre" /> A common starting set is the **four golden signals**: latency, traffic, errors and saturation. <Src id="sre-book" />

Two shorter checklists help decide what to measure for each kind of component:

- **RED, for request-driven services**: **R**ate (requests per second), **E**rrors (failed requests per second) and **D**uration (latency percentiles). Every API, gateway and worker that handles requests should export these three, labelled by endpoint and status.
- **USE, for resources**: **U**tilisation (how busy, such as CPU at 70%), **S**aturation (how much work is waiting, such as run-queue length or connection-pool waits) and **E**rrors (such as disk or network errors). Apply it to CPUs, disks, connection pools and queues.

RED tells you users are hurting; USE tells you which resource is the cause. Saturation is the early warning of the two: a queue that keeps growing will become latency and errors soon, even while utilisation still looks acceptable.

<SocraticStep
	label="Read the dashboard"
	prompt="Your checkout dashboard shows average latency at a healthy 80 ms, yet support is flooded with complaints that checkout hangs. Which number should you look at, and why did the average hide the problem?"
	options={[
		'Average over a longer window, since spikes are noise',
		'p99 latency; a slow 1–2% barely moves the average',
		'CPU, since slow requests always show up there first'
	]}
	correct={1}
	nudge="If 98% of requests take 50 ms and 2% take 3 seconds, what is the average? What do those 2% of users experience?"
	devilsAdvocate={{
		prompt: 'A user loads a page that makes 20 backend calls. How often do they hit at least one p99-slow call?',
		options: [
			'About 18% of page loads, not 1%',
			'Exactly 1% of page loads, like each call'
		],
		correct: 0,
		note: '1 − 0.99^20 ≈ 0.18. Fan-out turns a rare tail into a common user experience, which is why tail latency matters more as systems grow.'
	}}
>

Averages are dominated by the fast majority. With 98% of requests at 50 ms and 2% at 3 s, the average is about 109 ms, which looks fine, while one checkout in fifty hangs for three seconds. Percentiles show the experience of the slowest users: p50 for typical, p99 for the <Term id="tail-latency">tail</Term>. Alert and set SLOs on percentiles or on the share of requests under a threshold, never on averages.

</SocraticStep>

## Worked example

Your API serves 100 million requests a month with an SLO of **99.9% of requests succeeding** over a rolling 30 days.

- The **error budget** is the 0.1% you are allowed to fail: 100,000,000 × 0.001 = **100,000 failed requests** a month.
- In time, if failures were total outages, that is 0.1% of 43,200 minutes, or **43.2 minutes** a month.

<Checkpoint
	prompt="A bad deploy makes 1.44% of requests fail. That burns the budget 14.4 times faster than allowed. How many days until the whole 30-day budget is gone?"
	answer={2.08}
	unit="days"
	tolerance={0.1}
	nudge="At 1× burn the budget lasts 30 days. Divide by the burn rate."
	explanation="30 ÷ 14.4 ≈ 2.08 days. At that rate one hour burns 2% of the monthly budget, which is a common threshold for paging someone."
/>

This is **burn-rate alerting**. Instead of "error rate above 1%", alert on how fast the budget is being spent:

1. **Fast burn (page now):** burn rate above 14.4 over the last hour. That consumes 2% of the month's budget in one hour.
2. **Slow burn (ticket):** burn rate above 1 over several days. Nobody needs waking, but you will miss the SLO without a fix.

Short windows catch sudden breakage; long windows catch slow leaks. Requiring both a long and a short window to be over the threshold stops an alert from firing on a 30-second blip or staying on long after the problem is fixed.

The budget also drives decisions: while it is healthy, ship features and take risks; when it is spent, freeze risky deploys and spend the time on reliability.

## In the real world

- **Google SRE** popularised SLOs and error budgets as the contract between product and reliability teams, and the four golden signals as the minimum to monitor for any user-facing system. <Src id="sre-book" />
- **OpenTelemetry** has become the common way to instrument code: one SDK and wire format for logs, metrics and traces, sent to whichever backend you choose. <Src id="otel-obs" />
- **Cardinality bills**: teams regularly discover that one label such as `user_id` or a raw URL path with IDs in it has created millions of time series, multiplying their metrics bill. Normalising paths (`/orders/:id`) and moving per-user detail to logs or traces is the standard fix.
- **Exemplars** link a metric spike to example trace IDs from that moment, so you can jump from "p99 rose at 14:02" straight to a slow trace.

## Trade-offs

| Signal  | Answers                            | Cost           | Watch out for           |
| ------- | ---------------------------------- | -------------- | ----------------------- |
| Logs    | What happened, in detail           | High at volume | Noise; secrets in logs  |
| Metrics | How much, how often, trends        | Low            | High-cardinality labels |
| Traces  | Where the time went in one request | Medium         | Usually sampled         |

- **Sampling** keeps tracing affordable, but head sampling misses rare slow requests; tail sampling keeps them at the cost of buffering. <Src id="otel-sampling" />
- **Vendor-neutral instrumentation** such as OpenTelemetry lets you change backends without rewriting code. <Src id="otel-obs" />
- **Tight SLOs cost money.** Each extra nine roughly divides the error budget by ten and needs more redundancy and slower, safer deploys. Set the SLO at what users need, not at 100%.
- **Alerting on causes vs symptoms**: CPU or memory alerts fire often without user impact and miss failures that do not touch them. Page on symptoms; keep causes on dashboards for diagnosis.

## Interview tips

- Add a monitoring box to every design: metrics plus alerts on error rate and p99 latency.
- For microservices, mention distributed tracing with trace IDs passed in headers, including through queues.
- Tie alerts to SLOs and error budgets, not to CPU, and log with request or trace IDs.
- Mention percentiles, not averages, whenever you talk about latency.

**Common mistakes:**

- Quoting average latency as a health measure.
- Using unbounded labels such as user IDs or raw URLs in metrics.
- Paging on every CPU spike, so people learn to ignore alerts.
- Forgetting that async hops break traces unless context is propagated.

## Common follow-up questions

### How would you find why one endpoint got slow after a deploy?

<FollowUpProbe>

Start from metrics: confirm the p99 rise, then split it by version, region and endpoint to see if it follows the new version. Jump to traces of slow requests (via exemplars or a tail-sampled search) and compare their spans with fast ones to find the operation that grew. Then read the logs for that span's trace ID. Metrics tell you where, traces tell you which step, logs tell you why.

</FollowUpProbe>

### How do you keep observability costs under control?

<FollowUpProbe>

Bound metric cardinality, sample traces (tail sampling for errors and slow requests), lower log levels in hot paths, and set retention by value: keep metrics for months, detailed logs for days. Aggregate high-volume logs into metrics where you only need counts.

</FollowUpProbe>

### Why is 100% availability the wrong SLO?

<FollowUpProbe>

Users cannot tell 99.99% from 100% because their own networks and devices fail more often than that, and a 100% target leaves zero error budget, so every deploy becomes a risk you cannot afford. Pick the level users actually need and spend the remaining budget on shipping. Also check what your dependencies promise: a service cannot be more available than the databases and providers it needs on every request.

</FollowUpProbe>

## Go deeper

- [Google SRE Book, Monitoring Distributed Systems](https://sre.google/sre-book/monitoring-distributed-systems/): the four golden signals and symptom-based alerting.
- [Google SRE Workbook, Alerting on SLOs](https://sre.google/workbook/alerting-on-slos/): burn rates and multi-window alerts in detail.
- [OpenTelemetry Documentation, Sampling](https://opentelemetry.io/docs/concepts/sampling/): head versus tail sampling.
- [OpenTelemetry Documentation, Context propagation](https://opentelemetry.io/docs/concepts/context-propagation/): how trace context crosses service boundaries.

---
slug: service-discovery
title: Service discovery
section: architecture
upgraded: true
socratic: true
readFirst:
  - monolith-vs-microservices
  - load-balancers
  - dns
sources:
  - id: primer-sd
    title: The System Design Primer, Service discovery
    url: https://github.com/donnemartin/system-design-primer#service-discovery
    license: CC BY 4.0
    use: reworded
  - id: wiki-sd
    title: Wikipedia, Service discovery
    url: https://en.wikipedia.org/wiki/Service_discovery
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-mesh
    title: Wikipedia, Service mesh
    url: https://en.wikipedia.org/wiki/Service_mesh
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-srv
    title: Wikipedia, SRV record
    url: https://en.wikipedia.org/wiki/SRV_record
    license: CC BY-SA 4.0
    use: reworded
  - id: k8s-svc
    title: Kubernetes Documentation, Service
    url: https://kubernetes.io/docs/concepts/services-networking/service/
    license: CC BY 4.0
    use: reworded
quiz:
  - prompt: What problem does service discovery solve?
    options:
      - Finding bugs that only appear between services
      - Finding the addresses of healthy instances right now
      - Encrypting the traffic sent between services
      - Choosing which database each service should use
    correct: 1
    explanation: Instances come and go with autoscaling, deploys and failures, so hard-coded addresses go stale.
  - prompt: What does a service registry hold?
    options:
      - Each service's live instances and their health
      - Each service's source code and build artifacts
      - Each service's cached responses for reuse
      - Each service's user accounts and passwords
    correct: 0
    explanation: Instances register on start and are removed when they stop or fail health checks.
  - prompt: In client-side discovery, who picks the instance?
    options:
      - The registry, which forwards the call itself
      - A load balancer sitting between the services
      - The DNS resolver, by rotating its answers
      - The calling service, from the registry's list
    correct: 3
    explanation: The client asks the registry and load balances itself; server-side discovery puts a load balancer or router in between.
  - prompt: How does a registry learn an instance has died?
    options:
      - The DNS record for it expires
      - The instance sends a goodbye message
      - Missed heartbeats or failed health checks
      - The load balancer stops logging its requests
    correct: 2
    explanation: A crashed instance never says goodbye, so the registry relies on heartbeats or polling a health endpoint and expires entries that stop answering.
  - prompt: Why do ZooKeeper and etcd count as CP registries?
    options:
      - They copy data to every client so reads never fail
      - A majority must agree on writes, so a minority side stops
      - They keep the registry on a single primary node only
      - They rely on DNS caching to keep clients consistent
    correct: 1
    explanation: Quorum-based consensus keeps one agreed view; during a partition the minority side refuses writes rather than diverge.
  - prompt: What is the main drawback of DNS-based discovery?
    options:
      - Cached answers can point to dead instances
      - DNS cannot return more than one address
      - Every client needs a special DNS library
      - DNS lookups need a TCP connection each time
    correct: 0
    explanation: Resolvers and clients cache records for the TTL, and some cache longer than they should.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import ServiceDiscoveryFlow from '#lib/diagrams/ServiceDiscoveryFlow.svelte';
</script>

In a system of many services, instances start, stop and move all the time. Service discovery lets callers find the ones that are alive right now, and how quickly it notices a dead one decides how many requests fail during every crash and deploy.

## What it is

**<Term id="service-discovery">Service discovery</Term>** is the automatic detection of services and their network locations. Instead of hard-coding `10.0.3.17:8080`, a caller asks for `orders` and gets the address of a healthy instance. <Src id="wiki-sd" />

At its core is a **<Term id="service-registry">service registry</Term>**: a database of services, their instances and their health. Tools such as Consul, etcd and ZooKeeper are commonly used, and they often double as a key-value store for shared config. <Src id="primer-sd" />

Hard-coded addresses worked when a service ran on three long-lived servers. With <Term id="autoscaling">autoscaling</Term>, containers and rolling deploys, an instance may live for minutes and get a new IP every time. Discovery turns "where is `orders`?" into a lookup instead of a config change.

## How it works

### Register, stay healthy, look up

1. **Register.** When an instance starts it registers its name, address and port. Either the instance does it itself (**self-registration**), or the platform does it for it (**third-party registration**, as Kubernetes does).
2. **Stay healthy.** The instance sends heartbeats, or the registry calls a health endpoint like `/health`. Instances that miss checks are removed. <Src id="primer-sd" />
3. **Look up.** A caller asks the registry for healthy instances of a service, gets back their addresses, and calls one of them.

<ServiceDiscoveryFlow />

Third-party registration is usually safer: a crashed process cannot deregister itself, but the platform watching it can.

An entry is more than an address. Registries usually store metadata too: the service version, the availability zone, and tags such as `canary`. Callers use it to route smarter. **Zone-aware routing** prefers instances in the caller's own zone, which cuts cross-zone <Term id="latency">latency</Term> and data-transfer cost, and only spills over to other zones when local instances are unhealthy or overloaded. Version tags let a deploy send 5% of calls to the new version before shifting the rest.

### Client-side vs server-side discovery

There are two styles of lookup: <Src id="wiki-sd" />

- **Client-side discovery.** The caller queries the registry, caches the list and picks an instance itself, for example round-robin or least-requests. Fewer hops and smarter balancing, but every client needs discovery logic, in every language you use.
- **Server-side discovery.** The caller sends requests to a <Term id="load-balancer">load balancer</Term> or router, which queries the registry and forwards them. Clients stay simple; the router is one more hop to run and scale.

### DNS, Kubernetes and service meshes

**DNS-based discovery.** The registry serves <Term id="dns">DNS</Term>, so `orders.service.internal` resolves to live instances. SRV records can also carry the port. It works with any client, but caching means stale answers until the <Term id="ttl">TTL</Term> runs out. <Src id="wiki-srv" />

**Kubernetes.** A Service gets a stable name and virtual IP. The platform keeps the list of ready pods behind it up to date, and only pods passing their readiness probe receive traffic. A "headless" Service skips the virtual IP and returns the pod IPs directly through DNS. <Src id="k8s-svc" />

**Service mesh.** A sidecar proxy next to each service handles discovery, load balancing, retries and <Term id="tls">TLS</Term>. A control plane pushes the current list of endpoints to every proxy, so application code just calls `localhost`. <Src id="wiki-mesh" />

<SocraticStep
	label="Predict the failure"
	prompt="Your registry answers DNS queries with a 60-second TTL. An `orders` instance crashes. The registry removes it within 10 seconds. Why do some callers keep failing for almost a minute longer?"
	options={[
		'Resolvers and clients cached the old answer for its TTL',
		'The registry needs a full minute to replicate its removal',
		'The crashed instance keeps answering until it restarts'
	]}
	correct={0}
	nudge="The registry already knows. Where else does a copy of the old answer live?"
	devilsAdvocate={{
		prompt: 'So why not set the DNS TTL to 0 and fix staleness for good?',
		options: [
			'Some clients ignore it, and every call now pays a lookup',
			'TTL 0 is valid and costs nothing, so it is always right'
		],
		correct: 0,
		note: 'Short TTLs help but do not remove client-side caching. Pair them with retries to another instance, or move to a mesh or client library that gets pushed updates.'
	}}
>

DNS has no way to push an update. Every resolver and many client libraries keep the old answer until the TTL runs out, and some keep it longer. That is why serious setups keep TTLs short and also retry a failed call on another instance, or move discovery into a sidecar or client library that is told about changes instead of polling for them.

</SocraticStep>

## Worked example

Consider a `checkout` service calling 20 `payments` instances at 1,200 req/s in total, spread evenly, so each instance gets 60 req/s. Instances heartbeat every 10 seconds, the registry removes an instance after 3 missed heartbeats, and callers refresh their cached instance list every 15 seconds.

When a `payments` instance crashes:

- The registry notices after up to 3 × 10 = **30 seconds**.
- A caller may not refresh its cached list for up to another **15 seconds**.
- So, worst case, callers keep sending traffic to the dead instance for about **45 seconds**.

<Checkpoint
	prompt="With no retries, about how many requests fail during those 45 seconds if the dead instance was receiving 60 req/s?"
	answer={2700}
	unit="requests"
	tolerance={0.1}
	nudge="Multiply the dead instance's share of traffic by the time callers keep sending to it."
	explanation="60 req/s × 45 s = 2,700 failed requests from a single crash, which is why detection time matters."
/>

Three levers shrink that number:

1. **Faster detection.** Heartbeat every 2 s and expire after 3 misses: 6 s instead of 30 s. The cost is more heartbeat traffic and more false alarms during brief network blips.
2. **Push instead of poll.** Watches (etcd, Consul) or a mesh control plane push changes to callers in about a second, removing the 15 s refresh delay.
3. **Retry on another instance.** If a connection is refused, retry once on a different instance. Most of the 2,700 failures become slightly slower successes. Only retry calls that are safe to repeat, or use an <Term id="idempotency-key">idempotency key</Term>.

Graceful shutdown handles the planned case: on deploy, an instance deregisters first, waits for callers to see the change, finishes in-flight requests, then exits. Done right, a rolling deploy fails zero requests.

## In the real world

- **Netflix Eureka** chose availability: during a partition, clients keep using a possibly stale list rather than getting none, and Eureka stops expiring instances when too many heartbeats vanish at once, assuming the network is at fault rather than the instances.
- **Consul** keeps its catalog in a Raft-replicated server cluster and uses gossip between agents to detect failed nodes quickly. It serves both an HTTP API and DNS.
- **Kubernetes** ties discovery to readiness probes: a pod that fails its probe is removed from the Service's endpoints without being restarted, so a slow-starting or overloaded pod stops getting traffic. <Src id="k8s-svc" />
- **Envoy-based meshes** such as Istio push endpoint updates to sidecars over a streaming API, and add outlier detection: a proxy that sees repeated errors from one instance ejects it locally before any registry notices.

## Trade-offs

- **Registry availability matters.** If it is down, nobody can find anybody. Run it as a replicated cluster, and let clients <Term id="cache">cache</Term> the last known list so a registry outage does not stop traffic.
- **Consistency vs availability.** ZooKeeper and etcd favour consistency (<Term id="cp">CP</Term>): during a partition the minority side refuses writes. Eureka favours availability (<Term id="ap">AP</Term>) and accepts briefly stale lists. For discovery, a slightly stale list is usually better than no list.
- **Client-side** saves a hop and balances smarter but ties every service to a library; **server-side**, **DNS** and **mesh** approaches are language-neutral.
- **Health checks** must be cheap but meaningful. A check that only proves the process is up keeps sending traffic to an instance whose database pool is exhausted; a check that calls every dependency marks everything unhealthy when one dependency blips.
- **Detection speed vs false alarms.** Aggressive heartbeat timeouts remove dead instances fast but also evict healthy ones during GC pauses or brief packet loss.

## Interview tips

- Mention discovery whenever you draw many services or autoscaling; never hard-code addresses.
- Name a registry (Consul, etcd, ZooKeeper) or the platform (Kubernetes Services), and pick client- or server-side with a reason.
- Walk through register, health check, look up, and say how long a dead instance keeps receiving traffic.
- Say what happens when the registry itself is down: clients keep their cached list.

**Common mistakes:**

- Assuming a crashed instance deregisters itself.
- Treating DNS TTLs as instant updates.
- Using a health check that pings every downstream dependency.
- Retrying non-idempotent calls on another instance without an idempotency key.

## Common follow-up questions

### What happens if the service registry goes down?

<FollowUpProbe>

Existing traffic keeps flowing if callers cache the last known instance list, which every serious client library and sidecar does. What stops is change: new instances cannot register and dead ones are not removed, so the list slowly goes stale. That is why registries run as 3- or 5-node replicated clusters, and why caching on the client is a requirement, not an optimisation.

</FollowUpProbe>

### Should the registry be CP or AP?

<FollowUpProbe>

For discovery, availability usually wins: a slightly stale list that still mostly works beats refusing to answer. That is Eureka's position. CP stores like etcd and ZooKeeper are still common because they also hold config and locks, where correctness matters more; their clients then cache answers to ride out the minority side of a partition.

</FollowUpProbe>

### How do you deploy without failing requests?

<FollowUpProbe>

Drain before you stop. The instance deregisters (or starts failing its readiness probe), waits long enough for callers and load balancers to see the change, finishes in-flight requests, and only then exits. In Kubernetes this is a `preStop` hook plus a termination grace period; with a load balancer it is connection draining.

</FollowUpProbe>

### Client-side or server-side discovery for a polyglot system?

<FollowUpProbe>

Server-side, DNS or a service mesh. Client-side discovery needs a well-maintained library in every language, and the libraries drift apart in retry and balancing behaviour. A mesh gives client-side benefits (no extra hop through a central balancer, per-request balancing) while keeping the logic out of application code.

</FollowUpProbe>

## Go deeper

- [Kubernetes Documentation, Service](https://kubernetes.io/docs/concepts/services-networking/service/): virtual IPs, EndpointSlices and headless Services.
- [Consul Documentation, Service discovery](https://developer.hashicorp.com/consul/docs/concepts/service-discovery): registration, health checks and DNS interface in practice.
- [Netflix Eureka wiki](https://github.com/Netflix/eureka/wiki): an AP registry and its self-preservation mode.
- [Envoy Documentation, Outlier detection](https://www.envoyproxy.io/docs/envoy/latest/intro/arch_overview/upstream/outlier): ejecting bad instances without waiting for the registry.

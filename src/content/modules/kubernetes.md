---
slug: kubernetes
title: Kubernetes
section: devops
upgraded: true
socratic: true
readFirst:
  - docker
  - service-discovery
  - load-balancers
sources:
  - id: k8s-overview
    title: Kubernetes Documentation, Overview
    url: https://kubernetes.io/docs/concepts/overview/
    license: CC BY 4.0
    use: reworded
  - id: k8s-components
    title: Kubernetes Documentation, Kubernetes Components
    url: https://kubernetes.io/docs/concepts/overview/components/
    license: CC BY 4.0
    use: reworded
  - id: k8s-pods
    title: Kubernetes Documentation, Pods
    url: https://kubernetes.io/docs/concepts/workloads/pods/
    license: CC BY 4.0
    use: reworded
  - id: k8s-controllers
    title: Kubernetes Documentation, Controllers
    url: https://kubernetes.io/docs/concepts/architecture/controller/
    license: CC BY 4.0
    use: reworded
  - id: k8s-service
    title: Kubernetes Documentation, Service
    url: https://kubernetes.io/docs/concepts/services-networking/service/
    license: CC BY 4.0
    use: reworded
  - id: k8s-sts
    title: Kubernetes Documentation, StatefulSets
    url: https://kubernetes.io/docs/concepts/workloads/controllers/statefulset/
    license: CC BY 4.0
    use: reworded
  - id: k8s-hpa
    title: Kubernetes Documentation, Horizontal Pod Autoscaling
    url: https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/
    license: CC BY 4.0
    use: reworded
  - id: k8s-probes
    title: Kubernetes Documentation, Liveness, Readiness and Startup Probes
    url: https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/
    license: CC BY 4.0
    use: reworded
  - id: k8s-resources
    title: Kubernetes Documentation, Resource Management for Pods and Containers
    url: https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/
    license: CC BY 4.0
    use: reworded
quiz:
  - prompt: What does it mean that Kubernetes is declarative?
    options:
      - You run a command for each container you want started
      - You describe the desired state and it keeps matching it
      - You write scripts that decide where each pod should run
      - You declare the cluster once and it never changes after
    correct: 1
    explanation: Controllers continually compare actual state with desired state and act to close the gap.
  - prompt: What is a pod?
    options:
      - A physical or virtual machine in the cluster
      - A stable name and IP in front of many containers
      - The smallest deployable unit of one or more containers
      - A copy of the cluster state kept in a key-value store
    correct: 2
    explanation: Containers in a pod share a network address and storage. Pods are disposable and get new IPs when replaced.
  - prompt: Why do callers use a Service instead of pod IPs?
    options:
      - Pod IPs are encrypted, so callers cannot read them
      - Services are faster, because they skip the network
      - Pods only accept traffic that comes through a Service
      - Pods come and go with new IPs; the Service name stays
    correct: 3
    explanation: A Service gives a stable name and virtual IP and spreads traffic across the ready pods behind it.
  - prompt: What happens when a pod fails its readiness probe?
    options:
      - It stops receiving traffic but is not restarted
      - It is restarted at once by the kubelet on its node
      - It is moved to another node by the scheduler
      - It is deleted and never replaced by its controller
    correct: 0
    explanation: Readiness controls traffic; liveness controls restarts.
  - prompt: A container uses more memory than its limit. What happens?
    options:
      - It is slowed down until usage drops again
      - It is killed and restarted as out of memory
      - Its limit is raised to match the new usage
      - It is moved to a node with more free memory
    correct: 1
    explanation: Memory cannot be throttled, so a container over its memory limit is OOM-killed. CPU over its limit is throttled instead.
  - prompt: What does the Horizontal Pod Autoscaler change?
    options:
      - The number of nodes in the cluster
      - The CPU and memory limits of each pod
      - The number of pod replicas in a Deployment
      - The container image version that is running
    correct: 2
    explanation: The HPA scales replicas from metrics such as CPU; a separate cluster autoscaler adds or removes nodes.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import KubernetesHealFlow from '#lib/diagrams/KubernetesHealFlow.svelte';
</script>

Running one container is easy. Running hundreds across many servers, restarting them when they fail and scaling them with load, needs an orchestrator. Kubernetes is the common one, and its core idea, a control loop that keeps reality matching a description, explains almost everything it does.

## What it is

**<Term id="kubernetes">Kubernetes</Term>** (K8s) is an open-source platform for running containerized workloads across a cluster of machines. It handles placement, restarts, scaling, service discovery, load balancing and rolling updates. <Src id="k8s-overview" />

You describe the **desired state** (run 3 replicas of this image, exposed on port 80) and Kubernetes works to make the cluster match it. <Src id="k8s-overview" /> You do not tell it which machine to start a container on, or what to do when one dies; you tell it what should exist, and it keeps that true.

## How it works

### The cluster

A **control plane** manages a set of worker **nodes**. The control plane runs the API server (the front door for every change), etcd (a consistent key-value store holding cluster state), the scheduler (picks a node for each new pod) and controllers. Each node runs a kubelet, which starts and watches the containers assigned to it. <Src id="k8s-components" />

Every change, whether from `kubectl`, a CI pipeline or another controller, goes through the API server and is stored in etcd. Components never call each other directly to say "start this"; they watch the stored state and react to it.

### Pods and controllers

A **<Term id="pod">pod</Term>** is the smallest unit you deploy: one or more containers that share a network address and storage. Pods are disposable and get new IPs when they are replaced. <Src id="k8s-pods" />

A controller is a control loop: it watches the actual state, compares it with the desired state, and acts to close the gap. A Deployment controller keeps the right number of pod replicas running and rolls out new versions gradually. Say a Deployment wants 2 replicas, one on each of two nodes, and a node crashes: its pod dies, the controller sees one replica missing, and the scheduler places a replacement on a healthy node. <Src id="k8s-controllers" />

<KubernetesHealFlow />

Other controllers follow the same pattern: a StatefulSet gives pods stable names and their own storage for databases and queues; a DaemonSet runs one pod per node for agents such as log collectors; a Job runs pods to completion. <Src id="k8s-sts" />

### Services and traffic

A Service gives a set of pods one stable name and virtual IP, and spreads traffic across the ready ones, so callers never track pod IPs. An Ingress or gateway routes outside HTTP traffic to Services. <Src id="k8s-service" />

### Probes

Kubernetes decides whether a pod is working by asking it, through **probes**. <Src id="k8s-probes" />

- **Liveness:** is the process stuck? Failing it restarts the container.
- **Readiness:** can it serve traffic right now? Failing it removes the pod from its Service, without a restart.
- **Startup:** has a slow-starting app finished starting? Until it passes, the other probes wait.

<SocraticStep
	label="Predict the outage"
	prompt="Your API's liveness probe calls `/health`, which runs a query against the shared database. The database has a 40-second hiccup. What happens to your 30 API pods?"
	options={[
		'They keep running and serve errors until it is back',
		'All fail liveness and restart together in a storm',
		'Only the pods that were busy with queries restart'
	]}
	correct={1}
	nudge="Every pod runs the same check against the same database. What does a failed liveness probe trigger?"
	devilsAdvocate={{
		prompt: 'Should the readiness probe check the database instead?',
		options: [
			'Usually not; all pods would leave the Service',
			'Yes; that is exactly what readiness is for'
		],
		correct: 0,
		note: 'A shared dependency failing makes every pod unready at once, leaving no endpoints. Check what the pod owns; handle dependency failures with timeouts and errors.'
	}}
>

Restarting cannot fix a database outage, but it does throw away warm caches and connections, and 30 pods restarting at once hammer the database as it recovers. Liveness should only check that the process itself is responsive, such as a handler that returns without touching dependencies. Restart is the cure for a stuck process, not for a sick neighbour.

</SocraticStep>

### Resources and scheduling

Each container declares **requests** (what it is guaranteed, used by the scheduler to place it) and **limits** (the most it may use). A container over its CPU limit is throttled; over its memory limit it is killed (OOMKilled) and restarted. <Src id="k8s-resources" />

The scheduler places a pod only on a node with enough unrequested capacity. Requests set too high waste nodes; too low, and pods are packed onto nodes they then overload.

### Rollouts and disruptions

Changing a Deployment's image starts a **rolling update**: the controller creates pods of the new version, waits for each to pass its readiness probe, then removes old ones. By default it allows 25% extra pods and 25% unavailable during the rollout. A new version that never becomes ready simply stalls the rollout instead of taking traffic, and `kubectl rollout undo` returns to the previous template.

Planned disruptions, such as draining a node for an upgrade, are limited by a **PodDisruptionBudget**, for example "keep at least 4 of 5 replicas available". The drain waits rather than evicting a pod that would break the budget. Unplanned failures, such as a node crashing, ignore budgets, which is why replicas should also be spread across nodes and zones.

### Configuration and secrets

Images stay the same across environments; settings come from **ConfigMaps** (plain configuration) and **Secrets** (credentials), mounted as files or environment variables. Changing them does not rebuild anything, though pods usually need a restart, or must watch the mounted file, to pick up new values. Secrets are only base64-encoded by default, so enable encryption at rest for etcd or load credentials from an external secrets manager, and restrict who can read them with role-based access control.

## Worked example

Your `search` Deployment runs **6 replicas** with a Horizontal Pod Autoscaler targeting **60% average CPU** (as a share of each pod's request). A traffic spike pushes average CPU to **90%**.

The HPA computes the desired count as current replicas × current metric ÷ target, rounded up. <Src id="k8s-hpa" />

<Checkpoint
	prompt="How many replicas will the HPA ask for?"
	answer={9}
	unit="replicas"
	tolerance={0}
	nudge="6 × 90 ÷ 60, rounded up."
	explanation="6 × 90 ÷ 60 = 9 replicas, which brings average CPU back to about 60% if load stays the same."
/>

Next, can the cluster fit them? Each `search` pod requests **1 CPU**, and each node has **7.5 CPU** allocatable after system reservations, with 5 CPU already requested by other pods on each of 3 nodes. That is 2.5 CPU free per node, so 2 `search` pods per node, 6 in all, already placed. The 3 new pods do not fit: they stay **Pending** until the cluster autoscaler adds a node, which typically takes a few minutes.

Lessons: the HPA reacts in tens of seconds, but nodes take minutes, so keep some headroom; and requests, not actual usage, decide what fits.

## In the real world

- **Managed control planes** (EKS, GKE, AKS) run the API server and etcd for you; most teams only manage nodes and workloads.
- **Google's Borg**, which ran Google's workloads for years, inspired Kubernetes' design of declarative jobs, controllers and bin packing.
- **Restart storms** from liveness probes that check dependencies are a common cause of self-inflicted outages, which is why probe design comes up in incident reviews so often.
- **Stateful workloads** are run with StatefulSets and persistent volumes, but many teams still prefer managed databases and keep Kubernetes for stateless services. <Src id="k8s-sts" />

## Trade-offs

- **Power vs complexity.** Kubernetes solves scheduling, healing and scaling, but it has many moving parts and a steep learning curve. A few services may be better served by a managed platform or plain VMs.
- **Managed vs self-run.** Managed offerings run the control plane for you; self-hosting means operating etcd and upgrades yourself.
- **Stateless is easy, stateful is harder.** Databases need stable identity and storage that survive rescheduling. <Src id="k8s-sts" />
- **Requests vs efficiency.** Generous requests make scheduling safe but leave nodes half idle; tight ones save money but risk throttling and OOM kills.

## Interview tips

- Use Kubernetes vocabulary briefly: Deployment with N replicas, a Service in front, an HPA on CPU or queue length.
- Explain self-healing as a control loop: desired vs actual state.
- Mention readiness vs liveness when you talk about deploys and failures.
- Don't make Kubernetes the centre of the design; it is the platform, not the architecture.

**Common mistakes:**

- Liveness probes that check databases or other services.
- No resource requests, so the scheduler packs pods blindly.
- Expecting autoscaling to add capacity instantly.
- Running a database in a plain Deployment with no stable storage.

## Common follow-up questions

### What happens when a node dies?

<FollowUpProbe>

The node stops reporting, and after a timeout its pods are marked for eviction. Controllers see fewer replicas than desired and create replacements, which the scheduler places on healthy nodes. Services drop the dead pods' endpoints. Spreading replicas across nodes and zones, and a PodDisruptionBudget for planned maintenance, keep enough replicas serving meanwhile.

</FollowUpProbe>

### Why might pods stay Pending?

<FollowUpProbe>

No node has enough unrequested CPU or memory, or constraints such as node selectors, taints or volume zones rule out the nodes that do. The cluster autoscaler adds nodes for the first case, after a few minutes; the second needs the constraints fixed.

</FollowUpProbe>

### How does a rolling update avoid dropping requests?

<FollowUpProbe>

New pods receive traffic only after their readiness probe passes, so callers never reach a pod that is still starting. On the way out, a pod is removed from its Service's endpoints and sent a termination signal; a `preStop` delay and a grace period let it finish in-flight requests while load balancers catch up. Without that delay, some requests still arrive at a pod that has already stopped accepting them.

</FollowUpProbe>

### Should you run your database on Kubernetes?

<FollowUpProbe>

You can, with StatefulSets, persistent volumes and an operator that handles failover and backups. Many teams still choose a managed database: it removes the hardest operational work, and the database rarely benefits from Kubernetes' fast rescheduling.

</FollowUpProbe>

## Go deeper

- [Kubernetes Documentation, Concepts](https://kubernetes.io/docs/concepts/): the official guide to every object above.
- [Kubernetes Documentation, Liveness, Readiness and Startup Probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/): what each probe does.
- [Kubernetes Documentation, Horizontal Pod Autoscaling](https://kubernetes.io/docs/concepts/workloads/autoscaling/horizontal-pod-autoscale/): the scaling algorithm in detail.
- [Large-scale cluster management at Google with Borg](https://research.google/pubs/large-scale-cluster-management-at-google-with-borg/): the system that inspired Kubernetes.

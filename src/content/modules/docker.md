---
slug: docker
title: Docker
section: devops
upgraded: true
socratic: true
readFirst:
  - processes-threads-memory
  - files-permissions-shell
sources:
  - id: wiki-docker
    title: Wikipedia, Docker (software)
    url: https://en.wikipedia.org/wiki/Docker_(software)
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-os-virt
    title: Wikipedia, OS-level virtualization
    url: https://en.wikipedia.org/wiki/OS-level_virtualization
    license: CC BY-SA 4.0
    use: reworded
  - id: k8s-containers
    title: Kubernetes Documentation, Containers
    url: https://kubernetes.io/docs/concepts/containers/
    license: CC BY 4.0
    use: reworded
  - id: k8s-images
    title: Kubernetes Documentation, Images
    url: https://kubernetes.io/docs/concepts/containers/images/
    license: CC BY 4.0
    use: reworded
  - id: docker-multistage
    title: Docker Documentation, Multi-stage builds
    url: https://docs.docker.com/build/building/multi-stage/
    license: Apache 2.0
    use: reworded
quiz:
  - prompt: What is a Linux container under the hood?
    options:
      - A hardware-emulated virtual machine booting its own guest kernel
      - An isolated process sharing the host kernel, scoped by Linux namespaces and bounded by cgroups
      - A compressed database snapshot
      - A dedicated physical server blade
    correct: 1
    explanation: Containers are ordinary OS processes isolated by kernel namespaces (visibility) and cgroups (resource quotas), with no guest kernel.
  - prompt: What is the difference between a container image and a container?
    options:
      - They are identical terms for a running process
      - An image is an immutable, layered read-only package; a container is a live running instance with a thin writable layer on top
      - A container is stored in a registry while an image executes on CPU
      - Images only contain source code without libraries
    correct: 1
    explanation: One read-only image can launch many isolated containers, each adding its own ephemeral writable layer.
  - prompt: Why should a Dockerfile copy dependency manifests and install packages before copying application source code?
    options:
      - Docker requires that order to compile binaries
      - It encrypts the dependency layer
      - Layer caching reuses the unchanged dependency layer across code-only edits instead of reinstalling packages on every build
      - It reduces container memory usage at runtime
    correct: 2
    explanation: Changing any Dockerfile step invalidates that layer and every layer after it, so frequently changing files belong near the bottom.
  - prompt: Why does running `RUN rm -rf /tmp/huge-installer` in a separate, later Dockerfile instruction fail to shrink the final image size?
    options:
      - '`rm` is disabled inside Docker builds'
      - Earlier image layers are immutable; a later layer only records a whiteout marker hiding the file while the bytes remain in the previous layer
      - Docker automatically restores deleted files
      - Only base images can delete files
    correct: 1
    explanation: To keep build artifacts out of the final image, clean up inside the same `RUN` layer or copy only final binaries in a multi-stage build.
  - prompt: Where should a containerized service store data that must survive container restarts or deployments?
    options:
      - Inside `/app/data` in the container's writable layer
      - In a mounted volume or an external datastore such as a database or object storage
      - Inside the container image itself
      - In environment variables
    correct: 1
    explanation: Containers are ephemeral; their writable layer is destroyed when the container is removed.
  - prompt: What happens when a container exceeds its cgroup memory limit vs. its CPU limit?
    options:
      - Both limits immediately kill the container with exit code 137
      - Exceeding CPU throttles the process (slower latency), whereas exceeding memory triggers the kernel OOM killer (exit code 137)
      - Both limits are soft hints that the kernel ignores
      - Exceeding memory throttles disk reads instead of killing the process
    correct: 1
    explanation: CPU is compressible (the kernel throttles scheduling), while memory is incompressible (hitting the hard limit triggers OOMKill).
  - prompt: Why do production deployments avoid deploying the `:latest` image tag?
    options:
      - Registries charge extra for `:latest`
      - '`:latest` is a mutable pointer that can resolve to different bits on different servers, breaking reproducibility and safe rollbacks'
      - Kubernetes cannot pull `:latest`
      - '`:latest` disables layer caching'
    correct: 1
    explanation: Pinning immutable version tags or SHA-256 digests ensures every server runs the exact same audited artifact.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import DockerFlow from '#lib/diagrams/DockerFlow.svelte';
</script>

Shipping software used to fail on environmental drift: an app worked on a developer's laptop with Python 3.12 and OpenSSL 3, then crashed in production on an older Linux host with mismatched shared libraries. **Docker** and containers solve this by packaging an application together with its exact runtime, libraries, and filesystem layout into one immutable artifact that starts in milliseconds.

## What it is

A **<Term id="container">container</Term>** is not a miniature virtual machine. Under the hood, it is an ordinary operating-system <Term id="process">process</Term> running directly on the host's kernel, isolated by two Linux kernel mechanisms: **namespaces** (which restrict what the process can *see*) and **cgroups** (control groups, which restrict how much CPU, memory, and I/O the process can *use*). This model is called **OS-level virtualization**. <Src id="wiki-os-virt" />

**Docker** is the toolchain and ecosystem that made Linux containers practical to build, ship, and run everywhere. <Src id="wiki-docker" /> Its image format and runtime interface were later standardized under the **Open Container Initiative (OCI)**, so images built with Docker run identically on other OCI runtimes such as `containerd` and `CRI-O`.

It is essential to separate two concepts:

- A **<Term id="container-image">container image</Term>** is an immutable, read-only package containing the application binary or code, runtime, system libraries, and default startup configuration. <Src id="k8s-containers" />
- A **container** is a live, running instance created from an image, with a thin writable filesystem layer mounted on top and its own isolated process and network view. <Src id="k8s-containers" />

Because containers share the host kernel instead of booting a full guest operating system, they start in fractions of a second and pack dozens of services onto a single server.

## How it works

### Kernel isolation: namespaces, cgroups, and OverlayFS

When you run `docker run`, the container runtime asks the Linux kernel to launch your process inside a fresh set of isolation boundaries rather than booting a hypervisor: <Src id="wiki-os-virt" />

- **Namespaces (visibility):** Each container gets its own `PID` namespace (so its main process thinks it is PID 1 and cannot see or signal host processes), `mnt` namespace (its own root filesystem `/` view), `net` namespace (its own virtual network interface, IP address, and port space), `uts` namespace (its own hostname), `ipc` namespace (isolated shared memory), and optionally a `user` namespace (mapping UIDs inside the container to unprivileged host UIDs).
- **cgroups (resource quotas):** Control groups enforce hard ceilings on RAM (`--memory`), CPU time (`--cpus`), block I/O, and process count (`--pids-limit`). One runaway container cannot starve its neighbors on the same host. If a container exceeds its CPU quota, the kernel **throttles** it; if it exceeds its memory limit, the kernel's **OOM killer** terminates it immediately with exit code `137` (`128 + SIGKILL`).
- **OverlayFS (union filesystem):** Container images are stored as a stack of read-only layers (`lowerdir`). When a container starts, the runtime mounts one thin, ephemeral read-write layer (`upperdir`) on top and merges them into a single unified directory tree. If the container modifies a file from a read-only image layer, OverlayFS performs **copy-on-write (copy-up)**, copying that file into the writable layer before applying the edit. The underlying image layers stay untouched and can be shared in memory and on disk by ten containers running from the same image.

### Images, layer caching, and multi-stage builds

A **Dockerfile** is a declarative recipe for building an image. Each filesystem-modifying instruction (`FROM`, `COPY`, `RUN`) produces a new immutable **layer** identified by a cryptographic SHA-256 digest. <Src id="wiki-docker" />

During a rebuild, Docker checks its build cache from top to bottom. If a layer's instruction and input files have not changed, Docker reuses the cached layer in milliseconds. The moment **any** layer changes, Docker must rebuild that layer **and every layer after it**. That single rule drives two fundamental Dockerfile best practices:

1. **Order from least-frequently changed to most-frequently changed:** Copy `package.json` and lockfiles first, run `npm ci`, and copy application source files *last*. Code edits then reuse the heavy dependency layer instead of re-downloading hundreds of megabytes on every commit.
2. **Use multi-stage builds:** Compilers, SDKs, headers, and build caches are huge and widen the security attack surface. A multi-stage Dockerfile compiles the application in a full SDK stage (`builder`), then copies *only* the final binary or production bundle into a minimal runtime image (`alpine` or `distroless`). <Src id="docker-multistage" />

```dockerfile
# Stage 1: build with full toolchain (discarded from final image)
FROM node:20 AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY src ./src
RUN npm run build

# Stage 2: minimal production runtime
FROM node:20-alpine
WORKDIR /app
RUN addgroup -S app && adduser -S app -G app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=builder /app/dist ./dist
USER app
CMD ["node", "dist/server.js"]
```

<SocraticStep
	label="Reason through image layers"
	prompt="A team's Dockerfile has `COPY . .` on line 3 and `RUN npm ci` on line 4. Every time an engineer edits a single comment in `src/index.ts`, CI spends 4 minutes reinstalling all npm packages. Why does this happen, and what fixes it?"
	options={[
		"Changing any file in `COPY . .` changes that layer's digest, which invalidates the cache for `RUN npm ci` and every layer below it; copy `package*.json` and run `npm ci` before `COPY . .`",
		'Docker never caches `RUN` instructions, only `COPY` instructions',
		'Alpine Linux disables the Docker build cache by default'
	]}
	correct={0}
	nudge="Docker walks the Dockerfile top-down. Once an instruction's inputs change, can Docker trust the cached result of any instruction that comes *after* it?"
	devilsAdvocate={{
		prompt: 'Suppose a single-stage Dockerfile downloads a 300 MB compiler tarball in `RUN curl ...` and then deletes it in the NEXT instruction `RUN rm -rf /tmp/compiler`. Does the final pushed image shrink by 300 MB?',
		options: [
			'No — each `RUN` creates an immutable layer, so the second layer only writes a whiteout marker hiding the file while the 300 MB still lives in the earlier layer; clean up in the same `RUN` or use a multi-stage build',
			'Yes — deleting a file in a later `RUN` instruction rewrites and compacts all earlier layers'
		],
		correct: 0,
		note: 'Immutable layers never shrink retroactively. Combine download + extract + cleanup into one `RUN`, or drop build tools altogether via multi-stage builds.'
	}}
>

Because image layers are immutable and content-addressed, ordering dependencies before volatile source code keeps rebuilds fast, and multi-stage builds keep compilers, secrets, and temporary files completely out of the shipped image. <Src id="docker-multistage" />

</SocraticStep>

### Registries, tags vs. digests, and the build-push-pull-run lifecycle

Built images are named, tagged (`shop/api:1.4.2`), and pushed to a **container registry** such as Docker Hub, Amazon ECR, Google Artifact Registry, or GitHub Container Registry. <Src id="k8s-images" /> A registry stores image **manifests** (JSON lists of layer digests and config) alongside the compressed layer blobs.

Because layers are content-addressed, registries and servers deduplicate them automatically: if a server already holds the base OS and dependency layers from `shop/api:1.4.1`, pulling `shop/api:1.4.2` downloads *only* the small newly built application layer. <Src id="wiki-docker" />

<DockerFlow />

A subtle production hazard is **tag mutability**. Tags like `:latest` or `:prod` are just mutable pointers that can be overwritten by a newer push. If server A pulls `:latest` at 10:00 and autoscaler server B pulls `:latest` at 10:05 after a push, your fleet silently runs two different versions of the code, and rolling back to `:latest` is meaningless. Production pipelines therefore pin **immutable release tags** (such as the Git commit SHA) or **SHA-256 digests** (`shop/api@sha256:9f86d0...`), guaranteeing bit-for-bit identical deployments across every host. <Src id="k8s-images" />

### Ephemeral storage, networking, and PID 1 shutdown

**Containers are disposable.** Everything a process writes inside its root filesystem lands in the container's thin OverlayFS writable layer and disappears permanently when the container is removed. <Src id="k8s-containers" /> Production containers stay <Term id="stateless">stateless</Term>:

- **Configuration and secrets** are injected at startup via environment variables or mounted read-only secret files — never baked into the image.
- **Persistent data** lives outside the container in a **Docker volume** (for local databases or stateful workloads) or in external managed services such as relational databases, caches, and <Term id="object-storage">object storage</Term>.
- **Logs** are written to `stdout` and `stderr` so the host runtime or log collector ships them off-box instead of filling the container's writable layer.

For **networking**, Docker attaches each container's network namespace to a virtual Ethernet (`veth`) pair bridged to the host (`docker0` or a user-defined bridge). User-defined bridges include embedded DNS so containers reach each other by service name (for example `postgres:5432`), while external traffic enters through explicit port mappings (`-p 8080:80`).

Finally, watch **PID 1 signal handling**. When you stop or redeploy a container, the runtime sends `SIGTERM` to PID 1 and waits a grace period (default 10 seconds) before sending `SIGKILL`. Writing `CMD node server.js` (shell form) runs `/bin/sh -c "node server.js"`, making `/bin/sh` PID 1 — which typically ignores `SIGTERM` and fails to forward it to Node, causing every deploy to stall for 10 seconds and drop in-flight requests. Writing exec form (`CMD ["node", "dist/server.js"]`) makes your app PID 1 directly so it can drain open connections cleanly.

<SocraticStep
	label="Spot the persistence and privilege traps"
	prompt="A service runs in Docker as default `root` (UID 0) and saves user-uploaded invoices to `/app/uploads` inside the container filesystem. During a routine blue-green deploy, the old container is stopped and removed, and a new container starts from the updated image. What happens to the invoices?"
	options={[
		'All invoices written to `/app/uploads` are permanently lost because they lived in the old container writable layer — persistent files belong in external object storage (S3) or a mounted volume',
		'Docker automatically migrates `/app/uploads` from the old container to the new container',
		'The invoices are saved back into the container image in the registry'
	]}
	correct={0}
	nudge="Where do writes to `/app/uploads` land when no volume is mounted, and what happens to that layer when the container is removed?"
	devilsAdvocate={{
		prompt: 'Why is running as `root` (UID 0) inside a container still dangerous if the container has its own namespaces?',
		options: [
			'Because without user-namespace remapping, UID 0 inside the container is UID 0 on the shared host kernel — if an attacker escapes via a kernel bug or a misconfigured host mount, they gain host root; always run as a non-root `USER` following least privilege',
			'Because `root` cannot open TCP ports above 1024 inside a container'
		],
		correct: 0,
		note: 'Follow least privilege: create a dedicated non-root `USER`, mount the root filesystem read-only where possible, and drop unnecessary Linux capabilities.'
	}}
>

Keeping containers stateless, externalizing uploads and database state, and running as an unprivileged user (<Term id="least-privilege">least privilege</Term>) turn container restarts from scary data-loss events into routine, automated operations. <Src id="k8s-containers" />

</SocraticStep>

## Worked example

You operate a 100-server fleet running an API service in Docker. Initially, the team uses a naive single-stage Dockerfile (`FROM node:20`, `COPY . .`, `RUN npm install`) that produces a **1,500 MB** image. Every code edit invalidates the `COPY . .` layer and forces a rebuild of the 400 MB dependency + source layers.

You refactor it into the two-stage `node:20-alpine` Dockerfile shown earlier. The resulting **180 MB** image consists of three clean layers:

| Layer | Contents | Size | Changes when |
| --- | --- | ---: | --- |
| Layer 1 | Base OS + Node 20 Alpine runtime | 120 MB | Monthly security patch |
| Layer 2 | Production `node_modules` | 50 MB | Weekly dependency update |
| Layer 3 | Compiled `dist/` app bundle | 10 MB | Every code deploy |

**Step 1, calculate rolling-deploy registry bandwidth.** All 100 servers are already running release `v1.4.1`, so Layers 1 and 2 are already cached on every host's disk. You ship a code-only bugfix `v1.4.2` that changes only Layer 3 (10 MB).

<Checkpoint
	prompt="When all 100 servers pull `v1.4.2` from the registry (with Layers 1 and 2 already cached locally), how many total megabytes (MB) does the registry transmit across the fleet?"
	answer={1000}
	unit="MB"
	tolerance={0.05}
	nudge="Each server already has Layers 1 (120 MB) and 2 (50 MB) cached by digest, so each server pulls only Layer 3 (10 MB). Multiply by 100 servers."
	explanation="`100 servers × 10 MB = 1,000 MB` (1 GB) total — down from `100 × 400 MB = 40,000 MB` (40 GB) with the old naive layer ordering, a 40× reduction in deploy bandwidth."
/>

**Step 2, compare cold-start autoscaling latency.** During a flash sale, your autoscaler launches brand-new servers with empty local caches and 100 MB/s pull throughput:

- **Old 1,500 MB image:** `1,500 MB / 100 MB/s = 15 seconds` just to download (plus 10–15 s to decompress and unpack thousands of dev-dependency files) — roughly **25–30 seconds** before the app even starts booting.
- **New 180 MB multi-stage image:** `180 MB / 100 MB/s = 1.8 seconds` to download and ~1–2 s to unpack — ready to serve traffic in under **4 seconds**, nearly an order of magnitude faster.

**Step 3, size host density and cgroup memory limits.** Each production container has a 220 MiB steady-state heap and a cgroup hard limit of `--memory=512m` (leaving headroom for GC spikes and page cache). On a 16 GiB host reserving 2 GiB for the OS and container runtime, you can safely schedule `14 GiB / 0.5 GiB = 28` containers per host. If one container leaks memory past 512 MiB, the kernel OOMKills *only* that container (exit code `137`), leaving the other 27 containers untouched.

## In the real world

- **Build once, promote everywhere in <Term id="ci-cd">CI/CD</Term>.** Mature engineering teams build one immutable OCI image per Git commit in CI, scan its layers for CVEs, push it to Amazon ECR, Google Artifact Registry, or GHCR, and deploy that exact SHA-256 digest through dev, staging, and production — changing only runtime environment config.
- **From Docker to <Term id="kubernetes">Kubernetes</Term>.** Docker Engine excels at building images and running containers on a single host. Across fleets of tens or thousands of machines, orchestrators like Kubernetes (running `containerd` under the hood) handle scheduling, <Term id="horizontal-scaling">horizontal scaling</Term>, self-healing restarts, and service networking for containerized <Term id="microservices">microservices</Term>. <Src id="k8s-containers" />
- **MicroVMs and sandboxed runtimes for untrusted workloads.** Multi-tenant platforms like AWS Lambda, AWS Fargate, and Fly.io accept standard Docker/OCI images but execute them inside **Firecracker** microVMs (or **gVisor** user-space kernels on GKE Sandbox) so each tenant gets a dedicated kernel without sacrificing sub-second startup.
- **Local development parity with Docker Compose.** Teams define their app, Postgres, Redis, and message broker in a `compose.yaml` file so any engineer can spin up an identical local stack with one command instead of manually installing conflicting OS packages.

## Trade-offs

| Dimension | Container | Virtual machine | MicroVM (e.g., Firecracker) |
| --- | --- | --- | --- |
| Isolation boundary | Process-level (namespaces + cgroups) | Hardware-virtualized hypervisor | Lightweight hypervisor per workload |
| Kernel | Shared host kernel | Full guest OS kernel per VM | Minimal dedicated kernel per microVM |
| Startup time | Tens to hundreds of milliseconds | Tens of seconds to minutes | ~125 ms to ~1 second |
| Artifact footprint | Tens to hundreds of MB | Gigabytes | Tens to hundreds of MB (OCI image) |
| Host density | Very high (dozens to hundreds/host) | Moderate | High |

- **Speed and density vs. shared-kernel blast radius.** Containers avoid guest OS overhead, but a Linux kernel privilege-escalation vulnerability can compromise every container on the host. Untrusted or multi-tenant code should run inside VMs, microVMs, or sandboxed runtimes. <Src id="wiki-os-virt" />
- **Minimal runtime images (`distroless`/`scratch`) vs. debugging ergonomics.** Stripping out `bash`, `curl`, and package managers shrinks images and removes tools attackers rely on, but means you cannot `docker exec` into a shell to debug — you attach an ephemeral debug container instead.
- **Disposable stateless simplicity vs. stateful database complexity.** Containers shine for stateless web and worker tiers; running stateful databases in containers requires careful volume management, backup automation, and storage-class tuning, which is why many teams still prefer managed databases.
- **Single-host Docker vs. orchestration overhead.** Running `docker compose` on one VM is dead simple for small apps, but provides no cross-host failover or rolling zero-downtime upgrades — once you need multi-host high availability, you pay the operational cost of an orchestrator like Kubernetes. <Src id="k8s-containers" />

## Interview tips

- **Lead with the pipeline:** "Each service is packaged as a minimal multi-stage OCI image, built once in CI, pinned by commit SHA or digest, pushed to a registry, and deployed identically across environments."
- **Know the kernel primitives:** Mentioning **namespaces** (isolation of visibility), **cgroups** (resource limits and OOMKill vs. CPU throttling), and **OverlayFS** (copy-on-write layers) immediately separates deep understanding from buzzword familiarity.
- **Keep containers stateless:** Explicitly route uploads to object storage, sessions to Redis, and records to managed databases so any container can be killed and replaced freely.
- **Call out the security boundary:** If the interviewer asks about running untrusted user code (like an online code judge or serverless function), explicitly note that standard containers share the host kernel and recommend **Firecracker microVMs** or **gVisor**.

**Common mistakes:**

- **Calling a container a "lightweight VM"** — containers have no guest kernel or hypervisor; they are isolated processes on the host kernel.
- **Deploying `:latest` in production** — breaks reproducibility and makes rollbacks unpredictable.
- **Storing user uploads or SQLite files inside the container's writable layer** — silently wipes data on every redeploy.
- **Putting `COPY . .` before dependency installation** — busts the layer cache on every code edit and bloats CI and deploy times.
- **Running as `root` with shell-form `CMD`** — widens security blast radius and causes slow, unclean `SIGKILL` shutdowns.

## Common follow-up questions

### Why does running `rm -rf` on a large temporary file in a later `RUN` instruction not reduce the final Docker image size?

<FollowUpProbe>

Each `RUN` instruction commits an immutable read-only layer. When a subsequent `RUN rm -rf` deletes a file from an earlier layer, OverlayFS cannot edit that earlier layer — it writes a small **whiteout** marker in the new layer that hides the file at runtime, while the original bytes still sit in the earlier layer and still get pushed and pulled. To exclude temporary files, chain download, build, and `rm -rf` inside the *same* `RUN` instruction, or use a **multi-stage build** so only final artifacts enter the runtime stage.

</FollowUpProbe>

### What happens when a container exceeds its cgroup memory limit, and how does that differ from CPU limits?

<FollowUpProbe>

CPU is a **compressible** resource: if a container hits its `--cpus` quota, the Linux Completely Fair Scheduler simply throttles the process until the next scheduling period, raising request latency without crashing it. Memory is **incompressible**: if a container's RSS + non-reclaimable memory hits its cgroup `--memory` ceiling, the kernel invokes the **OOM killer** and terminates the process immediately with `SIGKILL` (exit code `137`), leaving neighboring containers on the host unaffected.

</FollowUpProbe>

### Why do platforms like AWS Lambda and multi-tenant CI runners wrap containers in microVMs (Firecracker) or gVisor?

<FollowUpProbe>

Standard Docker containers share a single host Linux kernel across every container on the machine. While namespaces, cgroups, and `seccomp` filter most system calls, any zero-day kernel vulnerability can allow an attacker running untrusted code to escape the container and compromise neighboring tenants. **Firecracker** microVMs give each workload its own minimal kernel and hardware-virtualized KVM boundary while booting in ~125 ms, and **gVisor** intercepts syscalls in a user-space kernel — giving container-like UX with strong multi-tenant isolation.

</FollowUpProbe>

### How does Docker run Linux containers on macOS or Windows if containers share the host kernel?

<FollowUpProbe>

Linux containers require a Linux kernel, which macOS (XNU) and Windows (NT) do not natively have. Tools like Docker Desktop, Colima, and OrbStack transparently boot a lightweight **Linux virtual machine** in the background (or use WSL 2 on Windows) and run the Docker daemon inside that Linux VM. Your `docker` CLI on macOS/Windows talks to that VM over a socket, which is why bind-mounting huge source trees from the host filesystem into a container on macOS incurs extra VM filesystem translation overhead compared to native Linux.

</FollowUpProbe>

## Go deeper

- [Docker Documentation: Multi-stage builds](https://docs.docker.com/build/building/multi-stage/): official guide to separating build toolchains from minimal production runtime images.
- [Docker Documentation: About storage drivers (OverlayFS)](https://docs.docker.com/engine/storage/drivers/): visual walkthrough of read-only lower layers, copy-on-write, and the ephemeral container writable layer.
- [Kubernetes Documentation: Containers & Images](https://kubernetes.io/docs/concepts/containers/): how OCI images, registries, digests, and container runtimes fit into production clusters.
- [AWS Firecracker Design Overview](https://firecracker-microvm.github.io/): how microVMs combine OCI container workflows with hardware-virtualized kernel isolation for multi-tenant workloads.

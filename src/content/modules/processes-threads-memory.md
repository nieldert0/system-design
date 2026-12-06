---
slug: processes-threads-memory
title: Processes, threads and memory
section: linux
upgraded: true
socratic: true
readFirst:
  - performance-vs-scalability
sources:
  - id: wiki-process
    title: Wikipedia, Process (computing)
    url: https://en.wikipedia.org/wiki/Process_(computing)
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-thread
    title: Wikipedia, Thread (computing)
    url: https://en.wikipedia.org/wiki/Thread_(computing)
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-vm
    title: Wikipedia, Virtual memory
    url: https://en.wikipedia.org/wiki/Virtual_memory
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-ctx
    title: Wikipedia, Context switch
    url: https://en.wikipedia.org/wiki/Context_switch
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-cow
    title: Wikipedia, Copy-on-write
    url: https://en.wikipedia.org/wiki/Copy-on-write
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-oom
    title: Wikipedia, Out of memory
    url: https://en.wikipedia.org/wiki/Out_of_memory
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-green
    title: Wikipedia, Green thread
    url: https://en.wikipedia.org/wiki/Green_thread
    license: CC BY-SA 4.0
    use: reworded
quiz:
  - prompt: What is the key difference between a process and a thread?
    options:
      - Threads always run faster than processes do
      - Processes have their own memory; threads share it
      - Processes can never run on two cores at once
      - Threads each need their own network address
    correct: 1
    explanation: Each process is isolated in its own address space. Threads inside a process share it.
  - prompt: A worker crashes with a bad pointer. Which model limits the damage to one worker?
    options:
      - Many threads inside one shared process
      - Many separate worker processes
      - One thread running an event loop
      - It makes no difference at all
    correct: 1
    explanation: Process isolation means one process crashing does not take others' memory with it.
  - prompt: What is a context switch?
    options:
      - The CPU saving one thread's state and loading another's
      - The OS moving a process to a different machine
      - A program switching from one database to another
      - The kernel restarting a process that has crashed
    correct: 0
    explanation: Switching costs time and cache warmth, which is why thousands of busy threads can slow a server down.
  - prompt: A server gets very slow and the disk is busy, though CPU is low. What is a likely cause?
    options:
      - Too few threads to keep the CPU busy
      - Swapping, because memory has run out
      - DNS answers being cached too long
      - TLS handshakes taking too much time
    correct: 1
    explanation: When RAM runs out the OS pages to disk, which is orders of magnitude slower.
  - prompt: Why do servers like Node.js or NGINX use an event loop?
    options:
      - To juggle many waiting connections without a thread each
      - Because Linux does not support threads in servers
      - To make CPU-heavy work run faster on one core
      - To avoid using TCP for connections to clients
    correct: 0
    explanation: One thread can juggle thousands of idle connections, avoiding per-thread memory and switching cost.
  - prompt: A container with a 512 MB limit keeps restarting with no error in its logs. What is likely?
    options:
      - The kernel's OOM killer ended it at its memory limit
      - The container ran out of CPU and paused itself
      - Its log files grew too large and stopped it
      - Its DNS lookups timed out and the app exited
    correct: 0
    explanation: The OOM killer sends SIGKILL, so the app cannot log anything; the platform reports "OOMKilled".
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import ConcurrencyModelsFlow from '#lib/diagrams/ConcurrencyModelsFlow.svelte';
</script>

Every server you design runs as processes and threads on an operating system. How they share CPU and memory explains many scaling limits: why adding threads stopped helping, why a box with idle CPU is "hung", and why a container keeps dying without a word in its logs.

## What it is

A **<Term id="process">process</Term>** is a running program: its code, its memory and the resources the OS gave it, such as open files and sockets. Processes are isolated from each other: one cannot read or corrupt another's memory. <Src id="wiki-process" />

A **<Term id="thread">thread</Term>** is a sequence of instructions the OS can schedule. A process has one or more threads, and the threads of one process share its memory, its open files and its sockets. Each thread has only its own stack and registers. <Src id="wiki-thread" />

**Virtual memory** gives each process its own address space. The OS maps those addresses onto physical RAM in fixed-size pages (usually 4 KB), and can move rarely used pages out to disk. <Src id="wiki-vm" />

These three ideas are the vocabulary for every capacity question about a single machine: how many requests can run at once, how much memory each needs, and what happens when either runs out.

## How it works

### Scheduling and context switches

The OS scheduler gives each runnable thread a slice of CPU time on one core. A thread that is waiting (for disk, network or a lock) is not runnable and costs no CPU. Switching from one thread to another, a **context switch**, means saving and loading registers and often losing CPU <Term id="cache">cache</Term> warmth; switching between processes can also mean changing the memory mapping. Each switch takes microseconds, which is negligible a few hundred times a second and painful hundreds of thousands of times a second. <Src id="wiki-ctx" />

The rule that follows: for CPU-bound work, more runnable threads than cores adds switching, not speed. For I/O-bound work, threads mostly wait, so you can run many more than you have cores.

### Processes vs threads

Threads are cheap to create and share data easily, but shared memory means races and locks: two threads incrementing the same counter without a lock can lose updates. Processes are heavier but isolated: a crash or memory corruption in one does not touch another. <Src id="wiki-process" />

New processes on Unix are created with `fork`, which copies the parent. The copy is lazy: parent and child share the same physical pages until one writes to a page, and only then is that page copied. This **copy-on-write** is why pre-forking servers can start many workers from one loaded parent without multiplying memory at first. <Src id="wiki-cow" />

Some runtimes add their own layer. **Green threads**, goroutines and virtual threads are scheduled by the language runtime onto a few OS threads, so creating a hundred thousand of them costs kilobytes each instead of an OS thread's megabyte-sized stack. <Src id="wiki-green" />

### Memory: resident size, swapping and the OOM killer

A process's virtual size counts everything it has mapped, much of which may never be touched. What matters for capacity is its **resident set size (RSS)**: the pages actually in RAM. Shared libraries and copy-on-write pages are counted in several processes' RSS at once, so summing RSS overstates the real total.

When memory runs short, the OS swaps pages to disk. Disk is thousands of times slower than RAM, so a swapping server can look "hung" while its CPU sits idle and the disk is busy. <Src id="wiki-vm" /> Many servers disable swap entirely to fail fast instead.

When memory is fully exhausted, Linux's **out-of-memory (OOM) killer** picks a process, usually the biggest, and kills it with `SIGKILL`. The process gets no chance to log anything. In containers, the same happens at the container's memory limit, not the machine's, which is why Kubernetes reports `OOMKilled`. <Src id="wiki-oom" />

### Other per-process limits

Every socket and open file uses a **<Term id="file-descriptor">file descriptor</Term>**, and each process has a cap (often 1,024 by default). A server holding 20,000 connections needs that limit raised, or new connections fail with "too many open files".

### Concurrency models

Servers handle concurrency in a few common ways:

- **Process per worker** (Gunicorn, PHP-FPM, older Apache): isolated, simple, uses more memory per concurrent request.
- **Thread per request** (classic Java servlet containers): simple blocking code, but memory and switching grow with connections.
- **Event loop** (Node.js, NGINX, Redis): one thread serves many connections that mostly wait on I/O; CPU-heavy work blocks everyone.

<ConcurrencyModelsFlow />

Real systems mix them: NGINX runs one event loop per core in separate processes, and Node.js offloads file I/O and CPU work to a thread pool.

<SocraticStep
	label="Predict the slowdown"
	prompt="A Node.js API handles 2,000 req/s comfortably. A new endpoint resizes images in-process, taking 200 ms of CPU each. Ten resize requests arrive at once. What happens to every other request?"
	options={[
		'They all wait about 2 seconds, because the single event loop is busy',
		'Nothing; Node.js runs each request on its own thread',
		'Only the resize requests slow down; the rest are unaffected'
	]}
	correct={0}
	nudge="How many threads run your JavaScript in an event loop, and what are they doing for those 200 ms?"
	devilsAdvocate={{
		prompt: 'So should you avoid event loops for any server that does computation?',
		options: [
			'No; keep the loop for I/O and move heavy work to a worker pool',
			'Yes; event loops cannot be used with any computation'
		],
		correct: 0,
		note: 'Small CPU work is fine. Heavy jobs go to worker threads, a separate service or a queue, so the loop stays free to answer requests.'
	}}
>

The event loop runs your code on one thread. Ten 200 ms jobs in a row hold it for 2 seconds, and every other request, even a cheap health check, waits behind them. That is why event-loop servers push CPU-heavy work to worker threads or another service.

</SocraticStep>

## Worked example

You are sizing a Python web app on one machine with 8 cores and 16 GB of RAM. Each request spends 20 ms on CPU and 180 ms waiting on the database, so 200 ms in total. Each worker process uses 300 MB of RSS. The target is 300 requests a second.

**How many requests are in flight?** By <Term id="littles-law">Little's law</Term>, concurrency = arrival rate × time in system = 300 req/s × 0.2 s.

<Checkpoint
	prompt="How many requests are in flight at once at 300 req/s if each takes 200 ms?"
	answer={60}
	unit="requests"
	tolerance={0}
	nudge="Multiply requests per second by seconds per request."
	explanation="300 × 0.2 = 60 requests in flight at any moment."
/>

**Is there enough CPU?** CPU demand = 300 req/s × 0.02 s = 6 core-seconds per second, so 6 of 8 cores, or 75% <Term id="utilisation">utilisation</Term>. That fits, with some headroom.

**Is there enough memory for one process per request?** 60 processes × 300 MB = 18 GB, more than the 16 GB machine. After 4 GB for the OS and page cache, 12 GB ÷ 300 MB = **40 processes** at most. One process per in-flight request does not fit.

**The fix: mix processes and threads.** Run 12 processes with 5 threads each: 60 slots. Memory is about 12 × 300 MB = 3.6 GB plus a little per thread. In Python the global interpreter lock lets only one thread per process run Python code at a time, but threads release it while waiting on the database, which is 90% of each request. Each process needs at most 5 × 20 ms = 100 ms of CPU per 200 ms cycle, so 12 processes spread across 8 cores keep up.

The lesson: count concurrency from latency, CPU from CPU time, and memory from the model you choose. The model is whichever fits all three.

## In the real world

- **PostgreSQL** uses a process per connection. Each costs several megabytes and a context switch, which is why thousands of direct connections hurt it and why <Term id="connection-pool">connection pools</Term> such as PgBouncer sit in front.
- **NGINX** runs one worker process per core, each an event loop holding thousands of connections, which is how it handles tens of thousands of idle keep-alive clients on modest RAM.
- **Go and Java virtual threads** let teams write simple blocking code per request while the runtime multiplexes it onto a few OS threads. <Src id="wiki-green" />
- **Kubernetes** sets a memory limit per container; exceeding it gets the container OOM-killed and restarted. Setting limits too tight turns normal traffic peaks into restart loops. <Src id="wiki-oom" />

## Trade-offs

- **Processes vs threads:** isolation and crash safety against memory and start-up cost.
- **More threads is not more speed.** Past the number of cores, CPU-bound threads only add switching. <Src id="wiki-ctx" />
- **Event loops scale I/O, not CPU.** Offload heavy computation to a worker pool.
- **Green threads** give cheap concurrency with blocking-style code, but one call that blocks the OS thread (some native libraries) can stall many of them.
- **Swap vs fail fast:** swap can survive a short spike but makes a server unpredictably slow; without it, the OOM killer acts at once.
- **Memory is a hard limit.** CPU overload makes things slower; memory overload makes things die.

## Interview tips

- Say whether a workload is CPU-bound or I/O-bound; it decides threads vs event loop and how many cores you need.
- When estimating capacity, use Little's law for concurrency and count memory per concurrent request, not just requests per second.
- "<Term id="stateless">Stateless</Term> app servers" means no user data lives in process memory, so any copy can serve any request.
- If a service dies silently, think OOM killer first.

**Common mistakes:**

- Setting thread pools to thousands for CPU-bound work.
- Summing RSS across forked workers and overestimating memory.
- Doing heavy CPU work on an event loop.
- Forgetting file descriptor limits when holding many connections.

## Common follow-up questions

### How many threads should a thread pool have?

<FollowUpProbe>

For CPU-bound work, about the number of cores. For I/O-bound work, more: roughly cores × (1 + wait time ÷ CPU time), so a task that waits 9 times longer than it computes can use about 10 threads per core. Then measure, because locks, memory and the downstream system's own limits usually cap it sooner.

</FollowUpProbe>

### Why does a process use more memory than the heap size I configured?

<FollowUpProbe>

The heap is only part of it. Thread stacks, the runtime itself, loaded code, native buffers, memory-mapped files and allocator fragmentation all count towards resident memory. A JVM with a 2 GB heap can easily use 2.5 GB or more, so container limits need headroom above the heap.

</FollowUpProbe>

### Why not run one huge process with thousands of threads?

<FollowUpProbe>

Each OS thread reserves stack memory and adds scheduling and switching cost, and all of them share one failure domain: a single crash or memory leak takes everything down. Several processes, each with a sensible pool, isolate failures and let you restart one without dropping all traffic.

</FollowUpProbe>

### How do you find out why a server is slow when CPU is low?

<FollowUpProbe>

Low CPU with high latency means threads are waiting. Check memory and swap activity (`vmstat`), disk wait, lock contention and exhausted pools: database connections, thread pools or file descriptors. A full pool shows up as requests queuing while every resource looks idle.

</FollowUpProbe>

## Go deeper

- [Brendan Gregg, Linux Performance](https://www.brendangregg.com/linuxperf.html): tools and methods for CPU, memory and I/O analysis.
- [The Linux Kernel documentation, Memory management](https://docs.kernel.org/admin-guide/mm/index.html): overcommit, swap and the OOM killer.
- [Dan Kegel, The C10K problem](http://www.kegel.com/c10k.html): the classic essay on event loops vs threads.
- [Wikipedia, Copy-on-write](https://en.wikipedia.org/wiki/Copy-on-write): how fork stays cheap.

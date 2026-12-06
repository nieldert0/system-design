---
slug: ci-cd-and-deployment
title: CI/CD and deployment strategies
section: devops
upgraded: true
socratic: true
readFirst:
  - docker
  - load-balancers
sources:
  - id: wiki-ci
    title: Wikipedia, Continuous integration
    url: https://en.wikipedia.org/wiki/Continuous_integration
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-cd
    title: Wikipedia, Continuous delivery
    url: https://en.wikipedia.org/wiki/Continuous_delivery
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-cdep
    title: Wikipedia, Continuous deployment
    url: https://en.wikipedia.org/wiki/Continuous_deployment
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-bg
    title: Wikipedia, Blue–green deployment
    url: https://en.wikipedia.org/wiki/Blue%E2%80%93green_deployment
    license: CC BY-SA 4.0
    use: reworded
  - id: wiki-ft
    title: Wikipedia, Feature toggle
    url: https://en.wikipedia.org/wiki/Feature_toggle
    license: CC BY-SA 4.0
    use: reworded
  - id: k8s-deploy
    title: Kubernetes Documentation, Deployments (rolling update)
    url: https://kubernetes.io/docs/concepts/workloads/controllers/deployment/
    license: CC BY 4.0
    use: reworded
  - id: fowler-canary
    title: Martin Fowler's bliki, Canary Release (Danilo Sato)
    url: https://martinfowler.com/bliki/CanaryRelease.html
    license: All rights reserved
    use: reworded
quiz:
  - prompt: What is the difference between continuous delivery and continuous deployment?
    options:
      - Delivery keeps every change releasable; deployment ships each one
      - Delivery runs the tests; deployment skips them to go faster
      - Delivery is for web apps; deployment is for mobile app stores
      - Delivery ships to staging only; deployment ships to production
    correct: 0
    explanation: Both keep the main branch releasable. With continuous deployment, every passing change reaches production automatically; with delivery, a person decides when.
  - prompt: Why build one artifact and promote it through staging to production?
    options:
      - It makes the build step run much faster each time
      - What you tested is exactly what you ship
      - Staging and production then need no configuration
      - It lets each environment pick its own dependencies
    correct: 1
    explanation: Rebuilding per environment can pull different dependencies or flags, so production would run something nobody tested.
  - prompt: How does blue-green deployment roll back?
    options:
      - By rebuilding the old version from source control
      - By replacing new instances with old ones one at a time
      - By switching the router back to the old environment
      - By turning off the feature flag for the new code path
    correct: 2
    explanation: The old environment is still running, so rollback is one router change.
  - prompt: What does a canary release do first?
    options:
      - Sends all traffic to the new version during quiet hours
      - Runs the new version in staging with synthetic traffic
      - Replaces every instance at once and watches for errors
      - Sends a small share of real traffic to the new version
    correct: 3
    explanation: A small slice of users meets the new version while metrics are compared with the old one, then the share grows step by step.
  - prompt: You need to rename a column during a rolling deploy. What is the safe approach?
    options:
      - Rename it in the same deploy as the code change
      - Add the new column, migrate, and drop the old one later
      - Stop all traffic, rename it, then deploy the new code
      - Keep the old name forever, since renames are never safe
    correct: 1
    explanation: Old and new code run together during the rollout, so the schema must work with both. This is the expand-and-contract pattern.
  - prompt: What do feature flags let you separate?
    options:
      - Deploying code from releasing it to users
      - Building the code from running its tests
      - Staging traffic from production traffic
      - Front-end changes from back-end changes
    correct: 0
    explanation: Code ships switched off and is turned on later, for some or all users, without another deploy.
---

<script>
	import Src from '#lib/components/Src.svelte';
	import Term from '#lib/components/Term.svelte';
	import SocraticStep from '#lib/components/SocraticStep.svelte';
	import Checkpoint from '#lib/components/Checkpoint.svelte';
	import FollowUpProbe from '#lib/components/FollowUpProbe.svelte';
	import CiCdFlow from '#lib/diagrams/CiCdFlow.svelte';
	import CanaryFlow from '#lib/diagrams/CanaryFlow.svelte';
</script>

Shipping often and safely depends on two things: an automated pipeline, and a way to release that limits the damage of a bad change. Most production outages start with a change, so how you deploy matters as much as what you deploy.

## What it is

**<Term id="ci-cd">CI/CD</Term>** is the practice of automating how code gets from a commit to production.

- **Continuous integration (CI):** developers merge small changes into the main branch often, and each merge is automatically built and tested. <Src id="wiki-ci" />
- **Continuous delivery:** every change that passes the pipeline is kept in a releasable state; a person decides when to release. <Src id="wiki-cd" />
- **Continuous deployment:** every passing change goes to production automatically. <Src id="wiki-cdep" />

A **deployment strategy** decides how the new version replaces the old one in production, and how much of your traffic a bad version can hurt before you notice.

Small, frequent changes are the point. A deploy with three commits is easy to review, test and roll back; a deploy with three hundred is hard to debug when it fails.

## How it works

### The pipeline

A commit to the main branch triggers the pipeline. It runs the tests, builds one versioned artifact (often a container image), and deploys that same artifact to staging and then production. Any failed stage stops the pipeline. <Src id="wiki-ci" /> <Src id="wiki-cd" />

<CiCdFlow />

**Build once, promote many times.** The image that passed tests in staging is the exact image that reaches production, identified by its digest. Environment differences live in configuration, not in the build. Rebuilding per environment risks shipping something nobody tested.

### What the pipeline checks

A pipeline is only as safe as its checks, and only as useful as it is fast. Order them so cheap failures come first:

1. **Seconds:** compile, lint and type checks.
2. **A few minutes:** unit tests, which should be the bulk of the suite because they are fast and pinpoint failures.
3. **Several minutes:** integration tests against real dependencies such as a database in a container, plus dependency and image security scans.
4. **After deploy to staging:** a short set of end-to-end smoke tests through the real entry points.

Keep the path to merge short, ideally under about ten minutes. When the pipeline takes an hour, people batch changes to avoid waiting for it, which brings back the big risky releases CI was meant to remove.

**Flaky tests** are a pipeline problem, not just a test problem. A test that fails one run in twenty teaches people to press retry without reading the failure, and then real failures get retried away too. Quarantine flaky tests and fix them, rather than letting them block or be ignored.

### Deployment strategies

- **Recreate:** stop the old version, start the new one. Simple, but causes downtime. <Src id="k8s-deploy" />
- **Rolling update:** replace instances a few at a time, so the service stays up. It is the default for Kubernetes Deployments, which by default allow 25% extra instances (surge) and 25% unavailable during the rollout. <Src id="k8s-deploy" />
- **<Term id="blue-green">Blue-green</Term>:** run two identical environments. Blue serves traffic; deploy to green, test it, then switch the router to green. Rolling back means switching back to blue. <Src id="wiki-bg" />
- **<Term id="canary-release">Canary</Term>:** send a small share of traffic to the new version, watch its error rate and latency, then widen the share step by step until it takes all traffic, or roll back. <Src id="fowler-canary" />

<CanaryFlow />

A good canary compares the new version with the old one over the same period, not against a fixed number. If errors rise everywhere because a dependency is down, that is not the canary's fault; if they rise only on the canary, it is. Automated canary analysis makes this comparison and rolls back without waiting for a person.

### Feature flags

**Feature flags** let you deploy code switched off and turn it on later, for some or all users, without another deploy. <Src id="wiki-ft" /> That separates two risks: deploying (is the new binary healthy?) and releasing (is the new feature correct?). A flag can also act as a kill switch: if the feature misbehaves, turn it off in seconds instead of rolling back the whole service.

### Database changes

During a rolling or canary deploy, old and new code run at the same time against one database, so schema changes must work with both.

<SocraticStep
	label="Plan the migration"
	prompt="You want to rename `users.fullname` to `users.display_name`. The deploy is a rolling update across 30 instances that takes 15 minutes. If one release renames the column and switches the code together, what happens during those 15 minutes?"
	options={[
		'Old instances still query fullname and start failing',
		'Nothing; the database renames columns atomically',
		'New instances fail until the old ones have stopped'
	]}
	correct={0}
	nudge="For 15 minutes, which column name does each of the two versions expect?"
	devilsAdvocate={{
		prompt: 'Why not just run the migration after every instance runs the new code?',
		options: [
			'New code then fails until the rename runs',
			'That order is always safe for any schema change'
		],
		correct: 0,
		note: 'Either order breaks one version. Only a schema that serves both, for the whole overlap, is safe.'
	}}
>

The rename is atomic, but the fleet is not. Use **expand and contract** across several releases:

1. **Expand:** add `display_name`, and have the code write to both columns.
2. **Migrate:** backfill `display_name` from `fullname` for old rows.
3. **Switch:** read from `display_name` only.
4. **Contract:** in a later release, once no running code uses it, drop `fullname`.

Each step works with both the version before it and the version after it, so any step can be rolled back.

</SocraticStep>

## Worked example

Your checkout service handles **10,000 req/s** with a normal error rate of **0.2%**. A new version has a bug that makes **1%** of requests fail. It takes **10 minutes** to notice and roll back.

Compare how much damage each strategy does in those 10 minutes (600 seconds).

**Everything at once** (recreate or a fast blue-green switch): 10,000 × 600 × 1% = **60,000 failed requests**.

**Canary at 5%**: only 500 req/s reach the new version.

<Checkpoint
	prompt="How many requests fail on the canary during those 10 minutes at its 1% error rate?"
	answer={3000}
	unit="requests"
	tolerance={0.05}
	nudge="500 req/s × 600 s gives the canary's requests. Multiply by 1%."
	explanation="500 × 600 = 300,000 requests, and 1% of those is 3,000 failures: one twentieth of the all-at-once damage."
/>

The canary also makes the bug easier to see. Its 1% error rate sits next to the old version's 0.2% under the same traffic, a fivefold difference that automated analysis can flag within minutes. With no baseline, a fleet-wide 1% might be mistaken for a bad day.

Two cautions. A 5% canary needs enough traffic to be statistically meaningful: at 500 req/s it gets plenty, but a service with 2 req/s would need hours. And a canary only catches problems that show up in metrics; a bug that silently writes wrong data needs tests and data checks, not just error rates.

## In the real world

- **DORA metrics** measure delivery performance with four numbers: deployment frequency, lead time for changes, change failure rate and time to restore service. Teams that deploy small changes often tend to have lower failure rates, not higher.
- **Large web companies** deploy many times a day behind canaries and feature flags; new features often roll out to employees first, then a percentage of users.
- **Kubernetes** gives rolling updates out of the box with readiness probes gating each step; tools such as Argo Rollouts and Flagger add canary steps and automated metric analysis on top. <Src id="k8s-deploy" />
- **Rollback is not always possible.** Once a release has migrated data or sent emails, going back may need a fix forward instead, which is why schema and data changes are split into small reversible steps.

## Trade-offs

| Strategy   | Downtime | Rollback                     | Extra cost                    | Risk exposure           |
| ---------- | -------- | ---------------------------- | ----------------------------- | ----------------------- |
| Recreate   | Yes      | Redeploy old                 | None                          | Everyone at once        |
| Rolling    | No       | Roll forward or back, slowly | Little                        | Grows as it rolls       |
| Blue-green | No       | Instant switch               | Double capacity during deploy | Everyone at switch time |
| Canary     | No       | Fast, for a few users        | Little; needs good metrics    | Small slice first       |

- **Canaries need good monitoring** and automated checks, or a bad version just spreads slowly. <Src id="fowler-canary" />
- **Feature flags add code paths** that must be cleaned up later, or old flags pile up as hidden configuration. <Src id="wiki-ft" />
- **Continuous deployment** needs strong automated tests and fast rollback; without them, manual release gates are safer.
- **Speed vs safety in the rollout**: more canary steps and longer bake times catch more, but each deploy takes longer and changes queue up behind it.

## Interview tips

- Mention a CI/CD pipeline that builds one image and promotes it through environments.
- Pick canary or blue-green for risky changes and say how you roll back.
- Bring up backward-compatible schema changes when old and new code overlap.
- Separate deploy from release with feature flags for risky features.

**Common mistakes:**

- Rebuilding the artifact for each environment.
- Renaming or dropping columns in the same release as the code change.
- Calling a canary safe without saying which metrics decide promotion.
- Assuming every release can be rolled back.

## Common follow-up questions

### Blue-green or canary for a payments service?

<FollowUpProbe>

Usually canary, often combined with blue-green infrastructure. Blue-green gives instant rollback but exposes every user at the switch. A canary exposes a small slice first and compares it with the old version under identical traffic. For payments, add business metrics (successful charges per minute) to the canary checks, not just HTTP errors.

</FollowUpProbe>

### How do you roll back when the release included a data migration?

<FollowUpProbe>

Design so you rarely have to. With expand and contract, the old code still works on the expanded schema, so you can roll the code back and leave the extra column in place. Destructive steps (dropping a column) happen only in a later release, after the new code has proven itself.

</FollowUpProbe>

### What should the CI pipeline check before merging?

<FollowUpProbe>

Fast checks first: build, unit tests, linting and type checks, then integration tests and security scans of dependencies and images. Keep the main path under about ten minutes so people merge small changes often; run slow suites in parallel or after merge with automatic revert on failure.

</FollowUpProbe>

## Go deeper

- [Martin Fowler's bliki, Canary Release](https://martinfowler.com/bliki/CanaryRelease.html): how canaries limit exposure.
- [Kubernetes Documentation, Deployments](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/): rolling updates, surge and unavailability settings.
- [Martin Fowler's bliki, Parallel Change](https://martinfowler.com/bliki/ParallelChange.html): the expand-and-contract pattern for safe changes.
- [DORA, Four keys](https://dora.dev/guides/dora-metrics-four-keys/): measuring delivery performance.

# 2. Socratic mastery pedagogy and colocated tutor banks

Status: accepted

## Context

Modules started as long-form reference articles (`## What it is`, `## How it works`, `## Trade-offs`, `## Interview tips`, plus optional depth sections) with a single 5–8 question multiple-choice quiz at the bottom. That format works well for quick lookup, but has structural weaknesses for genuine interview mastery:

- Passing 80% immediately after reading measures short-term recognition rather than independent recall.
- Progress is a single module-level high-water mark that never decays, hiding subskill blind spots.
- Clicking a wrong option immediately reveals the correct answer and explanation instead of probing the underlying misconception.
- Worked examples, capacity estimates, walkthrough diagrams, and follow-up questions present answers passively.

At the same time, the site is free, static (`adapter-static` on Cloudflare Workers static assets), and zero-account. Pedagogy improvements must work completely offline/static without requiring logins or paid API keys.

## Decision

1. **Dual mode per module (`Reference` | `Tutor`).** First-time visitors default to `Reference` (preserving SEO and fast lookup) with an explicit intent prompt to enter `Tutor` mode. Once a learner switches modes, the preference is remembered across modules.
2. **Colocated `<slug>.tutor.yaml` sidecar files**, gated by `socratic: true` in module frontmatter. Keeping structured Socratic trees out of `.md` frontmatter keeps prose readable and allows incremental rollout alongside the `upgraded: true` depth backfill.
3. **Subskill maps (Levels 0–5) with strict earning rules.** Each Socratic module decomposes into 4–10 concrete subskills. Diagnostic placement (3–5 escalating probes, zero teaching) caps initial placement at Level 3. Level 4 (independent) requires ≥ 2 independent unassisted checks on distinct angles including ≥ 1 unprompted, delayed recall: a spaced review, or an answer at least an hour after the subskill was last checked. Level 5 (full mastery) additionally requires defending against a Devil's Advocate edge-case challenge and passing a Teach-it rubric check.
4. **Branching misconception probing.** Wrong answers never reveal the solution on attempt 1; they present a targeted narrowing counter-question specific to the misconception. Only after 2 misses (or clicking "Just tell me") is a short micro-explanation shown, and an angle-shifted re-test is scheduled.
5. **Spaced interleaved review with demotion.** Earlier subskills are periodically re-tested without warning; failing a review lowers the subskill level by 1, spends the evidence that earned the old level (independent checks, angles, recalls), and returns it to focus. A second try at the same review question does not demote again.
6. **Portable state (`save state` / `resume from:`).** Mastery state serializes to a compact text block that restores progress across browsers and doubles as a direct handoff prompt for an LLM running the `socratic-tutor` skill.

## Consequences

- `scripts/check-content.ts` validates every `<slug>.tutor.yaml`, including that each `sectionAnchor` names a heading in the module.
- Tutor mode is offered wherever a module has a tutor bank; modules without one keep rendering their `Quiz.svelte` component.
- Mastery lives under its own storage key, `sdn-mastery`, beside the v1 quiz progress in `sdn-progress`, which is left untouched, so existing quiz history is kept without a migration.

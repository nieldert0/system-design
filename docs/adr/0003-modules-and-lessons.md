# 3. Learners see modules and lessons

Status: accepted

## Context

The outline groups pages into sections (Linux & the OS, Caching, ...), but the site showed only the pages. Learners wanted to work through a group as a unit: enter it, see its parts and progress, finish it, move on to the next one.

## Decision

- On screen, an outline **section** is a **module** and each of its pages is a **lesson**. Code, file names, frontmatter (`section:`), storage keys and URLs keep their names (`OutlineSection`, `OutlineModule`, `/modules/<slug>`), so links and saved progress don't move.
- Each module has a landing page at `/modules/<section-slug>`, beside its lessons at `/modules/<lesson-slug>`. A param matcher (`src/params.ts`) picks the module route, so a section slug must never equal a lesson slug.
- Each section carries a one-sentence `summary` for its landing page.
- Order is suggested, never locked. A lesson counts as done when the learner reads it to the end in reference mode, passes its quiz, or masters it in tutor mode. Reading must count: most lessons have a tutor bank and no quiz, and tutor mastery takes more than one sitting. Start/Continue points at the module's first lesson not done. Lookup and search visitors can open any lesson.
- Read lessons are stored in `sdn-progress` beside quiz scores. The sidebar and module page show read as a quiet tick and passed or mastered as a green one.
- A module's first lesson steps back to the module's page, and its last lesson on to the next module's page.

## Consequences

- `scripts/check-content.ts` fails the build when a section slug matches a lesson slug or a section has no summary.
- The word "section" now has two meanings in code: `OutlineSection` (a module, on screen) and a `##` heading inside a lesson (ADR 0001's "section", and the "Sections" group in search). In code and ADRs, "module" still means a lesson page.
- Prose says "this lesson" for the page.

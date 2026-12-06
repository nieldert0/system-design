# Design system: the judgment calls

Tokens live in `src/routes/layout.css`. `pnpm build` runs `scripts/check-design.ts`, which enforces token-only values, diagram styling, box radius, diagram width and reduced motion. This page covers only what a check can't. Visual reference: [Sysdes · Design system](https://doop.design/c/9VyRNwPNey).

**Surfaces.** Pick the surface first: on the page (`bg-background`), raised (`bg-raised shadow-card`), or a well (`bg-ink-3`, no shadow). Surfaces are separated by shadow; borders are for lists and tables only.

**Ink.** Content is `text-ink-12`, secondary text `text-ink-11`, quiet icons and placeholders ink-9/10, borders ink-6/8, wells and hovers ink-3/5. Hierarchy comes from size and ink step, not bold: use `font-medium` sparingly. Colour other than ink means right (green) or wrong (red), nothing else.

**Type sizes.** `text-3xl` page title (`tracking-tight`), `text-xl` section and card titles, `text-base` lead paragraphs and quiz prompts, `text-sm` the UI default, `text-xs` meta (counts, source lines), `text-2xs` keyboard hints only. Geist Mono with `tabular-nums` for numbers that line up.

**Buttons.** Primary (`bg-primary`) is the one filled action; everything else is `bg-raised shadow-button`. Use `ui/button` where it fits.

**Spacing rhythm.** `gap-1/2` inside controls, `gap-3/4` between card items; `p-4` cards; `mt-6/8` between blocks, `mt-12` between page sections, figures in `my-8`. Controls `h-8` (toolbar) or `h-9` (primary), `max-md:h-11` for 44px touch targets.

**Motion.** `ease-out` and `duration-150` for UI feedback; `ease-move` at 550–900ms for diagram objects that travel, so the eye can follow.

**Diagrams.** `d-box-strong` with `d-on-strong` marks the one node that matters; `d-wait` marks a miss or blocked step. Keep boxes on a 10-unit grid. Use a walkthrough for a flow of 3+ steps, a static diagram for structure, nothing for advice or arithmetic; place it right after the paragraph it animates.

Check new UI in both themes and at 375px wide.

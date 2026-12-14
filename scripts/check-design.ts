// Build-time design check: the design-system rules that a regex can hold. Judgment calls live in docs/design-system.md.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const MAX_VIEWBOX_WIDTH = 840;
export const DIAGRAM_RX = '6';
// Green means right/passed, red means wrong/failed. Only these files may use them.
export const SEMANTIC_COLOUR_FILES = [
  'src/lib/components/DrillSession.svelte',
  'src/lib/components/LessonStatus.svelte',
  'src/lib/components/Quiz.svelte',
  'src/lib/components/SkillMap.svelte',
  'src/lib/components/SocraticSession.svelte',
  'src/lib/components/SocraticStep.svelte',
  'src/lib/components/Checkpoint.svelte',
  'src/lib/components/FlowWalkthrough.svelte',
  'src/lib/components/StateTransferDialog.svelte',
  'src/routes/+layout.svelte',
  'src/routes/+page.svelte',
  'src/routes/chapters/[id]/+page.svelte',
  'src/routes/tracks/[id]/+page.svelte',
  'src/routes/deep-dives/[id]/+page.svelte',
  'src/routes/review/+page.svelte',
  'src/routes/modules/[slug]/+page.svelte',
  'src/routes/layout.css',
];
const VENDOR = 'src/lib/components/ui/';
const WRAPPERS = /\b(Diagram|Walkthrough|FlowWalkthrough)\.svelte/;

type File = { path: string; src: string };

// Utilities that should name a token: an arbitrary value here bypasses the design system.
const ARBITRARY =
  /\b(text|bg|shadow|ease|rounded|border|font|leading|tracking|fill|stroke)-\[[^\]]+\]/g;
const HEX = /#[0-9a-fA-F]{3,8}\b/g;

export function checkComponent({ path, src }: File): string[] {
  if (path.startsWith(VENDOR)) return [];
  const errors: string[] = [];
  for (const [m] of src.matchAll(ARBITRARY))
    errors.push(
      `${path}: arbitrary value "${m}"; use a token utility or add a token to layout.css`
    );
  const markup = src.replace(/<script[\s\S]*?<\/script>/g, '');
  for (const [m] of markup.matchAll(HEX))
    errors.push(`${path}: raw colour "${m}"; use a token`);
  if (!SEMANTIC_COLOUR_FILES.includes(path) && /\b(green|red)-\d+\b/.test(src))
    errors.push(
      `${path}: green/red mean right/wrong only; add the file to SEMANTIC_COLOUR_FILES if that is the meaning here`
    );
  // A button is raised (bg-raised shadow-button) or primary, never a well: wells read as holes in dark mode.
  for (const m of src.matchAll(/<button\b/g)) {
    const tag = src
      .slice(m.index, m.index + 800)
      .replace(/=>/g, '')
      .split('>')[0];
    const well = tag.match(/(?<![\w:-])bg-ink-[3-5]\b/);
    const listRow = /hover:bg-ink-\d/.test(tag); // rows (sidebar, skill map) mark selection with a well
    if (well && !listRow)
      errors.push(
        `${path}: button uses well colour "${well[0]}"; use bg-raised shadow-button`
      );
  }
  return errors;
}

export function checkDiagram({ path, src }: File): string[] {
  const errors: string[] = [];
  if (!WRAPPERS.test(src))
    errors.push(
      `${path}: wrap the diagram in Diagram, Walkthrough or FlowWalkthrough`
    );
  for (const [, attr] of src.matchAll(/\s(fill|stroke|font-size)=/g))
    errors.push(`${path}: inline ${attr}; style with the d-* classes`);
  for (const [, prop] of src.matchAll(
    /\sstyle="[^"]*\b(fill|stroke|font-size|color)\s*:/g
  ))
    errors.push(
      `${path}: inline ${prop} in style; style with the d-* classes (style is for motion only)`
    );
  for (const [, rx] of src.matchAll(/<rect\b[^>]*\srx="([^"]*)"/g))
    if (rx !== DIAGRAM_RX)
      errors.push(`${path}: rect rx="${rx}"; boxes use rx="${DIAGRAM_RX}"`);
  for (const [, w] of src.matchAll(/viewBox="\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)/g))
    if (Number(w) > MAX_VIEWBOX_WIDTH)
      errors.push(
        `${path}: viewBox ${w} wide; keep it at most ${MAX_VIEWBOX_WIDTH} so labels stay readable`
      );
  return errors;
}

// One global switch instead of a motion-reduce: class on every transition.
export function checkReducedMotion(css: string): string[] {
  const block =
    css.match(
      /@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/g
    ) ?? [];
  const global = block.some(
    (b) =>
      /\*/.test(b) &&
      /transition-duration/.test(b) &&
      /animation-duration/.test(b)
  );
  return global
    ? []
    : [
        'src/routes/layout.css: missing the global prefers-reduced-motion rule for transitions and animations',
      ];
}

function walk(dir: string, ext: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p, ext) : ext.test(p) ? [p] : [];
  });
}
const read = (path: string): File => ({
  path,
  src: readFileSync(path, 'utf8'),
});

if (import.meta.main) {
  const errors = [
    ...walk('src', /\.svelte$/)
      .map(read)
      .flatMap(checkComponent),
    ...walk('src/lib/diagrams', /\.svelte$/)
      .map(read)
      .flatMap(checkDiagram),
    ...checkReducedMotion(readFileSync('src/routes/layout.css', 'utf8')),
  ];
  if (errors.length) {
    console.error(`Design check failed:\n  ${errors.join('\n  ')}`);
    process.exit(1);
  }
  console.log('Design check passed');
}

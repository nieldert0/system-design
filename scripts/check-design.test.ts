import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkComponent,
  checkDiagram,
  checkReducedMotion,
  MAX_VIEWBOX_WIDTH,
} from './check-design.ts';

const c = (src: string, path = 'src/lib/components/X.svelte') =>
  checkComponent({ path, src });
const d = (body: string) =>
  checkDiagram({
    path: 'src/lib/diagrams/X.svelte',
    src: `<script>import Diagram from '$lib/components/Diagram.svelte';</script>${body}`,
  });

test('token utilities pass', () =>
  assert.deepEqual(
    c(
      '<div class="bg-raised text-ink-11 shadow-card active:scale-[.97] transition-[color]"></div>'
    ),
    []
  ));
test('arbitrary value fails', () =>
  assert.match(c('<p class="text-[13px]"></p>').join(), /arbitrary/));
test('raw hex fails', () =>
  assert.match(c('<p class="x" data-c="#ff0000"></p>').join(), /raw colour/));
test('vendored shadcn ui is exempt', () =>
  assert.deepEqual(
    c('<p class="text-[13px]"></p>', 'src/lib/components/ui/b.svelte'),
    []
  ));
test('green outside allowed files fails', () =>
  assert.match(c('<p class="text-green-11"></p>').join(), /right\/wrong/));
test('green in Quiz passes', () =>
  assert.deepEqual(
    c('<p class="text-green-11"></p>', 'src/lib/components/Quiz.svelte'),
    []
  ));

test('a clean diagram passes', () =>
  assert.deepEqual(
    d('<svg viewBox="0 0 600 200"><rect class="d-box" rx="6" /></svg>'),
    []
  ));
test('diagram without a wrapper fails', () =>
  assert.match(checkDiagram({ path: 'x', src: '<svg></svg>' }).join(), /wrap/));
test('inline fill fails', () =>
  assert.match(d('<rect fill="red" rx="6" />').join(), /fill/));
test('inline colour in style fails, motion style passes', () => {
  assert.match(d('<g style="stroke: red"></g>').join(), /stroke/);
  assert.deepEqual(
    d('<g style="opacity: 1; transform: translate(1px, 2px)"></g>'),
    []
  );
});
test('wrong rx fails', () =>
  assert.match(d('<rect class="d-box" rx="8" />').join(), /rx="8"/));
test('too-wide viewBox fails', () =>
  assert.match(
    d(`<svg viewBox="0 0 ${MAX_VIEWBOX_WIDTH + 10} 200"></svg>`).join(),
    /viewBox/
  ));

test('global reduced-motion rule is required', () => {
  assert.match(checkReducedMotion('').join(), /reduced-motion/);
  const css =
    '@media (prefers-reduced-motion: reduce) {\n\t*, ::before { transition-duration: 0.01ms; animation-duration: 0.01ms; }\n}';
  assert.deepEqual(checkReducedMotion(css), []);
});

test('a button styled as a well fails; hover wells pass', () => {
  assert.match(
    c('<button class="rounded-md bg-ink-3 px-3">x</button>').join(),
    /well colour/
  );
  assert.match(
    c(
      `<button onclick={() => go()} class={['px-3', !done && 'bg-ink-4 text-ink-12']}>x</button>`
    ).join(),
    /well colour/
  );
  assert.deepEqual(
    c(
      '<button class="bg-raised shadow-button hover:bg-ink-3 aria-[current=page]:bg-ink-4">x</button>'
    ),
    []
  );
  assert.deepEqual(
    c(
      `<button class={['px-2 hover:bg-ink-3', focused && 'bg-ink-3']}>x</button>`
    ),
    []
  );
});

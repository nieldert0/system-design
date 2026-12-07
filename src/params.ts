// Route param matchers (SvelteKit 3: Standard Schema validators, one file).
import type { ParamMatcher } from '@sveltejs/kit/params';
import { findSection } from './lib/outline.ts';

// /modules/<slug> is a module landing page when the slug names an outline section,
// otherwise a lesson. The content check keeps the two sets of slugs apart (docs/adr/0003).
const section: ParamMatcher<string> = {
  '~standard': {
    version: 1,
    vendor: 'system-design',
    validate: (value) =>
      typeof value === 'string' && findSection(value)
        ? { value }
        : { issues: [{ message: 'not a module' }] },
  },
};

export const params = { section };

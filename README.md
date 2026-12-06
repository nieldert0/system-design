# System Design Notes

A free, static learning site for system design interview topics. SvelteKit (adapter-static), Tailwind, shadcn-svelte, mdsvex.

## Develop

Node 24+ (see `.node-version`) and pnpm.

```sh
pnpm install
pnpm dev            # local site
pnpm test           # checker tests
pnpm check          # typecheck
pnpm build          # content check, then prerender to ./build
```

## Content

`src/lib/outline.ts` lists every section and module; each written module is `src/content/modules/<slug>.md`. `pnpm build` runs the content and design checks first, and their errors say what to fix.

## Deploy (Cloudflare Workers static assets)

One-time setup by the maintainer:

1. Cloudflare dashboard → **Workers & Pages** → **Create** → **Import a repository**, and pick this GitHub repo.
2. Build settings:
   - Build command: `pnpm build`
   - Deploy command: `npx wrangler deploy` (reads `wrangler.jsonc`, which serves `./build`)
   - Root directory: `/`
3. Under **Variables**, set `NODE_VERSION` to `24` if the build image doesn't pick up `.node-version`.
4. Save and deploy. Every push to `main` now builds and deploys automatically.

Content is CC BY-SA 4.0. Passages from other sources are credited where they appear.

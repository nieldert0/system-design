// Lists answer-length tells per module, worst first. Pass a slug to see each question.
//   pnpm report:answers            → count per module
//   pnpm report:answers dns        → every flagged question in dns
import { lengthTells } from './answer-quality.ts';
import { readModules, readTutorBanks } from './check-content.ts';

const only = process.argv[2];
const banks = readTutorBanks();
const rows = readModules()
  .filter((m) => !only || m.slug === only)
  .map((m) => ({
    slug: m.slug,
    tells: [
      ...lengthTells(m.file, { quiz: m.metadata.quiz }),
      ...(banks[m.slug]
        ? lengthTells(`${m.slug}.tutor.yaml`, banks[m.slug])
        : []),
    ],
  }))
  .sort((a, b) => b.tells.length - a.tells.length);

for (const { slug, tells } of rows) {
  console.log(`${String(tells.length).padStart(4)}  ${slug}`);
  if (only) for (const t of tells) console.log(`      ${t.ratio}×  ${t.where}`);
}
console.log(
  `${rows.reduce((n, r) => n + r.tells.length, 0)} questions flagged`
);

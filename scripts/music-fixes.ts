/**
 * Создаёт src/music/fixes.ts: для каждого упражнения, чей первый вариант повторяет уже существующее,
 * находит номер попытки генератора, дающий новое. Запуск: см. README («Каталог упражнений»).
 */
import { writeFileSync } from 'node:fs';
import { INSTRUMENTS, SECTIONS, generate, metaOf, totalOf } from '../src/music/catalog';
import { sig, checkBars } from '../src/music/build';

const out: Record<string, Record<number, number>> = {};
let failed = 0;
for (const { id } of INSTRUMENTS) {
  if (!SECTIONS[id].length) continue;
  const seen = new Set<string>();
  const fix: Record<number, number> = {};
  const hard: Record<string, number> = {};
  for (let n = 1; n <= totalOf(id); n++) {
    let ok = false;
    for (let a = 0; a < 80 && !ok; a++) {
      try {
        const p = generate(id, n, a);
        if (checkBars(p.score)) continue;
        const s = sig(p.score);
        if (!seen.has(s)) {
          seen.add(s);
          if (a > 0) fix[n] = a;
          ok = true;
        }
      } catch {
        /* пробуем следующую попытку */
      }
    }
    if (!ok) {
      failed++;
      const k = SECTIONS[id][metaOf(id, n).section].key + ' L' + metaOf(id, n).level;
      hard[k] = (hard[k] ?? 0) + 1;
    }
  }
  out[id] = fix;
  console.log(`${id}: замен ${Object.keys(fix).length}, не удалось ${Object.values(hard).reduce((a, b) => a + b, 0)}`, Object.keys(hard).length ? JSON.stringify(hard) : '');
}
const body = INSTRUMENTS.map(({ id }) => {
  const f = out[id] ?? {};
  const flat = Object.entries(f).flatMap(([n, a]) => [Number(n), a]);
  return `  ${id}: pairs([${flat.join(',')}]),`;
}).join('\n');
writeFileSync(
  new URL('../src/music/fixes.ts', import.meta.url),
  `import type { InstId } from './core';

/**
 * Номер упражнения → номер попытки генератора. Нужна, когда первый вариант повторял уже существующее упражнение.
 * Файл создаёт scripts/music-fixes.ts: не правьте его вручную.
 */
function pairs(a: number[]): Record<number, number> {
  const o: Record<number, number> = {};
  for (let i = 0; i < a.length; i += 2) o[a[i]] = a[i + 1];
  return o;
}

export const FIXES: Record<InstId, Record<number, number>> = {
${body}
};
`,
);
console.log(failed ? `НЕ УДАЛОСЬ ${failed}` : 'все упражнения различны');
process.exit(failed ? 1 : 0);

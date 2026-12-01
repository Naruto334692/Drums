// Проверка каталога: node scripts/music-check.js [gt|eg|bs|sy] [шаг]. Сборка: npx esbuild scripts/music-check.ts --bundle --platform=node --format=cjs --outfile=/tmp/music-check.js
import { SECTIONS, getPiece, metaOf, totalOf } from '../src/music/catalog';
import { checkBars, sig } from '../src/music/build';
import { midiOf } from '../src/music/core';
import { TUNING_BASS, TUNING_GUITAR } from '../src/music/fretboard';
const only = process.argv[2] as any;
const step = Number(process.argv[3] ?? 1);
for (const inst of ['gt', 'eg', 'bs', 'sy'] as const) {
  if (only && only !== inst) continue;
  const tun = inst === 'bs' ? TUNING_BASS : TUNING_GUITAR;
  const secs = SECTIONS[inst];
  if (!secs.length) continue;
  const seen = new Map<string, number>();
  const stat: Record<string, { n: number; dup: number; err: number; maxNotes: number; ms: number }> = {};
  const errs: string[] = [];
  const total = totalOf(inst);
  const t0 = Date.now();
  for (let n = 1; n <= total; n += step) {
    const m = metaOf(inst, n);
    const key = secs[m.section].key;
    const st = (stat[key] ??= { n: 0, dup: 0, err: 0, maxNotes: 0, ms: 0 });
    const a = Date.now();
    let p;
    try { p = getPiece(inst, n); } catch (e: any) { st.err++; if (errs.length < 15) errs.push(`${inst} №${n} ${key} L${m.level}: THROW ${e.message}`); continue; }
    st.ms += Date.now() - a;
    st.n++;
    const sc = p!.score;
    const bad: string[] = [];
    const c = checkBars(sc); if (c) bad.push(c);
    for (const e of sc.evs) {
      if (inst !== 'sy' && e.n.length > 6) bad.push('>6 нот');
      if (inst === 'bs' && e.n.length > 1) bad.push('аккорд на басе');
      const strs = new Set<number>();
      for (const x of e.n) {
        if (midiOf(x) !== x.m) bad.push(`написание ${x.l}${x.a}${x.o} != ${x.m}`);
        if (x.s !== undefined) {
          if (tun[x.s] + x.f! !== x.m) bad.push(`табулатура s${x.s} f${x.f} != ${x.m}`);
          if (x.f! < 0 || x.f! > 21) bad.push(`лад ${x.f}`);
          if (strs.has(x.s)) bad.push('две ноты на струне'); strs.add(x.s);
        } else if (inst !== 'sy') bad.push('нет струны');
      }
      st.maxNotes = Math.max(st.maxNotes, e.n.length);
    }
    if (bad.length) { st.err++; if (errs.length < 15) errs.push(`${inst} №${n} ${key} L${m.level}: ${[...new Set(bad)].slice(0, 3).join('; ')}`); }
    const s = sig(sc);
    if (seen.has(s)) { st.dup++; if (errs.length < 15) errs.push(`${inst} №${n} ${key}: повтор №${seen.get(s)}`); } else seen.set(s, n);
  }
  console.log(`== ${inst}: ${((Date.now() - t0) / 1000).toFixed(1)} с`);
  for (const [k, v] of Object.entries(stat)) console.log(`  ${k.padEnd(8)} n=${v.n} ошибок=${v.err} повторов=${v.dup} макс.нот=${v.maxNotes} ${(v.ms / Math.max(1, v.n)).toFixed(2)} мс/шт`);
  console.log(errs.join('\n'));
}

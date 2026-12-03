import {
  INSTRUMENTS,
  PIECES_PER_INST,
  previewOf,
  rangeOf,
  SECTIONS,
  totalOf,
} from '../src/music/catalog';

const starts = performance.now();
let visited = 0;

for (const instrument of INSTRUMENTS) {
  const inst = instrument.id;
  const total = totalOf(inst);
  if (total !== PIECES_PER_INST) throw new Error(`Unexpected catalog size for ${inst}: ${total}`);

  for (const n of [1, 2, Math.floor(total / 2), total - 1, total]) {
    const preview = previewOf(inst, n);
    if (!preview) throw new Error(`Missing preview for ${inst} #${n}`);
    if (!preview.sectionLabel || preview.level < 1 || preview.level > 5) {
      throw new Error(`Invalid preview for ${inst} #${n}`);
    }
  }

  for (let section = 0; section < SECTIONS[inst].length; section++) {
    const [first, last] = rangeOf(inst, section, 0);
    const a = previewOf(inst, first);
    const b = previewOf(inst, last);
    if (!a || !b || a.sectionLabel !== SECTIONS[inst][section].label || b.sectionLabel !== a.sectionLabel) {
      throw new Error(`Section boundaries mismatch for ${inst}, section ${section}`);
    }
  }

  for (let n = 1; n <= total; n++) {
    const preview = previewOf(inst, n);
    if (!preview) throw new Error(`Missing catalogue row preview for ${inst} #${n}`);
    visited++;
  }
}

if (previewOf('gt', 0) !== undefined || previewOf('gt', PIECES_PER_INST + 1) !== undefined) {
  throw new Error('Out-of-range preview must be rejected');
}

const elapsed = performance.now() - starts;
console.log(`OK lightweight catalog: ${visited} rows resolved without generating scores in ${elapsed.toFixed(1)} ms`);

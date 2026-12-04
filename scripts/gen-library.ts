/**
 * Пересобирает src/data/library.json из генератора.
 * Из корня проекта:
 *   npx esbuild scripts/gen-library.ts --bundle --platform=node --outfile=/tmp/gen-library.js
 *   node /tmp/gen-library.js src/data/library.json
 */
import { writeFileSync } from 'fs';
import { generateLines } from '../src/data/librarygen';

const out = process.argv[2];
if (!out) throw new Error('Укажите путь к library.json');
const lines = generateLines();
writeFileSync(out, JSON.stringify({ count: lines.length, lines }) + '\n');
console.log(`Записано ${lines.length} упражнений в ${out}`);

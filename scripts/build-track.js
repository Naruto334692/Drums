/**
 * Собирает страницу «Трек с метрономом» в одну строку для приложения: src/track/trackHtml.ts.
 * Исходники: src/track/template.html, dsp.js, app.js. Запуск из корня проекта: node scripts/build-track.js
 */
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'src', 'track');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
const dsp = read('dsp.js');
const app = read('app.js');
let html = read('template.html');
for (const [mark, text] of [
  ['/*__DSP__*/', dsp],
  ['/*__APP__*/', app],
]) {
  if (text.includes('</script')) throw new Error('В исходнике есть закрывающий тег script');
  html = html.split(mark).join(text);
}
const out =
  '// Файл создан скриптом scripts/build-track.js, вручную не редактировать.\n' +
  'export const TRACK_HTML = ' +
  JSON.stringify(html) +
  ';\n';
fs.writeFileSync(path.join(dir, 'trackHtml.ts'), out);
fs.writeFileSync(path.join(dir, 'track.built.html'), html);
console.log('Собрано: ' + Math.round(html.length / 1024) + ' КБ');

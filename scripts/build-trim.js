/**
 * Собирает локальный Web Audio триммер в строковый модуль приложения.
 * Запуск из корня: node scripts/build-trim.js
 */
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '..', 'src', 'trim');
const read = (file) => fs.readFileSync(path.join(dir, file), 'utf8');
let html = read('template.html');
for (const [marker, source] of [['/*__CORE__*/', read('trim-core.js')], ['/*__APP__*/', read('app.js')]]) {
  if (source.includes('</script')) throw new Error('Trim source contains a closing script tag');
  html = html.split(marker).join(source);
}
fs.writeFileSync(path.join(dir, 'trim.built.html'), html);
fs.writeFileSync(path.join(dir, 'trimHtml.ts'),
  '// Файл создан скриптом scripts/build-trim.js, вручную не редактировать.\nexport const TRIM_HTML = ' + JSON.stringify(html) + ';\n');
console.log('Собран аудиотриммер: ' + Math.round(html.length / 1024) + ' КБ');

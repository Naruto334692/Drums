const fs = require('node:fs');
const template = fs.readFileSync('src/studio/template.html', 'utf8');
const generatedSource = fs.readFileSync('src/studio/studioHtml.ts', 'utf8');
const workflow = fs.readFileSync('.github/workflows/build-apk.yml', 'utf8');
const marker = 'export const STUDIO_HTML = ';
const at = generatedSource.indexOf(marker);
if (at < 0) throw new Error('Встроенная страница студии не найдена.');
const html = JSON.parse(generatedSource.slice(at + marker.length).trim().replace(/;$/, ''));
const checks = [
  ['Навигация DAW присутствует в исходном шаблоне', template.includes('class="daw-nav"')],
  ['Навигация DAW присутствует во встроенной странице', html.includes('class="daw-nav"')],
  ['Playlist связан с рабочей областью дорожек', template.includes('id="playlist"') && html.includes('id="playlist"')],
  ['Browser связан с инструментами и звуками', template.includes('id="browser"') && html.includes('id="browser"')],
  ['Mixer связан с мастер-шиной', template.includes('id="mixer"') && html.includes('id="mixer"')],
  ['Кнопка записи ведёт к настройкам микрофона', template.includes('href="#voiceInput"') && html.includes('href="#voiceInput"')],
  ['Адаптивная сетка для широких экранов', template.includes('@media (min-width:900px)') && html.includes('@media (min-width:900px)')],
  ['Сборка встроенной страницы выполняется в CI до тестов', workflow.includes('node scripts/build-studio.js') && workflow.indexOf('node scripts/build-studio.js') < workflow.indexOf('node scripts/studio-layout-check.js')],
];
let failures = 0;
for (const [name, ok] of checks) { console.log((ok ? 'OK   ' : 'FAIL ') + name); if (!ok) failures++; }
if (failures) process.exitCode = 1;
else console.log('All studio DAW layout checks passed.');

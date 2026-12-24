const fs = require('node:fs');

const template = fs.readFileSync('src/studio/template.html', 'utf8');
const app = fs.readFileSync('src/studio/app.js', 'utf8');
const generated = fs.readFileSync('src/studio/studioHtml.ts', 'utf8');
const marker = 'export const STUDIO_HTML = ';
const at = generated.indexOf(marker);
if (at < 0) throw new Error('Встроенная HTML-страница студии не найдена.');
const html = JSON.parse(generated.slice(at + marker.length).trim().replace(/;$/, ''));

const checks = [
  ['Студия не зависит от блокирующей загрузки Google Fonts', 
    !template.includes('fonts.googleapis.com') && !html.includes('fonts.googleapis.com')],
  ['Шрифты используют системные локальные семейства', 
    template.includes('system-ui') && template.includes('ui-monospace') &&
    !template.includes('Exo 2') && !template.includes('JetBrains Mono')],
  ['Движок и интерфейс загружаются как отложенные module-скрипты',
    (template.match(/<script type="module">/g) || []).length === 2 &&
    (html.match(/<script type="module">/g) || []).length === 2 &&
    html.indexOf('/*__ENGINE__*/') === -1 && html.indexOf('/*__APP__*/') === -1 &&
    html.indexOf('globalThis.StudioEngine') >= 0 && html.indexOf('globalThis.StudioEngine') < html.indexOf('var E = window.StudioEngine')],
  ['Инициализация интерфейса ждёт два кадра, чтобы WebView успел показать экран',
    app.includes('window.requestAnimationFrame(function () {\n      window.requestAnimationFrame(init);') &&
    !/\n\s*init\(\);\s*\n/.test(app)],
  ['Чтение IndexedDB не блокирует первый интерактивный кадр',
    app.includes("scheduleNonCriticalStartup(function () {") &&
    app.includes("idbGet('voice-input')") &&
    app.includes("idbGet('fx-presets')") &&
    app.includes("idbGet('meta')")],
  ['Перечень микрофонов запрашивается в фоновой очереди, а ручное обновление остаётся доступным',
    app.includes("scheduleNonCriticalStartup(function () {\n      if (!document.hidden) refreshMicDevices(false);") &&
    app.includes("addEventListener('click', function () { refreshMicDevices(true); })")],
  ['На сенсорных экранах отключены дорогие бесконечные неоновые анимации',
    template.includes('@media (pointer: coarse), (max-width: 700px)') &&
    template.includes('.logo-title,.logo-hr { animation: none !important; }')],
  ['Встроенная страница укладывается в бюджет 500 КБ',
    Buffer.byteLength(html, 'utf8') <= 500 * 1024],
];

let failures = 0;
for (const [name, ok] of checks) {
  console.log((ok ? 'OK   ' : 'FAIL ') + name);
  if (!ok) failures++;
}
if (failures) process.exitCode = 1;
else console.log('All studio startup performance checks passed.');

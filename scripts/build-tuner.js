/**
 * Собирает страницу тюнера в одну строку для приложения: src/tuner/tunerHtml.ts.
 * Исходники: src/tuner/template.html, mic-session.js, pitch.js, app.js. Запуск из корня проекта: node scripts/build-tuner.js
 */
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'src', 'tuner');
const read = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
let html = read('template.html');
for (const [mark, text] of [
  ['/*__MIC_SESSION__*/', read('mic-session.js')],
  ['/*__PITCH__*/', read('pitch.js')],
  ['/*__APP__*/', read('app.js')],
]) {
  if (text.includes('</script')) throw new Error('В исходнике есть закрывающий тег script');
  if (html.split(mark).length !== 2) throw new Error('В шаблоне должен быть ровно один маркер ' + mark);
  html = html.replace(mark, text);
}
fs.writeFileSync(
  path.join(dir, 'tunerHtml.ts'),
  '// Файл создан скриптом scripts/build-tuner.js, вручную не редактировать.\nexport const TUNER_HTML = ' + JSON.stringify(html) + ';\n',
);
fs.writeFileSync(path.join(dir, 'tuner.built.html'), html);
console.log('Собрано: ' + Math.round(html.length / 1024) + ' КБ');

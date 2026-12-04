/**
 * Собирает страницу студии в одну строку для приложения: src/studio/studioHtml.ts.
 * Движок (src/studio/engine.ts с dsp.ts, gen.ts и каталогом упражнений) собирается esbuild в один скрипт,
 * страница (template.html + app.js) подключает его. Запуск из корня проекта: node scripts/build-studio.js
 * Нужен esbuild (npx esbuild скачает его сам). Готовый studioHtml.ts лежит в репозитории, сборка приложения esbuild не требует.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'src', 'studio');
const tmp = path.join(require('os').tmpdir(), 'studio-engine.js');
execFileSync('npx', ['--yes', 'esbuild', path.join(dir, 'engine.ts'), '--bundle', '--minify', '--format=iife', '--target=es2019', '--outfile=' + tmp, '--log-level=error'], { cwd: root, stdio: 'inherit' });
const engine = fs.readFileSync(tmp, 'utf8');
const app = fs.readFileSync(path.join(dir, 'app.js'), 'utf8');
let html = fs.readFileSync(path.join(dir, 'template.html'), 'utf8');
for (const [mark, text] of [['/*__ENGINE__*/', engine], ['/*__APP__*/', app]]) {
  if (text.includes('</script')) throw new Error('В исходнике есть закрывающий тег script');
  html = html.split(mark).join(text);
}
fs.writeFileSync(
  path.join(dir, 'studioHtml.ts'),
  '// Файл создан скриптом scripts/build-studio.js, вручную не редактировать.\nexport const STUDIO_HTML = ' + JSON.stringify(html) + ';\n',
);
fs.writeFileSync(path.join(dir, 'studio.built.html'), html);
console.log('Собрано: ' + Math.round(html.length / 1024) + ' КБ (движок ' + Math.round(engine.length / 1024) + ' КБ)');

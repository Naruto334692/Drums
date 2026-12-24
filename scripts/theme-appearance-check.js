const fs = require('node:fs');

const store = fs.readFileSync('src/lib/store.tsx', 'utf8');
const theme = fs.readFileSync('src/lib/theme.ts', 'utf8');
const lightning = fs.readFileSync('src/components/LightningBackdrop.tsx', 'utf8');
const ui = fs.readFileSync('src/components/ui.tsx', 'utf8');
const settings = fs.readFileSync('src/app/(tabs)/more.tsx', 'utf8');
const layout = fs.readFileSync('src/app/_layout.tsx', 'utf8');
const studioTemplate = fs.readFileSync('src/studio/template.html', 'utf8');
const studioView = fs.readFileSync('src/studio/StudioView.tsx', 'utf8');

const checks = [
  ['Выбор темы и подсветки сохраняется в локальных настройках', 
    store.includes("type Appearance = 'dark' | 'light'") &&
    store.includes('appearance?: Appearance;') &&
    store.includes('limeGlow?: boolean;') &&
    store.includes('appearance, limeGlow') &&
    store.includes('setAppearance: setAppearanceState') &&
    store.includes('setLimeGlow: setLimeGlowState')],
  ['Определены отдельные контрастные тёмная и светлая палитры',
    theme.includes("export const cyber: Palette") &&
    theme.includes("export const daylight: Palette") &&
    theme.includes("bg: '#F3F7F3'") &&
    theme.includes("fg: '#17231A'") &&
    theme.includes("muted: '#C4D0C2'")],
  ['Молния использует один плавный нативный цикл без второго частого вспышечного слоя',
    (lightning.match(/Animated\.loop\(/g) || []).length === 1 &&
    !lightning.includes('branchFlash') &&
    lightning.includes('useNativeDriver: true') &&
    lightning.includes('animation.stop()')],
  ['Нижняя лаймовая подсветка статична и имеет независимый переключатель',
    ui.includes('screenLimeGlow') &&
    ui.includes('A8FF00') &&
    settings.includes("setLimeGlow") &&
    settings.includes('Включить лаймовый свет')],
  ['В настройках доступны явные тёмный и светлый режимы',
    settings.includes("setAppearance('dark')") &&
    settings.includes("setAppearance('light')")],
  ['Цвет системной строки состояния следует выбранной теме',
    layout.includes("style={c.darkMode ? 'light' : 'dark'}")],
  ['WebView студии получает выбор темы и содержит стили светлого интерфейса',
    studioView.includes("document.documentElement.dataset.theme=") &&
    studioTemplate.includes(':root[data-theme="light"]') &&
    studioTemplate.includes('color-scheme: light')],
  ['Встроенная студия также получает усиленную нижнюю лаймовую подсветку',
    studioTemplate.includes('rgba(168,255,0,.12)') &&
    studioTemplate.includes('rgba(118,190,28,.16)')],
  ['Размер вспомогательного текста повышен для читаемости',
    ui.includes('body: { fontSize: 15, lineHeight: 21 }') &&
    ui.includes('small: { fontSize: 13, lineHeight: 18 }')],
];

let failures = 0;
for (const [name, ok] of checks) {
  console.log((ok ? 'OK   ' : 'FAIL ') + name);
  if (!ok) failures++;
}
if (failures) process.exitCode = 1;
else console.log('All appearance and lightning checks passed.');

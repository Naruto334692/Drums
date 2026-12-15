import fs from 'node:fs';

const native = fs.readFileSync('src/track/TrackView.tsx', 'utf8');
const web = fs.readFileSync('src/track/TrackView.web.tsx', 'utf8');
let failures = 0;
function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) failures += 1;
}

check('native track page pauses when navigation loses focus',
  native.includes('if (!focused && ready.current) run(\'window.TrackApp&&window.TrackApp.pause();\')'));
check('native track page remembers current focus state during WebView loading',
  native.includes('const focusedRef = useRef(focused)') && native.includes('focusedRef.current = focused'));
check('native WebView pauses immediately if it finishes loading while blurred',
  native.includes('onLoadEnd={() => {') && native.includes('if (!focusedRef.current) run(\'window.TrackApp&&window.TrackApp.pause();\')'));
check('web iframe pauses when navigation loses focus',
  web.includes('ref.current?.contentWindow?.TrackApp?.pause?.()'));
check('web iframe pauses if loading completes after navigation loses focus',
  web.includes('onLoad: () => {') && web.includes('if (!focusedRef.current)') &&
  web.includes('const focusedRef = useRef(focused)'));

if (failures) process.exitCode = 1;
else console.log('All track lifecycle checks passed.');

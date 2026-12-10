import fs from 'node:fs';

const native = fs.readFileSync('src/studio/StudioView.tsx', 'utf8');
const web = fs.readFileSync('src/studio/StudioView.web.tsx', 'utf8');
let failures = 0;
function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) failures += 1;
}

check('native studio pauses on navigation blur',
  native.includes("if (!focused && ready.current) run('window.StudioApp&&window.StudioApp.pause();')"));
check('native studio tracks focus while WebView is loading',
  native.includes('const focusedRef = useRef(focused)') && native.includes('focusedRef.current = focused'));
check('native studio pauses immediately after late WebView load',
  native.includes('onLoadEnd={() => {') && native.includes("if (!focusedRef.current) run('window.StudioApp&&window.StudioApp.pause();')"));
check('native export uses transfer-scoped ids and can request cancellation',
  native.includes("m.t === 'exp-cancel'") && native.includes('exportId.current') &&
  native.includes("m.t === 'exp-start'") && native.includes("m.t === 'exp-end'"));
check('native export waits for an in-flight write before deleting a partial file',
  native.includes('writeInFlight.current') && native.includes('await pendingWrite') &&
  native.includes('deleteTemporary(file.current)'));
const transferCatch = native.indexOf('const isTransferMessage =');
check('stale export errors cannot close another transfer',
  transferCatch >= 0 &&
  native.includes('if (isTransferMessage && (typeof m.id !== \'string\' || m.id !== exportId.current)) return;') &&
  native.indexOf('if (isTransferMessage &&') < native.indexOf('closeFile();', transferCatch));
check('web studio pauses on navigation blur',
  web.includes('ref.current?.contentWindow?.StudioApp?.pause?.()'));
check('web studio pauses after iframe loads while blurred',
  web.includes('onLoad: () => {') && web.includes('const focusedRef = useRef(focused)') && web.includes('if (!focusedRef.current)'));

if (failures) process.exitCode = 1;
else console.log('All studio view lifecycle checks passed.');

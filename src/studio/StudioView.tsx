import { useIsFocused } from 'expo-router';
import { File, FileMode, Paths, type FileHandle } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { WebViewProps } from 'react-native-webview/lib/WebView';
import type { ShouldStartLoadRequest, WebViewMessageEvent } from 'react-native-webview/lib/WebViewTypes';
import { Btn, T } from '../components/ui';
import { useTheme } from '../lib/theme';
import { STUDIO_HTML } from './studioHtml';

/**
 * Страница «Студия» (src/studio) внутри приложения. Микрофон и звук работают внутри WebView (getUserMedia и Web Audio),
 * как и в тюнере. Готовый WAV страница передаёт приложению кусками по мосту WebView: приложение пишет файл в кэш и
 * открывает системное меню «Поделиться» (сохранить в «Файлы», отправить в мессенджер).
 */
interface WebViewHandle {
  injectJavaScript: (code: string) => void;
}
const WebViewWithRef = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

const BASE_URL = 'https://studio.invalid/';
const ALLOWED = ['https://studio.invalid/*', 'about:*', 'data:*'];

function allow(r: ShouldStartLoadRequest): boolean {
  return r.url === 'about:blank' || r.url.startsWith(BASE_URL) || r.url.startsWith('data:');
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX = (() => {
  const t = new Uint8Array(128).fill(255);
  for (let i = 0; i < B64.length; i++) t[B64.charCodeAt(i)] = i;
  return t;
})();

/** Base64 в байты (без зависимости от atob, которого может не быть в среде выполнения) */
export function fromBase64(s: string): Uint8Array {
  let end = s.length;
  while (end > 0 && s.charCodeAt(end - 1) === 61) end--;
  const out = new Uint8Array(Math.floor((end * 3) / 4));
  let acc = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < end; i++) {
    const v = B64_INDEX[s.charCodeAt(i) & 127];
    if (v === 255) continue;
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 255;
    }
  }
  return out.subarray(0, o);
}

interface Incoming {
  t: string;
  name?: string;
  size?: number;
  chunks?: number;
  i?: number;
  b?: string;
}

export function StudioView() {
  const c = useTheme();
  const focused = useIsFocused();
  const ref = useRef<WebViewHandle>(null);
  const [dead, setDead] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const ready = useRef(false);
  const file = useRef<File | null>(null);
  const handle = useRef<FileHandle | null>(null);
  const written = useRef(0);
  const expected = useRef(0);

  const run = useCallback((code: string) => {
    ref.current?.injectJavaScript(`try{${code}}catch(e){}true;`);
  }, []);

  const closeFile = useCallback(() => {
    try {
      handle.current?.close();
    } catch {
      /* уже закрыт */
    }
    handle.current = null;
  }, []);

  useEffect(() => () => closeFile(), [closeFile]);

  // Ушли с вкладки: пауза, а запись корректно завершается и остаётся дорожкой
  useEffect(() => {
    if (!focused && ready.current) run('window.StudioApp&&window.StudioApp.pause();');
  }, [focused, run]);

  const onMessage = useCallback(
    async (e: WebViewMessageEvent) => {
      let m: Incoming;
      try {
        m = JSON.parse(e.nativeEvent.data) as Incoming;
      } catch {
        return;
      }
      try {
        if (m.t === 'exp-start') {
          closeFile();
          const safe = String(m.name ?? 'music-master.wav').replace(/[^A-Za-z0-9._-]/g, '_');
          const f = new File(Paths.cache, safe);
          f.create({ overwrite: true });
          file.current = f;
          handle.current = f.open(FileMode.WriteOnly);
          written.current = 0;
          expected.current = m.size ?? 0;
        } else if (m.t === 'exp-chunk' && handle.current && typeof m.b === 'string' && typeof m.i === 'number') {
          const bytes = fromBase64(m.b);
          await handle.current.writeBytes(bytes);
          written.current += bytes.length;
          run(`window.__ack&&window.__ack(${m.i});`);
        } else if (m.t === 'exp-end' && file.current) {
          closeFile();
          const f = file.current;
          if (expected.current && written.current !== expected.current) {
            run(`window.__exportDone&&window.__exportDone(false,'Файл передался не полностью. Попробуй ещё раз.');`);
            return;
          }
          if (!(await Sharing.isAvailableAsync())) {
            run(`window.__exportDone&&window.__exportDone(false,'На этом устройстве нет меню «Поделиться».');`);
            return;
          }
          await Sharing.shareAsync(f.uri, { mimeType: 'audio/wav', dialogTitle: 'Сохранить запись', UTI: 'com.microsoft.waveform-audio' });
          run(`window.__exportDone&&window.__exportDone(true,'Файл передан в меню «Поделиться».');`);
        }
      } catch (err) {
        closeFile();
        const msg = (err instanceof Error ? err.message : String(err)).replace(/[^\p{L}\p{N} .,:;()-]/gu, ' ').slice(0, 120);
        run(`window.__exportDone&&window.__exportDone(false,'Не удалось сохранить файл: ${msg}');`);
      }
    },
    [closeFile, run],
  );

  if (dead) {
    return (
      <View style={{ flex: 1, padding: 20, gap: 12, justifyContent: 'center', backgroundColor: c.bg }}>
        <T v="h3">Страница студии остановилась</T>
        <T muted>Нажми кнопку, чтобы открыть её заново. Сохранённый проект восстановится.</T>
        <Btn
          label="Открыть заново"
          onPress={() => {
            ready.current = false;
            setDead(false);
            setEpoch((n) => n + 1);
          }}
        />
      </View>
    );
  }

  return (
    <WebViewWithRef
      key={epoch}
      ref={ref}
      style={{ flex: 1, backgroundColor: c.bg }}
      source={{ html: STUDIO_HTML, baseUrl: BASE_URL }}
      originWhitelist={ALLOWED}
      onShouldStartLoadWithRequest={allow}
      onLoadEnd={() => {
        ready.current = true;
      }}
      onMessage={onMessage}
      onContentProcessDidTerminate={() => setDead(true)}
      onRenderProcessGone={() => setDead(true)}
      javaScriptEnabled
      domStorageEnabled
      mediaPlaybackRequiresUserAction={false}
      mediaCapturePermissionGrantType="grant"
      allowsInlineMediaPlayback
      allowFileAccess={false}
      allowFileAccessFromFileURLs={false}
      allowUniversalAccessFromFileURLs={false}
      mixedContentMode="never"
      setSupportMultipleWindows={false}
      javaScriptCanOpenWindowsAutomatically={false}
      geolocationEnabled={false}
      allowsLinkPreview={false}
      setBuiltInZoomControls={false}
      cacheEnabled={false}
      bounces={false}
      overScrollMode="never"
      accessibilityLabel="Студия"
    />
  );
}

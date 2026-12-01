import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { useColorScheme, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { WebViewProps } from 'react-native-webview/lib/WebView';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';
import { Btn, T } from '../components/ui';
import { useTheme } from '../lib/theme';
import { TUNER_HTML } from './tunerHtml';

/**
 * Страница «Тюнер» (src/tuner) внутри приложения. Микрофон и звук идут внутри WebView (getUserMedia и Web Audio):
 * один и тот же код работает на Android, iOS и в вебе. На Android WebView сам просит у системы разрешение на микрофон
 * (RECORD_AUDIO прописан в app.json), на iOS нужен текст NSMicrophoneUsageDescription.
 *
 * Базовый адрес нужен, чтобы у страницы был обычный источник: из «пустого» источника браузер не даёт запускать
 * фоновый поток из Blob. Адрес с суффиксом .invalid нигде не открывается, сеть страница не использует.
 */
/** Типы пакета не описывают ref, хотя у компонента он есть (injectJavaScript и другие команды) */
interface WebViewHandle {
  injectJavaScript: (code: string) => void;
}
const WebViewWithRef = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

const BASE_URL = 'https://tuner.invalid/';
const ALLOWED = ['https://tuner.invalid/*', 'about:*', 'data:*'];

function allow(r: ShouldStartLoadRequest): boolean {
  // из страницы никуда не уходим: ни ссылок, ни перехода на другие адреса
  return r.url === 'about:blank' || r.url.startsWith(BASE_URL) || r.url.startsWith('data:');
}

export function TunerView() {
  const c = useTheme();
  const scheme = useColorScheme();
  const focused = useIsFocused();
  const ref = useRef<WebViewHandle>(null);
  const [dead, setDead] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const ready = useRef(false);

  const run = useCallback((code: string) => {
    ref.current?.injectJavaScript(`try{${code}}catch(e){}true;`);
  }, []);

  const pushTheme = useCallback(() => {
    run(`window.__setTheme&&window.__setTheme(${JSON.stringify(scheme === 'dark' ? 'dark' : 'light')});`);
  }, [run, scheme]);

  useEffect(() => {
    if (ready.current) pushTheme();
  }, [pushTheme]);

  // Уходим с вкладки: ставим на паузу, иначе метроном продолжит щёлкать за экраном, пока WebView «спит»
  useEffect(() => {
    if (!focused && ready.current) run('window.TunerApp&&window.TunerApp.pause();');
  }, [focused, run]);

  if (dead) {
    return (
      <View style={{ flex: 1, padding: 20, gap: 12, justifyContent: 'center', backgroundColor: c.bg }}>
        <T v="h3">Страница тюнера остановилась</T>
        <T muted>
          Нажми кнопку, чтобы открыть её заново. Микрофон включается отдельной кнопкой на странице.
        </T>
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
      source={{ html: TUNER_HTML, baseUrl: BASE_URL }}
      originWhitelist={ALLOWED}
      onShouldStartLoadWithRequest={allow}
      onLoadEnd={() => {
        ready.current = true;
        pushTheme();
      }}
      onContentProcessDidTerminate={() => setDead(true)}
      onRenderProcessGone={() => setDead(true)}
      javaScriptEnabled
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
      accessibilityLabel="Тюнер"
    />
  );
}

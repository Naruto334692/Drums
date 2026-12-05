import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { View } from 'react-native';
import { pickNativeAudioFile } from '../lib/nativeAudioImport';
import type { WebViewMessageEvent } from 'react-native-webview/lib/WebViewTypes';
import { WebView } from 'react-native-webview';
import type { WebViewProps } from 'react-native-webview/lib/WebView';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';
import { Btn, T } from '../components/ui';
import { useTheme } from '../lib/theme';
import { TRACK_HTML } from './trackHtml';

/**
 * Страница «Трек с метрономом» (src/track) внутри приложения. Звук и разбор идут внутри WebView: у него есть
 * Web Audio, потоки и выбор файла, так что один и тот же код работает на Android, iOS и в вебе (см. TrackView.web.tsx).
 * Базовый адрес нужен, чтобы у страницы был обычный источник: из «пустого» источника браузер не даёт запускать
 * фоновый поток из Blob. Адрес с суффиксом .invalid нигде не открывается, сеть страница не использует.
 */
/** Типы пакета не описывают ref, хотя у компонента он есть (injectJavaScript и другие команды) */
interface WebViewHandle {
  injectJavaScript: (code: string) => void;
  postMessage: (data: string) => void;
}
const WebViewWithRef = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

const BASE_URL = 'https://track.invalid/';
const ALLOWED = ['https://track.invalid/*', 'about:*', 'data:*'];

function allow(r: ShouldStartLoadRequest): boolean {
  // из страницы никуда не уходим: ни ссылок, ни перехода на другие адреса
  return r.url === 'about:blank' || r.url.startsWith(BASE_URL) || r.url.startsWith('data:');
}

export function TrackView() {
  const c = useTheme();
  const focused = useIsFocused();
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  const ref = useRef<WebViewHandle>(null);
  const [dead, setDead] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const ready = useRef(false);

  const run = useCallback((code: string) => {
    ref.current?.injectJavaScript(`try{${code}}catch(e){}true;`);
  }, []);

  const onMessage = useCallback(async (event: WebViewMessageEvent) => {
    let message: { t?: string };
    try { message = JSON.parse(event.nativeEvent.data) as { t?: string }; } catch { return; }
    if (message.t === 'aud-pick') await pickNativeAudioFile((audioMessage) => ref.current?.injectJavaScript('window.__nativeAudioReceive&&window.__nativeAudioReceive(' + JSON.stringify(audioMessage) + ');true;'));
  }, []);

  // Уходим с вкладки: ставим на паузу, иначе метроном продолжит щёлкать за экраном, пока WebView «спит»
  useEffect(() => {
    if (!focused && ready.current) run('window.TrackApp&&window.TrackApp.pause();');
  }, [focused, run]);

  if (dead) {
    return (
      <View style={{ flex: 1, padding: 20, gap: 12, justifyContent: 'center', backgroundColor: c.bg }}>
        <T v="h3">Страница трека остановилась</T>
        <T muted>
          Скорее всего, не хватило памяти: длинный трек в хорошем качестве занимает много места. Попробуй файл покороче или в
          формате MP3.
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
      source={{ html: TRACK_HTML, baseUrl: BASE_URL }}
      originWhitelist={ALLOWED}
      onShouldStartLoadWithRequest={allow}
      onMessage={onMessage}
      onLoadEnd={() => {
        ready.current = true;
        // If navigation blurred before WebView finished loading, pause as soon as it becomes ready.
        if (!focusedRef.current) run('window.TrackApp&&window.TrackApp.pause();');
      }}
      onContentProcessDidTerminate={() => setDead(true)}
      onRenderProcessGone={() => setDead(true)}
      javaScriptEnabled
      mediaPlaybackRequiresUserAction={false}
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
      accessibilityLabel="Трек с метрономом"
    />
  );
}

import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  describeLessonMediaDiagnostic,
  LESSON_MEDIA_DIAGNOSTICS_SCRIPT,
  parseLessonMediaDiagnostic,
} from '../lib/webMediaDiagnostics';
import { ActivityIndicator, Alert, Linking, Pressable, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { Btn, T } from '../components/ui';
import { useTheme } from '../lib/theme';
import { ensureAudioMode } from '../lib/player';

function safeHttpsUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' || !parsed.hostname) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export default function LessonResourceScreen() {
  const params = useLocalSearchParams<{ url?: string; title?: string; source?: string }>();
  const c = useTheme();
  const url = safeHttpsUrl(params.url);
  const title = typeof params.title === 'string' ? params.title : 'Учебный материал';
  const source = typeof params.source === 'string' ? params.source : '';
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [mediaStatus, setMediaStatus] = useState('');
  const [webViewFocused, setWebViewFocused] = useState(true);

  // Web lessons use a shared audio session. Stop their in-page media when leaving the screen.
  useFocusEffect(
    useCallback(() => {
      let focused = true;
      setWebViewFocused(true);
      void ensureAudioMode('mixWithOthers').catch(() => {
        if (focused) setMediaStatus('Не удалось настроить аудиосессию. Попробуй перезагрузить материал.');
      });
      return () => {
        focused = false;
        // Unmount the native WebView so HTML5 media and iframe audio stop together.
        setWebViewFocused(false);
      };
    }, []),
  );

  const openExternal = async () => {
    if (!url) return;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Не удалось открыть ссылку', 'Проверь подключение к интернету и наличие браузера.');
    }
  };

  if (!url) {
    return <View style={{ flex: 1, backgroundColor: c.bg, padding: 20, justifyContent: 'center', gap: 12 }}>
      <T v="h2">Ссылка недоступна</T>
      <T>В учебном материале указан некорректный или небезопасный адрес. Текущая сессия не затронута.</T>
    </View>;
  }

  return <View style={{ flex: 1, backgroundColor: c.bg }}>
    <View style={{ padding: 12, gap: 4, borderBottomWidth: 1, borderBottomColor: c.line }}>
      <T v="h3">{title}</T>
      <T v="small" muted>{source}</T>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn small label="Открыть в браузере" onPress={openExternal} />
        {error ? <Btn small label="Повторить" onPress={() => { setError(''); setMediaStatus(''); setLoading(true); setAttempt((n) => n + 1); }} /> : null}
      </View>
      {loading && !error ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <ActivityIndicator color={c.accent} />
        <T v="small" muted>Загружаю учебный материал…</T>
      </View> : null}
      {error ? <T v="small" style={{ color: c.danger }}>{error}</T> : null}
      {mediaStatus ? <T v="small" muted>{mediaStatus}</T> : null}
    </View>
    {webViewFocused ? <WebView
      key={attempt}
      source={{ uri: url }}
      style={{ flex: 1, backgroundColor: c.bg }}
      javaScriptEnabled
      domStorageEnabled
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      injectedJavaScript={LESSON_MEDIA_DIAGNOSTICS_SCRIPT}
      onMessage={(event) => {
        const diagnostic = parseLessonMediaDiagnostic(event.nativeEvent.data);
        if (diagnostic) setMediaStatus(describeLessonMediaDiagnostic(diagnostic));
      }}
      onRenderProcessGone={(event) => {
        setLoading(false);
        setError(event.nativeEvent.didCrash
          ? 'Встроенный браузер аварийно завершился. Перезагрузи материал или открой его во внешнем браузере.'
          : 'Android завершил процесс встроенного браузера. Перезагрузи материал.');
      }}
      setSupportMultipleWindows={false}
      onLoadStart={() => { setLoading(true); setError(''); setMediaStatus(''); }}
      onLoadEnd={() => setLoading(false)}
      onError={(event) => {
        setLoading(false);
        setError('Не удалось загрузить страницу. Возможно, источник временно недоступен или блокирует встроенное воспроизведение. Попробуй открыть его в браузере.');
      }}
      onHttpError={(event) => {
        if (event.nativeEvent.statusCode >= 400) {
          setLoading(false);
          setError('Сайт источника вернул ошибку HTTP ' + event.nativeEvent.statusCode + '. Открой материал в браузере или попробуй позже.');
        }
      }}
      allowsBackForwardNavigationGestures
    /> : <View style={{ flex: 1 }} />}
  </View>;
}

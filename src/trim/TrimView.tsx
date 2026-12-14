import { useIsFocused } from 'expo-router';
import { Directory, File, FileMode, Paths, type FileHandle } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { Modal, Pressable, TextInput, View } from 'react-native';
import { WebView } from 'react-native-webview';
import type { WebViewProps } from 'react-native-webview/lib/WebView';
import type { ShouldStartLoadRequest, WebViewMessageEvent } from 'react-native-webview/lib/WebViewTypes';
import { Btn, T } from '../components/ui';
import { useTheme } from '../lib/theme';
import { pickNativeAudioFile } from '../lib/nativeAudioImport';
import { assertExportTransfer, assertExportTransferId, expectedExportChunkLength } from '../studio/exportTransfer';
import { TRIM_HTML } from './trimHtml';

interface WebViewHandle { injectJavaScript(code: string): void; }
const NativeWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;
const BASE_URL = 'https://trim.invalid/';
const ALLOWED = ['https://trim.invalid/*', 'about:*', 'data:*'];
function allow(request: ShouldStartLoadRequest): boolean {
  return request.url === 'about:blank' || request.url.startsWith(BASE_URL) || request.url.startsWith('data:');
}
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_INDEX = (() => {
  const values = new Uint8Array(128).fill(255);
  for (let i = 0; i < B64.length; i++) values[B64.charCodeAt(i)] = i;
  return values;
})();
function decodeBase64(value: string): Uint8Array {
  if (!value.length || value.length % 4 !== 0 ||
      !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
    throw new Error('Получен повреждённый блок Base64.');
  }
  let end = value.length;
  while (end > 0 && value.charCodeAt(end - 1) === 61) end--;
  const output = new Uint8Array(Math.floor((end * 3) / 4));
  let acc = 0, bits = 0, offset = 0;
  for (let i = 0; i < end; i++) {
    const digit = B64_INDEX[value.charCodeAt(i) & 127];
    if (digit === 255) throw new Error('Получен повреждённый блок Base64.');
    acc = (acc << 6) | digit;
    bits += 6;
    if (bits >= 8) { bits -= 8; output[offset++] = (acc >> bits) & 255; }
  }
  return output.subarray(0, offset);
}
interface Incoming { t: string; id?: string; size?: number; chunks?: number; i?: number; b?: string; name?: string; mime?: string; }
interface PendingFile { file: File; name: string; }

function safeName(raw: string): string {
  const name = raw.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\\.+/, '').slice(0, 100);
  return name || 'audio_trimmed.wav';
}

export function TrimView() {
  const c = useTheme();
  const focused = useIsFocused();
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  const ref = useRef<WebViewHandle>(null);
  const [epoch, setEpoch] = useState(0);
  const [dead, setDead] = useState(false);
  const [pending, setPending] = useState<PendingFile | null>(null);
  const [saveName, setSaveName] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const ready = useRef(false);
  const fileRef = useRef<File | null>(null);
  const handleRef = useRef<FileHandle | null>(null);
  const transferId = useRef<string | null>(null);
  const expectedSize = useRef(0);
  const expectedChunks = useRef(0);
  const receivedChunks = useRef(0);
  const writtenBytes = useRef(0);
  const writeInFlight = useRef<Promise<void> | null>(null);

  const run = useCallback((code: string) => {
    ref.current?.injectJavaScript('try{' + code + '}catch(e){}true;');
  }, []);
  const closeFile = useCallback(() => {
    try { handleRef.current?.close(); } catch { /* уже закрыт */ }
    handleRef.current = null;
  }, []);
  const deleteTemporary = useCallback((target: File | null) => {
    if (!target) return;
    try { if (target.exists) target.delete(); } catch { /* уже удалён */ }
  }, []);
  const acknowledge = useCallback((index: number) => run('window.__ack&&window.__ack(' + index + ');'), [run]);
  const reportFailure = useCallback((message: string) =>
    run('window.__exportError&&window.__exportError(' + JSON.stringify(message) + ');'), [run]);

  const onMessage = useCallback(async (event: WebViewMessageEvent) => {
    let message: Incoming;
    try { message = JSON.parse(event.nativeEvent.data) as Incoming; } catch { return; }
    try {
      if (message.t === 'aud-pick') {
        await pickNativeAudioFile((audio) => {
          ref.current?.injectJavaScript('window.__nativeAudioReceive&&window.__nativeAudioReceive(' + JSON.stringify(audio) + ');true;');
        });
        return;
      }
      if (message.t === 'exp-cancel') {
        if (typeof message.id !== 'string' || message.id !== transferId.current) return;
        transferId.current = null;
        const pendingWrite = writeInFlight.current;
        if (pendingWrite) { try { await pendingWrite; } catch { /* отмена записи */ } }
        closeFile();
        deleteTemporary(fileRef.current);
        fileRef.current = null;
        expectedSize.current = expectedChunks.current = receivedChunks.current = writtenBytes.current = 0;
        return;
      }
      if (message.t === 'exp-start') {
        if (fileRef.current || handleRef.current || transferId.current) throw new Error('Предыдущая передача ещё не завершена.');
        assertExportTransfer(message.size ?? Number.NaN, message.chunks ?? Number.NaN);
        assertExportTransferId(message.id);
        transferId.current = message.id;
        const directory = new Directory(Paths.cache, 'MusicMasterAI', 'temporary-exports');
        directory.create({ idempotent: true, intermediates: true });
        const output = new File(directory, safeName(message.name || 'audio_trimmed.wav'));
        output.create({ overwrite: true, intermediates: true });
        fileRef.current = output;
        handleRef.current = output.open(FileMode.WriteOnly);
        expectedSize.current = message.size!;
        expectedChunks.current = message.chunks!;
        receivedChunks.current = writtenBytes.current = 0;
        acknowledge(-1);
        return;
      }
      if (message.t === 'exp-chunk') {
        if (typeof message.id !== 'string' || message.id !== transferId.current) return;
        if (!handleRef.current || !fileRef.current || typeof message.i !== 'number' ||
            !Number.isSafeInteger(message.i) || message.i !== receivedChunks.current || typeof message.b !== 'string') {
          throw new Error('Нарушен порядок блоков при передаче файла.');
        }
        const bytes = decodeBase64(message.b);
        if (bytes.length !== expectedExportChunkLength(expectedSize.current, message.i)) {
          throw new Error('Размер блока не совпадает с ожидаемым.');
        }
        const activeId = transferId.current;
        const write = handleRef.current.writeBytes(bytes);
        writeInFlight.current = write;
        try { await write; } finally { if (writeInFlight.current === write) writeInFlight.current = null; }
        if (activeId !== transferId.current) return;
        writtenBytes.current += bytes.length;
        receivedChunks.current++;
        acknowledge(message.i);
        return;
      }
      if (message.t === 'exp-end') {
        if (typeof message.id !== 'string' || message.id !== transferId.current) return;
        if (!fileRef.current || !handleRef.current ||
            receivedChunks.current !== expectedChunks.current ||
            writtenBytes.current !== expectedSize.current) throw new Error('Файл обрезки передался не полностью.');
        closeFile();
        const result = fileRef.current;
        fileRef.current = null;
        transferId.current = null;
        setPending({ file: result, name: result.name });
        setSaveName(result.name);
        setSaveError('');
        expectedSize.current = expectedChunks.current = receivedChunks.current = writtenBytes.current = 0;
        acknowledge(-2);
      }
    } catch (error) {
      const transferMessage = message.t === 'exp-start' || message.t === 'exp-chunk' || message.t === 'exp-end';
      if (transferMessage && (typeof message.id !== 'string' || message.id !== transferId.current)) return;
      closeFile();
      deleteTemporary(fileRef.current);
      fileRef.current = null;
      if (transferMessage) {
        transferId.current = null;
        expectedSize.current = expectedChunks.current = receivedChunks.current = writtenBytes.current = 0;
        const detail = error instanceof Error ? error.message : 'ошибка записи файла';
        reportFailure('Не удалось подготовить WAV к сохранению: ' + detail.slice(0, 120));
      }
    }
  }, [acknowledge, closeFile, deleteTemporary, reportFailure]);

  const saveOnPhone = useCallback(async () => {
    if (!pending || saving) return;
    setSaving(true); setSaveError('');
    try {
      const directory = new Directory(Paths.document, 'Music Master AI', 'Trimmed');
      directory.create({ idempotent: true, intermediates: true });
      const output = new File(directory, safeName(saveName || pending.name));
      await pending.file.copy(output, { overwrite: true });
      deleteTemporary(pending.file);
      setPending(null); setSaveName('');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Не удалось сохранить обрезанный WAV.');
    } finally { setSaving(false); }
  }, [deleteTemporary, pending, saveName, saving]);

  const shareFile = useCallback(async () => {
    if (!pending || saving) return;
    setSaving(true); setSaveError('');
    try {
      if (!(await Sharing.isAvailableAsync())) throw new Error('Системное меню передачи файлов недоступно.');
      await Sharing.shareAsync(pending.file.uri, {
        mimeType: 'audio/wav',
        dialogTitle: 'Поделиться обрезанным аудио',
        UTI: 'com.microsoft.waveform-audio',
      });
      deleteTemporary(pending.file);
      setPending(null); setSaveName('');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Не удалось передать файл.');
    } finally { setSaving(false); }
  }, [deleteTemporary, pending, saving]);

  const cancelExport = useCallback(() => {
    if (saving) return;
    deleteTemporary(pending?.file ?? null);
    setPending(null); setSaveError('');
  }, [deleteTemporary, pending, saving]);

  useEffect(() => {
    if (!focused && ready.current) run('window.TrimApp&&window.TrimApp.pause();');
  }, [focused, run]);
  useEffect(() => () => {
    closeFile();
    deleteTemporary(fileRef.current);
    if (pending) deleteTemporary(pending.file);
  }, [closeFile, deleteTemporary, pending]);

  if (dead) return (
    <View style={{ flex: 1, padding: 20, gap: 12, justifyContent: 'center', backgroundColor: c.bg }}>
      <T v="h3">Страница триммера остановилась</T>
      <T muted>Попробуй открыть её заново. Исходная запись не изменена.</T>
      <Btn label="Открыть заново" onPress={() => { ready.current = false; setDead(false); setEpoch((value) => value + 1); }} />
    </View>
  );

  return (
    <>
      <NativeWebView
        key={epoch}
        ref={ref}
        style={{ flex: 1, backgroundColor: c.bg }}
        source={{ html: TRIM_HTML, baseUrl: BASE_URL }}
        originWhitelist={ALLOWED}
        onShouldStartLoadWithRequest={allow}
        onMessage={onMessage}
        onLoadEnd={() => {
          ready.current = true;
          if (!focusedRef.current) run('window.TrimApp&&window.TrimApp.pause();');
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
        accessibilityLabel="Аудиотриммер"
      />
      <Modal visible={!!pending} transparent animationType="slide" onRequestClose={cancelExport}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.72)' }}>
          <View style={{ backgroundColor: c.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 18, gap: 12, borderWidth: 1, borderColor: c.line }}>
            <T v="eyebrow">ОБРЕЗАННОЕ АУДИО</T>
            <T v="h3">Сохранить фрагмент</T>
            <T v="small" muted>{pending?.name} · {pending ? ((pending.file.size ?? 0) / (1024 * 1024)).toFixed(2) + ' МБ' : ''}</T>
            <View style={{ gap: 5 }}>
              <T v="small">Имя файла</T>
              <TextInput value={saveName} onChangeText={setSaveName} autoCapitalize="none" autoCorrect={false} selectTextOnFocus style={{ borderWidth: 1, borderColor: c.line, color: c.fg, backgroundColor: c.bg, padding: 11 }} />
            </View>
            <T v="small" muted>Сохранение на телефоне: Documents/Music Master AI/Trimmed. Также можно отправить WAV в другое приложение или облако.</T>
            {saveError ? <T v="small" style={{ color: c.danger }}>{saveError}</T> : null}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Btn style={{ flex: 1 }} label="Отмена" disabled={saving} onPress={cancelExport} />
              <Btn style={{ flex: 1 }} label={saving ? 'Сохраняю…' : 'Поделиться'} disabled={saving} onPress={shareFile} />
              <Btn style={{ flex: 1 }} kind="ink" label={saving ? 'Сохраняю…' : 'Сохранить WAV'} disabled={saving || !saveName.trim()} onPress={saveOnPhone} />
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
}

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
import { STUDIO_HTML } from './studioHtml';
import { assertExportTransfer, assertExportTransferId, expectedExportChunkLength } from './exportTransfer';

interface WebViewHandle {
  injectJavaScript: (code: string) => void;
  postMessage: (data: string) => void;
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

export function fromBase64(s: string): Uint8Array {
  if (!s.length || s.length % 4 !== 0 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(s)) {
    throw new Error('Получен повреждённый блок Base64.');
  }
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
  mime?: string;
  kind?: 'track' | 'project';
  message?: string;
  id?: string;
}
interface PendingExport {
  file: File;
  name: string;
  mimeType: string;
  kind: 'track' | 'project';
}

function safeFileName(value: string, fallback: string): string {
  const name = value.trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '').slice(0, 100);
  return name || fallback;
}

function safeFolderSegments(value: string): string[] {
  const parts = value.split(/[\\/]+/).map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return ['Tracks'];
  return parts.map((part) => {
    const safe = part.replace(/[\\:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+$/, '').slice(0, 48);
    if (!safe || safe === '.' || safe === '..') {
      throw new Error('В пути недопустимое имя папки.');
    }
    return safe;
  });
}

export function StudioView() {
  const c = useTheme();
  const focused = useIsFocused();
  const focusedRef = useRef(focused);
  focusedRef.current = focused;
  const ref = useRef<WebViewHandle>(null);
  const [dead, setDead] = useState(false);
  const [epoch, setEpoch] = useState(0);
  const [pendingExport, setPendingExport] = useState<PendingExport | null>(null);
  const [saveName, setSaveName] = useState('');
  const [saveFolder, setSaveFolder] = useState('Tracks');
  const [destination, setDestination] = useState<'phone' | 'cloud'>('phone');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const ready = useRef(false);
  const file = useRef<File | null>(null);
  const handle = useRef<FileHandle | null>(null);
  const written = useRef(0);
  const expected = useRef(0);
  const expectedChunks = useRef(0);
  const receivedChunks = useRef(0);
  const exportId = useRef<string | null>(null);
  const writeInFlight = useRef<Promise<void> | null>(null);
  const exportCancelCleanup = useRef<Promise<void> | null>(null);
  const exportMeta = useRef<{ mimeType: string; kind: 'track' | 'project' } | null>(null);

  const run = useCallback((code: string) => {
    ref.current?.injectJavaScript('try{' + code + '}catch(e){}true;');
  }, []);

  const reportExport = useCallback((ok: boolean, message: string) => {
    run('window.__exportDone&&window.__exportDone(' + String(ok) + ',' + JSON.stringify(message) + ');');
  }, [run]);

  const closeFile = useCallback(() => {
    try {
      handle.current?.close();
    } catch {
      /* уже закрыт */
    }
    handle.current = null;
  }, []);

  const deleteTemporary = useCallback((target: File | null) => {
    if (!target) return;
    try {
      if (target.exists) target.delete();
    } catch {
      /* временный файл уже удалён или занят */
    }
  }, []);

  const cancelExport = useCallback(() => {
    if (saving) return;
    deleteTemporary(pendingExport?.file ?? null);
    setPendingExport(null);
    setSaveError('');
    reportExport(false, 'Сохранение отменено. Файл не удалён из постоянного хранилища.');
  }, [deleteTemporary, pendingExport, reportExport, saving]);

  const copyToDocuments = useCallback(async (folder: string, rawName: string) => {
    if (!pendingExport) return;
    const fallback = pendingExport.kind === 'project' ? 'music-master-project.mmproj' : 'music-master-track.wav';
    const name = safeFileName(rawName, fallback);
    const segments = safeFolderSegments(folder);
    const root = new Directory(Paths.document, 'Music Master AI');
    root.create({ idempotent: true, intermediates: true });

    let targetDirectory = root;
    for (const segment of segments) {
      targetDirectory = new Directory(targetDirectory, segment);
      targetDirectory.create({ idempotent: true, intermediates: true });
    }

    const destinationFile = new File(targetDirectory, name);
    await pendingExport.file.copy(destinationFile, { overwrite: true });
    return { destinationFile, name, segments };
  }, [pendingExport]);

  const saveOnPhone = useCallback(async () => {
    if (!pendingExport || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const result = await copyToDocuments(saveFolder, saveName);
      if (!result) return;
      deleteTemporary(pendingExport.file);
      setPendingExport(null);
      reportExport(true, 'Сохранено в Documents/Music Master AI/' + result.segments.join('/') + '/' + result.name);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Не удалось сохранить файл в Documents.');
    } finally {
      setSaving(false);
    }
  }, [copyToDocuments, deleteTemporary, pendingExport, reportExport, saveFolder, saveName, saving]);

  const saveToCloud = useCallback(async () => {
    if (!pendingExport || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const result = await copyToDocuments('Cloud transfer', saveName);
      if (!result) return;
      if (!(await Sharing.isAvailableAsync())) {
        throw new Error('На устройстве нет системного меню передачи файлов.');
      }
      await Sharing.shareAsync(result.destinationFile.uri, {
        mimeType: pendingExport.mimeType,
        dialogTitle: 'Передать файл в облачное приложение',
        UTI: pendingExport.kind === 'project' ? 'public.json' : 'com.microsoft.waveform-audio',
      });
      deleteTemporary(pendingExport.file);
      setPendingExport(null);
      reportExport(true, 'Файл передан в системное меню. Заверши сохранение в выбранном облачном приложении.');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Не удалось передать файл в облако.');
    } finally {
      setSaving(false);
    }
  }, [copyToDocuments, deleteTemporary, pendingExport, reportExport, saveName, saving]);

  useEffect(() => () => {
    closeFile();
    deleteTemporary(file.current);
    // A prepared export remains in the temporary-export cache when the user
    // leaves Studio; the cache review screen will ask before deleting it.
  }, [closeFile, deleteTemporary]);

  useEffect(() => {
    if (!focused && ready.current) run('window.StudioApp&&window.StudioApp.pause();');
  }, [focused, run]);

  useEffect(() => {
    if (!ready.current) return;
    run('document.documentElement.dataset.theme=' + JSON.stringify(c.darkMode ? 'dark' : 'light') + ';');
  }, [c.darkMode, run]);


  const pickProjectFile = useCallback(async () => {
    let reader: FileHandle | null = null;
    let transferId = String(Date.now());
    try {
      const picked = await File.pickFileAsync({ mimeTypes: '*/*' });
      if (picked.canceled || !picked.result) {
        ref.current?.postMessage(JSON.stringify({ t: 'imp-cancel', id: transferId }));
        return;
      }
      const source = picked.result;
      if (!/\.mmproj$/i.test(source.name)) {
        throw new Error('Выбери файл Music Master AI с расширением .mmproj.');
      }
      const size = source.size ?? 0;
      if (!Number.isSafeInteger(size) || size < 0) {
        throw new Error('Проводник вернул некорректный размер файла.');
      }

      reader = source.open(FileMode.ReadOnly);
      const decoder = new TextDecoder('utf-8', { fatal: true });
      const chunkBytes = 128 * 1024;
      let read = 0;
      let index = 0;
      ref.current?.postMessage(JSON.stringify({ t: 'imp-start', id: transferId, size }));
      // A reported size of zero means "unknown" on some document providers.
      // Read to EOF in bounded chunks; there is no 100 MiB project-file cap.
      while (size === 0 || read < size) {
        const requestBytes = size > 0 ? Math.min(chunkBytes, size - read) : chunkBytes;
        const bytes = await reader.readBytes(requestBytes);
        if (!bytes.length) break;
        read += bytes.length;
        if (!Number.isSafeInteger(read) || (size > 0 && read > size)) {
          throw new Error('Размер файла изменился во время чтения.');
        }
        const decoded = decoder.decode(bytes, { stream: true });
        ref.current?.postMessage(JSON.stringify({ t: 'imp-chunk', id: transferId, i: index++, s: decoded }));
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      const tail = decoder.decode();
      if (tail) ref.current?.postMessage(JSON.stringify({ t: 'imp-chunk', id: transferId, i: index++, s: tail }));
      if (read === 0 || (size > 0 && read !== size)) throw new Error('Файл прочитан не полностью.');
      ref.current?.postMessage(JSON.stringify({ t: 'imp-end', id: transferId, chunks: index }));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Не удалось прочитать файл проекта.';
      ref.current?.postMessage(JSON.stringify({ t: 'imp-error', id: transferId, message }));
    } finally {
      try { reader?.close(); } catch { /* файл уже закрыт */ }
    }
  }, []);

  const onMessage = useCallback(async (e: WebViewMessageEvent) => {
    let m: Incoming;
    try {
      m = JSON.parse(e.nativeEvent.data) as Incoming;
    } catch {
      return;
    }
    try {
      if (m.t === 'aud-pick') {
        await pickNativeAudioFile((message) => ref.current?.injectJavaScript('window.__nativeAudioReceive&&window.__nativeAudioReceive(' + JSON.stringify(message) + ');true;'));
      } else if (m.t === 'imp-pick') {
        await pickProjectFile();
      } else if (m.t === 'exp-cancel') {
        if (typeof m.id !== 'string' || m.id !== exportId.current) return;
        exportId.current = null;
        const pendingWrite = writeInFlight.current;
        const cleanup = (async () => {
          if (pendingWrite) {
            try { await pendingWrite; } catch { /* отменяем и удаляем неполный файл */ }
          }
          closeFile();
          deleteTemporary(file.current);
          file.current = null;
          written.current = 0;
          expected.current = 0;
          expectedChunks.current = 0;
          receivedChunks.current = 0;
          exportMeta.current = null;
        })();
        exportCancelCleanup.current = cleanup;
        try {
          await cleanup;
        } finally {
          if (exportCancelCleanup.current === cleanup) exportCancelCleanup.current = null;
        }
      } else if (m.t === 'exp-start') {
        if (exportCancelCleanup.current) await exportCancelCleanup.current;
        if (file.current || handle.current || exportId.current) {
          throw new Error('Предыдущая передача файла ещё не завершена.');
        }
        assertExportTransfer(m.size ?? Number.NaN, m.chunks ?? Number.NaN);
        assertExportTransferId(m.id);
        exportId.current = m.id;
        const kind: 'track' | 'project' = m.kind === 'project' ? 'project' : 'track';
        const mimeType = m.mime || (kind === 'project' ? 'application/vnd.music-master.project+json' : 'audio/wav');
        const safe = safeFileName(String(m.name ?? (kind === 'project' ? 'music-master.mmproj' : 'music-master.wav')), 'music-master.wav');
        const temporaryDirectory = new Directory(Paths.cache, 'MusicMasterAI', 'temporary-exports');
        temporaryDirectory.create({ idempotent: true, intermediates: true });
        const f = new File(temporaryDirectory, safe);
        f.create({ overwrite: true, intermediates: true });
        file.current = f;
        handle.current = f.open(FileMode.WriteOnly);
        written.current = 0;
        expected.current = m.size!;
        expectedChunks.current = m.chunks!;
        receivedChunks.current = 0;
        exportMeta.current = { mimeType, kind };
        run('window.__ack&&window.__ack(-1);');
      } else if (m.t === 'exp-chunk') {
        if (typeof m.id !== 'string' || m.id !== exportId.current) return;
        if (!handle.current || !file.current || typeof m.i !== 'number' ||
            !Number.isSafeInteger(m.i) || m.i !== receivedChunks.current || typeof m.b !== 'string') {
          throw new Error('Нарушен порядок блоков при передаче файла.');
        }
        const bytes = fromBase64(m.b);
        const requiredBytes = expectedExportChunkLength(expected.current, m.i);
        if (bytes.length !== requiredBytes) {
          throw new Error('Размер блока не совпадает с ожидаемым.');
        }
        const activeId = exportId.current;
        const write = handle.current.writeBytes(bytes);
        writeInFlight.current = write;
        try {
          await write;
        } finally {
          if (writeInFlight.current === write) writeInFlight.current = null;
        }
        if (activeId !== exportId.current) return;
        written.current += bytes.length;
        receivedChunks.current += 1;
        run('window.__ack&&window.__ack(' + m.i + ');');
      } else if (m.t === 'exp-end') {
        if (typeof m.id !== 'string' || m.id !== exportId.current) return;
        if (!handle.current || !file.current) {
          throw new Error('Передача файла не была начата.');
        }
        if (written.current !== expected.current || receivedChunks.current !== expectedChunks.current) {
          throw new Error('Файл передался не полностью: количество или размер блоков не совпадает.');
        }
        closeFile();
        const f = file.current;
        file.current = null;
        exportId.current = null;
        const meta = exportMeta.current ?? { mimeType: 'audio/wav', kind: 'track' as const };
        setPendingExport({ file: f, name: f.name, mimeType: meta.mimeType, kind: meta.kind });
        setSaveName(f.name);
        setSaveFolder(meta.kind === 'project' ? 'Projects' : 'Tracks');
        setDestination('phone');
        setSaveError('');
        expected.current = 0;
        expectedChunks.current = 0;
        receivedChunks.current = 0;
        exportMeta.current = null;
        run('window.__ack&&window.__ack(-2);');
      }
    } catch (error) {
      const isTransferMessage = m.t === 'exp-start' || m.t === 'exp-chunk' || m.t === 'exp-end';
      if (isTransferMessage && (typeof m.id !== 'string' || m.id !== exportId.current)) return;
      closeFile();
      deleteTemporary(file.current);
      file.current = null;
      const message = error instanceof Error ? error.message : String(error);
      if (isTransferMessage) {
        exportId.current = null;
        expected.current = 0;
        expectedChunks.current = 0;
        receivedChunks.current = 0;
        exportMeta.current = null;
        const failure = 'Не удалось подготовить файл к сохранению: ' + message.slice(0, 100);
        run('window.__exportError&&window.__exportError(' + JSON.stringify(failure) + ');');
        reportExport(false, failure);
      }
    }
  }, [closeFile, deleteTemporary, pickProjectFile, reportExport, run]);

  if (dead) {
    return (
      <View style={{ flex: 1, padding: 20, gap: 12, justifyContent: 'center', backgroundColor: c.bg }}>
        <T v="h3">Страница студии остановилась</T>
        <T muted>Нажми кнопку, чтобы открыть её заново. Сохранённый проект восстановится.</T>
        <Btn label="Открыть заново" onPress={() => {
          ready.current = false;
          setDead(false);
          setEpoch((n) => n + 1);
        }} />
      </View>
    );
  }

  return (
    <>
      <WebViewWithRef
        key={epoch}
        ref={ref}
        style={{ flex: 1, backgroundColor: c.bg }}
        source={{ html: STUDIO_HTML, baseUrl: BASE_URL }}
        originWhitelist={ALLOWED}
        onShouldStartLoadWithRequest={allow}
        onLoadEnd={() => {
          ready.current = true;
          run('document.documentElement.dataset.theme=' + JSON.stringify(c.darkMode ? 'dark' : 'light') + ';');
          // If the tab blurred before WebView finished loading, stop playback/recording now.
          if (!focusedRef.current) run('window.StudioApp&&window.StudioApp.pause();');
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

      <Modal visible={!!pendingExport} transparent animationType="slide" onRequestClose={cancelExport}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.72)' }}>
          <View style={{ backgroundColor: c.surface, borderTopLeftRadius: 18, borderTopRightRadius: 18, padding: 18, gap: 12, borderWidth: 1, borderColor: c.line }}>
            <T v="eyebrow">{pendingExport?.kind === 'project' ? 'РЕЗЕРВНАЯ КОПИЯ ПРОЕКТА' : 'ЭКСПОРТ АУДИОДОРОЖКИ'}</T>
            <T v="h3">{pendingExport?.kind === 'project' ? 'Сохранить проект' : 'Сохранить трек'}</T>
            <T v="small" muted>{pendingExport?.name} · {pendingExport ? ((pendingExport.file.size ?? 0) / (1024 * 1024)).toFixed(2) + ' МБ' : ''}</T>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Pressable onPress={() => setDestination('phone')} accessibilityRole="button" accessibilityState={{ selected: destination === 'phone' }} style={{ flex: 1, padding: 10, borderWidth: 1, borderColor: destination === 'phone' ? c.accent : c.line, backgroundColor: destination === 'phone' ? c.band : 'transparent', borderRadius: 8 }}>
                <T style={{ textAlign: 'center', fontWeight: '700' }}>На телефоне</T>
              </Pressable>
              <Pressable onPress={() => setDestination('cloud')} accessibilityRole="button" accessibilityState={{ selected: destination === 'cloud' }} style={{ flex: 1, padding: 10, borderWidth: 1, borderColor: destination === 'cloud' ? c.accent : c.line, backgroundColor: destination === 'cloud' ? c.band : 'transparent', borderRadius: 8 }}>
                <T style={{ textAlign: 'center', fontWeight: '700' }}>В облако</T>
              </Pressable>
            </View>
            <View style={{ gap: 5 }}>
              <T v="small">Имя файла</T>
              <TextInput value={saveName} onChangeText={setSaveName} autoCapitalize="none" autoCorrect={false} selectTextOnFocus style={{ borderWidth: 1, borderColor: c.line, color: c.fg, backgroundColor: c.bg, padding: 11, borderRadius: 8 }} />
            </View>
            <View style={{ gap: 5 }}>
              <T v="small">Папка в Documents / Music Master AI</T>
              <TextInput value={saveFolder} onChangeText={setSaveFolder} autoCapitalize="none" autoCorrect={false} placeholder="Tracks или Projects" placeholderTextColor={c.muted} style={{ borderWidth: 1, borderColor: c.line, color: c.fg, backgroundColor: c.bg, padding: 11, borderRadius: 8 }} />
              <T v="small" muted>Можно указать вложенный путь, например Sessions/December. Существующий файл с тем же именем будет заменён только после выбора сохранения.</T>
            </View>
            <T v="small" muted>{destination === 'cloud' ? 'Откроется системное меню. Выбери Google Drive, OneDrive или другое облачное приложение и подтверди загрузку там.' : 'Файл будет сохранён в постоянную папку Documents приложения, а не во временный кэш.'}</T>
            {saveError ? <T v="small" style={{ color: c.danger }}>{saveError}</T> : null}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Btn style={{ flex: 1 }} label="Отмена" disabled={saving} onPress={cancelExport} />
              <Btn style={{ flex: 1 }} kind="ink" label={saving ? 'Сохраняю…' : destination === 'cloud' ? 'Передать в облако' : 'Сохранить на телефон'} disabled={saving || !saveName.trim()} onPress={destination === 'cloud' ? saveToCloud : saveOnPhone} />
            </View>
            <T v="small" muted>Проект и аудиозаписи хранятся отдельно от кэша и не удаляются функцией очистки временных файлов.</T>
          </View>
        </View>
      </Modal>
    </>
  );
}

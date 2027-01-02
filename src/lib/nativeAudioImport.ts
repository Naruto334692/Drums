import { File, FileMode } from 'expo-file-system';
import { AudioMetadataWindowCollector, type AudioMetadata } from './audioMetadata';
import {
  encodeAudioChunk,
  getAudioMimeType,
  NATIVE_AUDIO_CHUNK_BYTES,
  NATIVE_AUDIO_MAX_BYTES,
  NATIVE_AUDIO_PROGRESS_BYTES,
} from './audioImportProtocol';

export interface NativeAudioMessage {
  t: 'aud-start' | 'aud-chunk' | 'aud-progress' | 'aud-end' | 'aud-cancel' | 'aud-error';
  id: string;
  name?: string;
  mime?: string;
  size?: number;
  total?: number;
  i?: number;
  b?: string;
  message?: string;
  metadata?: AudioMetadata;
}

/**
 * Sends a selected document to the embedded Studio/Track page.
 *
 * Some document providers report size=0 even though the file is readable.
 * Treat zero as "unknown" and read until EOF. No fixed 150 MiB cap is applied;
 * safe-integer accounting catches numeric overflow while the OS/device remains
 * responsible for storage and memory availability. The final aud-end message
 * carries the measured size.
 */
export async function pickNativeAudioFile(
  send: (message: NativeAudioMessage) => void,
): Promise<void> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let reader: any = null;

  try {
    const picked = await File.pickFileAsync({ mimeTypes: 'audio/*' });
    if (picked.canceled || !picked.result) {
      send({ t: 'aud-cancel', id });
      return;
    }

    const source = picked.result;
    const name = source.name || 'audio-track';
    const reportedSize = source.size ?? 0;

    if (
      !Number.isSafeInteger(reportedSize) ||
      reportedSize < 0 ||
      reportedSize > NATIVE_AUDIO_MAX_BYTES
    ) {
      throw new Error('Размер аудиофайла превышает точность счётчика JavaScript.');
    }

    reader = source.open(FileMode.ReadOnly);
    send({
      t: 'aud-start',
      id,
      name,
      mime: getAudioMimeType(name),
      size: reportedSize, // 0 means the provider did not report a size.
    });

    let read = 0;
    let index = 0;
    let lastProgress = 0;
    const metadataWindow = new AudioMetadataWindowCollector();

    // Read in bounded chunks. A known provider size is only a stopping hint;
    // unknown sizes are measured to EOF without an arbitrary product byte cap.
    while (true) {
      if (reportedSize > 0 && read >= reportedSize) break;
      const remainingSafeBytes = NATIVE_AUDIO_MAX_BYTES - read;
      if (remainingSafeBytes <= 0) {
        throw new Error('Размер аудиофайла превышает точность счётчика JavaScript.');
      }
      const requested = Math.min(NATIVE_AUDIO_CHUNK_BYTES, remainingSafeBytes);
      const bytes = await reader.readBytes(requested);
      if (bytes.length === 0) break;

      read += bytes.length;
      if (!Number.isSafeInteger(read) || read > NATIVE_AUDIO_MAX_BYTES) {
        throw new Error('Размер аудиофайла превышает точность счётчика JavaScript.');
      }
      if (reportedSize > 0 && read > reportedSize) {
        throw new Error('Размер аудиофайла изменился во время чтения.');
      }

      metadataWindow.append(bytes);

      send({
        t: 'aud-chunk',
        id,
        i: index++,
        b: encodeAudioChunk(bytes),
      });
      if (read - lastProgress >= NATIVE_AUDIO_PROGRESS_BYTES) {
        send({ t: 'aud-progress', id, size: read, total: reportedSize });
        lastProgress = read;
      }
      // Yield between chunks so the UI and WebView bridge remain responsive.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }

    if (read === 0) {
      throw new Error('Выбранный аудиофайл пуст.');
    }
    if (reportedSize > 0 && read !== reportedSize) {
      throw new Error('Аудиофайл прочитан не полностью.');
    }

    if (lastProgress !== read) {
      send({ t: 'aud-progress', id, size: read, total: reportedSize });
    }
    send({ t: 'aud-end', id, i: index, size: read, metadata: metadataWindow.parse(name, read) });
  } catch (error) {
    try {
      send({
        t: 'aud-error',
        id,
        message: error instanceof Error
          ? error.message
          : 'Не удалось прочитать аудиофайл.',
      });
    } catch {
      // The WebView may have been closed while the picker was open.
    }
  } finally {
    try {
      reader?.close();
    } catch {
      // The handle may already have been closed by the platform.
    }
  }
}

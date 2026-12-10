export const EXPORT_TRANSFER_CHUNK_BYTES = 96 * 1024;
export const MAX_EXPORT_TRANSFER_BYTES = 0xFFFFFFFF + 8;
const EXPORT_TRANSFER_ID_PATTERN = /^[a-z0-9-]{1,80}$/i;

export function assertExportTransferId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !EXPORT_TRANSFER_ID_PATTERN.test(value)) {
    throw new Error('Недопустимый идентификатор передачи файла.');
  }
}

export function assertExportTransfer(size: number, chunks: number): void {
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_EXPORT_TRANSFER_BYTES) {
    throw new Error('Недопустимый размер файла экспорта.');
  }
  if (!Number.isSafeInteger(chunks) || chunks <= 0 ||
      chunks !== Math.ceil(size / EXPORT_TRANSFER_CHUNK_BYTES)) {
    throw new Error('Число блоков не соответствует размеру файла.');
  }
}

export function expectedExportChunkLength(size: number, index: number): number {
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_EXPORT_TRANSFER_BYTES) {
    throw new Error('Недопустимый размер файла экспорта.');
  }
  const count = Math.ceil(size / EXPORT_TRANSFER_CHUNK_BYTES);
  if (!Number.isSafeInteger(index) || index < 0 || index >= count) {
    throw new Error('Индекс блока находится вне диапазона.');
  }
  return Math.min(EXPORT_TRANSFER_CHUNK_BYTES, size - index * EXPORT_TRANSFER_CHUNK_BYTES);
}

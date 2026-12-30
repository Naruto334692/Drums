export const EXPORT_TRANSFER_CHUNK_BYTES = 96 * 1024;
/** Transfer size is no longer tied to RIFF's 32-bit field; RF64 uses 64-bit
 * size metadata. JavaScript safe integer precision is the remaining protocol
 * boundary, not a product file-size cap. */
export const MAX_EXPORT_TRANSFER_BYTES = Number.MAX_SAFE_INTEGER;
const EXPORT_TRANSFER_ID_PATTERN = /^[a-z0-9-]{1,80}$/i;

export function assertExportTransferId(value: unknown): asserts value is string {
  if (typeof value !== 'string' || !EXPORT_TRANSFER_ID_PATTERN.test(value)) {
    throw new Error('Недопустимый идентификатор передачи файла.');
  }
}

export function assertExportTransfer(size: number, chunks: number): void {
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_EXPORT_TRANSFER_BYTES) {
    throw new Error('Размер файла экспорта превышает точность счётчика JavaScript.');
  }
  if (!Number.isSafeInteger(chunks) || chunks <= 0 ||
      chunks !== Math.ceil(size / EXPORT_TRANSFER_CHUNK_BYTES)) {
    throw new Error('Число блоков не соответствует размеру файла.');
  }
}

export function expectedExportChunkLength(size: number, index: number): number {
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_EXPORT_TRANSFER_BYTES) {
    throw new Error('Размер файла экспорта превышает точность счётчика JavaScript.');
  }
  const count = Math.ceil(size / EXPORT_TRANSFER_CHUNK_BYTES);
  if (!Number.isSafeInteger(index) || index < 0 || index >= count) {
    throw new Error('Индекс блока находится вне диапазона.');
  }
  return Math.min(EXPORT_TRANSFER_CHUNK_BYTES, size - index * EXPORT_TRANSFER_CHUNK_BYTES);
}

import {
  assertExportTransfer,
  expectedExportChunkLength,
  assertExportTransferId,
  EXPORT_TRANSFER_CHUNK_BYTES,
  MAX_EXPORT_TRANSFER_BYTES,
} from '../src/studio/exportTransfer';

let failures = 0;
function check(name: string, value: boolean): void {
  console.log((value ? 'OK   ' : 'FAIL ') + name);
  if (!value) failures += 1;
}
function rejects(action: () => void): boolean {
  try { action(); return false; } catch { return true; }
}

const size = EXPORT_TRANSFER_CHUNK_BYTES * 2 + 17;
assertExportTransfer(size, 3);
check('transfer header accepts a valid three-block file', true);
check('first block length is bounded to 96 KiB',
  expectedExportChunkLength(size, 0) === EXPORT_TRANSFER_CHUNK_BYTES);
check('middle block length is bounded to 96 KiB',
  expectedExportChunkLength(size, 1) === EXPORT_TRANSFER_CHUNK_BYTES);
check('last block length equals remaining bytes',
  expectedExportChunkLength(size, 2) === 17);
check('single exact-size block is counted once', (() => {
  assertExportTransfer(EXPORT_TRANSFER_CHUNK_BYTES, 1);
  return expectedExportChunkLength(EXPORT_TRANSFER_CHUNK_BYTES, 0) === EXPORT_TRANSFER_CHUNK_BYTES;
})());
check('RF64-sized file transfers above 4 GiB are accepted', (() => {
  const size = 0xFFFFFFFF + 4096;
  assertExportTransfer(size, Math.ceil(size / EXPORT_TRANSFER_CHUNK_BYTES));
  return true;
})());
check('JavaScript safe-integer transfer ceiling is accepted', (() => {
  assertExportTransfer(MAX_EXPORT_TRANSFER_BYTES, Math.ceil(MAX_EXPORT_TRANSFER_BYTES / EXPORT_TRANSFER_CHUNK_BYTES));
  return true;
})());
check('zero-byte files are rejected', rejects(() => assertExportTransfer(0, 0)));
check('unsafe numeric sizes are rejected', rejects(() => assertExportTransfer(Number.MAX_SAFE_INTEGER + 1, 1)));
check('mismatched chunk count is rejected', rejects(() => assertExportTransfer(size, 2)));
check('negative chunk indices are rejected', rejects(() => expectedExportChunkLength(size, -1)));
check('indices after final chunk are rejected', rejects(() => expectedExportChunkLength(size, 3)));
check('valid transfer ids accept generated time/sequence tokens', (() => {
  assertExportTransferId('m2k3f0aa-17');
  return true;
})());
check('empty transfer ids are rejected', rejects(() => assertExportTransferId('')));
check('transfer ids reject protocol punctuation', rejects(() => assertExportTransferId('session/../file')));

if (failures) process.exitCode = 1;
else console.log('All studio export transfer checks passed.');

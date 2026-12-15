import { getPattern } from './course';
import { getLibraryPattern, isLibraryId } from './library';
import type { Pattern } from './types';

/** Ритм курса (№1–76) или упражнение библиотеки (№1001 и дальше) */
export function findPattern(id: number): Pattern | undefined {
  return isLibraryId(id) ? getLibraryPattern(id) : getPattern(id);
}

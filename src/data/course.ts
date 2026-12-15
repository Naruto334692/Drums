import raw from './course.json';
import type { Module, Pattern } from './types';

export const modules = raw.modules as unknown as Module[];
export const patterns = raw.patterns as unknown as Pattern[];

export function getPattern(id: number): Pattern | undefined {
  return patterns.find((p) => p.id === id);
}

export function getModule(id: number): Module | undefined {
  return modules.find((m) => m.id === id);
}

export function patternsOf(moduleId: number): Pattern[] {
  return patterns.filter((p) => p.mod === moduleId);
}

export const ROW_ORDER = ['HH', 'RD', 'SD', 'TM', 'FT', 'BD', 'CR'] as const;

/** Подписи строк на схеме */
export const ROW_TAG: Record<string, string> = {
  HH: 'HH',
  RD: 'RD',
  SD: 'SD',
  TM: 'T1',
  FT: 'FT',
  BD: 'BD',
  CR: 'CR',
  ST: 'R/L',
};

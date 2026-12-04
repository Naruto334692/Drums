export const CACHE_CATEGORIES = [
  { id: 'rendered-audio', title: 'Временные WAV ритмов и упражнений', description: 'Короткие рендеры для проигрывания ритмов. Создаются снова при следующем запуске.' },
  { id: 'temporary-exports', title: 'Временные экспорты студии', description: 'Подготовленные или незавершённые экспорты перед сохранением проекта или WAV.' },
  { id: 'previews', title: 'Предпрослушивания и временные звуки', description: 'Временные аудиофайлы предпрослушивания.' },
] as const;

export type CacheCategoryId = (typeof CACHE_CATEGORIES)[number]['id'];

export function isLegacyLoopCacheName(name: string): boolean {
  const lower = name.toLowerCase();
  if (!lower.startsWith('mm-loop-') || !lower.endsWith('.wav')) return false;
  const numericPart = lower.slice('mm-loop-'.length, -'.wav'.length);
  return numericPart.length > 0 && [...numericPart].every((ch) => ch >= '0' && ch <= '9');
}

export function getManagedCacheCategory(relativePath: string): CacheCategoryId | null {
  let normalized = relativePath.split(String.fromCharCode(92)).join('/');
  while (normalized.startsWith('/')) normalized = normalized.slice(1);
  const parts = normalized.split('/').filter(Boolean);
  if (!parts.length || parts.some((part) => part === '..')) return null;
  const path = parts.join('/');

  if (parts.length === 1 && isLegacyLoopCacheName(parts[0])) return 'rendered-audio';
  if (path.startsWith('MusicMasterAI/render-cache/')) return 'rendered-audio';
  if (path.startsWith('MusicMasterAI/temporary-exports/')) return 'temporary-exports';
  if (path.startsWith('MusicMasterAI/previews/')) return 'previews';
  return null;
}

export function formatCacheBytes(bytes: number): string {
  const value = Number.isFinite(bytes) ? Math.max(0, bytes) : 0;
  if (value < 1024) return Math.round(value).toLocaleString('ru-RU') + ' Б';
  if (value < 1024 * 1024) return (value / 1024).toFixed(1).replace('.', ',') + ' КБ';
  return (value / (1024 * 1024)).toFixed(2).replace('.', ',') + ' МБ';
}

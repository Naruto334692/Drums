export const CACHE_CATEGORIES = [
  {id:'rendered-audio',title:'Временные WAV ритмов и упражнений',description:'Короткие рендеры для проигрывания ритмов. Создаются снова при следующем запуске.'},
  {id:'temporary-exports',title:'Временные экспорты студии',description:'Подготовленные или незавершённые экспорты перед сохранением проекта или WAV.'},
  {id:'previews',title:'Предпрослушивания и временные звуки',description:'Временные аудиофайлы предпрослушивания.'},
] as const;
export type CacheCategoryId=(typeof CACHE_CATEGORIES)[number]['id'];

export function getManagedCacheCategory(relativePath:string):CacheCategoryId|null {
  const path=relativePath.replace(/\\/g,'/').replace(/^\\/+/, '');
  if(!path||path.split('/').some(part=>part==='..'))return null;
  if(/^mm-loop-\\d+\\.wav$/i.test(path))return 'rendered-audio';
  if(path.startsWith('MusicMasterAI/render-cache/'))return 'rendered-audio';
  if(path.startsWith('MusicMasterAI/temporary-exports/'))return 'temporary-exports';
  if(path.startsWith('MusicMasterAI/previews/'))return 'previews';
  return null;
}

export function formatCacheBytes(bytes:number):string {
  const value=Number.isFinite(bytes)?Math.max(0,bytes):0;
  if(value<1024)return Math.round(value).toLocaleString('ru-RU')+' Б';
  if(value<1024*1024)return (value/1024).toFixed(1).replace('.',',')+' КБ';
  return (value/(1024*1024)).toFixed(2).replace('.',',')+' МБ';
}

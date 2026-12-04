import {Directory,File,Paths} from 'expo-file-system';
import {CACHE_CATEGORIES,getManagedCacheCategory,isLegacyLoopCacheName,type CacheCategoryId} from './cachePolicy';

export interface ManagedCacheFile {
  id:string; categoryId:CacheCategoryId; file:File;
  relativePath:string; sizeBytes:number;
}
export interface CacheCategorySnapshot {
  id:CacheCategoryId; title:string; description:string;
  files:ManagedCacheFile[]; totalBytes:number;
}
export interface CacheInventory {
  scannedAt:number; categories:CacheCategorySnapshot[];
  totalFiles:number; totalBytes:number;
}
export interface CacheDeletionResult {removedFiles:number;removedBytes:number;skippedFiles:number;}

function newCategories():Map<CacheCategoryId,CacheCategorySnapshot>{
  return new Map(CACHE_CATEGORIES.map(c=>[c.id,{
    id:c.id,title:c.title,description:c.description,files:[],totalBytes:0
  }]));
}
function addFile(file:File,path:string,map:Map<CacheCategoryId,CacheCategorySnapshot>):void{
  if(!file.exists)return;
  const id=getManagedCacheCategory(path);
  if(!id)return;
  const category=map.get(id);
  if(!category||category.files.some(item=>item.id===file.uri))return;
  const size=Math.max(0,file.size??0);
  category.files.push({id:file.uri,categoryId:id,file,relativePath:path,sizeBytes:size});
  category.totalBytes+=size;
}
function walk(directory:Directory,prefix:string,map:Map<CacheCategoryId,CacheCategorySnapshot>,depth=0):void{
  if(!directory.exists||depth>5)return;
  let items:Array<File|Directory>;
  try{items=directory.list();}catch{return;}
  for(const item of items){
    const path=prefix+'/'+item.name;
    if(item instanceof Directory)walk(item,path,map,depth+1);
    else addFile(item,path,map);
  }
}

/** Only scans explicitly managed temporary folders and legacy root mm-loop-N.wav files. */
export function scanManagedCache():CacheInventory{
  const map=newCategories();
  try{
    for(const item of Paths.cache.list()){
      if(item instanceof File&&/^mm-loop-\d+\.wav$/i.test(item.name)){
        addFile(item,item.name,map);
      }
    }
  }catch{/* cache root unavailable */}
  walk(new Directory(Paths.cache,'MusicMasterAI','render-cache'),'MusicMasterAI/render-cache',map);
  walk(new Directory(Paths.cache,'MusicMasterAI','temporary-exports'),'MusicMasterAI/temporary-exports',map);
  walk(new Directory(Paths.cache,'MusicMasterAI','previews'),'MusicMasterAI/previews',map);
  const categories=CACHE_CATEGORIES.map(c=>map.get(c.id)!);
  return {
    scannedAt:Date.now(),categories,
    totalFiles:categories.reduce((sum,c)=>sum+c.files.length,0),
    totalBytes:categories.reduce((sum,c)=>sum+c.totalBytes,0),
  };
}

/** Deletes only file references included in the user's reviewed selection. */
export function deleteManagedCacheFiles(files:ManagedCacheFile[]):CacheDeletionResult{
  const cacheRoot=Paths.cache.uri.endsWith('/')?Paths.cache.uri:Paths.cache.uri+'/';
  const seen=new Set<string>();
  const result={removedFiles:0,removedBytes:0,skippedFiles:0};
  for(const item of files){
    const category=getManagedCacheCategory(item.relativePath);
    if(!category||category!==item.categoryId||!item.file.uri.startsWith(cacheRoot)||seen.has(item.id)){
      result.skippedFiles++;continue;
    }
    seen.add(item.id);
    try{
      if(!item.file.exists){result.skippedFiles++;continue;}
      item.file.delete();
      result.removedFiles++;
      result.removedBytes+=item.sizeBytes;
    }catch{result.skippedFiles++;}
  }
  return result;
}

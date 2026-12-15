import {formatCacheBytes,getManagedCacheCategory} from '../src/lib/cachePolicy';
let failures=0;
function check(name:string,value:boolean):void{
  console.log((value?'OK   ':'FAIL ')+name);
  if(!value)failures++;
}
check('recognizes old rendered WAV loops',getManagedCacheCategory('mm-loop-15.wav')==='rendered-audio');
check('rejects similarly named unrelated files',getManagedCacheCategory('mm-loop-final.wav')===null&&getManagedCacheCategory('take-mm-loop-2.wav')===null);
check('recognizes only app-owned render folder',getManagedCacheCategory('MusicMasterAI/render-cache/loop.wav')==='rendered-audio');
check('recognizes temporary Studio exports',getManagedCacheCategory('MusicMasterAI/temporary-exports/take.wav')==='temporary-exports');
check('recognizes preview cache',getManagedCacheCategory('MusicMasterAI/previews/preview.wav')==='previews');
check('never classifies Documents projects',getManagedCacheCategory('Documents/Music Master AI/Projects/song.mmproj')===null);
check('never classifies IndexedDB project data',getManagedCacheCategory('IndexedDB/music-master-studio/project')===null);
check('rejects parent directory traversal',getManagedCacheCategory('MusicMasterAI/render-cache/../../Documents/take.wav')===null);
check('formats invalid byte sizes safely',formatCacheBytes(-1)==='0 Б'&&formatCacheBytes(Number.NaN)==='0 Б');
check('formats a megabyte value',formatCacheBytes(2*1024*1024)==='2,00 МБ');
console.log(failures===0?'All cache-safety checks passed.':`Cache-safety checks failed: ${failures}`);
if(failures>0)process.exitCode=1;

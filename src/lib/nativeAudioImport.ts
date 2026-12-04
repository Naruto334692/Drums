import { File, FileMode } from 'expo-file-system';
import {
  encodeAudioChunk,
  getAudioMimeType,
  NATIVE_AUDIO_CHUNK_BYTES,
  NATIVE_AUDIO_MAX_BYTES,
} from './audioImportProtocol';
export interface NativeAudioMessage { t:'aud-start'|'aud-chunk'|'aud-end'|'aud-cancel'|'aud-error'; id:string; name?:string; mime?:string; size?:number; i?:number; b?:string; message?:string; }

export async function pickNativeAudioFile(send:(m:NativeAudioMessage)=>void):Promise<void>{
 const id=String(Date.now())+'-'+Math.random().toString(36).slice(2,8);let reader:any=null;
 try{const picked=await File.pickFileAsync({mimeTypes:'audio/*'});if(picked.canceled||!picked.result){send({t:'aud-cancel',id});return;}
 const source=picked.result,name=source.name||'audio-track',size=source.size??0;
 if(!Number.isFinite(size)||size<=0||size>NATIVE_AUDIO_MAX_BYTES)throw new Error('Размер аудиофайла должен быть от 1 байта до 150 МБ.');
 reader=source.open(FileMode.ReadOnly);send({t:'aud-start',id,name,mime:getAudioMimeType(name),size});
 const chunkSize=NATIVE_AUDIO_CHUNK_BYTES;let read=0,index=0;while(read<size){const bytes=await reader.readBytes(Math.min(chunkSize,size-read));if(!bytes.length)break;read+=bytes.length;send({t:'aud-chunk',id,i:index++,b:encodeAudioChunk(bytes)});await new Promise<void>(resolve=>setTimeout(resolve,0));}
 if(read!==size)throw new Error('Аудиофайл прочитан не полностью.');send({t:'aud-end',id,i:index});
 }catch(error){send({t:'aud-error',id,message:error instanceof Error?error.message:'Не удалось прочитать аудиофайл.'});}
 finally{try{reader?.close();}catch{/* already closed */}}
}
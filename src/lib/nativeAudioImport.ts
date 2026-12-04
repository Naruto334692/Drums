import { File, FileMode } from 'expo-file-system';
export interface NativeAudioMessage { t:'aud-start'|'aud-chunk'|'aud-end'|'aud-cancel'|'aud-error'; id:string; name?:string; mime?:string; size?:number; i?:number; b?:string; message?:string; }
const MIME:Record<string,string>={mp3:'audio/mpeg',wav:'audio/wav',m4a:'audio/mp4',mp4:'audio/mp4',aac:'audio/aac',ogg:'audio/ogg',oga:'audio/ogg',opus:'audio/opus',flac:'audio/flac',aif:'audio/aiff',aiff:'audio/aiff'};
function mimeFor(name:string){return MIME[name.split('.').pop()?.toLowerCase()??'']??'application/octet-stream';}
function b64(bytes:Uint8Array){const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';let out='';for(let i=0;i<bytes.length;i+=3){const a=bytes[i],hb=i+1<bytes.length,hc=i+2<bytes.length,b=hb?bytes[i+1]:0,c=hc?bytes[i+2]:0;out+=chars[a>>2]+chars[((a&3)<<4)|(b>>4)]+(hb?chars[((b&15)<<2)|(c>>6)]:'=')+(hc?chars[c&63]:'=');}return out;}
export async function pickNativeAudioFile(send:(m:NativeAudioMessage)=>void):Promise<void>{
 const id=String(Date.now())+'-'+Math.random().toString(36).slice(2,8);let reader:any=null;
 try{const picked=await File.pickFileAsync({mimeTypes:'audio/*'});if(picked.canceled||!picked.result){send({t:'aud-cancel',id});return;}
 const source=picked.result,name=source.name||'audio-track',size=source.size??0;
 if(!Number.isFinite(size)||size<=0||size>150*1024*1024)throw new Error('Размер аудиофайла должен быть от 1 байта до 150 МБ.');
 reader=source.open(FileMode.ReadOnly);send({t:'aud-start',id,name,mime:mimeFor(name),size});
 const chunkSize=48*1024;let read=0,index=0;while(read<size){const bytes=await reader.readBytes(Math.min(chunkSize,size-read));if(!bytes.length)break;read+=bytes.length;send({t:'aud-chunk',id,i:index++,b:b64(bytes)});await new Promise<void>(resolve=>setTimeout(resolve,0));}
 if(read!==size)throw new Error('Аудиофайл прочитан не полностью.');send({t:'aud-end',id,i:index});
 }catch(error){send({t:'aud-error',id,message:error instanceof Error?error.message:'Не удалось прочитать аудиофайл.'});}
 finally{try{reader?.close();}catch{/* already closed */}}
}
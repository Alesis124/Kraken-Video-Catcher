/* Incremental staging for ordinary direct MP4 downloads. */
(function(root){
'use strict';
async function stage(url,fetcher,writer,progress=()=>{}){
 const parsed=new URL(url);if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)throw Error('URL no compatible');
 const r=await fetcher(url,{});if(!r.ok||r.status===206)throw Error('HTTP '+r.status+' al descargar MP4');
 const type=(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
 if(!['video/mp4','application/octet-stream','binary/octet-stream'].includes(type))throw Error('Respuesta no es MP4 ('+type+')');
 if(!r.body)throw Error('Respuesta sin datos');
 const n=Number(r.headers.get('content-length'));const total=Number.isSafeInteger(n)&&n>0&&!r.headers.get('content-encoding')?n:0;
 let loaded=0, head=new Uint8Array(12), headLen=0;const reader=r.body.getReader();
 try{
  progress(0,total);
  for(;;){const {done,value}=await reader.read();if(done)break;if(!value?.length)continue;
   if(headLen<12){const take=Math.min(12-headLen,value.length);head.set(value.subarray(0,take),headLen);headLen+=take;if(headLen===12&&String.fromCharCode(...head.subarray(4,8))!=='ftyp')throw Error('Cabecera MP4 no reconocida');}
   await writer.write(value);loaded+=value.length;progress(loaded,total);
  }
  if(headLen<12||!loaded||(total&&loaded!==total))throw Error('Descarga MP4 incompleta');
  return loaded;
 }finally{try{await reader.cancel();}catch{}reader.releaseLock();}
}
const api={stage};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KrakenStagedMP4=api;
})(globalThis);

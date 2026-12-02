/* Local conversion of validated clear MPEG-TS to fragmented MP4.
 * No network operations, URL rewriting, authentication or access-control handling. */
(function(root){
'use strict';
function error(message){return Object.assign(Error(message),{code:'HLS_TRANSMUX'});}
function create(muxjs,write,validate){
 if(typeof muxjs?.mp4?.Transmuxer!=='function')throw error('Procesador MPEG-TS mux.js no instalado');
 const tx=new muxjs.mp4.Transmuxer({remux:true,keepOriginalTimestamps:false});
 let init=null,fragments=0,bytes=0,pending=[],disposed=false;
 const equal=(a,b)=>a.length===b.length&&a.every((v,i)=>v===b[i]);
 tx.on('data',event=>pending.push(event));
 async function push(input){
  if(disposed)throw error('Procesador cerrado');
  pending=[];
  try{
   tx.push(input);tx.flush();
   if(pending.length!==1)throw error('Se esperaba un fragmento combinado de audio y vídeo');
   const event=pending[0];
   if(event.type!=='combined')throw error('MPEG-TS requiere pistas H.264 y AAC combinadas');
   const head=event.initSegment,media=event.data;
   if(!(head instanceof Uint8Array)||!(media instanceof Uint8Array)||!media.length)throw error('Salida multimedia vacía');
   validate(head,true);validate(media,false);
   if(init&&!equal(init,head))throw error('Cambio de configuración de pistas no compatible');
   if(!init){init=head.slice();await write(init);bytes+=init.length;}
   await write(media);bytes+=media.length;fragments++;
  }catch(e){if(e.code==='HLS_TRANSMUX')throw e;throw error('Conversión MPEG-TS: '+e.message);}
  finally{pending=[];}
 }
 function finish(){if(!fragments)throw error('No se generaron fragmentos MP4');return {bytes,fragments};}
 function dispose(){if(!disposed){disposed=true;pending=[];tx.dispose?.();}}
 return {push,finish,dispose};
}
const api={create};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KrakenTSTransmux=api;
})(globalThis);

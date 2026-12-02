'use strict';
importScripts('libav-remux.js');
self.onmessage=async({data})=>{
 let av,input,output;
 const logs=[];const originalError=console.error.bind(console);const originalWarn=console.warn.bind(console);
 const capture=(original)=>(...args)=>{logs.push(args.map(String).join(' ').replace(/https?:\/\/[^\s]+/g,'[URL]').slice(0,500));if(logs.length>6)logs.shift();original(...args);};
 console.error=capture(originalError);console.warn=capture(originalWarn);
 try{
  const base=new URL('../vendor/libav/',self.location.href).href.replace(/\/$/,'');
  for(const name of ['libav-default-cli.js','libav-6.11.9.0.2-default-cli.wasm.js','libav-6.11.9.0.2-default-cli.wasm.wasm']){
   const response=await fetch(base+'/'+name);
   if(!response.ok)throw Error('Dependencia LibAV ausente: '+name);
   if(response.body)await response.body.cancel();
  }
  self.LibAV={base};
  importScripts(base+'/libav-default-cli.js');
  self.LibAV.base=base;
  av=await self.LibAV.LibAV({base,noworker:true,nothreads:true,noasm:true,wasmurl:base+'/libav-6.11.9.0.2-default-cli.wasm.wasm'});
  postMessage({type:'initialized'});
  if(data.format==='ts'&&typeof av.av_find_input_format==='function'&&!(await av.av_find_input_format('mpegts')))throw Object.assign(Error('Esta compilación de LibAV no contiene el demultiplexor MPEG-TS'),{code:'LIBAV_MPEGTS_UNAVAILABLE'});
  if(data.probe){await av.terminate();av=null;return;}
  if(data.selfTest||data.memoryTest){
   if(!['ts','mp4'].includes(data.format))throw Error('Formato de prueba inválido');
   const response=await fetch(new URL('../diagnostics/sample.'+data.format,self.location.href));
   if(!response.ok)throw Error('Muestra local ausente');
   const bytes=new Uint8Array(await response.arrayBuffer());
   if(data.memoryTest){const count=await KrakenLibAV.testMemory(av,bytes,data.format);await av.terminate();av=null;postMessage({type:'done',bytes:count});return;}
   const out=new Uint8Array(2*1024*1024);
   const reader={getSize:()=>bytes.length,read:(dest,{at})=>{const part=bytes.subarray(at,at+dest.length);dest.set(part);return part.length;}};
   const writer={write:(src,{at})=>{if(at+src.length>out.length)throw Error('Salida de prueba demasiado grande');out.set(src,at);return src.length;},flush:()=>{}};
   const method=data.format==='mp4'?'remuxPackets':'remux';
   const count=await KrakenLibAV[method](av,reader,writer,()=>{},data.format);
   if(count<16||String.fromCharCode(...out.subarray(4,8))!=='ftyp')throw Error('Salida local no reconocida como MP4');
   await av.terminate();av=null;postMessage({type:'done',bytes:count});return;
  }
  input=await data.input.createSyncAccessHandle();
  output=await data.output.createSyncAccessHandle();
  output.truncate(0);
  let last=0;
  const method=data.format==='mp4'?'remuxPackets':'remux';
  postMessage({type:'method',method});
  const bytes=await KrakenLibAV[method](av,input,output,(loaded,total)=>{if(Date.now()-last>250){last=Date.now();postMessage({type:'progress',loaded,total});}},data.format);
  output.close();output=null;input.close();input=null;
  await av.terminate();av=null;
  postMessage({type:'done',bytes});
 }catch(e){const detail=String(e.message||e)+(logs.length?' | '+logs.join(' | '):'');const code=e.code||(/Unknown input format: ['"]?mpegts/i.test(detail)?'LIBAV_MPEGTS_UNAVAILABLE':undefined);postMessage({type:'error',message:detail,code});}
 finally{console.error=originalError;console.warn=originalWarn;if(input)input.close();if(output)output.close();if(av)await av.terminate();}
};

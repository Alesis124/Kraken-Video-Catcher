chrome.runtime.onConnect.addListener(port=>{
 if(port.name!=='kraken-web-hls')return;
 const controller=new AbortController();let objectUrl,root,name,writer,remuxName,worker,transmux,durationFix;let started=false,disconnected=false,phase='Inicialización LibAV';
 async function cleanup(){if(transmux){transmux.dispose();transmux=null;}if(objectUrl){URL.revokeObjectURL(objectUrl);objectUrl=null;}if(writer){await writer.abort().catch(()=>{});writer=null;}if(worker){worker.terminate();worker=null;}if(root&&name)await root.removeEntry(name).catch(()=>{});if(root&&remuxName)await root.removeEntry(remuxName).catch(()=>{});}
 port.onDisconnect.addListener(()=>{disconnected=true;controller.abort();if(objectUrl)void cleanup();});
 port.onMessage.addListener(async m=>{
  if(m.type==='cancel'){controller.abort();return;}
  if(m.type!=='start'||started)return;started=true;
  try{
   phase='Lectura de playlist HLS';
   root=await (await navigator.storage.getDirectory()).getDirectoryHandle('descargas-temporales',{create:true});name='kraken-'+crypto.randomUUID()+'.mp4';
   const handle=await root.getFileHandle(name,{create:true});writer=await handle.createWritable();
   if(m.direct){
    phase='Descarga MP4 directa';
    await KrakenStagedMP4.stage(m.url,(u,o)=>fetch(u,{...o,signal:controller.signal,credentials:'omit'}),writer,(loaded,total)=>{if(!disconnected)port.postMessage({type:'progress',loaded,total});});
    if(controller.signal.aborted||disconnected)throw Error('Cancelado');
    await writer.close();writer=null;
    if(controller.signal.aborted||disconnected)throw Error('Cancelado');
    phase='Guardado de archivo';
    objectUrl=URL.createObjectURL(await handle.getFile());port.postMessage({type:'ready',url:objectUrl,engine:'MP4 directo'});return;
   }
   async function checkFormat(format,playlist){
    phase='Autoprueba local LibAV ('+format+')';
    if(!disconnected)port.postMessage({type:'notice',message:'Comprobando generación MP4 con muestra local '+format});
    try{await new Promise((resolve,reject)=>{
     worker=new Worker('lib/libav-worker.js');let settled=false;
     const finish=error=>{if(settled)return;settled=true;clearTimeout(timer);controller.signal.removeEventListener('abort',abort);error?reject(error):resolve();};
     const abort=()=>finish(Error('Cancelado'));
     const timer=setTimeout(()=>finish(Error('Autoprueba LibAV: tiempo agotado')),90000);
     controller.signal.addEventListener('abort',abort,{once:true});
     if(controller.signal.aborted){abort();return;}
     worker.onmessage=({data})=>{if(data.type==='done')finish();else if(data.type==='error')finish(Object.assign(Error(data.message),{code:data.code}));};
     worker.onerror=e=>finish(Error(e.message||'Error del worker'));
     worker.postMessage({selfTest:true,format});
    });}catch(e){
     if(KrakenWebHLS.canUseNativeTS(e,format,playlist))throw Object.assign(Error('LibAV no incluye MPEG-TS; disponible motor nativo para HLS estándar'),{code:'HLS_NATIVE_STANDARD'});
     if(e.code==='LIBAV_MPEGTS_UNAVAILABLE'&&format==='ts'){
      if(!globalThis.muxjs)throw Object.assign(Error('LibAV no incluye MPEG-TS y mux.js no está disponible. Revisa el resultado de install.bat / install.sh.'),{code:e.code});
      phase='Autoprueba local mux.js';
      const test=KrakenTSTransmux.create(globalThis.muxjs,()=>{},KrakenWebHLS.validate);
      try{const response=await fetch(chrome.runtime.getURL('diagnostics/sample.ts'));if(!response.ok)throw Error('Muestra local ausente');await test.push(new Uint8Array(await response.arrayBuffer()));test.finish();}finally{test.dispose();}
      if(controller.signal.aborted)throw Error('Cancelado');
      durationFix=KrakenMP4Duration.create();
      transmux=KrakenTSTransmux.create(globalThis.muxjs,async b=>{durationFix.add(b);await writer.write(b);},KrakenWebHLS.validate);
      phase='Descarga y conversión MPEG-TS';
      if(!disconnected)port.postMessage({type:'notice',message:'Motor MPEG-TS: mux.js (conversión incremental)'});
      return;
     }
     throw e;
    }finally{if(worker){worker.terminate();worker=null;}}
    phase='Lectura de playlist y validación de segmentos';
    if(!disconnected)port.postMessage({type:'notice',message:'Autoprueba LibAV correcta; descargando HLS'});
   }
   const collected=await KrakenWebHLS.collect(m.url,(u,options={})=>fetch(u,{...options,signal:controller.signal,credentials:'omit'}),(loaded,total,metrics)=>{if(!disconnected)port.postMessage({type:'progress',loaded,total,metrics,engine:transmux?'mux.js MPEG-TS':null});},64*1024*1024,{write:b=>transmux?transmux.push(b):writer.write(b)},checkFormat);
   if(controller.signal.aborted)throw Error('Cancelado');
   if(transmux){
    phase='Finalización del MP4';transmux.finish();
    const result=durationFix.finish();
    await writer.write({type:'write',position:0,data:result.header});
   }
   await writer.close();writer=null;
   if(disconnected)throw Error('Cancelado');
   if(transmux){transmux.dispose();transmux=null;phase='Guardado de archivo';objectUrl=URL.createObjectURL(await handle.getFile());port.postMessage({type:'ready',url:objectUrl,engine:'mux.js MPEG-TS'});return;}
   phase='Procesamiento multimedia LibAV';
   let finalHandle=handle,engine='HLS fMP4',engineWarning='';
   remuxName='kraken-remux-'+crypto.randomUUID()+'.mp4';
   try{
    const target=await root.getFileHandle(remuxName,{create:true});
    await new Promise((resolve,reject)=>{
     worker=new Worker('lib/libav-worker.js');
     const abort=()=>reject(Error('Cancelado'));
     controller.signal.addEventListener('abort',abort,{once:true});
     if(controller.signal.aborted)abort();
     worker.onmessage=({data})=>{
      if(data.type==='progress'&&!disconnected)port.postMessage({type:'progress',loaded:data.loaded,total:data.total,phase:'libav'});
      if(data.type==='initialized'&&!disconnected)port.postMessage({type:'notice',message:'LibAV WASM inicializado'});
      if(data.type==='method'&&!disconnected)port.postMessage({type:'notice',message:data.method==='remuxPackets'?'LibAV API directa':'LibAV CLI MPEG-TS'});
      if(data.type==='done')resolve();if(data.type==='error')reject(Error(data.message));
     };
     worker.onerror=e=>reject(Error(e.message||'Error del worker LibAV'));
     worker.postMessage({input:handle,output:target,format:collected.format});
    });
    finalHandle=target;engine='LibAV WASM';
   }catch(e){
    if(controller.signal.aborted)throw e;
    throw Error('Procesamiento LibAV: '+e.message);
   }finally{if(worker){worker.terminate();worker=null;}}
   if(controller.signal.aborted||disconnected)throw Error('Cancelado');
   phase='Guardado de archivo';
   const file=await finalHandle.getFile();objectUrl=URL.createObjectURL(file);port.postMessage({type:'ready',url:objectUrl,engine,engineWarning});
  }catch(e){await cleanup();try{port.postMessage({type:'error',message:phase+': '+e.message,code:e.code,cancelled:controller.signal.aborted});}catch{}}
 });
});

'use strict';
const button=document.getElementById('run'), log=document.getElementById('log');
const report=s=>{log.textContent+=s+'\n';};
async function test(root,format){
 const id='kraken-test-'+crypto.randomUUID(), names=[id+'.'+format,id+'-out.mp4'];let worker;
 try {
  const response=await fetch(chrome.runtime.getURL('diagnostics/sample.'+format));if(!response.ok)throw Error('Muestra ausente');
  const input=await root.getFileHandle(names[0],{create:true}),output=await root.getFileHandle(names[1],{create:true});
  const writer=await input.createWritable();await writer.write(await response.arrayBuffer());await writer.close();
  const result=await new Promise((resolve,reject)=>{
   worker=new Worker('lib/libav-worker.js');const timer=setTimeout(()=>reject(Error('Tiempo agotado (90 s)')),90000);
   const finish=(fn,v)=>{clearTimeout(timer);fn(v);};
   worker.onerror=e=>finish(reject,Error(e.message||'Worker error'));
   worker.onmessage=({data})=>{if(data.type==='initialized')report(format+': LibAV inicializado');if(data.type==='method')report(format+': '+data.method);if(data.type==='error')finish(reject,Error(data.message));if(data.type==='done')finish(resolve,data.bytes);};
   worker.postMessage({input,output,format});
  });
  const file=await output.getFile();if(!file.size||file.size!==result)throw Error('Tamaño de salida incoherente');
  const url=URL.createObjectURL(file),video=document.createElement('video');
  try{await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Tiempo agotado leyendo MP4')),15000);video.onloadedmetadata=()=>{clearTimeout(timer);resolve();};video.onerror=()=>{clearTimeout(timer);reject(Error('Brave no reconoce MP4 generado'));};video.preload='metadata';video.src=url;});if(!video.videoWidth)throw Error('No hay pista de vídeo');report(format+': OK '+file.size+' bytes, '+video.videoWidth+'x'+video.videoHeight);}
  finally{video.removeAttribute('src');video.load();URL.revokeObjectURL(url);}
 }finally{if(worker)worker.terminate();for(const n of names)await root.removeEntry(n).catch(()=>{});}
}
async function testMemory(format){
 let worker;
 try{
  const bytes=await new Promise((resolve,reject)=>{
   worker=new Worker('lib/libav-worker.js');
   const timer=setTimeout(()=>reject(Error('Tiempo agotado (90 s)')),90000);
   const finish=(fn,v)=>{clearTimeout(timer);fn(v);};
   worker.onerror=e=>finish(reject,Error(e.message||'Worker error'));
   worker.onmessage=({data})=>{if(data.type==='error')finish(reject,Error(data.message));if(data.type==='done')finish(resolve,data.bytes);};
   worker.postMessage({memoryTest:true,format});
  });
  report(format+' / memoria: OK '+bytes+' bytes');
 }finally{if(worker)worker.terminate();}
}
button.onclick=async()=>{button.disabled=true;log.textContent='';try{const root=await navigator.storage.getDirectory();for(const f of ['ts','mp4']){try{await testMemory(f);}catch(e){report(f+' / memoria: ERROR '+e.message);}try{await test(root,f);}catch(e){report(f+' / OPFS: ERROR '+e.message);}}}catch(e){report('OPFS: '+e.message);}finally{button.disabled=false;}};

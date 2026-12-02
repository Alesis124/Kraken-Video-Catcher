'use strict';
(async()=>{
 const wrapper=require('libav.js/default-cli');
 const av=await wrapper.LibAV({noworker:true});
 try {
  const rc=await av.ffmpeg('-version');
  if(rc!==0) throw Error('LibAV return code '+rc);
  console.log('LibAV inicializado correctamente');
  if(typeof av.av_find_input_format==='function' && !(await av.av_find_input_format('mpegts'))) console.log('Aviso: LibAV no incluye MPEG-TS. HLS convencional podra usar FFmpeg nativo.');
 } finally {await av.terminate();}
})().catch(e=>{console.error(e);process.exitCode=1;});

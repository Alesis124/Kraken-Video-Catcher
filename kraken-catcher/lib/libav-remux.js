/* Local-file remux only. No network access or changes to HLS security checks. */
(function(root){
'use strict';
async function remux(av,input,output,progress=()=>{},format='mp4'){
 if(!['mp4','ts'].includes(format))throw Error('Formato no admitido');
 const inputName='input.'+format;
 const size=input.getSize();
 if(!Number.isSafeInteger(size)||size<=0)throw Error('Entrada vacia o invalida');
 let maxRead=0,written=0,callbackError;
 await av.mkblockreaderdev(inputName,size);
 await av.mkwriterdev('output.mp4');
 av.onblockread=(name,pos,length)=>{
  if(name!==inputName||!Number.isSafeInteger(pos)||pos<0||pos>size||!Number.isSafeInteger(length)||length<=0)throw Error('Lectura LibAV invalida');
  const data=new Uint8Array(Math.min(length,1024*1024,size-pos));
  const n=input.read(data,{at:pos});
  if(n!==data.length)throw Error('Lectura incompleta');
  maxRead=Math.max(maxRead,pos+n);progress(maxRead,size);
  return av.ff_block_reader_dev_send(name,pos,data);
 };
 av.onwrite=(name,pos,data)=>{
  try{
   if(name!=='output.mp4'||!Number.isSafeInteger(pos)||pos<0)throw Error('Escritura LibAV invalida');
   if(output.write(data,{at:pos})!==data.length)throw Error('Escritura incompleta');
   written=Math.max(written,pos+data.length);
  }catch(e){callbackError=e;throw e;}
 };
 // The output device supports seeking. Avoid optional CLI and fragmentation flags.
 const rc=await av.ffmpeg(...remuxArgs(inputName,'output.mp4',format));
 if(callbackError)throw callbackError;
 if(rc!==0||written===0)throw Error('LibAV no pudo generar MP4 (codigo '+rc+(rc===-1414549496?' / AVERROR_OPTION_NOT_FOUND: opción no reconocida':'')+')');
 output.flush();return written;
}
// Packet-based remux for standard local fragmented MP4, with bounded batches.
async function remuxPackets(av,input,output,progress=()=>{}){
 const size=input.getSize();if(!Number.isSafeInteger(size)||size<=0)throw Error('Entrada vacia o invalida');
 const src='input.mp4',dst='output.mp4';let written=0,maxRead=0,ctx=0,oc=0,pb=0,pkt=0,count=0;
 await av.mkblockreaderdev(src,size);await av.mkwriterdev(dst);
 av.onblockread=(name,pos,length)=>{
  if(name!==src||!Number.isSafeInteger(pos)||pos<0||pos>size||!Number.isSafeInteger(length)||length<=0)throw Error('Lectura invalida');
  const data=new Uint8Array(Math.min(length,1024*1024,size-pos));
  if(input.read(data,{at:pos})!==data.length)throw Error('Lectura incompleta');
  maxRead=Math.max(maxRead,pos+data.length);progress(maxRead,size);return av.ff_block_reader_dev_send(name,pos,data);
 };
 av.onwrite=(name,pos,data)=>{if(name!==dst||!Number.isSafeInteger(pos)||pos<0||output.write(data,{at:pos})!==data.length)throw Error('Escritura invalida');written=Math.max(written,pos+data.length);};
 const check=(r,label)=>{if(r<0)throw Error(label+' ('+r+')');};
 try{
  let streams;[ctx,streams]=await av.ff_init_demuxer_file(src);
  const selected=streams.filter(s=>s.codec_type===0||s.codec_type===1);
  if(!selected.some(s=>s.codec_type===0))throw Error('No hay pista de video');
  const indices=new Map(selected.map((s,i)=>[s.index,i]));
  let outStreams;[oc,,pb,outStreams]=await av.ff_init_muxer({filename:dst,format_name:'mp4',open:true,codecpars:true},selected.map(s=>[s.codecpar,s.time_base_num,s.time_base_den]));
  check(await av.avformat_write_header(oc,0),'Cabecera MP4');
  const bases=await Promise.all(outStreams.map(async s=>[await av.AVStream_time_base_num(s),await av.AVStream_time_base_den(s)]));
  pkt=await av.av_packet_alloc();if(!pkt)throw Error('Sin memoria para paquetes');
  for(;;){
   const [rc,groups]=await av.ff_read_frame_multi(ctx,pkt,{limit:1024*1024,unify:true});
   for(const packet of groups[0]||[]){
    const i=indices.get(packet.stream_index);if(i===undefined)continue;
    await av.ff_copyin_packet(pkt,packet);
    const s=selected[i];await av.av_packet_rescale_ts_js(pkt,s.time_base_num,s.time_base_den,bases[i][0],bases[i][1]);
    await av.AVPacket_stream_index_s(pkt,i);
    check(await av.av_interleaved_write_frame(oc,pkt),'Escritura paquete');count++;
   }
   if(rc===av.AVERROR_EOF)break;
   if(rc!==0&&rc!==-av.EAGAIN)throw Error('Lectura paquetes ('+rc+')');
   if(!(groups[0]||[]).length)throw Error('Lectura sin avance');
  }
  if(!count)throw Error('No se encontraron paquetes');
  check(await av.av_write_trailer(oc),'Cierre MP4');output.flush();return written;
 }finally{if(pkt)await av.av_packet_free_js(pkt);if(oc)await av.ff_free_muxer(oc,pb);if(ctx)await av.avformat_close_input_js(ctx);}
}
function remuxArgs(input,output,format){
 if(!['ts','mp4'].includes(format))throw Error('Formato no admitido');
 return [...(format==='ts'?['-f','mpegts']:[]),'-i',input,'-map','0:v:0','-map','0:a?','-c','copy','-f','mp4','-y',output];
}
// Diagnostic only: a tiny bundled sample, never a remote URL or user video.
async function testMemory(av,bytes,format){
 if(!(bytes instanceof Uint8Array)||!bytes.length||bytes.length>2*1024*1024)throw Error('Muestra local inválida');
 const input='diagnostic.'+format,output='diagnostic-out.mp4';
 const args=remuxArgs(input,output,format);
 try{
  await av.writeFile(input,bytes);
  const rc=await av.ffmpeg(...args);
  if(rc!==0)throw Error('Prueba en memoria: código '+rc);
  const result=await av.readFile(output);
  if(result.length<16||String.fromCharCode(...result.subarray(4,8))!=='ftyp')throw Error('Prueba en memoria: salida no reconocida como MP4');
  return result.length;
 }finally{for(const n of [input,output])try{await av.unlink(n);}catch{}}
}
const api={remux,remuxPackets,remuxArgs,testMemory};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KrakenLibAV=api;
})(globalThis);

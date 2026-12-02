/* Independent, bounded clear VOD HLS engine: MPEG-TS and fragmented MP4. */
(function(root){
'use strict';
const unsupported=m=>Object.assign(new Error(m),{code:'UNSUPPORTED_WEB_HLS'});
function resolveHttp(base,s){const u=new URL(s,base);if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw unsupported('URL HTTP(S) no válida');return u;}
function uri(base,s,ext){const u=resolveHttp(base,s);if(!ext.test(u.pathname))throw unsupported('Formato de URL no admitido por el motor web ('+(u.pathname.match(/\.[a-z0-9]{1,12}$/i)?.[0]||'sin extension')+')');return u.href;}

// A media URL is not a filename. Nonstandard paths are accepted only on the
// playlist origin, with bounded binary validation. A mismatched MIME on TS
// requires additional MPEG-TS program-table validation.
function mediaUri(base,s,ext){
 const u=resolveHttp(base,s),standard=ext.test(u.pathname);
 if(!standard&&u.origin!==new URL(base).origin)throw unsupported('Ruta multimedia no convencional fuera del origen de la playlist');
 return {url:u.href,standard};
}
function verifyMediaResponse(r,resource,format){
 if(resource.standard)return {needsProgramProof:false,type:null};
 const type=(r.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
 const types=format==='ts'?['video/mp2t']:['video/mp4','audio/mp4','application/mp4','video/iso.segment'];
 if(r.url&&new URL(r.url).origin!==new URL(resource.url).origin)throw unsupported('Redireccion de segmento no convencional fuera del origen');
 if(!types.includes(type)&&format!=='ts')throw unsupported('Ruta multimedia no convencional: Content-Type '+(type||'ausente')+' no acredita fMP4');
 return {needsProgramProof:!types.includes(type),type};
}
function parse(text,base){
 const l=text.trim().split(/\r?\n/).map(x=>x.trim());if(l[0]!=='#EXTM3U')throw Error('Playlist HLS inválida');
 if(l.some(x=>/^#EXT-X-(?:KEY|SESSION-KEY):/.test(x)))throw unsupported('Contenido cifrado no compatible con el motor web');
 if(l.some(x=>/^#EXT-X-STREAM-INF:/.test(x))){
  if(l.some(x=>/^#EXT-X-MEDIA:/.test(x)))throw unsupported('Pistas independientes requieren motor nativo');
  const variants=[];for(let i=0;i<l.length;i++)if(l[i].startsWith('#EXT-X-STREAM-INF:')){const b=Number(l[i].match(/(?:[:,])BANDWIDTH=(\d+)/)?.[1]||0);const next=l.slice(i+1).find(x=>x&&!x.startsWith('#'));if(!next)throw Error('Variante sin URI');variants.push({url:uri(base,next,/\.m3u8$/i),b});}return {variants:variants.sort((a,b)=>b.b-a.b)};
 }
 if(!l.includes('#EXT-X-ENDLIST')||l.some(x=>/^#EXT-X-(?:KEY|SESSION-KEY|BYTERANGE|DISCONTINUITY|GAP|PART|I-FRAMES-ONLY)(?:[:$]|$)/.test(x)))throw unsupported('HLS no soportado por el motor web');
 const maps=l.filter(x=>x.startsWith('#EXT-X-MAP:'));if(maps.length>1||maps.some(x=>/BYTERANGE/.test(x)))throw unsupported('Se requiere una única inicialización fMP4');
 const map=maps[0]?.match(/URI="([^"]+)"/)?.[1];if(maps.length&&!map)throw Error('Inicialización inválida');
 const segments=[];let duration=null;for(const line of l){if(line.startsWith('#EXTINF:')){duration=Number(line.slice(8).split(',')[0]);}else if(line&&!line.startsWith('#')){if(!Number.isFinite(duration)||duration<=0)throw Error('Segmento sin duración válida');segments.push({...mediaUri(base,line,map?/\.(?:m4s|mp4|fmp4)$/i:/\.ts$/i),duration});duration=null;}}
 if(!segments.length||segments.length>10000)throw unsupported('Número de segmentos no compatible');const initResource=map?mediaUri(base,map,/\.(?:mp4|m4s|fmp4)$/i):null;return {init:initResource?.url||null,initResource,format:map?'mp4':'ts',segments};
}
function validateTS(bytes){if(bytes.length<188*3||bytes.length%188!==0)throw Error("Longitud MPEG-TS inválida");for(let i=0;i<bytes.length;i+=188){if(bytes[i]!==0x47||(bytes[i+3]&0x30)===0)throw Error("Paquete MPEG-TS inválido");}}
// Verify genuine MPEG-TS program tables, not merely sync-byte patterns.
// This deliberately supports complete, CRC-checked PSI sections in a packet.
function validateTSProgram(bytes){
 const programs=new Map(), pmts=new Set();
 function crc(data){let c=0xffffffff;for(const b of data){c^=b<<24;for(let i=0;i<8;i++)c=((c<<1)^((c>>>31)?0x04c11db7:0))>>>0;}return c>>>0;}
 function section(packet){
  if((packet[1]&0x80)||!(packet[1]&0x40)||(packet[3]&0xc0)||!(packet[3]&0x10))return null;
  let off=4;if(packet[3]&0x20)off+=1+packet[4];if(off>=188)return null;
  off+=1+packet[off];if(off+3>188)return null;
  const n=((packet[off+1]&15)<<8)|packet[off+2];if(!(packet[off+1]&0x80)||n<9||n>1021||off+3+n>188)return null;
  const part=packet.subarray(off,off+3+n);return crc(part)===0&&(part[5]&1)?part:null;
 }
 for(let off=0;off<bytes.length;off+=188){const p=bytes.subarray(off,off+188);if((((p[1]&31)<<8)|p[2])!==0)continue;const t=section(p);if(!t||t[0]!==0)continue;for(let i=8;i+4<=t.length-4;i+=4){const program=(t[i]<<8)|t[i+1];const pid=((t[i+2]&31)<<8)|t[i+3];if(program&&pid>0&&pid<8191)programs.set(pid,program);}}
 for(let off=0;off<bytes.length;off+=188){const p=bytes.subarray(off,off+188),pid=((p[1]&31)<<8)|p[2];if(!programs.has(pid))continue;const t=section(p);if(!t||t[0]!==2||t.length<16||((t[3]<<8)|t[4])!==programs.get(pid))continue;const end=t.length-4;let i=12+(((t[10]&15)<<8)|t[11]);while(i+5<=end){const type=t[i],es=((t[i+1]&31)<<8)|t[i+2],len=((t[i+3]&15)<<8)|t[i+4];if(i+5+len>end)break;if([1,2,3,4,0x0f,0x11,0x1b,0x24,0x81,0x87].includes(type)&&es>0&&es<8191)pmts.add(es);i+=5+len;}}
 for(let off=0;off<bytes.length;off+=188){const p=bytes.subarray(off,off+188),pid=((p[1]&31)<<8)|p[2];if(pmts.has(pid)&&!(p[1]&0x80)&&!(p[3]&0xc0)&&(p[3]&0x10))return;}
 throw Error('MPEG-TS sin tablas PAT/PMT y pista multimedia verificables');
}
function validate(bytes,init){let p=0;const types=new Set();const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);while(p+8<=bytes.length){const size=dv.getUint32(p);const type=String.fromCharCode(...bytes.subarray(p+4,p+8));if(size<8||p+size>bytes.length)throw Error('Caja MP4 inválida');types.add(type);p+=size;}if(p!==bytes.length||!(init?types.has('ftyp')&&types.has('moov'):types.has('moof')&&types.has('mdat')))throw Error('Contenido no corresponde a fMP4');}
// Record the failing operation without recording signed URLs or credentials.
function stageError(label,reason,code){return Object.assign(new Error(label+': '+reason),{code});}
async function collect(url,fetcher,progress=()=>{},limit=256*1024*1024,sink=null,beforeSegments=null){
 async function request(u,options,label){
  let r;try{r=await fetcher(u,options);}catch(e){if(e.name==='AbortError')throw e;throw stageError(label,'No se pudo completar la petición (red, CORS o redirección rechazada)','HLS_NETWORK');}
  if(!r.ok)throw stageError(label,'HTTP '+r.status,'HLS_HTTP');return r;
 }
 async function playlist(u,label){const r=await request(u,{},label);let text;try{text=await r.text();}catch(e){if(e.name==='AbortError')throw e;throw stageError(label,'Lectura de respuesta interrumpida','HLS_BODY');}return parse(text,r.url||u);}
 let p=await playlist(url,'Playlist principal');if(p.variants)p=await playlist(p.variants[0].url,'Playlist multimedia');if(!p.segments)throw unsupported('Playlist anidada no compatible');
 if(beforeSegments)await beforeSegments(p.format,p);
 const parts=[];let size=0;const recent=[];
 async function add(resource,init,label){
  const start=performance.now();
  const r=await request(resource.url,resource.standard?{}:{redirect:'error'},label);
  const headersAt=performance.now();
  let verification;try{verification=verifyMediaResponse(r,resource,p.format);}catch(e){if(r.body)await r.body.cancel().catch(()=>{});throw e;}
  if(!r.body)throw stageError(label,'Respuesta sin cuerpo','HLS_BODY');
  const reader=r.body.getReader(), chunks=[];let n=0;
  try{for(;;){let chunk;try{chunk=await reader.read();}catch(e){if(e.name==='AbortError')throw e;throw stageError(label,'Lectura de respuesta interrumpida','HLS_BODY');}const {done,value}=chunk;if(done)break;n+=value.length;if((sink?n:size+n)>limit)throw Error(sink?'Segmento demasiado grande':'Límite del motor web: 256 MiB');chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});}
  const bodyAt=performance.now();
  const bytes=new Uint8Array(n);let offset=0;for(const c of chunks){bytes.set(c,offset);offset+=c.length;}
  try{if(p.format==='ts'){validateTS(bytes);if(verification.needsProgramProof)validateTSProgram(bytes);}else validate(bytes,init);}catch(e){throw Error(label+': Validación binaria HLS ('+p.format+(verification.type?', MIME '+verification.type:'')+'): '+e.message);}
  const validatedAt=performance.now();
  if(sink){try{await sink.write(bytes);}catch(e){if(e.code==='HLS_TRANSMUX')throw stageError(label,e.message,e.code);throw stageError(label,'No se pudo escribir el archivo temporal','HLS_STORAGE');}}else parts.push(bytes);size+=n;
  const end=performance.now();return {bytes:n,waitMs:headersAt-start,bodyMs:bodyAt-headersAt,validateMs:validatedAt-bodyAt,writeMs:end-validatedAt,elapsedMs:end-start};
 }
 const total=p.segments.reduce((a,s)=>a+s.duration,0);let loaded=0;if(p.initResource)await add(p.initResource,true,'Inicialización fMP4');for(let i=0;i<p.segments.length;i++){const s=p.segments[i];const measurement=await add(s,false,'Segmento '+(i+1)+'/'+p.segments.length);loaded+=s.duration;recent.push({...measurement,duration:s.duration});if(recent.length>5)recent.shift();const sum=key=>recent.reduce((a,x)=>a+x[key],0);const seconds=sum('elapsedMs')/1000;const mediaSpeed=seconds>0?sum('duration')/seconds:null;progress(loaded,total,{segment:i+1,segments:p.segments.length,bytesReceived:size,bytesPerSecond:seconds>0?sum('bytes')/seconds:null,mediaSpeed,etaSeconds:recent.length>=3&&mediaSpeed>0?(total-loaded)/mediaSpeed:null,waitMs:sum('waitMs')/recent.length,bodyMs:sum('bodyMs')/recent.length,validateMs:sum('validateMs')/recent.length,writeMs:sum('writeMs')/recent.length});}return sink?{size,format:p.format}:new Blob(parts,{type:p.format==='ts'?'video/mp2t':'video/mp4'});
}
function canUseNativeTS(error,format,playlist){return error?.code==='LIBAV_MPEGTS_UNAVAILABLE'&&format==='ts'&&Array.isArray(playlist?.segments)&&playlist.segments.length>0&&playlist.segments.every(s=>s.standard);}
const api={resolveHttp,parse,validate,validateTS,validateTSProgram,collect,verifyMediaResponse,canUseNativeTS};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KrakenWebHLS=api;
})(globalThis);

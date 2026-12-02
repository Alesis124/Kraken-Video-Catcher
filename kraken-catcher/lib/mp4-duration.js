/* Finalize durations in a locally generated fragmented MP4.
 * Does not perform networking or modify input/access validation. */
(function(root){
'use strict';
function fail(s){throw Error('Duración MP4: '+s);}
function view(b){return new DataView(b.buffer,b.byteOffset,b.byteLength);}
function boxes(b,start=0,end=b.length){
 const d=view(b),out=[];let p=start;
 while(p<end){
  if(end-p<8)fail('cabecera de caja incompleta');
  let n=d.getUint32(p),h=8;const type=String.fromCharCode(...b.subarray(p+4,p+8));
  if(n===1){if(end-p<16)fail('tamaño incompleto');n=Number(d.getBigUint64(p+8));h=16;}
  else if(n===0)n=end-p;
  if(!Number.isSafeInteger(n)||n<h||n>end-p)fail('tamaño de caja inválido');
  out.push({type,start:p+h,end:p+n});p+=n;
 }
 return out;
}
function child(b,p,t){return boxes(b,p.start,p.end).find(x=>x.type===t);}
function required(b,p,t){const x=child(b,p,t);if(!x)fail('falta '+t);return x;}
function full(d,x,min=4){if(x.end-x.start<min)fail(x.type+' incompleta');return d.getUint8(x.start);}
function u32(d,x,p){if(p+4>x.end)fail(x.type+' truncada');return d.getUint32(p);}
function u64(d,x,p){if(p+8>x.end)fail(x.type+' truncada');return d.getBigUint64(p);}
function timeHeader(d,x,track=false){
 const v=full(d,x);if(v!==0&&v!==1)fail('versión '+x.type+' no admitida');
 const p=x.start+(v===0?12:20),offset=p+(track?8:4);
 const scale=track?null:u32(d,x,p);
 if(!track&&!scale)fail('escala temporal nula');
 if(v===0)u32(d,x,offset);else u64(d,x,offset);
 return {scale,offset,version:v,id:track?u32(d,x,p):null};
}
function create(){
 let init=null,movie=null;const tracks=new Map(),defaults=new Map();
 function add(b){
  const d=view(b),top=boxes(b);
  if(!init){
   const moov=top.find(x=>x.type==='moov');if(!moov)fail('falta inicialización');
   init=new Uint8Array(b);movie=timeHeader(d,required(b,moov,'mvhd'));
   for(const t of boxes(b,moov.start,moov.end).filter(x=>x.type==='trak')){
    const tk=timeHeader(d,required(b,t,'tkhd'),true),md=timeHeader(d,required(b,required(b,t,'mdia'),'mdhd'));
    if(tracks.has(tk.id))fail('ID de pista duplicado');
    tracks.set(tk.id,{tk,md,decodeEnd:0n,presentEnd:0n,seen:false});
   }
   const mvex=child(b,moov,'mvex');if(mvex)for(const t of boxes(b,mvex.start,mvex.end).filter(x=>x.type==='trex')){full(d,t,24);defaults.set(u32(d,t,t.start+4),u32(d,t,t.start+12));}
   if(!tracks.size)fail('sin pistas');return;
  }
  for(const moof of top.filter(x=>x.type==='moof'))for(const traf of boxes(b,moof.start,moof.end).filter(x=>x.type==='traf')){
   const tf=required(b,traf,'tfhd'),td=required(b,traf,'tfdt');full(d,tf,8);
   const flags=u32(d,tf,tf.start)&0xffffff,id=u32(d,tf,tf.start+4),track=tracks.get(id);
   if(!track)fail('pista desconocida');
   let p=tf.start+8,def=defaults.get(id)||0;
   if(flags&1)p+=8;if(flags&2)p+=4;if(flags&8){def=u32(d,tf,p);p+=4;}if(flags&16)p+=4;if(flags&32)p+=4;
   if(p>tf.end)fail('tfhd truncada');
   const ver=full(d,td);if(ver!==0&&ver!==1)fail('versión tfdt no admitida');
   let ts=ver===1?u64(d,td,td.start+4):BigInt(u32(d,td,td.start+4));
   for(const tr of boxes(b,traf.start,traf.end).filter(x=>x.type==='trun')){
    const v=full(d,tr,8),f=u32(d,tr,tr.start)&0xffffff,count=u32(d,tr,tr.start+4);
    if(v!==0&&v!==1)fail('versión trun no admitida');
    let q=tr.start+8;if(f&1)q+=4;if(f&4)q+=4;
    const stride=4*[0x100,0x200,0x400,0x800].filter(k=>f&k).length;
    if(q>tr.end||count>10000000||q+count*stride>tr.end)fail('trun inválida');
    for(let i=0;i<count;i++){
     let dur=def;if(f&0x100){dur=u32(d,tr,q);q+=4;}if(f&0x200)q+=4;if(f&0x400)q+=4;
     let cto=0;if(f&0x800){cto=v===1?d.getInt32(q):u32(d,tr,q);q+=4;}
     if(!dur)fail('muestra sin duración');
     const end=ts+BigInt(dur),ptsEnd=end+BigInt(cto);
     if(end>track.decodeEnd)track.decodeEnd=end;if(ptsEnd>track.presentEnd)track.presentEnd=ptsEnd;
     track.seen=true;ts=end;
    }
   }
  }
 }
 function finish(){
  if(!init)fail('sin inicialización');const d=view(init);let max=0n;
  const convert=(n,from,to)=>(n*BigInt(to)+BigInt(from)-1n)/BigInt(from);
  function put(h,n){
   // A v0 duration may overflow for very long files; leave its original
   // unknown-duration marker rather than wrap or shift existing fragments.
   if(h.version===0){if(n<0xffffffffn)d.setUint32(h.offset,Number(n));}
   else if(n<0xffffffffffffffffn)d.setBigUint64(h.offset,n);
  }
  for(const t of tracks.values()){
   if(!t.seen)fail('pista sin muestras');
   const mediaEnd=t.decodeEnd>t.presentEnd?t.decodeEnd:t.presentEnd;
   const movieEnd=convert(mediaEnd,t.md.scale,movie.scale);
   put(t.md,mediaEnd);put(t.tk,movieEnd);if(movieEnd>max)max=movieEnd;
  }
  put(movie,max);return {header:init,duration:Number(max)/movie.scale};
 }
 return {add,finish};
}
const api={create};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KrakenMP4Duration=api;
})(globalThis);

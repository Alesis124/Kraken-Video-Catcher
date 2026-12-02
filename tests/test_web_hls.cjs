const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path');
const h=require('../kraken-catcher/lib/web-hls.js');
const base='https://example.test/test.m3u8';
const pl='#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:1,\npart.m4s\n#EXT-X-ENDLIST';
test('clear fMP4 playlist',()=>assert.equal(h.parse(pl,base).segments[0].url,'https://example.test/part.m4s'));
test('reject encryption, live and nonstandard cross-origin URLs',()=>{for(const t of [pl.replace('part.m4s','https://other.test/part.bin'),pl.replace('#EXTINF','#EXT-X-KEY:METHOD=AES-128\n#EXTINF'),pl.replace('#EXT-X-ENDLIST','')])assert.throws(()=>h.parse(t,base));});
test('reject invalid media bytes',()=>assert.throws(()=>h.validate(new Uint8Array(20),false)));
test('assemble actual generated HLS fixture',{skip:!process.env.KRAKEN_FIXTURE},async()=>{const dir=process.env.KRAKEN_FIXTURE;let progress=[];const b=await h.collect(base,async u=>new Response(await fs.readFile(path.join(dir,new URL(u).pathname.split('/').pop()))),(a,b)=>progress.push([a,b]));assert.ok(b.size>1000);assert.equal(progress.at(-1)[0],progress.at(-1)[1]);await fs.writeFile(path.join(dir,'result.mp4'),Buffer.from(await b.arrayBuffer()));});
test('incremental sink does not retain whole video and enforces per-segment limit',async()=>{const box=t=>Uint8Array.from([0,0,0,8,...Buffer.from(t)]);const init=Buffer.concat([box('ftyp'),box('moov')]);const seg=Buffer.concat([box('moof'),box('mdat')]);let writes=0;const result=await h.collect(base,async u=>new Response(u.endsWith('.m3u8')?pl.replace('#EXT-X-ENDLIST','#EXTINF:1,\npart.m4s\n#EXT-X-ENDLIST'):u.endsWith('init.mp4')?init:seg),()=>{},16,{write:async b=>{assert.equal(b.length,16);writes++;}});assert.equal(writes,3);assert.equal(result.size,48);});
test('real HLS fixture written incrementally to disk',{skip:!process.env.KRAKEN_FIXTURE},async()=>{const dir=process.env.KRAKEN_FIXTURE;const out=await fs.open(path.join(dir,'incremental.mp4'),'w');try{const result=await h.collect(base,async u=>new Response(await fs.readFile(path.join(dir,new URL(u).pathname.split('/').pop()))),()=>{},64*1024*1024,{write:async b=>{await out.writeFile(b);}});assert.equal(result.size,(await out.stat()).size);}finally{await out.close();}});
test('standard MPEG-TS VOD without initialization',async()=>{const playlist='#EXTM3U\n#EXTINF:4,\npart.ts\n#EXT-X-ENDLIST';const bytes=new Uint8Array(188*3);for(let i=0;i<bytes.length;i+=188){bytes[i]=0x47;bytes[i+3]=0x10;}const p=h.parse(playlist,base);assert.equal(p.format,'ts');assert.equal(p.init,null);const out=await h.collect(base,async u=>new Response(u.endsWith('.m3u8')?playlist:bytes));assert.equal(out.size,bytes.length);assert.equal(out.type,'video/mp2t');assert.throws(()=>h.validateTS(new Uint8Array(564)));assert.equal(h.parse(playlist.replace('part.ts','part.bin'),base).segments[0].standard,false);});

test('HTTP URL policy rejects credentials and non-http protocols',()=>{for(const u of ['file:///tmp/a.ts','https://user:pass@example.test/a.ts','data:text/plain,x'])assert.throws(()=>h.resolveHttp(base,u));assert.equal(h.resolveHttp(base,'part.ts').href,'https://example.test/part.ts');});
test('real generated MPEG-TS fixture',{skip:!process.env.KRAKEN_TS_FIXTURE},async()=>{const dir=process.env.KRAKEN_TS_FIXTURE;const out=await fs.open(path.join(dir,'result.ts'),'w');try{const result=await h.collect(base,async u=>new Response(await fs.readFile(path.join(dir,new URL(u).pathname.split('/').pop()))),()=>{},64*1024*1024,{write:async b=>out.writeFile(b)});assert.equal(result.format,'ts');assert.equal(result.size,(await out.stat()).size);}finally{await out.close();}});

const tsPlaylist='#EXTM3U\n#EXTINF:4,\nmedia\n#EXT-X-ENDLIST';
function tsBytes(){const b=new Uint8Array(188*3);for(let i=0;i<b.length;i+=188){b[i]=0x47;b[i+3]=0x10;}return b;}
test('same-origin extensionless media requires matching MIME and valid MPEG-TS',async()=>{
 let requests=0;const out=await h.collect(base,async(u,opts)=>{if(!requests++)return new Response(tsPlaylist);assert.equal(opts.redirect,'error');return new Response(tsBytes(),{headers:{'Content-Type':'video/mp2t'}});});assert.equal(out.size,564);
});
test('mismatched MIME rejects sync-only packets without valid program tables',async()=>{
 for(const type of ['font/woff2','application/javascript','application/octet-stream',''])await assert.rejects(h.collect(base,async u=>u===base?new Response(tsPlaylist):new Response(tsBytes(),{headers:{'Content-Type':type}})),/PAT\/PMT/);
});
test('claimed multimedia MIME still requires correct bytes',async()=>{
 await assert.rejects(h.collect(base,async u=>u===base?new Response(tsPlaylist):new Response(new Uint8Array(564),{headers:{'Content-Type':'video/mp2t'}})),/Validación binaria/);
});
test('nonstandard fMP4 init and segment use matching MIME and structure',async()=>{
 const box=t=>Uint8Array.from([0,0,0,8,...Buffer.from(t)]);const init=Buffer.concat([box('ftyp'),box('moov')]),seg=Buffer.concat([box('moof'),box('mdat')]);
 const out=await h.collect(base,async u=>u===base?new Response(pl.replace('init.mp4','initial').replace('part.m4s','fragment')):new Response(u.endsWith('initial')?init:seg,{headers:{'Content-Type':'video/mp4'}}));assert.equal(out.size,32);
});

const realTS=()=>fs.readFile(path.join(__dirname,'../kraken-catcher/diagnostics/sample.ts'));
test('genuine local MPEG-TS with mislabeled MIME is recognized by program tables',async()=>{
 const bytes=await realTS();h.validateTS(bytes);h.validateTSProgram(bytes);
 const out=await h.collect(base,async u=>u===base?new Response(tsPlaylist):new Response(bytes,{headers:{'Content-Type':'application/octet-stream'}}));
 assert.equal(out.size,bytes.length);
});
test('actual font and text never pass MPEG-TS verification',async()=>{
 for(const body of [Buffer.concat([Buffer.from('wOF2'),Buffer.alloc(560)]),Buffer.from('WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nTest')]){
  await assert.rejects(h.collect(base,async u=>u===base?new Response(tsPlaylist):new Response(body,{headers:{'Content-Type':'font/woff2'}})),/Validación binaria/);
 }
});
test('mislabeled local MPEG-TS remains subject to per-segment limits',async()=>{
 const bytes=await realTS();await assert.rejects(h.collect(base,async u=>u===base?new Response(tsPlaylist):new Response(bytes,{headers:{'Content-Type':'application/octet-stream'}}),()=>{},1024,{write:()=>{throw Error('must not write')}}),/Segmento demasiado grande/);
});

test('network failure identifies segment ordinal without exposing signed URL; stops immediately',async()=>{
 const playlist='#EXTM3U\n#EXTINF:4,\none.ts\n#EXTINF:4,\ntwo.ts?token=secret\n#EXTINF:4,\nthree.ts\n#EXT-X-ENDLIST';let requests=0;const progress=[];
 await assert.rejects(h.collect(base,async u=>{requests++;if(u===base)return new Response(playlist);if(u.includes('two.ts'))throw Error('network error '+u);return new Response(tsBytes());},(a,b)=>progress.push([a,b])),e=>e.code==='HLS_NETWORK'&&e.message.includes('Segmento 2/3')&&!e.message.includes('secret'));
 assert.equal(requests,3);assert.deepEqual(progress,[[4,12]]);
});
test('reports HTTP status and stops on denial without retry',async()=>{
 let requests=0;await assert.rejects(h.collect(base,async()=>{requests++;return new Response('',{status:403});}),e=>e.code==='HLS_HTTP'&&e.message.includes('HTTP 403'));assert.equal(requests,1);
});
test('distinguishes interrupted response body from request failure',async()=>{
 const playlist='#EXTM3U\n#EXTINF:4,\none.ts\n#EXT-X-ENDLIST';await assert.rejects(h.collect(base,async u=>u===base?new Response(playlist):new Response(new ReadableStream({start(c){c.error(Error('network error'));}}))),e=>e.code==='HLS_BODY'&&e.message.includes('Segmento 1/1'));
});
test('reports disk failure separately',async()=>{
 const playlist='#EXTM3U\n#EXTINF:4,\none.ts\n#EXT-X-ENDLIST';await assert.rejects(h.collect(base,async u=>new Response(u===base?playlist:tsBytes()),()=>{},1024,{write:async()=>{throw Error('disk full');}}),e=>e.code==='HLS_STORAGE');
});

test('progress reports bounded recent phase timing and cumulative bytes',async()=>{
 const playlist='#EXTM3U\n'+Array.from({length:6},(_,i)=>`#EXTINF:4,\npart${i}.ts`).join('\n')+'\n#EXT-X-ENDLIST';const metrics=[];
 await h.collect(base,async u=>new Response(u===base?playlist:tsBytes()),(a,b,m)=>metrics.push(m));
 assert.equal(metrics.length,6);assert.equal(metrics[5].bytesReceived,6*564);assert.equal(metrics[5].segment,6);assert.equal(metrics[5].segments,6);assert.equal(metrics[5].etaSeconds,0);assert.equal(metrics[0].etaSeconds,null);for(const k of ['waitMs','bodyMs','validateMs','writeMs'])assert.ok(metrics[5][k]>=0);
});

test('local format check runs before any media request and prevents transfer on failure',async()=>{let calls=0;await assert.rejects(h.collect(base,async()=>{calls++;return new Response(pl);},()=>{},16,null,async format=>{assert.equal(format,'mp4');throw Error('local test failed');}),/local test failed/);assert.equal(calls,1);});

test('native TS fallback is limited to a missing local demuxer and conventional segments',()=>{
 const p=h.parse('#EXTM3U\n#EXTINF:4,\none.ts\n#EXT-X-ENDLIST',base);
 const missing={code:'LIBAV_MPEGTS_UNAVAILABLE'};
 assert.equal(h.canUseNativeTS(missing,'ts',p),true);
 for(const code of ['HLS_HTTP','HLS_NETWORK','HLS_BODY','HLS_STORAGE','UNSUPPORTED_WEB_HLS'])assert.equal(h.canUseNativeTS({code},'ts',p),false);
 assert.equal(h.canUseNativeTS(missing,'mp4',p),false);
 assert.equal(h.canUseNativeTS(missing,'ts',h.parse('#EXTM3U\n#EXTINF:4,\npart.bin\n#EXT-X-ENDLIST',base)),false);
});
test('preflight receives playlist before fetching any media segment',async()=>{
 let requests=0;
 await assert.rejects(h.collect(base,async()=>{requests++;return new Response('#EXTM3U\n#EXTINF:4,\none.ts\n#EXT-X-ENDLIST');},()=>{},1024,null,(format,p)=>{assert.equal(format,'ts');assert.equal(p.segments.length,1);throw Error('demuxer unavailable');}),/demuxer unavailable/);
 assert.equal(requests,1);
});

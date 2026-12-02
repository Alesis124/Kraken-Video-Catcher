const test=require('node:test'),assert=require('node:assert/strict');
const {remux}=require('../kraken-catcher/lib/libav-remux.js');
function fixture(rc=0){
 const size=5*1024**3, offset=size-4;
 let read,write,flush=false;
 const input={getSize:()=>size,read:(b,{at})=>{read=at;b.fill(42);return b.length;}};
 const output={write:(b,{at})=>{write=at;return b.length;},flush:()=>{flush=true;}};
 const av={mkblockreaderdev:async(n,s)=>assert.equal(s,size),mkwriterdev:async()=>{},ff_block_reader_dev_send:async(n,p,b)=>assert.equal(b.length,4),ffmpeg:async function(...args){assert.ok(args.includes('copy'));await this.onblockread('input.mp4',offset,4);this.onwrite('output.mp4',offset,new Uint8Array(4));return rc;}};
 return {av,input,output,size,offset,verify:()=>{assert.equal(read,offset);assert.equal(write,offset);assert.ok(flush);}};
}
test('LibAV remux adapter handles offsets beyond 4 GiB without allocating entire file',async()=>{const f=fixture();assert.equal(await remux(f.av,f.input,f.output),f.size);f.verify();});
test('LibAV nonzero return is an error',async()=>{const f=fixture(1);await assert.rejects(remux(f.av,f.input,f.output),/codigo 1/);});
test('empty input rejected',async()=>{const f=fixture();f.input.getSize=()=>0;await assert.rejects(remux(f.av,f.input,f.output),/vacia/);});
test('direct packet API maps streams, rescales timestamps and writes bounded batches',async()=>{
 const {remuxPackets}=require('../kraken-catcher/lib/libav-remux.js');let reads=0,packets=0,flush=false;
 const av={AVERROR_EOF:-123,EAGAIN:11,mkblockreaderdev:async()=>{},mkwriterdev:async()=>{},ff_init_demuxer_file:async()=>[1,[{index:4,codec_type:0,codecpar:9,time_base_num:1,time_base_den:1000},{index:5,codec_type:3}]],ff_init_muxer:async(o,s)=>{assert.deepEqual(s,[[9,1,1000]]);return [2,3,4,[5]];},avformat_write_header:async()=>0,AVStream_time_base_num:async()=>1,AVStream_time_base_den:async()=>90000,av_packet_alloc:async()=>6,ff_read_frame_multi:async(c,p,o)=>{assert.equal(o.limit,1048576);return reads++?[ -123,{0:[]}]:[-11,{0:[{stream_index:4},{stream_index:5}]}];},ff_copyin_packet:async()=>{},av_packet_rescale_ts_js:async(...a)=>assert.deepEqual(a,[6,1,1000,1,90000]),AVPacket_stream_index_s:async(p,i)=>assert.equal(i,0),av_interleaved_write_frame:async()=>{packets++;return 0;},av_write_trailer:async function(){this.onwrite('output.mp4',0,new Uint8Array(8));return 0;},av_packet_free_js:async()=>{},ff_free_muxer:async()=>{},avformat_close_input_js:async()=>{}};
 assert.equal(await remuxPackets(av,{getSize:()=>10},{write:b=>b.length,flush:()=>{flush=true;}}),8);assert.equal(packets,1);assert.ok(flush);
});

test('CLI option-not-found is decoded without changing network policy',async()=>{const f=fixture(-1414549496);await assert.rejects(remux(f.av,f.input,f.output),/AVERROR_OPTION_NOT_FOUND/);});
test('local remux does not use optional stdin or fragmentation flags',async()=>{const f=fixture();const old=f.av.ffmpeg;f.av.ffmpeg=async function(...args){assert.ok(!args.includes('-nostdin'));assert.ok(!args.includes('-movflags'));return old.apply(this,args);};await remux(f.av,f.input,f.output);});

test('standard MPEG-TS uses explicit demuxer before input',()=>{
 const {remuxArgs}=require('../kraken-catcher/lib/libav-remux.js');
 assert.deepEqual(remuxArgs('input.ts','output.mp4','ts').slice(0,4),['-f','mpegts','-i','input.ts']);
 assert.equal(remuxArgs('input.mp4','output.mp4','mp4')[0],'-i');
});
test('local memory probe uses real virtual files and cleans up',async()=>{
 const {testMemory}=require('../kraken-catcher/lib/libav-remux.js');let deleted=[];
 const av={writeFile:async(n,b)=>{assert.equal(n,'diagnostic.ts');assert.equal(b.length,188);},ffmpeg:async(...a)=>{assert.deepEqual(a.slice(0,2),['-f','mpegts']);return 0;},readFile:async()=>new Uint8Array([0,0,0,16,102,116,121,112,0,0,0,0,0,0,0,0]),unlink:async n=>deleted.push(n)};
 assert.equal(await testMemory(av,new Uint8Array(188),'ts'),16);assert.equal(deleted.length,2);
});
test('local memory probe reports missing demuxer or invalid input rather than success',async()=>{
 const {testMemory}=require('../kraken-catcher/lib/libav-remux.js');let deleted=[];
 const av={writeFile:async()=>{},ffmpeg:async()=>-1094995529,unlink:async n=>deleted.push(n)};
 await assert.rejects(testMemory(av,new Uint8Array(188),'ts'),/1094995529/);assert.equal(deleted.length,2);
});

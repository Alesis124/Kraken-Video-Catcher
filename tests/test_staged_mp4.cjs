const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {stage}=require('../kraken-catcher/lib/staged-mp4.js');
const sample=fs.readFileSync(path.join(__dirname,'../kraken-catcher/diagnostics/sample.mp4'));
const url='https://example.test/own-video.mp4';
function response(chunks,headers,status=200){return new Response(new ReadableStream({start(c){for(const x of chunks)c.enqueue(x);c.close();}}),{status,headers});}
test('direct MP4 written incrementally, preserves bytes and progress',async()=>{
 const writes=[],updates=[];
 const n=await stage(url,async()=>response([sample.subarray(0,5),sample.subarray(5,1500),sample.subarray(1500)],{'content-type':'video/mp4','content-length':String(sample.length)}),{write:async x=>writes.push(Buffer.from(x))},(n,t)=>updates.push([n,t]));
 assert.equal(n,sample.length);assert.equal(writes.length,3);assert.deepEqual(Buffer.concat(writes),sample);assert.deepEqual(updates.at(-1),[sample.length,sample.length]);
});
test('unknown size stays unknown while actual bytes advance',async()=>{
 const updates=[];await stage(url,async()=>response([sample],{'content-type':'video/mp4'}),{write:async()=>{}},(n,t)=>updates.push([n,t]));assert.deepEqual(updates.at(-1),[sample.length,0]);
});
test('reject HTML, incomplete body, partial response and invalid header',async()=>{
 for(const r of [response([sample],{'content-type':'text/html'}),response([sample],{'content-type':'video/mp4','content-length':String(sample.length+1)}),response([sample],{'content-type':'video/mp4'},206),response([Buffer.alloc(24)],{'content-type':'video/mp4'})])await assert.rejects(stage(url,async()=>r,{write:async()=>{}}));
});

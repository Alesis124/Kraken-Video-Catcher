const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../kraken-catcher/lib/mp4-duration.js');
const box=(t,...parts)=>{const b=Buffer.concat(parts),h=Buffer.alloc(8);h.writeUInt32BE(b.length+8);h.write(t,4);return Buffer.concat([h,b]);};
const ints=(...a)=>{const b=Buffer.alloc(4*a.length);a.forEach((v,i)=>b.writeUInt32BE(v,i*4));return b;};
const full=(flags,...a)=>ints(flags,...a);
const init=Buffer.concat([box('ftyp'),box('moov',box('mvhd',full(0,0,0,90000,0xffffffff)),box('trak',box('tkhd',full(0,0,0,1,0,0xffffffff)),box('mdia',box('mdhd',full(0,0,0,90000,0xffffffff)))),box('trak',box('tkhd',full(0,0,0,2,0,0xffffffff)),box('mdia',box('mdhd',full(0,0,0,48000,0xffffffff)))))]);
function frag(id,base,duration,offset=0){return box('moof',box('traf',box('tfhd',full(0,id)),box('tfdt',full(0,base)),box('trun',full(0x900,1,duration,offset))));}
test('replaces unknown durations with observed media timing using each timescale',()=>{
 const d=create();d.add(init);d.add(frag(1,0,90000));d.add(frag(2,0,48000));d.add(frag(1,90000,90000,9000));d.add(frag(2,48000,48000));
 const r=d.finish(),b=Buffer.from(r.header);assert.equal(r.duration,2.1);
 assert.equal(b.readUInt32BE(b.indexOf('mvhd')+20),189000);
 assert.equal(b.readUInt32BE(b.indexOf('mdhd')+20),189000);
 assert.equal(b.readUInt32BE(b.lastIndexOf('mdhd')+20),96000);
 assert.equal(b.readUInt32BE(b.lastIndexOf('tkhd')+24),180000);
 assert.equal(b.length,init.length);assert.equal(init.readUInt32BE(init.indexOf('mvhd')+20),0xffffffff);
});
test('refuses missing track samples and truncated fragments',()=>{
 const d=create();d.add(init);d.add(frag(1,0,90000));assert.throws(()=>d.finish(),/pista sin muestras/);
 assert.throws(()=>d.add(frag(1,0,90000).subarray(0,20)),/tamaño de caja/);
});

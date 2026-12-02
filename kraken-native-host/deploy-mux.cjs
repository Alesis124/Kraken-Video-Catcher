'use strict';
// Verify the actual installed browser bundle using a bundled, synthetic sample.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const src=path.join(__dirname,'mux-deps','node_modules','mux.js');
const dst=path.join(__dirname,'..','kraken-catcher','vendor','mux');
const browser=path.join(src,'dist','mux.js');
const root=path.join(__dirname,'..','kraken-catcher');
const {create}=require(path.join(root,'lib','ts-transmux.js'));
const {validate}=require(path.join(root,'lib','web-hls.js'));
const durationFix=require(path.join(root,'lib','mp4-duration.js')).create();
(async()=>{
 fs.rmSync(dst,{recursive:true,force:true});
 if(JSON.parse(fs.readFileSync(path.join(src,'package.json'),'utf8')).version!=='6.3.0')throw Error('Version mux.js inesperada');
 const mux=require(browser);
 const chunks=[],tx=create(mux,b=>{durationFix.add(b);chunks.push(Buffer.from(b));},validate);
 try{for(let i=0;i<3;i++)await tx.push(new Uint8Array(fs.readFileSync(path.join(root,'diagnostics','ts-parts','part'+i+'.ts'))));if(tx.finish().fragments!==3)throw Error('Faltan fragmentos en la muestra');}finally{tx.dispose();}
 const fixed=durationFix.finish();chunks[0]=Buffer.from(fixed.header);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kraken-mux-'));
 try{
  const file=path.join(dir,'sample.mp4');fs.writeFileSync(file,Buffer.concat(chunks));
  const p=spawnSync('ffprobe',['-v','error','-show_entries','stream=codec_name,codec_type:format=duration','-of','json',file],{encoding:'utf8'});
  if(p.error||p.status!==0)throw Error('FFprobe no valida la muestra');
  const result=JSON.parse(p.stdout),streams=result.streams;
  const duration=Number(result.format?.duration);if(!Number.isFinite(duration)||duration<2.8||duration>3.5)throw Error('Duración de la muestra incorrecta: '+duration);
  const decoded=spawnSync('ffmpeg',['-v','error','-xerror','-i',file,'-f','null','-'],{encoding:'utf8'});if(decoded.error||decoded.status!==0)throw Error('FFmpeg no puede decodificar la muestra completa');
  if(!streams.some(s=>s.codec_name==='h264'&&s.codec_type==='video')||!streams.some(s=>s.codec_name==='aac'&&s.codec_type==='audio'))throw Error('La muestra no conserva audio AAC y vídeo H.264');
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
 fs.mkdirSync(dst,{recursive:true});fs.copyFileSync(browser,path.join(dst,'mux.js'));
 for(const n of ['LICENSE','LICENSE.txt','NOTICE','README.md','package.json'])if(fs.existsSync(path.join(src,n)))fs.copyFileSync(path.join(src,n),path.join(dst,n));
 console.log('mux.js: prueba real de MPEG-TS a MP4 correcta (H.264 + AAC)');
})().catch(e=>{console.error('Motor MPEG-TS adicional no disponible: '+e.message);process.exitCode=1;});

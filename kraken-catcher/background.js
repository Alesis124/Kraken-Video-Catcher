importScripts("lib/engine-router.js", "lib/presentation-state.js");
// ── DETECTION ─────────────────────────────────────────────────────────────────
const SKIP_EXT  = /\.(jpg|jpeg|png|gif|webp|svg|ico|ttf|woff2?|eot|otf|css|map|html?)(\?.*)?$/i;
const SKIP_PATH = /\/(assets|fonts|css|images?|img|static|thumbnails?|thumb|favicon|recaptcha)\//i;
const SKIP_FILE = /\/(cover|poster|logo|banner|avatar|favicon)\./i;
const SKIP_CT   = ['text/html','text/css','text/javascript','application/javascript',
                   'application/json','application/xml','image/','font/'];
const VIDEO_CT  = ['video/','audio/','application/x-mpegurl','application/vnd.apple.mpegurl',
                   'application/dash+xml','application/octet-stream','binary/octet-stream'];
const STREAM_URL = [/\.m3u8/i,/\.mpd/i,/\.ts(\?|$)/i,/\.m4s(\?|$)/i,
                    /\/hls\//i,/\/dash\//i,/\/stream\//i,/\/play\/video\//i,
                    /krakencloud\.net/i,/tnmr\.org/i,/segment/i,/manifest/i];
const VIDEO_DOMAINS = ['krakencloud.net','tnmr.org'];

function shouldSkip(url) {
  return SKIP_EXT.test(url)||SKIP_PATH.test(url)||SKIP_FILE.test(url)||
         /\.js(\?|$)/i.test(url)||/\.json(\?|$)/i.test(url);
}
function isVideoCT(raw) {
  if (!raw) return false;
  const ct=raw.toLowerCase().split(';')[0].trim();
  if (SKIP_CT.some(s=>ct.startsWith(s))) return false;
  return VIDEO_CT.some(v=>ct.startsWith(v));
}
function isVideoDomain(url) {
  try{const h=new URL(url).hostname;return VIDEO_DOMAINS.some(d=>h===d||h.endsWith('.'+d));}
  catch{return false;}
}
function isTS(url){ return /\.ts(\?|$)/i.test(url); }
function isMPD(url){return /\.mpd(?:[?#]|$)/i.test(url);}
function isSegment(url, ct='') {
  const path=new URL(url).pathname;
  return /(?:^|\/)(?:init(?:ialization)?|fragment|chunk|segment|seg)[-_\d]/i.test(path) ||
    /\.(?:m4s|m4a|aac|cmfv|cmfa|ts)(?:$)/i.test(path) ||
    /audio\/mp4/i.test(ct);
}
function isM3U8(url){ return /\.m3u8/i.test(url.split('?')[0]); }

// ── STATE ─────────────────────────────────────────────────────────────────────
let capturedByTab = {};
// Guardamos cookies por dominio a medida que el navegador las usa
let domainCookies = {};   // hostname -> cookie string
let domainHeaders = {};   // hostname -> {referer, origin, user-agent}

// Group only explicit master/index siblings, preserving unrelated media.
function groupCaptures(entries) { return KrakenPresentation.group(entries); }
const qualityInflight=new Map();
function refreshBadge(tabId){const n=groupCaptures(capturedByTab[tabId]||[]).length;chrome.action.setBadgeText({text:n?String(n):'',tabId}).catch(()=>{});}
function clearUI(tabId){const prefix=`ui_${tabId}_`;chrome.storage.session.get(null).then(data=>chrome.storage.session.remove(Object.keys(data).filter(k=>k.startsWith(prefix)))).catch(()=>{});}

function saveCapture(tabId, url, contentType, requestType) {
  if (!capturedByTab[tabId]) capturedByTab[tabId]=[];
  if (KrakenPresentation.isAuxiliary({url,contentType}) || isTS(url) || isSegment(url,contentType)) return;
  // Mantener las listas de reproducción, no sus cientos de fragmentos.
  if (/\.(?:mpd|m3u8)(?:[?#]|$)/i.test(url) === false &&
      /\/(?:dash|hls)\//i.test(url) && !/\.mp4(?:[?#]|$)/i.test(url)) return;
  if (capturedByTab[tabId].some(e=>e.url===url)) return;
  const entry={url,contentType:contentType||'?',requestType,
               timestamp:Date.now(),time:new Date().toLocaleTimeString('es-ES')};
  capturedByTab[tabId].unshift(entry);
  if (capturedByTab[tabId].length>30) capturedByTab[tabId].pop();
  chrome.storage.local.set({[`tab_${tabId}`]:capturedByTab[tabId]});
  chrome.action.setBadgeText({text:String(groupCaptures(capturedByTab[tabId]).length),tabId});
  chrome.action.setBadgeBackgroundColor({color:'#e53e3e',tabId});
}

// Interceptar requests para capturar cookies y headers reales
chrome.webRequest.onSendHeaders.addListener(
  (details) => {
    if (details.tabId<0) return;
    const byMedia=details.type==='media';
    const byDomain=isVideoDomain(details.url);
    const byUrl=STREAM_URL.some(p=>p.test(details.url));
    if (!byMedia&&!byDomain&&!byUrl) return;
    if (shouldSkip(details.url)) return;

    try {
      const host=new URL(details.url).hostname;
      const hdrs={};
      (details.requestHeaders||[]).forEach(h=>{ hdrs[h.name.toLowerCase()]=h.value; });
      if (hdrs['cookie']) domainCookies[host]=hdrs['cookie'];
      domainHeaders[host]={
        referer: hdrs['referer']||'',
        origin:  hdrs['origin']||'',
        'user-agent': hdrs['user-agent']||'',
        'accept-language': hdrs['accept-language']||'',
      };
    } catch{}
  },
  {urls:['<all_urls>']},['requestHeaders','extraHeaders']
);

chrome.webRequest.onResponseStarted.addListener(
  (details) => {
    if (details.tabId<0) return;
    if (details.statusCode<200||details.statusCode>299) return;
    const url=details.url;
    if (shouldSkip(url)) return;
    const headers=details.responseHeaders||[];
    const ctRaw=headers.find(h=>h.name.toLowerCase()==='content-type')?.value||'';
    const ct=ctRaw.toLowerCase().split(';')[0].trim();
    if (ct&&SKIP_CT.some(s=>ct.startsWith(s))) return;
    const byMedia=details.type==='media';
    const byDomain=isVideoDomain(url);
    const byUrl=STREAM_URL.some(p=>p.test(url));
    const byCT=isVideoCT(ctRaw);
    if (ct==='application/octet-stream'&&!byUrl&&!byMedia) return;
    if (byMedia||(byDomain&&!shouldSkip(url))||byUrl||byCT) {
      saveCapture(details.tabId,url,ctRaw||'?',details.type);
    }
  },
  {urls:['<all_urls>']},['responseHeaders','extraHeaders']
);

function getHeaders(url, extra={}) {
  try {
    const host=new URL(url).hostname;
    const cookies=domainCookies[host]||'';
    const hdrs=domainHeaders[host]||{};
    const out={...hdrs};
    if (cookies) out['cookie']=cookies;
    return {...out,...extra};
  } catch{ return extra; }
}

async function bgFetch(url, extra={}) {
  const headers=getHeaders(url,extra);
  return fetch(url,{headers,credentials:'include'});
}

function parseM3U8(text, baseUrl) {
  const lines=text.split('\n').map(l=>l.trim()).filter(l=>l);
  const segments=[]; // {url, duration}
  let isMaster=false,bestVariantUrl=null,bestBandwidth=-1;
  let key=null; // {method, uri, iv}
  let pendingDuration=null;
  for (let i=0;i<lines.length;i++) {
    const line=lines[i];
    if (line.startsWith('#EXT-X-STREAM-INF')) {
      isMaster=true;
      const bw=parseInt((line.match(/BANDWIDTH=(\d+)/i)||[])[1]||'0');
      const next=lines[i+1];
      if (next&&!next.startsWith('#')&&bw>bestBandwidth) {
        bestBandwidth=bw;
        bestVariantUrl=next.startsWith('http')?next:new URL(next,baseUrl).href;
      }
    }
    if (line.startsWith('#EXT-X-KEY')) {
      const method=(line.match(/METHOD=([^,]+)/i)||[])[1];
      const uriRaw=(line.match(/URI="([^"]+)"/i)||[])[1];
      const iv=(line.match(/IV=(0[xX][0-9a-fA-F]+)/i)||[])[1];
      if (method && method.toUpperCase()!=='NONE' && uriRaw) key={method,uri:uriRaw,iv};
    }
    if (line.startsWith('#EXTINF')) {
      const m=line.match(/#EXTINF:([\d.]+)/);
      pendingDuration=m?parseFloat(m[1]):null;
    }
    if (!line.startsWith('#')) {
      const ext=line.split('?')[0].toLowerCase();
      if (['.ts','.aac','.mp4','.m4s','.m4a','.fmp4'].some(e=>ext.endsWith(e))) {
        segments.push({url: line.startsWith('http')?line:new URL(line,baseUrl).href, duration: pendingDuration});
        pendingDuration=null;
      }
    }
  }
  return {isMaster,bestVariantUrl,segments,key};
}

function safeName(s){ return (s||'video').replace(/[\\/:*?"<>|]/g,'_').trim().slice(0,80)||'video'; }

function bytesToBase64(bytes) {
  let binary='';
  const chunk=0x8000;
  for (let i=0;i<bytes.length;i+=chunk) binary+=String.fromCharCode(...bytes.subarray(i,i+chunk));
  return btoa(binary);
}
function bytesToDataUrl(bytes, mime='application/zip') { return `data:${mime};base64,${bytesToBase64(bytes)}`; }

const pendingDownloads=new Map();
chrome.downloads.onChanged.addListener((delta)=>{
  const p=pendingDownloads.get(delta.id);
  if (!p) return;
  if (delta.state?.current==='complete') { pendingDownloads.delete(delta.id); p.resolve(delta.id); }
  else if (delta.state?.current==='interrupted') { pendingDownloads.delete(delta.id); p.reject(new Error('Descarga interrumpida: '+(delta.error?.current||'?'))); }
});
function downloadToFile(url, filename, opts={}) {
  return new Promise((resolve,reject)=>{
    chrome.downloads.download({url,filename,saveAs:false,conflictAction:'overwrite',...opts},(id)=>{
      if (chrome.runtime.lastError || id===undefined) { reject(new Error(chrome.runtime.lastError?.message||'No se pudo iniciar la descarga')); return; }
      pendingDownloads.set(id,{resolve,reject});
    });
  });
}

const CRC_TABLE=(()=>{
  const t=new Uint32Array(256);
  for (let n=0;n<256;n++){ let c=n; for (let k=0;k<8;k++) c=(c&1)?(0xEDB88320^(c>>>1)):(c>>>1); t[n]=c>>>0; }
  return t;
})();
function crc32(bytes){
  let c=0xFFFFFFFF;
  for (let i=0;i<bytes.length;i++) c=CRC_TABLE[(c^bytes[i])&0xFF]^(c>>>8);
  return (c^0xFFFFFFFF)>>>0;
}
function dosDateTime(d=new Date()){
  return {
    time:((d.getHours()&0x1F)<<11)|((d.getMinutes()&0x3F)<<5)|((d.getSeconds()>>1)&0x1F),
    date:(((d.getFullYear()-1980)&0x7F)<<9)|(((d.getMonth()+1)&0xF)<<5)|(d.getDate()&0x1F),
  };
}

function buildZip(files){
  const {time,date}=dosDateTime();
  const enc=new TextEncoder();
  const items=files.map(f=>({name:enc.encode(f.name),data:f.data,crc:crc32(f.data)}));

  let localSize=0,centralSize=0;
  items.forEach(it=>{ localSize+=30+it.name.length+it.data.length; centralSize+=46+it.name.length; });
  const buf=new Uint8Array(localSize+centralSize+22);
  const dv=new DataView(buf.buffer);
  let off=0; const offsets=[];

  items.forEach(it=>{
    offsets.push(off);
    dv.setUint32(off,0x04034b50,true); off+=4;
    dv.setUint16(off,20,true); off+=2;
    dv.setUint16(off,0,true); off+=2;
    dv.setUint16(off,0,true); off+=2;
    dv.setUint16(off,time,true); off+=2;
    dv.setUint16(off,date,true); off+=2;
    dv.setUint32(off,it.crc,true); off+=4;
    dv.setUint32(off,it.data.length,true); off+=4;
    dv.setUint32(off,it.data.length,true); off+=4;
    dv.setUint16(off,it.name.length,true); off+=2;
    dv.setUint16(off,0,true); off+=2;
    buf.set(it.name,off); off+=it.name.length;
    buf.set(it.data,off); off+=it.data.length;
  });

  const cdStart=off;
  items.forEach((it,i)=>{
    dv.setUint32(off,0x02014b50,true); off+=4;
    dv.setUint16(off,20,true); off+=2;
    dv.setUint16(off,20,true); off+=2;
    dv.setUint16(off,0,true); off+=2;
    dv.setUint16(off,0,true); off+=2;
    dv.setUint16(off,time,true); off+=2;
    dv.setUint16(off,date,true); off+=2;
    dv.setUint32(off,it.crc,true); off+=4;
    dv.setUint32(off,it.data.length,true); off+=4;
    dv.setUint32(off,it.data.length,true); off+=4;
    dv.setUint16(off,it.name.length,true); off+=2;
    dv.setUint16(off,0,true); off+=2;
    dv.setUint16(off,0,true); off+=2;
    dv.setUint16(off,0,true); off+=2;
    dv.setUint16(off,0,true); off+=2;
    dv.setUint32(off,0,true); off+=4;
    dv.setUint32(off,offsets[i],true); off+=4;
    buf.set(it.name,off); off+=it.name.length;
  });
  const cdSize=off-cdStart;

  dv.setUint32(off,0x06054b50,true); off+=4;
  dv.setUint16(off,0,true); off+=2;
  dv.setUint16(off,0,true); off+=2;
  dv.setUint16(off,items.length,true); off+=2;
  dv.setUint16(off,items.length,true); off+=2;
  dv.setUint32(off,cdSize,true); off+=4;
  dv.setUint32(off,cdStart,true); off+=4;
  dv.setUint16(off,0,true);

  return buf;
}

let cancelFlags={};
let activeDownloads={};
// El popup se destruye al perder el foco. La verdad del progreso vive aquí y en storage.
chrome.storage.local.get(null, data=>{
  for(const [key,value] of Object.entries(data)) {
    if(key.startsWith('download_') && value?.dlId) activeDownloads[value.dlId]=value;
    if(key.startsWith('tab_') && Array.isArray(value)) capturedByTab[Number(key.slice(4))]=value;
  }
});

function notify(dlId,data) {
  if (activeDownloads[dlId]) Object.assign(activeDownloads[dlId],data);
  if(activeDownloads[dlId]) {
    chrome.storage.local.set({[`download_${dlId}`]:{...activeDownloads[dlId],dlId}});
  }
  chrome.runtime.sendMessage({type:'DOWNLOAD_PROGRESS',dlId,...(activeDownloads[dlId]||{}),...data}).catch(()=>{});
}

const ZIP_PART_BYTES=150*1024*1024;

const NATIVE_HOST_ID='com.krakencatcher.host';
let activeNativePorts={};

function tryNativeDownload(dlId, payload, onProgress) {
  return new Promise((resolve,reject)=>{
    let port;
    try { port=chrome.runtime.connectNative(NATIVE_HOST_ID); }
    catch(e){ reject(Object.assign(new Error('NO_NATIVE_HOST'),{code:'NO_NATIVE_HOST',detail:e.message})); return; }

    let gotAny=false, settled=false;
    function finish(fn,arg){ if(settled) return; settled=true; try{port.disconnect();}catch{} delete activeNativePorts[dlId]; fn(arg); }

    port.onMessage.addListener((m)=>{
      gotAny=true;
      if (m.type==='PROGRESS') onProgress(m);
      else if (m.type==='DONE') finish(resolve,m);
      else if (m.type==='ERROR') finish(reject,new Error(m.message||'Error en el host nativo'));
      else if (m.type==='CANCELLED') finish(reject,Object.assign(new Error('Cancelado'),{cancelled:true}));
    });
    port.onDisconnect.addListener(()=>{
      if (settled) return;
      const reason=chrome.runtime.lastError?.message||'';
      finish(reject, gotAny
        ? new Error('Se perdió la conexión con el host nativo: '+reason)
        : Object.assign(new Error('NO_NATIVE_HOST'),{code:'NO_NATIVE_HOST',detail:reason}));
    });
    activeNativePorts[dlId]=port;
    port.postMessage(payload);
  });
}

let webCreating;
async function ensureWebDocument(){
 if(await chrome.offscreen.hasDocument())return;
 if(!webCreating)webCreating=chrome.offscreen.createDocument({url:'offscreen.html',reasons:['BLOBS'],justification:'Procesar HLS fMP4 y MPEG-TS estándar y guardar el archivo multimedia'}).finally(()=>{webCreating=null;});
 await webCreating;
}
const webPorts={};
async function downloadWebMedia(dlId,url,filename,direct=false){
 try{await ensureWebDocument();}catch(e){throw Object.assign(e,{code:'WEB_PREFLIGHT'});}
 return new Promise((resolve,reject)=>{
  const port=chrome.runtime.connect({name:'kraken-web-hls'});webPorts[dlId]=port;let settled=false,downloadId=null;
  const finish=(err,result)=>{if(settled)return;settled=true;delete webPorts[dlId];try{port.disconnect();}catch{};err?reject(err):resolve(result);};
  port.onDisconnect.addListener(()=>finish(Error('Motor web desconectado')));
  port.onMessage.addListener(async m=>{
   if(m.type==='progress')notify(dlId,{loaded:m.total>0?Math.min(m.loaded,m.total):m.loaded,total:m.total,unit:direct||m.phase==='libav'?'bytes':'media_seconds',statusText:direct?'Descargando MP4 (almacenamiento privado)':m.phase==='libav'?'Procesando con LibAV WASM':m.engine==='mux.js MPEG-TS'?'Motor web MPEG-TS / mux.js':'Motor web HLS',metrics:m.metrics||null,etaSeconds:m.metrics?.etaSeconds??null,mediaSpeed:m.metrics?.mediaSpeed??null,done:false});
   if(m.type==='notice')notify(dlId,{loaded:0,total:0,statusText:m.message,done:false});
   if(m.type==='error')finish(Object.assign(Error(m.message),{code:m.code||'WEB_PREFLIGHT',cancelled:m.cancelled}));
   if(m.type==='ready')try{
    if(!(direct?['MP4 directo']:['LibAV WASM','mux.js MPEG-TS']).includes(m.engine))throw Error('Resultado de motor inesperado');
    if(cancelFlags[dlId])throw Object.assign(Error('Cancelado'),{cancelled:true});
    notify(dlId,{loaded:99,total:100,unit:'percent',statusText:'Archivo listo. Elige dónde guardar…',etaSeconds:null,metrics:null,done:false});
    downloadId=await chrome.downloads.download({url:m.url,filename:safeName(filename).replace(/\.mp4$/i,'')+'.mp4',saveAs:true,conflictAction:'uniquify'});
    for(;;){if(cancelFlags[dlId]){await chrome.downloads.cancel(downloadId).catch(()=>{});throw Object.assign(Error('Cancelado'),{cancelled:true});}const [item]=await chrome.downloads.search({id:downloadId});if(!item||item.state==='interrupted')throw Error('Guardado interrumpido');if(item.state==='complete'){finish(null,{localPath:item.filename,engine:m.engine||'HLS fMP4',engineWarning:m.engineWarning});break;}await new Promise(r=>setTimeout(r,500));}
   }catch(e){finish(e);}
  });
  port.postMessage({type:'start',url,direct});
 });
}

async function startDownload(tabId,url,filename,dlId,captureUrl=url,duration=0,authorized=false) {
  cancelFlags[dlId]=false;
  activeDownloads[dlId]={tabId,url,captureUrl,filename,dlId,startedAt:Date.now(),loaded:0,total:0,done:false};
  notify(dlId,{loaded:0,total:0,statusText:'Iniciando...',done:false});

  try {
    const entries=capturedByTab[tabId]||(await chrome.storage.local.get(`tab_${tabId}`))[`tab_${tabId}`]||[];
    const entry=entries.find(e=>e.url===url)||entries.find(e=>e.url===captureUrl);
    const route=KrakenEngine.plan(url,entry?.contentType||'');
    if(route.engine==='yt-dlp'){
      const tab=await chrome.tabs.get(tabId);
      const canonical=KrakenEngine.youtubePage(url);
      if(!authorized||canonical!==KrakenEngine.youtubePage(tab.url))throw Error('Selecciona el vídeo en su página y confirma que tienes autorización para descargarlo.');
      notify(dlId,{statusText:'yt-dlp: comprobando vídeo público autorizado...',unit:'bytes'});
      const result=await tryNativeDownload(dlId,{type:'DOWNLOAD_YOUTUBE',jobId:dlId,url:canonical,filename,authorized:true},m=>notify(dlId,{loaded:m.loaded,total:m.total,statusText:m.statusText,unit:m.unit,etaSeconds:m.etaSeconds,mediaSpeed:m.mediaSpeed,done:false}));
      notify(dlId,{loaded:1,total:1,done:true,statusText:'Completado (yt-dlp)',localPath:result.outputPath});return;
    }
    if(route.engine==='browser-staged'){
      const result=await downloadWebMedia(dlId,url,filename,true);
      notify(dlId,{loaded:1,total:1,done:true,statusText:'Completado (MP4 directo)',localPath:result.localPath});return;
    }
    if(route.engine==='native'){
      if(cancelFlags[dlId])throw Object.assign(Error('Cancelado'),{cancelled:true});
      notify(dlId,{statusText:'DASH: Native Host / FFmpeg',unit:'media_seconds'});
      // Standard public/authorized DASH, with FFmpeg's existing security checks.
      // Do not export captured cookies or spoof request headers to the host.
      const result=await tryNativeDownload(dlId,{type:'DOWNLOAD_DASH',jobId:dlId,url,filename,duration,headers:{}},m=>notify(dlId,{loaded:m.loaded,total:m.total,statusText:m.statusText,unit:m.unit,etaSeconds:m.etaSeconds,mediaSpeed:m.mediaSpeed,done:false}));
      notify(dlId,{loaded:1,total:1,done:true,statusText:'Completado (FFmpeg DASH)',localPath:result.outputPath});return;
    }
    notify(dlId,{loaded:0,total:0,statusText:'Motor LibAV: comprobando HLS...',done:false});
    try {
      const result=await downloadWebMedia(dlId,url,filename);
      notify(dlId,{loaded:1,total:1,done:true,statusText:'Completado ('+result.engine+')',localPath:result.localPath});
    } catch (e) {
      // Only a missing local demuxer can select the conventional HLS fallback.
      // Never retry access denials, transport errors or nonstandard segment URLs.
      if(e.code!=='HLS_NATIVE_STANDARD'||cancelFlags[dlId]||e.cancelled)throw e;
      notify(dlId,{loaded:0,total:0,statusText:'HLS estándar: FFmpeg nativo (LibAV sin MPEG-TS)',unit:'media_seconds',done:false});
      const result=await tryNativeDownload(dlId,{type:'DOWNLOAD_HLS_STANDARD_TS',jobId:dlId,url,filename,duration},m=>notify(dlId,{loaded:m.loaded,total:m.total,statusText:m.statusText,unit:m.unit,etaSeconds:m.etaSeconds,mediaSpeed:m.mediaSpeed,done:false}));
      notify(dlId,{loaded:1,total:1,done:true,statusText:'Completado (FFmpeg HLS)',localPath:result.outputPath});
    }
  }catch(e){
    if(e.cancelled||cancelFlags[dlId]){notify(dlId,{cancelled:true,error:'Cancelado',done:false});return;}
    notify(dlId,{error:e.code==='NO_NATIVE_HOST'?'Native Host: '+(e.detail||'sin conexión')+'. Comprueba el ID de esta extensión, ejecuta install.bat o install.sh de esta misma carpeta y recarga Kraken.':e.message,done:false});
  }
}

// ── TABS ──────────────────────────────────────────────────────────────────────
chrome.tabs.onRemoved.addListener((tabId)=>{
  delete capturedByTab[tabId];
  clearUI(tabId);
  chrome.storage.local.remove(`tab_${tabId}`);
});
chrome.tabs.onUpdated.addListener((tabId,changeInfo)=>{
  if(changeInfo.status==='loading'){
    delete capturedByTab[tabId];
    clearUI(tabId);
    chrome.storage.local.remove(`tab_${tabId}`);
    chrome.action.setBadgeText({text:'',tabId});
  }
});

chrome.runtime.onMessage.addListener((msg,sender,sendResponse)=>{
  if(msg.type==='GET_CAPTURES'){
    (async()=>{
      const tab=await chrome.tabs.get(msg.tabId).catch(()=>null);
      const url=KrakenEngine.youtubePage(tab?.url);
      if(url){
        sendResponse({captures:[{url,contentType:'video/youtube',pageTitle:(tab.title||'Vídeo de YouTube').replace(/\s*-\s*YouTube$/i,''),time:'',timestamp:0}]});return;
      }
      const data=await chrome.storage.local.get(`tab_${msg.tabId}`);
      sendResponse({captures:groupCaptures(capturedByTab[msg.tabId]||data[`tab_${msg.tabId}`]||[])});
    })().catch(()=>sendResponse({captures:[]}));
    return true;
  }
  if(msg.type==='GET_DOWNLOADS'){
    chrome.storage.local.get(null,data=>{
      const downloads=Object.entries(data).filter(([k])=>k.startsWith('download_')).map(([,v])=>v);
      sendResponse({downloads});
    });
    return true;
  }
  if(msg.type==='GET_QUALITIES'){
    const tabId=msg.tabId,url=msg.url;
    const entry=(capturedByTab[tabId]||[]).find(e=>e.url===url);
    if(!entry||!isM3U8(url)){sendResponse({qualities:[],related:[]});return;}
    const ttl=entry.qualityError?30000:300000;
    if(entry.qualityCheckedAt&&Date.now()-entry.qualityCheckedAt<ttl){sendResponse({qualities:entry.qualities||[],related:entry.related||[],qualityCheckedAt:entry.qualityCheckedAt,qualityError:entry.qualityError});return;}
    const key=tabId+'\n'+url;
    if(!qualityInflight.has(key)){
      const task=(async()=>{
        let result;
        try {
          const r=await bgFetch(url);if(!r.ok)throw Error('HTTP '+r.status);
          const lines=(await r.text()).split(/\r?\n/).map(x=>x.trim());
          if(lines[0]!=='#EXTM3U')throw Error('Playlist inválida');
          const qualities=[],related=[];
          for(const line of lines)if(line.startsWith('#EXT-X-MEDIA:')){const uri=line.match(/(?:^|,)URI="([^"]+)"/i)?.[1];if(uri)related.push(new URL(uri,url).href);}
          for(let i=0;i<lines.length;i++)if(lines[i].startsWith('#EXT-X-STREAM-INF:')){
            const rel=lines.slice(i+1).find(x=>x&&!x.startsWith('#'));if(!rel)continue;
            const resolution=lines[i].match(/RESOLUTION=(\d+x\d+)/i)?.[1], bandwidth=lines[i].match(/(?:[:,])BANDWIDTH=(\d+)/i)?.[1];
            qualities.push({url:new URL(rel,url).href,label:resolution||(bandwidth?(+bandwidth/1000000).toFixed(1)+' Mbps':'Variante')});
          }
          result={qualities,related,qualityCheckedAt:Date.now(),qualityError:false};
        }catch(e){result={qualities:entry.qualities||[],related:entry.related||[],qualityCheckedAt:Date.now(),qualityError:true};}
        if((capturedByTab[tabId]||[]).includes(entry)){Object.assign(entry,result);await chrome.storage.local.set({[`tab_${tabId}`]:capturedByTab[tabId]});refreshBadge(tabId);}
        return result;
      })().finally(()=>qualityInflight.delete(key));
      qualityInflight.set(key,task);
    }
    qualityInflight.get(key).then(sendResponse,()=>sendResponse({qualities:[],related:[]}));return true;
  }
  if(msg.type==='CLEAR_TAB'){
    delete capturedByTab[msg.tabId];
    clearUI(msg.tabId);
    chrome.storage.local.remove(`tab_${msg.tabId}`);
    chrome.action.setBadgeText({text:'',tabId:msg.tabId});
    sendResponse({ok:true});return true;
  }
  if(msg.type==='START_DOWNLOAD'){
    const isYoutube=KrakenEngine.youtubePage(msg.url);
    if(isYoutube && (sender.url!==chrome.runtime.getURL('popup.html')||msg.authorized!==true)){sendResponse({ok:false});return true;}
    startDownload(msg.tabId,msg.url,msg.filename,msg.dlId,msg.captureUrl,msg.duration,msg.authorized===true).catch(console.error);
    sendResponse({ok:true});return true;
  }
  if(msg.type==='CANCEL_DOWNLOAD'){
    cancelFlags[msg.dlId]=true;
    if(webPorts[msg.dlId])try{webPorts[msg.dlId].postMessage({type:"cancel"});}catch{}
    const port=activeNativePorts[msg.dlId];
    if (port) { try{ port.postMessage({type:'CANCEL',jobId:msg.dlId}); }catch{} }
    sendResponse({ok:true});return true;
  }
  return true;
});

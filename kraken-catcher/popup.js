function getType(url, ct) {
  const u=url.toLowerCase(), c=(ct||'').toLowerCase();
  if(c==='video/youtube')return 'youtube';
  if (u.includes('.m3u8')||c.includes('mpegurl')) return 'm3u8';
  if (u.includes('.mpd') ||c.includes('dash'))    return 'mpd';
  if (u.includes('.mp4') ||c.includes('video/mp4'))return 'mp4';
  return 'other';
}
function formatBytes(b) {
  if (!b||b<=0) return '?';
  if (b<1024*1024) return (b/1024).toFixed(1)+' KB';
  if (b<1024*1024*1024) return (b/(1024*1024)).toFixed(1)+' MB';
  return (b/(1024*1024*1024)).toFixed(2)+' GB';
}
// Static, local SVGs: no emoji fonts or remote icon dependencies.
const icons = {
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  cancel:'<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  terminal:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3m6 0h4"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  error:'<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6m0-6-6 6"/>',
  loading:'<path d="M20 12a8 8 0 1 1-8-8"/>',
  film:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 9h4m-4 6h4m10-6h4m-4 6h4"/>'
};
function iconMarkup(name){return `<svg class="ui-icon${name==='loading'?' spinning':''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[name]||''}</svg>`;}
function iconText(el,name,label){
  el.innerHTML=iconMarkup(name); // only trusted, static SVG markup
  const text=document.createElement('span');text.textContent=label;el.appendChild(text);
}
function flash(btn, icon, label) {
  btn.classList.add('ok'); iconText(btn,'check','Copiado');
  setTimeout(()=>{btn.classList.remove('ok');iconText(btn,icon,label);},2000);
}

const dlElements={}, dlStartTimes={};
const selectedDownloadByUrl=new Map();
const uiEdits=new Map();let savedMeta={};
const editKey=url=>`ui_${currentTabId}_edit_${encodeURIComponent(KrakenPresentation.pathKey(url))}`;
function rememberEdit(entry,patch){const key=editKey(entry.url),value={...uiEdits.get(key),...patch};uiEdits.set(key,value);chrome.storage.session.set({[key]:value}).catch(()=>{});}
function previousEdit(entry){for(const url of [entry.url,...(entry.aliases||[])]){const value=uiEdits.get(editKey(url));if(value)return value;}return {};}
function previousDownload(entry){return [entry.url,...(entry.aliases||[])].map(u=>selectedDownloadByUrl.get(u)).filter(Boolean).sort((a,b)=>(b.startedAt||0)-(a.startedAt||0))[0];}


chrome.runtime.onMessage.addListener((msg)=>{
  if(msg.type==='DOWNLOAD_PROGRESS') { if(msg.captureUrl) selectedDownloadByUrl.set(msg.captureUrl,msg); updateProgress(msg); }
});

function updateProgress(msg) {
  const el=dlElements[msg.dlId]; if(!el) return;
  const {loaded,total,done,error,cancelled,statusText}=msg;
  const wrap=el.querySelector('.progress-wrap');
  const fill=el.querySelector('.progress-bar-fill');
  const pLeft=el.querySelector('.progress-left');
  const pRight=el.querySelector('.progress-right');
  const status=el.querySelector('.progress-status');
  const btnDl=el.querySelector('.btn-dl');
  const btnCancel=el.querySelector('.btn-cancel');

  wrap.classList.add('active');
  const pct=Number.isFinite(loaded)&&Number.isFinite(total)&&total>0?Math.max(0,Math.min(99,Math.round(loaded/total*100))):null;

  if(error||cancelled){
    fill.classList.remove('indeterminate');
    fill.style.width=(pct??0)+'%'; fill.style.background='#fc8181';
    pRight.textContent=pct==null?'':pct+'%';
    if(msg.unit==='media_seconds' && total>0) pLeft.textContent=`${KrakenPresentation.formatTime(loaded)} / ${KrakenPresentation.formatTime(total)}`;
    iconText(status,cancelled?'cancel':'error',cancelled?'Cancelado':String(error));
    status.className='progress-status error';
    btnDl.disabled=false; iconText(btnDl,'download','Reintentar');
    if(btnCancel) btnCancel.style.display='none';
    return;
  }
  if(done){
    fill.classList.remove('indeterminate');
    fill.style.width='100%'; fill.style.background='linear-gradient(90deg,#38a169,#68d391)';
    pLeft.textContent=''; pRight.textContent='100%';
    btnDl.disabled=false; iconText(btnDl,'download','Descargar de nuevo');
    if(btnCancel) btnCancel.style.display='none';
    status.className='progress-status done';
    if (msg.ffmpegCmd) {
      iconText(status,'check','Guardado como .zip');
      if (msg.extractHint) {
        const exBtn=document.createElement('button');
        const exLabel=`Comando extraer (${msg.extractLabel||'PowerShell'})`;
        iconText(exBtn,'copy',exLabel);
        exBtn.style.cssText='margin-left:4px;font-size:11px;padding:2px 6px;cursor:pointer;background:#2d3748;color:#cbd5e0;border:1px solid #4a5568;border-radius:4px';
        exBtn.addEventListener('click',(ev)=>{
          ev.stopPropagation();
          navigator.clipboard.writeText(msg.extractHint).then(()=>{
            iconText(exBtn,'check','Copiado'); setTimeout(()=>{iconText(exBtn,'copy',exLabel);},1800);
          });
        });
        status.appendChild(exBtn);
      }
      const copyBtn=document.createElement('button');
      iconText(copyBtn,'copy','Comando ffmpeg');
      copyBtn.style.cssText='margin-left:4px;font-size:11px;padding:2px 6px;cursor:pointer;background:#2d3748;color:#cbd5e0;border:1px solid #4a5568;border-radius:4px';
      copyBtn.addEventListener('click',(ev)=>{
        ev.stopPropagation();
        navigator.clipboard.writeText(msg.ffmpegCmd).then(()=>{
          iconText(copyBtn,'check','Copiado'); setTimeout(()=>{iconText(copyBtn,'copy','Comando ffmpeg');},1800);
        });
      });
      status.appendChild(copyBtn);
    } else {
      iconText(status,'check','Guardado en disco'+(msg.localPath?` (${msg.localPath})`:''));
    }
    return;
  }

  const now=Date.now();
  if(!dlStartTimes[msg.dlId]) dlStartTimes[msg.dlId]=msg.startedAt||now;
  const elapsed=(now-dlStartTimes[msg.dlId])/1000;

  // HLS: total=nº segmentos (pequeño), Direct: total=bytes (grande)
  const isHLS=msg.unit!=='bytes'&&total>0&&total<100000;

  fill.style.width=(pct!=null?pct:0)+'%';
  fill.classList.toggle('indeterminate',pct==null);
  fill.style.background='linear-gradient(90deg,#3182ce,#63b3ed)';

  if(msg.unit==='percent'){
    pLeft.textContent=pct>=99?'Archivo preparado':'Procesando archivo'; pRight.textContent=pct!=null?pct+'%':'…'; status.textContent=statusText||'Elige dónde guardar…';
  } else if(msg.unit==='media_seconds'){
    const fmt=KrakenPresentation.formatTime;
    pLeft.textContent=total>0?`${fmt(loaded)} / ${fmt(total)}`:fmt(loaded)+' procesados';
    pRight.textContent=pct!=null?pct+'%':'…';
    status.textContent=msg.etaSeconds!=null?`${statusText&&!statusText.includes('Restante aprox.')?statusText+' · ':''}Quedan aprox. ${fmt(msg.etaSeconds)}${msg.mediaSpeed?` · ${msg.mediaSpeed.toFixed(2)}x`:''}`:(statusText||'Calculando tiempo restante...');
    if(msg.metrics){const m=msg.metrics,ms=v=>`${(v/1000).toFixed(2)}s`;status.textContent=`HLS ${m.segment}/${m.segments} · ${formatBytes(m.bytesReceived)} · ${m.bytesPerSecond==null?'—':formatBytes(m.bytesPerSecond)+'/s'}${m.etaSeconds==null?'':` · Restan ~${fmt(m.etaSeconds)}`}\nPromedio reciente: respuesta ${ms(m.waitMs)} · transferencia ${ms(m.bodyMs)} · validación ${ms(m.validateMs)} · disco ${ms(m.writeMs)}`;status.style.whiteSpace='pre-line';}
  } else if(isHLS){
    pLeft.textContent=`Seg ${loaded} / ${total}`;
    pRight.textContent=pct+'%';
    let eta='';
    if(elapsed>2&&loaded>0){
      const spd=loaded/elapsed;
      const rem=(total-loaded)/spd;
      eta=rem<60?` · ${Math.round(rem)}s`:` · ${Math.round(rem/60)}min`;
    }
    status.textContent=(statusText||'Descargando...')+eta;
  } else {
    const speed=elapsed>0&&loaded>0?loaded/elapsed:0;
    pLeft.textContent=total>0?`${formatBytes(loaded)} / ${formatBytes(total)}`:formatBytes(loaded);
    pRight.textContent=pct!=null?pct+'%':'…';
    let eta='';
    if(speed>0&&total>0){const rem=(total-loaded)/speed;eta=rem<60?` · ${Math.round(rem)}s`:` · ${Math.round(rem/60)}min`;}
    status.textContent=statusText?.startsWith('yt-dlp')?`${statusText}${msg.etaSeconds!=null?' · Restante de la pista: '+KrakenPresentation.formatTime(msg.etaSeconds):''}`:speed>0?`${formatBytes(speed)}/s${eta}`:(statusText||'Descargando...');
  }
  status.className='progress-status loading';
  if(!btnDl.disabled || !btnDl.querySelector('.spinning')) iconText(btnDl,'loading','Descargando…');
  btnDl.disabled=true;
  if(btnCancel) btnCancel.style.display='';
}

let currentTabId=null;

function buildCard(entry){
  const type=getType(entry.url,entry.contentType);
  let name0=entry.pageTitle||'video';
  try{
    const parts=new URL(entry.url).pathname.split('/').filter(Boolean);
    const last=parts[parts.length-1];
    if(!entry.pageTitle && last&&last.length>3 && !/^(?:v|master|manifest|index|playlist|video)$/i.test(last.split('.')[0])) name0=last.split('?')[0].split('.')[0].slice(0,50)||'video';
  } catch{}

  name0=name0.replace(/[\\/:*?"<>|]/g,'_').slice(0,80);
  const card=document.createElement('div');
  card.className='card';
  card.innerHTML=`
    <div class="card-top">
      <span class="badge badge-${type}">${type.toUpperCase()}</span>
      <span class="card-ct"></span>
      <span class="card-time"></span>
    </div>
    <div class="preview-row" style="display:none"><div class="preview-shell"><img class="preview-img" alt=""><span class="preview-placeholder">Vista previa pendiente</span></div><div class="video-meta"><span class="duration"></span><span class="quality-info"></span></div></div>
    <div class="url-pill" title="Clic para copiar URL"></div>
    <div class="quality-row" style="display:none"><span>Calidad:</span><select class="quality-select"></select></div>
    <div class="name-row">
      <span class="name-label">Nombre:</span>
      <input class="name-input" type="text" value="" placeholder="nombre del archivo"/>
    </div>
    <div class="actions">
      <button class="btn-action btn-dl">${iconMarkup('download')}<span>Descargar</span></button>
      <button class="btn-action btn-cancel" style="display:none;background:#4a1515;color:#fc8181;border:1px solid #742a2a;flex:0 0 auto;padding:7px 10px" title="Cancelar descarga" aria-label="Cancelar descarga">${iconMarkup('cancel')}</button>
      <button class="btn-action btn-url">${iconMarkup('copy')}<span>URL</span></button>
      <button class="btn-action btn-ffmpeg">${iconMarkup('terminal')}<span>FFmpeg</span></button>
    </div>
    <div class="progress-wrap">
      <div class="progress-bar-bg"><div class="progress-bar-fill" style="width:0%"></div></div>
      <div class="progress-text">
        <span class="progress-left"></span>
        <span class="progress-right">0%</span>
      </div>
      <span class="progress-status loading"></span>
    </div>
  `;

  card.querySelector('.card-ct').textContent=entry.contentType;
  card.querySelector('.card-time').textContent=entry.time;
  card.querySelector('.url-pill').textContent=entry.url;
  const input=card.querySelector('.name-input');
  const edit=previousEdit(entry);
  input.value=typeof edit.name==='string'?edit.name:name0;
  input.addEventListener('input',()=>rememberEdit(entry,{name:input.value}));
  const qualitySelect=card.querySelector('.quality-select');
  const img=card.querySelector('.preview-img');
  const preview=card.querySelector('.preview-row');
  preview.style.display='flex';
  img.alt='Vista previa no disponible';
  let poster=entry.poster, frames=entry.frames||[], frameIndex=0, timer=null;
  const shell=card.querySelector('.preview-shell');
  function showStill(){ const src=poster||frames.at(-1); if(src) img.src=src; }
  img.addEventListener('load',()=>shell.classList.add('ready'));
  img.addEventListener('error',()=>{shell.classList.remove('ready');const fallback=frames.at(-1);if(fallback&&img.getAttribute('src')!==fallback){poster='';img.src=fallback;}else img.removeAttribute('src');});
  showStill();
  shell.addEventListener('mouseenter',()=>{if(frames.length>1&&!timer)timer=setInterval(()=>{img.src=frames[++frameIndex%frames.length];},300);});
  shell.addEventListener('mouseleave',()=>{clearInterval(timer);timer=null;frameIndex=0;showStill();});
  card.refreshPreview=meta=>{frames=meta.frames?.length?meta.frames:frames; poster=meta.poster||poster; if(!timer) {const src=poster||frames.at(-1); if(src&&img.getAttribute('src')!==src)img.src=src;}};
  card.stopPreview=()=>clearInterval(timer);
  if(entry.height) card.querySelector('.quality-info').textContent=entry.height+'p · reproducción actual';
  if(entry.duration){
    const seconds=Math.round(entry.duration);
    card.querySelector('.duration').textContent=`Duración: ${Math.floor(seconds/3600)?Math.floor(seconds/3600)+':':''}${String(Math.floor(seconds/60)%60).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
    card.querySelector('.preview-row').style.display='flex';
  }
  if(type==='m3u8' && entry.qualities?.length){
    qualitySelect.appendChild(new Option('Automática (mejor)',entry.url));
    entry.qualities.forEach(q=>qualitySelect.appendChild(new Option(q.label,q.url)));
    card.querySelector('.quality-row').style.display='flex';
  }
  if(edit.quality&&[...qualitySelect.options].some(o=>o.value===edit.quality))qualitySelect.value=edit.quality;
  qualitySelect.addEventListener('change',()=>rememberEdit(entry,{quality:qualitySelect.value}));
  if(type==='mpd') card.querySelector('.quality-info').textContent='DASH · calidad automática';
  if(type==='youtube') card.querySelector('.quality-info').textContent='yt-dlp · MP4 automático';
  const urlPill=card.querySelector('.url-pill');
  const btnDl=card.querySelector('.btn-dl');
  const btnCancel=card.querySelector('.btn-cancel');
  const btnUrl=card.querySelector('.btn-url');
  const btnFfm=card.querySelector('.btn-ffmpeg');
  let activeDlId=null;

  function getFilename(){return (input.value.trim()||'video').replace(/\.(mp4|m3u8|mpd|mkv|ts)$/i,'')+'.mp4';}
  function getCmd(){
    const selectedUrl=qualitySelect.value||entry.url;
    return `ffmpeg -i "${selectedUrl}" -c copy "${getFilename()}"`;
  }

  urlPill.addEventListener('click',()=>{
    navigator.clipboard.writeText(entry.url).then(()=>{
      urlPill.style.background='#0d2a1a'; urlPill.style.color='#9ae6b4';
      setTimeout(()=>{urlPill.style.background='';urlPill.style.color='';},1500);
    });
  });
  btnUrl.addEventListener('click',()=>navigator.clipboard.writeText(entry.url).then(()=>flash(btnUrl,'copy','URL')));
  if(type==='youtube')btnFfm.style.display='none';
  else btnFfm.addEventListener('click',()=>navigator.clipboard.writeText(getCmd()).then(()=>flash(btnFfm,'terminal','FFmpeg')));

  btnDl.addEventListener('click',()=>{
    if(type==='youtube'&&!window.confirm('Confirma que es un vídeo propio o que tienes permiso expreso para descargarlo. Kraken no utiliza sesiones, cookies ni mecanismos para superar restricciones de acceso.'))return;
    activeDlId=`dl_${Date.now()}_${Math.random().toString(36).slice(2,7)}`;
    selectedDownloadByUrl.set(entry.url,{dlId:activeDlId,captureUrl:entry.url,startedAt:Date.now(),loaded:0,total:0,done:false});
    dlElements[activeDlId]=card;
    btnDl.disabled=true; iconText(btnDl,'loading','Descargando…');
    btnCancel.style.display='';
    chrome.runtime.sendMessage({
      type:'START_DOWNLOAD', tabId:currentTabId, authorized:type==='youtube',
      url:qualitySelect.value||entry.url, captureUrl:entry.url, filename:getFilename(), dlId:activeDlId, duration: Number.isFinite(entry.duration)?entry.duration:0,
    });
  });

  btnCancel.addEventListener('click',()=>{
    if(activeDlId) chrome.runtime.sendMessage({type:'CANCEL_DOWNLOAD',dlId:activeDlId});
    btnCancel.style.display='none';
  });

  const restored=previousDownload(entry);
  if(restored){
    activeDlId=restored.dlId||restored;
    dlElements[activeDlId]=card;
    if(typeof restored==='object'){
      if(!restored.done&&!restored.error&&!restored.cancelled){btnDl.disabled=true;iconText(btnDl,'loading','Descargando…');}
      updateProgress(restored);
    }
  }
  return card;
}

function render(captures){
  const list=document.getElementById('list');
  const bar=document.getElementById('statusbar');
  if(!captures||captures.length===0){
    for(const c of list.children)c.stopPreview?.();
    chrome.action.setBadgeText({tabId:currentTabId,text:''});
    bar.innerHTML='Sin vídeos detectados — dale play al vídeo';
    list.innerHTML=`<div class="empty"><div class="empty-icon">${iconMarkup('film')}</div>
      <div class="empty-title">Ningún stream detectado aún</div>
      <div class="empty-sub">Dale play al vídeo y aparecerá aquí</div></div>`;
    return;
  }
  bar.innerHTML=`<b>${captures.length}</b> stream${captures.length>1?'s':''} capturado${captures.length>1?'s':''}`;
  for(const c of list.children)c.stopPreview?.();
  list.innerHTML='';
  captures.forEach(e=>list.appendChild(buildCard(e)));
  chrome.action.setBadgeText({tabId:currentTabId,text:String(captures.length)});
}

chrome.tabs.query({active:true,currentWindow:true},([tab])=>{
  if(!tab) return;
  currentTabId=tab.id;
  chrome.runtime.sendMessage({type:'GET_DOWNLOADS'},resp=>{
    (resp?.downloads||[]).filter(d=>d.tabId===tab.id).forEach(d=>{
      if((!d.done&&!d.error&&!d.cancelled) || Date.now()-(d.startedAt||0)<86400000)
        selectedDownloadByUrl.set(d.captureUrl||d.url,d);
    });
    let busy=false, signature='', generation=0;
    const metaKey=`ui_${tab.id}_meta`;
    const withMeta=entries=>entries.map(e=>({...e,...savedMeta,pageTitle:((e.contentType==='video/youtube'?e.pageTitle:savedMeta.pageTitle)||e.pageTitle||'').replace(/^watch\s+/i,'').replace(/\s*[-|]\s*Lulustream\s*$/i,'').replace(/(?:[. ]mp4)+$/i,'')}));
    const signatureOf=cards=>JSON.stringify(cards.map(e=>[e.url,e.pageTitle,e.duration,e.height,e.qualities,e.aliases]));
    const display=cards=>{const key=signatureOf(cards);if(key!==signature&&!document.querySelector('.name-input:focus,.quality-select:focus')){render(cards);signature=key;}else if(key===signature){[...document.querySelectorAll('.card')].forEach((c,i)=>c.refreshPreview?.(cards[i]||{}));}};
    const refresh=async()=>{
      if(busy)return; busy=true; const gen=generation;
      try {
        const response=await request({type:'GET_CAPTURES',tabId:tab.id});
        if(!response)return;
        const raw=response.captures||[];
        if(gen!==generation)return;
        display(withMeta(raw));
        const [fresh, enriched]=await Promise.all([readPreview(tab.id),prepareCards(tab.id,raw)]);
        if(gen!==generation)return;
        const next=KrakenPresentation.mergeMeta(savedMeta,fresh);
        if(JSON.stringify(next)!==JSON.stringify(savedMeta)){savedMeta=next;await chrome.storage.session.set({[metaKey]:savedMeta}).catch(()=>{});}
        display(withMeta(enriched));
      } catch(e){console.warn('Kraken: actualización de tarjetas',e);} finally {busy=false;}
    };
    document.getElementById('btn-clear').addEventListener('click',()=>{generation++;signature='';savedMeta={};uiEdits.clear();});
    chrome.storage.session.get(null).then(data=>{savedMeta=data[metaKey]||{};for(const [k,v] of Object.entries(data))if(k.startsWith(`ui_${tab.id}_edit_`))uiEdits.set(k,v);}).catch(()=>{}).finally(()=>{refresh();setInterval(refresh,1800);});
  });
  document.getElementById('btn-clear').addEventListener('click',()=>{
    chrome.runtime.sendMessage({type:'CLEAR_TAB',tabId:tab.id},()=>render([]));
  });
});

function request(msg){return new Promise(resolve=>{const t=setTimeout(()=>resolve(null),2500);chrome.runtime.sendMessage(msg,r=>{clearTimeout(t);if(chrome.runtime.lastError)resolve(null);else resolve(r);});});}
async function readPreview(tabId){
  // Ask each frame separately; a single tabs.sendMessage would return an arbitrary frame.
  let ids=[];
  try {ids=(await chrome.scripting.executeScript({target:{tabId,allFrames:true},func:()=>true})).map(x=>x.frameId);} catch {}
  const metas=await Promise.all(ids.map(frameId=>new Promise(resolve=>{const t=setTimeout(()=>resolve(null),1200);chrome.tabs.sendMessage(tabId,{type:'READ_PREVIEW'},{frameId},r=>{clearTimeout(t);if(chrome.runtime.lastError)resolve(null);else resolve(r);});})));
  return metas.filter(Boolean).sort((a,b)=>Number(b.hasVideo)-Number(a.hasVideo)||(b.frames?.length||0)-(a.frames?.length||0)||b.width*b.height-a.width*a.height)[0]||{};
}
async function prepareCards(tabId,list){
  const enriched=await Promise.all(list.map(async e=>{
    const ttl=e.qualityError?30000:300000;
    if(getType(e.url,e.contentType)!=='m3u8'||(e.qualityCheckedAt&&Date.now()-e.qualityCheckedAt<ttl))return e;
    const r=await request({type:'GET_QUALITIES',tabId,url:e.url});
    return r?{...e,...r}:e;
  }));
  return KrakenPresentation.group(enriched);
}

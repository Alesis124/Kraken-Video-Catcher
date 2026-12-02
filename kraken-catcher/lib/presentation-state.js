/* Presentation only: does not modify media fetching, validation or access. */
(function(root){
  const pathKey=url=>{try{const u=new URL(url);return u.origin+u.pathname;}catch{return url;}};
  const info=url=>{try{const u=new URL(url);return {dir:u.origin+u.pathname.slice(0,u.pathname.lastIndexOf('/')+1),name:u.pathname.split('/').pop()};}catch{return {};}};
  function isHls(e){return /\.m3u8(?:[?#]|$)/i.test(e.url)||/mpegurl/i.test(e.contentType||'');}
  function isWebManifest(ct){return /^(?:application\/manifest\+json|application\/json)(?:\s*;|$)/i.test(ct||'');}
  function isAuxiliary(e){
    const ct=(e.contentType||'').split(';')[0].trim().toLowerCase();
    let path='';try{path=new URL(e.url).pathname;}catch{}
    return isWebManifest(ct)||/^(?:text\/vtt|application\/(?:ttml\+xml|x-subrip|vtt))$/.test(ct)||/\.(?:vtt|srt|ass|ssa|ttml|dfxp)$/i.test(path);
  }
  function group(entries){
    const items=entries.filter(e=>!isAuxiliary(e));
    const parents=new Map();
    for(const a of items){
      if(!isHls(a))continue;
      const x=info(a.url), links=new Set([...(a.qualities||[]).map(q=>pathKey(q.url)),...(a.related||[]).map(pathKey)]);
      for(const b of items){
        if(a===b||!isHls(b))continue;
        const y=info(b.url);if(!x.dir||!y.dir)continue;
        const explicit=links.has(pathKey(b.url));
        // Conservative provisional grouping until the actual manifest is read.
        const provisional=(!a.qualityCheckedAt||a.qualityError)&&x.dir===y.dir&&(
          (/^master\.m3u8$/i.test(x.name)&&/^index[_-]\d+(?:x\d+)?\.m3u8$/i.test(y.name))||
          (/^video\.m3u8$/i.test(x.name)&&/^video-v\d+-a\d+\.m3u8$/i.test(y.name)));
        if(explicit||provisional){const old=parents.get(b);if(!old||explicit&&!old.explicit)parents.set(b,{a,explicit});}
      }
    }
    // Never hide a confirmed master, and avoid cycles in malformed manifests.
    return items.filter(e=>!parents.has(e)||e.qualities?.length||parents.has(parents.get(e).a)).map(e=>({...e,aliases:[...new Set([e.url,...(e.aliases||[]),...items.filter(b=>parents.get(b)?.a===e&&!b.qualities?.length).flatMap(b=>[b.url,...(b.aliases||[])])])]}));
  }
  function mergeMeta(old={},fresh={}){
    const out={...old};
    if(old.hasVideo&&!fresh.hasVideo)return out;
    for(const k of ['pageTitle','poster'])if(typeof fresh[k]==='string'&&fresh[k].trim())out[k]=fresh[k];
    for(const k of ['duration','width','height'])if(Number.isFinite(fresh[k])&&fresh[k]>0)out[k]=fresh[k];
    if(Array.isArray(fresh.frames)&&fresh.frames.length>0)out.frames=fresh.frames.slice(-16);
    if(fresh.hasVideo)out.hasVideo=true;
    return out;
  }
  function formatTime(s){const n=Math.max(0,Math.ceil(Number(s)||0)),h=Math.floor(n/3600),m=Math.floor(n/60)%60;return h?`${h}:${String(m).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`:`${m}:${String(n%60).padStart(2,'0')}`;}
  const api={pathKey,group,mergeMeta,formatTime,isWebManifest,isAuxiliary};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KrakenPresentation=api;
})(globalThis);

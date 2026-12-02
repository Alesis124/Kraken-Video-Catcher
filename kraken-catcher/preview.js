// Samples only frames already being played by the page. Never seeks or starts playback.
(() => {
  const frames = new WeakMap();
  let cachedPoster=null;
  function bestVideo() {
    return [...document.querySelectorAll('video')].sort((a,b) => {
      const score=v=> (v.videoWidth*v.videoHeight || v.clientWidth*v.clientHeight) * (!v.paused?2:1);
      return score(b)-score(a);
    })[0];
  }
  function sample() {
    const v=bestVideo(); if(!v || v.readyState<2 || !v.videoWidth) return;
    let state=frames.get(v);
    const source=v.currentSrc||v.src;
    if(!state || state.source!==source || v.currentTime<state.time-1) state={source,time:-1,images:[]};
    if(Math.abs(v.currentTime-state.time)<0.2) return;
    try {
      const c=document.createElement('canvas'); c.width=240; c.height=Math.max(1,Math.round(240*v.videoHeight/v.videoWidth));
      const ctx=c.getContext('2d'); ctx.drawImage(v,0,0,c.width,c.height);
      const pixels=ctx.getImageData(0,0,c.width,c.height).data;
      let bright=0; for(let i=0;i<pixels.length;i+=64) if(pixels[i]+pixels[i+1]+pixels[i+2]>36) bright++;
      if(bright < pixels.length/64*0.025) return;
      state.images.push(c.toDataURL('image/jpeg',0.65)); state.images=state.images.slice(-16); state.time=v.currentTime; frames.set(v,state);
    } catch { /* Cross-origin/protected frames are not readable. */ }
  }
  setInterval(sample,300);
  chrome.runtime.onMessage.addListener((msg, sender, reply)=>{
    if(msg.type!=='READ_PREVIEW') return;
    sample(); const v=bestVideo(); const state=v&&frames.get(v);
    const poster=v?.poster||document.querySelector('.jw-preview')?.style.backgroundImage?.match(/url\(["']?(.*?)["']?\)/)?.[1]||document.querySelector('meta[property="og:image"]')?.content||'';
    let resolved=''; try {if(poster)resolved=new URL(poster,document.baseURI).href;} catch {}
    const result={pageTitle:document.querySelector('meta[property="og:title"]')?.content||document.title,
      poster:resolved, duration:Number.isFinite(v?.duration)?v.duration:0, width:v?.videoWidth||0,height:v?.videoHeight||0,
      frames:state?.images||[], hasVideo:!!v};
    if(resolved){
      if(cachedPoster?.url!==resolved){
        const promise=new Promise(resolve=>{
          const image=new Image();let done=false;
          const finish=value=>{if(done)return;done=true;clearTimeout(timeout);resolve(value);};
          const timeout=setTimeout(()=>finish(resolved),900);
          image.onload=()=>{try{const c=document.createElement('canvas');c.width=240;c.height=Math.max(1,Math.round(240*image.naturalHeight/image.naturalWidth));c.getContext('2d').drawImage(image,0,0,c.width,c.height);finish(c.toDataURL('image/jpeg',0.75));}catch{finish(resolved);}};
          image.onerror=()=>finish(resolved);image.src=resolved;
        });
        cachedPoster={url:resolved,promise};
      }
      cachedPoster.promise.then(value=>{result.poster=value;reply(result);});return true;
    }
    reply(result);
  });
})();

/* Explicit routing for standard, authorized media. */
(function(root){
  'use strict';
  function youtubePage(url){
    try {
      const u=new URL(url);
      if(u.protocol!=='https:'||u.username||u.password||u.port)return null;
      let id=null;
      if(['www.youtube.com','youtube.com','m.youtube.com'].includes(u.hostname)&&u.pathname==='/watch')id=u.searchParams.get('v');
      if(u.hostname==='youtu.be')id=u.pathname.slice(1);
      return /^[A-Za-z0-9_-]{11}$/.test(id||'')?'https://www.youtube.com/watch?v='+id:null;
    } catch {return null;}
  }
  function plan(url,contentType='') {
    const parsed=new URL(url);
    if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password)throw Error('Protocolo o URL no compatible');
    if(youtubePage(url))return {type:'DOWNLOAD_YOUTUBE',engine:'yt-dlp',fallback:null};
    const path=parsed.pathname.toLowerCase(),ct=contentType.split(';')[0].trim().toLowerCase();
    if(/\.(?:vtt|srt|ass|ssa|ttml|dfxp)$/.test(path)||ct==='text/vtt'||ct==='application/manifest+json')throw Error('Recurso auxiliar, no es un vídeo');
    if(path.endsWith('.m3u8')||['application/vnd.apple.mpegurl','application/x-mpegurl'].includes(ct))return {type:'DOWNLOAD_HLS',engine:'libav',fallback:null};
    if(path.endsWith('.mpd')||ct==='application/dash+xml')return {type:'DOWNLOAD_DASH',engine:'native',fallback:null};
    if(ct==='video/mp4'||path.endsWith('.mp4')&&(!ct||ct==='?'||ct==='application/octet-stream'||ct==='binary/octet-stream'))return {type:'DOWNLOAD_DIRECT',engine:'browser-staged',fallback:null};
    throw Error('Formato multimedia no compatible');
  }
  function next(){return null;}
  const api={plan,next,youtubePage};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.KrakenEngine=api;
})(globalThis);

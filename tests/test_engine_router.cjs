const test=require('node:test'),assert=require('node:assert/strict');
const engine=require('../kraken-catcher/lib/engine-router.js');
test('direct MP4 including MIME-identified extensionless resource',()=>{for(const r of [engine.plan('https://example.test/video.mp4'),engine.plan('https://example.test/raw?x=1','video/mp4')]){assert.equal(r.engine,'browser-staged');assert.equal(engine.next(r,{code:'NO_NATIVE_HOST'}),null);}});
test('HLS has no native fallback; DASH uses registered native host by default',()=>{assert.equal(engine.plan('https://example.test/MASTER.M3U8?x=1').engine,'libav');assert.equal(engine.plan('https://example.test/manifest.mpd#x').engine,'native');assert.equal(engine.plan('https://example.test/manifest.mpd').fallback,null);});
test('reject auxiliary, non-HTTP and unsupported resources',()=>{for(const [url,ct] of [['file:///tmp/movie.mp4',''],['https://example.test/splash.vtt','text/vtt'],['https://example.test/raw','text/vtt'],['https://example.test/file','application/manifest+json'],['https://example.test/unknown',''],['https://example.test/a.mp4','text/html']])assert.throws(()=>engine.plan(url,ct));});
test('canonical YouTube page route, no CDN token or playlist ID',()=>{
 const page='https://www.youtube.com/watch?v=abcdefghijk';
 assert.equal(engine.youtubePage('https://youtu.be/abcdefghijk?x=1'),page);
 assert.equal(engine.youtubePage('https://www.youtube.com/watch?v=abcdefghijk&list=foo'),page);
 assert.equal(engine.plan(page).engine,'yt-dlp');
 assert.equal(engine.youtubePage('https://youtube.com.evil.example/watch?v=abcdefghijk'),null);
 assert.equal(engine.youtubePage('https://manifest.googlevideo.com/api/manifest/hls_playlist'),null);
});

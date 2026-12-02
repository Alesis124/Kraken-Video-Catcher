import functools, json, shutil, subprocess, sys, tempfile, threading, unittest
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'kraken-native-host'))
import host

class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
    def guess_type(self,path):
        if path.endswith('.ts'): return 'video/mp2t'
        return super().guess_type(path)

class FakeApp:
    def __init__(self,target,root): self.target=target;self.root=root;self.finished=False
    def update_progress(self,*args): pass
    def request_save_path(self,job,name):
        assert any(p.stat().st_size>0 for p in self.root.glob('hls-standard-*/video.mp4'))
        assert not self.target.exists();return str(self.target)
    def job_finished(self,*a): self.finished=True

class StandardHLS(unittest.TestCase):
    def test_strict_playlist(self):
        base='https://example.test/manifest.m3u8';p='#EXTM3U\n#EXTINF:4,\npart.ts\n#EXT-X-ENDLIST'
        self.assertEqual(host.standard_hls_playlist(p,base)['segments'],[('https://example.test/part.ts',4)])
        for bad in [p.replace('part.ts','part.bin'),p.replace('part.ts','https://other.test/part.ts'),p.replace('part.ts','file:///part.ts'),p.replace('#EXTINF','#EXT-X-KEY:METHOD=AES-128\n#EXTINF'),p.replace('#EXT-X-ENDLIST','')]:
            with self.assertRaises(RuntimeError):host.standard_hls_playlist(bad,base)
    @unittest.skipUnless(host.FFMPEG_PATH and host.FFPROBE_PATH and host.requests,'Dependencies unavailable')
    def test_local_hls_native(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);web=root/'web';web.mkdir();staging=root/'staging';staging.mkdir();target=root/'result.mp4'
            sample=Path(__file__).resolve().parents[1]/'kraken-catcher/diagnostics/sample.ts'
            shutil.copyfile(sample,web/'part.ts')
            duration=float(subprocess.check_output([host.FFPROBE_PATH,'-v','error','-show_entries','format=duration','-of','default=noprint_wrappers=1:nokey=1',str(sample)]))
            (web/'index.m3u8').write_text(f'#EXTM3U\n#EXTINF:{duration},\npart.ts\n#EXT-X-ENDLIST\n')
            (web/'master.m3u8').write_text('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000\nindex.m3u8\n')
            server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(web)));thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
            try:
                url=f'http://127.0.0.1:{server.server_port}/master.m3u8';messages=[];app=FakeApp(target,staging)
                with patch.object(host,'staging_root',return_value=str(staging)),patch.object(host,'send_message',side_effect=messages.append):
                    host.KrakenHostApp.download_standard_ts(app,{'jobId':'test','url':url,'filename':'sample'},threading.Event())
                self.assertTrue(app.finished);self.assertEqual(messages[-1]['type'],'DONE');self.assertFalse(list(staging.iterdir()));self.assertTrue(any(m.get('unit')=='media_seconds' and m.get('total',0)>0 for m in messages))
                streams=json.loads(subprocess.check_output([host.FFPROBE_PATH,'-v','error','-show_entries','stream=codec_type,codec_name','-of','json',str(target)]))['streams'];self.assertEqual({s['codec_name'] for s in streams},{'h264','aac'})
            finally:server.shutdown();server.server_close();thread.join()
if __name__=='__main__':unittest.main()

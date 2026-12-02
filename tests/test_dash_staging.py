import sys, unittest, tempfile, threading, functools, os, subprocess, shutil, json
from pathlib import Path
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'kraken-native-host'))
import host
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self,*a): pass
class FakeApp:
    def __init__(self,target,root): self.target=target;self.root=root;self.progress=[];self.saved=False;self.finished=False
    def update_progress(self,job,loaded,total,status): self.progress.append((loaded,total,status))
    def request_save_path(self,job,name):
        assert any(p.is_file() and p.stat().st_size>0 for p in self.root.glob('dash-*/video.mp4'))
        assert not self.target.exists();self.saved=True;return str(self.target)
    def job_finished(self,*a): self.finished=True
    _fmt_time=staticmethod(host.KrakenHostApp._fmt_time)
class DashStaging(unittest.TestCase):
    def test_duration_values(self):
        for v in (None,0,-1,'nan','inf','N/A'):
            self.assertEqual(host.valid_duration(v),0)
        self.assertEqual(host.valid_duration('662.1'),662.1)
    def test_atomic_save(self):
        with tempfile.TemporaryDirectory() as d:
            a,b=Path(d)/'a',Path(d)/'b';a.write_bytes(b'local sample');host.move_completed(a,b,threading.Event());self.assertEqual(b.read_bytes(),b'local sample');self.assertFalse(a.exists())
    @unittest.skipUnless(host.FFMPEG_PATH and host.FFPROBE_PATH,'FFmpeg unavailable')
    def test_local_dash_unknown_duration_and_save_after_mux(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);web=root/'web';web.mkdir();staging=root/'staging';staging.mkdir();target=root/'result.mp4'
            sample=Path(__file__).resolve().parents[1]/'kraken-catcher/diagnostics/sample.mp4'
            subprocess.run([host.FFMPEG_PATH,'-v','error','-i',str(sample),'-map','0:v:0','-map','0:a:0','-c','copy','-f','dash',str(web/'manifest.mpd')],check=True,capture_output=True,timeout=20)
            server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(web)))
            thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
            try:
                url=f'http://127.0.0.1:{server.server_port}/manifest.mpd';messages=[];app=FakeApp(target,staging)
                with patch.object(host,'staging_root',return_value=str(staging)),patch.object(host,'send_message',side_effect=messages.append):
                    host.KrakenHostApp.download_dash(app,{'jobId':'local-test','url':url,'filename':'sample.mp4','duration':0},threading.Event())
                self.assertTrue(app.saved and app.finished);self.assertTrue(target.exists());self.assertFalse(list(staging.iterdir()));self.assertTrue(any(m.get('unit')=='media_seconds' and m.get('total',0)>0 for m in messages));self.assertEqual(messages[-1]['type'],'DONE')
                result=subprocess.check_output([host.FFPROBE_PATH,'-v','error','-show_entries','stream=codec_type','-of','json',str(target)]);self.assertEqual({s['codec_type'] for s in json.loads(result)['streams']},{'video','audio'})
            finally: server.shutdown();server.server_close();thread.join()
if __name__=='__main__':unittest.main()

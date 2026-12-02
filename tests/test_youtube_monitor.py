import sys, threading, unittest, importlib.util
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'kraken-native-host'))
from youtube_engine import monitor, YoutubeCancelled, diagnostic, command, check_cli

class Monitor(unittest.TestCase):
    def run_script(self, script, **kwargs):
        events=[]
        monitor([sys.executable,'-u','-c',script],threading.Event(),lambda *args: events.append(args),**kwargs)
        return events
    def test_phases(self):
        events=self.run_script("print('[youtube] Getting data'); print('KRAKEN:20|100|NA|2'); print('[Merger] merging')")
        self.assertIn(('progress',(20,100,2)),events)
        self.assertTrue(any(x[0]=='merge' for x in events))
        self.assertTrue(any(x[0]=='status' for x in events))
    def test_error(self):
        with self.assertRaisesRegex(RuntimeError,'HTTP Error 403') as err:
            self.run_script("print('ERROR: HTTP Error 403 https://example.com/?token=secret'); sys.exit(1)".replace('sys.exit','__import__(\"sys\").exit'))
        self.assertNotIn('secret',str(err.exception))
    def test_cli_parser_error(self):
        with self.assertRaisesRegex(RuntimeError, 'no such option: --bad'):
            self.run_script("import sys; print('Usage: yt-dlp [OPTIONS] URL'); print('yt-dlp: error: no such option: --bad', file=sys.stderr); sys.exit(2)")
    def test_unclassified_error(self):
        with self.assertRaisesRegex(RuntimeError, 'unexpected failure') as err:
            self.run_script("import sys; print('unexpected failure https://example.com/?token=secret', file=sys.stderr); sys.exit(2)")
        self.assertNotIn('secret',str(err.exception))
    @unittest.skipUnless(importlib.util.find_spec('yt_dlp'), 'yt-dlp not installed locally')
    def test_actual_cli_flags_offline(self):
        check_cli()
    def test_idle(self):
        with self.assertRaisesRegex(RuntimeError,'sin respuesta'):
            self.run_script('import time; time.sleep(20)',idle_timeout=.4)
    def test_cancel(self):
        event=threading.Event();event.set()
        with self.assertRaises(YoutubeCancelled):
            monitor([sys.executable,'-u','-c','import time; time.sleep(20)'],event,lambda *a:None)
    def test_command(self):
        c=command('https://youtu.be/abcdefghijk','video.%(ext)s','ffmpeg')
        self.assertIn('-u',c);self.assertEqual(c[c.index('--socket-timeout')+1],'20')
        self.assertIn('--no-cookies-from-browser',c)

if __name__=='__main__':unittest.main()

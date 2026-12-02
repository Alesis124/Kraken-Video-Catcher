import sys, tempfile, threading, unittest
from pathlib import Path
from unittest.mock import Mock, patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'kraken-native-host'))
import host

class TemporaryCleanup(unittest.TestCase):
    def test_direct_cancel_error_and_success(self):
        for outcome in ('cancel','error','success'):
            with self.subTest(outcome=outcome), tempfile.TemporaryDirectory() as d:
                root=Path(d)/'staging'; root.mkdir(); dest=Path(d)/'saved.mp4'
                app=Mock(); app.request_save_path.return_value=str(dest) if outcome=='success' else None
                response=Mock(); response.__enter__=Mock(return_value=response); response.__exit__=Mock(return_value=False)
                response.headers={'content-length':'6'}
                def chunks(*a,**kw):
                    yield b'abc'
                    if outcome=='error': raise OSError('synthetic read failure')
                    yield b'def'
                response.iter_content.side_effect=chunks
                client=Mock(); client.Session.return_value.get.return_value=response
                def message(m):
                    if m['type']=='DONE': self.assertEqual(list(root.iterdir()),[])
                with patch.object(host,'requests',client), patch.object(host,'staging_root',return_value=str(root)), patch.object(host,'send_message',side_effect=message):
                    args=(app,{'jobId':'test','url':'https://example.test/test.mp4'},threading.Event())
                    if outcome=='cancel':
                        with self.assertRaises(host.Cancelled): host.KrakenHostApp.download_direct(*args)
                    elif outcome=='error':
                        with self.assertRaises(OSError): host.KrakenHostApp.download_direct(*args)
                    else: host.KrakenHostApp.download_direct(*args)
                self.assertEqual(list(root.iterdir()),[])
                if outcome=='success': self.assertEqual(dest.read_bytes(),b'abcdef')
                else: self.assertFalse(dest.exists())

    def test_legacy_hls_cancel_at_save(self):
        with tempfile.TemporaryDirectory() as d:
            app=Mock(); app.request_save_path.return_value=None
            playlist=Mock(ok=True,text='#EXTM3U\n#EXTINF:4,\na.ts\n#EXT-X-ENDLIST',url='https://example.test/index.m3u8')
            segment=Mock(content=b'local synthetic bytes')
            client=Mock(); client.Session.return_value.get.side_effect=[playlist,segment]
            with patch.object(host,'requests',client), patch.object(host,'staging_root',return_value=d),patch.object(host,'send_message'):
                with self.assertRaises(host.Cancelled):
                    host.KrakenHostApp.download_and_mux(app,{'jobId':'test','m3u8Url':playlist.url},threading.Event())
            self.assertEqual(list(Path(d).iterdir()),[])

if __name__=='__main__': unittest.main()

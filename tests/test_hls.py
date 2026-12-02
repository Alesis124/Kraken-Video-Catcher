import sys, unittest
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'kraken-native-host'))
from host import parse_m3u8
class HLS(unittest.TestCase):
    def test_master(self):
        x=parse_m3u8('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=200\nlow.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=400\nhigh.m3u8', 'https://example.test/a/master.m3u8')
        self.assertEqual(x['best_variant'],'https://example.test/a/high.m3u8')
    def test_media(self):
        x=parse_m3u8('#EXTM3U\n#EXTINF:4.5,\na.ts?q=1\n#EXTINF:3,\nb.m4s', 'https://example.test/a/index.m3u8')
        self.assertEqual(len(x['segments']),2)
        self.assertEqual(x['segments'][0]['duration'],4.5)
    def test_rejected(self):
        x=parse_m3u8('#EXTM3U\n#EXTINF:4,\na.woff2\n#EXTINF:4,\nb.js', 'https://example.test/index.m3u8')
        self.assertEqual(x['rejected'],{'.woff2':1,'.js':1})
    def test_invalid(self):
        with self.assertRaises(RuntimeError): parse_m3u8('<html>error</html>','https://example.test/index.m3u8')
if __name__=='__main__': unittest.main()

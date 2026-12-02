import json, tempfile, unittest, sys, os, re
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'kraken-native-host'))
import setup_browser as sb
from youtube_engine import canonical_youtube,command,parse_progress

class Installer(unittest.TestCase):
    def test_identity(self):
        ident='abcdefghijklmnopabcdefghijklmnop'
        self.assertEqual(sb.validate_id(' '+ident+' '),ident)
        for bad in ('', 'x'*32, 'a'*31, 'a'*33):
            with self.assertRaises(ValueError): sb.validate_id(bad)
        manifest=json.loads((ROOT/'kraken-catcher/manifest.json').read_text())
        self.assertEqual(manifest['version'],'2.1')
        self.assertNotIn('key',manifest)
    @unittest.skipIf(os.name=='nt','Linux registration test')
    def test_registration_does_not_modify_profiles(self):
        with tempfile.TemporaryDirectory() as d:
            base=Path(d); config=base/'config'
            for sub in ('BraveSoftware/Brave-Browser','google-chrome'):
                (config/sub).mkdir(parents=True)
            ident='abcdefghijklmnopabcdefghijklmnop'
            locations=sb.register(ROOT,ident,config)
            self.assertEqual(len(locations),2)
            for name in locations:
                f=Path(name); data=json.loads(f.read_text())
                self.assertEqual(data['allowed_origins'],[f'chrome-extension://{ident}/'])
                self.assertEqual(Path(data['path']),ROOT/'kraken-native-host/host.sh')
            self.assertEqual(set((config).rglob('*.json')),set(map(Path,locations)))
            new_id='b'*32
            sb.register(ROOT,new_id,config)
            self.assertEqual(json.loads(Path(locations[0]).read_text())['allowed_origins'],[f'chrome-extension://{new_id}/'])
    def test_wrong_folder(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError): sb.register(d,'a'*32)

class Youtube(unittest.TestCase):
    def test_canonical(self):
        self.assertEqual(canonical_youtube('https://youtu.be/abcdefghijk?x=1'),'https://www.youtube.com/watch?v=abcdefghijk')
        for url in ['https://youtube.com.evil.example/watch?v=abcdefghijk','file:///tmp/x','https://youtube.com/watch?v=bad','https://evil@youtube.com/watch?v=abcdefghijk','https://www.youtube.com:443/watch?v=abcdefghijk']:
            self.assertIsNone(canonical_youtube(url))
    def test_command_is_restricted(self):
        cmd=command('https://www.youtube.com/watch?v=abcdefghijk&list=foo','/tmp/video.%(ext)s','/usr/bin/ffmpeg')
        for flag in ['--ignore-config','--no-cookies','--no-cookies-from-browser','--no-playlist']:self.assertIn(flag,cmd)
        self.assertNotIn('--no-netrc',cmd)
        self.assertNotIn('--netrc',cmd)
        self.assertEqual(cmd[-1],'https://www.youtube.com/watch?v=abcdefghijk')
    def test_progress(self):
        self.assertEqual(parse_progress('KRAKEN:100|NA|200|4'),(100,200,4))
        self.assertIsNone(parse_progress('some log'))

if __name__=='__main__':unittest.main()

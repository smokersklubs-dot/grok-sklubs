import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from media_inspect import analyze


class MediaTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory()
        cls.root = Path(cls.tmp.name)
        (cls.root/'uploads').mkdir()
        (cls.root/'exports').mkdir()
        cls.file = cls.root/'uploads'/'test.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=blue:s=160x90:r=30:d=3',
                        '-f','lavfi','-i','sine=frequency=440:sample_rate=16000:duration=1',
                        '-f','lavfi','-i','anullsrc=r=16000:cl=mono:d=1',
                        '-f','lavfi','-i','sine=frequency=660:sample_rate=16000:duration=1',
                        '-filter_complex','[1:a][2:a][3:a]concat=n=3:v=0:a=1[a]',
                        '-map','0:v','-map','[a]','-c:v','libx264','-c:a','aac','-shortest',str(cls.file)],check=True)
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=red:s=160x90:r=30:d=1','-c:v','libx264',str(cls.root/'uploads'/'silent.mp4')],check=True)
        os.symlink(cls.file,cls.root/'uploads'/'link.mp4')
        (cls.root/'exports'/'render.mp4').write_bytes(cls.file.read_bytes())

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def req(self, **kw):
        return analyze(self.root, {'folder':'uploads','filename':'test.mp4', **kw})

    def test_probe(self):
        r=self.req(); self.assertAlmostEqual(r['duration'],3,places=1)
        self.assertEqual(r['video']['width'],160); self.assertEqual(r['video']['avg_frame_rate'],'30/1')
        self.assertEqual(r['audio']['codec_type'],'audio')

    def test_silence(self):
        r=self.req(mode='silence',length=3)
        self.assertEqual(len(r['silences']),1)
        self.assertAlmostEqual(r['silences'][0]['start'],1,delta=.1)
        self.assertAlmostEqual(r['silences'][0]['end'],2,delta=.1)

    def test_source_time(self):
        r=self.req(mode='silence',start=.5,length=2)
        self.assertAlmostEqual(r['silences'][0]['start'],1,delta=.1)
        self.assertAlmostEqual(r['silences'][0]['end'],2,delta=.1)

    def test_reject_paths(self):
        for name in ['../test.mp4','https://example.test/x.mp4','/tmp/test.mp4']:
            with self.assertRaises(ValueError): self.req(filename=name)
        with self.assertRaises(OSError): self.req(filename='link.mp4')

    def test_no_audio(self):
        self.assertIsNone(self.req(filename='silent.mp4')['audio'])
        with self.assertRaises(ValueError): self.req(filename='silent.mp4',mode='silence')

    def test_bounds(self):
        for values in [{'length':61},{'start':3},{'threshold':-100},{'minimum':0},{'mode':'shell'}]:
            with self.assertRaises(ValueError): self.req(**{'mode':'silence',**values})

    def test_audio_levels(self):
        r=self.req(mode='silence',length=3)
        self.assertLessEqual(r['peakDbfs'],0)
        self.assertLess(r['rmsDbfs'],r['peakDbfs'])

    def test_export_probe_only(self):
        r=self.req(folder='exports',filename='render.mp4')
        self.assertEqual(r['video']['codec_name'],'h264')
        with self.assertRaises(ValueError): self.req(folder='exports',filename='render.mp4',mode='silence')

    def test_integrated_loudness(self):
        r=self.req(mode='loudness',length=3)
        self.assertIsInstance(r['integratedLufs'],float)
        self.assertIsInstance(r['truePeakDbtp'],float)
        self.assertGreater(r['integratedLufs'],-60)
        self.assertLess(r['truePeakDbtp'],0)
        self.assertEqual(r['requestedSeconds'],3)
        with self.assertRaises(ValueError): self.req(filename='silent.mp4',mode='loudness')
        with self.assertRaises(ValueError): self.req(mode='loudness',length=301)

    def test_full_export_decode(self):
        r=self.req(folder='exports',filename='render.mp4',mode='decode')
        self.assertTrue(r['decodePassed'])
        self.assertTrue(r['visualInspectionRequired'])
        with self.assertRaises(ValueError): self.req(mode='decode')
        (self.root/'exports'/'broken.mp4').write_bytes(b'broken media')
        with self.assertRaises((ValueError, KeyError, subprocess.CalledProcessError)):
            self.req(folder='exports',filename='broken.mp4',mode='decode')

    def test_read_only(self):
        original=self.file.read_bytes();self.req(mode='silence',length=3)
        self.assertEqual(self.file.read_bytes(),original)


if __name__ == '__main__': unittest.main()

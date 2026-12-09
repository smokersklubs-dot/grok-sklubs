import math
from pathlib import Path
import struct
import tempfile
import unittest
import wave
from render import clip_fade_filters, mix_tracks


class ClipFades(unittest.TestCase):
    def test_filter_math(self):
        clip={"inPoint":0,"outPoint":2,"speed":2,"fadeIn":1,"fadeOut":1}
        self.assertEqual(clip_fade_filters(clip),"afade=t=in:st=0:d=0.500000,afade=t=out:st=0.500000:d=0.500000,")
        self.assertEqual(clip_fade_filters({"inPoint":0,"outPoint":1}),"")
        with self.assertRaises(ValueError):
            clip_fade_filters({"inPoint":0,"outPoint":1,"fadeIn":-1})

    def test_real_ffmpeg_audio_fades(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d); source=root/"tone.wav"
            with wave.open(str(source),"wb") as w:
                w.setnchannels(1);w.setsampwidth(2);w.setframerate(48000)
                w.writeframes(struct.pack("<48000h",*(int(12000*math.sin(2*math.pi*440*i/48000)) for i in range(48000))))
            base={"path":"tone","start":0,"inPoint":0,"outPoint":1,"volume":1}
            out=mix_tracks([{**base,"fadeIn":.2,"fadeOut":.2}],{"tone":str(source)},1,root)
            with wave.open(out,"rb") as w:
                self.assertEqual(w.getnchannels(),2);self.assertEqual(w.getframerate(),48000)
                raw=w.readframes(w.getnframes())
            samples=struct.unpack("<"+"h"*(len(raw)//2),raw)[::2]
            def rms(a,b):
                values=samples[int(a*48000):int(b*48000)]
                return math.sqrt(sum(x*x for x in values)/len(values))
            middle=rms(.4,.6)
            self.assertGreater(middle,2000)
            self.assertLess(rms(0,.02),middle*.15)
            self.assertLess(rms(.98,1),middle*.15)


if __name__=="__main__":unittest.main()

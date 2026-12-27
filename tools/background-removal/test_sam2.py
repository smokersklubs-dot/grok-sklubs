"""Semantic-selection tests, synthetic fixture owned by this project, no network."""
import os
from pathlib import Path
import tempfile
import unittest

import numpy as np
from PIL import Image,ImageDraw
import sam2


def fixture():
    w,h=640,420
    a=np.zeros((h,w,3),dtype=np.uint8)
    for y in range(h): a[y]=[180+y//12,172+y//12,160+y//12]
    im=Image.fromarray(a)
    d=ImageDraw.Draw(im);d.ellipse((35,342,300,375),fill="#8f8577");d.ellipse((365,333,580,358),fill="#8f8577")
    shapes=[[(62,77),(252,79),(277,104),(271,343),(252,354),(73,353),(52,334),(44,104)],
        [(410,112),(535,112),(552,132),(552,330),(531,343),(409,343),(391,328),(391,131)]]
    masks=[]
    for i,shape in enumerate(shapes):
        m=Image.new("L",(w,h));ImageDraw.Draw(m).polygon(shape,fill=255);masks.append(np.array(m)>0)
        d.polygon(shape,fill=["#137e80","#ad6c2b"][i]);x=80 if i==0 else 414
        d.rectangle((x,155,x+140 if i==0 else x+110,210),fill="#ece0bb")
        d.text((x+10,170),["OLL0","PACK"][i],fill="#28272b")
        d.line((x,110,x+100,110),fill="#4db5ae" if i==0 else "#eab467",width=3)
    return im,masks


class TestPrompt(unittest.TestCase):
    def test_bad_prompt(self):
        for v in [{},{"points":[]},{"points":[{"x":0.1,"y":0.2,"positive":False}]},{"box":[0.9,0.2,0.2,0.8]},
                  {"box":[0,0,float("nan"),1]},{"points":[{"x":1.1,"y":0.2,"positive":True}]},
                  {"box":[0,0,1,1],"url":"http://x"}]:
            with self.assertRaises(ValueError):sam2.prompt_tensors(v)

    def test_disabled_no_file(self):
        with tempfile.TemporaryDirectory() as td:
            out=Path(td)/"out.png"
            with self.assertRaisesRegex(ValueError,"disabled"):
                sam2.run("missing",out,"missing","missing",{"box":[0,0,1,1]})
            self.assertFalse(out.exists())

    @unittest.skipUnless(os.getenv("PINNED_SAM_ENCODER") and os.getenv("PINNED_SAM_DECODER"),"real weights not configured")
    def test_two_real_semantic_selections(self):
        im,masks=fixture()
        original=np.array(im.convert("RGBA"));original[195:205,140:150,3]=0;original[210:220,140:150,3]=128
        img=Image.fromarray(original)
        enc=sam2.load_model(Path(os.environ["PINNED_SAM_ENCODER"]),sam2.ENCODER_ID)
        dec=sam2.load_model(Path(os.environ["PINNED_SAM_DECODER"]),sam2.DECODER_ID)
        w,h=img.size
        for i,(box,pos,neg) in enumerate([((35,60,290,365),(140,180),(470,250)),((378,95,565,354),(470,250),(140,180))]):
            x0,y0,x1,y1=box
            p={"box":[x0/w,y0/h,x1/w,y1/h],"points":[{"x":pos[0]/w,"y":pos[1]/h,"positive":True},{"x":neg[0]/w,"y":neg[1]/h,"positive":False}]}
            out=np.array(sam2.select_object(img,p,enc,dec))
            selected=out[:,:,3]>0
            exact=masks[i]&(original[:,:,3]>0)
            iou=np.sum(selected&exact)/np.sum(selected|exact)
            self.assertGreater(iou,.95)
            self.assertFalse(np.any(selected&masks[1-i]))
            np.testing.assert_array_equal(out[:,:,:3],original[:,:,:3])
            self.assertTrue(((out[:,:,3]==0)|(out[:,:,3]==original[:,:,3])).all())
            self.assertEqual(out.shape,original.shape)
            if i==0:self.assertEqual(out[210:220,140:150,3].min(),128)
        # One point on the unambiguous product body, and a box without points, are valid modes.
        for p,i in [({"points":[{"x":140/w,"y":130/h,"positive":True}]},0),
                    ({"box":[378/w,95/h,565/w,354/h]},1)]:
            out=np.array(sam2.select_object(img,p,enc,dec))[:,:,3]>0
            exact=masks[i]&(original[:,:,3]>0)
            self.assertGreater(np.sum(out&exact)/np.sum(out|exact),.95)
        # Clicking the label alone is ambiguous: it may select only the label. The UI must preview and recommend a box.
        label=np.array(sam2.select_object(img,{"points":[{"x":140/w,"y":180/h,"positive":True},
          {"x":470/w,"y":250/h,"positive":False}]},enc,dec))[:,:,3]>0
        self.assertFalse(np.any(label&masks[1]))
        self.assertLess(np.sum(label&masks[0])/np.sum(label|masks[0]),.5)



if __name__=="__main__":unittest.main()

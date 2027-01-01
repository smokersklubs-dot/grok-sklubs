"""Offline unit tests. No GPU, models, network or deployment."""
import argparse
import hashlib
import importlib.util
import pathlib
import tempfile
import unittest
from unittest.mock import patch

def load(filename):
    path = pathlib.Path(__file__).with_name(filename)
    spec = importlib.util.spec_from_file_location(path.stem, path)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m

llm = load("ollobu-gpu-launch.py")
media = load("ollobu-media-local.py")

class LabPolicyTest(unittest.TestCase):
    def test_locked_image_profile(self):
        prompt,negative,steps=media.wan_settings(media.WAN,"image-to-video","product-locked","orbit")
        self.assertIn("Locked studio shot",prompt)
        self.assertIn("camera orbit",negative)
        self.assertEqual(steps,40)
        for model,mode in [(media.WAN,"text-to-video"),("wrong","image-to-video")]:
            with self.assertRaises(ValueError):
                media.wan_settings(model,mode,"product-locked","")
        self.assertEqual(media.wan_settings(media.WAN,"image-to-video","baseline","orbit")[2],24)

    def test_product_framing_is_opt_in(self):
        baseline=media.wan_settings(media.WAN,"text-to-video","baseline","original")
        self.assertEqual((baseline[0],baseline[2]),("original",24))
        prompt,negative,steps=media.wan_settings(media.WAN,"text-to-video","product-wide","original")
        self.assertIn("fully visible from sealed top to base",prompt)
        self.assertIn("frontal",prompt)
        self.assertIn("generous empty margins",prompt)
        self.assertIn("stationary pouch",prompt)
        self.assertIn("moving light reflection",prompt)
        self.assertNotIn("turns",prompt)
        for risk in ("cropped edges","cropped base","rotation","camera movement","profile view","color shifts","morphing"):
            self.assertIn(risk,negative)
        self.assertEqual(steps,40)

    def test_product_framing_rejects_other_modes(self):
        for model,mode,profile in [(media.WAN,"image-to-video","product-wide"),
                                   ("flux","text-to-video","product-wide"),(media.WAN,"text-to-video","unknown")]:
            with self.assertRaises(ValueError):
                media.wan_settings(model,mode,profile,"fixture")

    def test_selected_exactly_three(self):
        self.assertEqual(set(llm.MODELS),{"minicpm5-15b","muse-glimmer-30b","qwen4-35b-a3b"})
    def test_opt_in_required(self):
        with self.assertRaises(SystemExit): llm.require_isolated_lab({})
        llm.require_isolated_lab({"OLLOBU_GPU_ISOLATED_LAB":"1"})
    def test_distinct_two_gpu(self):
        self.assertEqual(llm.gpu_indexes("2,1"),(2,1))
        for value in ("0","0,0","0,1,2","0,-1","0,x"):
            with self.assertRaises(argparse.ArgumentTypeError): llm.gpu_indexes(value)
    def test_no_vram_pooling_or_fallback(self):
        inv={0:("GPU-a",16384),1:("GPU-b",4000)}
        with self.assertRaises(SystemExit): llm.select_devices(inv,(0,1),6144)
        with self.assertRaises(SystemExit): llm.select_devices(inv,(0,2),6144)
        self.assertEqual(llm.select_devices(inv,(0,1),4000),[("GPU-a",16384),("GPU-b",4000)])
    def test_single_gpu_explicit_and_conservative_vram(self):
        inv={0:("GPU-a",40960),1:("GPU-b",16384)}
        self.assertEqual(llm.select_devices(inv,(0,),13312,single=True),[("GPU-a",40960)])
        for indexes in ((1,), (0,1), (2,)):
            with self.assertRaises(SystemExit): llm.select_devices(inv,indexes,13312,single=True)
        with self.assertRaises(SystemExit): llm.select_devices(inv,(0,),13312)
    def test_single_gpu_command_and_runtime(self):
        p=llm.MODELS["qwen4-35b-a3b"]
        args=llm.build_args("llama-server","qwen4-35b-a3b",p,p["files"],18081,"key",single=True)
        self.assertEqual(args[args.index("--device")+1],"CUDA0")
        self.assertEqual(args[args.index("--split-mode")+1],"none")
        self.assertNotIn("--tensor-split",args)
        self.assertIn("--api-key-file",args)
        r=lambda out:type("Proc",(),{"stdout":out,"stderr":""})()
        with patch.object(llm.subprocess,"run",side_effect=[r("version: 13710"),r("CUDA0: NVIDIA A100")]):
            llm.validate_runtime("llama-server",13710,{},single=True)
        with patch.object(llm.subprocess,"run",side_effect=[r("version: 13710"),r("CPU only")]):
            with self.assertRaises(SystemExit): llm.validate_runtime("llama-server",13710,{},single=True)
    def test_exact_hashes_for_all_shards_and_draft(self):
        profile=llm.MODELS["qwen4-35b-a3b"]
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d)
            sums={}
            for name in profile["files"]:
                p=root/name; p.parent.mkdir(parents=True,exist_ok=True); p.write_bytes(b"GGUF" + name.encode())
                sums[name]=hashlib.sha256(b"GGUF" + name.encode()).hexdigest()
            self.assertEqual(len(llm.verify_weights(root,profile,sums)),2)
            with self.assertRaises(SystemExit): llm.verify_weights(root,profile,{})
            (root/profile["files"][1]).write_bytes(b"bad")
            with self.assertRaises(SystemExit): llm.verify_weights(root,profile,sums)
    def test_benchmark_command_dual_cuda_and_loopback(self):
        for alias,profile in llm.MODELS.items():
            paths=[pathlib.Path(n) for n in profile["files"]]
            args=llm.build_args("llama-server",alias,profile,paths,18081,"secret-file")
            for flag,value in (("--device","CUDA0,CUDA1"),("--tensor-split","1,1"),("--host","127.0.0.1"),("-a",alias),("-c","8192")):
                self.assertEqual(args[args.index(flag)+1],value)
            self.assertIn("--api-key-file",args)
    def test_muse_draft_and_qwen_mtp(self):
        p=llm.MODELS["muse-glimmer-30b"]
        a=llm.build_args("llama-server","muse-glimmer-30b",p,p["files"],18081,"key")
        self.assertEqual(a[a.index("--model-draft")+1],p["files"][1])
        self.assertIn("draft-dflash",a)
        p=llm.MODELS["qwen4-35b-a3b"]
        a=llm.build_args("llama-server","qwen4-35b-a3b",p,p["files"],18081,"key")
        self.assertIn("draft-mtp",a)
        self.assertNotIn("--model-draft",a)
    def test_runtime_requires_both_cuda_devices(self):
        r=lambda out:type("Proc",(),{"stdout":out,"stderr":""})()
        with patch.object(llm.subprocess,"run",side_effect=[r("version: 13710"),r("CUDA0: Tesla T4")]):
            with self.assertRaises(SystemExit):llm.validate_runtime("llama-server",13710,{})
        with patch.object(llm.subprocess,"run",side_effect=[r("version: 13710"),r("CUDA0: Tesla T4\nCUDA1: Tesla T4")]):
            llm.validate_runtime("llama-server",13710,{})
    def test_runtime_wrong_build(self):
        r=type("Proc",(),{"stdout":"version: 13085","stderr":""})()
        with patch.object(llm.subprocess,"run",return_value=r):
            with self.assertRaises(SystemExit):llm.validate_runtime("llama-server",13710,{})
    def test_only_fixed_api_paths(self):
        with self.assertRaises(SystemExit):llm.request(18081,"unused","GET","https://external.invalid")
    def test_media_disabled_by_default_and_wan_blocked(self):
        env={"OLLOBU_GPU_ISOLATED_LAB":"1","OLLOBU_GPU_MEDIA_LAB":"1"}
        with self.assertRaises(SystemExit):media.validate_request(media.FLUX,"text-to-image",{},"test")
        with self.assertRaises(SystemExit):media.validate_request(media.WAN,"text-to-video",env,"test")
        media.validate_request(media.FLUX,"text-to-image",env,"test")
        media.validate_request(media.FLUX,"image-edit",env,"test",pathlib.Path("source.png"))
        with self.assertRaises(SystemExit):media.validate_request(media.FLUX,"image-edit",env,"test")
        with self.assertRaises(SystemExit):media.validate_request(media.FLUX,"text-to-image",env,"test",pathlib.Path("source.png"))
    def test_wan_requires_explicit_experimental_flag(self):
        env={"OLLOBU_GPU_ISOLATED_LAB":"1","OLLOBU_GPU_MEDIA_LAB":"1","OLLOBU_GPU_WAN_LAB":"1"}
        media.validate_request(media.WAN,"text-to-video",env,"test")
        media.validate_request(media.WAN,"image-to-video",env,"test",pathlib.Path("source.png"))
        with self.assertRaises(SystemExit):media.validate_request(media.WAN,"image-to-video",env,"test")
        with self.assertRaises(SystemExit):media.validate_request(media.WAN,"text-to-video",env,"test",pathlib.Path("source.png"))
    def test_device_mismatch_fails_closed(self):
        media.require_device("cuda:1","cuda:1")
        for actual in ("cpu","cuda:0"):
            with self.assertRaises(RuntimeError):media.require_device(actual,"cuda:1")
    def test_parameterless_time_projection_and_mismatch(self):
        from types import SimpleNamespace
        def fake_module(params=(), buffers=()):
            return SimpleNamespace(parameters=lambda: iter(params), buffers=lambda: iter(buffers))
        device = "cuda:1"
        media.require_module_device(fake_module(),device)
        media.require_module_device(fake_module([SimpleNamespace(device=device)]),device)
        for actual in ("cpu","cuda:0"):
            misplaced=SimpleNamespace(device=actual)
            with self.assertRaises(RuntimeError):media.require_module_device(fake_module([misplaced]),device)
            with self.assertRaises(RuntimeError):media.require_module_device(fake_module(buffers=[misplaced]),device)
    def test_wan_bf16_requires_native_ampere_or_newer_and_24_gib(self):
        for cap,supported,free in [((7,5),True,40),((8,0),False,40),((8,0),True,23)]:
            with self.assertRaises(SystemExit):
                media.wan_precision("bf16",cap,supported,free*2**30)
        self.assertEqual(media.wan_precision("bf16",(8,0),True,40*2**30),"bf16")
        self.assertEqual(media.wan_precision("bf16",(12,0),True,96*2**30),"bf16")

    def test_wan_fp16_baseline_no_automatic_fallback(self):
        self.assertEqual(media.wan_precision("fp16",(7,5),False,15*2**30),"fp16")
        with self.assertRaises(SystemExit):
            media.wan_precision("fp16",(7,5),False,13*2**30)
        with self.assertRaises(ValueError):
            media.wan_precision("auto",(8,0),True,40*2**30)

    def test_video_normalized_float_motion_and_shape(self):
        import numpy as np
        frames=np.zeros((17,8,12,3),dtype=np.float32)
        frames[::2,:,:,:]=0.5
        a,motion=media.normalize_video(frames,width=12,height=8)
        self.assertEqual(a.dtype,np.uint8)
        self.assertGreater(motion,0.15)
        with self.assertRaises(ValueError):media.normalize_video(np.zeros_like(frames),width=12,height=8)
        with self.assertRaises(ValueError):media.normalize_video(frames[:-1],width=12,height=8)
        frames[0,0,0,0]=float("nan")
        with self.assertRaises(ValueError):media.normalize_video(frames,width=12,height=8)
    def test_video_output_extension(self):
        with tempfile.TemporaryDirectory() as d:
            target=pathlib.Path(d)/"result.mp4"
            self.assertEqual(media.output_path(target,media.WAN),target)
            with self.assertRaises(SystemExit):media.output_path(target.with_suffix(".png"),media.WAN)
    def test_media_verify_local_exact_manifest(self):
        with tempfile.TemporaryDirectory() as d:
            root=pathlib.Path(d); p=root/"model_index.json"; p.write_bytes(b"{}")
            checks={p.name:hashlib.sha256(b"{}").hexdigest()}
            self.assertEqual(media.verify_snapshot(root,checks),root.resolve())
            (root/"unexpected").write_bytes(b"unexpected")
            with self.assertRaises(SystemExit):media.verify_snapshot(root,checks)
            (root/"unexpected").unlink()
            p.write_bytes(b"bad")
            with self.assertRaises(SystemExit):media.verify_snapshot(root,checks)
    def test_media_output_no_overwrite(self):
        with tempfile.TemporaryDirectory() as d:
            target=pathlib.Path(d)/"result.png"
            self.assertEqual(media.output_path(target),target)
            target.write_bytes(b"existing")
            with self.assertRaises(SystemExit):media.output_path(target)
            with self.assertRaises(SystemExit):media.output_path(target.with_suffix(".mp4"))

if __name__=="__main__":
    unittest.main()

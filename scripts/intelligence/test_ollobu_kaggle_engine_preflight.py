"""Synthetic archives and CPU processes only; never load the models or CUDA."""
import hashlib
import importlib.util
import io
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("gpu_launch", Path(__file__).with_name("ollobu-gpu-launch.py"))
gpu = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gpu)


def pack(path, items):
    with tarfile.open(path, "w:gz") as out:
        for name, value in items.items():
            entry = tarfile.TarInfo(name)
            if isinstance(value, str):
                entry.type = tarfile.SYMTYPE
                entry.linkname = value
                out.addfile(entry)
            else:
                entry.mode = 0o755
                entry.size = len(value)
                out.addfile(entry, io.BytesIO(value))
    return hashlib.sha256(path.read_bytes()).hexdigest()


class EnginePreflightTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.archives = self.root / "archives"
        self.archives.mkdir()
        self.dest = self.root / "extracted"
        self.dest.mkdir()
        self.a, self.b = tuple(gpu.ENGINE_ARCHIVES)
        self.contents = {"package/llama-server": b"\x7fELF synthetic test data",
                         "package/libggml-cuda.so.0": b"test",
                         "package/libggml-cuda.so": "libggml-cuda.so.0"}
        self.runtime = {f"runtime/{name}.12": b"test" for name in
                        ("libcudart.so", "libcublas.so", "libcublasLt.so")}

    def pins(self):
        return {self.a: pack(self.archives / self.a, self.contents),
                self.b: pack(self.archives / self.b, self.runtime)}

    def test_exact_pins_and_complete_aliases_no_execution(self):
        with patch.object(gpu, "ENGINE_ARCHIVES", self.pins()), patch.object(gpu.subprocess, "Popen") as invoke:
            server, libs = gpu.extract_verified_engine(self.archives, self.dest)
            self.assertEqual(server.name, "llama-server")
            self.assertEqual(len(libs), 2)
            invoke.assert_not_called()

    def test_tampered_archive_refused(self):
        pins = self.pins()
        (self.archives / self.a).write_bytes(b"bad")
        with patch.object(gpu, "ENGINE_ARCHIVES", pins), self.assertRaisesRegex(SystemExit,"SHA-256 mismatch"):
            gpu.extract_verified_engine(self.archives, self.dest)

    def test_missing_original_archive_refused(self):
        with patch.object(gpu, "ENGINE_ARCHIVES", self.pins()):
            (self.archives / self.b).unlink()
            with self.assertRaisesRegex(SystemExit,"unavailable"):
                gpu.extract_verified_engine(self.archives, self.dest)

    def test_zero_byte_shared_library_refused(self):
        self.runtime["runtime/libcublas.so.12"] = b""
        with patch.object(gpu, "ENGINE_ARCHIVES", self.pins()), self.assertRaisesRegex(SystemExit,"empty"):
            gpu.extract_verified_engine(self.archives, self.dest)

    def test_broken_alias_refused(self):
        self.contents["package/libggml-cuda.so"] = "missing.so.0"
        with patch.object(gpu, "ENGINE_ARCHIVES", self.pins()), self.assertRaisesRegex(SystemExit,"Broken"):
            gpu.extract_verified_engine(self.archives, self.dest)

    def test_escaping_archive_member_refused(self):
        self.contents["../outside"] = b"bad"
        with patch.object(gpu, "ENGINE_ARCHIVES", self.pins()), self.assertRaises(SystemExit):
            gpu.extract_verified_engine(self.archives, self.dest)
        self.assertFalse((self.root / "outside").exists())

    def test_bad_gguf_header_rejected_even_with_matching_hash(self):
        path = self.root / "model.gguf"
        path.write_bytes(b"wrong format")
        with self.assertRaisesRegex(SystemExit,"GGUF file header"):
            gpu.check_file(path, hashlib.sha256(path.read_bytes()).hexdigest())

    def test_serve_missing_pins_refused_before_gpu_inventory(self):
        with patch.object(sys, "argv", ["launch","serve","--model","muse-glimmer-30b"]), \
             patch.dict(gpu.os.environ, {"OLLOBU_GPU_ISOLATED_LAB":"1"}), \
             patch.object(gpu,"gpu_inventory") as inventory, patch.object(gpu.subprocess,"Popen") as invoke:
            with self.assertRaisesRegex(SystemExit,"Pinned build archives"):
                gpu.main()
            inventory.assert_not_called()
            invoke.assert_not_called()

    def test_verify_action_no_gpu_or_engine_execution(self):
        import json
        key = "muse-glimmer-30b"
        profile = gpu.MODELS[key]
        weights = self.root / "weights"
        weights.mkdir()
        manifest = self.root / "manifest.json"
        sums = {}
        for filename in profile["files"]:
            content = b"GGUF" + filename.encode()
            (weights / filename).write_bytes(content)
            sums[filename] = hashlib.sha256(content).hexdigest()
        manifest.write_text(json.dumps(sums))
        argv = ["launch","verify","--model",key,"--weights-dir",str(weights),
                "--sha256-manifest",str(manifest),"--engine-archive-dir",str(self.archives)]
        with patch.object(gpu, "ENGINE_ARCHIVES", self.pins()), patch.object(sys, "argv", argv), \
             patch.object(gpu,"gpu_inventory") as inventory, patch.object(gpu.subprocess,"Popen") as invoke, \
             patch("builtins.print") as output:
            gpu.main()
            inventory.assert_not_called()
            invoke.assert_not_called()
            result = json.loads(output.call_args.args[0])
            self.assertFalse(result["engine_executed"])
            self.assertFalse(result["gpu_allocated"])
            self.assertFalse(result["inference_performed"])
            self.assertEqual(result["model_files_verified"],2)

    def test_bounded_cpu_worker(self):
        self.assertEqual(gpu.run_temporary_worker([sys.executable,"-c","pass"],{},2),0)
        self.assertEqual(gpu.run_temporary_worker([sys.executable,"-c","import time; time.sleep(20)"],{},1),124)
        with self.assertRaises(SystemExit):
            gpu.run_temporary_worker([sys.executable,"-c","pass"],{},901)


if __name__ == "__main__":
    unittest.main()

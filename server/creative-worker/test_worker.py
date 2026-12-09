import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import worker
import verify_output

def request(**changes):
    p=dict(version=1,operation="blender-render",shape="sphere",color="#aaccee",size=128,frames=4,format="glb")
    p.update(changes)
    return json.dumps(p).encode()

class WorkerTests(unittest.TestCase):
    def test_valid(self):
        for op in worker.OPERATIONS:
            self.assertEqual(worker.parse(request(operation=op))["operation"],op)
    def test_reject_unknown_and_injection(self):
        for p in [dict(command="sh"),dict(operation="shell"),dict(color='";OS.execute("sh")'),dict(shape="../../etc/passwd"),dict(format="py"),dict(size=9999),dict(size=129),dict(frames=0),dict(version=True)]:
            with self.subTest(p=p), self.assertRaises((ValueError,TypeError)):
                worker.parse(request(**p))
    def test_duplicate_and_large(self):
        for raw in [b'{"version":1,"version":1}',b"x"*8193]:
            with self.assertRaises(ValueError):worker.parse(raw)
    def test_output_must_be_empty(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d);(out/"x").write_text("x")
            with self.assertRaises(ValueError):worker.execute(request(),out)
    def test_symlink_refused(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d);(out/"escape").symlink_to("/etc/passwd")
            with self.assertRaises(ValueError):worker.manifest(out)
    def test_missing_expected_artifact_refused(self):
        with tempfile.TemporaryDirectory() as d,patch("worker.run_command"):
            with self.assertRaises(ValueError):worker.execute(request(),Path(d))
    def test_manifest_digest(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d);(out/"a.glb").write_bytes(b"abc")
            self.assertEqual(worker.manifest(out),[{"path":"a.glb","bytes":3,"sha256":worker.digest(b"abc")}])
    def test_ffmpeg_fixed_args_and_result(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d)
            def fake(argv,timeout,cwd):
                self.assertEqual(argv[0],"/usr/bin/ffmpeg")
                self.assertIn("-nostdin",argv)
                self.assertEqual(timeout,30)
                (out/"preview.mp4").write_bytes(b"fixture")
            with patch("worker.run_command",side_effect=fake):
                result=worker.execute(request(operation="ffmpeg-video"),out)
            self.assertFalse(result["productionQualified"])
            self.assertTrue((out/"manifest.json").is_file())
    def test_timeout(self):
        import sys
        import subprocess
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(subprocess.TimeoutExpired):
                worker.run_command([sys.executable,"-c","import time;time.sleep(10)"],0.1,Path(d))
    def test_independent_verification(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d); raw=request(operation="ffmpeg-video")
            def fake(argv,timeout,cwd):(out/"preview.mp4").write_bytes(bytes.fromhex("00000010667479706d703432"))
            with patch("worker.run_command",side_effect=fake):worker.execute(raw,out)
            self.assertEqual(verify_output.verify(out,worker.digest(raw),"ffmpeg-video","glb")["files"],1)
            (out/"preview.mp4").write_bytes(b"tampered")
            with self.assertRaises(ValueError):verify_output.verify(out,worker.digest(raw),"ffmpeg-video","glb")
    def test_independent_verification_rejects_extra_files(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d);raw=request(operation="ffmpeg-video")
            with patch("worker.run_command",side_effect=lambda *args:(out/"preview.mp4").write_bytes(bytes.fromhex("00000010667479706d703432"))):worker.execute(raw,out)
            (out/"other").write_text("extra")
            with self.assertRaises(ValueError):verify_output.verify(out,worker.digest(raw),"ffmpeg-video","glb")
class NativeEnvelopeTests(unittest.TestCase):
    def fixture(self):
        cid="a"*64; image="sha256:"+"b"*64; job="test-job"
        record={"Id":cid,"Image":image,"Config":{"User":"10001:10001","Labels":{"sklubot.cm07.job":job}},
                "HostConfig":{"NanoCpus":1000000000,"Memory":2147483648,"MemorySwap":2147483648,
                              "PidsLimit":128,"Privileged":False,"ReadonlyRootfs":True,
                              "NetworkMode":"none","RestartPolicy":{"Name":"no"}}}
        return record,cid,job,image
    def test_native_envelope_readback(self):
        from native_broker import verify_cpu_envelope
        self.assertEqual(verify_cpu_envelope(*self.fixture()),{"cpuNano":1000000000,
                         "ramBytes":2147483648,"ramSwapBytes":2147483648,"pids":128,"gpuRequested":False})
    def test_native_envelope_refuses_unbounded_or_gpu_worker(self):
        from native_broker import verify_cpu_envelope
        for key,value in (("NanoCpus",0),("Memory",0),("MemorySwap",-1),("PidsLimit",0),
                          ("Privileged",True),("ReadonlyRootfs",False),("NetworkMode","host"),
                          ("Devices",[{}]),("DeviceRequests",[{}]),("DeviceCgroupRules",["a *:* rwm"]),
                          ("RestartPolicy",{"Name":"always"})):
            with self.subTest(key=key):
                record,*ids=self.fixture();record["HostConfig"][key]=value
                with self.assertRaises(RuntimeError):verify_cpu_envelope(record,*ids)
    def test_native_envelope_refuses_missing_or_wrong_identity(self):
        from native_broker import verify_cpu_envelope
        record,*ids=self.fixture();del record["HostConfig"]["Memory"]
        with self.assertRaises(RuntimeError):verify_cpu_envelope(record,*ids)
        record,*ids=self.fixture();record["Image"]="sha256:"+"c"*64
        with self.assertRaises(RuntimeError):verify_cpu_envelope(record,*ids)

class KernelEnvelopeTests(unittest.TestCase):
    def values(self):
        return {"cpu.max":"100000 100000","memory.max":"2147483648",
                "memory.swap.max":"0","pids.max":"128"}
    def test_kernel_limits(self):
        from native_broker import verify_kernel_envelope
        self.assertEqual(verify_kernel_envelope(self.values())["cgroupVersion"],2)
        for key,value in (("cpu.max","max 100000"),("cpu.max","200000 100000"),
                          ("memory.max","max"),("memory.max","4294967296"),
                          ("memory.swap.max","max"),("pids.max","max")):
            with self.subTest(key=key):
                v=self.values();v[key]=value
                with self.assertRaises(RuntimeError):verify_kernel_envelope(v)
        for key in self.values():
            v=self.values();del v[key]
            with self.assertRaises(RuntimeError):verify_kernel_envelope(v)
    def test_exact_host_cgroup_identity(self):
        from native_broker import inspect_kernel_envelope
        with tempfile.TemporaryDirectory() as root:
            root=Path(root);proc=root/"proc";cg=root/"cg";cid="a"*64;pid=1234
            (proc/str(pid)).mkdir(parents=True)
            directory=cg/"system.slice"/("docker-"+cid+".scope")
            directory.mkdir(parents=True)
            (cg/"cgroup.controllers").write_text("cpu memory pids")
            (proc/str(pid)/"cgroup").write_text("0::/system.slice/docker-"+cid+".scope\n")
            (directory/"cgroup.procs").write_text(str(pid)+"\n")
            for k,v in self.values().items():(directory/k).write_text(v+"\n")
            self.assertEqual(inspect_kernel_envelope(cid,pid,proc=proc,cgroups=cg)["memoryMaxBytes"],2147483648)
            with self.assertRaises(RuntimeError):inspect_kernel_envelope("b"*64,pid,proc=proc,cgroups=cg)
            (directory/"cgroup.procs").write_text("9999\n")
            with self.assertRaises(RuntimeError):inspect_kernel_envelope(cid,pid,proc=proc,cgroups=cg)
            (proc/str(pid)/"cgroup").write_text("2:cpu:/docker/"+cid+"\n")
            with self.assertRaises(RuntimeError):inspect_kernel_envelope(cid,pid,proc=proc,cgroups=cg)

if __name__=="__main__":
    unittest.main()

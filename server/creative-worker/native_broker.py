"""CM07.14 operator-side native Docker broker candidate.
No web listener, shell, arbitrary Docker flags or access from chat server.
CLI is ONLY a synthetic qualification runner. Real central lease provider and
persistent disk quota are mandatory before any production integration."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import subprocess
import time
import uuid
from worker import parse
from verify_output import verify

DOCKER = ["/usr/bin/docker", "--host", "unix:///var/run/docker.sock"]
ENV = {"PATH": "/usr/bin:/bin", "HOME": "/root", "LANG": "C.UTF-8"}
HEX = re.compile(r"[0-9a-f]{64}")
OPS = {"blender-render", "blender-cloth", "godot-export", "ffmpeg-video"}

def docker(args, timeout=15):
    p = subprocess.run(DOCKER + args, env=ENV, stdin=subprocess.DEVNULL,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout, check=True)
    return p.stdout.decode("utf-8").strip()

def private_root(root):
    st = root.lstat()
    if root.resolve() != root or not stat.S_ISDIR(st.st_mode) or st.st_uid != 0 or st.st_mode & 0o077:
        raise ValueError("private operator root required")

def inspect(cid, job):
    data = json.loads(docker(["inspect", "--type", "container", cid]))
    if len(data) != 1 or data[0].get("Id") != cid or data[0]["Config"]["Labels"].get("sklubot.cm07.job") != job:
        raise RuntimeError("container identity mismatch")
    return data[0]["State"]

def verify_cpu_envelope(record, cid, job, image_id):
    """Check actual Docker configuration before starting the fixed CPU worker.
    This is daemon configuration evidence, not proof of kernel enforcement.
    Missing or unexpected settings fail closed. GPU workers remain disabled.
    """
    if not isinstance(record, dict) or record.get("Id") != cid or record.get("Image") != image_id:
        raise RuntimeError("worker identity mismatch")
    config, host = record.get("Config"), record.get("HostConfig")
    if not isinstance(config, dict) or not isinstance(host, dict):
        raise RuntimeError("worker envelope missing")
    labels = config.get("Labels") or {}
    if labels.get("sklubot.cm07.job") != job or config.get("User") != "10001:10001":
        raise RuntimeError("worker identity mismatch")
    expected = {"NanoCpus": 1000000000, "Memory": 2147483648,
                "MemorySwap": 2147483648, "PidsLimit": 128}
    for key, value in expected.items():
        if type(host.get(key)) is not int or host[key] != value:
            raise RuntimeError("worker resource envelope mismatch: " + key)
    if (host.get("Privileged") is not False or host.get("ReadonlyRootfs") is not True
            or host.get("NetworkMode") != "none" or host.get("Devices")
            or host.get("DeviceRequests") or host.get("DeviceCgroupRules")
            or (host.get("RestartPolicy") or {}).get("Name") != "no"):
        raise RuntimeError("worker isolation mismatch")
    return {"cpuNano": expected["NanoCpus"], "ramBytes": expected["Memory"],
            "ramSwapBytes": expected["MemorySwap"], "pids": expected["PidsLimit"],
            "gpuRequested": False}

def inspect_cpu_envelope(cid, job, image_id):
    rows = json.loads(docker(["inspect", "--type", "container", cid]))
    if not isinstance(rows, list) or len(rows) != 1:
        raise RuntimeError("worker inspect ambiguous")
    return verify_cpu_envelope(rows[0], cid, job, image_id)

def verify_kernel_envelope(values):
    """Fixed CPU-only cgroup v2 envelope. Reject unlimited/missing controls."""
    cpu = values.get("cpu.max", "").split()
    if (len(cpu) != 2 or not all(v.isascii() and v.isdecimal() for v in cpu)
            or not 1000 <= int(cpu[1]) <= 1000000 or int(cpu[0]) != int(cpu[1])):
        raise RuntimeError("kernel CPU limit mismatch")
    expected = {"memory.max": "2147483648", "memory.swap.max": "0", "pids.max": "128"}
    if any(values.get(k, "").strip() != v for k, v in expected.items()):
        raise RuntimeError("kernel memory/swap/pids limit mismatch")
    return {"cpuQuotaUs": int(cpu[0]), "cpuPeriodUs": int(cpu[1]),
            "memoryMaxBytes": 2147483648, "swapMaxBytes": 0, "pidsMax": 128,
            "cgroupVersion": 2}

def inspect_kernel_envelope(cid, pid, *, proc=Path("/proc"), cgroups=Path("/sys/fs/cgroup")):
    """Read host kernel controls for the exact container process, not Docker flags.
    Only cgroup v2 on the local Linux host is supported; no caller-provided
    production paths, no writes. The optional roots permit isolated unit fixtures.
    """
    if not HEX.fullmatch(cid) or type(pid) is not int or pid < 2:
        raise RuntimeError("kernel identity mismatch")
    def read_small(path):
        with path.open("r", encoding="ascii") as f:
            value = f.read(4097)
        if len(value) > 4096:
            raise RuntimeError("kernel control too large")
        return value
    def locate():
        lines = read_small(proc / str(pid) / "cgroup").splitlines()
        if len(lines) != 1 or not lines[0].startswith("0::/"):
            raise RuntimeError("cgroup v2 required")
        parts = lines[0][4:].split("/")
        if (not parts or any(not p or p in (".", "..") for p in parts)
                or parts[-1] not in (cid, "docker-" + cid + ".scope")):
            raise RuntimeError("container cgroup identity mismatch")
        directory = cgroups.joinpath(*parts)
        if directory.resolve(strict=True) != directory:
            raise RuntimeError("unexpected cgroup symlink")
        return directory
    if not (cgroups / "cgroup.controllers").is_file():
        raise RuntimeError("cgroup v2 unavailable")
    directory = locate()
    if str(pid) not in read_small(directory / "cgroup.procs").split():
        raise RuntimeError("process not in expected cgroup")
    evidence = verify_kernel_envelope({k: read_small(directory / k) for k in
                                      ("cpu.max", "memory.max", "memory.swap.max", "pids.max")})
    if locate() != directory or str(pid) not in read_small(directory / "cgroup.procs").split():
        raise RuntimeError("process cgroup changed")
    return evidence

def stop_confirm(cid, job):
    state = inspect(cid, job)
    if state.get("Running") or state.get("Restarting") or state.get("Paused"):
        if state.get("Paused"):
            docker(["unpause", cid])
        try:
            docker(["kill", "--signal", "KILL", cid])
        except subprocess.CalledProcessError:
            pass  # independent state check determines outcome, not the kill exit code
    state = inspect(cid, job)
    return state.get("Running") is False and state.get("Restarting") is False and state.get("Paused") is False and state.get("Pid") == 0 and state.get("Status") in ("created", "exited", "dead")

def run_native(root, image_id, job, raw, authorize, deadline_seconds=150, *, output_quota=None):
    """Trusted local caller only. authorize() must consult live, fenced central lease.
    This candidate cannot survive host process death autonomously; never enable
    production until watchdog/reconciliation and aggregate filesystem quotas exist."""
    private_root(root)
    if os.geteuid() != 0 or not re.fullmatch(r"sha256:[0-9a-f]{64}", image_id) or not re.fullmatch(r"[a-f0-9-]{36}", job):
        raise ValueError("operator parameters refused")
    p = parse(raw)
    if p["operation"] not in OPS or p["format"] != "glb" or not 1 <= deadline_seconds <= 150:
        raise ValueError("unsupported operation")
    if authorize() is not True:
        raise PermissionError("admission denied")
    if docker(["image", "inspect", "--format", "{{.Id}}", image_id]) != image_id:
        raise ValueError("image mismatch")
    directory = root / job
    directory.mkdir(mode=0o700)  # never reuse an existing job directory
    inp, out = directory / "in", directory / "out"
    inp.mkdir(mode=0o755)
    out.mkdir(mode=0o700)
    quota_evidence = output_quota(out) if output_quota is not None else None
    if output_quota is not None and (not isinstance(quota_evidence,dict) or quota_evidence.get("enforced") is not True):
        raise RuntimeError("hard output quota not demonstrated")
    os.chown(out, 10001, 10001)
    request = inp / "request.json"
    request.write_bytes(raw)
    request.chmod(0o444)
    sha = hashlib.sha256(raw).hexdigest()
    cid = None
    status = "quarantined"
    kernel_envelope = None
    last_kernel_check = 0.0
    try:
        # A failed/ambiguous create is retained for operator reconciliation.
        if authorize() is not True:
            raise PermissionError("admission denied")
        cid = docker(["create", "--name", "cm07-" + job, "--label", "sklubot.cm07.job=" + job,
                      "--pull", "never", "--network", "none", "--read-only",
                      "--user", "10001:10001", "--cap-drop", "ALL",
                      "--security-opt", "no-new-privileges", "--restart", "no",
                      "--cpus", "1", "--memory", "2g", "--memory-swap", "2g",
                      "--pids-limit", "128", "--ulimit", "fsize=67108864:67108864",
                      "--log-driver", "none",
                      "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=256m",
                      "--mount", "type=bind,src=" + str(inp) + ",dst=/input,readonly",
                      "--mount", "type=bind,src=" + str(out) + ",dst=/out",
                      image_id, "--expected-sha256", sha])
        if not HEX.fullmatch(cid):
            raise RuntimeError("unverified container ID")
        (directory / "container-id").write_text(cid)
        envelope = inspect_cpu_envelope(cid, job, image_id)
        if authorize() is not True:
            status = "cancelled"
        else:
            docker(["start", cid])
            deadline = time.monotonic() + deadline_seconds
            while True:
                if authorize() is not True:
                    status = "cancelled"
                    break
                state = inspect(cid, job)
                if state.get("Status") in ("exited", "dead") and not state.get("Running"):
                    status = "completed" if state.get("ExitCode") == 0 else "failed"
                    break
                if state.get("Running") is True and (kernel_envelope is None or time.monotonic()-last_kernel_check >= 1):
                    observed = inspect_kernel_envelope(cid, state.get("Pid"))
                    if kernel_envelope is not None and observed != kernel_envelope:
                        raise RuntimeError("kernel envelope changed")
                    kernel_envelope = observed
                    last_kernel_check = time.monotonic()
                if time.monotonic() >= deadline:
                    status = "failed"
                    break
                time.sleep(0.25)
    finally:
        if cid is not None and HEX.fullmatch(cid):
            if not stop_confirm(cid, job):
                raise RuntimeError("stop unconfirmed; quarantine retained")
        else:
            raise RuntimeError("create unconfirmed; quarantine retained")
    evidence = {"job": job, "state": status, "stopConfirmed": True,
                "imageId": image_id, "inputSha256": sha, "productionQualified": False,
                "dockerEnvelope": envelope, "kernelEnvelope": kernel_envelope, "outputQuota": quota_evidence}
    if status == "completed":
        if kernel_envelope is None:
            evidence["state"] = "failed"  # no live kernel proof, no output publication
        elif authorize() is not True:
            evidence["state"] = "cancelled"
        else:
            evidence.update(verify(out, sha, p["operation"], p["format"]))
    docker(["rm", cid])
    if docker(["ps", "-a", "--no-trunc", "--filter", "id=" + cid, "--format", "{{.ID}}"]):
        raise RuntimeError("removal unconfirmed")
    evidence["removed"] = True
    return evidence


def run_reserved(authority, root, image_id, lease, raw, client="sklubot", cancelled=lambda:False, *, output_quota=None, worker_id="contabo-linux"):
    """Host integration: authority is the Contabo CreativeLeases Authority instance
    configured on the SAME local DB and budget as the Unix reservation service.
    No CLI or remote caller can supply this object. Never release here: dispatcher
    must independently confirm staged output and call central release afterwards."""
    if client!="sklubot" or not isinstance(lease,dict) or set(lease)!={"id","jobId","workerId","expiresAt"} or lease["workerId"]!=worker_id:
        raise ValueError("invalid reservation")
    job=lease["jobId"]
    if not isinstance(job,str) or not re.fullmatch(r"[a-f0-9-]{36}",job):
        raise ValueError("invalid job")
    args=(client,job,lease["workerId"],lease["id"])
    if cancelled() or authority.renew(*args) is None:
        raise PermissionError("reservation unavailable")
    authority.mark_launch(*args)
    # Renew from the host, independently of the web dispatcher's heartbeat.
    # Check cancellation every poll, bound admission cache to one second.
    last=0.0
    allowed=False
    def permit():
        nonlocal last,allowed
        if cancelled(): return False
        now=time.monotonic()
        if now-last>=1 or not allowed:
            try: allowed=authority.renew(*args) is not None
            except Exception: allowed=False
            last=now
        return allowed
    result=run_native(root,image_id,job,raw,permit,output_quota=output_quota)
    # run_native independently inspected stopped state and removed the exact container.
    # No retry or release on any exception; a crash leaves central launch hold intact.
    def proof(row):
        return (row["job"]==job and row["lease"]==lease["id"]
                and result.get("stopConfirmed") is True and result.get("removed") is True
                and docker(["ps","-a","--no-trunc","--filter","label=sklubot.cm07.job="+job,"--format","{{.ID}}"])=="")
    authority.mark_stopped(*args,proof)
    return result


def qualification(root, image):
    raw = json.dumps({"version":1,"operation":"blender-render","shape":"sphere","color":"#aaccee","size":128,"frames":4,"format":"glb"}).encode()
    completed = run_native(root, image, str(uuid.uuid4()), raw, lambda: True)
    assert completed["state"] == "completed" and completed["files"] == 3 and completed["removed"]
    calls = 0
    def permit():
        nonlocal calls
        calls += 1
        return calls <= 3  # deny immediately after actual docker start
    cancelled = run_native(root, image, str(uuid.uuid4()), raw, permit)
    assert cancelled["state"] == "cancelled" and cancelled["stopConfirmed"] and cancelled["removed"]
    assert "manifestSha256" not in cancelled
    print(json.dumps({"syntheticQualification":True,"completion":completed,"cancellation":cancelled}))

if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--qualification", action="store_true", required=True)
    p.add_argument("--root", type=Path, required=True)
    p.add_argument("--image-id", required=True)
    a = p.parse_args()
    qualification(a.root, a.image_id)

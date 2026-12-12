import json,os,socketserver,tempfile,threading,time,unittest
from remote_authority import RemoteAuthority

class RemoteAuthorityTests(unittest.TestCase):
    def test_wire_identity_and_no_stop_assertion(self):
        with tempfile.TemporaryDirectory() as d:
            path=os.path.join(d,"control.sock");seen=[];allow_stop=False
            class H(socketserver.StreamRequestHandler):
                def handle(self):
                    x=json.loads(self.rfile.readline());seen.append(x)
                    value={"id":"lease","jobId":"job","workerId":"linux-a","expiresAt":time.time_ns()//1000000+30000} if x["op"]=="renew" else True
                    reply={"ok":True,"value":value} if x["op"]!="stopped" or allow_stop else {"ok":False,"error":"refused"}
                    self.wfile.write(json.dumps(reply).encode()+b"\n")
            with socketserver.UnixStreamServer(path,H) as server:
                thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
                try:
                    a=RemoteAuthority(path,"x"*32,"linux-a","a"*64)
                    args=("sklubot","job","linux-a","lease")
                    self.assertEqual(a.renew(*args)["id"],"lease")
                    a.mark_launch(*args)
                    with self.assertRaises(ValueError):a.mark_stopped(*args,lambda _:False)
                    self.assertEqual(len(seen),2)
                    with self.assertRaises(ValueError):a.mark_stopped(*args,lambda _:True)
                    allow_stop=True
                    a.mark_stopped(*args,lambda r:r["session_generation"]=="a"*64)
                    with self.assertRaises(ValueError):a.renew("sklubot","job","linux-b","lease")
                    self.assertEqual([x["op"] for x in seen],["renew","launch","stopped","stopped"])
                    self.assertTrue(all(set(x)=={"op","token","jobId","workerId","leaseId","generation"} for x in seen))
                    self.assertTrue(all(x["generation"]=="a"*64 for x in seen))
                finally:server.shutdown();thread.join(timeout=3)
    def test_local_identity_and_invalid_config_refused(self):
        for worker in ("contabo-linux","bad/worker"):
            with self.assertRaises(ValueError):RemoteAuthority("/tmp/a.sock","x"*32,worker,"a"*64)
        with self.assertRaises(ValueError):RemoteAuthority("/tmp/a.sock","x"*32,"linux-a","bad")

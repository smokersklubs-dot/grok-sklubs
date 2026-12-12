import contextlib
from pathlib import Path
import unittest
from unittest.mock import patch
import runtime_guard as g

JOB="12345678-1234-1234-1234-123456789abc"
CID="a"*64
IMAGE="sha256:"+"b"*64
ROOT=Path("/worker")
def record():
    return {"Id":CID,"Image":IMAGE,"Name":"/cm07-"+JOB,
            "Config":{"Labels":{"sklubot.cm07.job":JOB}},
            "Mounts":[{"Type":"bind","Source":str(ROOT/JOB/"in"),"Destination":"/input","RW":False},
                      {"Type":"bind","Source":str(ROOT/JOB/"out"),"Destination":"/out","RW":True}]}

class RuntimeGuardTests(unittest.TestCase):
    def test_exact_identity(self):
        self.assertEqual(g.owned_container(record(),CID,ROOT,IMAGE),JOB)
        for key,value in [("Name","/other"),("Image","sha256:"+"c"*64),("Id","c"*64)]:
            data=record();data[key]=value
            self.assertIsNone(g.owned_container(data,CID,ROOT,IMAGE))
        data=record();data["Mounts"][1]["Source"]="/other"
        self.assertIsNone(g.owned_container(data,CID,ROOT,IMAGE))
        data=record();data["Mounts"][0]["RW"]=True
        self.assertIsNone(g.owned_container(data,CID,ROOT,IMAGE))

    def test_storage_envelope(self):
        gib=1024**3
        g.validate_storage_capacity(2*gib,gib,2000,2*gib)
        for args in [(3*gib,gib,2000,2*gib),(2*gib,1,2000,2*gib),
                     (2*gib,gib,1,2*gib),(2*gib,gib,2000,0)]:
            with self.assertRaises(ValueError):g.validate_storage_capacity(*args)

    def test_live_broker_not_interrupted(self):
        with patch.object(g,"worker_lock",return_value=contextlib.nullcontext(False)),patch.object(g,"inventory") as inv:
            self.assertEqual(g.recover_once(ROOT,IMAGE),{"state":"broker-active","stopped":0})
            inv.assert_not_called()

    def test_orphan_stopped_not_released_or_replayed(self):
        with patch.object(g,"worker_lock",return_value=contextlib.nullcontext(True)),patch.object(g,"inventory",return_value=[(CID,JOB)]),patch.object(g,"stop_confirm",return_value=True) as stop:
            self.assertEqual(g.recover_once(ROOT,IMAGE),{"state":"quarantined","stopped":1})
            stop.assert_called_once_with(CID,JOB)

    def test_unknown_stop_refuses(self):
        with patch.object(g,"worker_lock",return_value=contextlib.nullcontext(True)),patch.object(g,"inventory",return_value=[(CID,JOB)]),patch.object(g,"stop_confirm",return_value=False):
            with self.assertRaises(RuntimeError):g.recover_once(ROOT,IMAGE)

    def test_unknown_inventory_refuses(self):
        import json
        data=record();data["Mounts"][1]["Source"]="/unrelated"
        with patch.object(g,"docker",side_effect=[CID,json.dumps([data])]):
            with self.assertRaises(RuntimeError):g.inventory(ROOT,IMAGE)

if __name__=="__main__":
    unittest.main()

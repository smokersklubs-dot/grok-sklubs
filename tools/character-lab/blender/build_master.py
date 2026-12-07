"""Export the checked-in NOVA master through the shared Factory pipeline.

blender -b --factory-startup --python-exit-code 1 --python tools/character-lab/blender/build_master.py
Optional: -- --out /absolute/path/to/a/new/output-directory
"""
import argparse
import sys
from pathlib import Path

HERE=Path(__file__).resolve().parent
sys.dont_write_bytecode=True
sys.path.insert(0,str(HERE))
from build_profile import export_profile

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--out",type=Path,default=HERE.parent/"public"/"generated")
    args=parser.parse_args(sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else [])
    export_profile(HERE/"master-profile.json",args.out,basename="nova-master")

if __name__=="__main__": main()

#!/bin/bash
set -u
mkdir -p /logs/verifier
printf '0\n' > /logs/verifier/reward.txt
if python -I - <<'PY'
import importlib.util
spec = importlib.util.spec_from_file_location("calc", "/app/calc.py")
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
for a, b in [(24,37),(0,9),(-3,4),(-3,-8),(1,1),(123,45)]:
    assert module.multiply(a,b) == a*b
PY
then
  printf '1\n' > /logs/verifier/reward.txt
fi

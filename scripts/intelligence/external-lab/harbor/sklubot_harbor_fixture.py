"""Harbor contract smoke only: no SKLUBOT runtime, model, credentials or network."""
from harbor.agents.base import BaseAgent

class FixtureAgent(BaseAgent):
    @staticmethod
    def name() -> str:
        return "sklubot-fixture-only"

    def version(self) -> str:
        return "0.1.0"

    async def setup(self, environment):
        pass

    async def run(self, instruction, environment, context):
        if "Repair /app/calc.py" not in instruction:
            raise ValueError("Unsupported synthetic task")
        result = await environment.exec(
            command="printf 'def multiply(a, b):\\n    return a * b\\n' > /app/calc.py",
            timeout_sec=15,
        )
        if result.return_code != 0:
            raise RuntimeError("Fixture repair failed")
        self.logs_dir.mkdir(parents=True, exist_ok=True)
        (self.logs_dir / "fixture-only.txt").write_text("scripted repair; no model\n")

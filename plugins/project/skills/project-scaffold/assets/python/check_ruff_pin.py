"""校验 pre-commit 的 ruff rev 与 pyproject ruff pin 同版本，漂移非零退出。"""

import re
import sys
import tomllib
from pathlib import Path


def main() -> int:
    """读 pyproject 的 ruff pin 与 pre-commit rev，同版本返回 0。"""
    pyproject = tomllib.loads(Path("pyproject.toml").read_text(encoding="utf-8"))
    dev = pyproject["dependency-groups"]["dev"]
    pin = next((d for d in dev if d.startswith("ruff==")), None)
    if pin is None:
        sys.exit("pyproject dependency-groups dev 缺 ruff== pin")
    config = Path(".pre-commit-config.yaml").read_text(encoding="utf-8")
    rev = re.search(r"repo: \S*ruff-pre-commit\s*\n\s*rev:\s*v?([^\s#]+)", config)
    if rev is None:
        sys.exit(".pre-commit-config.yaml 缺 ruff-pre-commit 块或 rev")
    version = pin.removeprefix("ruff==")
    if rev.group(1) != version:
        sys.exit(f"ruff 版本漂移：pyproject {version} vs pre-commit rev {rev.group(1)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

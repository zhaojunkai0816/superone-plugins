"""计算源码变异范围：按 nexusops.mutation 配置与 git 改动，输出模块与 PIT targetClasses。

默认 Java 模块根为 ``server/``；其他布局调整 ``server/`` 前缀与 ``module_for`` 的相对根。

用法：
  python3 scripts/mutation_scope.py --config <json> --mode changed|module|all [--module <path>] [--format json|lines]

输出：
  json  —— {"modules":[{"path":"platform/...","classes":["a.b.C"]}],"files":[...],"excluded":[...]}
  lines —— 每行 `<module>|<FQN,FQN>`，供 scripts/mutation.sh 循环。
"""

from __future__ import annotations

import argparse
import fnmatch
import json
import subprocess
from pathlib import Path


def load_config(path: Path) -> dict:
    """读取 nexusops-plugins config --format json 的输出。"""
    return json.loads(path.read_text(encoding="utf-8"))


def git_changed(root: Path) -> list[str]:
    """取相对仓库根的改动 Java 主源码（已跟踪改动 + 未跟踪）。"""
    patterns = ["server/**/src/main/java/**/*.java"]
    commands = [
        ["git", "-C", str(root), "diff", "--name-only", "--diff-filter=ACMR", "HEAD", "--", *patterns],
        ["git", "-C", str(root), "ls-files", "--others", "--exclude-standard", "--", *patterns],
    ]
    files: set[str] = set()
    for command in commands:
        result = subprocess.run(command, capture_output=True, text=True, check=False)
        files.update(line.strip() for line in result.stdout.splitlines() if line.strip())
    return sorted(files)


def iter_main_java(root: Path, scope: list[str]) -> list[str]:
    """遍历 scope 目录下的 Java 主源码，返回相对仓库根路径。"""
    bases = [root / item for item in scope] if scope else [root / "server"]
    files: set[str] = set()
    for base in bases:
        if not base.is_dir():
            continue
        for path in base.glob("**/src/main/java/**/*.java"):
            files.add(path.relative_to(root).as_posix())
    return sorted(files)


def is_excluded(path: str, patterns: list[str]) -> bool:
    """按 fnmatch 排除 glob 判断；** 在 fnmatch 里等价于跨目录 *。"""
    return any(fnmatch.fnmatch(path, pattern) for pattern in patterns)


def module_for(path: str, root: Path) -> str | None:
    """向上找最近的 pom.xml，返回相对 server/ 的模块路径。"""
    current = (root / path).parent
    while current != root and current != current.parent:
        if (current / "pom.xml").is_file():
            try:
                return current.relative_to(root / "server").as_posix()
            except ValueError:
                return None
        current = current.parent
    return None


def class_fqn(path: str) -> str:
    """从 .../src/main/java/a/b/C.java 取 a.b.C。"""
    tail = path.split("src/main/java/", 1)[1]
    return tail[:-5].replace("/", ".")


def main() -> None:
    """按模式计算模块与类，输出 JSON 或 shell 可读的 lines。"""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", required=True, type=Path)
    parser.add_argument("--mode", choices=("changed", "module", "all"), default="changed")
    parser.add_argument("--module", default="")
    parser.add_argument("--format", choices=("json", "lines"), default="json")
    args = parser.parse_args()

    root = Path.cwd()
    config = load_config(args.config)
    source = config.get("source") or {}
    backend = source.get("backend") or source
    scope = backend.get("scope") or []
    excludes = backend.get("exclude") or []

    if args.mode == "changed":
        candidates = git_changed(root)
    elif args.mode == "module":
        if not args.module:
            raise SystemExit("--mode module 需要 --module <path>")
        module_base = args.module if args.module.startswith("server/") else f"server/{args.module}"
        candidates = iter_main_java(root, [module_base])
    else:
        candidates = iter_main_java(root, scope)

    files = [path for path in candidates if "src/main/java/" in path and not is_excluded(path, excludes)]
    grouped: dict[str, list[str]] = {}
    for path in files:
        module = module_for(path, root)
        if module is None:
            continue
        grouped.setdefault(module, []).append(class_fqn(path))

    modules = [{"path": module, "classes": sorted(set(classes))} for module, classes in sorted(grouped.items())]
    if args.format == "lines":
        for item in modules:
            print(f"{item['path']}|{','.join(item['classes'])}")
        return
    payload = {
        "modules": modules,
        "files": files,
        "excluded": [path for path in candidates if path not in files],
    }
    print(json.dumps(payload, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

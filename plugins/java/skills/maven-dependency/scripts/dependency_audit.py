#!/usr/bin/env python3
"""Maven 依赖健康巡检（纯静态：解析 pom.xml，不调 mvn、不联网）。

用法: python3 dependency_audit.py [--repo-root DIR] [--sibling-root DIR ...]
                                  [--parent-pom FILE] [--report FILE]
                                  [--rules R1,R4] [--known-pairs FILE]

  --repo-root     被巡检仓库根，缺省当前目录；递归发现 pom.xml（跳过 target/.git/node_modules）
  --sibling-root  内部坐标基准仓（可重复），用于取内部模块当前版本；应覆盖全部兄弟仓
  --parent-pom    外部父 pom（如团队 base 根 pom），补有效属性与 dependencyManagement
  --report        markdown 报告落盘路径（缺省仅 stdout；会顺手确保 .claude/reports/.gitignore）
  --rules         只跑指定规则子集，如 R1,R4
  --known-pairs   扩展对照表：每行 oldGA=newGA（# 开头为注释），并入 R5/R6 判定

规则（判定详见各 _rule_* 函数）:
  R1 第三方字面版本（未被有效 dM 收口，或与 dM 不一致）
  R2 同 GA 多版本（仓内可解析版本中出现多个不同值）
  R3 未定义属性引用（按 Maven 继承规则只走 parent 链与外部父 pom）
  R4 内部版本混引（引用版本 ≠ 该内部模块当前版本）
  R5 双栈坐标（同生态新旧两套坐标并存）
  R6 命名口径分裂（旧命名在用、新命名已在 dM/使用中）
  R7 文档版本漂移（docs 中 Spring Boot / Java 版本声明与 pom 真值不符）
  R8 悬空内部引用（内部 groupId 的构件不在任何已知模块中）
  R9 属性跨 pom 复制（非祖孙关系的 pom 重复定义同名版本属性）

出参: stdout 按规则分组逐条 `规则 file:line 描述`，末行 `== findings: R1×n ... ==`；
      --report 时同步写 markdown（含人话摘要；「修复优先级」栏留空由判读者填）。

退出码: 0 零发现；1 有发现；2 环境错误（路径不存在 / pom XML 不合法）。
注意: 本脚本是分析工具，退出码 1 表示「有发现」而非「违规拦截」，
      禁止挪用为 pre-commit 门禁；拦截需求走 lint CLI 仓的规则流程。
"""

import argparse
import datetime as dt
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

# 内置对照：同生态新旧两套坐标（R5）
DUAL_STACK_PAIRS = [
    ("com.fasterxml.jackson.core:jackson-databind", "tools.jackson.core:jackson-databind"),
    ("com.fasterxml.jackson.core:jackson-core", "tools.jackson.core:jackson-core"),
]
# 内置对照：同代际新旧命名（R6）
RENAMED_PAIRS = [
    ("org.springframework.boot:spring-boot-starter-web", "org.springframework.boot:spring-boot-starter-webmvc"),
]
BUILTIN_PREFIXES = ("project.", "env.", "settings.", "maven.", "pom.", "session.", "basedir")
RESERVED_PROPS = {"java.home", "user.home", "os.name", "os.arch", "revision", "sha1", "changelist"}
SKIP_DIRS = {"target", ".git", "node_modules", ".idea", ".mvn"}
PROP_EXCLUDE = re.compile(r"^(java\.version|maven\.|project\.|spring-boot\.version$|basedir$)")
PLACEHOLDER = re.compile(r"\$\{([^}]+)\}")


def local(tag: str) -> str:
    """去掉 XML 命名空间前缀，返回本地标签名。"""
    return tag.rsplit("}", 1)[-1]


def children(el, name):
    """返回 el 下指定本地名的直接子元素列表。"""
    return [c for c in el if local(c.tag) == name]


def first(el, name):
    """返回 el 下第一个指定本地名的直接子元素，没有则 None。"""
    return next((c for c in el if local(c.tag) == name), None)


def text_of(el, name):
    """取直接子元素文本并 strip；缺失或空返回 None。"""
    c = first(el, name)
    if c is None:
        return None
    t = (c.text or "").strip()
    return t or None


class Dep:
    """一条依赖声明（dependencies 或 dependencyManagement 内）。"""

    def __init__(self, group, artifact, version, scope, type_, optional):
        """保存依赖坐标与声明属性。"""
        self.group = group
        self.artifact = artifact
        self.version = version
        self.scope = scope
        self.type = type_
        self.optional = optional

    @property
    def ga(self):
        """返回 groupId:artifactId 形式的坐标键。"""
        return f"{self.group}:{self.artifact}"


class Pom:
    """单个 pom.xml 的结构化视图。"""

    def __init__(self, path, root):
        """从解析后的 XML 根元素提取坐标、parent、properties、deps、dM。"""
        self.path = path
        self.parent = None  # (group, artifact, version, relative_path|None)
        p = first(root, "parent")
        if p is not None:
            rp = first(p, "relativePath")
            rel = None if rp is None else (rp.text or "").strip()
            self.parent = (text_of(p, "groupId"), text_of(p, "artifactId"), text_of(p, "version"), rel)
        self.group = text_of(root, "groupId") or (self.parent[0] if self.parent else None)
        self.artifact = text_of(root, "artifactId")
        self.version = text_of(root, "version") or (self.parent[2] if self.parent else None)
        self.props = {}
        props = first(root, "properties")
        if props is not None:
            for c in props:
                self.props[local(c.tag)] = (c.text or "").strip()
        self.deps = self._deps(first(root, "dependencies"))
        dm = first(root, "dependencyManagement")
        self.dm = self._deps(first(dm, "dependencies") if dm is not None else None)
        self.modules = [t for t in ((c.text or "").strip() for c in children(root, "modules")) if t]
        self.text = path.read_text(encoding="utf-8", errors="replace")

    def _deps(self, holder):
        """从 dependencies 容器提取 Dep 列表。"""
        if holder is None:
            return []
        out = []
        for d in children(holder, "dependency"):
            out.append(
                Dep(
                    text_of(d, "groupId"),
                    text_of(d, "artifactId"),
                    text_of(d, "version"),
                    text_of(d, "scope"),
                    text_of(d, "type"),
                    text_of(d, "optional"),
                )
            )
        return out


def discover(root: Path) -> list[Path]:
    """递归发现根目录下的 pom.xml，跳过构建产物与工具目录。"""
    found = []
    stack = [root]
    while stack:
        d = stack.pop()
        try:
            entries = list(d.iterdir())
        except OSError:
            continue
        for e in entries:
            if e.is_dir() and e.name not in SKIP_DIRS:
                stack.append(e)
            elif e.is_file() and e.name == "pom.xml":
                found.append(e)
    return sorted(found)


def load(paths: list[Path]) -> dict[Path, Pom]:
    """解析 pom 列表为 {绝对路径: Pom}；XML 不合法抛 ValueError。"""
    out = {}
    for p in paths:
        try:
            out[p.resolve()] = Pom(p, ET.parse(p).getroot())
        except ET.ParseError as exc:
            raise ValueError(f"XML 不合法: {p}: {exc}") from exc
    return out


def resolve(s, props, depth=0):
    """按属性表插值 ${x}（多轮，限深防环）。"""
    if s is None:
        return None
    for _ in range(10):
        if "${" not in s or depth > 10:
            break
        new = PLACEHOLDER.sub(lambda m: props.get(m.group(1), m.group(0)), s)
        if new == s:
            break
        s = new
    return s


def internal_parent(pom: Pom, by_path: dict) -> Pom | None:
    """解析仓内父 pom：relativePath 缺省 ../pom.xml，空串表示外部。"""
    if pom.parent is None:
        return None
    rel = pom.parent[3]
    if rel == "":
        return None
    rel = rel or "../pom.xml"
    cand = (pom.path.parent / rel).resolve()
    if cand.is_dir():
        cand = cand / "pom.xml"
    return by_path.get(cand)


def chain(pom: Pom, by_path: dict) -> list[Pom]:
    """返回从自身到仓内最顶层的 pom 链（防环）。"""
    seq, seen, cur = [], set(), pom
    while cur is not None and cur.path not in seen:
        seq.append(cur)
        seen.add(cur.path)
        cur = internal_parent(cur, by_path)
    return seq


def make_ctx(poms: dict, parent_pom: Pom | None):
    """构造巡检上下文：有效属性、有效 dM、模块当前版本、内部 group 集。"""

    def eff_props(pom):
        props = dict(parent_pom.props) if parent_pom else {}
        for p in reversed(chain(pom, poms)):
            props.update(p.props)
        return props

    def eff_version(pom):
        seq = chain(pom, poms)
        raw = pom.version
        if raw is None and len(seq) > 1:
            raw = seq[-1].version
        return resolve(raw, eff_props(pom))

    def eff_managed(pom):
        managed, boms = {}, []
        if parent_pom:
            for d in parent_pom.dm:
                if d.scope == "import" and d.type == "pom":
                    boms.append(d.ga)
                elif d.version:
                    managed[d.ga] = resolve(d.version, parent_pom.props)
        for p in reversed(chain(pom, poms)):
            for d in p.dm:
                if d.version:
                    managed[f"{d.group}:{d.artifact}"] = resolve(d.version, eff_props(pom))
        return managed, boms

    modules = {}  # artifact -> (version, pom)
    groups = set()
    for pom in poms.values():
        if pom.group:
            groups.add(pom.group)
        if pom.artifact:
            modules[pom.artifact] = (eff_version(pom), pom)
    if parent_pom and parent_pom.group:
        groups.add(parent_pom.group)
    return {"props": eff_props, "version": eff_version, "managed": eff_managed, "modules": modules, "groups": groups}


def find_line(pom: Pom, needle: str) -> int:
    """在 pom 原文里找 needle 首次出现的行号（1 起；找不到返回 0）。"""
    for i, line in enumerate(pom.text.split("\n"), 1):
        if needle in line:
            return i
    return 0


def rel(pom: Pom, root: Path) -> str:
    """返回相对仓根的路径字符串。"""
    try:
        return str(pom.path.relative_to(root))
    except ValueError:
        return str(pom.path)


def rule_r1(poms, ctx, root, _pairs):
    """R1：第三方字面版本未被有效 dM 收口，或与 dM 版本不一致。"""
    out = []
    for pom in poms.values():
        managed, _ = ctx["managed"](pom)
        for d in pom.deps:
            if not d.group or not d.artifact or not d.version or d.ga in managed:
                if d.ga in managed and d.version and "${" not in d.version:
                    want = managed[d.ga]
                    got = resolve(d.version, ctx["props"](pom))
                    if want and got and want != got:
                        out.append(
                            (rel(pom, root), find_line(pom, d.artifact), f"{d.ga} 字面 {got} 与 dM {want} 不一致")
                        )
                continue
            if d.group in ctx["groups"]:
                continue
            if "${" in d.version:
                continue
            out.append((rel(pom, root), find_line(pom, d.artifact), f"{d.ga} 字面版本 {d.version}（未受 dM 管理）"))
    return out


def rule_r2(poms, ctx, root, _pairs):
    """R2：同一第三方 GA 在仓内可解析出多个版本。"""
    seen = {}
    for pom in poms.values():
        managed, _ = ctx["managed"](pom)
        props = ctx["props"](pom)
        for d in list(pom.deps) + list(pom.dm):
            if not d.group or d.group in ctx["groups"]:
                continue
            ver = resolve(d.version, props) if d.version else managed.get(d.ga)
            if not ver or "${" in ver:
                continue
            seen.setdefault(d.ga, {})[ver] = (pom, find_line(pom, d.artifact))
    out = []
    for ga, versions in sorted(seen.items()):
        if len(versions) < 2:
            continue
        detail = "，".join(f"{v}@{rel(p, root)}" for v, (p, _) in sorted(versions.items()))
        first_pom, line = sorted(versions.items())[0][1]
        out.append((rel(first_pom, root), line, f"{ga} 解析出多版本: {detail}"))
    return out


def rule_r3(poms, ctx, root, _pairs):
    """R3：属性占位符未在任何祖先链或外部父 pom 中定义。"""
    out = []
    for pom in poms.values():
        props = ctx["props"](pom)
        # 注释整体替换为等长空白（保留换行），保证行号与原文一致
        text = re.sub(r"<!--.*?-->", lambda m: re.sub(r"[^\n]", " ", m.group(0)), pom.text, flags=re.S)
        reported = set()
        for i, line in enumerate(text.split("\n"), 1):
            for m in PLACEHOLDER.finditer(line):
                name = m.group(1).strip()
                if name in props or name in RESERVED_PROPS or name.startswith(BUILTIN_PREFIXES):
                    continue
                if name in reported:
                    continue
                reported.add(name)
                out.append((rel(pom, root), i, f"属性 ${{{name}}} 未定义（属性不跨兄弟 pom 继承）"))
    return out


def rule_r4(poms, ctx, root, _pairs):
    """R4：内部坐标引用版本与模块当前版本不一致。"""
    out = []
    for pom in poms.values():
        props = ctx["props"](pom)
        for d in list(pom.deps) + list(pom.dm):
            if not d.version or d.artifact not in ctx["modules"]:
                continue
            got = resolve(d.version, props)
            want = ctx["modules"][d.artifact][0]
            if not got or "${" in got or not want or got == want:
                continue
            out.append((rel(pom, root), find_line(pom, d.artifact), f"{d.artifact} 引用 {got}，模块当前 {want}"))
    return out


def ga_locations(poms):
    """返回 {GA: [(pom, line), ...]}，覆盖直接依赖与 dM 声明。"""
    out = {}
    for pom in poms.values():
        for d in list(pom.deps) + list(pom.dm):
            out.setdefault(d.ga, []).append((pom, find_line(pom, d.artifact)))
    return out


def rule_r5(poms, ctx, root, pairs):
    """R5：同生态新旧两套坐标在仓内并存。"""
    locs = ga_locations(poms)
    out = []
    for old, new in list(DUAL_STACK_PAIRS) + pairs:
        if old in locs and new in locs:
            for pom, line in locs[old]:
                out.append((rel(pom, root), line, f"双栈并存: {old} 与 {new}"))
    return out


def rule_r6(poms, ctx, root, pairs):
    """R6：旧命名构件在用，新命名已在 dM 或使用中。"""
    locs = ga_locations(poms)
    managed_any = set()
    for pom in poms.values():
        managed, _ = ctx["managed"](pom)
        managed_any.update(managed)
    out = []
    for old, new in list(RENAMED_PAIRS) + pairs:
        if old in locs and (new in locs or new in managed_any):
            for pom, line in locs[old]:
                out.append((rel(pom, root), line, f"命名口径分裂: 在用 {old}，新命名 {new} 已在用或被 dM 管理"))
    return out


def rule_r7(poms, ctx, root, _pairs):
    """R7：docs 中 Spring Boot / Java 版本声明与 pom 真值不符。"""
    parent = ctx.get("parent_pom")
    if parent is None or not (root / "docs").is_dir():
        return []
    boot = None
    if parent.parent and parent.parent[2]:
        boot = parent.parent[2]
    java = parent.props.get("java.version")
    checks = []
    if boot:
        checks.append((re.compile(r"Spring\s*Boot\s*v?([0-9]+(?:\.[0-9]+)+)"), boot, "Spring Boot"))
    if java:
        checks.append((re.compile(r"(?:Java|JDK)\s*v?([0-9]+(?:\.[0-9]+)?)"), java, "Java"))
    out = []
    for md in sorted((root / "docs").rglob("*.md")):
        try:
            lines = md.read_text(encoding="utf-8", errors="replace").split("\n")
        except OSError:
            continue
        for i, line in enumerate(lines, 1):
            for pat, truth, label in checks:
                for m in pat.finditer(line):
                    found = m.group(1)
                    same = found.startswith(truth + ".") or found == truth or truth.startswith(found + ".")
                    if not same:
                        try:
                            rp = str(md.relative_to(root))
                        except ValueError:
                            rp = str(md)
                        out.append((rp, i, f"{label} 文档写 {found}，pom 真值 {truth}"))
    return out


def rule_r8(poms, ctx, root, _pairs):
    """R8：内部 groupId 的构件不在任何已知模块清单中。"""
    out = []
    for pom in poms.values():
        for d in list(pom.deps) + list(pom.dm):
            if d.group in ctx["groups"] and d.artifact not in ctx["modules"]:
                out.append(
                    (
                        rel(pom, root),
                        find_line(pom, d.artifact),
                        f"{d.ga} 内部坐标悬空（仓库与 sibling 清单中无此模块）",
                    )
                )
    return out


def rule_r9(poms, ctx, root, _pairs):
    """R9：非祖孙关系的 pom 重复定义同名版本属性。"""
    defs = {}
    for pom in poms.values():
        for name in pom.props:
            if PROP_EXCLUDE.search(name):
                continue
            defs.setdefault(name, []).append(pom)

    def is_ancestor(a, b):
        return any(p.path == a.path for p in chain(b, poms)[1:])

    out = []
    for name, holders in sorted(defs.items()):
        if len(holders) < 2:
            continue
        unrelated = []
        for i, a in enumerate(holders):
            for b in holders[i + 1 :]:
                if not is_ancestor(a, b) and not is_ancestor(b, a):
                    unrelated.append((a, b))
        if not unrelated:
            continue
        a, b = unrelated[0]
        va = resolve(a.props[name], ctx["props"](a))
        vb = resolve(b.props[name], ctx["props"](b))
        verdict = "同值复制（可删下游副本走继承）" if va == vb else f"双口径（{va} vs {vb}）"
        out.append((rel(b, root), find_line(b, f"<{name}>"), f"属性 {name} 跨 pom 重复: {verdict}"))
    return out


RULES = {
    "R1": rule_r1,
    "R2": rule_r2,
    "R3": rule_r3,
    "R4": rule_r4,
    "R5": rule_r5,
    "R6": rule_r6,
    "R7": rule_r7,
    "R8": rule_r8,
    "R9": rule_r9,
}
RULE_NAMES = {
    "R1": "第三方字面版本",
    "R2": "同 GA 多版本",
    "R3": "未定义属性引用",
    "R4": "内部版本混引",
    "R5": "双栈坐标",
    "R6": "命名口径分裂",
    "R7": "文档版本漂移",
    "R8": "悬空内部引用",
    "R9": "属性跨 pom 复制",
}
RISK_ORDER = ["R3", "R4", "R8", "R9", "R1", "R2", "R5", "R6", "R7"]


def parse_pairs(path):
    """解析 --known-pairs 文件（oldGA=newGA 行）。"""
    pairs = []
    if not path:
        return pairs
    for line in Path(path).read_text(encoding="utf-8").split("\n"):
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        old, new = (s.strip() for s in line.split("=", 1))
        if old and new:
            pairs.append((old, new))
    return pairs


def write_report(path: Path, results, meta):
    """写 markdown 报告（人话摘要在前，明细在后）。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    if ".claude/reports" in path.as_posix():
        gi = path.parent
        while gi.name and not gi.as_posix().endswith(".claude/reports"):
            gi = gi.parent
        if gi.as_posix().endswith(".claude/reports"):
            gif = gi / ".gitignore"
            if not gif.exists():
                gif.write_text("*\n!.gitignore\n", encoding="utf-8")
    total = sum(len(v) for v in results.values())
    risky = sum(len(results.get(r, [])) for r in ("R3", "R4", "R8"))
    lines = [
        f"# Maven 依赖体检报告（{dt.date.today().isoformat()}）",
        "",
        f"巡检发现 {total} 条问题，其中会直接导致解析错误或版本错配的高风险项 {risky} 条。"
        f"建议先修 R3/R4/R8，再收敛 R9，最后处理卫生与文档项；修不修、哪些记 debt 由负责人拍板。",
        "",
        f"- 仓库根：`{meta['repo']}`",
        f"- 内部基准仓：{meta['siblings'] or '未提供（R4/R8 内部判定可能漏报）'}",
        f"- 外部父 pom：{meta['parent']}",
        "",
    ]
    if total == 0:
        lines += ["未发现规则命中。", ""]
    for rule in RISK_ORDER:
        items = results.get(rule, [])
        if not items:
            continue
        lines += [
            f"## {rule} {RULE_NAMES[rule]}（{len(items)}）",
            "",
            "| 位置 | 说明 | 修复优先级 |",
            "| --- | --- | --- |",
        ]
        for f, line, desc in items:
            loc = f"`{f}:{line}`" if line else f"`{f}`"
            lines.append(f"| {loc} | {desc} |  |")
        lines.append("")
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> int:
    """执行巡检并输出；返回退出码（有发现 1、环境错误 2）。"""
    ap = argparse.ArgumentParser(description="Maven 依赖健康巡检（只读）")
    ap.add_argument("--repo-root", default=".")
    ap.add_argument("--sibling-root", action="append", default=[])
    ap.add_argument("--parent-pom")
    ap.add_argument("--report")
    ap.add_argument("--rules")
    ap.add_argument("--known-pairs")
    args = ap.parse_args()

    root = Path(args.repo_root)
    if not root.is_dir():
        print(f"仓库根不存在: {root}", file=sys.stderr)
        return 2
    try:
        poms = load(discover(root))
        sibling_poms = {}
        for sr in args.sibling_root:
            sp = Path(sr)
            if not sp.is_dir():
                print(f"sibling 仓不存在: {sp}", file=sys.stderr)
                return 2
            sibling_poms.update(load(discover(sp)))
        parent_pom = None
        if args.parent_pom:
            pp = Path(args.parent_pom)
            if not pp.is_file():
                print(f"父 pom 不存在: {pp}", file=sys.stderr)
                return 2
            parent_pom = load([pp])[pp.resolve()]
    except (ValueError, ET.ParseError) as exc:
        print(str(exc), file=sys.stderr)
        return 2

    # R4/R8 的内部模块基准 = 本仓 + sibling 仓；R4 版本以 sibling 侧定义为准，本仓同 artifact 覆盖之
    merged = dict(sibling_poms)
    merged.update(poms)
    ctx = make_ctx(merged, parent_pom)
    ctx["parent_pom"] = parent_pom
    pairs = parse_pairs(args.known_pairs)
    selected = [r.strip().upper() for r in (args.rules or "").split(",") if r.strip()] or list(RULES)
    unknown = [r for r in selected if r not in RULES]
    if unknown:
        print(f"未知规则: {','.join(unknown)}", file=sys.stderr)
        return 2

    results = {}
    for rule in RISK_ORDER:
        if rule not in selected:
            continue
        hits = RULES[rule](poms, ctx, root, pairs)
        if hits:
            results[rule] = hits
            for f, line, desc in hits:
                loc = f"{f}:{line}" if line else f
                print(f"{rule} {loc} {desc}")

    summary = " ".join(f"{r}×{len(results.get(r, []))}" for r in RISK_ORDER if results.get(r))
    print(f"== findings: {summary or '无'} ==")

    if args.report:
        write_report(
            Path(args.report),
            results,
            {
                "repo": root.resolve(),
                "siblings": ", ".join(args.sibling_root),
                "parent": args.parent_pom or "未提供",
            },
        )
        print(f"报告已写入: {args.report}")
    return 1 if results else 0


if __name__ == "__main__":
    sys.exit(main())

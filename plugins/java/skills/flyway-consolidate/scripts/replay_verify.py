#!/usr/bin/env python3
"""回放验证：旧迁移序列 vs 整合后文件，双临时干净库回放 + schema/data dump 归一化比对。

用法:
  python3 replay_verify.py --engine mysql --old-dir <整合前迁移目录> --new-dir <整合后迁移目录> [--keep] [--out-dir DIR]
  python3 replay_verify.py --engine pg    --old-dir <...> --new-dir <...> [--keep] [--out-dir DIR]

- 两目录内版本化文件（V*/数字前缀）自动按版本数值排序回放；Repeatable（R__）/callback/散落自动跳过。
- docker 起一次性容器（mysql:8.4 / postgres:18，throwaway 密码，随机空闲端口），结束自动清理（--keep 保留排查）。
- 归一化噪音：AUTO_INCREMENT 尾值 / DEFINER 子句（PG 侧 dump 天然无噪音，正则空转无害）。

出参: 过程行 + 判定行 SCHEMA-EQUAL / SCHEMA-DIFF（附 diff 前 40 行）/ DATA-EQUAL / DATA-DIFF（同）；
      四份 dump 落 --out-dir（缺省系统临时目录 flyway-consolidate-<时间戳>/）：
      old_schema.sql / new_schema.sql / old_data.sql / new_data.sql
      （旧侧 data dump 即终态式种子数据搬运源，直接喂 V<n>__baseline_data.sql）

退出码: 0 双零差异；1 有差异（不交付，修复后重放）；2 环境失败（docker 不可用/容器起不来/回放报 SQL 错）
"""

import argparse
import difflib
import re
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

VER = re.compile(r"^(?:V)?(\d+(?:\.\d+)*)__(.+)\.sql$")
NOISE = [re.compile(r"AUTO_INCREMENT=\d+"), re.compile(r"DEFINER=[^ ]+ ")]
DIFF_CAP = 40
PW = "replay"  # throwaway：仅本机回环临时容器，随起随删


def sh(*args, stdin=None):
    """跑子进程并捕获文本输出（docker / mysql / psql 调用统一入口）。"""
    return subprocess.run(args, input=stdin, capture_output=True, text=True)


def sorted_versioned(d: Path):
    """目录内版本化文件按版本数值排序；Repeatable/callback/散落跳过。"""
    out = []
    for f in d.glob("*.sql"):
        m = VER.match(f.name)
        if f.name.startswith("R__") or m is None:
            continue
        out.append((tuple(int(x) for x in m.group(1).split(".")), f))
    out.sort(key=lambda x: x[0])
    return [f for _, f in out]


def replay_files(files):
    """把版本化文件全文按顺序拼成一条回放 SQL。"""
    parts = []
    for f in files:
        parts.append(f.read_text(encoding="utf-8"))
    return "\n\n".join(parts)


def normalize(text):
    """剥 dump 噪音（AUTO_INCREMENT 尾值 / DEFINER 子句）后比对。"""
    for n in NOISE:
        text = n.sub("", text)
    return text


def free_port():
    """取一个本机空闲端口（绑定后立即释放，交给 docker 映射）。"""
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def docker_ok():
    """检查 docker daemon 是否可用。"""
    return sh("docker", "info").returncode == 0


def wait_container(side, probe, deadline=60):
    """轮询容器探针直到就绪或超时；超时打印侧别并返回 False。"""
    t0 = time.time()
    while time.time() - t0 < deadline:
        if probe().returncode == 0:
            return True
        time.sleep(2)
    print(f"[FAIL] {side} 容器 {deadline}s 内未就绪", file=sys.stderr)
    return False


class Engine:
    """引擎抽象：子类实现探针 / 建库 / 回放 / dump 四动作。"""

    def __init__(self, name, container, port, image_init_args):
        self.name = name
        self.container = container
        self.port = port
        self.init_args = image_init_args

    def probe(self):
        """容器就绪探针（返回带 returncode 的子进程结果）。"""
        ...

    def create_db(self):
        """建空库 replay_db（失败直接退出 2）。"""
        ...

    def replay(self, sql):
        """执行整段回放 SQL（返回带 returncode 的子进程结果）。"""
        ...

    def dump(self, what):
        """导出 schema 或 data（返回带 stdout 的子进程结果）。"""
        ...


class Mysql(Engine):
    """MySQL 8.4 一次性容器引擎。"""

    def probe(self):
        """用 mysqladmin ping 探针检查就绪。"""
        return sh("docker", "exec", self.container, "mysqladmin", "ping", "-uroot", f"-p{PW}", "--silent")

    def create_db(self):
        """建 utf8mb4 空库。"""
        r = sh(
            "docker",
            "exec",
            "-i",
            self.container,
            "mysql",
            "-uroot",
            f"-p{PW}",
            "-e",
            "CREATE DATABASE IF NOT EXISTS replay_db CHARACTER SET utf8mb4",
        )
        if r.returncode:
            print(f"[FAIL] 建库失败: {r.stderr.strip()}", file=sys.stderr)
            sys.exit(2)

    def replay(self, sql):
        """把回放 SQL 喂给 mysql 客户端。"""
        return sh("docker", "exec", "-i", self.container, "mysql", "-uroot", f"-p{PW}", "replay_db", stdin=sql)

    def dump(self, what):
        """用 mysqldump 导 schema（--no-data）或 data（--no-create-info）。"""
        flag = "--no-data" if what == "schema" else "--no-create-info"
        return sh("docker", "exec", self.container, "mysqldump", flag, "--compact", "--skip-comments", "replay_db")


class Pg(Engine):
    """PostgreSQL 18 一次性容器引擎。"""

    def probe(self):
        """pg_isready 探针。"""
        return sh("docker", "exec", self.container, "pg_isready", "-U", "postgres")

    def create_db(self):
        """建空库 replay_db。"""
        r = sh("docker", "exec", self.container, "psql", "-U", "postgres", "-c", "CREATE DATABASE replay_db")
        if r.returncode:
            print(f"[FAIL] 建库失败: {r.stderr.strip()}", file=sys.stderr)
            sys.exit(2)

    def replay(self, sql):
        """把回放 SQL 喂给 psql（遇错即停）。"""
        return sh(
            "docker",
            "exec",
            "-i",
            self.container,
            "psql",
            "-U",
            "postgres",
            "-v",
            "ON_ERROR_STOP=1",
            "replay_db",
            stdin=sql,
        )

    def dump(self, what):
        """pg_dump 导 schema（--schema-only）或 data（--data-only --column-inserts）。"""
        flag = "--schema-only" if what == "schema" else "--data-only --column-inserts"
        return sh(
            "docker", "exec", self.container, "pg_dump", *flag.split(), "--no-owner", "--no-privileges", "replay_db"
        )


def start(engine_kind, run, side):
    """起一次性容器并返回对应引擎对象；启动失败退出 2。"""
    port = free_port()
    container = f"mig-replay-{run}-{side}"
    if engine_kind == "mysql":
        image = "mysql:8.4"
        args = [
            "docker",
            "run",
            "-d",
            "--name",
            container,
            "-e",
            f"MYSQL_ROOT_PASSWORD={PW}",
            "-p",
            f"127.0.0.1:{port}:3306",
            image,
        ]
        eng = Mysql(engine_kind, container, port, None)
    else:
        image = "postgres:18"
        args = [
            "docker",
            "run",
            "-d",
            "--name",
            container,
            "-e",
            "POSTGRES_PASSWORD=" + PW,
            "-p",
            f"127.0.0.1:{port}:5432",
            image,
        ]
        eng = Pg(engine_kind, container, port, None)
    r = sh(*args)
    if r.returncode:
        print(f"[FAIL] 容器启动失败: {r.stderr.strip()}", file=sys.stderr)
        sys.exit(2)
    return eng


def main():
    """回放 old-dir / new-dir 双库并比对 schema/data dump；返回 0 全等 / 1 有差异 / 2 环境失败。"""
    ap = argparse.ArgumentParser()
    ap.add_argument("--engine", choices=("mysql", "pg"), required=True)
    ap.add_argument("--old-dir", required=True)
    ap.add_argument("--new-dir", required=True)
    ap.add_argument("--keep", action="store_true", help="保留容器排查（缺省结束即清理）")
    ap.add_argument("--out-dir", default=None, help="dump 落盘目录（缺省系统临时目录 flyway-consolidate-<时间戳>）")
    args = ap.parse_args()

    if not docker_ok():
        print("[FAIL] docker 不可用，回放验证需要 docker", file=sys.stderr)
        return 2
    old_files = sorted_versioned(Path(args.old_dir))
    new_files = sorted_versioned(Path(args.new_dir))
    for label, fs in (("old-dir", old_files), ("new-dir", new_files)):
        if not fs:
            print(f"[FAIL] {label} 无版本化文件", file=sys.stderr)
            return 2
        print(f"{label}: 回放 {len(fs)} 个版本化文件")

    run = str(int(time.time()))[-6:]
    engs = {}
    verdict, diff_shown = {}, {}
    try:
        for side in ("old", "new"):
            engs[side] = start(args.engine, run, side)
        for side in ("old", "new"):
            eng = engs[side]
            probe = wait_container(side, eng.probe)
            if not probe:
                return 2
            eng.create_db()
            sql = replay_files(old_files if side == "old" else new_files)
            r = eng.replay(sql)
            if r.returncode:
                print(f"[FAIL] {side} 侧回放报 SQL 错:\n{r.stderr[:2000]}", file=sys.stderr)
                return 2
            print(f"{side} 侧回放完成")
        out_dir = Path(args.out_dir) if args.out_dir else Path(tempfile.gettempdir()) / f"flyway-consolidate-{run}"
        out_dir.mkdir(parents=True, exist_ok=True)
        for what, a, b in (("schema", "old_schema.sql", "new_schema.sql"), ("data", "old_data.sql", "new_data.sql")):
            da = normalize(engs["old"].dump(what).stdout)
            db = normalize(engs["new"].dump(what).stdout)
            (out_dir / a).write_text(da, encoding="utf-8")
            (out_dir / b).write_text(db, encoding="utf-8")
            if da == db:
                verdict[what] = True
                print(f"{what.upper()}-EQUAL")
            else:
                verdict[what] = False
                d = list(difflib.unified_diff(da.splitlines(), db.splitlines(), a, b, lineterm=""))
                diff_shown[what] = "\n".join(d[:DIFF_CAP])
                print(f"{what.upper()}-DIFF（摘要前 {DIFF_CAP} 行，全文见 {out_dir}/{a} vs {b}）")
                print(diff_shown[what])
        print(f"dump 落盘: {out_dir}/（旧侧 data dump 即终态式种子数据搬运源）")
    finally:
        if not args.keep:
            for eng in engs.values():
                sh("docker", "rm", "-f", eng.container)

    if all(verdict.values()):
        print("REPLAY-VERIFIED：新旧结构 + 数据全等")
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())

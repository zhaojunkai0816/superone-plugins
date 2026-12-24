#!/usr/bin/env bash
# install_sibling.sh —— sibling 基础仓本地消费链安装（mvn install 进本地仓）
#
# 用法: bash install_sibling.sh [--sibling 路径] [--modules a,b] [--with-tests]
#   --sibling     sibling 仓根路径（相对或绝对）；缺省时从项目根（自当前目录向上找含 pom.xml 或 .git 的目录）
#                 的同级目录中找唯一含 pom.xml 的兄弟目录
#   --modules     逗号分隔模块目录，走 -pl <模块> -am install；缺省全量 install
#   --with-tests  跑测试（默认 -DskipTests）
#
# 出参: 过程日志 + 判定行 SIBLING-INSTALLED <范围> / SIBLING-INSTALL-FAILED <原因>
# 退出码: 0 成功 / 1 构建失败 / 2 用法错、sibling 不存在或 mvn 不可用
set -uo pipefail

usage() {
  sed -n '2,9p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

SIBLING=""
MODULES=""
WITH_TESTS=0

while [ $# -gt 0 ]; do
  case "$1" in
    --sibling) SIBLING="${2:-}"; shift 2 ;;
    --modules) MODULES="${2:-}"; shift 2 ;;
    --with-tests) WITH_TESTS=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数: $1" >&2; usage >&2; exit 2 ;;
  esac
done

if [ -z "$SIBLING" ]; then
  ROOT="$PWD"
  while [ "$ROOT" != "/" ] && [ "$ROOT" != "." ]; do
    if [ -f "$ROOT/pom.xml" ] || [ -d "$ROOT/.git" ]; then break; fi
    ROOT="$(dirname "$ROOT")"
  done
  if [ "$ROOT" = "/" ] || [ "$ROOT" = "." ]; then
    echo "SIBLING-INSTALL-FAILED 未指定 --sibling 且找不到项目根（向上无 pom.xml/.git）" >&2
    exit 2
  fi
  PARENT="$(dirname "$ROOT")"
  CANDIDATES=""
  COUNT=0
  for d in "$PARENT"/*/; do
    [ -f "${d}pom.xml" ] || continue
    CANDIDATES="$CANDIDATES $d"
    COUNT=$((COUNT + 1))
  done
  if [ "$COUNT" -eq 1 ]; then
    SIBLING="$CANDIDATES"
    SIBLING="${SIBLING# }"
    SIBLING="${SIBLING%/}"
  else
    echo "SIBLING-INSTALL-FAILED 未指定 --sibling 且同级候选不唯一（${COUNT} 个）：${CANDIDATES:-无}" >&2
    exit 2
  fi
fi

if [ ! -f "$SIBLING/pom.xml" ]; then
  echo "SIBLING-INSTALL-FAILED sibling 不存在或无 pom.xml: $SIBLING" >&2
  exit 2
fi

if [ -x "$SIBLING/mvnw" ]; then
  MVN_CMD="./mvnw"
else
  if ! command -v mvn >/dev/null 2>&1; then
    echo "SIBLING-INSTALL-FAILED sibling 无 mvnw 且系统 mvn 不可用" >&2
    exit 2
  fi
  MVN_CMD="mvn"
fi

MVN_ARGS=(-B)
if [ -n "$MODULES" ]; then
  MVN_ARGS+=(-pl "$MODULES" -am)
fi
MVN_ARGS+=(install)
[ "$WITH_TESTS" -eq 0 ] && MVN_ARGS+=(-DskipTests)

cd "$SIBLING" || { echo "SIBLING-INSTALL-FAILED 无法进入 $SIBLING" >&2; exit 2; }

echo "== 安装 sibling: $(pwd)（${MVN_CMD} ${MVN_ARGS[*]}）=="
if $MVN_CMD "${MVN_ARGS[@]}"; then
  echo "SIBLING-INSTALLED ${MODULES:-全量}"
  exit 0
fi

echo "SIBLING-INSTALL-FAILED 构建失败，见上方 maven 日志" >&2
exit 1

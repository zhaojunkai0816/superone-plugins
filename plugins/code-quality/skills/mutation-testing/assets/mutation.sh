#!/usr/bin/env bash
# mutation.sh —— 变异测试统一入口：源码变异（PIT）与 AC 样例变异。
#
# 用法：
#   bash scripts/mutation.sh source changed                 # PR：只跑改动文件
#   bash scripts/mutation.sh source module <module-path>    # 指定模块
#   bash scripts/mutation.sh source all                     # 夜间：配置 scope 全量
#   bash scripts/mutation.sh source web                     # 前端 Stryker
#   bash scripts/mutation.sh ac <specId>                    # AC 样例变异
#   bash scripts/mutation.sh gate                           # 读 PIT 报告按门禁判定
#
# 配置读 project.yaml 的 nexusops.mutation；原始报告落 .metrics/mutation/（gitignore）。
# 模板：默认按 server/（后端聚合 pom）与 autotest/tests/mutation（AC 资产）布局；
# 其他布局调整脚本里的 server/pom.xml、autotest/tests/mutation 与 AC install 模块。
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT" || exit 2

LOG_DIR="$ROOT/.claude/logs/mutation"
mkdir -p "$LOG_DIR"
RUN_LOG="$LOG_DIR/$(date -u +%Y%m%dT%H%M%SZ)-$$.log"
log() {
  printf '[%s] %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" | tee -a "$RUN_LOG"
}

PY_BIN=""
for candidate in python3 python py; do
  if command -v "$candidate" >/dev/null 2>&1 && "$candidate" --version >/dev/null 2>&1; then
    PY_BIN="$candidate"
    break
  fi
done
[ -n "$PY_BIN" ] || { echo "mutation 红：需要 python3 / python / py"; exit 2; }

command -v nexusops-plugins >/dev/null 2>&1 || {
  echo "mutation 红：找不到 nexusops-plugins（团队 CLI）"
  exit 2
}

TMP_DIR="$(mktemp -d "${TMPDIR:-/tmp}/mutation.XXXXXX")" || exit 2
trap 'rm -rf "$TMP_DIR"' EXIT

CONFIG_JSON="$TMP_DIR/config.json"
if ! nexusops-plugins config nexusops.mutation --format json > "$CONFIG_JSON" 2>/dev/null; then
  echo "mutation 红：读取 nexusops.mutation 失败；检查 project.yaml"
  exit 2
fi

config_get() {
  nexusops-plugins config "$1" 2>/dev/null || true
}

ENABLED="$(config_get nexusops.mutation.enabled)"
[ "$ENABLED" = "true" ] || { echo "mutation 跳过：nexusops.mutation.enabled 不是 true"; exit 0; }

ENGINE="$(config_get nexusops.mutation.source.backend.engine)"
[ -n "$ENGINE" ] || ENGINE="$(config_get nexusops.mutation.source.engine)"
FLOOR="$(config_get nexusops.mutation.source.backend.floor)"
[ -n "$FLOOR" ] || FLOOR="$(config_get nexusops.mutation.source.floor)"
FLOOR="${FLOOR:-0}"
case "$ENGINE" in
  pit|auto) ;;
  *) echo "mutation 红：Java 引擎固定 pit，当前 ${ENGINE:-空}"; exit 2 ;;
esac

log "command=${1:-} sub=${2:-} engine=$ENGINE floor=$FLOOR run_log=$RUN_LOG"

usage() {
  cat <<'EOF'
用法：
  bash scripts/mutation.sh source changed
  bash scripts/mutation.sh source module <module-path>
  bash scripts/mutation.sh source all
  bash scripts/mutation.sh source web
  bash scripts/mutation.sh ac <specId>
  bash scripts/mutation.sh gate
EOF
}

run_pit() {
  module="$1"
  classes="$2"
  mode="$3"
  [ -n "$classes" ] || return 0
  mkdir -p .metrics/mutation
  raw_log=".metrics/mutation/$(printf '%s' "$module" | tr '/' '_').log"
  log "pit start module=$module mode=$mode raw_log=$raw_log"
  set -- -f server/pom.xml -pl "$module" org.pitest:pitest-maven:mutationCoverage \
    -DtargetClasses="$classes" -Dcheckstyle.skip=true
  if [ "$FLOOR" -gt 0 ] 2>/dev/null; then
    set -- "$@" -DmutationThreshold="$FLOOR"
  fi
  if ! mvn "$@" > "$raw_log" 2>&1; then
    log "pit fail module=$module raw_log=$raw_log"
    sed -n '1,20p' "$raw_log"
    return 1
  fi
  summary="$(grep -E 'Generated [0-9]+ mutations|KILLED [0-9]+|SURVIVED [0-9]+|NO_COVERAGE [0-9]+|Test strength' "$raw_log" | tail -5 | tr '\n' ' ')"
  log "pit done module=$module result=${summary:-ok} report=server/$module/target/pit-reports/mutations.xml"
  sed -n '1,12p' "$raw_log"
  return 0
}

run_web() {
  mode="$1"
  web_engine="$(config_get nexusops.mutation.source.web.engine)"
  case "$web_engine" in
    ""|auto|stryker) ;;
    *) echo "web 变异跳过：engine=${web_engine}"; return 0 ;;
  esac
  if [ ! -x "$ROOT/web/node_modules/.bin/stryker" ]; then
    echo "web 变异跳过：未安装 Stryker；cd web && pnpm install"
    return 0
  fi
  mkdir -p "$ROOT/.metrics/mutation"
  raw_log="$ROOT/.metrics/mutation/web.log"
  log "stryker start mode=$mode raw_log=$raw_log"
  if ! ( cd "$ROOT/web" && pnpm exec stryker run --incremental ) > "$raw_log" 2>&1; then
    log "stryker fail raw_log=$raw_log"
    sed -n '1,20p' "$raw_log"
    return 1
  fi
  summary="$(grep -E 'Mutation score|All files|survived' "$raw_log" | tail -4 | tr '\n' ' ')"
  log "stryker done result=${summary:-ok} report=web/reports/mutation/mutation.json"
  sed -n '1,12p' "$raw_log"
  return 0
}

run_source() {
  mode="$1"
  module="${2:-}"
  if [ "$mode" = "module" ] && [ -z "$module" ]; then
    usage
    exit 2
  fi
  scope_args=(--config "$CONFIG_JSON" --mode "$mode" --format lines)
  [ -n "$module" ] && scope_args+=(--module "$module")
  if ! "$PY_BIN" scripts/mutation_scope.py "${scope_args[@]}" > "$TMP_DIR/modules.txt"; then
    echo "mutation 红：范围计算失败"
    exit 2
  fi
  had_java=0
  if [ -s "$TMP_DIR/modules.txt" ]; then
    had_java=1
    while IFS='|' read -r module_path classes; do
      [ -n "$module_path" ] || continue
      run_pit "$module_path" "$classes" "$mode" || exit 1
    done < "$TMP_DIR/modules.txt"
  fi
  if [ "$mode" = "all" ]; then
    run_web all || exit 1
  elif [ "$mode" = "changed" ]; then
    if git diff --name-only --diff-filter=ACMR HEAD -- 'web/src/**/*.ts' 2>/dev/null | grep -qv '\.test\.ts$'; then
      run_web changed || exit 1
    fi
  fi
  if [ "$had_java" -eq 0 ] && [ "$mode" = "module" ]; then
    log "source skip mode=$mode reason=no-java-source"
  fi
  log "source done mode=$mode run_log=$RUN_LOG"
  echo "mutation 完成；gate：bash scripts/mutation.sh gate"
}

run_ac() {
  spec="${1:-}"
  [ -n "$spec" ] || { usage; exit 2; }
  mkdir -p .metrics/mutation
  examples="$(config_get nexusops.mutation.ac.examples)"
  runner="$(config_get nexusops.mutation.ac.runner)"
  [ -n "$examples" ] || examples="autotest/tests/mutation/examples"
  [ -n "$runner" ] || runner="mvn -f autotest/tests/mutation/runner/pom.xml test -Dtest=AcMutationRunnerTest"
  command -v nexusops-autotest >/dev/null 2>&1 || {
    echo "mutation 红：找不到 nexusops-autotest（团队 CLI）"
    exit 2
  }
  echo "== AC 样例变异 ${spec}（${examples}）"
  log "ac start spec=$spec examples=$examples runner=$runner"
  if ! mvn -q -f server/pom.xml -pl shared/shared-kernel,platform/platform-domain install \
    -DskipTests -Djacoco.skip=true -Dcheckstyle.skip=true > .metrics/mutation/ac-install.log 2>&1; then
    log "ac fail stage=install raw_log=.metrics/mutation/ac-install.log"
    echo "mutation 红：AC runner 依赖安装失败；日志 .metrics/mutation/ac-install.log"
    exit 2
  fi
  log "ac install done"
  nexusops-autotest ac-mutation \
    --examples "$examples/$spec.json" \
    --runner "$runner" \
    --implementation-path "autotest/tests/mutation/**" \
    --mutation-level hard --workers 4 --timeout 600 \
    --work-dir .ac-mutation 2>&1 | tee -a "$RUN_LOG"
  status=${PIPESTATUS[0]}
  log "ac done spec=$spec exit=$status manifest=.ac-mutation/manifest.json"
  return "$status"
}

run_gate() {
  exemptions="$(config_get nexusops.mutation.source.backend.exemptions)"
  log "gate start floor=$FLOOR exemptions=${exemptions:-none}"
  "$PY_BIN" scripts/mutation_gate.py --root "$ROOT" --floor "$FLOOR" --exemptions "$exemptions" 2>&1 | tee -a "$RUN_LOG"
  status=${PIPESTATUS[0]}
  log "gate done exit=$status"
  return "$status"
}

case "${1:-}" in
  -h|--help) usage; exit 0 ;;
  source)
    case "${2:-}" in
      changed) run_source changed ;;
      module) run_source module "${3:-}" ;;
      all) run_source all ;;
      web) run_web all ;;
      *) usage; exit 2 ;;
    esac
    ;;
  ac) run_ac "${2:-}" ;;
  gate) run_gate ;;
  *) usage; exit 2 ;;
esac
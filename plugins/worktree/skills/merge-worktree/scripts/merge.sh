#!/usr/bin/env bash
# merge.sh —— worktree 任务分支集成与清理：同步集成分支 → 按策略集成 → 清理。
set -euo pipefail

usage() {
  cat <<'EOF'
用法: bash scripts/merge.sh <分支> (--check | --ff | --rebase | --squash | --merge) [选项]

  --check            只读检查，输出集成事实与建议策略
  --ff               仅直接 Fast-forward
  --rebase           私有任务分支 Rebase 到集成分支后 Fast-forward
  --squash           将任务分支 Squash 为集成分支上的单一提交
  --merge            在任务 worktree 合并集成分支后 Fast-forward（保留拓扑）
  --main DIR         指定主工作区（默认 git worktree list 第一条）
  --keep-worktree    集成成功后保留 worktree 与分支
  --message MSG      Squash 提交信息（仅 --squash；省略时由任务提交摘要生成）
  --allow-rewrite    已确认允许改写历史（shared / ledger 为 unknown 时用于 --rebase / --squash）

退出码: 0 成功（--check 恒 0）；1 阻塞；2 用法错误。
EOF
}

fail() {
  printf '✗ %s\n' "$*" >&2
  exit 1
}

warn() {
  printf '! %s\n' "$*" >&2
}

branch=""
main_root=""
mode=""
keep_worktree=0
message=""
allow_rewrite=0

while [ $# -gt 0 ]; do
  case "$1" in
    -h | --help)
      usage
      exit 0
      ;;
    --check | --ff | --rebase | --squash | --merge)
      [ -z "$mode" ] || {
        echo "✗ 只能指定一个模式" >&2
        exit 2
      }
      mode="${1#--}"
      shift
      ;;
    --keep-worktree)
      keep_worktree=1
      shift
      ;;
    --allow-rewrite)
      allow_rewrite=1
      shift
      ;;
    --main)
      if [ $# -lt 2 ] || [ -z "$2" ]; then
        echo "✗ --main 需要一个路径" >&2
        exit 2
      fi
      main_root="$2"
      shift 2
      ;;
    --message)
      if [ $# -lt 2 ] || [ -z "$2" ]; then
        echo "✗ --message 需要内容" >&2
        exit 2
      fi
      message="$2"
      shift 2
      ;;
    -*)
      echo "✗ 未知参数：$1" >&2
      usage >&2
      exit 2
      ;;
    *)
      if [ -n "$branch" ]; then
        echo "✗ 只能指定一个分支" >&2
        exit 2
      fi
      branch="$1"
      shift
      ;;
  esac
done

[ -n "$branch" ] || {
  usage >&2
  exit 2
}
[ -n "$mode" ] || {
  echo "✗ 缺少模式：--check / --ff / --rebase / --squash / --merge" >&2
  usage >&2
  exit 2
}
if [ -n "$message" ] && [ "$mode" != "squash" ]; then
  echo "✗ --message 仅用于 --squash" >&2
  exit 2
fi
if [ "$keep_worktree" = "1" ] && [ "$mode" = "check" ]; then
  echo "✗ --keep-worktree 仅用于执行模式" >&2
  exit 2
fi
if [ "$allow_rewrite" = "1" ] && [ "$mode" != "rebase" ] && [ "$mode" != "squash" ]; then
  echo "✗ --allow-rewrite 仅用于 --rebase 或 --squash" >&2
  exit 2
fi

git rev-parse --is-inside-work-tree >/dev/null 2>&1 || fail "当前目录不在 git 仓库内"

if [ -z "$main_root" ]; then
  while IFS= read -r line; do
    case "$line" in
      worktree\ *)
        main_root="${line#worktree }"
        break
        ;;
    esac
  done < <(git worktree list --porcelain)
fi

[ -n "$main_root" ] && [ -d "$main_root" ] || fail "找不到主工作区，用 --main 指定"

main_git_dir="$(git -C "$main_root" rev-parse --git-dir)"
main_common_dir="$(git -C "$main_root" rev-parse --git-common-dir)"
case "$main_git_dir" in /*) ;; *) main_git_dir="$main_root/$main_git_dir" ;; esac
case "$main_common_dir" in /*) ;; *) main_common_dir="$main_root/$main_common_dir" ;; esac
[ "$main_git_dir" = "$main_common_dir" ] || fail "--main 不是主检出：$main_root"

worktree_branch() {
  local path="$1" gd
  gd="$(git -C "$path" rev-parse --git-dir 2>/dev/null || true)"
  [ -n "$gd" ] || return 0
  case "$gd" in /*) ;; *) gd="$path/$gd" ;; esac
  if [ -f "$gd/rebase-merge/head-name" ]; then
    sed 's#^refs/heads/##' "$gd/rebase-merge/head-name" 2>/dev/null || true
    return 0
  fi
  if [ -f "$gd/rebase-apply/head-name" ]; then
    sed 's#^refs/heads/##' "$gd/rebase-apply/head-name" 2>/dev/null || true
    return 0
  fi
  git -C "$path" symbolic-ref --quiet --short HEAD 2>/dev/null || true
}

task_worktree() {
  local path=""
  while IFS= read -r path; do
    [ -n "$path" ] || continue
    if [ "$(worktree_branch "$path")" = "$branch" ]; then
      printf '%s' "$path"
      return 0
    fi
  done < <(git -C "$main_root" worktree list --porcelain | sed -n 's/^worktree //p')
}

detect_git_op() {
  local dir="$1" gitdir op=""
  gitdir="$(git -C "$dir" rev-parse --git-dir 2>/dev/null || true)"
  [ -n "$gitdir" ] || return 0
  case "$gitdir" in /*) ;; *) gitdir="$dir/$gitdir" ;; esac
  if [ -d "$gitdir/rebase-merge" ] || [ -d "$gitdir/rebase-apply" ]; then
    op="rebase"
  elif [ -f "$gitdir/MERGE_HEAD" ]; then
    op="merge"
  elif [ -f "$gitdir/CHERRY_PICK_HEAD" ]; then
    op="cherry-pick"
  elif [ -f "$gitdir/REVERT_HEAD" ]; then
    op="revert"
  fi
  printf '%s' "$op"
}

read_ledger_restricted() {
  local raw="${WORKTREE_HASH_LEDGER:-}"
  if [ -z "$raw" ]; then
    local bin="${NEXUSOPS_RULES_BIN:-$(command -v nexusops-plugins 2>/dev/null || true)}"
    if [ -n "$bin" ]; then
      raw="$("$bin" config nexusops.env.WORKTREE_HASH_LEDGER 2>/dev/null || true)"
    fi
  fi
  case "$(printf '%s' "$raw" | tr '[:upper:]' '[:lower:]')" in
    on | yes | true | 1) printf 'yes' ;;
    off | no | false | 0) printf 'no' ;;
    *) printf 'unknown' ;;
  esac
}

collect_facts() {
  target_branch="$(git -C "$main_root" symbolic-ref --quiet --short HEAD)" || fail "主工作区处于 detached HEAD，先切回集成分支"
  git -C "$main_root" rev-parse --verify --quiet "refs/heads/$branch" >/dev/null || fail "不是本地分支：${branch}"
  [ "$branch" != "$target_branch" ] || fail "任务分支不能是集成分支：${branch}"

  base="$(git -C "$main_root" merge-base "$target_branch" "$branch" 2>/dev/null || true)"
  ahead="$(git -C "$main_root" rev-list --count "$target_branch..$branch" 2>/dev/null || echo 'unknown')"
  behind="$(git -C "$main_root" rev-list --count "$branch..$target_branch" 2>/dev/null || echo 'unknown')"
  ff="no"
  if git -C "$main_root" merge-base --is-ancestor "$target_branch" "$branch" 2>/dev/null; then
    ff="yes"
  fi

  if git -C "$main_root" merge-base --is-ancestor "$branch" "$target_branch" 2>/dev/null; then
    merged="yes"
  elif [ -n "$base" ] && [ -z "$(git -C "$main_root" cherry "$target_branch" "$branch" 2>/dev/null | grep '^+' || true)" ]; then
    merged="patch"
  else
    merged="no"
  fi

  pushed="no"
  remote_ref=""
  while IFS= read -r ref; do
    case "$ref" in
      */"$branch")
        pushed="yes"
        remote_ref="$ref"
        break
        ;;
    esac
  done < <(git -C "$main_root" for-each-ref --format='%(refname)' refs/remotes)
  if [ "$pushed" = "no" ] && git -C "$main_root" rev-parse --abbrev-ref --symbolic-full-name "$branch@{u}" >/dev/null 2>&1; then
    pushed="yes"
  fi

  shared="no"
  shared_reason="分支未发布到远端"
  if [ "$pushed" = "yes" ]; then
    shared="unknown"
    shared_reason="分支已发布，无法确认是否被他人继续开发"
    local_tip="$(git -C "$main_root" rev-parse --verify --quiet "refs/heads/$branch" || true)"
    remote_tip=""
    if [ -n "$remote_ref" ]; then
      remote_tip="$(git -C "$main_root" rev-parse --verify --quiet "$remote_ref" || true)"
    fi
    if [ -n "$local_tip" ] && [ -n "$remote_tip" ]; then
      remote_ahead="$(git -C "$main_root" rev-list --count "$local_tip..$remote_tip" 2>/dev/null || echo 'unknown')"
      if [ "$remote_ahead" != "0" ] && [ "$remote_ahead" != "unknown" ]; then
        shared="yes"
        shared_reason="远端分支领先本地 ${remote_ahead} 个提交"
      elif [ -n "$base" ]; then
        authors="$(git -C "$main_root" log --format='%ae' "$base..$branch" 2>/dev/null | sort -u | wc -l | tr -d ' ')"
        if [ "${authors:-0}" -gt 1 ]; then
          shared="yes"
          shared_reason="任务分支包含多位作者提交"
        fi
      fi
    fi
  fi

  wt_path="$(task_worktree)"
  [ -n "$wt_path" ] || wt_path="none"
  if [ "$wt_path" = "none" ]; then
    wt_clean="none"
  elif [ -n "$(git -C "$wt_path" status --porcelain 2>/dev/null || true)" ]; then
    wt_clean="no"
  else
    wt_clean="yes"
  fi

  if [ -n "$(git -C "$main_root" status --porcelain 2>/dev/null || true)" ]; then
    main_clean="no"
  else
    main_clean="yes"
  fi

  pending_squash="no"
  if [ -f "$main_git_dir/SQUASH_MSG" ]; then
    if [ -n "$(git -C "$main_root" diff --name-only --diff-filter=U 2>/dev/null || true)" ] || ! git -C "$main_root" diff --cached --quiet 2>/dev/null; then
      pending_squash="yes"
    fi
  fi

  git_operation="$(detect_git_op "$main_root")"
  git_operation_path="$main_root"
  if [ -z "$git_operation" ] && [ "$wt_path" != "none" ]; then
    git_operation="$(detect_git_op "$wt_path")"
    git_operation_path="$wt_path"
  fi
  [ -n "$git_operation" ] || {
    git_operation="none"
    git_operation_path="-"
  }

  ledger_restricted="$(read_ledger_restricted)"
  if [ "$shared" = "yes" ] || [ "$pushed" = "yes" ] || [ "$ledger_restricted" = "yes" ] || [ "$git_operation" != "none" ]; then
    rewrite_allowed="no"
  elif [ "$shared" = "unknown" ] || [ "$ledger_restricted" = "unknown" ]; then
    rewrite_allowed="unknown"
  else
    rewrite_allowed="yes"
  fi

  conflict_risk="unknown"
  if git -C "$main_root" merge-tree --write-tree --name-only "$target_branch" "$branch" >/dev/null 2>&1; then
    conflict_risk="no"
  else
    rc=$?
    if [ "$rc" -eq 1 ]; then
      conflict_risk="yes"
    fi
  fi

  if [ "$merged" = "yes" ]; then
    recommended_strategy="cleanup"
    recommendation_reason="已合入集成分支，仅需清理"
  elif [ "$merged" = "patch" ]; then
    recommended_strategy="review"
    recommendation_reason="内容疑似已合入（patch 等价），需人工确认后清理"
  elif [ "$git_operation" != "none" ]; then
    recommended_strategy="blocked"
    recommendation_reason="存在进行中的 Git 操作：${git_operation}"
  elif [ "$pending_squash" = "yes" ]; then
    recommended_strategy="blocked"
    recommendation_reason="存在未完成的 Squash，请重跑 --squash 完成"
  elif [ "$wt_clean" = "no" ]; then
    recommended_strategy="blocked"
    recommendation_reason="任务 worktree 有未提交改动"
  elif [ "$main_clean" = "no" ]; then
    recommended_strategy="blocked"
    recommendation_reason="主工作区有未提交改动"
  elif [ "$behind" = "0" ] && [ "$ff" = "yes" ]; then
    recommended_strategy="ff"
    recommendation_reason="分支基于当前集成分支，可直接 Fast-forward"
  elif [ "$rewrite_allowed" = "yes" ]; then
    recommended_strategy="rebase"
    recommendation_reason="私有分支落后集成分支，Rebase + Fast-forward"
  else
    recommended_strategy="review"
    recommendation_reason="历史改写权限受限或未知（shared=${shared}, ledger=${ledger_restricted}），需确认后选择 Squash 或 Merge"
  fi
}

print_check() {
  printf 'branch: %s\n' "$branch"
  printf 'target: %s\n' "$target_branch"
  printf 'worktree: %s\n' "$wt_path"
  printf 'base: %s\n' "${base:-unknown}"
  printf 'ahead: %s\n' "$ahead"
  printf 'behind: %s\n' "$behind"
  printf 'ff: %s\n' "$ff"
  printf 'merged: %s\n' "$merged"
  printf 'pushed: %s\n' "$pushed"
  printf 'shared: %s\n' "$shared"
  printf 'shared_reason: %s\n' "$shared_reason"
  printf 'worktree_clean: %s\n' "$wt_clean"
  printf 'main_clean: %s\n' "$main_clean"
  printf 'pending_squash: %s\n' "$pending_squash"
  printf 'git_operation: %s\n' "$git_operation"
  printf 'git_operation_path: %s\n' "$git_operation_path"
  printf 'ledger_restricted: %s\n' "$ledger_restricted"
  printf 'rewrite_allowed: %s\n' "$rewrite_allowed"
  printf 'conflict_risk: %s\n' "$conflict_risk"
  printf 'recommended_strategy: %s\n' "$recommended_strategy"
  printf 'recommendation_reason: %s\n' "$recommendation_reason"
}

report_conflict() {
  local op="$1" dir="$2" resume="$3" conflicts="" file=""
  while IFS= read -r file; do
    [ -n "$file" ] || continue
    conflicts="${conflicts:+$conflicts, }$file"
  done < <(git -C "$dir" diff --name-only --diff-filter=U 2>/dev/null || true)
  printf '✗ %s 冲突，已保留现场：%s\n' "$op" "$dir" >&2
  [ -n "$conflicts" ] && printf '  conflict_files: %s\n' "$conflicts" >&2
  printf '  resume: %s\n' "$resume" >&2
  printf 'operation: %s\n' "$op"
  printf 'worktree: %s\n' "$dir"
  printf 'conflict_files: %s\n' "${conflicts:-none}"
  printf 'resume: %s\n' "$resume"
  exit 1
}

squash_message() {
  if [ -n "$message" ]; then
    return 0
  fi
  local subjects
  subjects="$(git -C "$main_root" log --format='- %s' "${target_branch}..${branch}" 2>/dev/null | head -20 || true)"
  if [ -n "$subjects" ]; then
    message="squash: ${branch}"$'\n\n'"${subjects}"
  else
    message="squash: ${branch}"
  fi
}

assert_target_unchanged() {
  [ -n "${target_head:-}" ] || return 0
  local current
  current="$(git -C "$main_root" rev-parse HEAD 2>/dev/null || true)"
  [ "$current" = "$target_head" ] || fail "集成分支 HEAD 在执行期间发生变化，请重跑 --check"
}

run_cleanup() {
  local cleanup_ok=1 branch_flag="-d"
  if [ "${integrated_via_squash:-0}" = "1" ]; then
    branch_flag="-D"
  elif ! git -C "$main_root" merge-base --is-ancestor "$branch" "$target_branch" 2>/dev/null; then
    warn "无法确认 ${branch} 已合入 ${target_branch}，跳过自动清理"
    echo "  手动核对后执行：git -C \"${main_root}\" worktree remove \"${wt_path}\" && git -C \"${main_root}\" branch -d \"${branch}\""
    return 0
  fi

  if [ "$wt_path" != "none" ]; then
    if git -C "$main_root" worktree remove "$wt_path" 2>/dev/null; then
      echo "✓ 移除 worktree：${wt_path}"
    elif [ -z "$(git -C "$wt_path" status --porcelain 2>/dev/null || true)" ]; then
      if git -C "$main_root" worktree remove --force "$wt_path" 2>/dev/null; then
        echo "✓ 移除 worktree（仅清理 ignored 文件）：${wt_path}"
      else
        warn "worktree 移除失败（可能被锁定）：${wt_path}"
        cleanup_ok=0
      fi
    else
      warn "worktree 有未提交改动，已保留：${wt_path}"
      cleanup_ok=0
    fi
    if [ -d "$wt_path" ]; then
      warn "目录仍存在：${wt_path}；请确认后手动删除"
      cleanup_ok=0
    fi
  fi

  if [ "$cleanup_ok" = "1" ]; then
    if git -C "$main_root" branch "$branch_flag" "$branch" >/dev/null 2>&1; then
      echo "✓ 删除本地分支：${branch}"
    else
      warn "分支删除失败，已保留：${branch}"
    fi
    git -C "$main_root" worktree prune >/dev/null 2>&1 || true
    if [ "$wt_path" != "none" ] && git -C "$main_root" worktree list --porcelain | sed -n 's/^worktree //p' | grep -Fxq "$wt_path"; then
      warn "worktree 仍在列表中：${wt_path}"
    fi
    if [ -n "$(git -C "$main_root" branch --list "$branch")" ]; then
      warn "分支仍存在：${branch}"
    fi
    echo "下一步：cd ${main_root}"
  else
    warn "清理未完成，手动执行：git -C \"${main_root}\" worktree remove \"${wt_path}\" && git -C \"${main_root}\" branch -d \"${branch}\""
  fi
}

if [ "$mode" = "check" ]; then
  collect_facts
  print_check
  exit 0
fi

check_wt="$(task_worktree)"
if [ -n "$check_wt" ]; then
  case "$PWD" in
    "$check_wt" | "$check_wt"/*)
      printf '✗ 请在主工作区运行合并：cd "%s" 后重跑\n' "$main_root" >&2
      echo "  worktree 内合并会留下空壳目录" >&2
      exit 1
      ;;
  esac
fi

lock_dir="$main_common_dir/merge.lock"
if ! mkdir "$lock_dir" 2>/dev/null; then
  printf '✗ 另一会话正在合并：%s\n' "$lock_dir" >&2
  printf '  稍后重试；确认无进程后 rmdir "%s"\n' "$lock_dir" >&2
  exit 1
fi
trap 'rmdir "$lock_dir" 2>/dev/null || true' EXIT INT TERM

collect_facts

if [ "$pending_squash" = "yes" ]; then
  [ "$mode" = "squash" ] || fail "主工作区存在未完成的 Squash；请重跑 merge.sh ${branch} --squash 完成或人工清理现场"
  if [ -n "$(git -C "$main_root" diff --name-only --diff-filter=U 2>/dev/null || true)" ]; then
    report_conflict "Squash" "$main_root" "解决冲突并 git add 后重跑 merge.sh ${branch} --squash"
  fi
  target_head="$(git -C "$main_root" rev-parse HEAD)"
  squash_message
  git -C "$main_root" commit -m "$message" >/dev/null || fail "Squash 提交失败（暂存区无改动）"
  integrated_via_squash=1
  head_sha="$(git -C "$main_root" rev-parse --short HEAD)"
  parent_sha="$(git -C "$main_root" rev-parse --short 'HEAD^' 2>/dev/null || echo '-')"
  echo "✓ 集成成功：${branch} → ${target_branch}（--squash）"
  echo "  HEAD=${head_sha} parent=${parent_sha}"
  if [ "$keep_worktree" = "1" ]; then
    echo "已保留 worktree 与分支：${wt_path}（--keep-worktree）"
  else
    run_cleanup
  fi
  exit 0
fi

[ "$git_operation" = "none" ] || fail "存在进行中的 Git 操作：${git_operation}（${git_operation_path}）"

if [ "$merged" = "yes" ]; then
  echo "已合入 ${target_branch}，跳过集成，执行清理"
  [ "$wt_clean" != "no" ] || fail "worktree 有未提交改动，保留现场：${wt_path}"
  if [ "$keep_worktree" = "1" ]; then
    echo "已保留 worktree 与分支：${wt_path}（--keep-worktree）"
  else
    run_cleanup
  fi
  exit 0
fi
[ "$merged" = "no" ] || fail "内容疑似已合入（patch 等价），需人工确认后再清理"

[ "$wt_clean" != "no" ] || {
  echo "✗ worktree 不干净，先提交或清理：${wt_path}" >&2
  git -C "$wt_path" status --porcelain | sed 's/^/  /' >&2
  echo "  保护现场，停止集成" >&2
  exit 1
}
[ "$main_clean" = "yes" ] || {
  echo "✗ 主工作区不干净，停止集成" >&2
  git -C "$main_root" status --porcelain | sed 's/^/  /' >&2
  echo "  先提交或迁到 worktree 后重跑" >&2
  exit 1
}

upstream="$(git -C "$main_root" rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null || true)"
if [ -n "$upstream" ]; then
  echo "拉取 ${target_branch} ← ${upstream}"
  if ! git -C "$main_root" pull --ff-only; then
    fail "拉取 ${target_branch} 失败（分叉或网络），先手动 git pull --ff-only"
  fi
else
  echo "未配置远端上游，跳过拉取"
fi

collect_facts
[ "$git_operation" = "none" ] || fail "存在进行中的 Git 操作：${git_operation}（${git_operation_path}）"
[ "$pending_squash" = "no" ] || fail "主工作区存在未完成的 Squash；请重跑 merge.sh ${branch} --squash"
if [ "$merged" = "yes" ]; then
  echo "集成分支已包含该分支，跳过集成，执行清理"
  if [ "$keep_worktree" = "1" ]; then
    echo "已保留 worktree 与分支：${wt_path}（--keep-worktree）"
  else
    run_cleanup
  fi
  exit 0
fi
[ "$merged" = "no" ] || fail "内容疑似已合入（patch 等价），需人工确认后再清理"
[ "$wt_clean" != "no" ] || fail "任务 worktree 有未提交改动，保护现场：${wt_path}"
[ "$main_clean" = "yes" ] || fail "主工作区有未提交改动，保护现场"

target_head="$(git -C "$main_root" rev-parse HEAD)"

case "$mode" in
  ff)
    [ "$ff" = "yes" ] || fail "不能快进：${target_branch} 不是 ${branch} 的祖先（落后 ${behind} 个提交）；改用 --rebase 或 --merge"
    assert_target_unchanged
    echo "集成 ${branch} → ${target_branch}（--ff）"
    git -C "$main_root" merge --ff-only "$branch" || fail "快进失败：集成分支已移动，请重跑 --check"
    ;;
  rebase)
    [ "$wt_path" != "none" ] || fail "分支没有关联 worktree，无法 Rebase：${branch}"
    if [ "$rewrite_allowed" != "yes" ] && [ "$allow_rewrite" != "1" ]; then
      fail "历史改写受限或未知（shared=${shared}, ledger_restricted=${ledger_restricted}）；确认后加 --allow-rewrite 或改用 --squash/--merge"
    fi
    assert_target_unchanged
    echo "集成 ${branch} → ${target_branch}（--rebase）"
    if ! git -C "$wt_path" rebase "$target_branch"; then
      report_conflict "Rebase" "$wt_path" "解决后执行：git -C \"${wt_path}\" rebase --continue，然后重跑 merge.sh ${branch} --ff"
    fi
    assert_target_unchanged
    git -C "$main_root" merge --ff-only "$branch" || fail "Rebase 成功但 Fast-forward 失败：集成分支已移动"
    ;;
  squash)
    if [ "$ledger_restricted" != "no" ] && [ "$allow_rewrite" != "1" ]; then
      fail "哈希台账限制未知或开启（ledger_restricted=${ledger_restricted}）；确认后加 --allow-rewrite 或改用 --merge"
    fi
    assert_target_unchanged
    echo "集成 ${branch} → ${target_branch}（--squash）"
    if ! git -C "$main_root" merge --squash "$branch"; then
      report_conflict "Squash" "$main_root" "解决冲突并 git add 后重跑 merge.sh ${branch} --squash"
    fi
    squash_message
    assert_target_unchanged
    git -C "$main_root" commit -m "$message" >/dev/null || fail "Squash 提交失败（工作区可能无改动）"
    integrated_via_squash=1
    ;;
  merge)
    [ "$wt_path" != "none" ] || fail "分支没有关联 worktree，无法执行 Merge：${branch}"
    assert_target_unchanged
    echo "集成 ${branch} → ${target_branch}（--merge）"
    if ! git -C "$wt_path" merge "$target_branch" -m "merge: 合入 ${target_branch}"; then
      report_conflict "Merge" "$wt_path" "解决后执行：git -C \"${wt_path}\" merge --continue，然后重跑 merge.sh ${branch} --ff"
    fi
    assert_target_unchanged
    git -C "$main_root" merge --ff-only "$branch" || fail "Merge 完成但 Fast-forward 失败：集成分支已移动"
    ;;
esac

head_sha="$(git -C "$main_root" rev-parse --short HEAD)"
parent_sha="$(git -C "$main_root" rev-parse --short 'HEAD^' 2>/dev/null || echo '-')"
echo "✓ 集成成功：${branch} → ${target_branch}（--${mode}）"
echo "  HEAD=${head_sha} parent=${parent_sha}"

if [ "$keep_worktree" = "1" ]; then
  echo "已保留 worktree 与分支：${wt_path}（--keep-worktree）"
  exit 0
fi

run_cleanup

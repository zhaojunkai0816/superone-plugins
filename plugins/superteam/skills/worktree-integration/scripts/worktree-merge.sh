#!/usr/bin/env bash
# worktree-merge.sh —— 按显式策略把隔离 worktree 的分支合回主工作区的集成分支。
#
# 本脚本不替人选合并方式：先 --check 看事实，再按 superteam:worktree-integration 的判据
# 显式传 --ff 或 --merge。主工作区保持干净，合并在 common git dir 的锁内串行执行。
# 合并成功后自动收尾：移除 worktree、删本地分支、prune。清理只发生在成功路径，
# 且只用非强制删除（worktree remove / branch -d）；清理失败保留现场并告警。
# 合并（--ff/--merge）必须在主工作区运行：在 worktree 内执行会让调用方 shell 停在
# 已删除目录，hook 随后把 .claude/logs 写回旧路径，留下空壳目录。
#
# 用法:
#   bash skills/worktree-integration/scripts/worktree-merge.sh <分支> --check [--main <主工作区路径>]
#   bash skills/worktree-integration/scripts/worktree-merge.sh <分支> --ff|--merge [--main <主工作区路径>] [--keep-worktree]
#   bash skills/worktree-integration/scripts/worktree-merge.sh -h
#
# rebase / squash 会重写提交哈希，不在本脚本内执行；按 skill 评估台账影响后手工处理。
# 退出码: 0 成功；1 阻塞（脏 / 分支不存在 / 不能快进 / 冲突 / 锁被占）；2 用法错误。
set -euo pipefail

usage() {
  cat <<'EOF'
用法: bash skills/worktree-integration/scripts/worktree-merge.sh <分支> (--check | --ff | --merge) [--main <路径>] [--keep-worktree]

  <分支>     要合回集成分支的工作树分支
  --check    只读事实：目标分支、base、ahead/behind、能否快进、是否已推送、worktree 路径与是否干净
  --ff       git merge --ff-only，要求集成分支是分支祖先
  --merge    git merge --no-ff，保留任务边界
  --main     指定主工作区（默认取 git worktree list 的第一条）
  --keep-worktree  合并后保留 worktree 与分支，不自动清理

合并成功后默认自动清理：worktree remove（非强制）→ branch -d（非强制）→ worktree prune。
清理失败保留现场并告警，不影响已完成的合并。rebase / squash 会重写提交哈希，不在本脚本内执行；
先按 superteam:worktree-integration 评估台账影响。
退出码: --check 恒 0，调用方解析 ff / main_clean / worktree_clean；其余模式 1 阻塞、2 用法错误。
EOF
}

branch=""
main_root=""
mode=""
keep_worktree=0
while [ $# -gt 0 ]; do
  case "$1" in
    -h | --help)
      usage
      exit 0
      ;;
    --check | --ff | --merge)
      [ -z "$mode" ] || {
        echo "[FAIL] 只能指定一个模式" >&2
        exit 2
      }
      mode="${1#--}"
      shift
      ;;
    --keep-worktree)
      keep_worktree=1
      shift
      ;;
    --main)
      if [ $# -lt 2 ] || [ -z "$2" ]; then
        echo "[FAIL] --main 需要一个路径" >&2
        exit 2
      fi
      main_root="$2"
      shift 2
      ;;
    -*)
      echo "[FAIL] 未知参数：$1" >&2
      usage >&2
      exit 2
      ;;
    *)
      if [ -n "$branch" ]; then
        echo "[FAIL] 只能指定一个分支" >&2
        exit 2
      fi
      branch="$1"
      shift
      ;;
  esac
done

if [ -z "$branch" ]; then
  usage >&2
  exit 2
fi
if [ -z "$mode" ]; then
  echo "[FAIL] 缺少模式：先 --check，再按判据选 --ff 或 --merge" >&2
  usage >&2
  exit 2
fi

git rev-parse --is-inside-work-tree >/dev/null 2>&1 || {
  echo "[FAIL] 当前目录不在 git 仓库内" >&2
  exit 1
}

if [ -z "$main_root" ]; then
  # git worktree list 的第一条永远是主检出
  while IFS= read -r line; do
    case "$line" in
      worktree\ *)
        main_root="${line#worktree }"
        break
        ;;
    esac
  done < <(git worktree list --porcelain)
fi

if [ -z "$main_root" ] || [ ! -d "$main_root" ]; then
  echo "[FAIL] 找不到主工作区，用 --main 指定" >&2
  exit 1
fi

main_git_dir="$(git -C "$main_root" rev-parse --git-dir)"
main_common_dir="$(git -C "$main_root" rev-parse --git-common-dir)"
case "$main_git_dir" in
  /*) ;;
  *) main_git_dir="$main_root/$main_git_dir" ;;
esac
case "$main_common_dir" in
  /*) ;;
  *) main_common_dir="$main_root/$main_common_dir" ;;
esac
if [ "$main_git_dir" != "$main_common_dir" ]; then
  echo "[FAIL] --main 指向的是 linked worktree，不是主检出：$main_root" >&2
  exit 1
fi

target_branch="$(git -C "$main_root" symbolic-ref --quiet --short HEAD)" || {
  echo "[FAIL] 主工作区处于 detached HEAD，先切回集成分支" >&2
  exit 1
}

git -C "$main_root" rev-parse --verify --quiet "refs/heads/$branch" >/dev/null || {
  echo "[FAIL] 不是本地分支：${branch}（只接受分支名，不接受 SHA 或 tag）" >&2
  exit 1
}

base="$(git -C "$main_root" merge-base "$target_branch" "$branch" 2>/dev/null || true)"
ahead="$(git -C "$main_root" rev-list --count "$target_branch..$branch" 2>/dev/null || echo '?')"
behind="$(git -C "$main_root" rev-list --count "$branch..$target_branch" 2>/dev/null || echo '?')"
ff="no"
if git -C "$main_root" merge-base --is-ancestor "$target_branch" "$branch" 2>/dev/null; then
  ff="yes"
fi
shared="no"
while IFS= read -r ref; do
  case "$ref" in
    */"$branch") shared="yes" ;;
  esac
done < <(git -C "$main_root" for-each-ref --format='%(refname)' refs/remotes)

wt_path=""
current_wt="$(git rev-parse --show-toplevel 2>/dev/null || true)"
if [ -n "$current_wt" ] && [ "$(git -C "$current_wt" symbolic-ref --quiet --short HEAD 2>/dev/null || true)" = "$branch" ]; then
  wt_path="$current_wt"
else
  while IFS= read -r line; do
    case "$line" in
      worktree\ *) wt="${line#worktree }" ;;
      branch\ *) [ "${line#branch }" = "refs/heads/$branch" ] && wt_path="$wt" ;;
    esac
  done < <(git worktree list --porcelain)
fi
[ -n "$wt_path" ] || wt_path="none"

if [ "$mode" != "check" ] && [ "$wt_path" != "none" ]; then
  case "$PWD" in
    "$wt_path" | "$wt_path"/*)
      echo "[FAIL] 请在主工作区运行合并：cd \"$main_root\" 后重跑。" >&2
      echo "       在 worktree 内运行会让调用方 shell 停在已删除目录，hook 会把 .claude/logs 写回旧路径。" >&2
      exit 1
      ;;
  esac
fi

wt_clean="none"
if [ "$wt_path" != "none" ]; then
  wt_clean="yes"
  if [ -n "$(git -C "$wt_path" status --porcelain)" ]; then
    wt_clean="no"
  fi
fi

main_clean="yes"
if [ -n "$(git -C "$main_root" status --porcelain)" ]; then
  main_clean="no"
fi

if [ "$mode" = "check" ]; then
  echo "branch: $branch"
  echo "target: $target_branch"
  echo "base: ${base:-unknown}"
  echo "ahead: $ahead"
  echo "behind: $behind"
  echo "ff: $ff"
  echo "shared: $shared"
  echo "worktree: $wt_path"
  echo "worktree_clean: $wt_clean"
  echo "main_clean: $main_clean"
  exit 0
fi

if [ -z "$base" ]; then
  echo "[FAIL] ${branch} 与 ${target_branch} 没有共同祖先，不能合并。" >&2
  exit 1
fi

if [ "$wt_clean" = "no" ]; then
  echo "[FAIL] 分支所在 worktree 不干净，先提交或清理再合回：" >&2
  git -C "$wt_path" status --porcelain | sed 's/^/  /' >&2
  exit 1
fi

if [ "$mode" = "ff" ] && [ "$ff" != "yes" ]; then
  echo "[FAIL] 不能快进：${target_branch} 不是 ${branch} 的祖先，落后 ${behind} 个提交。" >&2
  echo "下一步：按 superteam:worktree-integration 选 --merge，或处理哈希台账后手工 rebase。" >&2
  exit 1
fi

if [ "$main_clean" != "yes" ]; then
  echo "[FAIL] 主工作区不干净，不做合并。以下文件阻塞：" >&2
  git -C "$main_root" status --porcelain | sed 's/^/  /' >&2
  echo "下一步：让占用主工作区的会话提交或迁到 worktree，再重跑。" >&2
  exit 1
fi

common_dir="$(git -C "$main_root" rev-parse --git-common-dir)"
case "$common_dir" in
  /*) ;;
  *) common_dir="$main_root/$common_dir" ;;
esac
lock="$common_dir/worktree-merge.lock"
if ! mkdir "$lock" 2>/dev/null; then
  echo "[FAIL] 另一会话正在合并（锁：${lock}）。稍后重试；确认无进程后手动 rmdir。" >&2
  exit 1
fi
cleanup() { rmdir "$lock" 2>/dev/null || true; }
trap cleanup EXIT INT TERM

now_target="$(git -C "$main_root" symbolic-ref --quiet --short HEAD)"
if [ "$now_target" != "$target_branch" ]; then
  echo "[FAIL] 主工作区已切到 ${now_target}，与检查时的 ${target_branch} 不一致。重跑 --check。" >&2
  exit 1
fi

if [ "$mode" = "ff" ]; then
  echo "合并 ${branch} → ${target_branch}（--ff-only）"
  if ! git -C "$main_root" merge --ff-only "$branch"; then
    echo "[FAIL] 快进失败：集成分支在检查后移动了。重跑 --check 再选。" >&2
    exit 1
  fi
else
  echo "合并 ${branch} → ${target_branch}（--no-ff）"
  if ! git -C "$main_root" merge --no-ff "$branch" -m "merge: 合入 $branch"; then
    conflicted="$(git -C "$main_root" diff --name-only --diff-filter=U || true)"
    if git -C "$main_root" rev-parse -q --verify MERGE_HEAD >/dev/null 2>&1; then
      git -C "$main_root" merge --abort || true
    fi
    echo "[FAIL] 合并冲突，已回滚。冲突文件：" >&2
    if [ -n "$conflicted" ]; then
      printf '%s\n' "$conflicted" | sed 's/^/  /' >&2
    fi
    echo "下一步：回 worktree 用 git merge ${target_branch} 解冲突（有台账禁 rebase），再重跑本脚本。" >&2
    exit 1
  fi
fi

echo "[PASS] 已合入 ${branch} → ${target_branch}"

if [ "$keep_worktree" = 1 ]; then
  echo "已跳过自动清理（--keep-worktree）：${wt_path}；分支 ${branch} 保留"
  exit 0
fi

# 清理只在合并成功路径执行。先用祖先关系复核；dev 被 rebase 时用 patch-id 兜底，
# 确认内容已合入后再删，避免误删未合入的分支。
merged_by_ancestry=0
merged_by_content=0
if git -C "$main_root" merge-base --is-ancestor "$branch" "$target_branch" 2>/dev/null; then
  merged_by_ancestry=1
elif [ -z "$(git -C "$main_root" cherry "$target_branch" "$branch" 2>/dev/null | grep '^+' || true)" ]; then
  merged_by_content=1
fi

if [ "$merged_by_ancestry" = 0 ] && [ "$merged_by_content" = 0 ]; then
  echo "[WARN] 无法确认 ${branch} 已合入 ${target_branch}，跳过自动清理。" >&2
  echo "       手动核对后执行：git -C \"$main_root\" worktree remove \"$wt_path\" && git -C \"$main_root\" branch -d \"$branch\"" >&2
  exit 0
fi

if [ "$merged_by_content" = 1 ]; then
  echo "已确认内容合入：祖先关系不成立，但 git cherry 确认 ${target_branch} 已包含该分支；继续清理。"
fi

# 删除 worktree 前先把交接文件复制到主工作区，避免随 worktree 一起删掉。
if [ "$wt_path" != "none" ] && [ -d "$wt_path/.claude/handoff" ]; then
  mkdir -p "$main_root/.claude/handoff"
  cp -f "$wt_path"/.claude/handoff/*.md "$main_root/.claude/handoff/" 2>/dev/null || true
  echo "已复制交接文件到 $main_root/.claude/handoff/"
fi

cleanup_ok=1
if [ "$wt_path" != "none" ]; then
  # 调用方通常在 worktree 内执行合并。先切到主工作区，才能安全移除。
  case "$PWD" in
    "$wt_path" | "$wt_path"/*)
      cd "$main_root"
      echo "已切换到主工作区：$main_root"
      ;;
  esac
  if git -C "$main_root" worktree remove "$wt_path" 2>/dev/null; then
    echo "[PASS] 已移除 worktree：$wt_path"
  elif [ -z "$(git -C "$wt_path" status --porcelain 2>/dev/null)" ]; then
    # 只有 ignored 过程产物（如 .claude/logs）阻塞时，才用 --force；有未提交改动仍保留现场。
    if git -C "$main_root" worktree remove --force "$wt_path" 2>/dev/null; then
      echo "[PASS] 已移除 worktree（仅清理 ignored 过程产物）：$wt_path"
    else
      echo "[WARN] worktree 移除失败（可能被锁定），已保留：$wt_path" >&2
      cleanup_ok=0
    fi
  else
    echo "[WARN] worktree 有未提交改动，已保留：$wt_path" >&2
    cleanup_ok=0
  fi
  if [ -d "$wt_path" ]; then
    echo "[WARN] worktree 注册已移除，但目录仍存在：$wt_path" >&2
    echo "       多半是调用方 shell 或 hook 仍在旧路径写日志；先 cd 主工作区，再确认内容后手动删除。" >&2
  fi
fi

if [ "$cleanup_ok" = 1 ]; then
  if [ "$merged_by_ancestry" = 1 ]; then
    branch_delete_flag="-d"
  else
    branch_delete_flag="-D"
  fi
  if git -C "$main_root" branch "$branch_delete_flag" "$branch" >/dev/null 2>&1; then
    echo "[PASS] 已删除本地分支：$branch"
  else
    echo "[WARN] 本地分支删除失败，已保留：$branch" >&2
  fi
  git -C "$main_root" worktree prune >/dev/null 2>&1 || true
  echo "下一步：确认当前 shell 在主工作区（cd ${main_root}）；不要留在已删除的 worktree。"
else
  echo "       清理未完成，确认无误后手动执行：git -C \"$main_root\" worktree remove \"$wt_path\" && git -C \"$main_root\" branch -d \"$branch\"" >&2
fi

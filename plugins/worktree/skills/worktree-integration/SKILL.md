---
name: worktree-integration
description: "合并或清理 worktree 分支、解决 git 合并或 rebase 冲突、同步集成分支、修复多会话导致的 git 历史混乱时加载。worktree 生命周期与冲突解决协议。"
user-invocable: false
---

# Worktree 集成协议

通用协议，不绑定仓库。集成分支、检查命令、远端策略运行时发现或问用户，不臆造。

## 建树与同步

- 一任务一分支一 worktree，从集成分支最新提交派生，base SHA 记在任务卡或分支说明。
- 建树后跑项目补齐脚本（本仓 `bash scripts/worktree-setup.sh`），缺依赖提交门会挂。
- 不写 baseline 提交；分支点就是基线，需要标记用 tag 或 note。
- 私有、未推送分支可 rebase 集成分支；有按哈希记录的溯源台账时改用 merge，避免提交哈希漂移。已推送、共享分支不 rebase，需要同步时 merge 一次并写明原因。
- 按分支名合并，禁按 SHA 合并。

## 合回

- 合回目标是项目的集成分支；默认分支（master / main）不作为合回目标，禁止自动合并，只在用户明确要求时合。集成分支不明确时问用户，不猜。
- 合回前同步到集成分支最新，跑项目检查：类型、测试、lint、构建、清单。
- 按分支状态选方式，不写死：
  - 分支基于当前集成分支：fast-forward，无节点，哈希不变。
  - 落后、需要任务边界或分支已共享：`--no-ff`，原提交哈希不变，新增一个节点。
  - 项目无哈希台账且分支私有：可 rebase 后 fast-forward，无节点，哈希重写。
  - 多提交合成一个：squash，哈希重写；有台账先确认可对账。
- 台账按哈希记录时，rebase / squash 前必须确认能对账，否则只用 fast-forward 或 merge。
- 集成分支串行合入，同一时间只有一个合并者；有合并入口走入口（本 skill 自带 `scripts/worktree-merge.sh`，先 `--check` 再选 `--ff` 或 `--merge`），锁在入口内。
- 合并脚本从主工作区运行：先 `cd <主工作区>` 再执行 `--ff` 或 `--merge`。不要在 worktree 内跑；删除后调用方 shell 停在旧目录时，hook 会把 `.claude/logs` 写回旧路径，留下空壳目录。
- 合并成功后入口自动收尾：先把 worktree 的 `.claude/handoff/*.md` 复制到主工作区，再移除 worktree、删本地分支、`worktree prune`。已合入判断先看祖先，集成分支被 rebase 时用 `git cherry` 按 patch-id 兜底；`worktree remove` 只在仅有 ignored 过程产物时用 `--force`，有未提交改动保留现场。需要保留现场时加 `--keep-worktree`。
- 扁平集成：任务直接合集成分支一次；不让 reviewer、verifier、coordinator 各建一条链、每层 merge。
- 台账规则作用于集成分支与主检出；单元、交付分支的内部分支策略按项目流程，不在此限。

## 冲突

1. 看状态：`git status`、冲突文件、两边提交历史。
2. 找主源：读两边的 commit message、PR、issue，确认改动意图。
3. 逐块解：能兼容就两边保留；不能兼容按合并目标选一边，写明取舍；不自造新行为。
4. 跑检查：项目自己的类型、测试、lint、构建全绿。
5. 完成提交：rebase 则继续到所有提交重放完。

- 有哈希台账时，冲突在 worktree 内 `git merge <集成分支>` 解决，禁 rebase；解完回主工作区用 `--ff` 或 `--merge`。
- 不按 `--ours` / `--theirs` 站队，不删块了事；版本文件按 name 取高版本，锁文件重新生成。
- 该发生的合并不 `--abort`；不该发生的操作在开始前决定。

## 收尾

- 清理由合并入口自动完成（`worktree remove` → `branch -d` → `worktree prune`）；手工合并时才按此步骤收尾。
- 合并后若仍见 `.claude/worktrees/<name>`，先确认调用方 shell 已 `cd` 主工作区；只有 `.claude/logs` 时手动删除空壳，有其他文件保留现场。
- 合不了在 `.claude/todo/<日期>-merge-pending.md` 记一行，开工先扫；挂 merge-pending 的 worktree 先保留。
- 定期审计：`git worktree list`、`git branch --merged`、长期未合分支、baseline 类噪音提交。
- 集成分支禁止 `pull --rebase`、rebase、squash；同步远端用 `git pull --ff-only` 或 `--no-rebase`。合并后重写集成分支会让 worktree 分支失去祖先关系，自动清理只能靠 patch-id 兜底。已装 `pull.rebase=true` 先与用户确认改 `pull.ff=only`，不静默改。

反模式：每任务写 baseline 提交、无台账理由时开发中 merge 主分支、层层集成每层 merge、按 SHA 合并、合完不删分支和 worktree。

#!/usr/bin/env node
// prune-gitkeep.mjs —— 过期 .gitkeep 清理（SessionStart / Stop 调用）。
//
// 规则：目录已有 git 可见内容时删除失效占位；空目录 / 只剩空子目录 / 只剩被忽略文件 → 保留。
// 扫描根：项目根下 docs/、requirements/、.autotest-loop/（存在才扫）。
// 零依赖（node:fs / node:path / node:child_process）；任何异常静默 exit 0（失败静默硬约束）。
import { spawnSync } from 'node:child_process'
import { lstatSync, readdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.env.CLAUDE_PROJECT_DIR || process.cwd()
const SCOPE_DIRS = ['docs', 'requirements', '.autotest-loop']
const GITKEEP = '.gitkeep'
const JUNK = new Set([GITKEEP, '.DS_Store', 'Thumbs.db'])
const MAX_BUFFER = 64 * 1024 * 1024

/** 只读 git 命令（数组参数，不经 shell）；失败返回 null。 */
function git(cwd, args) {
  try {
    const result = spawnSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      timeout: 5000,
      maxBuffer: MAX_BUFFER,
    })
    return result.error === undefined && result.status === 0 ? (result.stdout ?? '') : null
  } catch {
    return null
  }
}

/** 路径是否存在（lstat 语义，broken symlink 也算）。 */
function exists(path) {
  try {
    lstatSync(path)
    return true
  } catch {
    return false
  }
}

/** 目录是否含 git 可见内容（已跟踪 + 未忽略未跟踪，且工作区实际存在）。 */
function hasGitVisibleContent(dir) {
  if (git(dir, ['rev-parse', '--git-dir']) === null) {
    return hasPlainEntries(dir)
  }
  const output = git(dir, [
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
    '--',
    '.',
  ])
  if (output === null) {
    return false
  }
  return output
    .split('\0')
    .some((path) => path !== '' && path !== GITKEEP && exists(join(dir, path)))
}

/** 非 git 目录是否含真实条目（占位与系统垃圾除外）。 */
function hasPlainEntries(dir) {
  try {
    return readdirSync(dir).some((name) => !JUNK.has(name))
  } catch {
    return false
  }
}

/** 递归扫描过期占位并删除。 */
function walk(dir) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (entry.name !== '.git') {
        walk(join(dir, entry.name))
      }
      continue
    }
    if (entry.name === GITKEEP && hasGitVisibleContent(dir)) {
      try {
        unlinkSync(join(dir, entry.name))
      } catch {
        // 权限不足 / 并发删除：静默跳过
      }
    }
  }
}

for (const scope of SCOPE_DIRS) {
  walk(join(ROOT, scope))
}
process.exit(0)

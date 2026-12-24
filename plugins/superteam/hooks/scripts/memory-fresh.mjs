#!/usr/bin/env node
// memory-fresh.mjs —— 记忆保鲜探测（SessionStart）。
//
// 检查 MEMORY.md 链接断链、.claude/memory 孤儿条目与 frontmatter 缺失；
// 有问题每会话直注一行、修好即静默，不落任何状态文件。任何异常静默 exit 0（失败静默红线）。
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

function readPayload() {
  try {
    return JSON.parse(readFileSync(0, 'utf8') || '{}')
  } catch {
    return {}
  }
}

function projectRoot(dir) {
  if (!dir) return process.cwd()
  try {
    const r = spawnSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      timeout: 2000,
    })
    const top = String(r.stdout || '').trim()
    if (r.status === 0 && top) return top
  } catch {
    // 非 git 仓库 / git 缺失：保持 dir
  }
  return dir
}

function rootOf(payload) {
  const raw = payload.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd()
  return projectRoot(raw)
}

function memoryLinks(text) {
  const links = []
  for (const match of text.matchAll(/\]\(([^)]+\.md)\)/g)) links.push(match[1])
  return links
}

function checkMemory(root) {
  const issues = []
  const indexFile = join(root, 'MEMORY.md')
  const memDir = join(root, '.claude', 'memory')
  let index = ''
  if (existsSync(indexFile)) index = readFileSync(indexFile, 'utf8')
  const links = memoryLinks(index)
  const referenced = new Set()
  for (const link of links) {
    const target = link.startsWith('/') ? link : join(root, link)
    referenced.add(resolve(target))
    if (!existsSync(target)) issues.push(`断链 ${link}`)
  }
  if (!existsSync(memDir)) return issues
  for (const name of readdirSync(memDir)) {
    if (!name.endsWith('.md')) continue
    const file = join(memDir, name)
    if (!referenced.has(resolve(file))) issues.push(`孤儿 .claude/memory/${name}`)
    const text = readFileSync(file, 'utf8')
    const head = text.slice(0, 500)
    if (!head.startsWith('---') || !/^name:\s*\S+/m.test(head))
      issues.push(`缺 frontmatter ${name}`)
  }
  return issues
}

function main() {
  const payload = readPayload()
  const root = rootOf(payload)
  const issues = checkMemory(root)
  if (issues.length === 0) return
  const detail = issues.slice(0, 3).join('；')
  const more = issues.length > 3 ? ` 等 ${issues.length} 处` : ''
  const text = `项目记忆有 ${issues.length} 处过时：${detail}${more}。运行 /superteam:project-sync 同步。`
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text },
    }),
  )
}

try {
  main()
} catch {
  /* hook 红线：任何失败静默退出 */
}
process.exit(0)

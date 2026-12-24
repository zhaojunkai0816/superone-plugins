// memory-fresh.test.mjs —— 记忆保鲜探测测试（断链 / 孤儿 / 每会话直注 / 干净项目）。
import { test, after } from 'node:test'
import { strictEqual, ok } from 'node:assert'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const SCRIPT = new URL('../scripts/memory-fresh.mjs', import.meta.url).pathname
const roots = []
function setup() {
  const root = mkdtempSync(join(tmpdir(), 'memory-fresh-'))
  roots.push(root)
  mkdirSync(join(root, '.claude', 'memory'), { recursive: true })
  return root
}
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function run(root) {
  return spawnSync(process.execPath, [SCRIPT], {
    input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 'sid', cwd: root }),
    encoding: 'utf8',
  })
}

const front = '---\nname: a\ndescription: x\n---\n'

test('断链与孤儿注入一行提示', () => {
  const root = setup()
  writeFileSync(
    join(root, 'MEMORY.md'),
    '- [A](.claude/memory/a.md)\n- [B](.claude/memory/missing.md)\n',
  )
  writeFileSync(join(root, '.claude', 'memory', 'a.md'), front)
  writeFileSync(join(root, '.claude', 'memory', 'orphan.md'), '---\nname: orphan\n---\n')
  const r = run(root)
  strictEqual(r.status, 0)
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext
  ok(text.includes('断链'), text)
  ok(text.includes('孤儿'), text)
})

test('同项目每次运行都直注（无状态）', () => {
  const root = setup()
  writeFileSync(join(root, 'MEMORY.md'), '- [A](.claude/memory/missing.md)\n')
  const first = run(root)
  strictEqual(first.status, 0)
  ok(first.stdout.includes('断链'), first.stdout)
  const second = run(root)
  ok(second.stdout.includes('断链'), '不落状态：每次运行都提示')
})

test('干净项目静默', () => {
  const root = setup()
  writeFileSync(join(root, 'MEMORY.md'), '- [A](.claude/memory/a.md)\n')
  writeFileSync(join(root, '.claude', 'memory', 'a.md'), front)
  const r = run(root)
  strictEqual(r.status, 0)
  strictEqual(r.stdout, '')
})

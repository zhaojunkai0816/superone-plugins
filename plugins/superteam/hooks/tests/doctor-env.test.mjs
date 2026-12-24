// doctor-env.test.mjs —— 环境体检适配器：CLI JSON → additionalContext 映射与静默边界。
import { test, after } from 'node:test'
import { strictEqual, ok } from 'node:assert'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const SCRIPT = new URL('../scripts/doctor-env.mjs', import.meta.url).pathname
const dirs = []
function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'doctor-env-'))
  dirs.push(dir)
  return dir
}
after(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

/** 写一个输出固定 JSON 的 insight stub，返回其路径。 */
function stub(payload) {
  const dir = setup()
  const file = join(dir, 'insight-stub.sh')
  writeFileSync(file, `#!/bin/sh\ncat <<'EOF'\n${payload}\nEOF\n`)
  chmodSync(file, 0o755)
  return file
}

function run(bin, extraEnv = {}, cwd = dirs[0]) {
  return spawnSync(process.execPath, [SCRIPT], {
    input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 'sid', cwd }),
    encoding: 'utf8',
    env: {
      ...process.env,
      NEXUSOPS_INSIGHT_BIN: bin,
      CLAUDE_PROJECT_DIR: cwd,
      ...extraEnv,
    },
  })
}

const payload = (checks) => JSON.stringify({ area: 'env', ok: false, checks })

test('missing 项映射成一行 additionalContext', () => {
  const bin = stub(
    payload([
      { id: 'bin-git', status: 'ok', message: 'git 可用' },
      { id: 'gitignore-.mcp.json', status: 'missing', message: '.gitignore 未覆盖 .mcp.json' },
      { id: 'project-example', status: 'missing', message: '缺 project.example.yaml 模板' },
    ]),
  )
  const r = run(bin)
  strictEqual(r.status, 0)
  const out = JSON.parse(r.stdout).hookSpecificOutput
  strictEqual(out.hookEventName, 'SessionStart')
  ok(out.additionalContext.includes('2 个环境问题'), out.additionalContext)
  ok(out.additionalContext.includes('.gitignore 未覆盖 .mcp.json'), out.additionalContext)
  ok(out.additionalContext.includes('缺 project.example.yaml 模板'), out.additionalContext)
})

test('全绿静默', () => {
  const bin = stub(payload([{ id: 'bin-git', status: 'ok', message: 'git 可用' }]))
  const r = run(bin)
  strictEqual(r.status, 0)
  strictEqual(r.stdout, '')
})

test('超过 5 项折叠为总数', () => {
  const checks = Array.from({ length: 7 }, (_, index) => ({
    id: `c${index}`,
    status: 'missing',
    message: `问题 ${index}`,
  }))
  const r = run(stub(payload(checks)))
  strictEqual(r.status, 0)
  ok(JSON.parse(r.stdout).hookSpecificOutput.additionalContext.includes('…共 7 项'))
})

test('CLI 不可用 / 输出不可解析：每次会话直注提示', () => {
  const proj1 = setup()
  const broken = run(stub('not-json'), {}, proj1)
  strictEqual(broken.status, 0)
  ok(broken.stdout.includes('环境体检未执行'), broken.stdout)

  const second = run(stub('not-json'), {}, proj1)
  strictEqual(second.status, 0)
  ok(second.stdout.includes('环境体检未执行'), second.stdout)

  const proj2 = setup()
  const missing = run(join(proj2, 'no-such-insight'), {}, proj2)
  strictEqual(missing.status, 0)
  ok(missing.stdout.includes('环境体检未执行'), missing.stdout)
})

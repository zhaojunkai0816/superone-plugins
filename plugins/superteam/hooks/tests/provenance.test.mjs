// provenance.test.mjs —— 署名兜底注入（宿主优先 / 配置映射 / 幂等 / 人工提交不注入）。
import { test, after } from 'node:test'
import { strictEqual, match } from 'node:assert'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const SCRIPT = new URL('../../assets/scripts/provenance.mjs', import.meta.url).pathname
const roots = []
const SESSION_ENVS = ['CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'CURSOR_TRACE_ID']

function setup(content, config) {
  const root = mkdtempSync(join(tmpdir(), 'provenance-'))
  roots.push(root)
  const file = join(root, 'COMMIT_EDITMSG')
  writeFileSync(file, content)
  const bin = join(root, 'fake-cli.sh')
  writeFileSync(bin, `#!/usr/bin/env bash\ncat <<'JSON'\n${JSON.stringify(config)}\nJSON\n`, {
    mode: 0o755,
  })
  return { file, bin }
}
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function run(file, bin, extra = {}, unset = []) {
  const env = { ...process.env, NEXUSOPS_RULES_BIN: bin, ...extra }
  for (const key of unset) delete env[key]
  return spawnSync(process.execPath, [SCRIPT, 'append', '--message-file', file], {
    encoding: 'utf8',
    env,
  })
}

const config = (signatures) => ({
  enabled: true,
  tool_env_map: { 'claude-code': 'CLAUDE_CODE_SESSION_ID' },
  tool_signature_map: signatures,
})
const CLAUDE = 'Claude Code <noreply@anthropic.com>'

test('无宿主署名时按配置兜底注入且幂等', () => {
  const { file, bin } = setup('feat: demo\n', config({ 'claude-code': CLAUDE }))
  run(file, bin, { CLAUDE_CODE_SESSION_ID: 'sid' })
  const first = readFileSync(file, 'utf8')
  match(first, /^Co-Authored-By: Claude Code <noreply@anthropic\.com>$/m)
  match(first, /^Provenance-Session: sid$/m)
  run(file, bin, { CLAUDE_CODE_SESSION_ID: 'sid' })
  strictEqual(readFileSync(file, 'utf8'), first)
  strictEqual(first.match(/^Co-Authored-By:/gm).length, 1)
})

test('宿主已注入其它署名时不追加', () => {
  const content = 'fix: demo\n\nCo-Authored-By: Cursor <noreply@cursor.com>\n'
  const { file, bin } = setup(content, config({ 'claude-code': CLAUDE }))
  run(file, bin, { CLAUDE_CODE_SESSION_ID: 'sid' })
  const text = readFileSync(file, 'utf8')
  strictEqual(text.match(/^Co-Authored-By:/gm).length, 1)
  strictEqual(text.includes('Claude Code'), false)
})

test('已有同一署名不重复追加', () => {
  const content = `fix: demo\n\nCo-Authored-By: ${CLAUDE}\n`
  const { file, bin } = setup(content, config({ 'claude-code': CLAUDE }))
  run(file, bin, { CLAUDE_CODE_SESSION_ID: 'sid' })
  strictEqual(readFileSync(file, 'utf8').match(/^Co-Authored-By:/gm).length, 1)
})

test('工具未配置映射时不注入', () => {
  const { file, bin } = setup('feat: demo\n', config({ cursor: 'Cursor <noreply@cursor.com>' }))
  run(file, bin, { CLAUDE_CODE_SESSION_ID: 'sid' })
  strictEqual(readFileSync(file, 'utf8').includes('Co-Authored-By:'), false)
})

test('人工提交不注入', () => {
  const content = 'chore: human\n'
  const { file, bin } = setup(content, config({ 'claude-code': CLAUDE }))
  run(file, bin, {}, SESSION_ENVS)
  strictEqual(readFileSync(file, 'utf8'), content)
})

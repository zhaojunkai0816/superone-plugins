// nexusops-host-launcher.test.mjs —— 通用 launcher 装配冒烟：预检、参数转发、doctor 提示。
// 用 stub 代替真实 nexusops-host，断言 launcher 只做解析 / 预检 / exec。
import { test, after } from 'node:test'
import { strictEqual, ok } from 'node:assert'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'

const LAUNCHER = join(dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'nexusops-host.sh')
const dirs = []

after(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

/**
 * 建带 stub 的临时目录。
 * @returns {object} 目录、stub 路径与参数文件路径。
 */
function makeStub() {
  const dir = mkdtempSync(join(tmpdir(), 'nexusops-host-launcher-'))
  dirs.push(dir)
  const argsFile = join(dir, 'args.txt')
  const stub = join(dir, 'nexusops-host-stub')
  writeFileSync(
    stub,
    [
      '#!/usr/bin/env bash',
      'if [ "${1:-}" = "--version" ]; then echo stub; exit 0; fi',
      'printf \'%s\\n\' "$@" > "$ARGS_FILE"',
      'cat >/dev/null',
      'exit 0',
      '',
    ].join('\n'),
    'utf8',
  )
  chmodSync(stub, 0o755)
  return { dir, stub, argsFile }
}

/**
 * 运行 launcher。
 * @param {string[]} args launcher 参数。
 * @param {string} stdinPayload stdin JSON。
 * @param {object} env 额外环境变量。
 * @returns {object} spawnSync 结果。
 */
function runLauncher(args, stdinPayload, env) {
  return spawnSync('bash', [LAUNCHER, ...args], {
    input: stdinPayload,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  })
}

/**
 * 读转发参数。
 * @param {string} argsFile 参数文件。
 * @returns {string[]} 参数列表。
 */
function readArgs(argsFile) {
  return readFileSync(argsFile, 'utf8').trim().split('\n')
}

test('lint：按扩展名预检后转发 stack / source / profile / mode', () => {
  const { stub, argsFile } = makeStub()
  const r = runLauncher(
    ['lint', 'java', 'java', 'java', 'profile.json', 'post'],
    JSON.stringify({ tool_input: { file_path: '/tmp/A.java' } }),
    { NEXUSOPS_HOST_BIN: stub, ARGS_FILE: argsFile },
  )
  strictEqual(r.status, 0)
  const args = readArgs(argsFile)
  ok(args.includes('lint'))
  ok(args.includes('--stack'))
  ok(args.includes('java'))
  ok(args.includes('--source'))
  ok(args.includes('--mode'))
  ok(args.includes('post'))
  ok(
    args.some((arg) => arg.endsWith('hooks/profile.json')),
    args.join(' '),
  )
})

test('lint：非本栈扩展名直接退出，不调用 host', () => {
  const { stub, argsFile } = makeStub()
  const r = runLauncher(
    ['lint', 'java', 'java', 'java', 'profile.json', 'post'],
    JSON.stringify({ tool_input: { file_path: '/tmp/a.ts' } }),
    { NEXUSOPS_HOST_BIN: stub, ARGS_FILE: argsFile },
  )
  strictEqual(r.status, 0)
  strictEqual(r.stdout, '')
  let exists = true
  try {
    readFileSync(argsFile)
  } catch {
    exists = false
  }
  strictEqual(exists, false)
})

test('commit：识别 git 命令后转发 only / push', () => {
  const { stub, argsFile } = makeStub()
  const r = runLauncher(
    ['commit', 'profile.json', 'security-credential-', '1', 'security'],
    JSON.stringify({ tool_input: { command: 'git commit -m "x"' } }),
    { NEXUSOPS_HOST_BIN: stub, ARGS_FILE: argsFile },
  )
  strictEqual(r.status, 0)
  const args = readArgs(argsFile)
  ok(args.includes('commit'))
  ok(args.includes('--only'))
  ok(args.includes('security-credential-'))
  ok(args.includes('--push'))
  ok(args.includes('--source'))
  ok(args.includes('security'))
})

test('doctor-bin：host 缺失时输出一次提示', () => {
  const r = runLauncher(['doctor-bin', '安全检查', '提交检查'], '{}', {
    NEXUSOPS_HOST_BIN: '/nonexistent/nexusops-host',
  })
  strictEqual(r.status, 0)
  const parsed = JSON.parse(r.stdout)
  ok(parsed.hookSpecificOutput.additionalContext.includes('代码检查未启用'))
})

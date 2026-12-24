// harness.mjs —— hook stdin 模拟测试基建（node:test；各插件复制件，零依赖）。
//
// 用法：spawnSync 跑目标脚本 + 喂 stdin JSON + 断言退出码/输出（协议按宿主实态断言）。
// 元检查（全仓 hook 测试的硬纪律）：测试期间任何 errors.jsonl 新增行即 fail——fail-open 会吞异常
// 让「期望放行」用例假通过，留痕才是发现引擎异常的唯一通道（stop-line 实践收编）。
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strictEqual } from 'node:assert'

/** 每用例独立日志目录（GUARDIAN_LOG_DIR 指向），保证 hermetic。 */
export function freshLogDir() {
  return mkdtempSync(join(tmpdir(), 'hook-log-test-'))
}

/**
 * 以 stdin JSON 喂子进程跑 hook 脚本，返回 {code, stdout, stderr}。
 * 未显式给 GUARDIAN_LOG_DIR/GUARDIAN_LOG 时自动注入独立临时日志目录——任何用例都不写真仓库。
 */
export function runHook(script, args, payload, env = {}) {
  const base =
    env.GUARDIAN_LOG_DIR || env.GUARDIAN_LOG
      ? {}
      : { GUARDIAN_LOG_DIR: mkdtempSync(join(tmpdir(), 'hook-run-')) }
  const r = spawnSync(process.execPath, [script, ...args], {
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    env: { ...process.env, ...base, ...env },
    timeout: 15000,
  })
  return { code: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}

function errLines(dir) {
  // 新布局 guardian-hook-errors.jsonl；旧布局 errors.jsonl（过渡期两者都查）
  let n = 0
  for (const name of ['guardian-hook-errors.jsonl', 'errors.jsonl']) {
    try {
      const t = readFileSync(join(dir, name), 'utf8').trim()
      n += t ? t.split('\n').length : 0
    } catch {
      /* 文件不存在：0 行 */
    }
  }
  return n
}

/** 注册用例日志目录；套件收尾统一元检查（有引擎异常留痕即整轮 FAIL）。 */
const watched = []
export function watch(dir) {
  watched.push(dir)
  return dir
}
export function assertNoEngineErrors() {
  for (const dir of watched) {
    strictEqual(
      errLines(dir),
      0,
      `guardian-hook-errors.jsonl 在 ${dir} 有新增——fail-open 吞掉的异常留痕，应修实现而非放松该检查`,
    )
  }
}

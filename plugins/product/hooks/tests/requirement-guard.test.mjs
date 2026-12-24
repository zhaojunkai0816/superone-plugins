// requirement-guard.test.mjs —— requirement-guard 守卫的单元测试与包装器端到端测试。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkDocsFile, isLegacyPath, isTargetFile } from '../scripts/requirement-guard.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))

function fakeFeaturesProject(exitCode, output) {
  const root = mkdtempSync(join(tmpdir(), 'features-guard-'))
  const featureDir = join(root, 'features', 'epic-a', 'feature-b')
  mkdirSync(featureDir, { recursive: true })
  writeFileSync(join(root, 'features', 'features.json'), '{}\n')
  const story = join(featureDir, 'story-x.md')
  writeFileSync(story, '# story\n')
  mkdirSync(join(root, 'scripts'), { recursive: true })
  writeFileSync(
    join(root, 'scripts', 'features.py'),
    `import sys\nprint(${JSON.stringify(output)})\nsys.exit(${exitCode})\n`,
  )
  return { root, story }
}

test('新契约只认 features 路径；旧 docs 路径判为遗留', () => {
  assert.equal(isTargetFile('/tmp/proj/features/epic-a/feature-b/story-x.md'), true)
  assert.equal(isTargetFile('/tmp/proj/features/epic-a/feature-b/contract.json'), true)
  assert.equal(isTargetFile('/tmp/proj/features/epic-a/feature-b/spec.md'), true)
  assert.equal(isTargetFile('/tmp/proj/features/features.json'), true)
  assert.equal(isTargetFile('/tmp/proj/docs/requirements/epic-a/story-x.md'), false)
  assert.equal(isTargetFile('C:\\proj\\docs\\spec\\epic-a\\story-x.md'), false)
  assert.equal(isTargetFile('/tmp/proj/src/main.ts'), false)
  assert.equal(isTargetFile(''), false)
  assert.equal(isLegacyPath('/tmp/proj/docs/requirements/epic-a/story-x.md'), true)
  assert.equal(isLegacyPath('C:\\proj\\docs\\spec\\epic-a\\story-x.md'), true)
  assert.equal(isLegacyPath('/tmp/proj/features/epic-a/feature-b/story-x.md'), false)
})

test('旧路径返回迁移提示，不再跑旧校验', () => {
  const result = checkDocsFile('/tmp/proj/docs/requirements/story-x.md')
  assert.match(result.context, /已迁移到 features/)
  assert.match(result.context, /不再支持旧路径/)
  assert.equal(result.skipped, false)
})

test('包装器对非目标路径直接放行', () => {
  const payload = JSON.stringify({ tool_input: { file_path: '/tmp/proj/src/main.ts' } })
  const result = spawnSync('bash', [join(HERE, '..', 'scripts', 'requirement-guard.sh')], {
    input: payload,
    encoding: 'utf8',
  })
  assert.equal(result.status, 0)
  assert.equal(result.stdout.trim(), '')
})

test('features 新契约：项目 features.py check 失败时输出上下文，通过静默', () => {
  const failing = fakeFeaturesProject(1, '[ERROR] fake features check failed')
  try {
    const result = checkDocsFile(failing.story)
    assert.match(result.context, /fake features check failed/)
    assert.ok(result.context.split('\n').length <= 9)
  } finally {
    rmSync(failing.root, { recursive: true, force: true })
  }

  const passing = fakeFeaturesProject(0, '[PASS] ok')
  try {
    const result = checkDocsFile(passing.story)
    assert.equal(result.context, '')
    assert.equal(result.skipped, false)
  } finally {
    rmSync(passing.root, { recursive: true, force: true })
  }
})

test('features 新契约：项目无 features.py 或不在 features 项目内时跳过', () => {
  const root = mkdtempSync(join(tmpdir(), 'features-guard-'))
  try {
    mkdirSync(join(root, 'features', 'epic-a', 'feature-b'), { recursive: true })
    writeFileSync(join(root, 'features', 'features.json'), '{}\n')
    const story = join(root, 'features', 'epic-a', 'feature-b', 'story-x.md')
    writeFileSync(story, '# story\n')
    const noScript = checkDocsFile(story)
    assert.equal(noScript.context, '')
    assert.equal(noScript.skipped, true)
    const noRoot = checkDocsFile('/tmp/proj/features/epic-a/feature-b/story-y.md')
    assert.equal(noRoot.context, '')
    assert.equal(noRoot.skipped, true)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('包装器对旧 docs 路径输出迁移提示并 exit 0', () => {
  const payload = JSON.stringify({
    tool_input: { file_path: '/tmp/proj/docs/requirements/story-x.md' },
  })
  const result = spawnSync('bash', [join(HERE, '..', 'scripts', 'requirement-guard.sh')], {
    input: payload,
    encoding: 'utf8',
  })
  assert.equal(result.status, 0)
  assert.match(result.stdout, /additionalContext/)
  assert.match(result.stdout, /已迁移到 features/)
})

test('包装器对 features 新契约路径同样生效', () => {
  const project = fakeFeaturesProject(1, '[ERROR] fake features check failed')
  try {
    const payload = JSON.stringify({ tool_input: { file_path: project.story } })
    const result = spawnSync('bash', [join(HERE, '..', 'scripts', 'requirement-guard.sh')], {
      input: payload,
      encoding: 'utf8',
    })
    assert.equal(result.status, 0)
    assert.match(result.stdout, /additionalContext/)
    assert.match(result.stdout, /fake features check failed/)
  } finally {
    rmSync(project.root, { recursive: true, force: true })
  }
})

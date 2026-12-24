import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  COVERAGE_ITEMS,
  DATA_STATE_TYPES,
  SCHEMA_VERSION,
  STATE_TYPES,
  main,
  summarizeStates,
  validateStates,
} from '../skills/ui-states/scripts/ui-states.mjs'

const script = fileURLToPath(new URL('../skills/ui-states/scripts/ui-states.mjs', import.meta.url))

function coverage(overrides = {}) {
  return COVERAGE_ITEMS.map((item) => {
    if (overrides[item]) return { item, ...overrides[item] }
    return { item, status: 'n-a', reason: '本页不涉及' }
  })
}

function baseDoc(source = 'docs/story.md') {
  return {
    schemaVersion: 1,
    feature: 'dispatch-ui',
    stories: ['exec-009'],
    source,
    screens: [
      {
        id: 'checkout',
        title: '结算页',
        route: '/checkout',
        states: [
          {
            id: 'default',
            anchor: '#coin-entry',
            condition: '商品未设置优惠',
            expected: '展示单行入口',
            entry: true,
          },
          {
            id: 'confirm',
            anchor: 'ConfirmDialog',
            condition: '点击入口',
            expected: '打开二次确认弹窗',
            type: 'open',
          },
          {
            id: 'loading',
            anchor: '页面主体',
            condition: '接口请求中',
            expected: '展示加载态',
            type: 'loading',
          },
          {
            id: 'empty',
            anchor: '页面主体',
            condition: '列表为空',
            expected: '展示空态',
            type: 'empty',
          },
        ],
        transitions: [{ from: 'default', on: 'click', to: 'confirm', effect: '打开确认弹窗' }],
        coverage: coverage({
          loading: { status: 'covered', state: 'loading' },
          empty: { status: 'covered', state: 'empty' },
        }),
        annotations: [{ anchor: '#coin-entry', text: '仅营销活动期间出现' }],
      },
    ],
  }
}

function makeWorkspace(source = 'docs/story.md') {
  const dir = mkdtempSync(join(tmpdir(), 'ui-states-'))
  mkdirSync(dirname(join(dir, source)), { recursive: true })
  writeFileSync(join(dir, source), '# story\n')
  writeFileSync(join(dir, 'ui-states.json'), JSON.stringify(baseDoc(source)))
  return dir
}

function errorsOf(doc, dir) {
  return validateStates(doc, { baseDir: dir })
}

test('valid contract passes validation', () => {
  const dir = makeWorkspace()
  assert.deepEqual(errorsOf(baseDoc(), dir), [])
})

test('shipped example passes validation', () => {
  const example = fileURLToPath(
    new URL('../skills/ui-states/examples/ui-states.example.json', import.meta.url),
  )
  const doc = JSON.parse(readFileSync(example, 'utf8'))
  assert.deepEqual(validateStates(doc, { baseDir: dirname(example) }), [])
})

test('schema is the source of coverage item and state type lists', () => {
  assert.equal(SCHEMA_VERSION, 1)
  assert.equal(COVERAGE_ITEMS.length, 13)
  assert.ok(COVERAGE_ITEMS.includes('responsive-overflow'))
  for (const type of DATA_STATE_TYPES) {
    assert.ok(STATE_TYPES.has(type), `data state type ${type} must exist in schema`)
  }
})

test('source cannot escape the project root', () => {
  const root = mkdtempSync(join(tmpdir(), 'ui-states-root-'))
  mkdirSync(join(root, '.git'))
  mkdirSync(join(root, 'docs'))
  const doc = baseDoc('../../outside.md')
  const errors = validateStates(doc, { baseDir: join(root, 'docs') })
  assert.ok(errors.some((error) => error.includes('不能逃出项目根')))
})

test('duplicate route is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens.push({
    ...structuredClone(doc.screens[0]),
    id: 'other',
    title: '其他页面',
    route: '/checkout',
  })
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('重复路由 /checkout')))
})

test('duplicate locked anchor is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].changeScope = { locked: ['#a', '#a'] }
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('重复锚点 #a')))
})

test('entry state cannot be a data state type', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states[0].entry = false
  doc.screens[0].states[2].entry = true
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('入口状态不能是 loading')))
})

test('coverage covered state type must match the item', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].coverage.find((row) => row.item === 'loading').state = 'confirm'
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('loading 应指向 type loading')))
})

test('responsive-overflow accepts any state type', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].coverage.find((row) => row.item === 'responsive-overflow').status = 'covered'
  doc.screens[0].coverage.find((row) => row.item === 'responsive-overflow').state = 'confirm'
  delete doc.screens[0].coverage.find((row) => row.item === 'responsive-overflow').reason
  assert.deepEqual(errorsOf(doc, dir), [])
})

test('unknown top-level key is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.pages = []
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('未知顶层键: pages')))
})

test('schemaVersion must be 1', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.schemaVersion = 2
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('schemaVersion 必须是 1')))
})

test('legacy kind field is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states[1].kind = 'open'
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('.kind: 未知字段')))
})

test('standalone contract without feature, stories and source passes', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  delete doc.feature
  delete doc.stories
  delete doc.source
  assert.deepEqual(errorsOf(doc, dir), [])
})

test('feature is optional but must be kebab-case when provided', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.feature = 'Dispatch_UI'
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('feature: 可选集成字段')))
})

test('duplicate screen id is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens.push(structuredClone(doc.screens[0]))
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('重复页面 ID checkout')))
})

test('missing entry state is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states[0].entry = false
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('有且仅有一个 entry')))
})

test('multiple entry states are rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states[1].entry = true
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('有且仅有一个 entry')))
})

test('duplicate state id is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states[1].id = 'default'
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('重复状态 ID default')))
})

test('unreachable action state is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states.push({
    id: 'orphan',
    anchor: '#orphan',
    condition: '任意',
    expected: '任意',
  })
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('不可达状态 orphan')))
})

test('data-driven states are reachable without incoming transitions', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states.push({
    id: 'error',
    anchor: '#list',
    condition: '接口失败',
    expected: '展示错误态',
    type: 'error',
  })
  assert.deepEqual(errorsOf(doc, dir), [])
})

test('ac references on states and transitions pass validation', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states[0].ac = ['exec-009-ac1']
  doc.screens[0].transitions[0].ac = ['exec-009-AC2']
  assert.deepEqual(errorsOf(doc, dir), [])
  assert.equal(summarizeStates(doc).acRefs, 2)
})

test('ac id must use <story>-ac<n> format', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states[0].ac = ['exec-009-ac']
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('AC 编号须为')))
})

test('duplicate ac is rejected case-insensitively', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states[0].ac = ['exec-009-AC1', 'exec-009-ac1']
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('重复 AC exec-009-ac1')))
})

test('ac story prefix must belong to stories', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states[0].ac = ['iam-002-ac6']
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('story iam-002 不在顶层 stories 中')))
})

test('ac id inside expected is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states[0].expected = '展示单行入口（exec-009-ac1）'
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('应写入 ac 字段')))
})

test('ac id inside annotation and coverage reason is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].annotations[0].text = '仅活动期间出现（exec-009-AC1）'
  doc.screens[0].coverage.find((row) => row.item === 'error').reason =
    '本需求无错误态（exec-009-AC2）'
  const errors = errorsOf(doc, dir)
  assert.ok(errors.some((error) => error.includes('annotations[0].text')))
  assert.ok(errors.some((error) => error.includes('coverage[3].reason')))
})

test('transition to missing state is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].transitions[0].to = 'missing'
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('状态不存在 missing')))
})

test('transition requires exactly one of to or toScreen', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  delete doc.screens[0].transitions[0].to
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('to 与 toScreen 必须二选一')))
})

test('cross-screen transition validates target screen and state', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens.push({
    id: 'result',
    title: '结果页',
    states: [
      {
        id: 'success',
        anchor: 'main',
        condition: '提交成功',
        expected: '展示成功态',
        type: 'success',
        entry: true,
      },
    ],
    coverage: coverage(),
  })
  doc.screens[0].transitions.push({
    from: 'confirm',
    on: 'confirm',
    toScreen: 'result',
    toState: 'success',
  })
  assert.deepEqual(errorsOf(doc, dir), [])
  doc.screens[0].transitions[1].toState = 'missing'
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('状态不存在 missing')))
})

test('missing source file is rejected when source is provided', () => {
  const dir = makeWorkspace()
  const doc = baseDoc('docs/missing.md')
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('文件不存在 docs/missing.md')))
})

test('empty source is rejected when provided', () => {
  const dir = makeWorkspace()
  const doc = baseDoc('')
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('source: 可选集成字段')))
})

test('absolute source path is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc('/etc/passwd')
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('禁止绝对路径')))
})

test('invalid state type is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states[1].type = 'weird'
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('只支持')))
})

test('coverage may list only applicable items', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].coverage = doc.screens[0].coverage.filter((row) => row.item !== 'unsaved-leave')
  assert.deepEqual(errorsOf(doc, dir), [])
})

test('duplicate coverage item is rejected', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].coverage.push({ item: 'loading', status: 'n-a', reason: '重复' })
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('重复覆盖项 loading')))
})

test('covered item must reference an existing state', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].coverage.find((row) => row.item === 'loading').state = 'missing'
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('状态不存在 missing')))
})

test('n-a item must give a reason', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].coverage.find((row) => row.item === 'error').reason = ''
  assert.ok(errorsOf(doc, dir).some((error) => error.includes('n-a 必须给不适用理由')))
})

test('summary counts screens, states, transitions, coverage and types', () => {
  const summary = summarizeStates(baseDoc())
  assert.equal(summary.feature, 'dispatch-ui')
  assert.equal(summary.stories, 1)
  assert.equal(summary.screens, 1)
  assert.equal(summary.states, 4)
  assert.equal(summary.transitions, 1)
  assert.equal(summary.annotations, 1)
  assert.equal(summary.coverage.covered, 2)
  assert.equal(summary.coverage['n-a'], 11)
  assert.equal(summary.types.open, 1)
  assert.equal(summary.types.loading, 1)
})

test('CLI validate returns 0 for a valid contract', () => {
  const dir = makeWorkspace()
  const result = spawnSync(
    process.execPath,
    [script, 'validate', '--states', join(dir, 'ui-states.json')],
    { encoding: 'utf8' },
  )
  assert.equal(result.status, 0)
  assert.match(result.stdout, /ui-states: OK/)
})

test('CLI validate returns 1 for an invalid contract', () => {
  const dir = makeWorkspace()
  const doc = baseDoc()
  doc.screens[0].states[0].expected = ''
  writeFileSync(join(dir, 'ui-states.json'), JSON.stringify(doc))
  const result = spawnSync(
    process.execPath,
    [script, 'validate', '--states', join(dir, 'ui-states.json')],
    { encoding: 'utf8' },
  )
  assert.equal(result.status, 1)
})

test('CLI returns 2 for unknown flags and 3 for unreadable files', () => {
  const usage = spawnSync(process.execPath, [script, 'validate', '--nope'], { encoding: 'utf8' })
  assert.equal(usage.status, 2)
  const missing = spawnSync(
    process.execPath,
    [script, 'validate', '--states', join(tmpdir(), 'ui-states-does-not-exist.json')],
    { encoding: 'utf8' },
  )
  assert.equal(missing.status, 3)
})

test('main report prints a human summary', () => {
  const dir = makeWorkspace()
  const original = process.stdout.write
  let output = ''
  process.stdout.write = (chunk) => {
    output += chunk
    return true
  }
  try {
    const code = main(['report', '--states', join(dir, 'ui-states.json')])
    assert.equal(code, 0)
  } finally {
    process.stdout.write = original
  }
  assert.match(output, /feature dispatch-ui/)
  assert.match(output, /coverage：covered 2，n-a 11/)
})

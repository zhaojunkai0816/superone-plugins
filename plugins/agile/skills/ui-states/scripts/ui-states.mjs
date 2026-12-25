#!/usr/bin/env node
/**
 * ui-states.mjs —— UI 状态契约校验与汇总 CLI（随 ui 插件分发）。
 *
 * 契约是 UI 专业资产：列出页面状态、触发条件、期望界面、节点锚点、状态流转，
 * 并按适用性列出 coverage 项（covered / n-a + 理由），防止 agent 只写
 * happy path。路径由调用方指定（独立使用默认项目根 ui-states.json）；文件内按
 * screens[] 组织；feature / stories / source / ac 是可选调用方集成字段。
 *
 * 本脚本只做机械动作：结构校验 → 引用校验（source 文件、状态、跨页目标、AC 编号）→
 * 可达性检查 → coverage 完整性检查。Schema 见 ../schemas/ui-states.schema.json。
 *
 * 用法：
 *   node skills/ui-states/scripts/ui-states.mjs validate [--states <ui-states.json>] [--json]
 *   node skills/ui-states/scripts/ui-states.mjs report   [--states <ui-states.json>] [--json]
 *
 * 退出码：0 通过；1 校验失败；2 用法错误；3 读取 / 解析失败。
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HELP = `用法:
  node skills/ui-states/scripts/ui-states.mjs validate [--states <ui-states.json>] [--json]
  node skills/ui-states/scripts/ui-states.mjs report   [--states <ui-states.json>] [--json]

路径由调用方指定，未传 --states 默认读当前目录 ui-states.json。
字段见 skills/ui-states/references/ui-states.md，schema 见 skills/ui-states/schemas/ui-states.schema.json。`

const SCHEMA_FILE = fileURLToPath(new URL('../schemas/ui-states.schema.json', import.meta.url))

/**
 * 读取 schema；schema 是枚举、字段名与 ID 规则的唯一来源。
 * @returns {object} 解析后的 JSON Schema。
 */
function loadSchema() {
  try {
    return JSON.parse(readFileSync(SCHEMA_FILE, 'utf8'))
  } catch (error) {
    throw new Error(`读取 schema 失败: ${SCHEMA_FILE} (${error.message})`, { cause: error })
  }
}

const SCHEMA = loadSchema()
const DEFS = SCHEMA.$defs ?? {}

/**
 * 取 schema 定义里的属性名集合。
 * @param {object} definition - JSON Schema 的 properties 所在对象。
 * @returns {Set<string>} 属性名集合。
 */
function keysOf(definition) {
  return new Set(Object.keys(definition?.properties ?? {}))
}

export const SCHEMA_VERSION = SCHEMA.properties?.schemaVersion?.const
const TOP_LEVEL = keysOf(SCHEMA)
const SCREEN_KEYS = keysOf(DEFS.screen)
const STATE_KEYS = keysOf(DEFS.state)
const TRANSITION_KEYS = keysOf(DEFS.transition)
const ANNOTATION_KEYS = keysOf(DEFS.annotation)
const CHANGE_SCOPE_KEYS = keysOf(DEFS.changeScope)
const COVERAGE_KEYS = keysOf(DEFS.coverage)
export const COVERAGE_ITEMS = [...(DEFS.coverageItem?.enum ?? [])]
export const STATE_TYPES = new Set(DEFS.stateType?.enum ?? [])
/** 由数据条件直接进入的状态类型：可达性检查的额外起点，不需要入边。 */
export const DATA_STATE_TYPES = new Set([
  'empty',
  'loading',
  'error',
  'permission',
  'extreme',
  'no-match',
])
const COVERAGE_SET = new Set(COVERAGE_ITEMS)
const ID_NAME = new RegExp(DEFS.id?.pattern ?? '^[a-z0-9]+(?:-[a-z0-9]+)*$')
/** AC 引用格式（如 iam-002-ac6 / iam-002-AC6）；schema 是唯一来源。 */
const AC_REF = new RegExp(DEFS.acRef?.pattern ?? '^[a-z0-9]+(?:-[a-z0-9]+)*-[Aa][Cc][0-9]+$')
/** AC 编号结尾（用于取 story 前缀）。 */
const AC_SUFFIX = /-[Aa][Cc][0-9]+$/
/** 描述字段里出现的 AC 编号（去掉 schema 锚点后扫描）。 */
const AC_MENTION = new RegExp(AC_REF.source.replace(/^\^/, '').replace(/\$$/, ''), 'g')
/** 入口状态允许的 type；缺省按 default 处理。 */
const ENTRY_TYPES = new Set(['default', 'success', 'open'])
/** coverage 项与状态 type 的语义对应；responsive-overflow 不限定 type。 */
const COVERAGE_TYPES = {
  loading: ['loading'],
  empty: ['empty'],
  'no-match': ['no-match'],
  error: ['error'],
  permission: ['permission'],
  extreme: ['extreme'],
  disabled: ['disabled'],
  submitting: ['submitting'],
  success: ['success'],
  failure: ['failure'],
  'overlay-close': ['open', 'closed'],
  'unsaved-leave': ['open', 'closed'],
}

/** 用法错误（退出码 2）。 */
class UsageError extends Error {}

/**
 * 判断值是否为普通对象（排除 null 与数组）。
 * @param {unknown} value - 待判断值。
 * @returns {boolean} 是普通对象返回 true。
 */
function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 判断值是否为非空字符串。
 * @param {unknown} value - 待判断值。
 * @returns {boolean} 非空字符串返回 true。
 */
function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== ''
}

/**
 * 校验 state / transition 的 ac 数组：编号格式、去重、story 前缀归属。
 * @param {unknown} value - ac 字段值。
 * @param {string} path - 错误信息里的字段路径。
 * @param {Set<string>|null} storyIds - 顶层 stories 集合；缺失时不校验前缀。
 * @param {string[]} errors - 错误收集数组。
 * @returns {void}
 */
function validateAcField(value, path, storyIds, errors) {
  if (value === undefined) {
    return
  }
  if (!Array.isArray(value)) {
    errors.push(`${path}: 必须是数组`)
    return
  }
  const seen = new Set()
  value.forEach((ref, index) => {
    const spot = `${path}[${index}]`
    if (!isNonEmptyString(ref)) {
      errors.push(`${spot}: 必须是非空 AC 编号`)
      return
    }
    if (!AC_REF.test(ref)) {
      errors.push(`${spot}: AC 编号须为 <story>-ac<n>（如 iam-002-ac6），当前 ${ref}`)
      return
    }
    const key = ref.toLowerCase()
    if (seen.has(key)) {
      errors.push(`${spot}: 重复 AC ${ref}`)
    }
    seen.add(key)
    const story = ref.replace(AC_SUFFIX, '')
    if (storyIds && !storyIds.has(story)) {
      errors.push(`${spot}: story ${story} 不在顶层 stories 中`)
    }
  })
}

/**
 * 扫描描述字段：AC 编号只能出现在 ac 字段，混进正文即报错。
 * @param {unknown} text - 描述字段值。
 * @param {string} path - 错误信息里的字段路径。
 * @param {string[]} errors - 错误收集数组。
 * @returns {void}
 */
function rejectAcMentions(text, path, errors) {
  if (typeof text !== 'string') {
    return
  }
  for (const hit of new Set(text.match(AC_MENTION) ?? [])) {
    errors.push(`${path}: AC 编号 ${hit} 应写入 ac 字段，不混在描述里`)
  }
}

/**
 * 从目录向上找项目根（`.git` 或 `project.yaml`）。
 * @param {string} startDir - 起始目录。
 * @returns {string|null} 项目根绝对路径；找不到返回 null。
 */
function findProjectRoot(startDir) {
  let dir = resolve(startDir)
  while (true) {
    if (existsSync(join(dir, '.git')) || existsSync(join(dir, 'project.yaml'))) {
      return dir
    }
    const parent = dirname(dir)
    if (parent === dir) {
      return null
    }
    dir = parent
  }
}

/**
 * 校验可选集成字段 feature、stories 与 source。
 * @param {object} doc - 契约对象。
 * @param {string} baseDir - 契约文件所在目录，用于校验 source 相对路径。
 * @param {string[]} errors - 错误收集数组。
 * @returns {void}
 */
function validateHeader(doc, baseDir, errors) {
  if (doc.feature !== undefined && (!isNonEmptyString(doc.feature) || !ID_NAME.test(doc.feature))) {
    errors.push('feature: 可选集成字段，填写时须为 kebab-case（如 dispatch-ui）')
  }
  if (doc.stories !== undefined) {
    if (!Array.isArray(doc.stories)) {
      errors.push('stories: 必须是数组')
    } else {
      const seen = new Set()
      doc.stories.forEach((story, index) => {
        if (!isNonEmptyString(story) || !ID_NAME.test(story)) {
          errors.push(`stories[${index}]: 必须是 kebab-case story ID`)
        } else if (seen.has(story)) {
          errors.push(`stories[${index}]: 重复 story ${story}`)
        } else {
          seen.add(story)
        }
      })
    }
  }
  if (doc.source !== undefined) {
    if (!isNonEmptyString(doc.source)) {
      errors.push('source: 可选集成字段，填写时须为非空相对路径')
    } else if (isAbsolute(doc.source)) {
      errors.push('source: 必须用相对路径，禁止绝对路径')
    } else {
      const absolute = resolve(baseDir, doc.source)
      const projectRoot = findProjectRoot(baseDir)
      if (projectRoot && !absolute.startsWith(`${projectRoot}${sep}`) && absolute !== projectRoot) {
        errors.push(`source: 不能逃出项目根 ${projectRoot}`)
      } else if (!existsSync(absolute)) {
        errors.push(`source: 文件不存在 ${doc.source}`)
      }
    }
  }
}

/**
 * 校验页面对象的结构字段，并把状态 ID 写入映射。
 * @param {object} screen - 页面对象。
 * @param {string} path - 错误信息里的字段路径前缀。
 * @param {Map<string, Map<string, string>>} stateIndex - 页面 ID 到（状态 ID → type）映射。
 * @param {Set<string>|null} storyIds - 顶层 stories 集合；用于校验 ac 归属。
 * @param {string[]} errors - 错误收集数组。
 * @returns {void}
 */
function validateScreen(screen, path, stateIndex, storyIds, errors) {
  if (!isPlainObject(screen)) {
    errors.push(`${path}: 必须是对象`)
    return
  }
  for (const key of Object.keys(screen)) {
    if (!SCREEN_KEYS.has(key)) {
      errors.push(`${path}.${key}: 未知字段`)
    }
  }
  if (!isNonEmptyString(screen.id) || !ID_NAME.test(screen.id)) {
    errors.push(`${path}.id: 必填且为 kebab-case`)
  }
  for (const key of ['title', 'route']) {
    if (screen[key] !== undefined && !isNonEmptyString(screen[key])) {
      errors.push(`${path}.${key}: 必须是非空字符串`)
    }
  }
  validateChangeScope(screen.changeScope, `${path}.changeScope`, errors)
  const stateTypes = validateStateList(screen.states, `${path}.states`, storyIds, errors)
  if (isNonEmptyString(screen.id)) {
    stateIndex.set(screen.id, stateTypes)
  }
  validateCoverage(screen.coverage, `${path}.coverage`, stateTypes, errors)
  validateAnnotations(screen.annotations, `${path}.annotations`, errors)
}

/**
 * 校验状态数组，返回状态 ID → type 的映射。
 * @param {unknown} states - 状态数组。
 * @param {string} path - 错误信息里的字段路径前缀。
 * @param {Set<string>|null} storyIds - 顶层 stories 集合；用于校验 ac 归属。
 * @param {string[]} errors - 错误收集数组。
 * @returns {Map<string, string>} 状态 ID 到 type 的映射。
 */
function validateStateList(states, path, storyIds, errors) {
  const stateTypes = new Map()
  if (!Array.isArray(states) || states.length === 0) {
    errors.push(`${path}: 必须是非空数组`)
    return stateTypes
  }
  let entryCount = 0
  states.forEach((state, index) => {
    const spot = `${path}[${index}]`
    if (!isPlainObject(state)) {
      errors.push(`${spot}: 必须是对象`)
      return
    }
    for (const key of Object.keys(state)) {
      if (!STATE_KEYS.has(key)) {
        errors.push(`${spot}.${key}: 未知字段`)
      }
    }
    if (!isNonEmptyString(state.id) || !ID_NAME.test(state.id)) {
      errors.push(`${spot}.id: 必填且为 kebab-case`)
    } else if (stateTypes.has(state.id)) {
      errors.push(`${spot}.id: 重复状态 ID ${state.id}`)
    } else {
      stateTypes.set(state.id, state.type ?? 'default')
    }
    for (const key of ['anchor', 'condition', 'expected']) {
      if (!isNonEmptyString(state[key])) {
        errors.push(`${spot}.${key}: 必填`)
      }
    }
    rejectAcMentions(state.condition, `${spot}.condition`, errors)
    rejectAcMentions(state.expected, `${spot}.expected`, errors)
    validateAcField(state.ac, `${spot}.ac`, storyIds, errors)
    if (state.type !== undefined && !STATE_TYPES.has(state.type)) {
      errors.push(`${spot}.type: 只支持 ${[...STATE_TYPES].join('|')}`)
    }
    if (state.entry !== undefined && typeof state.entry !== 'boolean') {
      errors.push(`${spot}.entry: 必须是布尔值`)
    }
    if (state.entry === true) {
      entryCount += 1
      const entryType = state.type ?? 'default'
      if (!ENTRY_TYPES.has(entryType)) {
        errors.push(`${spot}.type: 入口状态不能是 ${entryType}`)
      }
    }
  })
  if (entryCount !== 1) {
    errors.push(`${path}: 必须有且仅有一个 entry: true 的入口状态，当前 ${entryCount} 个`)
  }
  return stateTypes
}

/**
 * 校验 coverage 清单：固定项齐全、无重复、covered 指向存在的状态、n-a 给理由。
 * @param {unknown} coverage - coverage 数组。
 * @param {string} path - 错误信息里的字段路径前缀。
 * @param {Set<string>} stateIds - 本页面的状态 ID 集合。
 * @param {string[]} errors - 错误收集数组。
 * @returns {void}
 */
/**
 * 校验 coverage 清单：固定项齐全、无重复、covered 指向存在的状态、n-a 给理由，
 * 并核对 covered 状态的 type 与覆盖项语义一致。
 * @param {unknown} coverage - coverage 数组。
 * @param {string} path - 错误信息里的字段路径前缀。
 * @param {Map<string, string>} stateTypes - 本页面的状态 ID → type 映射。
 * @param {string[]} errors - 错误收集数组。
 * @returns {void}
 */
function validateCoverage(coverage, path, stateTypes, errors) {
  if (!Array.isArray(coverage)) {
    errors.push(`${path}: 必须是数组（固定 ${COVERAGE_ITEMS.length} 项）`)
    return
  }
  const seen = new Set()
  coverage.forEach((row, index) => {
    const spot = `${path}[${index}]`
    if (!isPlainObject(row)) {
      errors.push(`${spot}: 必须是对象`)
      return
    }
    for (const key of Object.keys(row)) {
      if (!COVERAGE_KEYS.has(key)) {
        errors.push(`${spot}.${key}: 未知字段`)
      }
    }
    if (!isNonEmptyString(row.item) || !COVERAGE_SET.has(row.item)) {
      errors.push(`${spot}.item: 只支持 ${COVERAGE_ITEMS.join('|')}`)
    } else if (seen.has(row.item)) {
      errors.push(`${spot}.item: 重复覆盖项 ${row.item}`)
    } else {
      seen.add(row.item)
    }
    if (row.status !== 'covered' && row.status !== 'n-a') {
      errors.push(`${spot}.status: 只支持 covered|n-a`)
      return
    }
    if (row.status === 'covered') {
      if (!isNonEmptyString(row.state)) {
        errors.push(`${spot}.state: covered 必须指向一个状态 ID`)
      } else if (!stateTypes.has(row.state)) {
        errors.push(`${spot}.state: 状态不存在 ${row.state}`)
      } else if (COVERAGE_TYPES[row.item]) {
        const type = stateTypes.get(row.state)
        if (!COVERAGE_TYPES[row.item].includes(type)) {
          errors.push(
            `${spot}.state: ${row.item} 应指向 type ${COVERAGE_TYPES[row.item].join('|')} 的状态，当前 ${type}`,
          )
        }
      }
      if (row.reason !== undefined) {
        errors.push(`${spot}.reason: covered 不应带 reason`)
      }
    } else {
      if (!isNonEmptyString(row.reason)) {
        errors.push(`${spot}.reason: n-a 必须给不适用理由`)
      } else {
        rejectAcMentions(row.reason, `${spot}.reason`, errors)
      }
      if (row.state !== undefined) {
        errors.push(`${spot}.state: n-a 不应带 state`)
      }
    }
  })
}

/**
 * 校验改动的范围锁字段。
 * @param {unknown} scope - changeScope 值。
 * @param {string} path - 错误信息里的字段路径前缀。
 * @param {string[]} errors - 错误收集数组。
 * @returns {void}
 */
function validateChangeScope(scope, path, errors) {
  if (scope === undefined) {
    return
  }
  if (!isPlainObject(scope)) {
    errors.push(`${path}: 必须是对象`)
    return
  }
  for (const key of Object.keys(scope)) {
    if (!CHANGE_SCOPE_KEYS.has(key)) {
      errors.push(`${path}.${key}: 未知字段`)
    }
  }
  if (scope.locked !== undefined) {
    if (!Array.isArray(scope.locked)) {
      errors.push(`${path}.locked: 必须是数组`)
    } else {
      const seen = new Set()
      scope.locked.forEach((item, index) => {
        if (!isNonEmptyString(item)) {
          errors.push(`${path}.locked[${index}]: 必须是非空字符串`)
        } else if (seen.has(item)) {
          errors.push(`${path}.locked[${index}]: 重复锚点 ${item}`)
        } else {
          seen.add(item)
        }
      })
    }
  }
}

/**
 * 校验批注数组。
 * @param {unknown} annotations - 批注数组。
 * @param {string} path - 错误信息里的字段路径前缀。
 * @param {string[]} errors - 错误收集数组。
 * @returns {void}
 */
function validateAnnotations(annotations, path, errors) {
  if (annotations === undefined) {
    return
  }
  if (!Array.isArray(annotations)) {
    errors.push(`${path}: 必须是数组`)
    return
  }
  annotations.forEach((annotation, index) => {
    const spot = `${path}[${index}]`
    if (!isPlainObject(annotation)) {
      errors.push(`${spot}: 必须是对象`)
      return
    }
    for (const key of Object.keys(annotation)) {
      if (!ANNOTATION_KEYS.has(key)) {
        errors.push(`${spot}.${key}: 未知字段`)
      }
    }
    for (const key of ['anchor', 'text']) {
      if (!isNonEmptyString(annotation[key])) {
        errors.push(`${spot}.${key}: 必填`)
      }
    }
    rejectAcMentions(annotation.text, `${spot}.text`, errors)
  })
}

/**
 * 校验状态流转引用与页面内可达性。
 * @param {object} screen - 页面对象。
 * @param {string} path - 错误信息里的字段路径前缀。
 * @param {Map<string, Map<string, string>>} stateIndex - 页面 ID 到（状态 ID → type）映射。
 * @param {Set<string>|null} storyIds - 顶层 stories 集合；用于校验 ac 归属。
 * @param {string[]} errors - 错误收集数组。
 * @returns {void}
 */
function validateTransitions(screen, path, stateIndex, storyIds, errors) {
  const transitions = screen.transitions
  if (transitions === undefined) {
    return
  }
  if (!Array.isArray(transitions)) {
    errors.push(`${path}.transitions: 必须是数组`)
    return
  }
  const localIds = stateIndex.get(screen.id) ?? new Map()
  const edges = new Map()
  const seen = new Set()
  transitions.forEach((transition, index) => {
    const spot = `${path}.transitions[${index}]`
    if (!isPlainObject(transition)) {
      errors.push(`${spot}: 必须是对象`)
      return
    }
    for (const key of Object.keys(transition)) {
      if (!TRANSITION_KEYS.has(key)) {
        errors.push(`${spot}.${key}: 未知字段`)
      }
    }
    for (const key of ['from', 'on']) {
      if (!isNonEmptyString(transition[key])) {
        errors.push(`${spot}.${key}: 必填`)
      }
    }
    for (const key of ['effect', 'guard']) {
      if (transition[key] !== undefined && !isNonEmptyString(transition[key])) {
        errors.push(`${spot}.${key}: 必须是非空字符串`)
      }
    }
    rejectAcMentions(transition.effect, `${spot}.effect`, errors)
    rejectAcMentions(transition.guard, `${spot}.guard`, errors)
    validateAcField(transition.ac, `${spot}.ac`, storyIds, errors)
    if (isNonEmptyString(transition.from) && !localIds.has(transition.from)) {
      errors.push(`${spot}.from: 状态不存在 ${transition.from}`)
    }
    const hasTo = transition.to !== undefined
    const hasToScreen = transition.toScreen !== undefined
    if (hasTo === hasToScreen) {
      errors.push(`${spot}: to 与 toScreen 必须二选一`)
    }
    if (hasTo) {
      if (isNonEmptyString(transition.to) && !localIds.has(transition.to)) {
        errors.push(`${spot}.to: 状态不存在 ${transition.to}`)
      }
      if (isNonEmptyString(transition.from) && isNonEmptyString(transition.to)) {
        const key = `${transition.from}->${transition.to}:${transition.on}`
        if (seen.has(key)) {
          errors.push(`${spot}: 重复流转 ${key}`)
        }
        seen.add(key)
        if (!edges.has(transition.from)) {
          edges.set(transition.from, new Set())
        }
        edges.get(transition.from).add(transition.to)
      }
    }
    if (hasToScreen) {
      if (!isNonEmptyString(transition.toScreen)) {
        errors.push(`${spot}.toScreen: 必须是非空字符串`)
      } else if (!stateIndex.has(transition.toScreen)) {
        errors.push(`${spot}.toScreen: 页面不存在 ${transition.toScreen}`)
      } else if (
        transition.toState !== undefined &&
        (!isNonEmptyString(transition.toState) ||
          !stateIndex.get(transition.toScreen).has(transition.toState))
      ) {
        errors.push(`${spot}.toState: 状态不存在 ${transition.toState}`)
      }
    } else if (transition.toState !== undefined) {
      errors.push(`${spot}.toState: 只能与 toScreen 一起使用`)
    }
  })
  validateReachability(screen, path, stateIndex, edges, errors)
}

/**
 * 从入口与数据条件状态出发做 BFS，检出不可达状态。
 * @param {object} screen - 页面对象。
 * @param {string} path - 错误信息里的字段路径前缀。
 * @param {Map<string, Map<string, string>>} stateIndex - 页面 ID 到（状态 ID → type）映射。
 * @param {Map<string, Set<string>>} edges - 页面内状态转移边。
 * @param {string[]} errors - 错误收集数组。
 * @returns {void}
 */
function validateReachability(screen, path, stateIndex, edges, errors) {
  const states = Array.isArray(screen.states) ? screen.states : []
  const roots = states.filter(
    (state) =>
      isPlainObject(state) &&
      isNonEmptyString(state.id) &&
      (state.entry === true || DATA_STATE_TYPES.has(state.type)),
  )
  if (roots.length === 0) {
    return
  }
  const localIds = stateIndex.get(screen.id) ?? new Map()
  const reached = new Set(roots.map((state) => state.id))
  const queue = [...reached]
  while (queue.length > 0) {
    const current = queue.shift()
    for (const next of edges.get(current) ?? []) {
      if (!reached.has(next)) {
        reached.add(next)
        queue.push(next)
      }
    }
  }
  const unreachable = [...localIds.keys()].filter((id) => !reached.has(id))
  if (unreachable.length > 0) {
    errors.push(
      `${path}.states: 不可达状态 ${unreachable.join(', ')}（需从入口或数据条件状态经流转到达）`,
    )
  }
}

/**
 * 校验 ui-states.json 的结构、引用、可达性与 coverage 完整性。
 * @param {unknown} doc - 解析后的契约对象。
 * @param {{baseDir?: string}} [options] - 校验选项；baseDir 用于解析 source 相对路径。
 * @returns {string[]} 错误清单；空数组表示通过。
 */
export function validateStates(doc, options = {}) {
  const baseDir = options.baseDir ?? process.cwd()
  const errors = []
  if (!isPlainObject(doc)) {
    return ['ui-states.json 顶层必须是对象']
  }
  for (const key of Object.keys(doc)) {
    if (!TOP_LEVEL.has(key)) {
      errors.push(`未知顶层键: ${key}`)
    }
  }
  if (doc.schemaVersion !== SCHEMA_VERSION) {
    errors.push(`schemaVersion 必须是 ${SCHEMA_VERSION}`)
  }
  validateHeader(doc, baseDir, errors)
  const storyIds =
    Array.isArray(doc.stories) &&
    doc.stories.every((story) => isNonEmptyString(story) && ID_NAME.test(story))
      ? new Set(doc.stories)
      : null
  if (!Array.isArray(doc.screens) || doc.screens.length === 0) {
    errors.push('screens 必须是非空数组')
    return errors
  }
  const stateIndex = new Map()
  const screenIds = new Set()
  const routes = new Map()
  doc.screens.forEach((screen, index) => {
    const path = `screens[${index}]`
    if (isPlainObject(screen) && isNonEmptyString(screen.id)) {
      if (screenIds.has(screen.id)) {
        errors.push(`${path}.id: 重复页面 ID ${screen.id}`)
      }
      screenIds.add(screen.id)
    }
    if (isPlainObject(screen) && isNonEmptyString(screen.route)) {
      if (routes.has(screen.route)) {
        errors.push(`${path}.route: 重复路由 ${screen.route}`)
      } else {
        routes.set(screen.route, path)
      }
    }
    validateScreen(screen, path, stateIndex, storyIds, errors)
  })
  doc.screens.forEach((screen, index) => {
    if (isPlainObject(screen) && isNonEmptyString(screen.id)) {
      validateTransitions(screen, `screens[${index}]`, stateIndex, storyIds, errors)
    }
  })
  return errors
}

/**
 * 汇总契约里的页面、状态、流转、批注与 coverage 分布。
 * @param {object} doc - 已解析的契约对象。
 * @returns {object} 汇总结果。
 */
export function summarizeStates(doc) {
  const screens = Array.isArray(doc?.screens) ? doc.screens : []
  const types = {}
  let stateCount = 0
  let transitionCount = 0
  let annotationCount = 0
  let acRefs = 0
  let covered = 0
  let notApplicable = 0
  const rows = screens.map((screen) => {
    const states = Array.isArray(screen.states) ? screen.states : []
    const transitions = Array.isArray(screen.transitions) ? screen.transitions : []
    const annotations = Array.isArray(screen.annotations) ? screen.annotations : []
    const coverage = Array.isArray(screen.coverage) ? screen.coverage : []
    stateCount += states.length
    transitionCount += transitions.length
    annotationCount += annotations.length
    for (const state of states) {
      const type = isPlainObject(state) && isNonEmptyString(state.type) ? state.type : 'default'
      types[type] = (types[type] ?? 0) + 1
      if (Array.isArray(state?.ac)) acRefs += state.ac.length
    }
    for (const transition of transitions) {
      if (Array.isArray(transition?.ac)) acRefs += transition.ac.length
    }
    for (const row of coverage) {
      if (row?.status === 'covered') covered += 1
      if (row?.status === 'n-a') notApplicable += 1
    }
    return {
      id: screen.id,
      title: screen.title,
      states: states.length,
      transitions: transitions.length,
      annotations: annotations.length,
      coverage: `${coverage.length}/${COVERAGE_ITEMS.length}`,
    }
  })
  return {
    feature: doc?.feature,
    stories: Array.isArray(doc?.stories) ? doc.stories.length : 0,
    screens: rows.length,
    states: stateCount,
    transitions: transitionCount,
    annotations: annotationCount,
    acRefs,
    coverage: { covered, 'n-a': notApplicable },
    types,
    rows,
  }
}

/**
 * 读取并解析契约文件；读取或解析失败时抛出带路径的错误。
 * @param {string} file - ui-states.json 路径。
 * @returns {unknown} 解析后的 JSON。
 */
function loadStates(file) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    throw new Error(`读取失败: ${file} (${error.message})`, { cause: error })
  }
  try {
    return JSON.parse(text)
  } catch (error) {
    throw new Error(`JSON 解析失败: ${file} (${error.message})`, { cause: error })
  }
}

/**
 * 解析命令行参数。
 * @param {string[]} argv - 不含 node 与脚本路径的参数。
 * @returns {{command: string, states: string, json: boolean}} 参数对象。
 */
function parseArgs(argv) {
  const args = {
    command: argv[0] ?? 'help',
    states: 'ui-states.json',
    json: false,
  }
  for (let index = 1; index < argv.length; index += 1) {
    const flag = argv[index]
    if (flag === '--states') {
      args.states = requireValue(argv, (index += 1), flag)
    } else if (flag === '--json') {
      args.json = true
    } else if (flag === '-h' || flag === '--help') {
      args.command = 'help'
    } else {
      throw new UsageError(`未知参数: ${flag}`)
    }
  }
  return args
}

/**
 * 取参数值，缺失或下一个是 flag 时抛用法错误。
 * @param {string[]} argv - 参数数组。
 * @param {number} index - 值所在下标。
 * @param {string} flag - 当前 flag（用于报错）。
 * @returns {string} 参数值。
 */
function requireValue(argv, index, flag) {
  const value = argv[index]
  if (!value || value.startsWith('--')) {
    throw new UsageError(`${flag} 缺少值`)
  }
  return value
}

/**
 * 渲染人读报告。
 * @param {object} summary - summarizeStates 的结果。
 * @returns {string} 报告文本。
 */
function renderReport(summary) {
  const lines = [
    `ui-states: feature ${summary.feature ?? '（未填）'} / ${summary.screens} 个页面 / ${summary.states} 个状态 / ${summary.transitions} 条流转 / ${summary.annotations} 条批注 / ${summary.stories} 个 story / ${summary.acRefs} 条 AC 引用`,
    `coverage：covered ${summary.coverage.covered}，n-a ${summary.coverage['n-a']}`,
  ]
  for (const row of summary.rows) {
    lines.push(
      `- ${row.id}（${row.title ?? '未命名'}）：状态 ${row.states}，流转 ${row.transitions}，批注 ${row.annotations}，coverage ${row.coverage}`,
    )
  }
  const types = Object.entries(summary.types)
    .map(([type, count]) => `${type} ${count}`)
    .join('，')
  lines.push(`状态类型：${types || '无'}`)
  return `${lines.join('\n')}\n`
}

/**
 * CLI 入口；返回退出码，不在函数内调用 process.exit。
 * @param {string[]} argv - 不含 node 与脚本路径的参数。
 * @returns {number} 退出码：0 通过；1 校验失败；2 用法错误；3 I/O 错误。
 */
export function main(argv) {
  let args
  try {
    args = parseArgs(argv)
  } catch (error) {
    process.stderr.write(`${error.message}\n${HELP}\n`)
    return 2
  }
  if (args.command === 'help' || args.command === '--help' || args.command === '-h') {
    process.stdout.write(`${HELP}\n`)
    return 0
  }
  try {
    if (args.command !== 'validate' && args.command !== 'report') {
      throw new UsageError(`未知子命令: ${args.command}`)
    }
    const doc = loadStates(args.states)
    const errors = validateStates(doc, { baseDir: dirname(resolve(args.states)) })
    if (args.command === 'validate') {
      if (args.json) {
        process.stdout.write(`${JSON.stringify({ ok: errors.length === 0, errors })}\n`)
      } else if (errors.length > 0) {
        errors.forEach((error) => process.stderr.write(`${error}\n`))
      } else {
        process.stdout.write('ui-states: OK\n')
      }
      return errors.length > 0 ? 1 : 0
    }
    if (errors.length > 0) {
      if (args.json) {
        process.stdout.write(`${JSON.stringify({ ok: false, errors })}\n`)
      } else {
        errors.forEach((error) => process.stderr.write(`${error}\n`))
      }
      return 1
    }
    const summary = summarizeStates(doc)
    process.stdout.write(
      args.json ? `${JSON.stringify({ ok: true, ...summary })}\n` : renderReport(summary),
    )
    return 0
  } catch (error) {
    if (error instanceof UsageError) {
      process.stderr.write(`${error.message}\n${HELP}\n`)
      return 2
    }
    process.stderr.write(`${error.message}\n`)
    return 3
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.exit(main(process.argv.slice(2)))
}

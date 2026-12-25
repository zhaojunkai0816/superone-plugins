#!/usr/bin/env node
/**
 * gen-api-endpoints.mjs —— 从 OpenAPI 快照生成前端端点 URL 常量（语义键）。
 *
 * 真相源是仓库根 openapi.json；本脚本只做机械动作：取 paths 的键（唯一 URL 路径模板），
 * 按挂载前缀后的路径资源段分组、按 operationId 去掉分组前缀派生语义动作键，
 * 生成 `ENDPOINTS.<GROUP>.<ACTION> = URLS.<URL_KEY>` 到 `src/api/endpoints.gen.ts`。
 * 每条 path 在 URLS 里只写一次，同一 URL 的多个操作（如 usersList / usersCreate）共享引用。
 * 请求方法不进常量，由 api/client 的按方法函数决定。
 * 生成物与 schema.gen.ts 同源，禁手改；--check 不写盘，生成物与快照不一致即非零退出。
 *
 * 模板落点：项目根 `scripts/gen-api-endpoints.mjs`（从 project-scaffold 的
 * `assets/frontend/gen-api-endpoints.mjs` 原样复制）。
 *
 * 用法（在 web 包根执行，模板位于仓库根 scripts/）：
 *   node ../scripts/gen-api-endpoints.mjs --spec ../openapi.json --out src/api/endpoints.gen.ts
 *     [--prefix /api]... [--leaf operation|path] [--check]
 *
 * 命名规则：
 * - 挂载前缀：显式 --prefix（可重复，最长匹配优先）跳过；未指定时若所有路径共享同一首段且
 *   每条路径至少两段，则自动视为挂载前缀。前缀只影响键名，值始终是完整路径。
 * - 分组取剥前缀后的第一段静态路径段；语义叶子（默认 --leaf operation）取 operationId 去掉
 *   分组 camelCase 前缀后的动作（usersResetPassword -> USERS.RESET_PASSWORD），operationId
 *   缺分组前缀直接报错；--leaf path 退回路径派生（根 -> ROOT，{id} -> BY_ID）。
 * - 同组同叶撞名、首段为参数段、缺合法方法直接报错。
 *
 * 退出码：0 通过；1 生成物漂移或输入非法；2 用法错误；3 读取 / 写入失败。
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const ALL_HTTP_METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options', 'trace']
const ALLOWED_HTTP_METHODS = ['get', 'post']
const LEAF_MODES = ['operation', 'path']
const DEFAULT_SPEC = 'openapi.json'
const DEFAULT_OUT = 'src/api/endpoints.gen.ts'

const HELP = `用法:
  node scripts/gen-api-endpoints.mjs [--spec <openapi.json>] [--out <endpoints.gen.ts>] [--prefix <挂载前缀>]... [--leaf operation|path] [--check]`

/**
 * 解析命令行参数。
 *
 * @param argv 参数列表（不含 node 与脚本名）
 * @returns 解析结果 { spec, out, prefixes, leaf, check, help }
 */
function parseArgs(argv) {
  const args = {
    spec: DEFAULT_SPEC,
    out: DEFAULT_OUT,
    prefixes: [],
    leaf: 'operation',
    check: false,
    help: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--check') {
      args.check = true
    } else if (arg === '--help' || arg === '-h') {
      args.help = true
    } else if (arg === '--spec' || arg === '--out' || arg === '--prefix' || arg === '--leaf') {
      const value = argv[i + 1]
      if (!value) {
        throw new Error(`${arg} 缺少取值`)
      }
      if (arg === '--prefix') {
        args.prefixes.push(value)
      } else if (arg === '--leaf') {
        if (!LEAF_MODES.includes(value)) {
          throw new Error(`--leaf 只支持 ${LEAF_MODES.join(' / ')}：${value}`)
        }
        args.leaf = value
      } else {
        args[arg.slice(2)] = value
      }
      i += 1
    } else {
      throw new Error(`未知参数：${arg}`)
    }
  }
  return args
}

/**
 * 把路径 / 名称片段转大写下划线（camelCase / 连字符 / 分隔符分段）。
 *
 * @param text 原始片段
 * @returns 大写下划线片段
 */
function screamingSnake(text) {
  return text
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^0-9A-Za-z]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase()
}

/**
 * 把路径资源段转 camelCase，用于匹配 operationId 前缀（login-logs -> loginLogs）。
 *
 * @param segment 路径资源段
 * @returns camelCase 片段
 */
function toCamel(segment) {
  return segment
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part, index) =>
      index === 0
        ? part.charAt(0).toLowerCase() + part.slice(1)
        : part.charAt(0).toUpperCase() + part.slice(1),
    )
    .join('')
}

/**
 * 把路径拆成非空片段列表。
 *
 * @param path 路径或前缀
 * @returns 路径片段列表
 */
function pathSegments(path) {
  return path.split('/').filter(Boolean)
}

/**
 * 计算可用的挂载前缀片段列表。
 *
 * @param paths OpenAPI paths 的键列表
 * @param explicitPrefixes 命令行显式传入的前缀列表
 * @returns 前缀片段列表的列表（每项为一条前缀）
 */
function resolvePrefixes(paths, explicitPrefixes) {
  if (explicitPrefixes.length > 0) {
    return explicitPrefixes.map(pathSegments).filter((segments) => segments.length > 0)
  }
  const segmentsList = paths.map(pathSegments)
  if (segmentsList.length === 0) {
    return []
  }
  const firsts = new Set(segmentsList.map((segments) => segments[0]))
  if (firsts.size === 1 && segmentsList.every((segments) => segments.length >= 2)) {
    return [[segmentsList[0][0]]]
  }
  return []
}

/**
 * 选择当前路径命中的最长挂载前缀。
 *
 * @param segments 当前路径片段
 * @param prefixes 可用前缀片段列表
 * @returns 命中的前缀片段（无命中返回空数组）
 */
function matchPrefix(segments, prefixes) {
  let matched = []
  for (const prefix of prefixes) {
    if (prefix.length <= matched.length) {
      continue
    }
    const hit = prefix.every((part, index) => segments[index] === part)
    if (hit) {
      matched = prefix
    }
  }
  return matched
}

/**
 * 单个路径段转键片段：参数段 `{id}` -> `BY_ID`，静态段转大写下划线。
 *
 * @param segment 路径段
 * @param path 完整路径（报错用）
 * @returns 键片段
 */
function segmentKey(segment, path) {
  if (segment.startsWith('{') && segment.endsWith('}')) {
    const name = screamingSnake(segment.slice(1, -1))
    if (!name) {
      throw new Error(`路径参数段无法派生合法键：${segment}（${path}）`)
    }
    return `BY_${name}`
  }
  const key = screamingSnake(segment)
  if (!key) {
    throw new Error(`路径段无法派生合法键：${segment}（${path}）`)
  }
  return key
}

/**
 * 按路径归类到分组与路径键。
 *
 * @param path OpenAPI 路径
 * @param prefixes 可用挂载前缀片段列表
 * @returns { group, groupCamel, pathLeaf, urlKey }
 */
function classifyPath(path, prefixes) {
  const segments = pathSegments(path)
  const prefix = matchPrefix(segments, prefixes)
  const rest = segments.slice(prefix.length)
  if (rest.length === 0) {
    throw new Error(`路径缺少资源段，无法归组：${path}`)
  }
  if (rest[0].startsWith('{')) {
    throw new Error(`路径首段是参数段，无法归组：${path}（用 --prefix 跳过挂载前缀）`)
  }
  const group = screamingSnake(rest[0])
  if (!/^[A-Z][A-Z0-9_]*$/.test(group)) {
    throw new Error(`路径资源段无法派生合法分组键：${rest[0]}（${path}）`)
  }
  const leafParts = rest.slice(1).map((segment) => segmentKey(segment, path))
  const pathLeaf = leafParts.length > 0 ? leafParts.join('_') : 'ROOT'
  if (!/^[A-Z][A-Z0-9_]*$/.test(pathLeaf)) {
    throw new Error(`路径无法派生合法路径键：${pathLeaf}（${path}）`)
  }
  return { group, groupCamel: toCamel(rest[0]), pathLeaf, urlKey: `${group}_${pathLeaf}_PATH` }
}

/**
 * 校验路径对象的方法策略：只允许 GET / POST 且至少有一个操作。
 *
 * @param path OpenAPI 路径
 * @param operations 路径对象
 */
function validateOperations(path, operations) {
  if (!operations || typeof operations !== 'object') {
    throw new Error(`路径缺少操作定义：${path}`)
  }
  for (const method of ALL_HTTP_METHODS) {
    if (operations[method] && !ALLOWED_HTTP_METHODS.includes(method)) {
      throw new Error(`接口方法只允许 GET / POST，发现 ${method.toUpperCase()} ${path}`)
    }
  }
  if (!ALLOWED_HTTP_METHODS.some((method) => operations[method])) {
    throw new Error(`路径缺少 GET / POST 操作：${path}`)
  }
}

/**
 * 由 operationId 去掉分组前缀派生语义动作键，如 USERS 组的 usersResetPassword -> RESET_PASSWORD。
 *
 * @param operations 路径对象
 * @param groupCamel 分组对应的 camelCase 前缀
 * @param path 接口路径（报错用）
 * @returns 动作键（大写下划线）
 */
function actionKeys(operations, groupCamel, path) {
  const keys = []
  for (const method of ALLOWED_HTTP_METHODS) {
    const operation = operations[method]
    if (!operation) {
      continue
    }
    const operationId = operation.operationId
    if (!operationId) {
      throw new Error(`接口缺少 operationId：${method.toUpperCase()} ${path}`)
    }
    if (!operationId.startsWith(groupCamel)) {
      throw new Error(
        `operationId 未以分组前缀 ${groupCamel} 开头：${method.toUpperCase()} ${path}（operationId=${operationId}）`,
      )
    }
    const suffix = operationId.slice(groupCamel.length)
    if (!/^[A-Z0-9]/.test(suffix)) {
      throw new Error(
        `operationId 无法在分组前缀 ${groupCamel} 后派生动作键：${method.toUpperCase()} ${path}（operationId=${operationId}）`,
      )
    }
    const leaf = screamingSnake(suffix)
    if (!/^[A-Z][A-Z0-9_]*$/.test(leaf)) {
      throw new Error(`operationId 无法派生合法动作键：${operationId}`)
    }
    keys.push(leaf)
  }
  return keys
}

/**
 * 从 OpenAPI 快照构造 endpoints.gen.ts 全文。
 *
 * @param spec 解析后的 OpenAPI 快照对象
 * @param spec.paths OpenAPI paths 映射
 * @param options 可选项
 * @param options.prefixes 显式挂载前缀列表（可空，空则自动探测公共首段）
 * @param options.leaf 叶子键来源：operation（默认，语义 operationId）或 path（路径派生）
 * @returns 生成的 TypeScript 源码
 */
export function buildEndpointsSource(spec, options = {}) {
  if (!spec || typeof spec !== 'object' || !spec.paths || typeof spec.paths !== 'object') {
    throw new Error('openapi.json 缺少 paths')
  }
  const leafMode = options.leaf || 'operation'
  if (!LEAF_MODES.includes(leafMode)) {
    throw new Error(`未知叶子键模式：${leafMode}`)
  }
  const paths = Object.keys(spec.paths)
  const prefixes = resolvePrefixes(paths, options.prefixes || [])
  const urls = new Map()
  const groups = new Map()
  for (const path of paths) {
    const operations = spec.paths[path]
    validateOperations(path, operations)
    const { group, groupCamel, pathLeaf, urlKey } = classifyPath(path, prefixes)
    if (urls.has(urlKey)) {
      throw new Error(`路径常量键撞名：${urlKey}（${path} 与 ${urls.get(urlKey)}）`)
    }
    urls.set(urlKey, path)
    const leaves = leafMode === 'operation' ? actionKeys(operations, groupCamel, path) : [pathLeaf]
    if (!groups.has(group)) {
      groups.set(group, new Map())
    }
    const groupLeaves = groups.get(group)
    for (const leaf of leaves) {
      if (groupLeaves.has(leaf)) {
        const existingUrlKey = groupLeaves.get(leaf)
        throw new Error(
          `端点常量键撞名：${group}.${leaf}（${path} 与 ${urls.get(existingUrlKey)}）`,
        )
      }
      groupLeaves.set(leaf, urlKey)
    }
  }
  const urlLines = ['const URLS = {']
  for (const urlKey of [...urls.keys()].sort()) {
    const path = urls.get(urlKey).replace(/'/g, "\\'")
    urlLines.push(`  ${urlKey}: '${path}',`)
  }
  urlLines.push('} as const')
  const endpointLines = ['export const ENDPOINTS = {']
  for (const group of [...groups.keys()].sort()) {
    endpointLines.push(`  ${group}: {`)
    const leaves = groups.get(group)
    for (const leaf of [...leaves.keys()].sort()) {
      endpointLines.push(`    ${leaf}: URLS.${leaves.get(leaf)},`)
    }
    endpointLines.push('  },')
  }
  return [
    '/**',
    ' * auto-generated by scripts/gen-api-endpoints.mjs from openapi.json — do not edit.',
    ' * 结构：ENDPOINTS.<GROUP>.<ACTION> = URLS.<URL_KEY>；分组取路径资源段，动作取 operationId 去掉分组前缀',
    ' * （如 usersList -> USERS.LIST）；同一 URL 的多操作共享 URLS 中的一条路径常量。',
    ' * 生成命令：openapi:gen（package.json scripts）',
    ' */',
    "import type { paths } from '@/api/schema.gen'",
    '',
    '/** 唯一 URL 路径模板：每条 path 只写一次，供同 URL 的多个操作共享。 */',
    ...urlLines,
    '',
    '/** 接口端点 URL 常量：语义键来自 operationId，值为契约里的完整路径模板；方法由 api/client 的按方法函数决定。 */',
    ...endpointLines,
    '} as const satisfies Record<string, Record<string, keyof paths>>',
    '',
  ].join('\n')
}

/**
 * CLI 入口。
 *
 * @returns 退出码
 */
function main() {
  let args
  try {
    args = parseArgs(process.argv.slice(2))
  } catch (err) {
    console.error(`[FAIL] ${err.message}`)
    console.error(HELP)
    return 2
  }
  if (args.help) {
    console.log(HELP)
    return 0
  }

  let spec
  try {
    spec = JSON.parse(readFileSync(resolve(args.spec), 'utf8'))
  } catch (err) {
    console.error(`[FAIL] 读取或解析 ${args.spec} 失败：${err.message}`)
    return 3
  }

  let content
  try {
    content = buildEndpointsSource(spec, { prefixes: args.prefixes, leaf: args.leaf })
  } catch (err) {
    console.error(`[FAIL] ${err.message}`)
    return 1
  }

  const outPath = resolve(args.out)
  if (args.check) {
    if (!existsSync(outPath)) {
      console.error(`[FAIL] 生成物不存在：${args.out}`)
      return 1
    }
    if (readFileSync(outPath, 'utf8') !== content) {
      console.error(`[FAIL] 生成物过期：${args.out} 与 ${args.spec} 不一致，运行 openapi:gen`)
      return 1
    }
    console.log(`[PASS] ${args.out} 与 ${args.spec} 一致`)
    return 0
  }

  try {
    writeFileSync(outPath, content, 'utf8')
  } catch (err) {
    console.error(`[FAIL] 写入 ${args.out} 失败：${err.message}`)
    return 3
  }
  console.log(`[PASS] 已生成 ${args.out}`)
  return 0
}

process.exitCode = main()
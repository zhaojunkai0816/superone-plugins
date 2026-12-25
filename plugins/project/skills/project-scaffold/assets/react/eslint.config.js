// eslint.config.js —— 前端 lint 基线（flat config；目录与页面框架按项目实际改，方向语义不变）
import js from '@eslint/js'
import eslintComments from '@eslint-community/eslint-plugin-eslint-comments'
import query from '@tanstack/eslint-plugin-query'
import vitest from '@vitest/eslint-plugin'
import betterTailwindcss from 'eslint-plugin-better-tailwindcss'
import boundaries from 'eslint-plugin-boundaries'
import checkFile from 'eslint-plugin-check-file'
import importPlugin from 'eslint-plugin-import'
import jestDom from 'eslint-plugin-jest-dom'
import jsdoc from 'eslint-plugin-jsdoc'
import jsxA11y from 'eslint-plugin-jsx-a11y'
import noUnsanitized from 'eslint-plugin-no-unsanitized'
import prettierConfig from 'eslint-config-prettier'
import react from 'eslint-plugin-react'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import reactYouMightNotNeedAnEffect from 'eslint-plugin-react-you-might-not-need-an-effect'
import regexp from 'eslint-plugin-regexp'
import simpleImportSort from 'eslint-plugin-simple-import-sort'
import sonarjs from 'eslint-plugin-sonarjs'
import testingLibrary from 'eslint-plugin-testing-library'
import unicorn from 'eslint-plugin-unicorn'
import globals from 'globals'
import tseslint from 'typescript-eslint'

import { DESIGN_IMPORT_PATTERNS, DESIGN_SYNTAX_RULES } from './eslint.design-rules.mjs'

// 共享层类型：跨页共享基建；全部类型之间可互引，禁引 pages
const SHARED_TYPES = [
  'api',
  'components',
  'hooks',
  'layouts',
  'lib',
  'stores',
  'styles',
  'theme',
  'types',
  'utils',
]

// 架构红线（导入类）：请求只在 api/ 层；Query 调用只在 hooks 层；页面域不互引
const PAGE_IMPORT_BAN = {
  group: ['@/pages/*'],
  message: '页面内部文件用相对路径引用本页，禁止引用 @/pages/*（含自身 index.ts，防循环依赖）',
}
const AXIOS_BAN = {
  group: ['axios', 'axios/*'],
  message: '请求只在 src/api/ 层发起；UI 与 hooks 经 api/ 函数 + Query hooks。',
}
const QUERY_IMPORT_BAN = {
  group: ['@tanstack/react-query'],
  importNames: [
    'useQuery',
    'useInfiniteQuery',
    'useQueries',
    'useSuspenseQuery',
    'useMutation',
    'useQueryClient',
  ],
  message: 'useQuery / useMutation 只在 hooks 层（src/hooks、src/pages/*/hooks）使用；组件经 useXxx hook 取数。',
}
const FEATURES_BAN = {
  group: ['@/features/*'],
  message: '禁建 src/features/；页面域放 src/pages/<domain>/。',
}

const restrictedImports = (patterns = [], paths = []) => [
  'error',
  {
    patterns: [...DESIGN_IMPORT_PATTERNS, ...patterns],
    ...(paths.length > 0 ? { paths } : {}),
  },
]

// 架构红线（语法类）
const QUERY_SYNTAX_RULES = [
  {
    selector:
      "CallExpression[callee.name=/^use(Query|InfiniteQuery|Queries|SuspenseQuery)$/] > ObjectExpression > Property[key.name='queryKey'][value.type='ArrayExpression']",
    message: 'queryKey 必须引用 query-keys.ts 工厂，禁内联数组字面量。',
  },
  {
    selector:
      "CallExpression[callee.name=/^use(Query|InfiniteQuery|Queries|SuspenseQuery)$/] > ObjectExpression > Property[key.name=/^(staleTime|gcTime|retry|refetchOnWindowFocus|refetchOnReconnect|refetchInterval)$/]",
    message:
      '查询默认策略集中在 src/api/query-client.ts，组件与 hook 不单独覆盖；确需覆盖时写 eslint-disable 并注明理由。',
  },
]
const FETCH_SYNTAX_RULES = [
  {
    selector: "CallExpression[callee.name='fetch']",
    message: '请求只在 src/api/ 层发起；经 api/ 函数 + Query hooks 取数。',
  },
  {
    selector: "CallExpression[callee.object.name='window'][callee.property.name='fetch']",
    message: '请求只在 src/api/ 层发起；经 api/ 函数 + Query hooks 取数。',
  },
]
const INDEX_SYNTAX_RULES = [
  { selector: 'ExportAllDeclaration', message: '禁 export *；页面出口显式命名导出。' },
  {
    selector: 'ExportNamedDeclaration:not([source])',
    message: 'index.ts 只做 re-export，禁在出口文件声明本地符号。',
  },
]

const TEST_FILES = ['src/**/*.test.{ts,tsx}', 'tests/**/*.{ts,tsx}']

export default [
  // 构建 / 覆盖率 / OpenAPI 生成物不参与 lint（生成物禁手改，重生成即可再制）
  {
    ignores: [
      'dist/',
      'coverage/',
      'src/styles/generated/',
      'src/api/schema.gen.ts',
      'src/api/endpoints.gen.ts',
    ],
  },
  // ESLint 官方推荐规则
  js.configs.recommended,
  // TypeScript 推荐规则（含 TS 解析器）
  ...tseslint.configs.recommended,
  // 类型感知规则（仅业务 TS/TSX）：strict 档（浮空 Promise、误用 Promise、废弃 API、多余条件等）
  ...tseslint.configs.strictTypeChecked.map((config) => ({
    ...config,
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
  })),
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      // 事件回调的 void 箭头简写是惯用写法；模板插值允许数字
      '@typescript-eslint/no-confusing-void-expression': [
        'error',
        { ignoreArrowShorthand: true },
      ],
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },
  // React 规则（jsx-key / no-unknown-property / no-danger 等）
  react.configs.flat.recommended,
  react.configs.flat['jsx-runtime'],
  // TS 项目由类型系统管 props，不跑 prop-types
  { rules: { 'react/prop-types': 'off' } },
  // Hooks 规则（依赖数组、调用位置）
  reactHooks.configs.flat['recommended-latest'],
  // Fast Refresh 约束：组件文件只导出组件
  reactRefresh.configs.vite,
  // 可访问性：jsx-a11y 推荐规则
  {
    ...jsxA11y.flatConfigs.recommended,
    rules: {
      ...jsxA11y.flatConfigs.recommended.rules,
      // 对话框 / 表单首输入项自动聚焦属有意设计
      'jsx-a11y/no-autofocus': 'off',
    },
  },
  // TanStack Query 官方规则：exhaustive-deps / 禁解构结果 / 稳定 queryClient 等
  ...query.configs['flat/recommended'],
  // 禁悄悄绕过门禁：eslint-disable 必须带 -- 理由
  {
    plugins: { '@eslint-community/eslint-comments': eslintComments },
    rules: {
      ...eslintComments.configs.recommended.rules,
      '@eslint-community/eslint-comments/require-description': 'error',
    },
  },
  {
    languageOptions: {
      globals: globals.browser,
    },
    settings: {
      react: { version: 'detect' },
    },
  },
  // 注释门：导出函数 / hook / 组件 / 类必须有 JSDoc 与描述
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    ignores: ['src/pages/*/index.ts'],
    ...jsdoc.configs['flat/recommended-typescript'],
    rules: {
      'jsdoc/require-jsdoc': [
        'error',
        {
          publicOnly: true,
          require: {
            FunctionDeclaration: true,
            MethodDefinition: true,
            ClassDeclaration: true,
            ArrowFunctionExpression: false,
            FunctionExpression: false,
          },
          contexts: ['ExportDefaultDeclaration', 'ExportNamedDeclaration'],
        },
      ],
      'jsdoc/require-description': 'error',
      'jsdoc/check-param-names': 'error',
      'jsdoc/check-tag-names': 'error',
      'jsdoc/no-blank-block-descriptions': 'error',
      'jsdoc/tag-lines': ['error', 'any', { startLines: 1 }],
      'jsdoc/no-types': 'error',
    },
  },
  // 架构边界：分层方向、页面域互引、循环依赖、参数上限（tsconfig 路径解析支撑 @/ 别名）
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', '**/__tests__/**'],
    plugins: { boundaries, import: importPlugin },
    settings: {
      'import/resolver': { typescript: { project: './tsconfig.json' } },
      'boundaries/include': ['src/**/*.{ts,tsx}'],
      'boundaries/elements': [
        { type: 'page', pattern: 'src/pages/*', partialMatch: false },
        ...SHARED_TYPES.map((type) => ({
          type,
          pattern: `src/${type}`,
          partialMatch: false,
        })),
        { type: 'router', pattern: 'src/router', partialMatch: false },
      ],
    },
    rules: {
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          message:
            '{{from.element.type}} 禁止依赖 {{to.element.type}}——跨域共享先提顶层，页面内部走相对路径',
          policies: [
            {
              from: { element: { type: 'page' } },
              allow: { to: { element: { types: SHARED_TYPES } } },
            },
            {
              from: { element: { types: SHARED_TYPES } },
              allow: { to: { element: { types: SHARED_TYPES } } },
            },
            {
              from: { element: { type: 'router' } },
              allow: { to: { element: { types: SHARED_TYPES } } },
            },
            {
              // router 只能走页面入口 index.ts；页面内部文件不对外暴露
              from: { element: { type: 'router' } },
              allow: { to: { element: { type: 'page', fileInternalPath: 'index.ts' } } },
            },
          ],
        },
      ],
      'import/no-cycle': ['error', { maxDepth: 1 }],
      'max-params': ['error', 4],
    },
  },
  // 业务页面与共享层（非 hooks / 非 api / 非 router）：设计红线 + 架构红线合并成同一块。
  // flat config 同规则后写覆盖先写，no-restricted-syntax / no-restricted-imports 必须只在这一块声明。
  {
    files: ['src/{pages,components,layouts,lib,stores,theme,styles,types,utils}/**/*.{ts,tsx}'],
    ignores: [
      'src/pages/*/hooks/**',
      'src/components/ui/**',
      'src/styles/generated/**',
      'src/**/*.test.{ts,tsx}',
    ],
    rules: {
      'no-restricted-imports': restrictedImports([
        PAGE_IMPORT_BAN,
        AXIOS_BAN,
        QUERY_IMPORT_BAN,
        FEATURES_BAN,
      ]),
      'no-restricted-syntax': [
        'error',
        ...DESIGN_SYNTAX_RULES,
        ...QUERY_SYNTAX_RULES,
        ...FETCH_SYNTAX_RULES,
      ],
    },
  },
  // 路由层：允许引 @/pages/*，禁请求与 Query
  {
    files: ['src/router/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': restrictedImports([AXIOS_BAN, QUERY_IMPORT_BAN, FEATURES_BAN]),
      'no-restricted-syntax': ['error', ...DESIGN_SYNTAX_RULES, ...FETCH_SYNTAX_RULES],
    },
  },
  // hooks 层：允许 @tanstack/react-query，禁直接请求；queryKey 必须走工厂
  {
    files: ['src/hooks/**/*.{ts,tsx}', 'src/pages/*/hooks/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': restrictedImports([PAGE_IMPORT_BAN, AXIOS_BAN, FEATURES_BAN]),
      'no-restricted-syntax': [
        'error',
        ...DESIGN_SYNTAX_RULES,
        ...QUERY_SYNTAX_RULES,
        ...FETCH_SYNTAX_RULES,
      ],
    },
  },
  // api 层：纯请求 / 契约 / key 工厂，不依赖 React Query；axios 允许
  {
    files: ['src/api/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': restrictedImports([PAGE_IMPORT_BAN, QUERY_IMPORT_BAN, FEATURES_BAN]),
      'no-restricted-syntax': ['error', ...DESIGN_SYNTAX_RULES],
    },
  },
  // UI 基础组件层（shadcn/ui）：不取数、不调用 Query
  {
    files: ['src/components/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': restrictedImports([AXIOS_BAN, QUERY_IMPORT_BAN, FEATURES_BAN]),
    },
  },
  // 页面出口 index.ts：纯 re-export，禁 export * 与本地声明
  {
    files: ['src/pages/*/index.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...INDEX_SYNTAX_RULES],
    },
  },
  // 测试文件：Vitest + Testing Library 规则
  {
    ...vitest.configs.recommended,
    files: TEST_FILES,
  },
  {
    ...testingLibrary.configs['flat/react'],
    files: TEST_FILES,
  },
  // 复杂度阈值（核心规则）：函数复杂度 / 嵌套 / 语句数 / 单函数行数 / 单文件类数
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', '**/__tests__/**', 'src/components/ui/**'],
    rules: {
      complexity: ['error', 15],
      'max-depth': ['error', 4],
      'max-statements': ['error', 40],
      'max-lines-per-function': ['error', { max: 150, skipBlankLines: true, skipComments: true }],
      'max-classes-per-file': ['error', 1],
    },
  },
  // 文件命名：src 下 .ts 走 kebab-case；.tsx 走 PascalCase（基础组件层 / 入口 / router 入口除外）；页面出口禁 index.tsx
  {
    files: ['src/**/*.ts'],
    plugins: { 'check-file': checkFile },
    rules: {
      'check-file/filename-naming-convention': [
        'error',
        { '**/*.ts': 'KEBAB_CASE' },
        { ignoreMiddleExtensions: true },
      ],
    },
  },
  {
    files: ['src/**/*.tsx'],
    ignores: ['src/components/ui/**', 'src/main.tsx', 'src/router/index.tsx'],
    plugins: { 'check-file': checkFile },
    rules: {
      'check-file/filename-naming-convention': [
        'error',
        { '**/*.tsx': 'PASCAL_CASE' },
        { ignoreMiddleExtensions: true },
      ],
    },
  },
  {
    files: ['src/pages/**/*.tsx'],
    plugins: { 'check-file': checkFile },
    rules: {
      'check-file/filename-blocklist': ['error', { '**/index.tsx': '*.ts' }],
    },
  },
  {
    files: ['tests/**/*.{ts,tsx}'],
    plugins: { 'check-file': checkFile },
    rules: {
      'check-file/filename-naming-convention': [
        'error',
        { '**/*.{ts,tsx}': 'KEBAB_CASE' },
        { ignoreMiddleExtensions: true },
      ],
    },
  },
  // React 副作用纪律：禁 useEffect 派生状态 / 响应事件 / 取数
  reactYouMightNotNeedAnEffect.configs.recommended,
  // 正则质量：灾难性回溯 / 冗余量词 / 无效正则
  regexp.configs['flat/recommended'],
  // 坏味道与重复：sonarjs 推荐规则
  { ...sonarjs.configs.recommended, files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'] },
  // 现代 JS 写法与常见坑：unicorn 非争议规则
  {
    ...unicorn.configs.unopinionated,
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    rules: {
      ...unicorn.configs.unopinionated.rules,
      // 设计红线选择器按 window 匹配（原生弹窗 / 整页跳转），刻意保留 window 写法
      'unicorn/prefer-global-this': 'off',
    },
  },
  // 导入 / 导出排序与重复导入
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    plugins: { import: importPlugin, 'simple-import-sort': simpleImportSort },
    rules: {
      'simple-import-sort/imports': 'error',
      'simple-import-sort/exports': 'error',
      'import/no-duplicates': 'error',
    },
  },
  // DOM XSS：innerHTML / dangerouslySetInnerHTML 必须经 sanitize
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'no-unsanitized': noUnsanitized },
    rules: {
      'no-unsanitized/property': 'error',
      'no-unsanitized/method': 'error',
    },
  },
  // React 条件渲染防空值泄漏（{count && <X/>} 会渲染 0）
  {
    files: ['src/**/*.tsx'],
    rules: {
      'react/jsx-no-leaked-render': ['error', { validStrategies: ['ternary', 'coerce'] }],
    },
  },
  // Tailwind 类名正确性：拼接类 / 冲突类 / 未知类 + 重复 / 废弃 / 规范写法
  {
    ...betterTailwindcss.configs.correctness,
    files: ['src/**/*.{ts,tsx}'],
    settings: {
      // 入口按项目实际样式入口调整
      'better-tailwindcss': { entryPoint: './src/styles/index.css' },
    },
    rules: {
      ...betterTailwindcss.configs.correctness.rules,
      'better-tailwindcss/no-duplicate-classes': 'error',
      'better-tailwindcss/no-deprecated-classes': 'error',
      'better-tailwindcss/enforce-canonical-classes': 'error',
    },
  },
  // 测试断言质量：jest-dom 推荐规则
  {
    ...jestDom.configs['flat/recommended'],
    files: TEST_FILES,
  },
  // 测试夹具里的示例 IP 是有意写死的，生产代码仍受 sonarjs/no-hardcoded-ip 约束
  {
    files: TEST_FILES,
    rules: { 'sonarjs/no-hardcoded-ip': 'off' },
  },
  // 末位关闭与 prettier 冲突的格式规则
  prettierConfig,
]
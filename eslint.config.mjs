// eslint.config.mjs —— 本仓 .mjs 的工具链机检（flat config）。
//
// 分工：格式归 prettier（.prettierrc），本文件管 eslint recommended + jsdoc 注释门——
// 有 JSDoc 的函数必须写全 @param / @returns（与 CLI 仓同一套 eslint-plugin-jsdoc 规则）。
// 范围：plugins 下自研 .mjs；第三方收录插件（upstream.json）原样收录，整目录不检。
// 测试文件放宽 jsdoc 强制项（测试函数名即规格，不为测试补样板注释）。
import js from '@eslint/js'
import jsdoc from 'eslint-plugin-jsdoc'
import globals from 'globals'

/** 第三方收录插件目录（external_plugins/ 整根收录，内容禁改 → 不进机检）。 */
const VENDORED = ['external_plugins/**']

/** 导出函数的 AST 形态：注释门只强制导出面（内部辅助函数不强制补样板注释）。 */
const EXPORTED_FUNCTION_CONTEXTS = [
  'ExportNamedDeclaration > FunctionDeclaration',
  'ExportDefaultDeclaration > FunctionDeclaration',
  'ExportNamedDeclaration > VariableDeclaration > VariableDeclarator > ArrowFunctionExpression',
  'ExportNamedDeclaration > VariableDeclaration > VariableDeclarator > FunctionExpression',
]

export default [
  {
    ignores: [
      'node_modules/**',
      ...VENDORED,
      // 构建产物（规则包 / 工具 bundle）：由 CLI 仓 esbuild 生成，不手工维护
      'plugins/*/rules/*-pack.mjs',
      'plugins/*/bin/*.cjs',
      // 插件资产模板：随项目复制/渲染的产物模板，不是本仓代码
      'plugins/**/assets/**',
    ],
  },
  js.configs.recommended,
  jsdoc.configs['flat/recommended'],
  {
    files: ['plugins/**/*.mjs', 'scripts/**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: globals.node,
    },
    rules: {
      'jsdoc/require-jsdoc': 'off',
      'jsdoc/no-defaults': 'off',
      'jsdoc/require-param': ['error', { contexts: EXPORTED_FUNCTION_CONTEXTS }],
      'jsdoc/require-returns': ['error', { contexts: EXPORTED_FUNCTION_CONTEXTS }],
    },
  },
  {
    files: ['plugins/**/tests/**/*.mjs', 'plugins/**/*.test.mjs'],
    rules: {
      'jsdoc/require-param': 'off',
      'jsdoc/require-returns': 'off',
      'jsdoc/require-param-description': 'off',
      'jsdoc/require-returns-description': 'off',
    },
  },
]

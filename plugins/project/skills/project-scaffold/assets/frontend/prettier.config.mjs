// prettier.config.mjs
/** @type {import('prettier').Config} */
export default {
  // 单行宽度：80 下换行过碎，100 兼顾可读性与 diff 噪声
  printWidth: 100,
  // 缩进 2 空格，JS/TS 生态一致
  tabWidth: 2,
  // 行尾不写分号，全仓统一，避免两种风格混用
  semi: false,
  // 字符串单引号
  singleQuote: true,
  // 多行结构尾逗号，增删末项只动一行
  trailingComma: 'all',
  // 单参数箭头函数也带括号，后续加参数 / 类型标注不改结构
  arrowParens: 'always',
  // 统一 LF，跨平台协作不产生整文件 diff
  endOfLine: 'lf',
  // Tailwind 类名按官方插件统一排序
  plugins: ['prettier-plugin-tailwindcss'],
};

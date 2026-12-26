import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import {
  buildArtifacts,
  checkArtifacts,
  main,
  renderCss,
  renderTs,
  validateTokens,
  writeArtifacts,
} from '../skills/ui/scripts/design-tokens.mjs'

const script = fileURLToPath(new URL('../skills/ui/scripts/design-tokens.mjs', import.meta.url))

function baseTokens() {
  return {
    preset: 'linear.app',
    colors: {
      primary: '#5e6ad2',
      'primary-hover': '#828fff',
      canvas: '#010102',
      'on-primary': '#ffffff',
      tint: 'rgba(94,106,210,0.08)',
    },
    typography: {
      body: {
        fontFamily: 'Geist Variable, ui-sans-serif, system-ui, sans-serif',
        fontSize: '14px',
        fontWeight: 400,
        lineHeight: 1.5,
        letterSpacing: '0',
      },
    },
    rounded: { md: '8px' },
    spacing: { md: '16px' },
    layout: { 'page-max': 'none', form: '720px' },
    density: { row: '36px', control: '32px' },
    components: {
      'button-primary': {
        backgroundColor: '{colors.primary}',
        textColor: '{colors.on-primary}',
        typography: '{typography.body}',
        rounded: '{rounded.md}',
        height: '{density.control}',
        padding: '8px 14px',
      },
    },
  }
}

function makeWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'design-tokens-'))
  writeFileSync(join(dir, 'design-tokens.json'), JSON.stringify(baseTokens()))
  return dir
}

test('valid token file passes validation', () => {
  assert.deepEqual(validateTokens(baseTokens()), [])
})

test('unknown top-level key is rejected', () => {
  const tokens = baseTokens()
  tokens.colour = { primary: '#000000' }
  assert.ok(validateTokens(tokens).some((error) => error.includes('未知顶层键: colour')))
})

test('invalid color value is rejected', () => {
  const tokens = baseTokens()
  tokens.colors.primary = 'blue'
  assert.ok(validateTokens(tokens).some((error) => error.includes('非法颜色值 blue')))
})

test('layout and density reject non-string or empty values', () => {
  const tokens = baseTokens()
  tokens.layout.form = 720
  tokens.density.row = ''
  const errors = validateTokens(tokens)
  assert.ok(errors.some((error) => error.includes('layout.form: 值必须是非空字符串')))
  assert.ok(errors.some((error) => error.includes('density.row: 值必须是非空字符串')))
})

test('unresolved component reference is rejected', () => {
  const tokens = baseTokens()
  tokens.components['button-primary'].backgroundColor = '{colors.missing}'
  assert.ok(validateTokens(tokens).some((error) => error.includes('引用不存在 {colors.missing}')))
})

test('component reference to another component is rejected', () => {
  const tokens = baseTokens()
  tokens.components.other = { backgroundColor: '{components.button-primary}' }
  assert.ok(validateTokens(tokens).some((error) => error.includes('只允许引用 colors')))
})

test('tailwind css emits theme variables and text token metadata', () => {
  const css = renderCss(baseTokens(), 'tailwind')
  assert.match(css, /--color-primary: #5e6ad2;/)
  assert.match(css, /--radius-md: 8px;/)
  assert.match(css, /--spacing-md: 16px;/)
  assert.match(css, /--layout-page-max: none;/)
  assert.match(css, /--density-row: 36px;/)
  assert.match(css, /--font-body: Geist Variable/)
  assert.match(css, /--text-body: 14px;/)
  assert.match(css, /--text-body--line-height: 1.5;/)
})

test('plain css format emits typography custom properties', () => {
  const css = renderCss(baseTokens(), 'css')
  assert.match(css, /:root \{/)
  assert.match(css, /--typography-body-font-size: 14px;/)
})

test('ts output resolves component references', () => {
  const ts = renderTs(baseTokens())
  assert.match(ts, /"backgroundColor": "#5e6ad2"/)
  assert.match(ts, /"textColor": "#ffffff"/)
  assert.match(ts, /"fontSize": "14px"/)
  assert.match(ts, /"height": "32px"/)
  assert.match(ts, /export const layout = designTokens.layout/)
  assert.match(ts, /export const density = designTokens.density/)
  assert.match(ts, /export const designTokens/)
})

test('generate writes artifacts and check passes before drift', () => {
  const dir = makeWorkspace()
  const out = join(dir, 'generated')
  const artifacts = buildArtifacts(baseTokens(), 'tailwind')
  const paths = writeArtifacts(out, artifacts)
  assert.match(readFileSync(paths.cssPath, 'utf8'), /AUTO-GENERATED/)
  assert.deepEqual(checkArtifacts(out, artifacts), [])
})

test('check reports drift after token change', () => {
  const dir = makeWorkspace()
  const out = join(dir, 'generated')
  writeArtifacts(out, buildArtifacts(baseTokens(), 'tailwind'))
  const tokens = baseTokens()
  tokens.colors.primary = '#123456'
  assert.ok(checkArtifacts(out, buildArtifacts(tokens, 'tailwind')).length > 0)
})

test('cli generate and check exit codes follow drift state', () => {
  const dir = makeWorkspace()
  const out = join(dir, 'generated')
  const generated = spawnSync(
    process.execPath,
    [script, 'generate', '--tokens', join(dir, 'design-tokens.json'), '--out', out],
    { encoding: 'utf8' },
  )
  assert.equal(generated.status, 0, generated.stderr)
  const clean = spawnSync(
    process.execPath,
    [script, 'check', '--tokens', join(dir, 'design-tokens.json'), '--out', out],
    { encoding: 'utf8' },
  )
  assert.equal(clean.status, 0, clean.stderr)

  const tokens = baseTokens()
  tokens.colors.primary = '#123456'
  writeFileSync(join(dir, 'design-tokens.json'), JSON.stringify(tokens))
  const drifted = spawnSync(
    process.execPath,
    [script, 'check', '--tokens', join(dir, 'design-tokens.json'), '--out', out],
    { encoding: 'utf8' },
  )
  assert.equal(drifted.status, 1)
  assert.match(drifted.stderr, /生成物已漂移/)
})

test('main returns usage error for unknown flag', () => {
  assert.equal(main(['validate', '--nope']), 2)
})

test('main returns io error for missing token file', () => {
  assert.equal(main(['validate', '--tokens', '/definitely/not/here.json']), 3)
})

test('validate accepts colorsDark aligned with colors and rejects misalignment', () => {
  const tokens = baseTokens()
  tokens.colorsDark = {
    primary: '#3a3f7a',
    'primary-hover': '#565db8',
    canvas: '#0b0b10',
    'on-primary': '#f5f5ff',
    tint: 'rgba(58,63,122,0.16)',
  }
  assert.deepEqual(validateTokens(tokens), [])

  const missing = baseTokens()
  missing.colorsDark = { primary: '#3a3f7a' }
  assert.ok(
    validateTokens(missing).some((e) => e.includes('colorsDark 缺少暗色值')),
    '缺键应报错',
  )

  const extra = baseTokens()
  extra.colorsDark = { ...tokens.colorsDark, bogus: '#000000' }
  assert.ok(
    validateTokens(extra).some((e) => e.includes('colorsDark 多余的键')),
    '多键应报错',
  )
})

test('renderCss appends .dark override block when colorsDark present', () => {
  const tokens = baseTokens()
  tokens.colorsDark = {
    primary: '#3a3f7a',
    'primary-hover': '#565db8',
    canvas: '#0b0b10',
    'on-primary': '#f5f5ff',
    tint: 'rgba(58,63,122,0.16)',
  }
  assert.match(renderCss(tokens, 'tailwind'), /\.dark \{/)
  assert.doesNotMatch(renderCss({ ...tokens, colorsDark: undefined }), /\.dark \{/)
})

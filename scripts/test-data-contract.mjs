import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { validateData } from './validate-data.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

test('数据契约：JSON Schema 与跨文件硬校验全部通过', () => {
  const { errors } = validateData()
  assert.deepEqual(errors, [])
})

test('数据契约：篡改 index.total.dishes 会被 validateData 抓到', () => {
  const root = mkdtempSync(join(tmpdir(), 'leleat-validate-'))
  try {
    cpSync(join(ROOT, 'public/assets/data'), join(root, 'public/assets/data'), { recursive: true })
    cpSync(join(ROOT, 'agent/schemas'), join(root, 'agent/schemas'), { recursive: true })
    cpSync(join(ROOT, 'vite.config.ts'), join(root, 'vite.config.ts'))
    cpSync(join(ROOT, '.gitignore'), join(root, '.gitignore'))
    const file = join(root, 'public/assets/data/index.json')
    const index = JSON.parse(readFileSync(file, 'utf8'))
    index.total.dishes += 1
    writeFileSync(file, JSON.stringify(index))
    const { errors } = validateData({ root })
    assert.ok(errors.some((error) => error.includes('total.dishes')))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('数据契约：早餐少于 2 种餐食会被 validateData 抓到', () => {
  const root = mkdtempSync(join(tmpdir(), 'leleat-validate-'))
  try {
    cpSync(join(ROOT, 'public/assets/data'), join(root, 'public/assets/data'), { recursive: true })
    cpSync(join(ROOT, 'agent/schemas'), join(root, 'agent/schemas'), { recursive: true })
    cpSync(join(ROOT, 'vite.config.ts'), join(root, 'vite.config.ts'))
    cpSync(join(ROOT, '.gitignore'), join(root, '.gitignore'))
    const file = join(root, 'public/assets/data/weeks/2026-W52.json')
    const week = JSON.parse(readFileSync(file, 'utf8'))
    const breakfast = week.recipes.find((entry) => entry.mealPeriod === 'breakfast')
    breakfast.dishes = breakfast.dishes.slice(0, 1)
    writeFileSync(file, JSON.stringify(week))
    const { errors } = validateData({ root })
    assert.ok(errors.some((error) => error.includes('早餐应有至少 2 种餐食')))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

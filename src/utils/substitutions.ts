import type { Allergen, Dish, SubstituteRecipe } from '../types'
import { fetchRead } from './fetchRead'

export interface Candidate {
  id: string
  name: string
  ingredients: string[]
  method: string
  tags: string[]
  replaces: string[]
  mealPeriods?: string[]
  categories?: string[]
}
export interface Selection { candidate: Candidate; confirmed: boolean }
export interface EditState {
  overrides: Record<string, Selection | null>
  custom: Candidate[]
  preferences: Record<string, string>
}
export interface SaveEdit {
  dishId: string
  selection: Selection | null
  custom?: Candidate
  restore?: boolean
  preference?: { key: string; candidateId: string | null }
}

function anonymousHeaders(key: string): Record<string, string> {
  const headers = { 'Content-Type': 'application/json', apikey: key }
  if (key.startsWith('sb_publishable_')) return headers
  try {
    const payload = key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    if (JSON.parse(atob(payload)).role === 'anon') return { ...headers, Authorization: `Bearer ${key}` }
  } catch { /* reject non-public configuration before making a request */ }
  throw new Error('替餐服务需要 Supabase publishable key 或旧版 anon key。')
}

export async function requestEdits(base: string, key: string, edit?: SaveEdit): Promise<EditState> {
  const headers = anonymousHeaders(key)
  const send = (signal: AbortSignal) => fetch(`${base.replace(/\/+$/, '')}/rest/v1/rpc/leleat_substitutions`, {
    method: 'POST',
    headers,
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal,
    body: JSON.stringify({ p_request: edit ? { action: 'save', ...edit } : { action: 'load' } }),
  })
  const response = edit ? await send(AbortSignal.timeout(12_000)) : await fetchRead(send)
  if (response.status === 401 || response.status === 403) throw new Error('替餐服务未允许匿名访问，请检查部署配置。')
  if (!response.ok) throw new Error('未能与替餐服务同步，请重试。')
  const { state } = await response.json()
  if (!isEditState(state)) throw new Error('替餐服务返回的数据无效。')
  return state
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const isEditState = (value: unknown): value is EditState => isRecord(value) && isRecord(value.overrides) && Array.isArray(value.custom) && isRecord(value.preferences)
const cacheKey = (base: string) => `leleat:substitutions:v1:${base.replace(/\/+$/, '')}`

export function readCachedEdits(base: string): EditState | null {
  try {
    const cached: unknown = JSON.parse(localStorage.getItem(cacheKey(base)) ?? 'null')
    return isEditState(cached) ? cached : null
  } catch { // Storage may be disabled or corrupted.
    return null
  }
}

export function cacheEdits(base: string, state: EditState): void {
  try { localStorage.setItem(cacheKey(base), JSON.stringify(state)) } catch { /* Keep the in-memory state. */ }
}

/** Ignore ordering, but don't transfer an override when the evidence or inferred risks change. */
export function dishFingerprint(dish: Dish): string {
  const input = JSON.stringify([dish.name.trim(), [...dish.ingredients].sort(), [...dish.riskAllergens].sort()])
  let hash = 0xcbf29ce484222325n
  for (const byte of new TextEncoder().encode(input)) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  return hash.toString(16).padStart(16, '0')
}

export function preferenceKey(dish: Dish, period: string): string {
  return `${period}:${dishFingerprint(dish)}`
}

export function asCandidate(recipe: SubstituteRecipe): Candidate {
  const { id, name, ingredients, method = '', tags, replaces, mealPeriods, categories } = recipe
  return { id, name, ingredients, method, tags, replaces, ...(mealPeriods && { mealPeriods }), ...(categories && { categories }) }
}

export function candidateRecipe(candidate: Candidate): SubstituteRecipe {
  return { ...candidate, mealPeriods: candidate.mealPeriods as SubstituteRecipe['mealPeriods'], categories: candidate.categories as SubstituteRecipe['categories'] }
}

export function candidateCanConfirm(candidate: Candidate, dish: Dish, allergens: Allergen[]): boolean {
  if (!candidate.ingredients.length || candidate.ingredients.some((item) =>
    !/\p{L}/u.test(item) || /未知|不明|未登记|未填写|未标明|未注明|未确认|待确认|待核|不详|unknown|^无$|^暂无$|^其他$|^适量$|^若干$/iu.test(item.trim()))) return false
  const normalize = (value: string) => value.normalize('NFKC').replace(/[\p{P}\s]/gu, '').toLowerCase()
  const parts = [candidate.name, ...candidate.ingredients].map(normalize)
  return dish.riskAllergens.every((id) => {
    const allergen = allergens.find((item) => item.id === id)
    return candidate.replaces.includes(id) && allergen && ![allergen.name, ...allergen.keywords].some((keyword) => {
      const key = normalize(keyword)
      if (!key) return false
      return parts.some((part) => {
        const text = id === 'milk' ? part.replace(/奶白菜|米奶|豆奶|椰奶|燕麦奶|杏仁奶/g, '') : part
        return text.includes(key)
      })
    })
  })
}

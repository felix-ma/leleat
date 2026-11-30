import type { Allergen, Dish, SubstituteRecipe } from '../types'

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

export const EDIT_TOKEN_KEY = 'leleat-edit-token'
const TOKEN = /^[0-9a-f]{64}$/

export function readEditToken(browser: Window): string {
  const hash = browser.location?.hash ?? ''
  if (!hash.startsWith('#edit=')) {
    try {
      const saved = browser.localStorage.getItem(EDIT_TOKEN_KEY) ?? ''
      return TOKEN.test(saved) ? saved : ''
    } catch { return '' }
  }
  const token = hash.slice(6)
  browser.history.replaceState(browser.history.state, '', browser.location.pathname + browser.location.search)
  if (!TOKEN.test(token)) return ''
  try { browser.localStorage.setItem(EDIT_TOKEN_KEY, token) } catch { /* available until reload */ }
  return token
}

export async function requestEdits(base: string, token: string, edit?: SaveEdit): Promise<EditState> {
  const response = await fetch(`${base.replace(/\/+$/, '')}/functions/v1/leleat-substitutions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-leleat-edit-token': token },
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(12_000),
    body: JSON.stringify(edit ? { action: 'save', ...edit } : { action: 'load' }),
  })
  if (response.status === 401 || response.status === 403) throw new Error('编辑链接无效，请重新打开有效的私密链接。')
  if (!response.ok) throw new Error('未能与替餐服务同步，请重试。')
  const { state } = await response.json()
  if (!state?.overrides || !Array.isArray(state.custom) || !state.preferences) throw new Error('替餐服务返回的数据无效。')
  return state as EditState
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

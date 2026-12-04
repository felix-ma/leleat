import type { MenuMeal } from '../types'
import { formatMonthDay } from './date'
import { confirmedSubstitute } from './menu'

/** 把一餐的「审计信息」（菜品、食材、过敏原/替餐、搭配提示）整理成可分享的纯文本。 */
export function buildMealShareText(meal: MenuMeal): string {
  const lines: string[] = []
  lines.push(`乐乐食谱 · ${formatMonthDay(meal.date)} ${meal.mealLabel}`)
  lines.push('')
  lines.push('菜品：')
  meal.dishes.forEach((dish, index) => {
    const parts: string[] = []
    if (dish.ingredients.length) parts.push(`食材：${dish.ingredients.join('、')}`)
    if (dish.allergenNames.length) parts.push(`含过敏原：${dish.allergenNames.join('、')}`)
    else if (dish.riskAllergens.length) parts.push('过敏风险待核对')
    const confirmed = confirmedSubstitute(dish)
    const recommended = confirmed || dish.recommendation.join('、')
    if (recommended) parts.push(`${confirmed ? '已确认替餐' : '推荐替餐（待核对）'}：${recommended}`)
    lines.push(`${index + 1}. ${dish.name}${parts.length ? `（${parts.join('；')}）` : ''}`)
  })
  if (meal.audit.length) {
    lines.push('')
    lines.push('搭配提示（审核）：')
    meal.audit.forEach((item) => lines.push(`· ${item}`))
  }
  lines.push('')
  lines.push('— 以上为食谱登记信息，仅供参考，请以实际交接为准。')
  return lines.join('\n')
}

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed'

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // 回退到下面的 execCommand 方案。
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

/** 优先调起系统分享面板，不支持或失败时复制到剪贴板。 */
export async function shareMealAudit(meal: MenuMeal): Promise<ShareOutcome> {
  const text = buildMealShareText(meal)
  const title = `乐乐食谱 · ${formatMonthDay(meal.date)} ${meal.mealLabel}`
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
      // 其它错误继续走复制回退。
    }
  }
  return (await copyText(text)) ? 'copied' : 'failed'
}

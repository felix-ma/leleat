# 识别后替餐推荐（大模型固化，2026-12-18 起）

新周图片经 `extract-week-menu.md` 识别、并按 allergen-substitute.md §5 标完 `riskAllergens` 之后、写 `weeks/YYYY-Www.json` 之前执行。为每个 `riskAllergens.length > 0` 的 dish 计算一个 `dishes[].recommendedSubstitute`（`substitute-library.json` 的 `name` 字符串；没有合适候选写 `null`）。它不是 `dish.substitute`（已确认的菜品专属替餐，不能改）。

## 输入

- 本轮识别出的 dishes：`name`、`ingredients`、`mealPeriod`（`breakfast` / `morningSnack` / `lunch` / `afternoonTea`）、同日同餐次的其他菜
- `dishes[].riskAllergens`（§5 的确定性匹配结果）与 `allergens.json`
- `public/assets/data/substitute-library.json` 的 `recipes`（候选唯一来源；`name` 必须完全一致）
- Supabase `leleat_substitutions` 表的 `state`（只读；配置在 `.env.production.local` 的 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`）

## 每次处理图片都先拉 Supabase 历史

调用 `leleat_substitutions` 的 `action: "load"` RPC（同 `src/utils/substitutions.ts`），得到 `state`：

- `overrides: Record<string, Selection | null>`：key 是 `${date}:${mealPeriod}:${dishFingerprint(dish)}`，`Selection.candidate.name` 是过去人工选的替餐
- `preferences: Record<string, string>`：key 是 `${mealPeriod}:${dishFingerprint(dish)}`，value 是用户点过「下次仍推荐」的候选 id
- `custom: Candidate[]`：过去人工新增的候选

`dishFingerprint(dish)` = FNV-1a 16 位十六进制，输入 `JSON.stringify([dish.name.trim(), [...dish.ingredients].sort(), [...dish.riskAllergens].sort()])`（以 `src/utils/substitutions.ts` 为准）。

先按同一个 `dishFingerprint`（同菜同配方）找历史的 `overrides` 与 `preferences`：命中的人工选择/候选 id 是本轮 `recommendedSubstitute` 的首选来源（同 mealPeriod 优先，其次最近日期）；若历史值不满足当前 `riskAllergens` 或餐次规则，不要硬套，按下面的规则另选。

## 怎么选

照 allergen-substitute.md §6.1 的规则，由大模型逐道判断：

1. 候选的 `replaces` 必须覆盖该 dish 的全部 `riskAllergens` id；候选的菜名和食材不能含过敏原。
2. 营养结构：原菜有肉/蛋/豆 → 候选 `tags` 要有 `蛋白质`，有蔬菜 → `蔬菜`，有主食 → `主食`，有水果 → `水果`。
3. 参考候选的 `usedFor`（精确命中原菜名）、`verified`、`priority`、`mealPeriods`、`categories`、`tags`。
4. 午点规则同 §6.1：午点不替补成正餐主食（`categories` 只有 `主食` 的排除，含 `点心` 的小食可以）；当天早点已给水果时午点不再给水果；同一餐不重复同候选；连两天同一餐次同候选要避开；整餐搭配（汤水/蛋白重复）同 §6.1 的降权。
5. 从 `substitute-library.json` 的 `name` 里挑一个，写入该 dish 的 `recommendedSubstitute`；没有合适候选就写 `null`。

不得改 `dish.substitute`（已确认）；不得把 Supabase 的 `state` 写进周文件（页面运行时仍会自己拉取，人工 selection 最高优先级）；只做新周，不改历史周。写完后照常 `npm run sync-variants` → `npm run catalog` → 校验 → 提交发布。

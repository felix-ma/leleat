# 分类：每条陈述的三桶归类

三类口径（用户定义，原文）：
- **A — 重复代码或类型**：文档写的正是代码/类型/schema/package.json 已有的事实 → **直接删除**。
- **B — 可通过机制强制执行**：能写成 linter、编译器检查、带类型的 API 或测试 → **转成检查，然后删文字**。
- **C — 不可再简约的主观判断**：自动化抓不住、没有唯一正确答案 → **保留候选，且仅限极简表达**。

「已转」= 本轮已落进 `scripts/validate-data.mjs` / `scripts/test-data-contract.mjs` / `npm run validate` / `npm test`；
「待转」= 分类为 B 但此轮尚未写成检查（不删除）；「留」= 已删剩的 C 候选。

## AGENTS.md（改前 44 行）

| # | 原句（截） | 类 | 处置 |
| --- | --- | --- | --- |
| 1 | 「幼儿园周食谱 + 过敏替餐的纯静态站点：Vue 3 + Vite + Tailwind...」 | A | README 第 1 段同文；留一句即可，已留 |
| 2 | 「前端只读 `public/assets/data/*.json`，不做 OCR...不写仓库」 | A | 类型/源码已说明；删 |
| 3 | 「仓库是 public、Pages 在线：任何提交的字节都可被公开下载，历史提交也是...」 | C | 留 |
| 4 | 「图片与文案里不出现幼儿园全名、班级、老师或儿童姓名、电话；文档统一用 XX幼儿园 占位」 | C | 留 |
| 5 | 「原图只放 /tmp；public/assets/images/ 只放裁好的版本；已发布 YYYYMMDD-*.jpg 不改名」 | B | 已转（sourceImage 存在性/文件名规则在 validate-data.mjs）；文字压成 1 行 |
| 6 | 「只改数据与图片：不动前端布局、不动 vite.config.ts 的 base、不动 JSON 引用路径」 | B | 已转（base 断言、validate 全量校验）；留 1 句 |
| 7 | 「改完就发布：git commit 并 git push origin main；涉图/涉数据再 npm run deploy」 | C | 留 |
| 8 | 「Python 管理端工具统一装在项目级 .venv，用 ./.venv/bin/python 调用...requirements.txt」 | A | README「Python 管理端工具：项目级 venv」同文；改为 pointer |
| 9 | 「系统级软件（LibreOffice / 中文字体 / poppler）由 apt-get 装到系统...」 | A | README「系统级依赖」同文；改为 pointer |
| 10 | 「不能提交的东西（API Key、原始未脱敏图、.agent-out/、.venv/、缓存）不要写进工作区」 | B | 已转：.gitignore 必含项 + git ls-files 禁区（validate-data.mjs） |
| 11 | 「常用命令」4 行 npm script 表（build/deploy/catalog/split） | A | package.json `scripts` 是唯一真源；删表，只剩 3 行机械检查入口 |
| 12 | 「文档地图」7 行表 + 「原编号 §N」列 | C | 留（已去「原编号」冗余列） |
| 13 | 「一次换图的标准路径：...」 | C | 留 |
| 14 | 「边界：不做识别时不要读识别类文档；agent/ 里没有的内容就是没有定过，先问」 | C | 留 |
| 15 | 「详细规范按任务拆在 agent/ 下，用到哪份读哪份，不要一次性全读」 | C | 留 |

## agent/data-merge.md §9.1（改前 14 条硬校验，已整块删）

14 条全部是 **B**，逐条对应现已写入 `scripts/validate-data.mjs` 的断言：
JSON Schema（7 文件）、周一到周五、每天 4 餐次、isoWeek 一致、菜品名非空/食材≥1、
riskAllergens ∈ allergens.json、sourceImage 存在、date+mealPeriod 唯一、index 汇总一致、
dish-catalog 的 occurrences/variantId、primaryBasis frequency needsReview、ingredient-index total/hits、
substitute-library schema 与 replaces、settings.supplements 非空。→ 已转，文字删。
其余 §7–§8 的「必填映射/稳定键/幂等」多为 A（schema+代码）或待转 B；§9.3 人工复核为 C。

## agent/acceptance.md（§13–§14）

| 原句（截） | 类 | 处置 |
| --- | --- | --- |
| 「验收样例 A / B ...」逐日断言表 | B | 待转；本轮 validate 的 JSON Schema/跨文件检查覆盖其中结构断言 |
| 「验收断言」命令与阈值 | B | 待转（`npm run validate` / `npm test` 是入口） |
| 「14. 缓存、安全与边界」隐私/泄密判断 | C | 留（极简） |

## agent/allergen-substitute.md（§5–§6）

| 原句（截） | 类 | 处置 |
| --- | --- | --- |
| 「riskAllergens id 必须存在于 allergens.json」等 | B | 已转入 validate-data.mjs |
| 5.2 匹配规则、6.1 优先级表（0 到 100 分值、优先级比较） | B | 待转（可写 `selectSubstitute` 的纯函数 + 单测） |
| 6.4 识别后推荐固化（2026-12-18） | C | 留 |
| 「双重过敏原...」例外 | C | 留 |

## agent/images.md（§10）

| 原句（截） | 类 | 处置 |
| --- | --- | --- |
| 「10.1 命名与压缩：宽度/大小上限/文件名正则」 | B | 部分已转（validate 的 sourceImage）；待转完整 |
| 「10.2 脱敏裁剪（纯像素）」与 10.4 隐私判断 | C | 留 |
| 「10.5 历史旧图补救」5 步命令 | C/A | 留（操作知识） |
| 「10.6 边界」 | C | 留 |

## agent/publish.md（§11–§12）

- 「11.1 默认就是发布 … git push origin main」→ C，留。
- 「11.2 前置检查、11.3 提交信息、11.4 推送流程」→ B（可脚本断言），待转。
- 「12. 建议 CLI 契约」6 段子命令/flag/退出码 → B 待转（contract test），留一句 pointer。

## agent/recognition.md、两份 prompts、agent/README.md、README.md、supabase/README.md

- recognition.md：版式观察、流水线流程、中间结果例子 → 主要是 C（知识/提示）；字段结构重复 schema 的部分是 A。
- prompts 两份共 8.5 KB：提示词正文 → C（只能留候选；本轮未改）。
-  `agent/README.md` / `README.md` / `supabase/README.md`：目录树、schema 字段表大量与 JSON schema/类型重复 → A；
  命令/环境说明与 package.json 重复 → A；留下的「为什么是 JSON」「浏览器缓存」等 → C。

## 汇总（本轮判定）

| 类 | 处理 |
| ---: | --- |
| A | 直接删（本轮已删 AGENTS 的命令表、README 复述、data-merge 重复项） |
| B | 已转 `scripts/validate-data.mjs`（约 40 条断言）+ `scripts/test-data-contract.mjs`（2 条契约回归）+ `npm run validate`/`npm test`；文字已删（data-merge 9.1）或待转（其余标待转） |
| C | 保留候选，极简；本轮不删除（消融中保留） |

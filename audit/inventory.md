# 盘点：面向智能体的非结构化文本（Leleat）

快照：审计前 `f74a9bd`（2026-12-18）。范围：仓库内全部被 Git 跟踪的 Markdown。
仓库无 `SKILL.md` / skills 目录 / `.claude` / `.cursor` / 独立规则文件；本仓库没有技能文件。
（宿主注入的 `~/.dsh/AGENTS.md`、`~/.agents/AGENTS.md` 不属于本仓库，未计入、未修改。）

| 文件 | 审计前字节 | 行数 | 审计后字节 | 行数 | 主要归类 |
| --- | ---: | ---: | ---: | ---: | --- |
| `AGENTS.md` | 3343 | 44 | 1930 | 36 | 混合：C 为主，少量 B/A |
| `README.md` | 26704 | 542 | 26704 | 542 | A 多（把代码重复成表）、C 少量 |
| `agent/README.md` | 6278 | 57 | 6278 | 57 | 索引/历史（A + C） |
| `agent/acceptance.md` | 2387 | 68 | 2387 | 68 | B（断言）、C（边界） |
| `agent/allergen-substitute.md` | 10907 | 145 | 10907 | 145 | B 规则 + C 候选 |
| `agent/data-merge.md` | 19857 | 349 | 18439 | 334 | B 为主（§9.1 已机械化） |
| `agent/images.md` | 6524 | 116 | 6524 | 116 | B 规则 + C 隐私判断 |
| `agent/prompts/calc-substitute-recommendations.md` | 3304 | 34 | 3304 | 34 | C（提示词） |
| `agent/prompts/extract-week-menu.md` | 5194 | 151 | 5194 | 151 | C（提示词/示例） |
| `agent/publish.md` | 4977 | 121 | 4977 | 121 | B（CLI 契约）+ C |
| `agent/recognition.md` | 8888 | 201 | 8888 | 201 | C（版式/流水线） |
| `supabase/README.md` | 2807 | 21 | 2807 | 21 | 接口说明（A/C） |
| **合计** | **101170** | **1830** | **98339** | **1791** | |

## 增量记录

- `AGENTS.md`：3343 → 2248 → 1930 字节（盲法后按 `scorecard.md` 只留 3 份领域文档的地图，再 −318）。
  删除与 `package.json`/README 重复的命令表、README 已写的 venv 重建细节；只留自动化抓不住的判断 +
  三行机械检查入口 + 精简文档地图。
- `agent/data-merge.md`：19857 → 18439 字节（−1418，−7.1%）。§9.1 的 14 条硬校验列表整块删掉，
  改写为指向 `scripts/validate-data.mjs` / `scripts/test-data-contract.mjs` 的一句话。
- 盲法评分后按预登记只保留 B 的 4 份（AGENTS.md、agent/data-merge.md、agent/allergen-substitute.md、
  agent/acceptance.md）；其余 8 份判为未通过，已从根 AGENTS.md 的文档地图移除（文件保留为人工文档）。
  逐条归类见 `classification.md`，最终判定见 `scorecard.md` §5。
- 不在 Markdown 里但属「面向智能体文本」：`package.json` 的 script 名与命令注释、schema 的 JSON description。
  前者是代码真源（不再在文档里抄）；后者是机器 schema 的一部分，留。

## 常驻注入（非仓库文件，仅记录）

每次会话的 system-reminder 还注入了 `~/.dsh/AGENTS.md`（约 5.6 KB）、`~/.agents/AGENTS.md`（约 0.5 KB）
和一份 `AGENTS.md`。前两份不在仓库，无法改；后者就是仓库根文件。所有消融子会话同样收到这三份（见 `scorecard.md`「信息泄漏审计」）。

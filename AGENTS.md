# Leleat（乐乐食谱）Agent 上下文

幼儿园周食谱 + 过敏替餐的纯静态站点：Vue 3 + Vite + Tailwind，GitHub Pages 托管。
前端只读 `public/assets/data/*.json`，不做 OCR、不调视觉模型、不写仓库。

本文件只放自动化抓不住、但每次动手必须遵守的约束。明细按任务读一份 `agent/` 文档。

## 约束（判断类，自动化抓不住）

- 仓库是 **public**、Pages 在线：任何提交的字节都可被公开下载，历史提交也是。按这个前提判断能不能写。
- 图片与文案里不出现幼儿园全名、班级、老师或儿童姓名、电话；文档统一用 `XX幼儿园` 占位。
- 原图只放 `/tmp`；`public/assets/images/` 只放裁好的版本；已发布的 `YYYYMMDD-*.jpg` 不改名。
- 只改数据与图片：不动前端布局、不动 `vite.config.ts` 的 `base`、不动 JSON 引用路径。
- **改完就发布**：`git commit` 并 `git push origin main`；涉图/涉数据再 `npm run deploy`。不留在工作区等确认。
- 环境：Python 工具用 `./.venv/bin/python`（重建见 README）；系统级依赖见 README。
- 没有写进 `agent/` 的规则就是没有定过：先问，别自己定。

## 机械检查（先跑，失败就别写）

```bash
npm run validate   # JSON Schema + 跨文件硬校验（scripts/validate-data.mjs）
npm test           # 组件 + 数据契约测试
npm run build
```

命令定义在 `package.json` 的 scripts；`validate` 的断言就是数据规则清单。

## 文档地图（按任务读一份）

| 任务 | 读哪份 |
| --- | --- |
| 过敏原标记、替餐匹配 | `agent/allergen-substitute.md` |
| 写 `weeks/*.json` + `index.json`、合并、校验复核 | `agent/data-merge.md` |
| 验收断言、缓存与隐私边界 | `agent/acceptance.md` |

（盲法消融后仅保留这 3 份领域文档 + 本文件；淘汰清单见 `audit/scorecard.md`。）

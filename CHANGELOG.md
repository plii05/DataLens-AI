# 更新记录 / Changelog

## 1.1.0 · 2026-12-15

- 采购总览区分交付量、历史重合和整改后预计增量。报价比较按净新增成本判断，预算沙盘可试算下一次覆盖提升。
- 保存组合时保留报价和结算明细。报告预览、Markdown、决策 JSON 和训练包引用同一已应用组合。决策 JSON 升至 schema 2，以评测题数量和历史库摘要替代原始内容。
- 训练导出显示采样后的实际数量和缺口，按问题组限制验证集来源。加入 SHA-256 清单与离线校验命令。
- 更新中英文案例、工作台截图、敏感记录入口与源码下载，发布前自动检查浏览器流程。

The workbench now compares net-new unit costs, previews the next budget threshold and saves price snapshots. Decision JSON schema 2 replaces raw benchmark prompts and inventory rows with counts and inventory metadata. Training exports distinguish purchased and delivered rows. Use `python -m datalens verify` with the ZIP path to check the contents and prompt split. GitHub Pages builds a downloadable source archive and runs Chromium checks before publication.

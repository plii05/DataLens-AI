# 更新记录 / Changelog

## 主分支修复 / Fixes on main

- 预算推荐和补采缺口按默认过滤后的可训练数量计算，保留原有合同计价和已保存的报价。
- ChatML 重新导入时根据导出标记恢复指令和上下文，短评测题可独立匹配。
- 供应商历史和逐批趋势按原始交付行统一统计精确和连续 13 词元命中。

Purchase recommendations now use default training eligibility while quotes retain contracted quantities. ChatML reimports restore the prompt boundary. Supplier history and trends count each matching row once across exact and 13-token matches.

## 1.2.0 · 2026-12-15

- 常规问题 CSV 脱敏，训练和验证文件强制隔离精确与连续 13 词元匹配。离线校验器核对隔离清单与逐条来源。
- 支持重新导入 ShareGPT 对话和保留 Alpaca 上下文。
- 加入 [SQuAD 1.1 验证](docs/squad.md)、三种采购策略对比和[供应商逐批趋势](docs/solver.md)。真实数据质检与模拟采购分别展示。

Issue CSVs redact sensitive data and evaluation matches. The training pipeline quarantines exact and 13-token matches and checks their provenance offline. ShareGPT and Alpaca imports preserve context. The workbench now includes a reproducible SQuAD audit, three purchase strategies and supplier delivery histories.

## 1.1.0 · 2026-12-15

- 采购总览区分交付量、历史重合和整改后预计增量。报价比较按净新增成本判断，预算沙盘可试算下一次覆盖提升。
- 保存组合时保留报价和结算明细。报告预览、Markdown、决策 JSON 和训练包引用同一已应用组合。决策 JSON 升至 schema 2，以评测题数量和历史库摘要替代原始内容。
- 训练导出显示采样后的实际数量和缺口，按问题组限制验证集来源。加入 SHA-256 清单与离线校验命令。
- 更新中英文案例、工作台截图、敏感记录入口与源码下载，发布前自动检查浏览器流程。

The workbench now compares net-new unit costs, previews the next budget threshold and saves price snapshots. Decision JSON schema 2 replaces raw benchmark prompts and inventory rows with counts and inventory metadata. Training exports distinguish purchased and delivered rows. Use `python -m datalens verify` with the ZIP path to check the contents and prompt split. GitHub Pages builds a downloadable source archive and runs Chromium checks before publication.

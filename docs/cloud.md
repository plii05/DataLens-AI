# 浏览器查询引擎与行级差异

Cloud Demo Mode 在当前浏览器的 Web Worker 中运行规则扫描。对批次应用筛选时，同源加载固定版本 DuckDB-Wasm 1.29.0，在临时表中按场景、回答 Unicode 字符数、重复标记、PII 或问题类别组合查询。首次查询按需下载约 7.6 MiB 的压缩引擎，后续筛选共享该批次的内存表。SQL 使用绑定参数，表中存储行号、意图编码、字符数和问题位图，筛选期间无需上传样本。结果显示使用的引擎。若运行环境无法加载 Wasm，Web Worker 使用相同条件进行 JavaScript 筛选，并显示实际执行方式。

清洗预览可展开前 12 个变更，逐字段对照删除的行或实际替换值。原值中的常见敏感模式在显示前遮盖。完整行号、原因与规则版本可下载用于复核。在独立示例中确认会更新示例数据，在任务批次中确认会产生新的候选版本。

## 万行 JSONL 深度扫描基准

使用与浏览器相同的质量扫描模块，测量 10,000 行标准英文工单数据的深度规则计算。固定四个场景，五个评测指令，默认估算长度阈值 4,096。原始文件 1,547,165 字节，检测到 499 条精确重复和 9,358 条近似重复。此次数来自大量共享固定工单模板的合成语料。

| 操作 | 三次耗时（毫秒） | 中位数（毫秒） |
|---|---|---:|
| 读取与 JSONL 解析 | 24、16、10 | 16 |
| 执行 quality-scan/1.0 | 911、783、680 | 783 |

环境为 Linux x86-64，Intel Xeon Platinum 8573C，Node v24.22.3。每次使用独立进程，峰值 RSS 为 135.4–139.3 MiB。扫描涵盖规范化精确去重、MinHash + LSH 候选检索和 Jaccard 复核、连续 13-gram 重合、规则敏感信息检测及长度统计。计时排除样本生成、Wasm 首次加载、SQL 查询、界面绘制和模型推理。

在项目根目录运行以下命令复测。

```bash
python scripts/bench_jsonl.py sample-10k.jsonl --rows 10000
node scripts/bench_deep.mjs sample-10k.jsonl
```

## 依赖与授权

自托管资源位于 `dist/vendor/duckdb`。原始 Wasm 来自 `@duckdb/duckdb-wasm@1.29.0` 的 `dist/duckdb-mvp.wasm`，使用 gzip -n -9 压缩。以 esbuild 0.24.2 的 bundle、minify、platform=browser、format=esm 和 legal-comments=eof 选项打包官方 blocking ESM 入口及 Apache Arrow 17.0.0，可在隔离的模块 Worker 内运行。打包后的数据库 JS 和压缩二进制的 SHA-256 分别为 `ea54099dad99cc4eb0b942a6a0021e4feb0ae5b4cd955dd001921f363d62799d` 与 `f7e26b82553c5d730071f2a19d3abab2574e3a4dc922d1547ab0d8175d38d6d6`。DuckDB、Apache Arrow、FlatBuffers 和 tslib 的许可证与声明随发行文件提供。

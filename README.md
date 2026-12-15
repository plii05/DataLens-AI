# DataLens AI

[English](README.en.md) · [在线工作台](https://plii05.github.io/DataLens-AI/) · [下载项目源码](https://plii05.github.io/DataLens-AI/downloads/datalens-ai.zip) · [更新记录](CHANGELOG.md)

[![CI](https://github.com/plii05/DataLens-AI/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/plii05/DataLens-AI/actions/workflows/ci.yml) [![GitHub Pages](https://github.com/plii05/DataLens-AI/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/plii05/DataLens-AI/actions/workflows/pages.yml)

DataLens AI 帮助训练数据采购团队验收供应商交付、比较每条新增样本的成本，并导出可追溯的训练集。

**报价最低的批次，值得先买吗？** 在内置的客服数据模拟案例里，A 报价 20 美元，交付 20 条。扣掉 14 条已有库存，再移除 3 条评测题，整改复检后每条新增成本为 **6.67 美元**。B 的整包价为 44 美元，脱敏复检后每条新增只要 **5.50 美元**。

[比较 B 的两种报价](https://plii05.github.io/DataLens-AI/?tour=pricing#procurement) · [查看脱敏证据](https://plii05.github.io/DataLens-AI/?tour=evidence#qa) · [直接试算预算并导出](https://plii05.github.io/DataLens-AI/?tour=sandbox#mix)

以上三个链接使用临时案例，关闭页面后不会覆盖自己的任务。默认工作台保留当前浏览器的操作记录。复现案例无需模型密钥。

## 公开数据验证与长期跟踪

[查看 SQuAD 验证](https://plii05.github.io/DataLens-AI/#validation) · [复现实验](docs/squad.md) · [对比三种采购策略](https://plii05.github.io/DataLens-AI/?tour=sandbox#mix) · [查看供应商三期趋势](https://plii05.github.io/DataLens-AI/?tour=trends#suppliers)

- **真实样本**。用 10,570 个开发集问题检查 SQuAD 1.1 的 87,599 条训练记录，移除 110 条完整重复，隔离 8 条评测命中和 31 条敏感规则命中，保留 87,450 条。敏感命中需复核。
- **模拟采购**。基于万条固定样本设置报价与库存。预算 60 美元时，覆盖优先花 50 美元获得 1,404 条新增，质量优先花 20 美元获得 565 条。补齐目标需 125 美元。质量指初交合格行占比，不能判断回答正确性。
- **供应商趋势**。同一供应商逐批查看初交和最新复检的结果、重复率、评测与敏感命中和净新增单价。三期演示为模拟数据，工作台可读取自己的历史交付。

![决策总览按批次展示库存重合、评测命中和预计净新增成本](docs/images/overview-zh.png)

## 先跑一遍采购决策

| 候选 | 输入数据 | 可以验证的决策 |
|---|---|---|
| Batch-A · Value Desk | 20 美元购入 20 条，14 条已在历史库，另有 3 条命中评测题 | 移除评测重合并复检后，17 条合格记录中只有 3 条是新增。 |
| Batch-B · Route Desk | 44 美元购入 8 条物流记录，其中 1 条含示例电话 | 从总览打开该批次的深度质检，预览脱敏差异并保存新版本。复检通过后，可填补 10 条物流缺口中的 8 条。 |
| Batch-C · Account Escalations | 90 美元购入 6 条账户升级处理样本 | 初始版本符合验收要求，可补齐剩余 6 条账户缺口。可与整改后的 A、B 一起比较边际成本。 |

已有工作区可在「决策总览」点击「打开采购案例」追加一次运行，旧版本仍可在运行档案中查看。首页区分原始交付与整改预测，正式采购需通过复检。

## 加多少预算才值得换方案？

以下结果使用默认场景权重、整改后的 A 和 B、原始 C，以及三批的整包报价。加权覆盖率按各场景的达标比例计算，每项最高计 100%。目标与覆盖均包含历史库。计费净新增按合同去重计价。预算推荐、可训练单价和补采缺口按默认过滤后、采样前的可用记录计算。调整过滤或采样后，请以导出清单为准。

| 预算上限（美元） | 建议组合 | 预计支出（美元） | 净新增 | 加权覆盖率 | 仍缺样本 |
|---:|---|---:|---:|---:|---|
| 0 | 仅库存 | 0 | 0 | 44.4% | 物流 10、账单 1、账户 6 |
| 44 | B | 44 | 8 | 68.9% | 物流 2、账单 1、账户 6 |
| 90 | A+B | 64 | 11 | 78.6% | 账户 6 |
| 134 | B+C | 134 | 14 | 90.3% | 物流 2、账单 1 |
| 154 | A+B+C | 154 | 17 | 100% | 无 |

从 90 美元上调至 134 美元，采购清单会把 A 换成 C。团队可以补齐账户场景，同时需要接受物流和账单重新出现缺口。若所有场景都必须达标，选择「以最低成本补齐全部目标」即可复算 154 美元的方案。

![预算沙盘同时显示当前采购组合、下一次覆盖提升所需预算和分批结算](docs/images/simulator-zh.png)

[案例数据与复现步骤](docs/demo.md) · [场景权重与求解边界](docs/solver.md) · [项目案例与评审结果](docs/case-study.zh-CN.md) · [模型留出集评测](docs/judge-calibration.md)

## 从采购决策核对到实际交付

1. 在「组合补数」应用推荐组合或手动选择批次。保存组合后，报价、加入顺序与净新增量随运行记录保留。后续修改报价需要重新保存才能更新结算。
2. 对照报告预览、Markdown 和 JSON 的当前组合。决策报告不附历史库样本与评测题全文。单独导出的合并数据和训练包包含样本正文，请按数据授权范围分享。
3. 普通问题 CSV 会遮蔽规则命中的敏感内容和评测指令。训练包始终隔离精确和连续 13 词元评测命中，完整行号可在交付清单复核。工作台导出的 ChatML 和 ShareGPT 可按 `instruction_chars` 恢复指令和上下文。旧文件缺少边界时保留整条用户消息。Alpaca 保留 `input` 上下文。
4. 选择 ChatML、ShareGPT 或 Alpaca，调整场景权重和验证集比例。页面会重算过滤、采样后的条数和场景缺口。默认示例全覆盖组合导出 **28 条训练样本和 3 条验证样本**。

在解压后的项目根目录运行以下命令，用实际下载路径替换示例路径。校验工具仅使用 Python 标准库。

```bash
python -m datalens verify ~/Downloads/DataLens-1-ChatML.zip
```

校验器核对 5 份文件的 SHA-256、行号与来源版本、结算金额、场景计数和跨集合的重复指令。校验失败返回非零退出码。校验值可检测文件变动，不能证明供应商身份或原始标注真实。[文件说明与限制](docs/provenance.md)

## 从交付报价到训练集

| 页面 | 可执行的操作 |
|---|---|
| 采购对比 | 同一批可保留整包报价和按净新增条数累进的阶梯报价。先扣除已有数据，再逐档计价。演示 B 全包 44 美元，同样 8 条净增按前 5 条每条 6 美元、后 3 条每条 5 美元结算，共 45 美元。 |
| 问题与复检 | 下载供应商整改反馈 ZIP，其中包含通知单、带原始行号的问题清单和脱敏示例。采购页按供应商汇总首次交付的重复率、评测题重合及一次通过率，需求设置列出需要复核的历史风险。 |
| 需求设置、深度质检 | 可为每个场景设置基础问答、多条件推理、异常纠偏的最低样本数。保留供应商提供的难度标签，未标注记录由规则估计。复杂度用于验收分层，不代表实测的训练收益。 |
| 组合补数 | 拖动预算、调整是否纳入整改后通过的批次，比较推荐清单、各场景覆盖和每批的新增成本。可以按场景权重采样，检查场景占比和回复长度偏移，一次导出 ChatML（messages）、ShareGPT 或 Alpaca 格式的训练集、验证集及来源清单。相同的规范化指令只进入其中一份。`dataset_manifest.json` 提供切分种子、验收阈值、导出过滤设置、最终采样权重、实际场景比例和合成数据占比。来源不全时，`share` 为 null，并提供占比上下界。逐条来源见 `lineage.jsonl`。 |
| 模型评估 | 先看附有说明的演示评分，也可在浏览器里指定兼容 OpenAI 的接口或连接 Ollama。预览待发送的样本及目的地址后执行评分，密钥只在当前页面内存中使用。 |
| 证据问答 | 输入批次和行号，如 `Batch-A #3`，或询问某批的评测重合。点击回答下的记录引用，在侧栏核对指令、回答，以及对应的评测题、历史记录或上版内容。 |

## 数据与计算位置

| 模式 | 数据与计算位置 | 可操作的工作流 |
|---|---|---|
| **Cloud Demo Mode** | 文件、清洗版本和任务保存在当前浏览器。预计算客服向量随站点提供，DuckDB-Wasm 按需载入浏览器工作线程。 | 导入与零样本场景匹配、多条件筛选、逐行清洗差异、报价重算、组合求解、合成比例预警、通过配置的接口直接评分、导入人工与模型评分进行校准，以及导出训练数据。 |
| **Local Full Mode** | 同一前端连接 FastAPI 与 SQLite。可载入已安装的句向量模型、连接本机大模型，使用 CLI 流式处理 JSONL。 | 提供以上交互，并能重新编码语料、发现主题、执行分层抽样和金标准盲评，按缺口生成待审草稿。 |

界面支持中文、英文及明暗主题。模型与示例结果均在对应页面注明来源。

## 功能、方法与可复核指标

| 模块 | 业务问题 | 实现与输出 |
|---|---|---|
| 场景归类 | 无标签或自报标签不可靠时，如何计算覆盖？ | 以任务类型描述为原型。云端演示使用预计算 LSA 向量与词项匹配，本机可使用 SentenceTransformer。保留供方标签、首选场景、相似度、领先分差与拒判理由。待核实的行不计入具体场景目标。[归类说明](docs/classification.md) |
| 深度质检 | 是否重复采购？是否包含评测题？ | 浏览器以 NFKC 等规范化后的指令、上下文和回答构成精确内容键。流式 CLI 用 SHA-256 摘要与磁盘 SQLite 索引去重。MinHash + LSH 召回近似重复，Jaccard 复核，13-gram 滑动窗口检测评测片段重合。受检行可回溯。[网页质量实验](docs/cloud.md) |
| 清洗与复检 | 整改改了哪些行，能否复现？ | 清洗前显示行级差异，确认后生成带父版本 ID 的不可变快照。记录规则版本、源行号与处理原因，并按同一套验收标准复检。 |
| 模型评估 | 是否覆盖稀有场景？人工是否认同评分？ | 按场景和估算 Token 长度分层抽样，记录各层总体和样本数。四维评分经严格模式校验。冗余惩罚同时保留原分与调整分。用 30–50 条独立人工金标准逐维计算 Cohen’s κ、配对数及 95% bootstrap 区间。[评审设计](docs/models.md) |
| 合成数据跟踪 | 补足缺口后，单一场景是否过度依赖合成数据？ | 按去重后的场景样本计算已知合成占比和未知来源上界。阈值可设为 15%–20%，默认 20%。草稿预览和组合导出保留行级 `is_synthetic` 标识。[来源与占比](docs/provenance.md) |
| 采购与语义增益 | 固定预算能买到多少新增覆盖？ | 至多 8 个合格批次时枚举子集，更多批次使用单位成本边际收益的贪心集合覆盖。独立报告问法相对历史库及已选样本的最近邻扩展度与抽查分母。[求解与扩展度](docs/solver.md) |

### 万行深度质检基准

使用当前扫描规则 `quality-scan/1.1` 和 Node.js 24.22.3，对同一份 10,000 行、1,547,165 字节的合成 JSONL 和 5 条评测题进行三次独立进程测试。完整深度扫描耗时分别为 **1,372、752、1,018 毫秒，中位数 1,018 毫秒**。JSON 解析单独计时。该结果测量扫描引擎，页面首屏、Wasm 下载和大模型推理需分别计时。可用 `python scripts/bench_jsonl.py sample.jsonl --rows 10000` 生成输入，再运行 `node scripts/bench_deep.mjs sample.jsonl` 复测。

### 大文件与复现

流式 CLI 使用逐行解析与磁盘 SQLite 去重索引。此前版本的一次 Linux 基准中，100,000 条合成 JSONL 用时 3.03 秒，进程峰值内存 38.84 MiB。计时包含启动和标准规则验收，未包含模型推理及写出逐行审计文件。数据生成器、机器参数与复测命令见 [流式验收说明](docs/stream.md)。

本机容器演示可在项目目录运行以下命令，然后打开 http://127.0.0.1:8000 。

```bash
docker build -t datalens-ai . && docker run --rm -p 127.0.0.1:8000:8000 datalens-ai
```

## 本机启动

需要 Python 3.10 或更高版本。在解压后的项目目录执行以下命令。

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m datalens serve
```

打开 http://127.0.0.1:8000 。Windows PowerShell 可用 `.venv\Scripts\Activate.ps1` 激活环境。单用户本机服务使用 SQLite，数据库默认位于 `~/.datalens-ai/workspace.sqlite3`，可用 `DATALENS_DB` 指定位置。只使用离线决策引擎时无需安装第三方包。

```bash
python -m datalens evaluate --out report.json
python -m datalens evaluate dist/data/demo.json --out report.json
python -m datalens experiment
```

网页使用原生 JavaScript 模块，无前端构建依赖。托管工作台在浏览器中处理文件并将任务保存到该浏览器的 IndexedDB。更换设备、浏览器或清除站点数据会影响这些记录。可在运行档案中导出报告。浏览器版与本机 SQLite 工作区独立。也可先运行 `python -m datalens.package`，再执行 `python -m http.server 8000 --directory dist` 来体验纯前端模式。

## 部署到 GitHub Pages

在 **Settings → Pages → Build and deployment** 将来源设为 **GitHub Actions**。主分支更新后，发布流程构建源码包，运行浏览器回归测试，通过后发布工作台。[当前部署版本](https://plii05.github.io/DataLens-AI/revision.txt) 记录对应的 Git 提交。另保留[早期演示链接](https://datalens-ai-workbench-k8m4.bushyolive1024.chatgpt.site)，新版功能以 GitHub Pages 为准。

## 其他复现实例

旧版四批客服样例保存在 `dist/data/demo.json`。可用 `python -m datalens evaluate dist/data/demo.json --out report.json` 复核历史对照结果。使用新采购案例时，运行 `python -m datalens evaluate` 即可在 CLI 查看三个批次的初始验收状态。

## 导入约定

支持 UTF-8 CSV、JSON 数组、含 `rows` 或 `data` 数组的 JSON，以及逐行 JSONL。限制为每个文件 12 MiB、50,000 条逻辑记录。支持自定义字段映射，输入可包含指令、上下文、回答、语言与意图。记录 ID 可选。内置字段识别支持 instruction/context/response 和 messages 对话结构。对话以最后一对 user/assistant 消息作为指令与回答，将此前对话保留为上下文。未完成的对话进入缺字段检查。

```csv
id,instruction,response,intent,language
row-1,Where is my parcel?,Open the tracking page.,shipping,en
row-2,When will the refund arrive?,Check the refund timeline.,refund,en
```

语言筛选使用提供的语言标签，也可在导入时声明缺失标签的默认语种。意图使用来源标签或自定义映射。未识别标签保留原值，可在需求设置中加入该意图。默认目标使用 refund、shipping、account、billing。

## 判断规则与证据范围

- **样本漏斗**依次检查非空指令与回答、语言标签、规范化内容重复。唯一内容键由指令、上下文、回答组成，采用 Unicode NFKC、转小写、空白归一化。问题序号是文件解析后的逻辑记录序号，从 1 开始。
- **精确重合**对去重可用样本的指令与指定评测集作规范化匹配。同时记录命中的指令数与记录数。整改操作会移除原始交付中所有命中这些评测指令的行，避免被剔除的副本重新进入下次检查。复检按相同任务标准重算两个版本。
- **必须满足的验收要求**包含最低样本量、最大重合行数、全量交付和来源授权说明。明确违反标准返回需整改。预览不足、缺少必要材料、或未提供评测集，返回待核实。供方声明和人工记录独立展示，工具不自动核验授权效力。
- **场景目标与排序权重**为各意图的 `min(实测量 / 目标量, 1)` 加权平均，换算为 0 到 100 分。必须满足的验收要求优先。组合推荐重新计算每个候选对当前加权缺口的边际改善，改善等于零时停止。
- **行级追溯**使用稳定的来源 ID 与规范化内容比较问题。缺少来源 ID 时按问题类型与内容的出现次数匹配。所有版本保留原始标准化记录，整改复检显示问题与意图覆盖的增减。

## 可选模型问答

默认问答离线运行。本机服务可设置 `DATALENS_MODEL_URL`（完整的聊天补全请求地址）、`DATALENS_MODEL` 和可选的 `DATALENS_MODEL_KEY`，然后重启。在证据问答中勾选模型选项后，模型仅解析问题意图和引用的候选名称。数值和判定继续由本机引擎给出。服务异常会回退到规则问答。实际模型连接取决于使用者的服务与配置。

## 实验与复现

「候选对比 → 离线实验」显示 10 个固定留出查询在词项检索、同义词扩展混合检索和质量重排下的首位命中率与平均倒数排名。8 对已标注指令用于评估字符序列近重复的精确率、召回率与误判。语义改写和否定表达在此基线上仍可能误判。实验是可复算的小样例，未测量真实语料上的泛化性能。近重复提示不参与自动剔除。

```bash
python scripts/seed.py
python -m datalens experiment > dist/data/experiment.json
python -m pip install -r requirements-dev.txt
python -m unittest discover -s tests
npm test
python -m pip install playwright==1.62.0
python -m playwright install --only-shell chromium
python -m datalens.package
python tests/browser_e2e.py
```

测试需要 Node.js 22 或更高版本，包含浏览器与 Python 两套实现的全部样例指标和逐行问题对照。FastAPI 接口说明在本机服务的 `/docs`。标准化输入格式见 `dist/data/demo.json`，API 接收相同结构。项目提供浏览器模块、Python 决策引擎、FastAPI、SQLite，以及合成数据和生成脚本。

## 仓库内容

| 路径 | 内容 |
|---|---|
| `dist/` | 静态工作台、演示数据与浏览器决策模块；克隆后即可 `python -m datalens serve` 或 `python -m http.server 8000 --directory dist` |
| `datalens/` | Python 决策引擎、FastAPI、流式 CLI |
| `tests/` | 浏览器模块与 Python 引擎对照测试 |
| `docs/` | 归类、质检、求解、来源与模型评审说明 |

`dist/` 是可运行工作台的一部分，不是构建缓存。缺少该目录时，页面、Docker 镜像和大部分 Node 测试都无法运行。生成的自打包文件写在 `dist/downloads/`，已加入 `.gitignore`。

## 许可

本项目以 [MIT License](LICENSE) 发布。

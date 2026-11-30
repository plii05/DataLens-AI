# JSONL 流式验收

浏览器用于交互抽查，流式 CLI 用于整批验收。安装 `requirements.txt` 后，在项目根目录运行：

```bash
python scripts/bench_jsonl.py sample.jsonl --rows 100000
python -m datalens.stream --export-gate acceptance.json
python -m datalens.stream sample.jsonl --gate acceptance.json --license-note "本组合成数据由本项目生成" --lineage audit.jsonl --clean accepted.jsonl > report.json
```

`--gate` 接收与工作台任务相同的 JSON 对象。模板包含语言、最低样本量、最大评测重合数、完整交付要求、授权声明要求、评测指令、各意图目标和权重。输入为 UTF-8 JSONL，每个非空物理行是一条对象。使用 `instruction`、`response` 两个文本字段，也可带 `context`、`language`、`intent` 和 `id`。CLI 不使用浏览器的自定义字段映射。单条物理行上限为 16 MiB。使用 `--scope preview` 标记预览批次，使用 `--license-note` 记录随附的授权说明。

## 判定与版本证据

命令先检查指令和回答、语言标签，再按规范化的指令、上下文和回答去重。临时 SQLite 索引保存 SHA-256 摘要和首次命中行号，缓存目标为 4 MiB。临时目录容量需能容纳唯一记录的索引。进程内存随最大单行和验收规则所占空间变化，无需保存整个批次。

`usable` 是完成字段、语言和去重过滤后的行数，与工作台口径一致。此后再检查指令与指定评测集的精确重合。导出的 `--clean` 文件还会排除这些重合行，`keep` 是实际保留数。覆盖得分沿用工作台的加权计算。输入解析错误进入 `invalid_record` 并阻止整批通过。可选的 `--repair` 能修复 JSON 对象或数组末尾多余的逗号，以及完整记录后的分隔逗号。引号内的文本保持原样，逐行记录为 `removed_trailing_comma`。其余语法错误记录为异常。此命令执行确定性规则，深度语义评估通过独立模块运行。

`--lineage` 为每条非空原记录保存文件物理行号、原 ID（如有）、规则版本、验收规则摘要、处理动作和原因。重复行同时保留首次出现行号。报告包含输入与清洗结果的 SHA-256，可以关联原批次与清洗版本。输出数据和证据各自发布到新路径，重复运行请使用新的文件名。检查报告的结果后再把清洗文件接入下一步。

| 退出码 | 含义 |
|---|---|
| 0 | 符合验收要求，或成功导出模板 |
| 1 | 包含确定的失败条件 |
| 2 | 命令参数、文件、验收规则或运行错误 |
| 3 | 待核实，例如缺少要求的授权说明或未指定评测集 |

## 十万行基准

使用 `scripts/bench_jsonl.py` 的默认合成批次，输入 100,000 行，去重后 95,001 行。Linux x86-64、Intel Xeon Platinum 8573C、CPython 3.12.14、临时目录为 tmpfs。一次完整 CLI 调用耗时 **3.03 秒**，峰值常驻内存 **38.84 MiB**。计时包括进程启动、配置校验、读取 JSONL、临时 SQLite 索引和汇总，不包括生成数据，也未写出逐行证据或清洗文件，未开启可选的 PII 和模型词表扫描。以下命令可在 Linux 上复测：

```bash
python - <<'PY'
import resource, subprocess, sys, time
start = time.perf_counter()
subprocess.run([sys.executable, "-m", "datalens.stream", "sample.jsonl",
                "--license-note", "synthetic benchmark"], check=True)
print("seconds", time.perf_counter() - start)
print("peak MiB", resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss / 1024)
PY
```

## Docker 本地演示

```bash
docker build -t datalens-ai . && docker run --rm -p 127.0.0.1:8000:8000 datalens-ai
```

在浏览器打开 http://127.0.0.1:8000 。要跨容器保留 SQLite 工作区，可在 `docker run` 中加入 `-v datalens-workspace:/home/datalens/.datalens-ai`。

## 校验范围

`python -m unittest discover -s tests -p test_stream.py` 对照内置决策引擎的状态、得分与可用样本量，验证逐行原因、首次重复行号、JSON 模板往返、输出文件保护和带引号内容的尾逗号修复。本次已实测 Python CLI 和基准，部署环境中未提供 Docker 引擎，容器构建与启动命令尚未实机验证。


## 敏感信息验收规则和模型词表

在任务模板中设置整数 `"maxPiiRows": 0`，会检查每条可解析的规范记录并按涉及行数判定，含多个隐私类别的一行计一次。计数包含后来因缺字段、重复等原因被剔除的行。超出上限的批次退出 1。报告记录 `piiRows`，未命中时可按零读取。逐行证据标记类别和行号，隐去命中行的原始 ID。启用这项规则时，清洗文件会剔除全部命中行，即使整批数量仍在容许范围内。

使用已有的模型词表可以获得实际分词长度。安装分词器运行库后指定本机文件：

```bash
python -m pip install 'tokenizers>=0.20,<1'
python -m datalens.stream sample.jsonl --tokenizer /path/to/tokenizer.json --context-window 8192 --lineage token-audit.jsonl
```

CLI 对每条可解析的记录按指令、上下文、回答顺序用换行连接非空字段，按指定词表编码，包含该词表后处理器添加的特殊符号。它关闭词表内置的截断和填充，报告实际序列长度的分箱、最小值、最大值、平均值和超窗行数。模型专属的聊天模板可能额外添加角色标记，本统计使用上述明文序列。逐行证据记录 `tokens` 和 `over_context_window`，报告附词表 SHA-256。超窗属于诊断信息，独立于验收状态。

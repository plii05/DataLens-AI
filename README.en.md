# DataLens AI

[简体中文](README.md) · [Open workbench](https://plii05.github.io/DataLens-AI/) · [Download source](https://plii05.github.io/DataLens-AI/downloads/datalens-ai.zip) · [Changelog](CHANGELOG.md)

[![CI](https://github.com/plii05/DataLens-AI/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/plii05/DataLens-AI/actions/workflows/ci.yml) [![GitHub Pages](https://github.com/plii05/DataLens-AI/actions/workflows/pages.yml/badge.svg?branch=main)](https://github.com/plii05/DataLens-AI/actions/workflows/pages.yml)

DataLens AI helps teams review supplier deliveries, compare the cost of each new training example, and export datasets with row-level provenance.

**Which offer buys more usable data?** In the fictional support case, A costs $20 for 20 rows. Fourteen rows are already in inventory and three match evaluation prompts. That leaves three new examples at **$6.67 each** after rechecking. B costs $44 for eight new examples, or **$5.50 each** after masking and rechecking.

[Compare B’s quotes](https://plii05.github.io/DataLens-AI/?tour=pricing#procurement) · [Inspect the masked record](https://plii05.github.io/DataLens-AI/?tour=evidence#qa) · [Try the budget simulator and export](https://plii05.github.io/DataLens-AI/?tour=sandbox#mix)

These links use temporary data and leave the regular workspace untouched. The examples run without model credentials. Select English in the top bar to switch languages.

## Public data audit and supplier history

[Explore SQuAD results](https://plii05.github.io/DataLens-AI/#validation) · [Reproduce the audit](docs/squad.md) · [Compare three strategies](https://plii05.github.io/DataLens-AI/?tour=sandbox#mix) · [Review three deliveries](https://plii05.github.io/DataLens-AI/?tour=trends#suppliers)

- **Real records.** We screened 87,599 SQuAD 1.1 training records against 10,570 development questions. We removed 110 exact duplicates and held out 8 matching questions and 31 sensitive-pattern hits, retaining 87,450 records. Pattern matches need manual review.
- **Simulated purchasing.** With illustrative prices and inventory on a 10,000-row sample, a $60 budget buys 1,404 new examples for $50 under coverage first or 565 for $20 under quality first. Filling all targets costs $125. Quality measures first-delivery rule compliance. It cannot establish answer correctness.
- **Supplier history.** Compare first deliveries and rechecks, duplicate rates, evaluation overlap, sensitive flags and saved cost per new row. The three-delivery demo is simulated. The regular workspace uses your saved history.

The issue CSV masks recognized sensitive data and benchmark prompts. Training exports quarantine exact and 13-token benchmark matches in both splits. The manifest lists source rows for review. The workbench uses `instruction_chars` to restore prompts and context in its ChatML and ShareGPT exports. Messages without a boundary marker stay intact. Alpaca input is preserved as context.

Quotes use the contracted net-new count. Recommendations, cost per trainable row and remaining gaps use default filters before sampling. Check the manifest for final counts after custom filters or sampling.

![Inventory overlap, screening flags and projected cost per new row](docs/images/overview-en.png)

## Walk the procurement decision

| Candidate | Input | Decision you can verify |
|---|---|---|
| Batch-A · Value Desk | $20 for 20 rows; 14 already in history; 3 hit eval prompts | After removing eval overlap and rechecking, only 3 of 17 accepted rows are net-new. |
| Batch-B · Route Desk | $44 for 8 logistics rows; 1 contains a sample phone | Open deep QA from the overview, preview masking, save a new version. After it passes, it can fill 8 of 10 logistics gaps. |
| Batch-C · Account Escalations | $90 for 6 account-escalation samples | The first version already passes. It can cover the remaining 6 account gaps and be compared on marginal cost with remediated A and B. |

Existing workspaces can append a run under **Overview → Open procurement case**. The overview labels projected results. Only accepted versions can be applied to a purchase.

## When does a higher budget change the mix?

The example uses the default weights and package quotes after A and B pass rechecks. Each scenario contributes its weighted share of target coverage, capped at 100%. Inventory counts toward the targets.

| Limit (USD) | Mix | Spend (USD) | Net new | Weighted coverage | Unfilled targets |
|---:|---|---:|---:|---:|---|
| 0 | Inventory | 0 | 0 | 44.4% | 10 shipping, 1 billing, 6 account |
| 44 | B | 44 | 8 | 68.9% | 2 shipping, 1 billing, 6 account |
| 90 | A+B | 64 | 11 | 78.6% | 6 account |
| 134 | B+C | 134 | 14 | 90.3% | 2 shipping, 1 billing |
| 154 | A+B+C | 154 | 17 | 100% | None |

Raising the limit from $90 to $134 replaces A with C. The account gap closes, but shipping and billing fall short again. If every target is mandatory, the lowest feasible spend is $154.

![The budget simulator compares the current purchase with the next improvement](docs/images/simulator-en.png)

[Case inputs](docs/demo.md) · [Solver assumptions](docs/solver.md) · [Case study](docs/case-study.zh-CN.md) · [Judge holdout results](docs/judge-calibration.md) (Chinese)

## Reconcile an export

1. Apply a suggested mix or select eligible batches manually. Saving the mix captures the purchase order, prices and net-new counts. Save again to apply later price changes.
2. The preview, Markdown and decision JSON reflect the applied mix. Decision reports omit inventory examples and benchmark text. Merged data and training exports contain sample text.
3. Choose ChatML, ShareGPT or Alpaca. Adjust scene weights and the validation share to see the final counts and gaps. With all three batches and default settings, the example exports **28 training and 3 validation rows**.

Run the following command from the project root with your downloaded file path. Only the Python standard library is required.

```bash
python -m datalens verify ~/Downloads/DataLens-1-ChatML.zip
```

The verifier checks SHA-256 for five files, lineage, versions, charges, scene totals and prompt separation across splits. It exits with a nonzero status on a mismatch. Checksums cannot establish authorship or validate supplier declarations.

## From delivery quotes to a training set

| Page | What you can do |
|---|---|
| Procurement compare | Keep a package quote and a progressive quote billed on net-new rows. Demo B is $44 packaged; the same 8 net-new rows settle at $6 for the first 5 and $5 for the last 3 ($45). |
| Issues & recheck | Download a supplier remediation ZIP with a notice, row-numbered issue list, and masked examples. The procurement page summarizes first-delivery duplicate rate, eval overlap, and first-pass rate. |
| Requirements / deep QA | Set per-scene floors for basic QA, multi-condition reasoning, and correction samples. Supplier difficulty labels are kept; unlabeled rows get a rule estimate for acceptance layering only. |
| Mix fill | Drag budget, include remediated batches, compare coverage and incremental cost, sample by scene weight, and export ChatML, ShareGPT, or Alpaca train/val sets with manifests and `lineage.jsonl`. |
| Model review | Inspect documented demo scores, or score through an OpenAI-compatible endpoint / Ollama. Keys stay in page memory. |
| Evidence Q&A | Ask for `Batch-A #3` or eval overlap for a batch; open cited rows in the side panel. |

## Where data and compute live

| Mode | Storage / compute | Workflow |
|---|---|---|
| **Cloud Demo Mode** | Files, clean versions, and tasks stay in this browser. Precomputed support vectors ship with the site; DuckDB-Wasm loads in a worker. | Import, zero-shot scene match, filters, cleanup diffs, quotes, mix solve, synthetic-share warnings, browser scoring, calibration import, training export. |
| **Local Full Mode** | Same UI against FastAPI + SQLite. Optional sentence embeddings, local LLMs, and streaming JSONL CLI. | Everything above, plus re-encode corpora, topics, stratified sampling, blind gold review, and draft generation for gaps. |

The UI supports Chinese, English, and light/dark themes. Model and sample sources are labeled on each page.

## Methods and auditable metrics

| Module | Business question | Implementation |
|---|---|---|
| Scene labeling | How to measure coverage without reliable labels? | Prototype matching from task descriptions; cloud demo uses precomputed LSA + terms; local mode can use SentenceTransformer. [classification](docs/classification.md) |
| Deep QA | Duplicate purchase? Eval leakage? | Normalized exact keys, MinHash/LSH near-dup, 13-gram eval overlap; streaming CLI uses SHA-256 + on-disk SQLite. [cloud](docs/cloud.md) |
| Cleanup & recheck | What changed, and can we replay it? | Immutable snapshots with parent IDs, rule version, source line, and the same acceptance gates. |
| Model review | Rare scenes covered? Do humans agree? | Stratified samples, four-dimension rubric, Cohen’s κ with bootstrap intervals. [models](docs/models.md) |
| Synthetic tracking | Is one scene over-dependent on synthetic data? | Known synthetic share and unknown-origin upper bound; default threshold 20%. [provenance](docs/provenance.md) |
| Procurement / expansion | How much new coverage for a fixed budget? | Exact subset search up to 8 lots; greedy marginal gain beyond that. [solver](docs/solver.md) |

### 10k-row deep-scan benchmark

With rule `quality-scan/1.1` and Node.js 24.22.3, three independent processes on the same 10,000-row (1,547,165 byte) synthetic JSONL plus 5 eval prompts took **1,372 / 752 / 1,018 ms (median 1,018)**. Reproduce with `python scripts/bench_jsonl.py sample.jsonl --rows 10000` then `node scripts/bench_deep.mjs sample.jsonl`.

### Large files

The streaming CLI parsed 100,000 synthetic JSONL rows in 3.03 s at 38.84 MiB peak RSS in an earlier Linux run (startup + rule gates, no model inference). See [stream](docs/stream.md).

```bash
docker build -t datalens-ai . && docker run --rm -p 127.0.0.1:8000:8000 datalens-ai
```

## Local start

Python 3.10+. From the project root:

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python -m datalens serve
```

Open http://127.0.0.1:8000. SQLite defaults to `~/.datalens-ai/workspace.sqlite3` (`DATALENS_DB` overrides). Offline evaluation runs with the Python standard library.

```bash
python -m datalens evaluate --out report.json
python -m datalens evaluate dist/data/demo.json --out report.json
python -m datalens experiment
```

For the static site, run `python -m datalens.package` and then `python -m http.server 8000 --directory dist`. Hosted tasks use IndexedDB and quotes use browser storage. The local SQLite workspace is independent.

## Deploy to GitHub Pages

Select **GitHub Actions** under **Settings → Pages → Build and deployment**. The Pages workflow builds the source ZIP and runs a Chromium smoke test before publishing. [Check the deployed revision](https://plii05.github.io/DataLens-AI/revision.txt). The [earlier hosted demo](https://datalens-ai-workbench-k8m4.bushyolive1024.chatgpt.site) may lag behind GitHub Pages.

## Import contract

UTF-8 CSV, JSON arrays, JSON with `rows`/`data`, or JSONL. Limits: 12 MiB per file, 50,000 logical rows. Custom field maps supported. Multiturn `messages` keep prior turns as context and use the last user/assistant pair as instruction/response.

## Repository layout

| Path | Contents |
|---|---|
| `dist/` | Static workbench, demo data, browser decision modules |
| `datalens/` | Python engine, FastAPI, streaming CLI |
| `tests/` | Browser/Python parity tests |
| `docs/` | Classification, QA, solver, provenance, model-review notes |

`dist/` is part of the product, not build cache. Generated self-packaging zips go to `dist/downloads/` (gitignored).

## Tests

Use Node.js 22+ and Python 3.12 to reproduce the CI checks.

```bash
python -m pip install -r requirements-dev.txt
npm test
python -m unittest discover -s tests
python -m pip install playwright==1.62.0
python -m playwright install --only-shell chromium
python -m datalens.package
python tests/browser_e2e.py
```

## License

Released under the [MIT License](LICENSE).

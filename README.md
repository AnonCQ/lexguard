# 法盾（LexGuard）中文合同智能审查与法律合规平台

法盾（LexGuard）是一款融合中文自然语言处理（NLP）、自定义内控规则引擎与检索增强生成（RAG）的全栈合同智能审查与合规改写平台，基于 React 19 + Tailwind CSS 4 + Express + SQLite 构建。平台面向房屋租赁、暑假工兼职、实习生协议、正式入职、技术开发与商事买卖采购六大高频签约场景，提供多格式文档导入（`.docx` / `.pdf` / `.txt` / `.md`）、合同风险排查、关键要素与金额冲突核验、一键整份改写并导出 Word（正式修订版 / 修订对照版）、结构化合规审查报告与法务问答，以及统一的“我的文档中心”。

## 一、核心功能架构与源码目录

| 业务模块 | 核心能力 | 后端核心文件 | 前端视图 |
| :--- | :--- | :--- | :--- |
| 功能主页与工作台 | 醒目合同上传主入口、常用主流程与辅助工具分级导航、当前合同风险速览 | `server.ts` | `src/components/HomeHubView.tsx` |
| 合同风险审查 | 中文 TF-IDF + 朴素贝叶斯六分类、否定词极性修正、首部/落款防误判、0 至 100 综合风险指数、自定义规则与合规红线管理 | `server/nlp/module3_classifier.ts`、`server/nlp/riskRules.ts` | `src/components/Module3ClassifierView.tsx` |
| 一键改写与报告 | 三种立场一键整份改写、正式修订版/修订对照版 Word 导出、结构化合规审查报告、合同独立隔离法务问答 | `server/nlp/module5_rag.ts`、`server/nlp/docService.ts` | `src/components/Module5RagView.tsx` |
| 合同库与批量审查 | 六大合同场景分类管理、在线原文编辑与保存自动复审、全库一键批量预审 | `server/nlp/module1_corpus.ts`、`server/db.ts` | `src/components/OverviewView.tsx` |
| 关键信息核验 | 签约主体、金额、日期、违约标准、管辖机构与引用法条六类实体抽取、大小写金额冲突预警 | `server/nlp/module2_ner.ts` | `src/components/Module2NerView.tsx` |
| 法规与判例中心 | 稀疏词法 + 稠密语义 + 加权 RRF 混合查询、法律法规与企业制度库增删维护 | `server/nlp/module4_retrieval.ts` | `src/components/Module4RetrievalView.tsx` |
| 我的文档中心 | 汇总全部合同、已改写合同与审查报告，支持实时检索、一键直达详情与直接导出 Word | `server/db.ts` | `src/components/DatabaseView.tsx` |

- 共享中文法律分词器：`server/nlp/tokenizer.ts`（逆向最大匹配 RMM + 覆盖六大签约场景的法律专业词典 + 停用词过滤 + 字符 N-gram）
- SQLite 持久化层：`server/db.ts`、`server/seedData.ts`（共 9 张关系型数据表，自动初始化于 `data/legal_nlp.db`）
- 外部模型客户端：`server/nlp/geminiClient.ts`（支持环境变量覆盖模型名与请求超时保护）

## 二、环境配置与启动步骤

1. **运行环境要求**：Node.js >= 22（支持原生 TypeScript 执行）或 Node.js >= 20（开发模式通过 `tsx` 启动），npm >= 10。
2. **配置环境变量**：复制 `.env.example` 生成本地 `.env` 文件并填入有效的 `GEMINI_API_KEY`（请勿将真实 `.env` 提交至代码仓库）：
   ```bash
   cp .env.example .env
   ```
3. **安装依赖**：
   ```bash
   npm install
   ```
4. **开发模式启动**（默认监听端口 `3000`，访问 `http://localhost:3000`）：
   ```bash
   npm run dev
   ```
5. **生产构建与启动**：
   ```bash
   npm run build
   npm start
   ```

## 三、外部模型与 API 配置说明

- **服务端安全调用**：仅在后端 `server/nlp/geminiClient.ts` 通过官方 `@google/genai` SDK 调用模型，前端不暴露任何 API 密钥。
- **默认模型与可配置项**：
  - 文本生成、审查报告、整份改写与法务问答：`GEMINI_TEXT_MODEL`（默认 `gemini-4-hydrogen`）
  - 法律知识库稠密向量化：`GEMINI_EMBEDDING_MODEL`（默认 `gemini-embedding-2`）
  - 请求超时保护：`GEMINI_TIMEOUT_MS`（默认 `55000` 毫秒）
- **离线容错说明**：文档解析、条款切分、关键信息抽取与金额冲突核验、风险分类评分、自定义规则红线与本地检索均可在无外网环境下独立运行；向量检索在部分法条缺失稠密向量时自动补全同步并平滑融合本地相似度。

## 四、数据准备与内置示例数据

首次启动服务时，`server/db.ts` 自动初始化 `data/legal_nlp.db` 中的 **9 张关系型数据表**（`legal_knowledge`、`risk_rules`、`contracts`、`contract_clauses`、`extracted_entities`、`risk_classifications`、`review_reports`、`revised_contracts`、`test_runs`）：

1. **内置示范合同（6 份）**：涵盖房屋租赁、暑假工兼职、大学生实习、正式入职及竞业限制、软件委托开发、硬件买卖采购六大高频场景，每份均包含真实常见霸王条款、金额大小写矛盾或合规对照条款。
2. **法律法规、判例与制度库（26 条）**：覆盖《民法典》《劳动合同法》《劳动法》《著作权法》《民事诉讼法》、典型司法判例及企业内控红线制度。
3. **风控规则与合规红线（11 条）**：内置多条企业制度红线与高发风险规则，支持前端启停、增删与 JSON 导入导出。
4. **内置评测基准集**：包含 60 条六分类训练集、30 条多样化独立留出评测集、多类法律实体标注集与 12 组混合检索基准查询，可通过后端评测接口实时验证并落库 `test_runs`。

## 五、质量验证与接口测试

- **静态类型检查与生产构建**：
  ```bash
  npm run lint
  npm run build
  ```
- **后端评测接口验证**（服务运行后可通过 `POST` 请求触发并写入 `test_runs`）：
  - `/api/module1/test`：文档清洗与条款切分正常/边界/异常校验
  - `/api/module2/evaluate`：六类法律实体 Precision / Recall / F1 评测
  - `/api/module3/evaluate`：30 条留出集 Accuracy、Macro-F1 与 6×6 混淆矩阵评测
  - `/api/module4/evaluate`：12 组基准查询 BM25 / 语义 / 加权 RRF 对比评测（Recall@3 / MRR@5）
  - `/api/module5/test`：领域输入护栏与真实白名单法条溯源命中率实测

## 六、开发团队与分工（2024级智能一班）

- **何光远（组长，主要负责人）**：总体架构设计、前后端工程集成、SQLite 9 表数据库建模、Word 报告与修订合同导出、全库批量预审、一键整份改写、RAG 审查报告与法务问答及项目说明书统稿。
- **刘芮承**：多格式合同文档解析（DOCX / PDF / TXT）、合同库在线原文编辑联动复审及法律条文与企业制度知识库构建。
- **杨晨富**：中文法律命名实体识别（含管辖机构左边界精修）与大小写金额一致性冲突核验。
- **陈宇**：合同条款风险分类、0 至 100 综合风险指数一致性核算与自定义风控规则红线引擎。
- **蒋克勤**：BM25、稠密语义向量与加权 RRF 三路混合检索及法规判例中心。

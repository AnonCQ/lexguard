# 法盾（LexGuard）中文合同智能审查与法律合规平台

法盾（LexGuard）是一款融合经典中文自然语言处理算法、自定义内控规则引擎与检索增强生成（RAG）技术的全栈合同智能审查与法律合规平台，采用 React + Tailwind CSS + Express + SQLite 架构，支持 Word（`.docx`）/ PDF 文档上传解析、全库一键批量预审、0 至 100 综合风险量化评分、企业制度红线冲突升级、历史审查报告版本归档以及格式化 Word（`.docx`）/ Markdown 审查报告导出。

## 一、核心功能架构与源码目录

| 核心引擎 | 核心能力 | 后端核心算法文件 | 前端工作台视图 |
| :--- | :--- | :--- | :--- |
| 合同解析与法条知识库 | DOCX/PDF/TXT/MD 文本解析、去噪清洗、中文条款/滑窗切分、词频统计、法条与企业制度库管理、向量同步 | `server/nlp/module1_corpus.ts`、`server/nlp/docService.ts` | `src/components/Module1CorpusView.tsx` |
| 法律要素与命名实体识别 | 六类法律实体抽取、自定义词典注入、大小写金额一致性冲突预警、F1 评测 | `server/nlp/module2_ner.ts` | `src/components/Module2NerView.tsx` |
| 合同条款风险评级与规则红线 | 中文 TF-IDF + 多项式朴素贝叶斯六分类、否定词极性修正、0 至 100 综合风险指数、自定义规则与制度红线 CRUD 及 JSON 导入导出 | `server/nlp/module3_classifier.ts`、`server/nlp/riskRules.ts` | `src/components/Module3ClassifierView.tsx` |
| 法条与类案三路混合检索 | BM25 稀疏检索 + 语义向量余弦检索 + 加权 RRF 重排、Recall@3/MRR@5 评测 | `server/nlp/module4_retrieval.ts` | `src/components/Module4RetrievalView.tsx` |
| 智能审查报告与条款改写 | 防幻觉领域护栏、融合企业红线的结构化 RAG 审查生成、历史版本管理、多轮法务问答、Word（`.docx`）/ Markdown 导出 | `server/nlp/module5_rag.ts`、`server/nlp/docService.ts` | `src/components/Module5RagView.tsx` |

- 共享中文法律分词器：`server/nlp/tokenizer.ts`
- SQLite 持久化与预置语料：`server/db.ts`、`server/seedData.ts`（共 8 张数据表，自动初始化于 `data/legal_nlp.db`）
- 配套项目说明书与实验报告文档：`docs/NLP_课程实验报告_2024级智能一班_何光远.md`

## 二、环境配置与启动步骤

1. **环境要求**：Node.js >= 20
2. **配置环境变量**：复制 `.env.example` 为 `.env`，并填入有效的 `GEMINI_API_KEY`（切勿将真实密钥提交至代码仓库）：
   ```bash
   cp .env.example .env
   ```
3. **安装依赖**：
   ```bash
   npm install
   ```
4. **开发模式运行**（端口 `3000`）：
   ```bash
   npm run dev
   ```
5. **生产构建与启动**：
   ```bash
   npm run build
   npm start
   ```

## 三、开发团队（2024级智能一班）

- **何光远（组长，主要负责人）**：总体架构设计、前后端集成、SQLite 8 表数据库设计、DOCX/PDF 解析与 Word 导出、全库批量预审、RAG 审查与条款改写生成引擎及项目统稿。
- **刘芮承**：合同语料清洗切分与法律知识库构建模块。
- **杨晨富**：中文法律命名实体识别与金额一致性核验模块。
- **陈宇**：合同条款风险分类、风险指数与自定义规则红线模块。
- **蒋克勤**：法条与类案三路混合检索模块。

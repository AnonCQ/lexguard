# 法盾（LexGuard）中文合同智能审查与法律合规平台

法盾（LexGuard）是一款融合经典中文自然语言处理（Natural Language Processing, NLP）算法、自定义内控规则引擎与检索增强生成（Retrieval-Augmented Generation, RAG）技术的全栈合同智能审查与法律合规平台，采用 React 19 + Tailwind CSS 4 + Express + SQLite 架构，覆盖多格式合同文档解析、全库批量预审、0 至 100 综合风险量化评分、企业制度红线冲突拦截、历史审查报告多版本归档及 Word（`.docx`）/ Markdown 双格式报告导出。

## 一、核心功能架构与源码目录

| 核心引擎 | 核心能力 | 后端核心算法文件 | 前端工作台视图 |
| :--- | :--- | :--- | :--- |
| 合同解析与法条知识库 | DOCX/PDF/TXT/MD 文本解析、去噪清洗、中文条款/滑窗切分、词频统计、法条与企业制度库管理、向量同步 | `server/nlp/module1_corpus.ts`、`server/nlp/docService.ts` | `src/components/Module1CorpusView.tsx` |
| 法律要素与命名实体识别 | 六类法律实体抽取、自定义词典注入、大小写金额一致性冲突预警、标注集 P/R/F1 评测 | `server/nlp/module2_ner.ts` | `src/components/Module2NerView.tsx` |
| 合同条款风险评级与规则红线 | 中文 TF-IDF + 多项式朴素贝叶斯六分类、否定词极性修正、0 至 100 综合风险指数、自定义规则与制度红线 CRUD 及 JSON 导入导出 | `server/nlp/module3_classifier.ts`、`server/nlp/riskRules.ts` | `src/components/Module3ClassifierView.tsx` |
| 法条与类案三路混合检索 | BM25 稀疏检索 + 语义向量余弦检索 + 加权 RRF 重排、Recall@3 / MRR@5 对比评测 | `server/nlp/module4_retrieval.ts` | `src/components/Module4RetrievalView.tsx` |
| 智能审查报告与条款改写 | 防幻觉领域护栏、融合企业红线的结构化 RAG 审查生成、历史版本管理、多轮法务问答、Word（`.docx`）/ Markdown 导出 | `server/nlp/module5_rag.ts`、`server/nlp/docService.ts` | `src/components/Module5RagView.tsx` |

- 共享中文法律分词器：`server/nlp/tokenizer.ts`（逆向最大匹配 RMM + 法律词典 + 停用词过滤 + 字符 N-gram）
- SQLite 持久化与预置数据：`server/db.ts`、`server/seedData.ts`（共 8 张数据表，自动初始化于 `data/legal_nlp.db`）
- 配套项目说明书（实验报告）：`docs/NLP_课程实验报告_2024级智能一班_何光远.md`

## 二、环境配置与启动步骤

1. **运行环境要求**：Node.js >= 20，npm >= 10。
2. **配置环境变量**：复制 `.env.example` 生成本地 `.env` 文件，并填入有效的 `GEMINI_API_KEY`（严禁将真实 `.env` 密钥提交至代码仓库或打包压缩文件）：
   ```bash
   cp .env.example .env
   ```
3. **安装项目依赖**：
   ```bash
   npm install
   ```
4. **开发模式启动**（默认监听端口 `3000`，浏览器访问 `http://localhost:3000`）：
   ```bash
   npm run dev
   ```
5. **生产构建与运行**：
   ```bash
   npm run build
   npm start
   ```

## 三、外部模型与 API 配置说明

- **模型服务与 SDK**：服务端通过官方 `@google/genai` SDK 调用 Google Gemini API，仅在后端 `server/nlp/geminiClient.ts` 读取环境变量 `GEMINI_API_KEY`，前端不暴露任何 API 密钥。
- **使用模型版本**：
  - 文本生成与结构化 RAG 合同审查：`gemini-4-hydrogen`
  - 法律知识库稠密语义向量化：`gemini-embedding-2`
- **访问条件与离线说明**：
  - 使用智能审查报告生成、多轮法务追问及外部语义向量同步功能时，运行环境须能够正常访问 Google Gemini API 并配置有效的 `GEMINI_API_KEY`。
  - 合同清洗切分、法律 NER、条款风险分类、自定义规则与红线评分、BM25 及字符 N-gram 混合检索等经典 NLP 模块均在本地独立运行，不依赖外部网络即可完整演示。

## 四、数据准备与内置示例数据说明

首次启动服务时，`server/db.ts` 会自动创建 `data/legal_nlp.db` 并以事务方式完成 8 张关系型数据表初始化，无需手动导入外部 SQL 文件：

1. **示范待审合同（`contracts` 表，预置 3 份）**：《北京市住宅房屋租赁合同（示范待审件）》、《企业级AI知识库系统软件委托开发合同》、《高级NLP算法工程师劳动合同及竞业限制协议》，均内置典型霸王条款、金额大小写矛盾与合法合规对照条款；前端亦支持通过“导入合同”上传本地 `.docx`、`.pdf`、`.txt`、`.md` 文件实时解析入库。
2. **法律条文与企业规章制度库（`legal_knowledge` 表，预置 20 条）**：涵盖《民法典》、《劳动合同法》、《著作权法》、《民事诉讼法》、典型司法判例及 2 条企业内控红线制度。
3. **自定义风控规则与制度红线（`risk_rules` 表，预置 8 条）**：包含 2 条企业制度红线规则与 6 条业务风险规则，支持界面启停、增删与 JSON 导入导出。
4. **内置算法训练与评测集**：代码内置 60 条六分类风险条款训练集、18 条独立留出测试集、3 组多实体精细标注 NER 基准样本与 8 组检索基准查询。
5. **数据使用权限声明**：法条语料整理自全国人大国家法律法规数据库公开文本（公共领域）；示范合同与企业内控规则均为脱敏虚构教学样本，仅限课程演示与本地测试使用，不含任何真实个人敏感信息或商业机密。

## 五、功能测试与质量验证方法

1. **全流程快速验证**：打开 `http://localhost:3000` 进入“审查工作台”，点击“批量预审全部”可一键对全部示范合同完成条款切分、要素识别、风险评级与 0 至 100 综合风险指数计算。
2. **五大核心模块内置评测台**：
   - 合同解析与法条库 -> 切换“质量校验测试”页签 -> 点击“运行质量校验测试”验证正常切分、噪声清洗、长文滑窗回退与空白异常拦截。
   - 法律要素识别 -> 切换“识别质量评测”页签 -> 点击“运行识别质量评测”输出标注集 Precision / Recall / F1 与金额冲突边界验证。
   - 条款风险评级 -> 切换“混淆矩阵与 Macro-F1”页签输出 6×6 混淆矩阵，或切换“风险规则与制度红线”验证启停规则实时重算与 JSON 导入导出。
   - 法条与类案检索 -> 切换“检索效果评测”页签运行 BM25 / 语义 / RRF 三路 Recall@3 与 MRR@5 对比及乱码/空查询拦截测试。
   - 智能审查与改写 -> 切换“护栏与生成实测”页签验证防幻觉领域护栏及 RAG 溯源生成，并在报告页测试 Word（`.docx`）与 Markdown 导出。
3. **静态类型与构建校验命令**：
   ```bash
   npm run lint
   npm run build
   ```

## 六、开发团队与分工（2024级智能一班）

- **何光远（组长，主要负责人）**：总体架构设计、前后端工程集成、SQLite 8 表数据库建模、DOCX/PDF 文档解析与 Word 报告导出、全库批量预审、核心模块五（RAG 审查报告、条款改写与多轮法务问答）及项目说明书统稿。
- **刘芮承**：核心模块一（合同语料清洗切分、词频索引与法律知识库构建）。
- **杨晨富**：核心模块二（中文法律命名实体识别与大小写金额一致性冲突核验）。
- **陈宇**：核心模块三（合同条款风险分类、0 至 100 综合风险指数与自定义规则红线引擎）。
- **蒋克勤**：核心模块四（BM25、语义向量与加权 RRF 三路混合检索）。

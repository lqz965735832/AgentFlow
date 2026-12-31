# AgentFlow

**AgentFlow** 是一个基于 Nuxt 3 和 DeepSeek 构建的 AI Agent 应用项目，支持多轮对话、工具调用、Agent Loop、自主决策以及 SSE 流式响应。

项目旨在探索 AI Agent 的核心工作机制，并逐步构建一个具备工具使用、任务执行和扩展能力的智能体应用。

## ✨ 核心功能

- **AI 多轮对话**：支持上下文对话。
- **Function Calling**：通过模型决策选择合适的工具。
- **Agent Loop**：支持多轮决策、工具执行和结果反馈。
- **工具注册管理**：通过 Tool Registry 管理和扩展工具。
- **Calculator Tool**：支持数学计算，包含参数校验、除零保护等处理。
- **Time Tool**：支持当前日期、时间及相关时区信息查询。
- **Search Tool**：集成 Tavily，实现联网搜索。
- **SSE 流式响应**：实时展示 Agent 状态、工具执行过程和最终回答。
- **稳定性保护**：支持 Agent 最大执行轮数、工具调用次数限制和超时控制。

## 🛠 技术栈

| 技术 | 用途 |
|---|---|
| Nuxt 3 | 应用框架 |
| Vue 3 | 前端界面 |
| TypeScript | 类型安全 |
| Node.js | 服务端运行环境 |
| DeepSeek API | 大语言模型 |
| Function Calling | 模型工具调用 |
| Tavily API | 联网搜索 |
| SSE | 服务端事件流 |

## 🏗 项目架构

```mermaid
flowchart TD
    A[用户输入] --> B[Nuxt 前端界面]
    B --> C[Agent API]
    C --> D[DeepSeek 模型]
    D --> E{是否需要调用工具}
    E -->|是| F[Tool Registry]
    F --> G[Calculator Tool]
    F --> H[Time Tool]
    F --> I[Search Tool]
    G --> J[工具执行结果]
    H --> J
    I --> J
    J --> D
    E -->|否| K[生成最终回答]
    K --> L[SSE 流式输出]
    L --> B
```

## 🚀 本地运行

### 1. 克隆项目

```bash
git clone https://github.com/lqz965735832/AgentFlow.git
cd AgentFlow
```

### 2. 安装依赖

```bash
pnpm install
```

### 3. 配置环境变量

在项目根目录创建 `.env` 文件：

```env
NUXT_DEEPSEEK_API_KEY=你的DeepSeek_API_Key
NUXT_TAVILY_API_KEY=你的Tavily_API_Key
```

请勿将 `.env` 文件或真实 API Key 提交到 GitHub。

### 4. 启动开发环境

```bash
pnpm dev
```

浏览器访问：

```text
http://localhost:3000
```

### 5. 生产构建

```bash
pnpm build
```

## 🔑 API 服务

- DeepSeek：<https://platform.deepseek.com/>
- Tavily：<https://tavily.com/>

## 📌 项目开发进度

- [x] Nuxt 3 项目初始化
- [x] AI 对话界面
- [x] DeepSeek API 接入
- [x] 多轮对话上下文
- [x] Function Calling
- [x] Tool Registry
- [x] Calculator Tool
- [x] Time Tool
- [x] Tavily Search Tool
- [x] Agent Loop 多轮决策
- [x] 工具调用次数限制
- [x] 工具超时保护
- [x] SSE 流式响应
- [ ] Memory 长期记忆系统
- [ ] RAG 知识库检索
- [ ] 任务规划与执行
- [ ] 用户会话持久化
- [ ] 项目部署

## 🎯 项目目标

持续探索 AI Agent 应用开发技术，完善智能体的工具调用、任务规划、记忆管理和知识检索能力，构建一个可扩展的 Agent 应用框架。
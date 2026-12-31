
const assistantIndex = ref(-1)
<script setup lang="ts">
interface Message {
  role: 'user' | 'assistant'
  content: string
  status?: string
  tools?: string[]
}

const messages = ref<Message[]>([])
const input = ref('')
const loading = ref(false)
const errorMessage = ref('')
const assistantIndex = ref(-1)
const agentStatus = ref('')

async function sendMessage() {
  const content = input.value.trim()

  if (!content || loading.value) return

  messages.value.push({
    role: 'user',
    content,
  })

  input.value = ''
  errorMessage.value = ''
  agentStatus.value = '正在连接 Agent...'
  loading.value = true

  messages.value.push({
    role: 'assistant',
    content: '',
    tools: [],
  })

      assistantIndex.value = messages.value.length - 1

  try {
    const response = await fetch('/api/agent', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        messages: messages.value
          .slice(0, -1)
          .map(({ role, content }) => ({ role, content })),
      }),
    })

    if (!response.ok) {
      const data = await response.json().catch(() => ({}))
      throw new Error(
        data.statusMessage || data.message || 'AI 请求失败',
      )
    }

    if (!response.body) {
      throw new Error('浏览器不支持读取流式响应')
    }

    const contentType = response.headers.get('content-type') || ''

    if (!contentType.includes('text/event-stream')) {
      throw new Error('服务端没有返回 SSE 数据')
    }

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''

    // 处理服务端发送的单个 SSE 事件
    function handleEvent(eventText: string) {
      let eventName = ''
      const dataLines: string[] = []

      for (const line of eventText.split(/\r?\n/)) {
        if (line.startsWith('event:')) {
          eventName = line.slice(6).trim()
        } else if (line.startsWith('data:')) {
          dataLines.push(line.slice(5).trim())
        }
      }

      if (!eventName || dataLines.length === 0) return

      let data: any

      try {
        data = JSON.parse(dataLines.join('\n'))
      } catch {
        console.warn('[SSE] 无法解析事件数据:', eventText)
        return
      }

      const assistant = messages.value[assistantIndex.value]
      if (!assistant) return

      switch (eventName) {
        case 'agent_start':
          agentStatus.value = data.message || 'Agent 开始工作'
          break

        case 'thinking':
          agentStatus.value = data.message || 'Agent 正在分析问题'
          break

        case 'tool_start': {
          const toolName = data.tool || 'unknown'
          agentStatus.value = `正在调用工具：${toolName}`

          if (!assistant.tools) {
            assistant.tools = []
          }

          assistant.tools.push(`开始执行：${toolName}`)
          break
        }

        case 'tool_result': {
          const toolName = data.tool || 'unknown'
          const status = data.success ? '执行成功' : '执行失败'

          agentStatus.value = `${toolName}：${status}`

          if (!assistant.tools) {
            assistant.tools = []
          }

          assistant.tools.push(`${toolName}：${status}`)
          break
        }

        case 'answer':
          console.log('[SSE] 收到答案片段:', data.content)
          if (typeof data.content === 'string') {
            assistant.content += data.content
            agentStatus.value = '正在生成回答...'
          }
          break

        case 'agent_done':
          agentStatus.value = '任务完成'
          break

        case 'agent_error':
          throw new Error(data.message || 'Agent 执行失败')
      }
    }

    // 持续读取 SSE 数据
    while (true) {
      const { done, value } = await reader.read()

      if (done) break

      buffer += decoder.decode(value, { stream: true })

      // SSE 事件之间使用空行分隔
      const events = buffer.split(/\r?\n\r?\n/)
      buffer = events.pop() || ''

      for (const eventText of events) {
        handleEvent(eventText)
      }
    }

    // 处理最后残留的数据
    buffer += decoder.decode()

    if (buffer.trim()) {
      handleEvent(buffer)
    }

    if (!messages.value[assistantIndex.value]?.content.trim()) {
      throw new Error('Agent 没有返回有效答案')
    }
  } catch (error) {
    errorMessage.value =
      error instanceof Error ? error.message : '请求失败'

    if (!messages.value[assistantIndex.value]?.content) {
      messages.value[assistantIndex.value]!.content =
        '抱歉，本次请求失败，请检查配置后重试。'
    }
  } finally {
    loading.value = false
    agentStatus.value = ''
  }
}
</script>

<template>
  <main class="app">
    <header class="header">
      <div class="logo">AgentFlow AI</div>
      <span class="status">● AI 在线助手</span>
    </header>

    <section class="chat">
      <div v-if="messages.length === 0" class="welcome">
        <h1>你好，我是 AgentFlow AI</h1>
        <p>你的智能 AI 助手，有什么技术问题可以问我？</p>
      </div>

      <div
        v-for="(message, index) in messages"
        :key="index"
        class="message"
        :class="message.role"
      >
        <div class="avatar">
          {{ message.role === 'user' ? '我' : 'AI' }}
        </div>

        <div class="content">
  <div
    v-if="message.role === 'assistant' && index === assistantIndex && loading"
    class="agent-status"
  >
    <span class="loading-dot"></span>
    {{ agentStatus || 'Agent 正在工作...' }}
  </div>

  <div
    v-if="message.role === 'assistant' && message.tools?.length"
    class="tool-list"
  >
    <div
      v-for="(tool, toolIndex) in message.tools"
      :key="toolIndex"
      class="tool-item"
    >
      <span>⚙</span>
      {{ tool }}
    </div>
  </div>

  <div>
    {{ message.content }}
  </div>

  <span
    v-if="message.role === 'assistant' && loading && !message.content"
    class="typing-cursor"
  >▍</span>
</div>
      </div>

      <p v-if="errorMessage" class="error">
        {{ errorMessage }}
      </p>
    </section>

    <form class="input-area" @submit.prevent="sendMessage">
      <textarea
        v-model="input"
        placeholder="向 AgentFlow AI 提问..."
        :disabled="loading"
        @keydown.enter.exact.prevent="sendMessage"
      />

      <button type="submit" :disabled="loading || !input.trim()">
        {{ loading ? '生成中...' : '发送' }}
      </button>
    </form>

    <footer>AgentFlow AI · Powered by DeepSeek</footer>
  </main>
</template>

<style>
* {
  box-sizing: border-box;
}

body {
  margin: 0;
  background: #0b1020;
  color: #e5e7eb;
  font-family: Arial, sans-serif;
}

.app {
  min-height: 100vh;
  display: flex;
  flex-direction: column;
}

.header {
  height: 64px;
  padding: 0 32px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid #252d40;
}

.logo {
  font-size: 20px;
  font-weight: 700;
}

.status {
  color: #34d399;
  font-size: 13px;
}

.chat {
  width: min(850px, 92%);
  flex: 1;
  margin: 40px auto;
}

.welcome {
  text-align: center;
  margin: 100px 0;
}

.welcome h1 {
  font-size: 32px;
}

.welcome p {
  color: #9ca3af;
}

.message {
  display: flex;
  gap: 14px;
  margin: 24px 0;
  line-height: 1.8;
  white-space: pre-wrap;
}

.avatar {
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  border-radius: 10px;
  background: #26334f;
  display: grid;
  place-items: center;
  font-size: 13px;
}

.user .avatar {
  background: #2563eb;
}

.content {
  padding: 7px 0;
  overflow-wrap: anywhere;
}

.input-area {
  width: min(850px, 92%);
  margin: 0 auto;
  padding: 16px;
  background: #151d30;
  border: 1px solid #303c54;
  border-radius: 16px;
  display: flex;
  gap: 12px;
}

textarea {
  flex: 1;
  min-height: 55px;
  max-height: 150px;
  resize: vertical;
  color: white;
  background: transparent;
  border: none;
  outline: none;
  font-size: 15px;
}

button {
  padding: 0 24px;
  border: none;
  border-radius: 10px;
  color: white;
  background: #2563eb;
  cursor: pointer;
}

button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.error {
  color: #f87171;
}

footer {
  text-align: center;
  color: #64748b;
  font-size: 12px;
  padding: 20px;
}
.agent-status {
  color: #60a5fa;
  font-size: 13px;
  margin-bottom: 12px;
}

.loading-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  margin-right: 7px;
  border-radius: 50%;
  background: #60a5fa;
  animation: pulse 1s infinite;
}

.tool-list {
  margin-bottom: 12px;
  padding: 10px 12px;
  background: #151d30;
  border: 1px solid #303c54;
  border-radius: 8px;
  font-size: 12px;
  color: #9ca3af;
}

.tool-item {
  padding: 3px 0;
}

.typing-cursor {
  color: #60a5fa;
  animation: blink 1s infinite;
}

@keyframes pulse {
  50% {
    opacity: 0.3;
  }
}

@keyframes blink {
  50% {
    opacity: 0;
  }
}
</style>

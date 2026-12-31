
import {
  createError,
  readBody,
  sendStream,
  setResponseHeader,
} from 'h3'

interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)

  if (!config.deepseekApiKey) {
    throw createError({
      statusCode: 500,
      statusMessage: 'DeepSeek API Key 未配置',
    })
  }

  const body = await readBody<{
    messages: ChatMessage[]
  }>(event)

  if (
    !Array.isArray(body?.messages) ||
    body.messages.length === 0 ||
    body.messages.length > 20
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: '消息格式不正确',
    })
  }

  const messages = body.messages

  for (const message of messages) {
    if (
      !['user', 'assistant'].includes(message.role) ||
      typeof message.content !== 'string' ||
      message.content.length > 10000
    ) {
      throw createError({
        statusCode: 400,
        statusMessage: '消息内容不合法',
      })
    }
  }

  const upstream = await fetch(
    'https://api.deepseek.com/chat/completions',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.deepseekApiKey}`,
      },
      body: JSON.stringify({
        model: 'deepseek-flash',
        thinking: {
          type: 'disabled',
        },
        messages: [
          {
            role: 'system',
            content:
              '你是 AgentFlow 企业智能助手，擅长软件开发、技术架构和 AI Agent。',
          },
          ...messages,
        ],
        stream: true,
      }),
    },
  )

  if (!upstream.ok) {
    const errorText = await upstream.text()

    console.error('DeepSeek API Error:', errorText)

    throw createError({
      statusCode: upstream.status,
      statusMessage: 'DeepSeek API 请求失败',
    })
  }

  if (!upstream.body) {
    throw createError({
      statusCode: 502,
      statusMessage: '模型没有返回数据流',
    })
  }

  setResponseHeader(
    event,
    'Content-Type',
    'text/event-stream; charset=utf-8',
  )

  setResponseHeader(event, 'Cache-Control', 'no-cache')
  setResponseHeader(event, 'X-Accel-Buffering', 'no')

  return sendStream(event, upstream.body)
})

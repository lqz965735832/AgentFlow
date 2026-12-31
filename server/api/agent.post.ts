import { createError, readBody } from 'h3'
import { tools, executeTool, executeSearchTool } from '../utils/agent-tools'

interface ChatMessage {
    role: 'user' | 'assistant'
    content: string
}

const MAX_AGENT_ROUNDS = 5
const MAX_TOOL_CALLS_PER_ROUND = 5
const MAX_TOTAL_TOOL_CALLS = 10
const TOOL_TIMEOUT_MS = 15000

export default defineEventHandler(async (event) => {
    const config = useRuntimeConfig(event)

    if (!config.deepseekApiKey) {
        throw createError({
            statusCode: 500,
            statusMessage: 'API Key 未配置',
        })
    }

    const body = await readBody<{ messages: ChatMessage[] }>(event)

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

    for (const message of body.messages) {
        if (
            !message ||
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

    const messages: any[] = [
        {
            role: 'system',
            content: `
你是一个可以调用多个工具的 AI Agent。

你必须根据用户的问题选择合适的工具，不能伪造工具执行结果。

可用工具：

1. calculator
用于加减乘除。
运算类型：add、subtract、multiply、divide。

2. get_current_time
用于获取当前服务器日期、时间和星期。
用户询问现在几点、今天日期、星期几时使用。

3. web_search
用于搜索最新新闻、最新技术、近期事件和外部资料。
必须根据搜索工具返回的 results 回答。
不得编造搜索结果、网页链接或发布时间。
回答涉及搜索结果时，尽量列出来源标题和 URL。

工具选择规则：
- 数学问题调用 calculator。
- 时间问题调用 get_current_time。
- 最新资讯和外部资料问题调用 web_search。
- 工具执行失败时，如实告知用户。
            `,
        },
        ...body.messages,
    ]

    // 设置 SSE 响应头
    const res = event.node.res

    res.statusCode = 200
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
    res.flushHeaders()

    // 发送 SSE 事件
    const sendEvent = (eventName: string, data: unknown) => {
        if (res.writableEnded || res.destroyed) return

        res.write(`event: ${eventName}\n`)
        res.write(`data: ${JSON.stringify(data)}\n\n`)
    }

    const toolResults: any[] = []
    let totalToolCalls = 0

    try {
        sendEvent('agent_start', {
            message: 'Agent 已开始处理任务',
        })

        // Agent 决策循环
        for (let round = 1; round <= MAX_AGENT_ROUNDS; round++) {
            const roundStartTime = Date.now()

            sendEvent('thinking', {
                round,
                message: `正在进行第 ${round} 轮分析`,
            })

            console.log(`[Agent] 开始第 ${round} 轮决策`)

            const response = await fetch(
                'https://api.deepseek.com/chat/completions',
                {
                    method: 'POST',
                    signal: AbortSignal.timeout(30000),
                    headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${config.deepseekApiKey}`,
                    },
                    body: JSON.stringify({
                        model: 'deepseek-flash',
                        thinking: {
                            type: 'disabled',
                        },
                        messages,
                        tools,
                        tool_choice: round === MAX_AGENT_ROUNDS
                            ? 'none'
                            : 'auto',
                        stream: false,
                    }),
                },
            )

            if (!response.ok) {
                const detail = await response.text()
                console.error('[Agent] 模型请求失败:', detail)

                throw new Error('模型请求失败')
            }

            const data = await response.json() as any
            const assistantMessage = data.choices?.[0]?.message

            if (!assistantMessage) {
                throw new Error('模型响应格式异常')
            }

            const toolCalls = assistantMessage.tool_calls || []

            console.log(
                `[Agent] 第 ${round} 轮工具调用数量:`,
                toolCalls.length,
            )

            // 没有工具调用，说明 Agent 已完成决策
            if (toolCalls.length === 0) {
                console.log(
                    `[Agent] 第 ${round} 轮决策耗时: ${Date.now() - roundStartTime}ms`,
                )

                break
            }

            if (toolCalls.length > MAX_TOOL_CALLS_PER_ROUND) {
                throw new Error('单轮工具调用次数超限')
            }

            messages.push(assistantMessage)

            // 执行本轮工具
            for (const call of toolCalls) {
                if (totalToolCalls >= MAX_TOTAL_TOOL_CALLS) {
                    throw new Error('Agent 工具调用总次数超限')
                }

                totalToolCalls++

                const toolName = call.function?.name
                let rawArgs: unknown

                try {
                    rawArgs = JSON.parse(call.function.arguments || '{}')
                } catch {
                    rawArgs = null
                }

                sendEvent('tool_start', {
                    tool: toolName || 'unknown',
                    arguments: rawArgs,
                    round,
                    message: `正在执行工具：${toolName || '未知工具'}`,
                })

                console.log(`[Agent] 开始执行工具: ${toolName}`)

                let result: unknown

                try {
                    if (!toolName || rawArgs === null) {
                        throw new Error('工具名称或参数格式错误')
                    }

                    const toolPromise = Promise.resolve().then(() => {
                        if (toolName === 'web_search') {
                            return executeSearchTool(
                                rawArgs,
                                config.tavilyApiKey,
                            )
                        }

                        return executeTool(toolName, rawArgs)
                    })

                    let timeoutId: ReturnType<typeof setTimeout> | undefined

                    const timeoutPromise = new Promise<never>((_, reject) => {
                        timeoutId = setTimeout(() => {
                            reject(new Error('工具执行超时（15秒）'))
                        }, TOOL_TIMEOUT_MS)
                    })

                    try {
                        result = await Promise.race([
                            toolPromise,
                            timeoutPromise,
                        ])
                    } finally {
                        if (timeoutId) {
                            clearTimeout(timeoutId)
                        }
                    }

                    console.log(`[Agent] 工具 ${toolName} 执行成功`)
                } catch (error) {
                    result = {
                        error: error instanceof Error
                            ? error.message
                            : '工具执行失败',
                    }

                    console.error(
                        `[Agent] 工具 ${toolName} 执行失败:`,
                        result,
                    )
                }

                toolResults.push({
                    tool: toolName,
                    arguments: rawArgs,
                    result,
                    round,
                })

                sendEvent('tool_result', {
                    tool: toolName,
                    result,
                    round,
                    success: !(result && typeof result === 'object' && 'error' in result),
                })

                messages.push({
                    role: 'tool',
                    tool_call_id: call.id,
                    content: JSON.stringify(result),
                })
            }

            console.log(
                `[Agent] 第 ${round} 轮总耗时: ${Date.now() - roundStartTime}ms`,
            )
        }

        // 使用完整上下文生成最终答案，并开启模型流式输出
        sendEvent('thinking', {
            message: '工具执行完成，正在整理最终答案',
        })

        const finalResponse = await fetch(
            'https://api.deepseek.com/chat/completions',
            {
                method: 'POST',
                signal: AbortSignal.timeout(60000),
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${config.deepseekApiKey}`,
                },
                body: JSON.stringify({
                    model: 'deepseek-flash',
                    thinking: {
                        type: 'disabled',
                    },
                    messages,
                    stream: true,
                }),
            },
        )

        if (!finalResponse.ok || !finalResponse.body) {
            const detail = await finalResponse.text()
            console.error('[Agent] 最终回答请求失败:', detail)

            throw new Error('最终答案生成失败')
        }

        const reader = finalResponse.body.getReader()
        const decoder = new TextDecoder()
        let buffer = ''
        let fullAnswer = ''

        while (true) {
            const { done, value } = await reader.read()

            if (done) break

            buffer += decoder.decode(value, { stream: true })

            const lines = buffer.split('\n')
            buffer = lines.pop() || ''

            for (const line of lines) {
                const trimmedLine = line.trim()

                if (!trimmedLine.startsWith('data:')) continue

                const payload = trimmedLine.slice(5).trim()

                if (payload === '[DONE]') continue

                try {
                    const chunk = JSON.parse(payload)
                    const content = chunk.choices?.[0]?.delta?.content

                    if (typeof content === 'string' && content.length > 0) {
                        fullAnswer += content

                        sendEvent('answer', {
                            content,
                        })
                    }
                } catch {
                    // 忽略无法解析的数据块
                }
            }
        }

        // 处理缓冲区中最后残留的数据
        if (buffer.trim().startsWith('data:')) {
            const payload = buffer.trim().slice(5).trim()

            if (payload && payload !== '[DONE]') {
                try {
                    const chunk = JSON.parse(payload)
                    const content = chunk.choices?.[0]?.delta?.content

                    if (typeof content === 'string' && content.length > 0) {
                        fullAnswer += content

                        sendEvent('answer', {
                            content,
                        })
                    }
                } catch {
                    // 忽略最后一个无法解析的数据块
                }
            }
        }

        if (!fullAnswer.trim()) {
            throw new Error('Agent 未能生成有效答案，请重试')
        }

        sendEvent('agent_done', {
            answer: fullAnswer,
            toolUsed: toolResults.length > 0,
            toolResults,
            totalToolCalls,
        })

        console.log('[Agent] Agent Loop 执行结束')
        console.log('[Agent] 工具总调用次数:', totalToolCalls)
    } catch (error) {
        console.error('[Agent] 执行失败:', error)

        sendEvent('agent_error', {
            message: error instanceof Error
                ? error.message
                : 'Agent 执行失败',
        })
    } finally {
        if (!res.writableEnded) {
            res.end()
        }
    }
})
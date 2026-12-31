
export interface CalculatorArgs {
    a: number
    b: number
    operation: 'add' | 'subtract' | 'multiply' | 'divide'
}

export interface TimeArgs {
    // 当前工具不需要参数
}

export interface SearchArgs {
    query: string
}

// 工具定义：提供给 DeepSeek，让模型知道有哪些工具可用
export const tools = [
    {
        type: 'function',
        function: {
            name: 'calculator',
            description: '执行加法、减法、乘法和除法',
            parameters: {
                type: 'object',
                properties: {
                    a: {
                        type: 'number',
                        description: '第一个数字',
                    },
                    b: {
                        type: 'number',
                        description: '第二个数字',
                    },
                    operation: {
                        type: 'string',
                        enum: ['add', 'subtract', 'multiply', 'divide'],
                        description: '运算类型',
                    },
                },
                required: ['a', 'b', 'operation'],
                additionalProperties: false,
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'get_current_time',
            description: '获取服务器当前的日期、时间和星期',
            parameters: {
                type: 'object',
                properties: {},
                additionalProperties: false,
            },
        },
    },
    {
        type: 'function',
        function: {
            name: 'web_search',
            description: '搜索互联网，获取最新信息、新闻、技术文档和网页资料。用户询问最新消息、实时信息或需要外部资料时调用。',
            parameters: {
                type: 'object',
                properties: {
                    query: {
                        type: 'string',
                        description: '需要搜索的关键词或问题',
                    },
                },
                required: ['query'],
                additionalProperties: false,
            },
        },
    },
]

// 检查计算器参数
function validateCalculatorArgs(raw: unknown): CalculatorArgs {
    if (
        typeof raw !== 'object' ||
        raw === null ||
        Array.isArray(raw)
    ) {
        throw new Error('计算器参数必须是对象')
    }

    const args = raw as Record<string, unknown>

    const allowedKeys = ['a', 'b', 'operation']

    if (Object.keys(args).some(key => !allowedKeys.includes(key))) {
        throw new Error('计算器参数包含不允许的字段')
    }

    if (
        typeof args.a !== 'number' ||
        !Number.isFinite(args.a) ||
        typeof args.b !== 'number' ||
        !Number.isFinite(args.b)
    ) {
        throw new Error('计算器参数必须是有效数字')
    }

    if (
        !['add', 'subtract', 'multiply', 'divide'].includes(
            args.operation as string,
        )
    ) {
        throw new Error('不支持的运算类型')
    }

    const MAX_NUMBER = 1e12

    if (
        Math.abs(args.a) > MAX_NUMBER ||
        Math.abs(args.b) > MAX_NUMBER
    ) {
        throw new Error('计算数字超出允许范围')
    }

    if (args.operation === 'divide' && args.b === 0) {
        throw new Error('除数不能为零')
    }

    return {
        a: args.a,
        b: args.b,
        operation: args.operation as CalculatorArgs['operation'],
    }
}

// 执行计算器
function executeCalculator(raw: unknown) {
    const args = validateCalculatorArgs(raw)

    let result: number

    switch (args.operation) {
        case 'add':
            result = args.a + args.b
            break

        case 'subtract':
            result = args.a - args.b
            break

        case 'multiply':
            result = args.a * args.b
            break

        case 'divide':
            result = args.a / args.b
            break
    }

    if (!Number.isFinite(result)) {
        throw new Error('计算结果超出有效范围')
    }

    return {
        ...args,
        result,
    }
}

// 检查无参数工具是否收到多余参数
function validateEmptyArgs(raw: unknown): void {
    if (
        typeof raw !== 'object' ||
        raw === null ||
        Array.isArray(raw) ||
        Object.keys(raw).length !== 0
    ) {
        throw new Error('该工具不接受任何参数')
    }
}

// 执行获取当前时间工具
function executeCurrentTime(raw: unknown) {
    validateEmptyArgs(raw)

    const now = new Date()

    return {
        iso: now.toISOString(),
        timestamp: now.getTime(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        localTime: now.toLocaleString('zh-CN'),
    }
}

function validateSearchArgs(raw: unknown): SearchArgs {
  if (
    typeof raw !== 'object' ||
    raw === null ||
    Array.isArray(raw)
  ) {
    throw new Error('搜索参数必须是对象')
  }

  const args = raw as Record<string, unknown>

  if (
    Object.keys(args).some(key => key !== 'query')
  ) {
    throw new Error('搜索参数包含不允许的字段')
  }

  if (
    typeof args.query !== 'string' ||
    !args.query.trim()
  ) {
    throw new Error('搜索关键词不能为空')
  }

  if (args.query.length > 300) {
    throw new Error('搜索关键词不能超过 300 个字符')
  }

  return {
    query: args.query.trim(),
  }
}

export async function executeSearchTool(
  raw: unknown,
  apiKey: string,
) {
  const args = validateSearchArgs(raw)

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`
  } else {
    // 无 API Key 时使用 Tavily 官方提供的限额访问模式
    headers['X-Tavily-Access-Mode'] = 'keyless'
  }

  const response = await fetch(
    'https://api.tavily.com/search',
    {
      method: 'POST',
      headers,
      body: JSON.stringify({
        query: args.query,
        search_depth: 'basic',
        topic: 'general',
        max_results: 5,
        include_answer: false,
        include_raw_content: false,
        include_usage: true,
      }),
      signal: AbortSignal.timeout(20000),
    },
  )

  if (!response.ok) {
    const errorText = await response.text()

    console.error('[Search Tool] API 错误:', response.status, errorText)

    throw new Error(`搜索服务请求失败，HTTP ${response.status}`)
  }

  const data = await response.json() as any

  return {
    query: args.query,
    results: (data.results || []).map((item: any) => ({
      title: item.title || '',
      url: item.url || '',
      content: item.content || '',
      score: item.score ?? null,
      publishedDate: item.published_date || null,
    })),
    usage: data.usage || null,
  }
}

// 工具执行入口：所有工具统一从这里调度
export function executeTool(name: string, rawArgs: unknown) {
    switch (name) {
        case 'calculator':
            return executeCalculator(rawArgs)

        case 'get_current_time':
            return executeCurrentTime(rawArgs)

        default:
            throw new Error(`不支持的工具：${name}`)
    }
}

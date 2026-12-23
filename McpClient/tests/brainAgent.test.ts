import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockCompile = vi.fn()
const mockAddNode = vi.fn().mockReturnThis()
const mockAddEdge = vi.fn().mockReturnThis()
const mockAddConditionalEdges = vi.fn().mockReturnThis()

const MockAnnotation = Object.assign(
  vi.fn().mockReturnValue({ spec: 'field-spec' }),
  { Root: vi.fn().mockReturnValue({ State: {}, channels: {} }) }
)

vi.mock('@langchain/langgraph', () => ({
  Annotation: MockAnnotation,
  messagesStateReducer: vi.fn(),
  StateGraph: vi.fn().mockImplementation(function() {
    return {
      addNode: mockAddNode,
      addEdge: mockAddEdge,
      addConditionalEdges: mockAddConditionalEdges,
      compile: mockCompile,
    }
  }),
  END: '__end__',
  START: '__start__',
}))

vi.mock('@langchain/langgraph/prebuilt', () => ({
  ToolNode: vi.fn().mockImplementation(function(tools: any) {
    return { tools, invoke: vi.fn().mockResolvedValue({ messages: [] }) }
  }),
}))

vi.mock('@langchain/core/messages', () => ({
  AIMessage: vi.fn().mockImplementation(function(content: string) {
    return { content, getType: () => 'ai', tool_calls: [], additional_kwargs: {} }
  }),
  HumanMessage: vi.fn().mockImplementation(function(content: string) {
    return { content, getType: () => 'human', additional_kwargs: {} }
  }),
  SystemMessage: vi.fn().mockImplementation(function(content: string) {
    return { content, getType: () => 'system' }
  }),
}))

vi.mock('../utilities/logger', () => ({
  Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock('../utilities/prompts', () => ({
  SYSTEM_PROMPT: 'You are a helpful assistant.',
  CLASSIFICATION_PROMPT: 'Classify this document.',
}))

describe('BrainAgent', () => {
  let BrainAgent: typeof import('../application/agents/brainAgent.js').BrainAgent
  let mockLlmService: any

  beforeEach(async () => {
    vi.resetModules()
    mockCompile.mockClear()
    mockCompile.mockReturnValue({
      invoke: vi.fn().mockResolvedValue({
        messages: [{ content: 'final answer', getType: () => 'ai' }],
      }),
    })
    mockAddNode.mockClear()
    mockAddEdge.mockClear()
    mockAddConditionalEdges.mockClear()

    const bindToolsMock = vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({ content: 'response', tool_calls: [] }),
    })

    mockLlmService = {
      getModel: vi.fn().mockReturnValue({
        bindTools: bindToolsMock,
        invoke: vi.fn().mockResolvedValue({ content: 'plain response', tool_calls: [] }),
      }),
    }

    const mod = await import('../application/agents/brainAgent.js')
    BrainAgent = mod.BrainAgent
  })

  it('constructs without throwing', () => {
    expect(() => new BrainAgent(mockLlmService, [])).not.toThrow()
  })

  it('binds tools to LLM when tools are provided', () => {
    const tools = [{ name: 'tool-1' }]
    new BrainAgent(mockLlmService, tools as any)
    expect(mockLlmService.getModel().bindTools).toHaveBeenCalledWith(tools)
  })

  it('does not bind tools when tools array is empty', () => {
    new BrainAgent(mockLlmService, [])
    expect(mockLlmService.getModel().bindTools).not.toHaveBeenCalled()
  })

  it('compile() calls StateGraph.compile() and returns self', () => {
    const agent = new BrainAgent(mockLlmService, [])
    const result = agent.compile()
    expect(mockCompile).toHaveBeenCalled()
    expect(result).toBe(agent)
  })

  it('node() throws when not compiled', async () => {
    const agent = new BrainAgent(mockLlmService, [])
    await expect(agent.node({ messages: [] })).rejects.toThrow('not compiled')
  })

  it('invoke() throws when not compiled', async () => {
    const agent = new BrainAgent(mockLlmService, [])
    await expect(agent.invoke([], 'sess')).rejects.toThrow('not compiled')
  })

  it('invoke() calls compiledSubgraph.invoke with messages and sessionId config', async () => {
    const compiledSubgraph = {
      invoke: vi.fn().mockResolvedValue({
        messages: [{ content: 'answer', getType: () => 'ai' }],
      }),
    }
    mockCompile.mockReturnValueOnce(compiledSubgraph)

    const agent = new BrainAgent(mockLlmService, [])
    agent.compile()
    const msgs = [{ content: 'question', getType: () => 'human', additional_kwargs: {} }]
    await agent.invoke(msgs as any, 'my-session')

    expect(compiledSubgraph.invoke).toHaveBeenCalledWith(
      expect.objectContaining({ messages: msgs }),
      expect.objectContaining({ configurable: expect.objectContaining({ thread_id: 'my-session' }) })
    )
  })

  it('invoke() returns string content from last message', async () => {
    const compiledSubgraph = {
      invoke: vi.fn().mockResolvedValue({
        messages: [{ content: 'the final answer', getType: () => 'ai' }],
      }),
    }
    mockCompile.mockReturnValueOnce(compiledSubgraph)

    const agent = new BrainAgent(mockLlmService, [])
    agent.compile()
    const result = await agent.invoke([], 'sess')
    expect(result).toBe('the final answer')
  })

  it('invoke() joins array content blocks into a string', async () => {
    const compiledSubgraph = {
      invoke: vi.fn().mockResolvedValue({
        messages: [{ content: [{ text: 'Part1' }, { text: 'Part2' }], getType: () => 'ai' }],
      }),
    }
    mockCompile.mockReturnValueOnce(compiledSubgraph)

    const agent = new BrainAgent(mockLlmService, [])
    agent.compile()
    const result = await agent.invoke([], 'sess')
    expect(result).toBe('Part1Part2')
  })

  it('compile() passes checkpointer when provided', () => {
    const checkpointer = { get: vi.fn(), put: vi.fn(), putWrites: vi.fn() }
    const agent = new BrainAgent(mockLlmService, [])
    agent.compile(checkpointer as any)
    expect(mockCompile).toHaveBeenCalledWith({ checkpointer })
  })

  it('compile() calls compile() with no args when no checkpointer', () => {
    const agent = new BrainAgent(mockLlmService, [])
    agent.compile()
    expect(mockCompile).toHaveBeenCalledWith()
  })

  it('agentNode prepends SystemMessage when messages is empty', async () => {
    const invokeResult = { content: 'response', tool_calls: [], getType: () => 'ai' }
    const withConfig = vi.fn().mockReturnValue({ invoke: vi.fn().mockResolvedValue(invokeResult) })
    const agent = new BrainAgent(mockLlmService, [])
    ;(agent as any).llmWithTools = { withConfig }
    const result = await (agent as any).agentNode({ messages: [], metadata: {}, documentFetched: false })
    expect(result.messages).toHaveLength(1)
    expect(result.messages[0]).toBe(invokeResult)
  })

  it('agentNode logs tool result when last message is a tool message', async () => {
    const toolMsg = { content: 'tool output', getType: () => 'tool' }
    const aiMsg = { content: 'response', tool_calls: [], getType: () => 'ai' }
    const withConfig = vi.fn().mockReturnValue({ invoke: vi.fn().mockResolvedValue(aiMsg) })
    const agent = new BrainAgent(mockLlmService, [])
    ;(agent as any).llmWithTools = { withConfig }
    const { Logger } = await import('../utilities/logger.js')
    const result = await (agent as any).agentNode({ messages: [toolMsg], metadata: {}, documentFetched: false })
    expect(result.messages[0]).toBe(aiMsg)
    expect((Logger.info as any)).toHaveBeenCalledWith(expect.stringContaining('Tool result'), 'BrainAgent')
  })

  it('shouldContinue returns "tools" when last message has tool_calls', () => {
    const agent = new BrainAgent(mockLlmService, [])
    const state = {
      messages: [{ tool_calls: [{ name: 'fetch', args: {} }], getType: () => 'ai' }],
      documentFetched: false,
    }
    expect((agent as any).shouldContinue(state)).toBe('tools')
  })

  it('shouldContinue returns END when no tool_calls and documentFetched is false', () => {
    const agent = new BrainAgent(mockLlmService, [])
    const state = {
      messages: [{ tool_calls: [], getType: () => 'ai' }],
      documentFetched: false,
    }
    expect((agent as any).shouldContinue(state)).toBe('__end__')
  })

  it('shouldContinue returns "classify_agent" when documentFetched is true and classificationAgent is available', () => {
    const mockClassAgent = { compiledSubgraph: {} }
    const agent = new BrainAgent(mockLlmService, [], mockClassAgent as any)
    const state = {
      messages: [{ tool_calls: [], getType: () => 'ai' }],
      documentFetched: true,
    }
    expect((agent as any).shouldContinue(state)).toBe('classify_agent')
  })

  it('shouldContinue returns END when documentFetched is true but no classificationAgent', () => {
    const agent = new BrainAgent(mockLlmService, [])
    const state = {
      messages: [{ tool_calls: [], getType: () => 'ai' }],
      documentFetched: true,
    }
    expect((agent as any).shouldContinue(state)).toBe('__end__')
  })

  it('shouldContinue returns END when documentFetched is true but classificationAgent has no compiledSubgraph', () => {
    const mockClassAgent = { compiledSubgraph: null }
    const agent = new BrainAgent(mockLlmService, [], mockClassAgent as any)
    const state = {
      messages: [{ tool_calls: [], getType: () => 'ai' }],
      documentFetched: true,
    }
    expect((agent as any).shouldContinue(state)).toBe('__end__')
  })

  it('classificationSubgraphNode returns error message when no classificationAgent', async () => {
    const agent = new BrainAgent(mockLlmService, [])
    const result = await (agent as any).classificationSubgraphNode({ messages: [], metadata: {}, documentFetched: false })
    expect(result.messages[0].content).toContain('not configured')
    expect(result.documentFetched).toBe(false)
  })

  it('classificationSubgraphNode resets documentFetched to false after successful invocation', async () => {
    const mockSubgraphInvoke = vi.fn().mockResolvedValue({
      messages: [{ content: 'classified', getType: () => 'ai' }],
    })
    const mockClassAgent = { compiledSubgraph: { invoke: mockSubgraphInvoke } }
    const agent = new BrainAgent(mockLlmService, [], mockClassAgent as any)
    const toolMsg = { content: '{"documentContent":"doc content"}', getType: () => 'tool' }
    const state = {
      messages: [toolMsg],
      metadata: { tenantId: 't1', documentId: 'd1', siteUrl: 'https://site' },
      documentFetched: true,
    }
    const result = await (agent as any).classificationSubgraphNode(state, {})
    expect(mockSubgraphInvoke).toHaveBeenCalled()
    expect(result.messages[0].content).toBe('classified')
    expect(result.documentFetched).toBe(false)
  })

  it('invoke() serialises array content with unknown block type to JSON string', async () => {
    const compiledSubgraph = {
      invoke: vi.fn().mockResolvedValue({
        messages: [{ content: [{ unknown: 'block' }], getType: () => 'ai' }],
      }),
    }
    mockCompile.mockReturnValueOnce(compiledSubgraph)
    const agent = new BrainAgent(mockLlmService, [])
    agent.compile()
    const result = await agent.invoke([], 'sess')
    expect(result).toContain('unknown')
  })

  it('node() returns messages from compiledSubgraph', async () => {
    const compiledSubgraph = {
      invoke: vi.fn().mockResolvedValue({ messages: [{ content: 'result', getType: () => 'ai' }] }),
    }
    mockCompile.mockReturnValueOnce(compiledSubgraph)
    const agent = new BrainAgent(mockLlmService, [])
    agent.compile()
    const result = await agent.node({ messages: [] })
    expect(result.messages).toHaveLength(1)
  })
})

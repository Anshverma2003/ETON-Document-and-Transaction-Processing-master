import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockCompile = vi.fn().mockReturnValue({ invoke: vi.fn().mockResolvedValue({ messages: [] }) })
const mockAddNode = vi.fn().mockReturnThis()
const mockAddEdge = vi.fn().mockReturnThis()
const mockAddConditionalEdges = vi.fn().mockReturnThis()

const MockAnnotationFn = Object.assign(
  vi.fn().mockReturnValue({ spec: 'field-spec' }),
  { Root: vi.fn().mockReturnValue({ State: {}, channels: {} }) }
)

vi.mock('@langchain/langgraph', () => ({
  Annotation: MockAnnotationFn,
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
  ToolNode: vi.fn().mockImplementation(function(t: any) { return { tools: t } }),
}))

vi.mock('@langchain/core/messages', () => ({
  AIMessage: vi.fn().mockImplementation(function(c: string) { return { content: c, getType: () => 'ai', tool_calls: [] } }),
  SystemMessage: vi.fn().mockImplementation(function(c: string) { return { content: c, getType: () => 'system' } }),
}))

vi.mock('../utilities/logger', () => ({
  Logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}))

vi.mock('../utilities/prompts', () => ({
  SYSTEM_PROMPT: 'system',
  CLASSIFICATION_PROMPT: 'classify',
}))

vi.mock('../application/agents/classificationSchema', () => ({
  ClassificationOutputSchema: { describe: vi.fn().mockReturnThis() },
}))

describe('ClassificationAgent', () => {
  let ClassificationAgent: typeof import('../application/agents/classificationAgent.js').ClassificationAgent
  let mockLlmService: any

  beforeEach(async () => {
    vi.resetModules()
    mockCompile.mockClear()

    const mockWithStructuredOutput = vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({ DocumentType: 'Invoice' }),
    })
    const mockBindTools = vi.fn().mockReturnValue({
      invoke: vi.fn().mockResolvedValue({ content: 'response', tool_calls: [] }),
    })

    mockLlmService = {
      getModel: vi.fn().mockReturnValue({
        bindTools: mockBindTools,
        withStructuredOutput: mockWithStructuredOutput,
      }),
    }

    const mod = await import('../application/agents/classificationAgent.js')
    ClassificationAgent = mod.ClassificationAgent
  })

  it('constructs without throwing', () => {
    expect(() => new ClassificationAgent(mockLlmService, [])).not.toThrow()
  })

  it('binds tools when tools are provided', () => {
    const tools = [{ name: 'tool-1' }]
    new ClassificationAgent(mockLlmService, tools as any)
    expect(mockLlmService.getModel().bindTools).toHaveBeenCalledWith(tools)
  })

  it('calls withStructuredOutput on the base LLM', () => {
    new ClassificationAgent(mockLlmService, [])
    expect(mockLlmService.getModel().withStructuredOutput).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ name: 'classification_result' })
    )
  })

  it('compiledSubgraph is null before compile()', () => {
    const agent = new ClassificationAgent(mockLlmService, [])
    expect(agent.compiledSubgraph).toBeNull()
  })

  it('compile() sets compiledSubgraph and returns self', () => {
    const compiled = { invoke: vi.fn() }
    mockCompile.mockReturnValueOnce(compiled)
    const agent = new ClassificationAgent(mockLlmService, [])
    const result = agent.compile()
    expect(agent.compiledSubgraph).toBe(compiled)
    expect(result).toBe(agent)
  })

  it('compile() uses checkpointer when provided', () => {
    const checkpointer = { get: vi.fn(), put: vi.fn() }
    const agent = new ClassificationAgent(mockLlmService, [])
    agent.compile(checkpointer as any)
    expect(mockCompile).toHaveBeenCalledWith({ checkpointer })
  })

  it('compile() without checkpointer calls compile with no args', () => {
    const agent = new ClassificationAgent(mockLlmService, [])
    agent.compile()
    expect(mockCompile).toHaveBeenCalledWith()
  })

  describe('agentNode (private)', () => {
    it('prepends SystemMessage and calls llmWithTools when messages are empty', async () => {
      const agent = new ClassificationAgent(mockLlmService, [])
      const invokeResult = { content: 'response', tool_calls: [], getType: () => 'ai' }
      const structuredInvoke = vi.fn().mockResolvedValue({ DocumentType: 'Invoice' })
      ;(agent as any).llmWithTools = { invoke: vi.fn().mockResolvedValue(invokeResult) }
      ;(agent as any).llmWithStructuredOutput = { invoke: structuredInvoke }
      await (agent as any).agentNode({ messages: [] })
      expect((agent as any).llmWithTools.invoke).toHaveBeenCalled()
    })

    it('returns tool call message early when tool_calls are present', async () => {
      const agent = new ClassificationAgent(mockLlmService, [])
      const toolCallResult = { content: '', tool_calls: [{ name: 'tool', args: {} }], getType: () => 'ai' }
      ;(agent as any).llmWithTools = { invoke: vi.fn().mockResolvedValue(toolCallResult) }
      const result = await (agent as any).agentNode({ messages: [{ content: 'q', getType: () => 'human' }] })
      expect(result.messages[0]).toBe(toolCallResult)
    })

    it('calls withStructuredOutput when no tool_calls and wraps result in AIMessage', async () => {
      const agent = new ClassificationAgent(mockLlmService, [])
      const noToolsResult = { content: 'done', tool_calls: [], getType: () => 'ai' }
      const structuredResult = { DocumentType: 'Invoice', Confidence: 0.9 }
      const structuredInvoke = vi.fn().mockResolvedValue(structuredResult)
      ;(agent as any).llmWithTools = { invoke: vi.fn().mockResolvedValue(noToolsResult) }
      ;(agent as any).llmWithStructuredOutput = { invoke: structuredInvoke }
      const result = await (agent as any).agentNode({ messages: [] })
      expect(structuredInvoke).toHaveBeenCalled()
      expect(result.messages[0].content).toContain('Invoice')
    })
  })

  describe('shouldContinue (private)', () => {
    it('returns "tools" when last message has tool_calls', () => {
      const agent = new ClassificationAgent(mockLlmService, [])
      const state = { messages: [{ tool_calls: [{ name: 'tool', args: {} }] }] }
      expect((agent as any).shouldContinue(state)).toBe('tools')
    })

    it('returns END when last message has no tool_calls', () => {
      const agent = new ClassificationAgent(mockLlmService, [])
      const state = { messages: [{ tool_calls: [] }] }
      expect((agent as any).shouldContinue(state)).toBe('__end__')
    })

    it('returns END when last message has undefined tool_calls', () => {
      const agent = new ClassificationAgent(mockLlmService, [])
      const state = { messages: [{ tool_calls: undefined }] }
      expect((agent as any).shouldContinue(state)).toBe('__end__')
    })
  })
})

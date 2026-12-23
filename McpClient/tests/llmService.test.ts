import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockModelInstance = { name: 'mock-model' }
const MockAzureChatOpenAI = vi.fn().mockImplementation(function() { return mockModelInstance })

vi.mock('@langchain/openai', () => ({
  AzureChatOpenAI: MockAzureChatOpenAI,
}))

describe('LlmService', () => {
  let LlmService: typeof import('../infrastructure/llmService.js').LlmService

  beforeEach(async () => {
    vi.resetModules()
    vi.mock('@langchain/openai', () => ({ AzureChatOpenAI: MockAzureChatOpenAI }))
    MockAzureChatOpenAI.mockClear()
    const mod = await import('../infrastructure/llmService.js')
    LlmService = mod.LlmService
  })

  afterEach(() => {
    delete process.env.AZURE_OPENAI_ENDPOINT
    delete process.env.AZURE_OPENAI_API_KEY
    delete process.env.AZURE_OPENAI_DEPLOYMENT_NAME
    delete process.env.AZURE_OPENAI_API_VERSION
  })

  function setValidEnv() {
    process.env.AZURE_OPENAI_ENDPOINT = 'https://my-instance.openai.azure.com/'
    process.env.AZURE_OPENAI_API_KEY = 'test-key'
    process.env.AZURE_OPENAI_DEPLOYMENT_NAME = 'gpt-4'
  }

  it('throws when AZURE_OPENAI_ENDPOINT is missing', () => {
    process.env.AZURE_OPENAI_API_KEY = 'key'
    process.env.AZURE_OPENAI_DEPLOYMENT_NAME = 'dep'
    const service = new LlmService()
    expect(() => service.getModel()).toThrow()
  })

  it('throws when AZURE_OPENAI_API_KEY is missing', () => {
    process.env.AZURE_OPENAI_ENDPOINT = 'https://test.openai.azure.com/'
    process.env.AZURE_OPENAI_DEPLOYMENT_NAME = 'dep'
    const service = new LlmService()
    expect(() => service.getModel()).toThrow()
  })

  it('throws when AZURE_OPENAI_DEPLOYMENT_NAME is missing', () => {
    process.env.AZURE_OPENAI_ENDPOINT = 'https://test.openai.azure.com/'
    process.env.AZURE_OPENAI_API_KEY = 'key'
    const service = new LlmService()
    expect(() => service.getModel()).toThrow()
  })

  it('returns an AzureChatOpenAI model when env vars are present', () => {
    setValidEnv()
    const service = new LlmService()
    const model = service.getModel()
    expect(model).toBe(mockModelInstance)
    expect(MockAzureChatOpenAI).toHaveBeenCalledOnce()
  })

  it('extracts instance name from endpoint hostname', () => {
    setValidEnv()
    const service = new LlmService()
    service.getModel()
    expect(MockAzureChatOpenAI).toHaveBeenCalledWith(
      expect.objectContaining({
        azureOpenAIApiInstanceName: 'my-instance',
      })
    )
  })

  it('uses default API version when AZURE_OPENAI_API_VERSION is not set', () => {
    setValidEnv()
    const service = new LlmService()
    service.getModel()
    expect(MockAzureChatOpenAI).toHaveBeenCalledWith(
      expect.objectContaining({
        azureOpenAIApiVersion: '2024-02-01',
      })
    )
  })

  it('uses custom API version when AZURE_OPENAI_API_VERSION is set', () => {
    setValidEnv()
    process.env.AZURE_OPENAI_API_VERSION = '2024-05-01'
    const service = new LlmService()
    service.getModel()
    expect(MockAzureChatOpenAI).toHaveBeenCalledWith(
      expect.objectContaining({
        azureOpenAIApiVersion: '2024-05-01',
      })
    )
  })

  it('returns the cached model on second call (singleton model)', () => {
    setValidEnv()
    const service = new LlmService()
    const first = service.getModel()
    const second = service.getModel()
    expect(first).toBe(second)
    expect(MockAzureChatOpenAI).toHaveBeenCalledOnce()
  })
})

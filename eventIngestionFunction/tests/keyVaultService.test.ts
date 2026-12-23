import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockGetSecret = vi.fn()
const MockSecretClient = vi.fn().mockImplementation(function () { return { getSecret: mockGetSecret } })
const MockDefaultAzureCredential = vi.fn()

vi.mock('@azure/keyvault-secrets', () => ({ SecretClient: MockSecretClient }))
vi.mock('@azure/identity', () => ({ DefaultAzureCredential: MockDefaultAzureCredential }))

describe('keyVaultService', () => {
  let getTenantCredentials: typeof import('../src/services/keyVaultService').getTenantCredentials

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    vi.mock('@azure/keyvault-secrets', () => ({ SecretClient: MockSecretClient }))
    vi.mock('@azure/identity', () => ({ DefaultAzureCredential: MockDefaultAzureCredential }))
    const mod = await import('../src/services/keyVaultService')
    getTenantCredentials = mod.getTenantCredentials
  })

  afterEach(() => {
    delete process.env.TENANT_SERVICE_ACCOUNT_USERNAME
    delete process.env.TENANT_SERVICE_ACCOUNT_PASSWORD
    delete process.env.KEY_VAULT_URL
  })

  it('returns env credentials when both env vars are set', async () => {
    process.env.TENANT_SERVICE_ACCOUNT_USERNAME = 'user@tenant.com'
    process.env.TENANT_SERVICE_ACCOUNT_PASSWORD = 'secret'
    const result = await getTenantCredentials('tenant-1')
    expect(result).toEqual({ username: 'user@tenant.com', password: 'secret' })
    expect(MockSecretClient).not.toHaveBeenCalled()
  })

  it('throws when KEY_VAULT_URL is missing and env credentials are not set', async () => {
    await expect(getTenantCredentials('tenant-1')).rejects.toThrow('Missing KEY_VAULT_URL')
  })

  it('fetches credentials from Key Vault when env vars are not set', async () => {
    process.env.KEY_VAULT_URL = 'https://myvault.vault.azure.net'
    mockGetSecret
      .mockResolvedValueOnce({ value: 'kv-user@tenant.com' })
      .mockResolvedValueOnce({ value: 'kv-password' })
    const result = await getTenantCredentials('tenant-1')
    expect(result).toEqual({ username: 'kv-user@tenant.com', password: 'kv-password' })
    expect(MockSecretClient).toHaveBeenCalledWith('https://myvault.vault.azure.net', expect.anything())
    expect(mockGetSecret).toHaveBeenCalledWith('tenant-1-username')
    expect(mockGetSecret).toHaveBeenCalledWith('tenant-1-password')
  })

  it('throws when Key Vault secrets have no value', async () => {
    process.env.KEY_VAULT_URL = 'https://myvault.vault.azure.net'
    mockGetSecret
      .mockResolvedValueOnce({ value: null })
      .mockResolvedValueOnce({ value: null })
    await expect(getTenantCredentials('tenant-1')).rejects.toThrow('Tenant credentials missing')
  })

  it('creates SecretClient with DefaultAzureCredential', async () => {
    process.env.KEY_VAULT_URL = 'https://myvault.vault.azure.net'
    mockGetSecret
      .mockResolvedValueOnce({ value: 'u' })
      .mockResolvedValueOnce({ value: 'p' })
    await getTenantCredentials('tenant-1')
    expect(MockDefaultAzureCredential).toHaveBeenCalled()
  })

  it('reuses cached SecretClient across calls', async () => {
    process.env.KEY_VAULT_URL = 'https://myvault.vault.azure.net'
    mockGetSecret.mockResolvedValue({ value: 'val' })
    await getTenantCredentials('t1')
    await getTenantCredentials('t2')
    expect(MockSecretClient).toHaveBeenCalledTimes(1)
  })
})

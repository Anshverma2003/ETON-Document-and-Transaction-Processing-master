import { describe, it, expect } from 'vitest'
import { AppConstants } from '../src/utilities/appConstants'

describe('AppConstants', () => {
  describe('ENV keys', () => {
    it('has SHAREPOINT_CLIENT_ID', () => {
      expect(AppConstants.ENV.SHAREPOINT_CLIENT_ID).toBe('SHAREPOINT_CLIENT_ID')
    })

    it('has SHAREPOINT_CLIENT_SECRET', () => {
      expect(AppConstants.ENV.SHAREPOINT_CLIENT_SECRET).toBe('SHAREPOINT_CLIENT_SECRET')
    })

    it('has MCP_CLIENT_URL', () => {
      expect(AppConstants.ENV.MCP_CLIENT_URL).toBe('MCP_CLIENT_URL')
    })

    it('has MCP_CONCURRENCY_LIMIT', () => {
      expect(AppConstants.ENV.MCP_CONCURRENCY_LIMIT).toBe('MCP_CONCURRENCY_LIMIT')
    })

    it('has AZURE_STORAGE_CONNECTION_STRING', () => {
      expect(AppConstants.ENV.AZURE_STORAGE_CONNECTION_STRING).toBe('AZURE_STORAGE_CONNECTION_STRING')
    })

    it('has AZURE_SERVICE_BUS_CONNECTION_STRING', () => {
      expect(AppConstants.ENV.AZURE_SERVICE_BUS_CONNECTION_STRING).toBe('AZURE_SERVICE_BUS_CONNECTION_STRING')
    })

    it('has AZURE_SERVICE_BUS_QUEUE_NAME', () => {
      expect(AppConstants.ENV.AZURE_SERVICE_BUS_QUEUE_NAME).toBe('AZURE_SERVICE_BUS_QUEUE_NAME')
    })

    it('has DOCUMENT_QUEUE_NAME', () => {
      expect(AppConstants.ENV.DOCUMENT_QUEUE_NAME).toBe('DOCUMENT_QUEUE_NAME')
    })

    it('has ACTIVITY_TRACKER_QUEUE_NAME', () => {
      expect(AppConstants.ENV.ACTIVITY_TRACKER_QUEUE_NAME).toBe('ACTIVITY_TRACKER_QUEUE_NAME')
    })
  })

  describe('TABLE_STORAGE', () => {
    it('has DELTA_TOKEN_TABLE set to DeltaTokens', () => {
      expect(AppConstants.TABLE_STORAGE.DELTA_TOKEN_TABLE).toBe('DeltaTokens')
    })
  })
})

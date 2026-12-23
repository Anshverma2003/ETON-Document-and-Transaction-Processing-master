import { describe, it, expect } from 'vitest'
import { AppConstants } from '../utilities/appConstants'

describe('AppConstants', () => {
  describe('ENV', () => {
    it('has AZURE_FUNC_URL key', () => {
      expect(AppConstants.ENV.AZURE_FUNC_URL).toBe('AZURE_FUNC_URL')
    })

    it('has AZURE_FUNC_KEY key', () => {
      expect(AppConstants.ENV.AZURE_FUNC_KEY).toBe('AZURE_FUNC_KEY')
    })

    it('has PORT key', () => {
      expect(AppConstants.ENV.PORT).toBe('PORT')
    })

    it('has NODE_ENV key', () => {
      expect(AppConstants.ENV.NODE_ENV).toBe('NODE_ENV')
    })

    it('all ENV values are non-empty strings', () => {
      for (const [key, value] of Object.entries(AppConstants.ENV)) {
        expect(typeof value).toBe('string')
        expect(value.length).toBeGreaterThan(0)
      }
    })
  })

  describe('DEFAULTS', () => {
    it('has PORT default of 3001', () => {
      expect(AppConstants.DEFAULTS.PORT).toBe(3001)
    })

    it('PORT default is a number', () => {
      expect(typeof AppConstants.DEFAULTS.PORT).toBe('number')
    })

    it('has SERVER_NAME', () => {
      expect(typeof AppConstants.DEFAULTS.SERVER_NAME).toBe('string')
      expect(AppConstants.DEFAULTS.SERVER_NAME.length).toBeGreaterThan(0)
    })

    it('has SERVER_VERSION', () => {
      expect(typeof AppConstants.DEFAULTS.SERVER_VERSION).toBe('string')
    })
  })

  describe('HTTP', () => {
    it('has FUNCTIONS_KEY_HEADER', () => {
      expect(AppConstants.HTTP.FUNCTIONS_KEY_HEADER).toBe('x-functions-key')
    })

    it('has CONTENT_TYPE_JSON', () => {
      expect(AppConstants.HTTP.CONTENT_TYPE_JSON).toBe('application/json')
    })
  })

  describe('ROUTES', () => {
    it('has SCHEMA route', () => {
      expect(AppConstants.ROUTES.SCHEMA).toBe('/schema')
    })

    it('has SSE route', () => {
      expect(AppConstants.ROUTES.SSE).toBe('/sse')
    })

    it('has MESSAGES route', () => {
      expect(AppConstants.ROUTES.MESSAGES).toBe('/messages')
    })

    it('has HEALTH route', () => {
      expect(AppConstants.ROUTES.HEALTH).toBe('/health')
    })
  })
})

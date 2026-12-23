export const AppConstants = {
  ENV: {
    AZURE_FUNC_URL: "AZURE_FUNC_URL",
    AZURE_FUNC_KEY: "AZURE_FUNC_KEY",
    PORT: "PORT",
    NODE_ENV: "NODE_ENV",
  },
  DEFAULTS: {
    PORT: 3001,
    SERVER_NAME: "eton-mcp-server",
    SERVER_VERSION: "1.0.0",
  },
  HTTP: {
    FUNCTIONS_KEY_HEADER: "x-functions-key",
    CONTENT_TYPE_HEADER: "Content-Type",
    CONTENT_TYPE_JSON: "application/json",
  },
  ROUTES: {
    SCHEMA: "/schema",
    SSE: "/sse",
    MESSAGES: "/messages",
    HEALTH: "/health",
  },
  QUERY_PARAMS: {
    SESSION_ID: "sessionId",
  },
  MCP: {
    CONTENT_TYPE_TEXT: "text" as const,
  },
} as const;

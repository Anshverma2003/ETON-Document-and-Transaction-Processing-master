export const ApiConstants = {
  DOCUMENT_INTELLIGENCE: {
    API_VERSION: "2024-11-30",
    ANALYZE_PATH: "documentintelligence/documentModels/prebuilt-layout:analyze",
  },
  GRAPH: {
    BASE: "https://graph.microsoft.com/v1.0",
    DEFAULT_SCOPE: "https://graph.microsoft.com/.default",
  },
  AAD: {
    BASE: "https://login.microsoftonline.com",
  },
} as const;
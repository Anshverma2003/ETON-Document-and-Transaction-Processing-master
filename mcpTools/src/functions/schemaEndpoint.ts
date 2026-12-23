import { app, HttpRequest, HttpResponseInit } from "@azure/functions";

const TOOL_SCHEMAS = [
  {
    name: "fetchDocument",
    description:
      "Downloads a document from SharePoint and returns its full content as Markdown. For binary files (PDF, DOCX, images), text is automatically extracted using Azure Document Intelligence. Always returns contentMarkdown — never returns base64.",
    parameters: {
      tenantId: {
        type: "string",
        description: "Azure tenant ID for the SharePoint organisation",
      },
      documentId: {
        type: "string",
        description: "The unique ID of the document in the SharePoint drive",
      },
      documentUrl: {
        type: "string",
        description:
          "Pre-signed download URL from Microsoft Graph API (@microsoft.graph.downloadUrl). Use this URL directly — no auth header needed.",
      },
      siteUrl: {
        type: "string",
        description: "SharePoint site URL where the ActivityTracker.xlsx is located (e.g. https://tenant.sharepoint.com/sites/EtonTest)",
        optional: true,
      },
      fileName: {
        type: "string",
        description: "File name including extension (e.g. invoice.pdf)",
        optional: true,
      },
    },
  },
  {
    name: "duplicatecheck",
    description:
      "Checks whether a document with the same file name already exists in the Processed or Archived folders in SharePoint. If a duplicate is found, moves the existing copies to the Duplicate folder. Call this before processing a document to avoid reprocessing.",
    parameters: {
      tenantId: {
        type: "string",
        description: "Azure tenant ID for the SharePoint organisation",
      },
      siteUrl: {
        type: "string",
        description: "Full SharePoint site URL (e.g. https://tenant.sharepoint.com/sites/EtonTest)",
      },
      documentId: {
        type: "string",
        description: "The unique ID of the document in the SharePoint drive",
      },
      fileName: {
        type: "string",
        description: "File name including extension (e.g. invoice.pdf)",
      },
    },
  },
  {
    name: "classifyTool",
    description:
      "Retrieves the tenant-specific system prompt AND the complete list of ALL document types with their subtypes in a single call. Returns: (1) systemPrompt with extraction rules, naming conventions, and classification instructions. (2) documentTypes array where each entry contains ContentTypeID, ContentType, and a SubTypes array with SubTypeID and SubType. Use this to select both DocumentType and DocumentSubType in one step.",
    parameters: {
      tenantId: {
        type: "string",
        description: "Azure tenant ID — used to locate the tenant-specific configuration in blob storage",
      },
      documentId: {
        type: "string",
        description: "The unique ID of the document being classified (required for activity tracker)",
      },
      siteUrl: {
        type: "string",
        description: "SharePoint site URL where the ActivityTracker.xlsx is located (required for activity tracker)",
      },
      documentUrl: {
        type: "string",
        description: "Document download URL",
        optional: true,
      },
      originalName: {
        type: "string",
        description: "Original file name (used for activity tracker)",
        optional: true,
      },
    },
  },
  {
    name: "fetchValidTags",
    description:
      "Retrieves the valid tags configuration for a tenant. Call this after determining the document type and subtype to get the list of allowed tags for the classification output. Returns the valid tags config with allowed tag values.",
    parameters: {
      tenantId: {
        type: "string",
        description: "Azure tenant ID — used to locate the tenant-specific tags configuration",
      },
    },
  },
  {
    name: "validateEntity",
    description:
      "Validates required tag fields and matches extracted entities against the tenant valid entity config. If asofDate or EndingMarketValue is missing, stops execution and marks the activity tracker as Fail. Returns the matched entities only.",
    parameters: {
      tenantId: {
        type: "string",
        description: "Azure tenant ID — used to locate the tenant-specific configuration",
      },
      documentId: {
        type: "string",
        description: "The unique ID of the document being validated",
      },
      siteUrl: {
        type: "string",
        description: "SharePoint site URL where the ActivityTracker.xlsx is located",
      },
      documentUrl: {
        type: "string",
        description: "Document download URL",
        optional: true,
      },
      originalName: {
        type: "string",
        description: "Original file name",
        optional: true,
      },
      tags: {
        type: "object",
        description: "Extracted tag payload containing asofDate, EndingMarketValue, and EntityList",
      },
      extractedEntities: {
        type: "array",
        description: "Entities extracted from document intelligence",
      },
    },
  },
  {
    name: "renameDocument",
    description:
      "Builds the standardized file name, uploads the renamed file to the SharePoint Processed folder, and moves the original file to the Archive folder. Call this LAST after validateEntity and validateSecurity have both succeeded. Returns the built file name.",
    parameters: {
      tenantId: {
        type: "string",
        description: "Azure tenant ID",
      },
      documentId: {
        type: "string",
        description: "The unique ID of the document being processed",
      },
      siteUrl: {
        type: "string",
        description: "SharePoint site URL where the ActivityTracker.xlsx is located",
      },
      documentUrl: {
        type: "string",
        description: "Document download URL",
        optional: true,
      },
      originalName: {
        type: "string",
        description: "Original file name",
        optional: true,
      },
      entityName: {
        type: "string",
        description: "Resolved entity name selected by the LLM from validateEntity results",
      },
      securityName: {
        type: "string",
        description: "Resolved security name selected by the LLM from validateSecurity results",
      },
      documentType: {
        type: "string",
        description: "Classified document type",
      },
      documentSubType: {
        type: "string",
        description: "Classified document subtype — omit for doc types that have no subtype",
        optional: true,
      },
      asofDate: {
        type: "string",
        description: "As-of date in YYYYMMDD format from the extracted tags",
      },
    },
  },
  {
    name: "uploadToAtlas5",
    description:
      "Uploads the renamed document to Atlas5 using the UploadDocumentWrapper API. Call this LAST after renameDocument has succeeded. Requires the renamed file name (from renameDocument response) and the target entity key (edt_id from validateEntity). Returns documentKey, relationshipId, and documentGuid from Atlas5.",
    parameters: {
      tenantId: {
        type: "string",
        description: "Azure tenant ID",
      },
      documentId: {
        type: "string",
        description: "The unique ID of the document being processed",
      },
      siteUrl: {
        type: "string",
        description: "SharePoint site URL",
      },
      documentUrl: {
        type: "string",
        description: "Document download URL",
        optional: true,
      },
      originalName: {
        type: "string",
        description: "Original file name",
        optional: true,
      },
      fileName: {
        type: "string",
        description: "The renamed file name returned by renameDocument (e.g. '2024-10-04 - American Express - Peter Smith - Bill Pay.pdf')",
      },
      targetEntityKey: {
        type: "string",
        description: "The entity ID (edt_id) from the best matched entity returned by validateEntity",
      },
    },
  },
  {
    name: "validateSecurity",
    description:
      "Validates extracted security entities against tenant valid security configuration. Fails fast when required tags are missing or when no security match is found.",
    parameters: {
      tenantId: {
        type: "string",
        description: "Azure tenant ID used to locate tenant-specific security configuration",
      },
      documentId: {
        type: "string",
        description: "The unique ID of the document being classified",
      },
      siteUrl: {
        type: "string",
        description: "SharePoint site URL where the ActivityTracker.xlsx is located",
      },
      documentUrl: {
        type: "string",
        description: "Document download URL",
        optional: true,
      },
      originalName: {
        type: "string",
        description: "Original file name (used for activity tracker)",
        optional: true,
      },
      tags: {
        type: "object",
        description: "Extracted tags payload including asofDate and EndingMarketValue",
      },
      extractedEntities: {
        type: "array",
        description: "Extracted entity list from classification output",
      },
    },
  },
];

async function schemaEndpoint(
  _request: HttpRequest
): Promise<HttpResponseInit> {
  return {
    status: 200,
    jsonBody: TOOL_SCHEMAS,
  };
}

app.http("schema", {
  methods: ["GET"],
  authLevel: "function",
  route: "schema",
  handler: schemaEndpoint,
});

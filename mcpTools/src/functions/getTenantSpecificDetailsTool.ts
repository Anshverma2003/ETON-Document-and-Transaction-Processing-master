import { app, HttpRequest, HttpResponseInit } from "@azure/functions";
import { getTenantPrompt } from "../services/blobStorageService";
import { DocumentTypeConfigService } from "../services/documentTypeConfigService";
import { AppConstants } from "../utilities/appConstants";
import { callFileStatusUpdate } from "../utilities/statusUpdateHelper";
import type { TenantPromptRequest } from "../models/tenantPromptModels";
import { Logger } from "../utilities/logger";
import { enrichSpan } from "../utilities/telemetry";

interface GetTenantSpecificDetailsRequest extends TenantPromptRequest {
  documentId: string;
  siteUrl: string;
  documentUrl?: string;
  originalName?: string;
}

async function getTenantSpecificDetailsTool(
  request: HttpRequest
): Promise<HttpResponseInit> {
  let body: GetTenantSpecificDetailsRequest | undefined;

  try {
    try {
      body = await request.json() as GetTenantSpecificDetailsRequest;
    } catch {
      Logger.error("getTenantSpecificDetailsTool", new Error("Failed to parse request body"));
      return { status: 400, jsonBody: { error: "Invalid JSON body" } };
    }

    if (!body?.tenantId || !body?.documentId || !body?.siteUrl) {
      return {
        status: 400,
        jsonBody: { error: "Missing required fields: tenantId, documentId, siteUrl" },
      };
    }

    enrichSpan("getTenantSpecificDetailsTool", body);

    const connectionString = process.env[AppConstants.ENV.AZURE_STORAGE_CONNECTION_STRING];
    const containerName = process.env[AppConstants.ENV.TENANT_CONFIGS_CONTAINER_NAME];

    if (!connectionString || !containerName) {
      Logger.error("getTenantSpecificDetailsTool", new Error("AZURE_STORAGE_CONNECTION_STRING and TENANT_CONFIGS_CONTAINER_NAME must be configured."));
      return {
        status: 500,
        jsonBody: { error: "Storage configuration missing" },
      };
    }

    await callFileStatusUpdate({
      tenantId: body.tenantId,
      documentId: body.documentId,
      siteUrl: body.siteUrl,
      documentUrl: body.documentUrl,
      originalName: body.originalName,
      status: AppConstants.STATUS.CLASSIFYING,
    });

    const configService = new DocumentTypeConfigService(connectionString, containerName);

    const [promptResult, documentTypes] = await Promise.all([
      getTenantPrompt(body),
      configService.getAllDocumentTypesWithSubTypes(body.tenantId),
    ]);

    Logger.info(`getTenantSpecificDetailsTool tenant=${body.tenantId} doc=${body.documentId} docTypes=${documentTypes.length}`, "getTenantSpecificDetailsTool", { tenantId: body.tenantId, documentId: body.documentId });

    await callFileStatusUpdate({
      tenantId: body.tenantId,
      documentId: body.documentId,
      siteUrl: body.siteUrl,
      documentUrl: body.documentUrl,
      originalName: body.originalName,
      status: AppConstants.STATUS.CLASSIFICATION_DATA_RETRIEVED,
    });

    return {
      status: 200,
      jsonBody: { ...promptResult, documentTypes },
    };
  } catch (error: any) {
    Logger.error("getTenantSpecificDetailsTool", error);

    if (body?.tenantId && body?.documentId && body?.siteUrl) {
      await callFileStatusUpdate({
        tenantId: body.tenantId,
        documentId: body.documentId,
        siteUrl: body.siteUrl,
        documentUrl: body.documentUrl,
        originalName: body.originalName,
        status: AppConstants.STATUS.CLASSIFICATION_FAILED,
        remarks: error?.message ?? "Unknown error during classification",
      });
    }

    return { status: 500, jsonBody: { error: error?.message ?? "Internal server error" } };
  }
}

app.http("getTenantSpecificDetails", {
  methods: ["POST"],
  authLevel: "function",
  route: "classifyTool",
  handler: getTenantSpecificDetailsTool,
});

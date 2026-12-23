import { app, HttpRequest, HttpResponseInit } from "@azure/functions";
import { getValidSecurityConfig } from "../services/blobStorageService";
import { AppConstants } from "../utilities/appConstants";
import { callFileStatusUpdate } from "../utilities/statusUpdateHelper";
import { parseIfString } from "../utilities/parseHelper";
import { Logger } from "../utilities/logger";
import { enrichSpan } from "../utilities/telemetry";
import type {
  ValidateSecurityRequest,
  ValidateSecurityResponse,
  ValidSecurityConfigItem,
} from "../models/validateSecurityModels";
import type { ValidTagEntity, ValidTagsConfig } from "../models/validTagsModels";

function normalize(value: unknown): string {
  return String(value ?? "").toLowerCase().replace(/[\s,-]/g, "").trim();
}

async function validateSecurityTool(
  request: HttpRequest
): Promise<HttpResponseInit> {
  let body: ValidateSecurityRequest;

  try {
    body = (await request.json()) as ValidateSecurityRequest;
  } catch {
    Logger.error("validateSecurityTool", new Error("Failed to parse request body"));
    return { status: 400, jsonBody: { error: "Invalid JSON body" } };
  }

  let tags: ValidTagsConfig;
  let extractedEntities: ValidTagEntity[];

  try {
    tags = parseIfString(body.tags);
    extractedEntities = parseIfString(body.extractedEntities);
  } catch {
    return {
      status: 400,
      jsonBody: { error: "Invalid JSON in tags or extractedEntities" },
    };
  }

  if (!body?.tenantId || !body?.documentId || !body?.siteUrl || !tags || !extractedEntities) {
    return {
      status: 400,
      jsonBody: {
        error: "Missing required fields: tenantId, documentId, siteUrl, tags, extractedEntities",
      },
    };
  }

  enrichSpan("validateSecurityTool", body);

  Logger.info(`validateSecurityTool tenant=${body.tenantId} doc=${body.documentId}`, "validateSecurityTool", { tenantId: body.tenantId, documentId: body.documentId });

  try {
    const validSecurityConfig = await getValidSecurityConfig(body.tenantId);
    const validAssets = validSecurityConfig.assets ?? [];

    const normalizedAssets = validAssets
      .filter((item) => item?.id !== null && item?.id !== undefined && normalize(item?.name).length > 0)
      .map((item) => ({
        item,
        normalizedName: normalize(item.name),
      }));

    const matchedById = new Map<number, ValidSecurityConfigItem>();

    for (const extractedEntity of extractedEntities) {
      const searchTerm = normalize(extractedEntity.Entity);
      if (!searchTerm) continue;

      for (const configEntry of normalizedAssets) {
        if (
          configEntry.normalizedName.includes(searchTerm) ||
          searchTerm.includes(configEntry.normalizedName)
        ) {
          matchedById.set(configEntry.item.id, configEntry.item);
        }
      }
    }

    const matchedSecurities = Array.from(matchedById.values())
      .sort((a, b) => a.name.localeCompare(b.name));

    if (matchedSecurities.length === 0) {
      await callFileStatusUpdate({
        tenantId: body.tenantId,
        documentId: body.documentId,
        siteUrl: body.siteUrl,
        documentUrl: body.documentUrl,
        originalName: body.originalName,
        status: AppConstants.STATUS.FAIL,
        remarks: "No valid security match found in validSecurityConfig",
      });

      return {
        status: 400,
        jsonBody: { error: "No valid security match found in validSecurityConfig" },
      };
    }

    Logger.info(
      `validateSecurityTool completed: matchedSecurities=${matchedSecurities.length}`,
      "validateSecurityTool",
      { tenantId: body.tenantId, documentId: body.documentId, matchedCount: matchedSecurities.length }
    );

    const response: ValidateSecurityResponse = { matchedSecurities };
    return { status: 200, jsonBody: response };
  } catch (error) {
    Logger.error("validateSecurityTool", error, { tenantId: body.tenantId, documentId: body.documentId });

    await callFileStatusUpdate({
      tenantId: body.tenantId,
      documentId: body.documentId,
      siteUrl: body.siteUrl,
      documentUrl: body.documentUrl,
      originalName: body.originalName,
      status: AppConstants.STATUS.FAIL,
      remarks: error instanceof Error ? error.message : String(error),
    });

    return { status: 500, jsonBody: { error: "Internal server error" } };
  }
}

app.http("validateSecurity", {
  methods: ["POST"],
  authLevel: "function",
  route: "validateSecurity",
  handler: validateSecurityTool,
});

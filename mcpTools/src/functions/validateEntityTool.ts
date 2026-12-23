import { app, HttpRequest, HttpResponseInit } from "@azure/functions";
import { getValidEntityConfig } from "../services/blobStorageService";
import { AppConstants } from "../utilities/appConstants";
import { callFileStatusUpdate } from "../utilities/statusUpdateHelper";
import { parseIfString } from "../utilities/parseHelper";
import { Logger } from "../utilities/logger";
import { enrichSpan } from "../utilities/telemetry";
import type {
  ValidateEntityRequest,
  ValidateEntityResponse,
  ValidEntityConfigItem,
} from "../models/validateEntityModels";
import type { ValidTagsConfig, ValidTagEntity } from "../models/validTagsModels";

function normalizeEntityName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[,\s-]/g, "");
}

function hasSpaceOrHyphen(value: string): boolean {
  return /[\s-]/.test(value);
}

async function validateEntityTool(
  request: HttpRequest
): Promise<HttpResponseInit> {
  Logger.info("validateEntityTool triggered", "validateEntityTool");

  let body: ValidateEntityRequest;

  try {
    body = await request.json() as ValidateEntityRequest;
  } catch {
    Logger.error("validateEntityTool", new Error("Failed to parse request body"));
    return { status: 400, jsonBody: { error: "Invalid JSON body" } };
  }

  let tags: ValidTagsConfig;
  let extractedEntities: ValidTagEntity[];

  try {
    tags = parseIfString<ValidTagsConfig>(body.tags);
    extractedEntities = parseIfString<ValidTagEntity[]>(body.extractedEntities);
  } catch {
    return {
      status: 400,
      jsonBody: {
        error: "Invalid JSON in tags or extractedEntities",
      },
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

  enrichSpan("validateEntityTool", body);

  Logger.info(`validateEntityTool tenant=${body.tenantId} doc=${body.documentId}`, "validateEntityTool", { tenantId: body.tenantId, documentId: body.documentId });

  const asofDate = tags.asofDate;
  const endingMarketValue = tags.EndingMarketValue;

  if (!asofDate || asofDate === AppConstants.TAG_VALUES.NULL || !endingMarketValue || endingMarketValue === AppConstants.TAG_VALUES.NULL) {
    await callFileStatusUpdate({
      tenantId: body.tenantId,
      documentId: body.documentId,
      siteUrl: body.siteUrl,
      documentUrl: body.documentUrl,
      originalName: body.originalName,
      status: AppConstants.STATUS.FAIL,
      remarks: "Missing required tag values: asofDate and EndingMarketValue are required",
    });

    return {
      status: 400,
      jsonBody: {
        error: "Missing required tag values: asofDate and EndingMarketValue are required",
      },
    };
  }

  try {
    const validEntityConfig = await getValidEntityConfig(body.tenantId);
    const validEntities = validEntityConfig.entities ?? [];
    const allowedEntityTypes = validEntityConfig.allowedEntityTypes;

    if (!allowedEntityTypes) {
      Logger.error("validateEntityTool", new Error("allowedEntityTypes not configured in validEntityConfig"), { tenantId: body.tenantId });
      await callFileStatusUpdate({
        tenantId: body.tenantId,
        documentId: body.documentId,
        siteUrl: body.siteUrl,
        documentUrl: body.documentUrl,
        originalName: body.originalName,
        status: AppConstants.STATUS.FAIL,
        remarks: "allowedEntityTypes not configured in validEntityConfig",
      });
      return {
        status: 500,
        jsonBody: { error: "allowedEntityTypes not configured in validEntityConfig" },
      };
    }

    const normalizedConfigEntities = validEntities.map((item) => ({
      item,
      normalizedName: normalizeEntityName(item.name),
    }));

    const matchedById = new Map<number, ValidEntityConfigItem>();

    for (const extractedEntity of extractedEntities) {
      const entityName: string = String(
        (extractedEntity as any).Entity ?? (extractedEntity as any).entity ?? ""
      ).trim();
      const entityType: string = String(
        (extractedEntity as any).EntityType ?? (extractedEntity as any).entityType ?? ""
      ).trim();

      if (!allowedEntityTypes.includes(entityType)) {
        continue;
      }

      if (!hasSpaceOrHyphen(entityName)) {
        continue;
      }

      const normalizedExtractedEntity = normalizeEntityName(entityName);
      if (!normalizedExtractedEntity) continue;

      for (const configEntry of normalizedConfigEntities) {
        if (configEntry.normalizedName.includes(normalizedExtractedEntity)) {
          matchedById.set(configEntry.item.id, configEntry.item);
        }
      }
    }

    const matchedEntities = Array.from(matchedById.values());

    if (matchedEntities.length === 0) {
      const skippedSummary = extractedEntities.map((e: any) => {
        const name = e.Entity ?? e.entity ?? "(unknown)";
        const type = e.EntityType ?? e.entityType ?? "(unknown)";
        return `${name} [${type}]`;
      }).join(", ");

      await callFileStatusUpdate({
        tenantId: body.tenantId,
        documentId: body.documentId,
        siteUrl: body.siteUrl,
        documentUrl: body.documentUrl,
        originalName: body.originalName,
        status: AppConstants.STATUS.FAIL,
        remarks: `No valid entity match found in validEntityConfig. Entities evaluated: ${skippedSummary}`,
      });

      return {
        status: 400,
        jsonBody: {
          error: `No valid entity match found in validEntityConfig. Entities evaluated: ${skippedSummary}`,
        },
      };
    }

    const response: ValidateEntityResponse = { matchedEntities };

    Logger.info(
      `validateEntityTool completed: matchedEntities=${matchedEntities.length}`,
      "validateEntityTool",
      { tenantId: body.tenantId, documentId: body.documentId, matchedCount: matchedEntities.length }
    );

    return { status: 200, jsonBody: response };
  } catch (error) {
    Logger.error("validateEntityTool", error, { tenantId: body.tenantId, documentId: body.documentId });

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

app.http("validateEntity", {
  methods: ["POST"],
  authLevel: "function",
  route: "validateEntity",
  handler: validateEntityTool,
});

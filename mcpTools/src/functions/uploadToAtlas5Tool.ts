import { app, HttpRequest, HttpResponseInit } from "@azure/functions";
import * as sql from "mssql";
import { callFileStatusUpdate } from "../utilities/statusUpdateHelper";
import { AppConstants } from "../utilities/appConstants";
import { ApiConstants } from "../utilities/apiConstants";
import { Logger } from "../utilities/logger";
import { enrichSpan } from "../utilities/telemetry";

function parseStorageConnectionString(connectionString: string): { accountName: string; accountKey: string } {
  const parts: Record<string, string> = {};
  for (const segment of connectionString.split(";")) {
    const idx = segment.indexOf("=");
    if (idx > 0) parts[segment.slice(0, idx)] = segment.slice(idx + 1);
  }
  return { accountName: parts["AccountName"] ?? "", accountKey: parts["AccountKey"] ?? "" };
}

interface UploadToAtlas5Request {
  tenantId: string;
  documentId: string;
  siteUrl: string;
  documentUrl?: string;
  originalName?: string;
  fileName: string;
  targetEntityKey: string | number;
}

interface UploadToAtlas5Response {
  documentKey: number;
  relationshipId: number;
  targetentitykey: number;
  filename: string;
  documentGuid: string;
}

interface Atlas5TokenResponse {
  access_token: string;
}

interface WrapperResponse {
  Status: string;
  Response: UploadToAtlas5Response;
}

async function runAtlas5SqlSteps(documentKey: number, relationshipId: number): Promise<void> {
  const server = process.env[AppConstants.ENV.ATLAS5_SQL_SERVER];
  const database = process.env[AppConstants.ENV.ATLAS5_SQL_DATABASE];
  const user = process.env[AppConstants.ENV.ATLAS5_SQL_USER];
  const password = process.env[AppConstants.ENV.ATLAS5_SQL_PASSWORD];

  if (!server || !database || !user || !password) {
    throw new Error("Missing Atlas5 SQL configuration. Check ATLAS5_SQL_SERVER, ATLAS5_SQL_DATABASE, ATLAS5_SQL_USER, ATLAS5_SQL_PASSWORD.");
  }

  const pool = await sql.connect({
    server,
    database,
    user,
    password,
    options: { encrypt: true, trustServerCertificate: false },
  });

  try {
    await pool.request()
      .input("documentKey", sql.Int, documentKey)
      .query("UPDATE web.dsi_doc_strg_itm_primary SET dsi_target_key = NULL, rst_row_id = 1 WHERE dsi_row_id = @documentKey");
    Logger.info(`resetDSI complete for documentKey=${documentKey}`, "uploadToAtlas5Tool", { documentKey });

    await pool.request()
      .input("relationshipId", sql.NVarChar, String(relationshipId))
      .input("documentKey", sql.NVarChar, String(documentKey))
      .query(`
        BEGIN TRANSACTION
        DECLARE @myid uniqueidentifier
        SET @myid = NEWID()
        EXEC [web].[usp_CreateWorkflow]
          @userId            = '-9999',
          @portalId          = '2',
          @tenantId          = '2',
          @relationshipId    = @relationshipId,
          @pl4_row_id        = '107',
          @targetTableSchema = 'web',
          @targetTableName   = 'dsi_doc_strg_itm',
          @targetFieldName   = 'dsi_row_id',
          @targetKey         = @documentKey,
          @call              = @myid
        COMMIT
      `);
    Logger.info(`createWorkflow complete for documentKey=${documentKey}, relationshipId=${relationshipId}`, "uploadToAtlas5Tool", { documentKey, relationshipId });
  } finally {
    await pool.close();
  }
}

async function getAtlas5AccessToken(): Promise<string> {
  const tenant = process.env[AppConstants.ENV.ATLAS5_TENANT];
  const clientId = process.env[AppConstants.ENV.ATLAS5_CLIENT_ID];
  const clientSecret = process.env[AppConstants.ENV.ATLAS5_CLIENT_SECRET];
  const username = process.env[AppConstants.ENV.ATLAS5_USERNAME];
  const password = process.env[AppConstants.ENV.ATLAS5_PASSWORD];
  const scope = process.env[AppConstants.ENV.ATLAS5_SCOPE];

  if (!tenant || !clientId || !clientSecret || !username || !password || !scope) {
    throw new Error("Missing Atlas5 auth configuration. Check ATLAS5_TENANT, ATLAS5_CLIENT_ID, ATLAS5_CLIENT_SECRET, ATLAS5_USERNAME, ATLAS5_PASSWORD, ATLAS5_SCOPE.");
  }

  const res = await fetch(
    `${ApiConstants.AAD.BASE}/${tenant}/oauth2/v2.0/token`,
    {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "password",
        client_id: clientId,
        client_secret: clientSecret,
        username,
        password,
        scope,
      }),
    }
  );

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Failed to acquire Atlas5 token: ${res.status} ${txt}`);
  }

  const token = await res.json() as Atlas5TokenResponse;
  return token.access_token;
}

async function uploadToAtlas5Tool(
  request: HttpRequest
): Promise<HttpResponseInit> {
  let body: UploadToAtlas5Request;

  try {
    body = await request.json() as UploadToAtlas5Request;
  } catch {
    Logger.error("uploadToAtlas5Tool", new Error("Failed to parse request body"));
    return { status: 400, jsonBody: { error: "Invalid JSON body" } };
  }

  if (!body?.tenantId || !body?.documentId || !body?.siteUrl || !body?.fileName || !body?.targetEntityKey) {
    return {
      status: 400,
      jsonBody: {
        error: "Missing required fields: tenantId, documentId, siteUrl, fileName, targetEntityKey",
      },
    };
  }

  enrichSpan("uploadToAtlas5Tool", body);

  Logger.info(`uploadToAtlas5Tool tenant=${body.tenantId} doc=${body.documentId} file=${body.fileName}`, "uploadToAtlas5Tool", { tenantId: body.tenantId, documentId: body.documentId });

  const wrapperUrl = process.env[AppConstants.ENV.ATLAS5_UPLOAD_WRAPPER_URL];
  const atlas5ApiBase = process.env[AppConstants.ENV.ATLAS5_API_BASE_URL];
  const atlas5Environment = process.env[AppConstants.ENV.ATLAS5_ENVIRONMENT];
  const containerName = process.env[AppConstants.ENV.ATLAS5_CONTAINER_NAME];
  const storageConnectionString = process.env[AppConstants.ENV.AZURE_STORAGE_CONNECTION_STRING];
  const entityKey = process.env[AppConstants.ENV.ATLAS5_ENTITY_KEY] ?? "-9999";

  if (!wrapperUrl || !atlas5ApiBase || !atlas5Environment || !containerName || !storageConnectionString) {
    Logger.error("uploadToAtlas5Tool", new Error("Atlas5 configuration incomplete"), { tenantId: body.tenantId });
    return {
      status: 500,
      jsonBody: { error: "Atlas5 configuration incomplete. Check ATLAS5_UPLOAD_WRAPPER_URL, ATLAS5_API_BASE_URL, ATLAS5_ENVIRONMENT, ATLAS5_CONTAINER_NAME, AZURE_STORAGE_CONNECTION_STRING." },
    };
  }

  const { accountName: storageAccountName, accountKey: storageAccessKey } = parseStorageConnectionString(storageConnectionString);

  try {
    const bearerToken = await getAtlas5AccessToken();

    const atlas5Url = `${atlas5ApiBase}/${atlas5Environment}/vuat/BatchingUploadDocument?entityKey=${entityKey}&targetentitykey=${body.targetEntityKey}`;

    const blobFileName = `${body.tenantId}/${body.fileName}`;

    const wrapperPayload = {
      URL: atlas5Url,
      Bearer: bearerToken,
      FileName: blobFileName,
      ContainerName: containerName,
      AccessKey: storageAccessKey,
      StorageAccountName: storageAccountName,
    };

    const wrapperRes = await fetch(wrapperUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(wrapperPayload),
    });

    if (!wrapperRes.ok) {
      const errText = await wrapperRes.text();
      throw new Error(`UploadDocumentWrapper failed: ${wrapperRes.status} ${errText}`);
    }

    const wrapperResult = await wrapperRes.json() as WrapperResponse;
    Logger.info(`Atlas5 upload complete: documentKey=${wrapperResult.Response?.documentKey}`, "uploadToAtlas5Tool", {
      tenantId: body.tenantId,
      documentId: body.documentId,
      documentKey: wrapperResult.Response?.documentKey,
      relationshipId: wrapperResult.Response?.relationshipId,
    });

    await runAtlas5SqlSteps(wrapperResult.Response?.documentKey, wrapperResult.Response?.relationshipId);

    await callFileStatusUpdate({
      tenantId: body.tenantId,
      documentId: body.documentId,
      siteUrl: body.siteUrl,
      documentUrl: body.documentUrl,
      originalName: body.originalName,
      status: AppConstants.STATUS.UPLOADED_TO_ATLAS5,
      remarks: `documentKey=${wrapperResult.Response?.documentKey}`,
    });

    return {
      status: 200,
      jsonBody: {
        documentKey: wrapperResult.Response?.documentKey,
        relationshipId: wrapperResult.Response?.relationshipId,
        targetentitykey: wrapperResult.Response?.targetentitykey,
        filename: wrapperResult.Response?.filename,
        documentGuid: wrapperResult.Response?.documentGuid,
      } as UploadToAtlas5Response,
    };
  } catch (error) {
    Logger.error("uploadToAtlas5Tool", error, { tenantId: body.tenantId, documentId: body.documentId });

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

app.http("uploadToAtlas5", {
  methods: ["POST"],
  authLevel: "function",
  route: "uploadToAtlas5",
  handler: uploadToAtlas5Tool,
});

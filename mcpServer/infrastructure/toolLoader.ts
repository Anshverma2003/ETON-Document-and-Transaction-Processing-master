import type { ToolSchema } from "../application/interface/toolTypes.js";
import { Logger } from "../utilities/logger.js";
import { AppConstants } from "../utilities/appConstants.js";
import { AzureFunctionTool } from "./functionTool.js";
import { buildGetHeaders } from "./httpHelper.js";

export async function loadToolsFromFunctionApp(
  baseUrl: string,
  functionKey: string | undefined
): Promise<AzureFunctionTool[]> {
  const schemaUrl = `${baseUrl.replace(/\/$/, "")}${AppConstants.ROUTES.SCHEMA}`;
  const headers = buildGetHeaders(functionKey);

  Logger.info(`Fetching tool schemas from ${schemaUrl}`, "AzureFunctionToolLoader");

  const response = await fetch(schemaUrl, { headers });

  if (!response.ok) {
    throw new Error(`Schema endpoint returned ${response.status}: ${await response.text()}`);
  }

  const schemas: ToolSchema[] = await response.json() as ToolSchema[];

  const tools = schemas.map((schema) => new AzureFunctionTool(baseUrl, functionKey, schema));

  Logger.info(
    `Loaded ${tools.length} tool(s): ${tools.map((t) => t.getName()).join(", ")}`,
    "AzureFunctionToolLoader"
  );

  return tools;
}

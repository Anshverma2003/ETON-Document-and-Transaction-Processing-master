import * as path from "path";
import * as dotenv from "dotenv";
dotenv.config({ path: path.resolve(process.cwd(), ".env") });
import { initTelemetry } from "./utilities/telemetry.js";
initTelemetry(); // must run before http/express are loaded

import express from "express";
import { AzureFunctionTool } from "./infrastructure/functionTool.js";
import { loadToolsFromFunctionApp } from "./infrastructure/toolLoader.js";
import { createMcpRouter } from "./api/routes/mcpRoutes.js";
import { Logger } from "./utilities/logger.js";
import { AppConstants } from "./utilities/appConstants.js";

async function bootstrap(): Promise<void> {
  const urlsRaw = process.env[AppConstants.ENV.AZURE_FUNC_URL];
  const funcKey = process.env[AppConstants.ENV.AZURE_FUNC_KEY];
  const allTools: AzureFunctionTool[] = [];

  if (!urlsRaw) {
    Logger.warn("AZURE_FUNC_URL not set — starting with no tools.", "Bootstrap");
  } else {
    const urls = urlsRaw.split(",").map((u) => u.trim()).filter(Boolean);
    for (const url of urls) {
      try {
        const tools = await loadToolsFromFunctionApp(url, funcKey);
        allTools.push(...tools);
      } catch (error) {
        Logger.error("Bootstrap", error);
      }
    }
  }

  Logger.info(`Tools loaded: ${allTools.length}`, "Bootstrap");

  const app = express();

  app.get(AppConstants.ROUTES.HEALTH, (_req, res) => {
    res.json({ status: "healthy", timestamp: new Date().toISOString() });
  });

  app.use("/", createMcpRouter(allTools));

  const port = parseInt(
    process.env[AppConstants.ENV.PORT] ?? String(AppConstants.DEFAULTS.PORT),
    10
  );

  app.listen(port, () => {
    Logger.info(`MCP Server listening on http://localhost:${port}`, "Bootstrap");
  });
}

bootstrap().catch((error) => {
  Logger.error("Bootstrap", error);
  process.exit(1);
});

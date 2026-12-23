import { Router } from "express";
import type { Request, Response } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { context, propagation } from "@opentelemetry/api";
import type { AzureFunctionTool } from "../../infrastructure/functionTool.js";
import { registerTools } from "../registrations/toolRegistration.js";
import { Logger } from "../../utilities/logger.js";
import { AppConstants } from "../../utilities/appConstants.js";

export function createMcpRouter(tools: AzureFunctionTool[]): Router {
  const router = Router();
  const transports = new Map<string, SSEServerTransport>();

  router.get(AppConstants.ROUTES.SSE, async (_req: Request, res: Response) => {
    const server = new McpServer({
      name: AppConstants.DEFAULTS.SERVER_NAME,
      version: AppConstants.DEFAULTS.SERVER_VERSION,
    });

    registerTools(server, tools);

    const transport = new SSEServerTransport(AppConstants.ROUTES.MESSAGES, res);
    transports.set(transport.sessionId, transport);

    transport.onclose = () => {
      transports.delete(transport.sessionId);
    };

    await server.connect(transport);
  });

  router.post(AppConstants.ROUTES.MESSAGES, async (req: Request, res: Response) => {
    const sessionId = req.query[AppConstants.QUERY_PARAMS.SESSION_ID] as string;
    const transport = transports.get(sessionId);

    if (!transport) {
      res.status(404).json({ error: "Session not found" });
      return;
    }

    // Propagate W3C traceparent so tool spans share the same operation_Id as mcpClient.
    const parentCtx = propagation.extract(context.active(), req.headers);
    await context.with(parentCtx, () => transport.handlePostMessage(req, res));
  });

  return router;
}

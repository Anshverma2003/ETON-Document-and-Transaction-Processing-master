import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z, ZodTypeAny } from "zod";
import type { AzureFunctionTool } from "../../infrastructure/functionTool.js";
import { Logger } from "../../utilities/logger.js";
import { AppConstants } from "../../utilities/appConstants.js";
import { withSpan } from "../../utilities/telemetry.js";

const TYPE_MAP: Record<string, ZodTypeAny> = {
  string: z.string(),
  integer: z.number().int(),
  number: z.number(),
  boolean: z.boolean(),
};

export function registerTools(server: McpServer, tools: AzureFunctionTool[]): void {
  for (const tool of tools) {
    const shape: Record<string, ZodTypeAny> = {};

    for (const [name, meta] of Object.entries(tool.getParameters())) {
      let zodType = TYPE_MAP[meta.type] ?? z.string();
      if (meta.description) zodType = zodType.describe(meta.description);
      if (meta.optional) zodType = zodType.optional();
      shape[name] = zodType;
    }

    server.tool(
      tool.getName(),
      tool.getDescription(),
      shape,
      async (params: Record<string, unknown>) => {
        return withSpan(
          `tool.execute.${tool.getName()}`,
          { "tool.name": tool.getName() },
          async (_span) => {
            try {
              const result = await tool.execute(params as Record<string, unknown>);
              return {
                content: [{ type: AppConstants.MCP.CONTENT_TYPE_TEXT, text: JSON.stringify(result, null, 2) }],
              };
            } catch (error) {
              Logger.error(`tool.execute.${tool.getName()}`, error);
              return {
                content: [{ type: AppConstants.MCP.CONTENT_TYPE_TEXT, text: `${tool.getName()}: ${error instanceof Error ? error.message : String(error)}` }],
                isError: true,
              };
            }
          }
        );
      }
    );
  }
}

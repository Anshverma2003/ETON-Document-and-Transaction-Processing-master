import { MultiServerMCPClient } from "@langchain/mcp-adapters";
import type { SSEConnection } from "@langchain/mcp-adapters";
import type { StructuredToolInterface } from "@langchain/core/tools";
import type { IMcpClientService } from "../application/interface/mcpClientServiceTypes";
import { Logger } from "../utilities/logger";
import { AppConstants } from "../utilities/appConstants";

export class McpClientService implements IMcpClientService {
  private static instance: McpClientService;

  private client: MultiServerMCPClient | null = null;
  private tools: StructuredToolInterface[] = [];

  private constructor() {}

  // ── Singleton accessor ────────────────────────────────────────────────────
  static getInstance(): McpClientService {
    if (!McpClientService.instance) {
      McpClientService.instance = new McpClientService();
    }
    return McpClientService.instance;
  }

  // ── IMcpClientService implementation ─────────────────────────────────────
  async initialize(): Promise<void> {
    const rawUrls = process.env[AppConstants.ENV.MCP_SERVER_URLS] ?? "";
    const serverUrls = rawUrls
      .split(",")
      .map((u) => u.trim())
      .filter(Boolean);

    if (serverUrls.length === 0) {
      Logger.warn(
        `No MCP server URLs configured. Set the ${AppConstants.ENV.MCP_SERVER_URLS} env variable.`,
        "McpClientService"
      );
      return;
    }

    // Build the per-server config map dynamically from the URL list.
    const connections: Record<string, SSEConnection> = {};
    serverUrls.forEach((url, index) => {
      const name = `mcp-server-${index + 1}`;
      connections[name] = { transport: "sse", url };
      Logger.info(`Registering MCP server "${name}" at ${url}`, "McpClientService");
    });

    this.client = new MultiServerMCPClient(connections);

    try {
      await this.client.initializeConnections();
      this.tools = await this.client.getTools();
      Logger.info(
        `Connected to ${serverUrls.length} MCP server(s) — ${this.tools.length} tool(s) loaded`,
        "McpClientService"
      );
    } catch (err) {
      Logger.warn(
        `One or more MCP servers could not be reached — starting with 0 tools. ` +
          `Error: ${err instanceof Error ? err.message : String(err)}`,
        "McpClientService"
      );
      this.tools = [];
    }
  }

  getTools(): StructuredToolInterface[] {
    return this.tools;
  }

  async close(): Promise<void> {
    if (this.client) {
      await this.client.close();
      this.client = null;
      this.tools = [];
      Logger.info("All MCP server connections closed.", "McpClientService");
    }
  }
}

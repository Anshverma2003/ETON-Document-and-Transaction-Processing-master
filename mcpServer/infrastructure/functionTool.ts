import type { IAzureFunctionTool, ParameterSchema, ToolSchema } from "../application/interface/toolTypes.js";
import { Logger } from "../utilities/logger.js";
import { buildPostHeaders } from "./httpHelper.js";
import { withSpan } from "../utilities/telemetry.js";

export class AzureFunctionTool implements IAzureFunctionTool {
  private readonly baseUrl: string;
  private readonly functionKey: string | undefined;
  private readonly schema: ToolSchema;

  constructor(baseUrl: string, functionKey: string | undefined, schema: ToolSchema) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.functionKey = functionKey;
    this.schema = schema;
  }

  getName(): string {
    return this.schema.name;
  }

  getDescription(): string {
    return this.schema.description;
  }

  getParameters(): Record<string, ParameterSchema> {
    return this.schema.parameters;
  }

  async execute(params: Record<string, unknown>): Promise<unknown> {
    const url = `${this.baseUrl}/${this.getName()}`;
    const headers = buildPostHeaders(this.functionKey);

    return withSpan(
      `http.post.${this.getName()}`,
      { "tool.name": this.getName(), "http.url": url, "http.method": "POST" },
      async (span) => {
        const response = await fetch(url, {
          method: "POST",
          headers,
          body: JSON.stringify(params),
        });

        span.setAttribute("http.status_code", response.status);

        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(`Azure Function '${this.getName()}' returned ${response.status}: ${errorText}`);
        }

        return response.json();
      }
    );
  }
}

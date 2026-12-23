export interface ParameterSchema {
  type: "string" | "integer" | "number" | "boolean";
  description?: string;
  optional?: boolean;
}

export interface ToolSchema {
  name: string;
  description: string;
  parameters: Record<string, ParameterSchema>;
}

export interface IAzureFunctionTool {
  getName(): string;
  getDescription(): string;
  getParameters(): Record<string, ParameterSchema>;
  execute(params: Record<string, unknown>): Promise<unknown>;
}

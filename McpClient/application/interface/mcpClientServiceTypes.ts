import type { StructuredToolInterface } from "@langchain/core/tools";

export interface IMcpClientService {
  initialize(): Promise<void>;

  getTools(): StructuredToolInterface[];

  close(): Promise<void>;
}

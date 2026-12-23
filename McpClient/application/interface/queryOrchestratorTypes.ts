import type { BaseMessage } from "@langchain/core/messages";

export interface IQueryOrchestrator {
  invoke(messages: BaseMessage[], sessionId: string): Promise<string>;
}
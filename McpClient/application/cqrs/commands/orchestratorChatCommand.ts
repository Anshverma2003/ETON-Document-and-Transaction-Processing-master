import type { MessageHistory, DocumentMetadata } from "../../dtos/chatRequest.dto";

export class OrchestratorChatCommand {
  constructor(
    public readonly message: string,
    public readonly sessionId: string,
    public readonly history: MessageHistory[] = [],
    public readonly metadata?: DocumentMetadata
  ) {}
}

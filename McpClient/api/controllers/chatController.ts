import type { Request, Response } from "express";
import { randomUUID } from "crypto";
import { OrchestratorChatCommand } from "../../application/cqrs/commands/orchestratorChatCommand";
import type { ChatResponseDto } from "../../application/dtos/chatResponse.dto";
import type { ChatRequestDto } from "../../application/dtos/chatRequest.dto";
import type { Mediator } from "../../application/mediator/mediator";
import { Logger } from "../../utilities/logger";
import { setSpanAttributes, getOperationId } from "../../utilities/telemetry";

export class ChatController {
  constructor(private readonly mediator: Mediator) { }

  async chat(req: Request, res: Response): Promise<void> {
    const body = req.body as Partial<ChatRequestDto>;

    if (!body.message || typeof body.message !== "string") {
      res.status(400).json({ error: '"message" is required and must be a string.' });
      return;
    }

    const sessionId = body.sessionId ?? randomUUID();

    setSpanAttributes({
      "session.id": sessionId,
      "message.preview": body.message.trim().slice(0, 200),
      ...(body.metadata?.tenantId && { "tenant.id": body.metadata.tenantId }),
      ...(body.metadata?.documentId && { "document.id": body.metadata.documentId }),
      ...(body.metadata?.fileName && { "document.name": body.metadata.fileName }),
    });

    Logger.info(
      `POST /chat sessionId=${sessionId} tenant=${body.metadata?.tenantId ?? "-"} doc=${body.metadata?.documentId ?? "-"} opId=${getOperationId() ?? "-"}`,
      "ChatController"
    );

    try {
      const command = new OrchestratorChatCommand(
        body.message.trim(),
        sessionId,
        body.history ?? [],
        body.metadata
      );
      const result = await this.mediator.send<ChatResponseDto>(command);
      res.json(result);
    } catch (error) {
      Logger.error("ChatController", error);
      res.status(500).json({ error: "An internal error occurred." });
    }
  }
}

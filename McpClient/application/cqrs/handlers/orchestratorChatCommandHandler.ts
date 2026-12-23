import { AIMessage, HumanMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import type { ICommandHandler } from "../../interface/commandHandlerTypes";
import type { IQueryOrchestrator } from "../../interface/queryOrchestratorTypes";
import type { OrchestratorChatCommand } from "../commands/orchestratorChatCommand";
import type { ChatResponseDto } from "../../dtos/chatResponse.dto";
import { Logger } from "../../../utilities/logger";
import { AppConstants } from "../../../utilities/appConstants";
import { BlobStorageService } from "../../../infrastructure/blobStorageService";
import { ActivityTrackerService } from "../../../infrastructure/activityTrackerService";
import { withSpan, setSpanAttributes } from "../../../utilities/telemetry";

export class OrchestratorChatCommandHandler
  implements ICommandHandler<OrchestratorChatCommand, ChatResponseDto> {
  private readonly activityTrackerService: ActivityTrackerService;

  constructor(
    private readonly orchestrator: IQueryOrchestrator,
    private readonly blobStorageService?: BlobStorageService
  ) {
    this.activityTrackerService = new ActivityTrackerService();
  }

  async handle(command: OrchestratorChatCommand): Promise<ChatResponseDto> {
    return withSpan(
      "orchestrator.chat.handle",
      {
        "session.id": command.sessionId,
        "tenant.id": command.metadata?.tenantId ?? "unknown",
        "document.id": command.metadata?.documentId ?? "unknown",
        "document.name": command.metadata?.fileName ?? "unknown",
      },
      async (_span) => {
        const messages: BaseMessage[] = command.history.map((turn) =>
          turn.role === "user"
            ? new HumanMessage(turn.content)
            : new AIMessage(turn.content)
        );

        const userMessage = new HumanMessage(command.message);
        if (command.metadata) {
          userMessage.additional_kwargs = { metadata: command.metadata };
        }
        messages.push(userMessage);

        const response = await this.orchestrator.invoke(messages, command.sessionId);

        let parsedResponse: string | object = response;

        try {
          parsedResponse = JSON.parse(response);
        } catch {
          return { response: parsedResponse, sessionId: command.sessionId };
        }

        if (typeof parsedResponse === "object" && parsedResponse !== null) {
          const data = parsedResponse as Record<string, unknown>;

          const edtId = String(data.edt_id ?? AppConstants.AGENT.NA).trim().toUpperCase();
          if (edtId === AppConstants.AGENT.NA) {
            await this.updateActivityTrackerFailure(
              command,
              "Entity resolution failed: edt_id is NA"
            );
            return { response: parsedResponse, sessionId: command.sessionId };
          }

          const ismRowId = String(data.ism_row_id ?? AppConstants.AGENT.NA).trim().toUpperCase();
          if (ismRowId === AppConstants.AGENT.NA) {
            await this.updateActivityTrackerWithClassification(command, parsedResponse);
            return {
              response: { error: "No valid security match found", ism_row_id: AppConstants.AGENT.NA, ism_desc: AppConstants.AGENT.NA },
              sessionId: command.sessionId,
            };
          }

          Logger.info(
            `Classification complete: edt_id=${String(data.edt_id)} ism_row_id=${String(data.ism_row_id)}`,
            "OrchestratorChatCommandHandler",
            { tenantId: command.metadata?.tenantId, documentId: command.metadata?.documentId }
          );

          if (this.blobStorageService) {
            await this.storeClassificationResult(command, parsedResponse);
          }

          await this.updateActivityTrackerWithClassification(command, parsedResponse);
        }

        return { response: parsedResponse, sessionId: command.sessionId };
      },
    );
  }

  private async storeClassificationResult(
    command: OrchestratorChatCommand,
    classificationData: object
  ): Promise<void> {
    try {
      const { tenantId, fileName } = command.metadata || {};

      if (!tenantId || !fileName) {
        Logger.warn(
          "Missing tenantId or fileName in metadata - skipping blob storage.",
          "OrchestratorChatCommandHandler"
        );
        return;
      }

      const blobPath = await this.blobStorageService!.storeClassificationResult(
        tenantId,
        fileName,
        classificationData
      );

      Logger.info(`Classification result stored at: ${blobPath}`, "OrchestratorChatCommandHandler");
    } catch (error) {
      Logger.error(`Failed to store classification result: ${error}`, "OrchestratorChatCommandHandler");
    }
  }

  private async updateActivityTrackerWithClassification(
    command: OrchestratorChatCommand,
    classificationData: object
  ): Promise<void> {
    try {
      const { tenantId, documentId, siteUrl, fileName } = command.metadata || {};

      if (!tenantId || !documentId || !siteUrl) {
        Logger.warn(
          "Missing required metadata (tenantId, documentId, siteUrl) - skipping activity tracker update",
          "OrchestratorChatCommandHandler"
        );
        return;
      }

      await this.activityTrackerService.updateActivityTracker(
        tenantId,
        documentId,
        siteUrl,
        classificationData,
        fileName
      );
    } catch (error) {
      Logger.error(`Failed to update activity tracker: ${error}`, "OrchestratorChatCommandHandler");
    }
  }

  private async updateActivityTrackerFailure(
    command: OrchestratorChatCommand,
    remarks: string
  ): Promise<void> {
    try {
      const { tenantId, documentId, siteUrl, fileName } = command.metadata || {};

      if (!tenantId || !documentId || !siteUrl) {
        return;
      }

      await this.activityTrackerService.updateActivityTracker(
        tenantId,
        documentId,
        siteUrl,
        {},
        fileName,
        AppConstants.AGENT.STATUS_FAIL,
        remarks
      );
    } catch (error) {
      Logger.error(`Failed to update failure status in activity tracker: ${error}`, "OrchestratorChatCommandHandler");
    }
  }
}

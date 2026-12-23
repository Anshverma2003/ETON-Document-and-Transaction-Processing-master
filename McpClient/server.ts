import * as path from "path";
import * as dotenv from "dotenv";
dotenv.config({ path: path.resolve(process.cwd(), ".env") });
import { initTelemetry } from "./utilities/telemetry";
initTelemetry(); // must run before http/express are loaded
import { McpClientService } from "./infrastructure/mcpClientService";
import { LlmService } from "./infrastructure/llmService";
import { BrainAgent } from "./application/agents/brainAgent";
import { ClassificationAgent } from "./application/agents/classificationAgent";
import { Mediator } from "./application/mediator/mediator";
import { OrchestratorChatCommand } from "./application/cqrs/commands/orchestratorChatCommand";
import { OrchestratorChatCommandHandler } from "./application/cqrs/handlers/orchestratorChatCommandHandler";
import { BlobStorageService } from "./infrastructure/blobStorageService";
import { AzureBlobCheckpointer } from "./infrastructure/checkpointing/azureBlobCheckpointer";
import { createApp } from "./app";
import { Logger } from "./utilities/logger";
import { AppConstants } from "./utilities/appConstants";

async function bootstrap(): Promise<void> {
  const mcpClientService = McpClientService.getInstance();
  await mcpClientService.initialize();

  const llmService = new LlmService();

  const storageConnectionString = process.env[AppConstants.ENV.AZURE_STORAGE_CONNECTION_STRING];
  if (!storageConnectionString) {
    throw new Error("AZURE_STORAGE_CONNECTION_STRING not set. Blob-hosted prompts are required.");
  }

  const promptContainerName =
    process.env[AppConstants.ENV.PROMPT_CONTAINER] ??
    AppConstants.DEFAULTS.PROMPT_CONTAINER;

  const brainAgentPromptBlobName = process.env[AppConstants.ENV.BRAIN_AGENT_PROMPT_BLOB_NAME];
  const classificationAgentPromptBlobName = process.env[AppConstants.ENV.CLASSIFICATION_AGENT_PROMPT_BLOB_NAME];

  if (!brainAgentPromptBlobName) {
    throw new Error("BRAIN_AGENT_PROMPT_BLOB_NAME not set. Blob-hosted prompts are required.");
  }
  if (!classificationAgentPromptBlobName) {
    throw new Error("CLASSIFICATION_AGENT_PROMPT_BLOB_NAME not set. Blob-hosted prompts are required.");
  }

  const promptBlobService = new BlobStorageService({
    connectionString: storageConnectionString,
    containerName: promptContainerName,
  });

  let brainAgentPrompt: string | undefined;
  let classificationAgentPrompt: string | undefined;

  const [brainResult, classifyResult] = await Promise.allSettled([
    promptBlobService.getTextBlob(brainAgentPromptBlobName),
    promptBlobService.getTextBlob(classificationAgentPromptBlobName),
  ]);

  if (brainResult.status === "fulfilled") {
    brainAgentPrompt = brainResult.value;
    Logger.info("Loaded BrainAgentPrompt from blob storage", "Bootstrap");
  } else {
    Logger.warn(`Failed to load BrainAgentPrompt - using default: ${brainResult.reason}`, "Bootstrap");
  }

  if (classifyResult.status === "fulfilled") {
    classificationAgentPrompt = classifyResult.value;
    Logger.info("Loaded ClassificationAgentPrompt from blob storage", "Bootstrap");
  } else {
    Logger.warn(`Failed to load ClassificationAgentPrompt - using default: ${classifyResult.reason}`, "Bootstrap");
  }

  const allTools = mcpClientService.getTools();

  const brainToolNames = (process.env[AppConstants.ENV.BRAIN_TOOL_NAMES] ?? "").split(",").map(s => s.trim()).filter(Boolean);
  const classificationToolNames = (process.env[AppConstants.ENV.CLASSIFICATION_TOOL_NAMES] ?? "").split(",").map(s => s.trim()).filter(Boolean);

  const brainTools = allTools.filter(t => brainToolNames.includes(t.name));
  const classificationTools = allTools.filter(t => classificationToolNames.includes(t.name));

  let checkpointer: AzureBlobCheckpointer | undefined;
  try {
    checkpointer = await AzureBlobCheckpointer.fromEnv();
    Logger.info("Checkpointer initialized", "Bootstrap");
  } catch {
    Logger.warn("Checkpointer not available - state persistence disabled", "Bootstrap");
  }

  const classificationAgent = new ClassificationAgent(llmService, classificationTools, classificationAgentPrompt).compile(checkpointer);
  const brainAgent = new BrainAgent(llmService, brainTools, classificationAgent, brainAgentPrompt).compile(checkpointer);

  const outputContainerName =
    process.env[AppConstants.ENV.CLASSIFICATION_OUTPUT_CONTAINER] ??
    AppConstants.DEFAULTS.CLASSIFICATION_OUTPUT_CONTAINER;

  const blobStorageService = new BlobStorageService({
    connectionString: storageConnectionString,
    containerName: outputContainerName,
  });
  const chatCommandHandler = new OrchestratorChatCommandHandler(brainAgent, blobStorageService);
  const mediator = new Mediator();
  mediator.register(OrchestratorChatCommand, chatCommandHandler);

  const app = createApp(mediator);
  const port = parseInt(
    process.env[AppConstants.ENV.PORT] ?? String(AppConstants.DEFAULTS.PORT),
    10
  );

  const server = app.listen(port, () => {
    Logger.info(`MCP Client listening on http://localhost:${port}`, "Bootstrap");
  });

  const shutdown = async (_signal: string): Promise<void> => {
    server.close(async () => {
      await mcpClientService.close();
      Logger.info("Server shut down.", "Bootstrap");
      process.exit(0);
    });
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

bootstrap().catch((error) => {
  Logger.error("Bootstrap", error);
  process.exit(1);
});

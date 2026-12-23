import { AzureChatOpenAI } from "@langchain/openai";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import type { ILlmService } from "../application/interface/llmServiceTypes";
import { AppConstants } from "../utilities/appConstants";

export class LlmService implements ILlmService {
  private model: BaseChatModel | null = null;

  getModel(): BaseChatModel {
    if (!this.model) {
      const endpoint = process.env[AppConstants.ENV.AZURE_OPENAI_ENDPOINT];
      const apiKey = process.env[AppConstants.ENV.AZURE_OPENAI_API_KEY];
      const deploymentName = process.env[AppConstants.ENV.AZURE_OPENAI_DEPLOYMENT_NAME];
      const apiVersion =
        process.env[AppConstants.ENV.AZURE_OPENAI_API_VERSION] ??
        AppConstants.DEFAULTS.API_VERSION;

      if (!endpoint || !apiKey || !deploymentName) {
        throw new Error(
          "Missing required Azure OpenAI environment variables: "
        );
      }

      const instanceName = new URL(endpoint).hostname.split(".")[0];

      this.model = new AzureChatOpenAI({
        azureOpenAIApiKey: apiKey,
        azureOpenAIApiInstanceName: instanceName,
        azureOpenAIApiDeploymentName: deploymentName,
        azureOpenAIApiVersion: apiVersion,
      });
    }

    return this.model;
  }
}

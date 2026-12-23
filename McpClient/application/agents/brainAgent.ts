import {
  Annotation,
  messagesStateReducer,
  StateGraph,
  END,
  START,
} from "@langchain/langgraph";
import type { RunnableConfig } from "@langchain/core/runnables";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import { Logger } from "../../utilities/logger";
import { AppConstants } from "../../utilities/appConstants";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { AIMessage, SystemMessage, HumanMessage } from "@langchain/core/messages";
import type { BaseMessage } from "@langchain/core/messages";
import type { ILlmService } from "../interface/llmServiceTypes";
import type { IQueryOrchestrator } from "../interface/queryOrchestratorTypes";
import type { ClassificationAgent, ClassificationAgentState } from "./classificationAgent";
import type { ICheckpointer } from "../interface/checkpointerTypes";
import { SYSTEM_PROMPT } from "../../utilities/prompts";

export type AgentState = {
  messages: BaseMessage[];
  documentFetched?: boolean;
  metadata?: {
    tenantId?: string;
    fileName?: string;
    documentId?: string;
    siteUrl?: string;
    documentUrl?: string;
  };
};

const BrainState = Annotation.Root({
  messages: Annotation<BaseMessage[]>({
    reducer: messagesStateReducer,
    default: () => [],
  }),
  metadata: Annotation<{
    tenantId?: string;
    fileName?: string;
    documentId?: string;
    siteUrl?: string;
    documentUrl?: string;
  } | undefined>({
    reducer: (prev, next) => next ?? prev,
    default: () => undefined,
  }),
  documentFetched: Annotation<boolean>({
    reducer: (_, next) => next ?? false,
    default: () => false,
  }),
});

export class BrainAgent implements IQueryOrchestrator {
  llmWithTools: ReturnType<ILlmService["getModel"]>;
  tools: StructuredToolInterface[];
  private compiledSubgraph: any = null;

  constructor(
    private readonly llmService: ILlmService,
    tools: StructuredToolInterface[],
    private readonly classificationAgent?: ClassificationAgent,
    private readonly systemPrompt: string = SYSTEM_PROMPT
  ) {
    this.tools = [...tools];
    const llm = llmService.getModel();
    this.llmWithTools = this.tools.length > 0 ? (llm as any).bindTools(this.tools) : llm;
  }

  private async agentNode(
    state: typeof BrainState.State
  ): Promise<Partial<typeof BrainState.State>> {
    let { messages } = state;
    if (!messages.length || !(messages[0] instanceof SystemMessage)) {
      messages = [new SystemMessage(this.systemPrompt), ...messages];
    }

    const lastMsg = messages[messages.length - 1];
    if (lastMsg?.getType?.() === "tool") {
      const content = typeof lastMsg.content === "string" ? lastMsg.content : JSON.stringify(lastMsg.content);
      Logger.info(`Tool result (first 500 chars): ${content.slice(0, 500)}`, "BrainAgent");
    }

    const response = await this.llmWithTools
      .withConfig({ tags: ["final_response_stream"] })
      .invoke(messages);
    return { messages: [response] };
  }

  private createToolsNode() {
    const toolNodeInstance = new ToolNode(this.tools);

    return async (state: typeof BrainState.State): Promise<Partial<typeof BrainState.State>> => {
      const lastAI = state.messages[state.messages.length - 1] as AIMessage;
      const calledFetchDocument = lastAI?.tool_calls?.some(
        (tc) => tc.name === "fetchDocument"
      ) ?? false;

      const toolResult = await toolNodeInstance.invoke(state) as { messages: BaseMessage[] };

      return {
        messages: toolResult.messages,
        documentFetched: calledFetchDocument,
      };
    };
  }

  private async classificationSubgraphNode(
    state: typeof BrainState.State,
    config?: RunnableConfig
  ): Promise<Partial<typeof BrainState.State>> {
    if (!this.classificationAgent?.compiledSubgraph) {
      Logger.error("ClassificationAgent subgraph not available", "BrainAgent");
      return { messages: [new AIMessage("Classification agent not configured")], documentFetched: false };
    }

    Logger.info("Routing to ClassificationAgent subgraph...", "BrainAgent");

    const toolMessages = state.messages.filter(m => m.getType?.() === "tool");
    const docContent = toolMessages.map(m =>
      typeof m.content === "string" ? m.content : JSON.stringify(m.content)
    ).join("\n\n");

    const metadata = state.metadata || {};
    const metadataStr = JSON.stringify({
      tenantId: metadata.tenantId,
      documentId: metadata.documentId,
      siteUrl: metadata.siteUrl,
      documentUrl: metadata.documentUrl,
      originalName: metadata.fileName,
    }, null, 2);

    const classificationInput = new HumanMessage(
      `Document Metadata:\n${metadataStr}\n\nDocument Content:\n${docContent}`
    );

    const subgraphConfig: RunnableConfig = {
      ...config,
      configurable: {
        ...config?.configurable,
        checkpoint_ns: AppConstants.AGENT.CHECKPOINT_NS_CLASSIFY,
      }
    };

    Logger.debug(`Invoking ClassificationAgent with namespace: ${AppConstants.AGENT.CHECKPOINT_NS_CLASSIFY}`, "BrainAgent");

    const result = await this.classificationAgent.compiledSubgraph.invoke(
      { messages: [classificationInput] },
      subgraphConfig
    );

    Logger.info("ClassificationAgent subgraph completed", "BrainAgent");

    // Reset documentFetched so subsequent turns don't re-trigger classification
    return { messages: result.messages, documentFetched: false };
  }

  private shouldContinue(state: typeof BrainState.State): "tools" | typeof AppConstants.AGENT.CHECKPOINT_NS_CLASSIFY | typeof END {
    const messages = state.messages;
    const last = messages[messages.length - 1] as AIMessage;

    if (last.tool_calls && last.tool_calls.length > 0) {
      return "tools";
    }

    if (state.documentFetched && this.classificationAgent?.compiledSubgraph) {
      Logger.debug("documentFetched flag is true, routing to ClassificationAgent", "BrainAgent");
      return AppConstants.AGENT.CHECKPOINT_NS_CLASSIFY;
    }

    return END;
  }

  compile(checkpointer?: ICheckpointer): this {
    const graphBuilder = new StateGraph(BrainState)
      .addNode("agent", this.agentNode.bind(this))
      .addNode("tools", this.createToolsNode())
      .addNode(AppConstants.AGENT.CHECKPOINT_NS_CLASSIFY, this.classificationSubgraphNode.bind(this));

    if (this.classificationAgent?.compiledSubgraph) {
      Logger.info("ClassificationAgent subgraph available", "BrainAgent");
    } else {
      Logger.warn("ClassificationAgent not available or not compiled", "BrainAgent");
    }

    graphBuilder
      .addEdge(START, "agent")
      .addConditionalEdges("agent", this.shouldContinue.bind(this), {
        tools: "tools",
        [AppConstants.AGENT.CHECKPOINT_NS_CLASSIFY]: AppConstants.AGENT.CHECKPOINT_NS_CLASSIFY,
        [END]: END,
      })
      .addEdge("tools", "agent")
      .addEdge(AppConstants.AGENT.CHECKPOINT_NS_CLASSIFY, END);

    this.compiledSubgraph = checkpointer
      ? graphBuilder.compile({ checkpointer })
      : graphBuilder.compile();

    if (checkpointer) {
      Logger.info("BrainAgent compiled with checkpointer", "BrainAgent");
    }

    return this;
  }

  async node(state: AgentState): Promise<Partial<AgentState>> {
    if (!this.compiledSubgraph) {
      throw new Error("BrainAgent not compiled. Call compile() first.");
    }
    const result = await this.compiledSubgraph.invoke({ messages: state.messages });
    return { messages: result.messages };
  }

  async invoke(messages: BaseMessage[], sessionId: string): Promise<string> {
    if (!this.compiledSubgraph) {
      throw new Error("BrainAgent not compiled. Call compile() first.");
    }

    // Metadata is on the last message (the current user request)
    const lastMsg = messages[messages.length - 1];
    const metadata = lastMsg?.additional_kwargs?.metadata as AgentState["metadata"];

    Logger.info(`Invoking BrainAgent with sessionId: ${sessionId}`, "BrainAgent");

    const result = await this.compiledSubgraph.invoke(
      { messages, metadata },
      {
        recursionLimit: AppConstants.AGENT.RECURSION_LIMIT,
        configurable: {
          thread_id: sessionId,
        }
      }
    );
    const last = result.messages[result.messages.length - 1];
    if (typeof last.content === "string") return last.content;
    if (Array.isArray(last.content)) {
      return last.content
        .map((block: unknown) => {
          if (typeof block === "string") return block;
          if (typeof block === "object" && block !== null && "text" in block) {
            return (block as { text: string }).text;
          }
          return JSON.stringify(block);
        })
        .join("");
    }
    return JSON.stringify(last.content);
  }
}

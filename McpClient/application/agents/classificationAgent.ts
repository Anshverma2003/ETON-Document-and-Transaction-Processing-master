import {
  Annotation,
  messagesStateReducer,
  StateGraph,
  END,
  START,
} from "@langchain/langgraph";
import { ToolNode } from "@langchain/langgraph/prebuilt";
import type { StructuredToolInterface } from "@langchain/core/tools";
import { AIMessage, SystemMessage } from "@langchain/core/messages";
import type { ILlmService } from "../interface/llmServiceTypes";
import { CLASSIFICATION_PROMPT } from "../../utilities/prompts";
import { ClassificationOutputSchema } from "./ClassificationSchema";
import { Logger } from "../../utilities/logger";
import type { ICheckpointer } from "../interface/checkpointerTypes";

const ClassificationState = Annotation.Root({
  messages: Annotation<import("@langchain/core/messages").BaseMessage[]>({
    reducer: messagesStateReducer,
    default: () => [],
  }),
});

export type ClassificationAgentState = typeof ClassificationState.State;

export class ClassificationAgent {
  readonly llmWithTools: ReturnType<ILlmService["getModel"]>;
  readonly llmWithStructuredOutput: ReturnType<ILlmService["getModel"]>;
  readonly tools: StructuredToolInterface[];
  compiledSubgraph: any = null;

  constructor(
    private readonly llmService: ILlmService,
    tools: StructuredToolInterface[],
    private readonly classificationPrompt: string = CLASSIFICATION_PROMPT
  ) {
    this.tools = tools;
    const baseLlm = llmService.getModel();
    this.llmWithTools = tools.length > 0 ? (baseLlm as any).bindTools(tools) : baseLlm;
    this.llmWithStructuredOutput = (baseLlm as any).withStructuredOutput(ClassificationOutputSchema, {
      name: "classification_result",
    });
  }

  private async agentNode(
    state: typeof ClassificationState.State
  ): Promise<Partial<typeof ClassificationState.State>> {
    let { messages } = state;
    if (!messages.length || !(messages[0] instanceof SystemMessage)) {
      messages = [new SystemMessage(this.classificationPrompt), ...messages];
    }

    const response = await this.llmWithTools.invoke(messages, {
      tags: ["final_response_stream"],
    });

    const aiResponse = response as AIMessage;

    if (aiResponse.tool_calls && aiResponse.tool_calls.length > 0) {
      Logger.info(`LLM calling tools: ${aiResponse.tool_calls.map((tc: any) => tc.name).join(", ")}`, "ClassificationAgent");
      return { messages: [response] };
    }

    // LLM finished tool calls — produce final structured output
    Logger.info("Using structured output for final classification", "ClassificationAgent");
    const structuredResult = await this.llmWithStructuredOutput.invoke(messages, {
      tags: ["final_response_stream"],
    });
    const jsonContent = JSON.stringify(structuredResult, null, 2);
    Logger.info(`Structured classification result: ${jsonContent}`, "ClassificationAgent");
    return { messages: [new AIMessage(jsonContent)] };
  }

  private shouldContinue(state: typeof ClassificationState.State): "tools" | typeof END {
    const last = state.messages[state.messages.length - 1] as AIMessage;
    return last?.tool_calls && last.tool_calls.length > 0 ? "tools" : END;
  }

  compile(checkpointer?: ICheckpointer): this {
    const graph = new StateGraph(ClassificationState)
      .addNode("agent", this.agentNode.bind(this))
      .addNode("tools", new ToolNode(this.tools))
      .addEdge(START, "agent")
      .addConditionalEdges("agent", this.shouldContinue.bind(this), {
        tools: "tools",
        [END]: END,
      })
      .addEdge("tools", "agent");

    this.compiledSubgraph = checkpointer
      ? graph.compile({ checkpointer })
      : graph.compile();
    return this;
  }
}

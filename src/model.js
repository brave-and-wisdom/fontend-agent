import { ChatOpenAICompletions, ChatOpenAIResponses } from "@langchain/openai";
import { BaseCallbackHandler } from "@langchain/core/callbacks/base";
import { Logger } from "./logger.js";

const logger = new Logger({ level: "debug" });

const useResponsesApi = process.env.OPENAI_USE_RESPONSES_API === "true";

const callbacks = [
  BaseCallbackHandler.fromMethods({
    handleLLMStart(llm, prompts, runId, parentRunId, extraParams) {
      const promptChars = prompts.reduce((sum, p) => sum + (typeof p === "string" ? p.length : JSON.stringify(p).length), 0);
      const promptPreview = prompts.map((p) => (typeof p === "string" ? p : JSON.stringify(p)).slice(0, 120));
      const model = llm.model ?? llm.modelName;
      const baseURL = llm.configuration?.baseURL;
      const inv = extraParams?.invocation_params;
      logger.debug("LLM start", {
        runId,
        parentRunId,
        llmType: llm.id,
        model,
        baseURL,
        promptCount: prompts.length,
        promptChars,
        promptPreview,
        invocation: inv && {
          model: inv.model,
          temperature: inv.temperature,
          max_tokens: inv.max_tokens ?? inv.max_completion_tokens,
          top_p: inv.top_p,
          frequency_penalty: inv.frequency_penalty,
          presence_penalty: inv.presence_penalty,
          stream: inv.stream,
          stop: inv.stop,
          n: inv.n,
          tools: inv.tools?.length,
          tool_choice: inv.tool_choice,
          response_format: inv.response_format,
          seed: inv.seed,
        },
      });
    },
    handleChatModelStart(llm, messages, runId, parentRunId, extraParams) {
      const flat = messages.flat();
      const promptCount = flat.length;
      const promptChars = flat.reduce((sum, m) => sum + (m.content?.length ?? m.text?.length ?? 0), 0);
      const preview = flat.slice(-1).map((m) => ({ role: m._getType?.() ?? m.getType?.(), len: m.content?.length ?? m.text?.length ?? 0 }));
      const promptPreview = flat.slice(0, 2).map((m) => {
        const content = m.content ?? m.text ?? "";
        return { role: m._getType?.() ?? m.getType?.(), preview: String(content).slice(0, 80) };
      });
      const model = llm.model ?? llm.modelName;
      const baseURL = llm.configuration?.baseURL;
      const inv = extraParams?.invocation_params;
      logger.info("model start", {
        runId,
        parentRunId,
        llmType: llm.id,
        model,
        baseURL,
        promptCount,
        promptChars,
        promptPreview,
        messages: preview,
        invocation: inv && {
          model: inv.model,
          temperature: inv.temperature,
          max_tokens: inv.max_tokens ?? inv.max_completion_tokens,
          top_p: inv.top_p,
          frequency_penalty: inv.frequency_penalty,
          presence_penalty: inv.presence_penalty,
          stream: inv.stream,
          stop: inv.stop,
          n: inv.n,
          tools: inv.tools?.length,
          tool_choice: inv.tool_choice,
          response_format: inv.response_format,
          seed: inv.seed,
        },
      });
    },
    handleLLMEnd(output, runId, parentRunId) {
      const usage = output.llmOutput?.tokenUsage ?? output.llmOutput?.usage ?? {};
      logger.info("LLM end", { runId, parentRunId, usage });
    },
    handleLLMError(err, runId, parentRunId) {
      logger.error("LLM error", { runId, parentRunId, error: err.message });
    },
  }),
];

const fields = {
  model: process.env.OPENAI_MODEL || "gpt-4o",
  temperature: process.env.OPENAI_TEMPERATURE ? Number(process.env.OPENAI_TEMPERATURE) : undefined,
  maxTokens: process.env.OPENAI_MAX_TOKENS ? Number(process.env.OPENAI_MAX_TOKENS) : undefined,
  maxCompletionTokens: process.env.OPENAI_MAX_COMPLETION_TOKENS ? Number(process.env.OPENAI_MAX_COMPLETION_TOKENS) : undefined,
  topP: process.env.OPENAI_TOP_P ? Number(process.env.OPENAI_TOP_P) : undefined,
  configuration: {
    baseURL: process.env.OPENAI_BASE_URL || undefined,
  },
  modelKwargs: {
    thinking: { type: "disabled" },
  },
  callbacks,
};

const ModelClass = useResponsesApi ? ChatOpenAIResponses : ChatOpenAICompletions;

const model = new ModelClass(fields);

export { model };

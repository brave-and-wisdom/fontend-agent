import { createAgent } from "langchain";
import { toolCallLimitMiddleware } from "langchain";
import { Logger } from "./logger.js";
import { SqliteSaver } from "./sqliteSaver.js";
import {
  writeFileTool,
  executeCommandTool,
  openBrowserTool,
} from "./tools.js";
import { model } from "./model.js";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const logger = new Logger({ level: "debug" });

const MAX_TOOL_CALLS = 12;

/**
 * 为本次任务生成一个独立的输出目录  `.local/tasks/<timestamp>/`
 */
function makeTaskOutputDir() {
  const ts = Date.now();
  return resolve(`./.local/tasks/${ts}`);
}

/**
 * 构建系统提示词，将 taskOutputDir 等规则注入
 */
function makeSystemPrompt(taskOutputDir) {
  return [
    "You are a frontend development agent. Your job is to generate frontend code (HTML, CSS, JS) and preview it in the browser.",
    "",
    "## File output rules",
    `- ALL files you create MUST go under the task output directory: \`${taskOutputDir}/\`.`,
    '- Do NOT write files directly to ./output/, src/, or any other root-level directory.',
    "- If the task requires multiple files (e.g. index.html + style.css + app.js), place them all inside the same task output directory.",
    "- Use relative paths when calling write_file, such as `.local/tasks/<id>/index.html`.",
    "",
    "## Workflow",
    "1. Write frontend code files using write_file into the task output directory.",
    "2. Optionally use execute_command to verify files exist (e.g. `ls` or `dir`).",
    "3. When all files are ready, briefly describe what you built, then call open_browser to preview the main HTML file.",
    "4. The open_browser tool will be your final action — the agent stops automatically after preview opens.",
  ].join("\n");
}

/**
 * 创建前端开发 CodeAgent
 *
 * @param {object} opts
 * @param {object} [opts.model]           - ChatModel 实例，默认使用 src/model.js 中的 model
 * @param {number} [opts.maxToolCalls]    - 最大工具调用次数，默认 12
 * @param {object} [opts.checkpointer]    - LangGraph 状态持久化器，默认 SqliteSaver
 * @param {string} [opts.taskOutputDir]   - 指定任务输出目录（不传则自动生成）
 * @returns {ReactAgent}
 */
function createCodeAgent(opts = {}) {
  const taskOutputDir = opts.taskOutputDir ?? makeTaskOutputDir();

  const agent = createAgent({
    model: opts.model ?? model,
    tools: [writeFileTool, executeCommandTool, openBrowserTool],
    systemPrompt: makeSystemPrompt(taskOutputDir),
    middleware: [
      toolCallLimitMiddleware({
        runLimit: opts.maxToolCalls ?? MAX_TOOL_CALLS,
        exitBehavior: "end",
      }),
    ],
    checkpointer: opts.checkpointer ?? new SqliteSaver(".local/checkpoints.sqlite"),
  });

  // 在第一次 invoke 前创建输出目录
  const originalInvoke = agent.invoke.bind(agent);
  agent.invoke = async function (state, config) {
    await mkdir(taskOutputDir, { recursive: true });
    logger.info("codeAgent start", { taskOutputDir });
    const result = await originalInvoke(state, config);
    logger.info("codeAgent finish", { taskOutputDir });
    return result;
  };
  agent.taskOutputDir = taskOutputDir;

  return agent;
}

export { createCodeAgent, makeTaskOutputDir, makeSystemPrompt, MAX_TOOL_CALLS };

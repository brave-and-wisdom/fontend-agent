import { DynamicStructuredTool } from "@langchain/core/tools";
import { z } from "zod";
import { Logger } from "./logger.js";
import { writeFile, mkdir } from "node:fs/promises";
import { execSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { platform } from "node:os";

const logger = new Logger({ level: "debug" });

// 1. 写文件工具 —— 将生成的代码写入指定文件
const writeFileTool = new DynamicStructuredTool({
  name: "write_file",
  description:
    "Write generated code to a file. Use this to create frontend files such as HTML, CSS, JS, or any text-based source file. Parent directories are created automatically if they don't exist.",
  schema: z.object({
    path: z.string().describe("The target file path, e.g. ./output/index.html or src/app.js"),
    content: z.string().describe("The code or text content to write into the file"),
  }),
  func: async ({ path, content }) => {
    const absPath = resolve(path);
    const dir = dirname(absPath);
    await mkdir(dir, { recursive: true });
    await writeFile(absPath, content, "utf-8");
    logger.info("write_file success", { path: absPath, bytes: content.length });
    return `File written: ${absPath} (${content.length} bytes)`;
  },
});

// 2. 执行命令行工具 —— 在终端执行 shell 命令
const executeCommandTool = new DynamicStructuredTool({
  name: "execute_command",
  description:
    "Execute a shell command in the terminal. Use this to check if files exist (ls/dir), inspect file contents (cat/head), run scripts, install packages, or verify code with linters/test runners.",
  schema: z.object({
    command: z.string().describe("The shell command to run, e.g. 'ls ./output' or 'node check.js'"),
    cwd: z.string().optional().describe("Working directory, defaults to current directory"),
  }),
  func: async ({ command, cwd }) => {
    const workDir = cwd ? resolve(cwd) : process.cwd();
    logger.info("execute_command start", { command, cwd: workDir });
    try {
      const output = execSync(command, {
        cwd: workDir,
        encoding: "utf-8",
        timeout: 120_000,
        maxBuffer: 10 * 1024 * 1024,
      });
      logger.info("execute_command success", { command, outputLen: output.length });
      return output || "(command completed with no output)";
    } catch (err) {
      logger.error("execute_command failed", { command, error: err.message });
      return `Command failed (exit code ${err.status}): ${err.stderr || err.message}`;
    }
  },
});

// 3. 打开浏览器工具 —— 在默认浏览器中预览 HTML 文件
const openBrowserTool = new DynamicStructuredTool({
  name: "open_browser",
  description:
    "Open an HTML file in the system's default web browser for preview. Use this after writing and verifying frontend code. Pass the local file path and it will be opened as a file:// URL.",
  schema: z.object({
    path: z.string().describe("Path to the HTML file to preview, e.g. ./output/index.html"),
  }),
  returnDirect: true,
  func: async ({ path }) => {
    const absPath = resolve(path);
    const fileUrl = absPath.replace(/\\/g, "/");
    logger.info("open_browser", { path: absPath, url: `file:///${fileUrl}` });
    const os = platform();
    const cmd =
      os === "win32"
        ? `start "" "file:///${fileUrl}"`
        : os === "darwin"
          ? `open "file:///${fileUrl}"`
          : `xdg-open "file:///${fileUrl}"`;
    execSync(cmd, { stdio: "ignore" });
    return `Browser opened for preview: ${absPath}`;
  },
});

export { writeFileTool, executeCommandTool, openBrowserTool };

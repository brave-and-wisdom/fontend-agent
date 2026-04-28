import React, { useState, useEffect, useCallback } from "react";
import { render, Box, Text, useInput } from "ink";
import TextInput from "ink-text-input";
import { readFileSync, existsSync } from "node:fs";
import { createCodeAgent } from "./codeAgent.js";
import { HumanMessage } from "@langchain/core/messages";
import { SqliteSaver } from "./sqliteSaver.js";

const THREAD_ID = process.env.THREAD_ID || `session-${Date.now()}`;
const MODEL = process.env.OPENAI_MODEL || "unknown";
const LOG_PATH = "./.local/runtime.log";

function Header() {
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Box>
        <Text color="magenta">{`   (◕‿◕)♡  `}</Text>
        <Text bold color="cyan">claude-code-lite</Text>
        <Text dimColor>  — your frontend coding buddy</Text>
      </Box>
      <Box>
        <Text dimColor>{`   model: `}</Text>
        <Text color="yellow">{MODEL}</Text>
        <Text dimColor>{`  │  thread: ${THREAD_ID}`}</Text>
      </Box>
    </Box>
  );
}

function App() {
  const [status, setStatus] = useState("idle");
  const [prompt, setPrompt] = useState("");
  const [result, setResult] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [logs, setLogs] = useState("");
  const [threadRunId, setThreadRunId] = useState("");
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (status !== "running") return;
    const timer = setInterval(() => {
      try {
        if (existsSync(LOG_PATH)) {
          const content = readFileSync(LOG_PATH, "utf-8");
          const lines = content.split("\n").slice(-12).join("\n");
          setLogs(lines);
        }
        setElapsed((prev) => prev + 1);
      } catch {
        // 文件还不存在
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [status]);

  const runAgent = useCallback(async (userPrompt) => {
    const runId = `${THREAD_ID}-${Date.now()}`;
    setThreadRunId(runId);
    setStatus("running");
    setElapsed(0);
    setLogs("");
    setResult(null);
    setErrorMsg(null);

    try {
      const sqliteSaver = new SqliteSaver(".local/checkpoints.sqlite");
      const agent = createCodeAgent({ checkpointer: sqliteSaver });

      const finalState = await agent.invoke(
        { messages: [new HumanMessage(userPrompt)] },
        { configurable: { thread_id: runId } }
      );

      const messages = finalState.messages || [];
      const lastAi = [...messages]
        .reverse()
        .find((m) => m._getType?.() === "ai");

      setResult({
        answer: lastAi?.content || "Done.",
        taskOutputDir: agent.taskOutputDir,
      });
      setStatus("done");
    } catch (err) {
      setErrorMsg(err.message);
      setStatus("error");
    }
  }, []);

  const handleSubmit = useCallback(
    (value) => {
      if (status === "running") return;
      const trimmed = value.trim();
      if (!trimmed) return;
      if (trimmed === "/exit") process.exit(0);
      setPrompt("");
      runAgent(trimmed);
    },
    [status, runAgent]
  );

  useInput((input, key) => {
    if (key.ctrl && input === "c") process.exit(0);
  });

  const statusIcon =
    status === "running"
      ? "⏳"
      : status === "done"
        ? "✅"
        : status === "error"
          ? "❌"
          : ">";

  return (
    <Box flexDirection="column" padding={1}>
      <Header />

      {/* Input */}
      <Box>
        <Text>{statusIcon}  </Text>
        <TextInput
          value={prompt}
          onChange={setPrompt}
          onSubmit={handleSubmit}
          focus={status !== "running"}
          placeholder="Describe what to build...  (type /exit to quit)"
        />
      </Box>

      {/* Status bar */}
      {status === "running" && (
        <Box flexDirection="column" marginTop={1}>
          <Box>
            <Text color="yellow">
              {`${elapsed}s  `}
            </Text>
            <Text dimColor>building your project...</Text>
          </Box>
          <Text dimColor>run: {threadRunId}</Text>
        </Box>
      )}

      {/* Log viewer */}
      {status === "running" && logs && (
        <Box flexDirection="column" marginTop={1}>
          <Text dimColor>{"── Logs (tail -12) ──"}</Text>
          <Text dimColor>{logs}</Text>
        </Box>
      )}

      {/* Result */}
      {status === "done" && result && (
        <Box
          flexDirection="column"
          marginTop={1}
          padding={1}
          borderStyle="round"
          borderColor="green"
        >
          <Box>
            <Text color="green">{`(◕‿◕)♡  `}</Text>
            <Text bold color="green">
              Done!
            </Text>
          </Box>
          <Text>Output: {result.taskOutputDir}</Text>
          {result.answer && (
            <Box marginTop={1}>
              <Text>{result.answer}</Text>
            </Box>
          )}
          <Box marginTop={1}>
            <Text dimColor>Press Enter with a new prompt to continue</Text>
          </Box>
        </Box>
      )}

      {/* Error */}
      {status === "error" && (
        <Box
          flexDirection="column"
          marginTop={1}
          padding={1}
          borderStyle="round"
          borderColor="red"
        >
          <Box>
            <Text color="red">{"(>_<)  "}</Text>
            <Text bold color="red">
              Error
            </Text>
          </Box>
          <Text>{errorMsg}</Text>
          <Box marginTop={1}>
            <Text dimColor>Press Enter with a new prompt to retry</Text>
          </Box>
        </Box>
      )}
    </Box>
  );
}

render(<App />, { patchConsole: false });

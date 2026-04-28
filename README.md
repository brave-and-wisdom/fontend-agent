# claude-code-lite

A lightweight CLI agent that uses LLM to generate frontend code (HTML/CSS/JS), write files, run shell commands, and preview in the browser — all through a terminal TUI.

```
    (◕‿◕)♡  claude-code-lite  — your frontend coding buddy
    model: deepseek-v4-pro  │  thread: main-session-001

 >  Describe what to build...  (type /exit to quit)
```

## Architecture

```
┌─ cli.jsx ─────────────────────────────────────────────────┐
│  Ink 6 TUI (React)                                         │
│  States: idle → running → done / error                     │
│  Each task spawns a unique threadRunId                      │
└─────────────────────┬──────────────────────────────────────┘
                      │
┌─ codeAgent.js ──────┴──────────────────────────────────────┐
│  createCodeAgent(opts) → ReactAgent (langchain createAgent) │
│  Middleware: toolCallLimitMiddleware (max 12 calls)         │
│  Checkpointer: SqliteSaver (WASM SQLite)                    │
└─────────────────────┬──────────────────────────────────────┘
                      │
┌─ tools.js ──────────┴──────┐  ┌─ model.js ────────────────┐
│  write_file                 │  │  ChatOpenAI + callbacks   │
│  execute_command            │  │  Logging: llmType, model, │
│  open_browser (returnDirect)│  │  baseURL, prompt stats,   │
└─────────────────────────────┘  │  invocation params        │
                                 └───────────────────────────┘
```

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Configure environment
cp .env.example .env
# Edit .env — fill in your API key and model

# 3. Run
npm run cli
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `OPENAI_API_KEY` | (required) | API key |
| `OPENAI_BASE_URL` | `https://api.deepseek.com/v1` | API endpoint |
| `OPENAI_MODEL` | `deepseek-v4-pro` | Model name |
| `OPENAI_TEMPERATURE` | — | Sampling temperature |
| `OPENAI_MAX_TOKENS` | — | Max output tokens |
| `THREAD_ID` | `main-session-001` | Main thread identifier |
| `LOG_FILE` | `./.local/runtime.log` | Log file path |

Supports any OpenAI-compatible API (DeepSeek, OpenAI, Groq, etc.).

## Project Structure

```
src/
  cli.jsx           Ink 6 TUI (React + ink-text-input)
  codeAgent.js      Agent factory — createAgent + middleware
  model.js          LLM config (ChatOpenAI + callbacks)
  tools.js          3 structured tools (write_file, execute_command, open_browser)
  sqliteSaver.js    Pure WASM SQLite checkpoint saver (sql.js, no native deps)
  logger.js         File-stream logger with level filtering
.env.example        Environment template
.local/             Runtime artifacts (auto-created, gitignored)
  runtime.log       Agent execution logs
  checkpoints.sqlite SQLite checkpoint database
  tasks/<id>/       Generated frontend files per task
```

## How It Works

1. **User types a prompt** — "create a calculator app"
2. **Agent plans** — LLM decides which files to write (HTML/CSS/JS)
3. **Writes files** — `write_file` tool creates files under `.local/tasks/<timestamp>/`
4. **Verifies** — `execute_command` checks files exist
5. **Previews** — `open_browser` opens the HTML in the default browser
6. **Stops** — `returnDirect` on open_browser ends the agent run

### Safety Guards

- **Max 12 tool calls** — `toolCallLimitMiddleware` prevents infinite loops
- **open_browser ends run** — `returnDirect: true` stops agent after preview
- **Per-task isolation** — each Enter spawns `thread_id = main-session-001-<timestamp>`, checkpoints don't interfere
- **File sandbox** — system prompt restricts output to `.local/tasks/<id>/`

## Commands

```bash
npm start          # Start the TUI
npm run cli        # Same as start
npm run dev        # Development mode (with tsx watch)
```

Type `/exit` to quit the TUI.

## Dependencies

| Package | Purpose |
|---------|---------|
| `langchain` | createAgent, toolCallLimitMiddleware |
| `@langchain/openai` | ChatOpenAI (completions API) |
| `@langchain/core` | Base abstractions (tools, messages, callbacks) |
| `sql.js` | Pure WASM SQLite (no native build required) |
| `ink` + `react` | Terminal UI rendering |
| `ink-text-input` | Text input component |
| `tsx` | TypeScript/JSX runtime for Node.js |

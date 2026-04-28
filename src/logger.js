import { createWriteStream, mkdirSync, existsSync } from "node:fs";
import { EOL } from "node:os";
import { dirname, resolve } from "node:path";

const LEVELS = { debug: 0, info: 1, warn: 2, error: 3, silent: 4 };

class Logger {
  #level;
  #stream;
  #queue = [];
  #draining = false;

  constructor(opts = {}) {
    this.#level = LEVELS[opts.level] ?? LEVELS.info;
    const filePath = resolve(opts.file ?? process.env.LOG_FILE ?? "./.local/runtime.log");
    const dir = dirname(filePath);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    this.#stream = createWriteStream(filePath, { flags: "a" });
  }

  #write(line) {
    this.#queue.push(line);
    this.#drain();
  }

  async #drain() {
    if (this.#draining) return;
    this.#draining = true;
    while (this.#queue.length > 0) {
      const line = this.#queue.shift();
      await new Promise((resolve, reject) => {
        this.#stream.write(line + EOL, (err) => (err ? reject(err) : resolve()));
      });
    }
    this.#draining = false;
  }

  #log(level, args) {
    if (LEVELS[level] < this.#level) return;
    const timestamp = new Date().toISOString();
    const message = args.map((a) => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" ");
    const line = `[${timestamp}] [${level.toUpperCase()}] ${message}`;

    const fn = level === "error" ? console.error : console.log;
    fn(line);

    if (this.#stream) this.#write(line);
  }

  debug(...args) { this.#log("debug", args); }
  info(...args) { this.#log("info", args); }
  warn(...args) { this.#log("warn", args); }
  error(...args) { this.#log("error", args); }
}

export { Logger };

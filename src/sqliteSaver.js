import initSqlJs from "sql.js";
import { BaseCheckpointSaver, copyCheckpoint } from "@langchain/langgraph-checkpoint";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";

/**
 * 纯 WASM SQLite 实现的 LangGraph CheckpointSaver。
 * 不依赖原生模块（如 better-sqlite3），无需 Visual Studio 编译环境。
 */
class SqliteSaver extends BaseCheckpointSaver {
  #db = null;
  #dbPath;
  #ready = false;

  constructor(dbPath = ".local/checkpoints.sqlite") {
    super();
    this.#dbPath = resolve(dbPath);
  }

  async #ensureReady() {
    if (this.#ready) return;

    const dir = dirname(this.#dbPath);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });

    let buffer;
    if (existsSync(this.#dbPath)) {
      buffer = readFileSync(this.#dbPath);
    }

    const SQL = await initSqlJs();
    this.#db = new SQL.Database(buffer);

    this.#db.run(`
      CREATE TABLE IF NOT EXISTS checkpoints (
        thread_id      TEXT NOT NULL,
        checkpoint_ns  TEXT NOT NULL DEFAULT '',
        checkpoint_id  TEXT NOT NULL,
        parent_checkpoint_id TEXT,
        checkpoint     TEXT NOT NULL,
        metadata       TEXT NOT NULL,
        PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
      )
    `);

    this.#db.run(`
      CREATE TABLE IF NOT EXISTS writes (
        thread_id      TEXT NOT NULL,
        checkpoint_ns  TEXT NOT NULL DEFAULT '',
        checkpoint_id  TEXT NOT NULL,
        task_id        TEXT NOT NULL,
        write_idx      INTEGER NOT NULL,
        channel        TEXT NOT NULL,
        value          TEXT NOT NULL,
        PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, write_idx)
      )
    `);

    this.#ready = true;
  }

  #persist() {
    const data = this.#db.export();
    writeFileSync(this.#dbPath, Buffer.from(data));
  }

  async getTuple(config) {
    await this.#ensureReady();

    const thread_id = config.configurable?.thread_id;
    const checkpoint_ns = config.configurable?.checkpoint_ns ?? "";
    const checkpoint_id =
      config.configurable?.checkpoint_id ??
      config.configurable?.thread_ts ??
      "";

    if (!thread_id) return undefined;

    let row;
    if (checkpoint_id) {
      const stmt = this.#db.prepare(
        "SELECT * FROM checkpoints WHERE thread_id = ? AND checkpoint_ns = ? AND checkpoint_id = ?"
      );
      stmt.bind([thread_id, checkpoint_ns, checkpoint_id]);
      if (stmt.step()) row = stmt.getAsObject();
      stmt.free();
    } else {
      // 获取该 thread/ns 下的最新 checkpoint
      const rows = [];
      const stmt = this.#db.prepare(
        "SELECT * FROM checkpoints WHERE thread_id = ? AND checkpoint_ns = ? ORDER BY rowid DESC LIMIT 1"
      );
      stmt.bind([thread_id, checkpoint_ns]);
      if (stmt.step()) row = stmt.getAsObject();
      stmt.free();
    }

    if (!row) return undefined;

    const deserializedCheckpoint = await this.serde.loadsTyped(
      "json",
      row.checkpoint
    );
    const deserializedMetadata = await this.serde.loadsTyped(
      "json",
      row.metadata
    );

    // 拉取 pending writes
    const writesStmt = this.#db.prepare(
      "SELECT * FROM writes WHERE thread_id = ? AND checkpoint_ns = ? AND checkpoint_id = ? ORDER BY task_id, write_idx"
    );
    writesStmt.bind([thread_id, checkpoint_ns, row.checkpoint_id]);
    const pendingWrites = [];
    while (writesStmt.step()) {
      const w = writesStmt.getAsObject();
      pendingWrites.push([
        w.task_id,
        w.channel,
        await this.serde.loadsTyped("json", w.value),
      ]);
    }
    writesStmt.free();

    const tuple = {
      config: {
        configurable: {
          thread_id,
          checkpoint_ns,
          checkpoint_id: row.checkpoint_id,
        },
      },
      checkpoint: deserializedCheckpoint,
      metadata: deserializedMetadata,
      pendingWrites,
    };

    if (row.parent_checkpoint_id) {
      tuple.parentConfig = {
        configurable: {
          thread_id,
          checkpoint_ns,
          checkpoint_id: row.parent_checkpoint_id,
        },
      };
    }

    return tuple;
  }

  async put(config, checkpoint, metadata) {
    await this.#ensureReady();

    const preparedCheckpoint = copyCheckpoint(checkpoint);
    const thread_id = config.configurable?.thread_id;
    const checkpoint_ns = config.configurable?.checkpoint_ns ?? "";

    if (!thread_id) {
      throw new Error(
        'Missing "thread_id" in config.configurable'
      );
    }

    const [, serializedCheckpoint] =
      await this.serde.dumpsTyped(preparedCheckpoint);
    const [, serializedMetadata] =
      await this.serde.dumpsTyped(metadata);

    this.#db.run(
      `INSERT OR REPLACE INTO checkpoints
       (thread_id, checkpoint_ns, checkpoint_id, parent_checkpoint_id, checkpoint, metadata)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        thread_id,
        checkpoint_ns,
        preparedCheckpoint.id,
        config.configurable?.checkpoint_id ?? null,
        serializedCheckpoint,
        serializedMetadata,
      ]
    );

    this.#persist();

    return {
      configurable: {
        thread_id,
        checkpoint_ns,
        checkpoint_id: preparedCheckpoint.id,
      },
    };
  }

  async putWrites(config, writes, taskId) {
    await this.#ensureReady();

    const thread_id = config.configurable?.thread_id;
    const checkpoint_ns = config.configurable?.checkpoint_ns ?? "";
    const checkpoint_id = config.configurable?.checkpoint_id;

    if (!thread_id) {
      throw new Error(
        'Missing "thread_id" in config.configurable'
      );
    }
    if (!checkpoint_id) {
      throw new Error(
        'Missing "checkpoint_id" in config.configurable'
      );
    }

    const stmt = this.#db.prepare(
      `INSERT OR REPLACE INTO writes
       (thread_id, checkpoint_ns, checkpoint_id, task_id, write_idx, channel, value)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );

    for (let i = 0; i < writes.length; i++) {
      const [channel, value] = writes[i];
      const [, serializedValue] = await this.serde.dumpsTyped(value);
      stmt.bind([
        thread_id,
        checkpoint_ns,
        checkpoint_id,
        taskId,
        i,
        channel,
        serializedValue,
      ]);
      stmt.step();
      stmt.reset();
    }
    stmt.free();

    this.#persist();
  }

  async deleteThread(threadId) {
    await this.#ensureReady();
    this.#db.run("DELETE FROM checkpoints WHERE thread_id = ?", [threadId]);
    this.#db.run("DELETE FROM writes WHERE thread_id = ?", [threadId]);
    this.#persist();
  }
}

export { SqliteSaver };

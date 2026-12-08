/**
 * A disposable Upstash REST stand-in for integration tests: a real
 * redis-server (so Lua, cjson and atomicity are the real thing) on a random
 * loopback port, fronted by a tiny HTTP server speaking the Upstash REST
 * shapes this codebase uses:
 *   POST /            body: ["CMD", ...args]
 *   POST /pipeline    body: [["CMD", ...], ...]  -> [{result}|{error}, ...]
 *   GET|POST /cmd/arg1/arg2...  (a POST body, when present, is the last arg)
 * Nothing persists; stop() kills both processes. Tests skip when no
 * redis-server binary is installed.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import { connect, type Socket } from "node:net";

export function redisServerAvailable(): boolean {
  return spawnSync("redis-server", ["--version"]).status === 0;
}

type Reply = string | number | null | Reply[] | { error: string };

class Resp {
  private buffer = Buffer.alloc(0);
  private waiting: ((value: Reply) => void)[] = [];
  constructor(private socket: Socket) {
    socket.on("data", (chunk) => { this.buffer = Buffer.concat([this.buffer, chunk]); this.drain(); });
  }
  send(args: (string | number)[]): Promise<Reply> {
    const parts = [`*${args.length}\r\n`];
    for (const arg of args) { const s = Buffer.from(String(arg)); parts.push(`$${s.length}\r\n`, s.toString("binary"), "\r\n"); }
    return new Promise((resolve) => { this.waiting.push(resolve); this.socket.write(Buffer.from(parts.join(""), "binary")); });
  }
  private parse(offset: number): [Reply, number] | null {
    const end = this.buffer.indexOf("\r\n", offset);
    if (end < 0) return null;
    const type = String.fromCharCode(this.buffer[offset]);
    const line = this.buffer.toString("utf8", offset + 1, end);
    if (type === "+") return [line, end + 2];
    if (type === "-") return [{ error: line }, end + 2];
    if (type === ":") return [Number(line), end + 2];
    if (type === "$") {
      const length = Number(line);
      if (length < 0) return [null, end + 2];
      if (this.buffer.length < end + 2 + length + 2) return null;
      return [this.buffer.toString("utf8", end + 2, end + 2 + length), end + 2 + length + 2];
    }
    if (type === "*") {
      const count = Number(line);
      if (count < 0) return [null, end + 2];
      const items: Reply[] = [];
      let cursor = end + 2;
      for (let i = 0; i < count; i++) { const item = this.parse(cursor); if (!item) return null; items.push(item[0]); cursor = item[1]; }
      return [items, cursor];
    }
    throw new Error("Unexpected RESP type " + type);
  }
  private drain() {
    while (this.waiting.length) {
      const parsed = this.parse(0);
      if (!parsed) return;
      this.buffer = this.buffer.subarray(parsed[1]);
      this.waiting.shift()!(parsed[0]);
    }
  }
}

export type Loopback = { url: string; token: string; raw(args: (string | number)[]): Promise<Reply>; stop(): Promise<void> };

export async function startLoopback(): Promise<Loopback> {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const redis: ChildProcess = spawn("redis-server", ["--port", String(port), "--bind", "127.0.0.1", "--save", "", "--appendonly", "no"], { stdio: "ignore" });
  let socket: Socket | null = null;
  for (let i = 0; i < 50 && !socket; i++) {
    await new Promise((r) => setTimeout(r, 100));
    socket = await new Promise<Socket | null>((resolve) => { const s = connect(port, "127.0.0.1"); s.once("connect", () => resolve(s)); s.once("error", () => resolve(null)); });
  }
  if (!socket) { redis.kill(); throw new Error("redis-server did not start"); }
  const client = new Resp(socket);
  // One command at a time keeps reply order trivially correct.
  let chain: Promise<unknown> = Promise.resolve();
  const run = (args: (string | number)[]) => { const next = chain.then(() => client.send(args)); chain = next.catch(() => undefined); return next; };
  const wrap = (reply: Reply) => (reply && typeof reply === "object" && !Array.isArray(reply) && "error" in reply) ? { error: reply.error } : { result: reply };
  const server: Server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks).toString("utf8");
    const path = (req.url ?? "/").split("?")[0];
    try {
      let out: unknown;
      if (path === "/pipeline") {
        const commands = JSON.parse(body) as (string | number)[][];
        out = [];
        for (const command of commands) (out as unknown[]).push(wrap(await run(command)));
      } else if (path === "/" || path === "") {
        out = wrap(await run(JSON.parse(body)));
      } else {
        const args = path.slice(1).split("/").map((segment) => decodeURIComponent(segment));
        if (req.method === "POST" && body) args.push(body);
        out = wrap(await run(args));
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(out));
    } catch (error) {
      res.writeHead(500); res.end(JSON.stringify({ error: String(error) }));
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`;
  return {
    url, token: "loopback-test-token",
    raw: run,
    stop: async () => { await new Promise((r) => server.close(() => r(undefined))); socket!.destroy(); redis.kill("SIGKILL"); },
  };
}

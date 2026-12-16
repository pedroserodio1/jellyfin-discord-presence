// Cliente mínimo do IPC local do Discord, sem dependências:
// named pipe \\?\pipe\discord-ipc-N, frames = opcode (int32 LE) + tamanho (int32 LE) + JSON.
import net from "node:net";
import { randomUUID } from "node:crypto";
import type { Activity } from "./presence.ts";

const OP_HANDSHAKE = 0;
const OP_FRAME = 1;
const OP_CLOSE = 2;
const OP_PING = 3;
const OP_PONG = 4;
const ACTIVITY_WATCHING = 3;
const STATUS_DISPLAY_DETAILS = 2; // o status mostra "Assistindo <details>" em vez do nome do app
const TIMEOUT_MS = 5_000;

type Message = {
  cmd?: string;
  evt?: string | null;
  nonce?: string;
  message?: string; // frames CLOSE: { code, message }
  data?: { code?: number; message?: string };
};
type Pending = { resolve: () => void; reject: (e: Error) => void };

export function createDiscord(clientId: string) {
  let socket: net.Socket | null = null;
  let ready = false;
  const pending = new Map<string, Pending>();

  function send(op: number, payload: unknown) {
    const body = Buffer.from(JSON.stringify(payload));
    const header = Buffer.alloc(8);
    header.writeInt32LE(op, 0);
    header.writeInt32LE(body.length, 4);
    socket?.write(Buffer.concat([header, body]));
  }

  function openPipe(path: string): Promise<net.Socket> {
    return new Promise((resolve, reject) => {
      const s = net.createConnection(path, () => resolve(s));
      s.once("error", reject);
    });
  }

  async function connect(): Promise<void> {
    close();
    for (let i = 0; i < 10 && !socket; i++) {
      socket = await openPipe(`\\\\?\\pipe\\discord-ipc-${i}`).catch(() => null);
    }
    if (!socket) throw new Error("Discord não está aberto");

    const s = socket;
    let onReady!: Pending;
    const handshake = new Promise<void>((resolve, reject) => (onReady = { resolve, reject }));
    let buf = Buffer.alloc(0);

    s.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      while (buf.length >= 8) {
        const op = buf.readInt32LE(0);
        const len = buf.readInt32LE(4);
        if (buf.length < 8 + len) break;
        const msg = JSON.parse(buf.subarray(8, 8 + len).toString("utf8")) as Message;
        buf = buf.subarray(8 + len);

        if (op === OP_PING) send(OP_PONG, msg);
        else if (op === OP_CLOSE) {
          onReady.reject(new Error(`Discord fechou a conexão: ${msg.message ?? JSON.stringify(msg)} (confira o DISCORD_CLIENT_ID)`));
          s.destroy();
        } else if (op === OP_FRAME && msg.cmd === "DISPATCH" && msg.evt === "READY") {
          ready = true;
          onReady.resolve();
        } else if (op === OP_FRAME && msg.nonce && pending.has(msg.nonce)) {
          const p = pending.get(msg.nonce)!;
          pending.delete(msg.nonce);
          if (msg.evt === "ERROR") p.reject(new Error(`Discord recusou: ${msg.data?.message}`));
          else p.resolve();
        }
      }
    });
    s.on("error", () => {}); // "close" vem logo em seguida
    s.on("close", () => {
      if (socket === s) {
        socket = null;
        ready = false;
      }
      const err = new Error("Discord desconectou");
      onReady.reject(err);
      for (const p of pending.values()) p.reject(err);
      pending.clear();
    });

    send(OP_HANDSHAKE, { v: 1, client_id: clientId });
    await withTimeout(handshake, "handshake com o Discord");
  }

  /** Mostra a atividade, ou limpa a presença com null. */
  function setActivity(activity: Activity | null): Promise<void> {
    if (!socket || !ready) return Promise.reject(new Error("Discord não conectado"));
    const nonce = randomUUID();
    const done = new Promise<void>((resolve, reject) => pending.set(nonce, { resolve, reject }));
    send(OP_FRAME, { cmd: "SET_ACTIVITY", nonce, args: { pid: process.pid, ...(activity && { activity: toPayload(activity) }) } });
    return withTimeout(done, "SET_ACTIVITY").finally(() => pending.delete(nonce));
  }

  function close() {
    socket?.destroy();
    socket = null;
    ready = false;
  }

  return {
    connect,
    setActivity,
    close,
    get connected() {
      return socket !== null && ready;
    },
  };
}

function toPayload(a: Activity) {
  return {
    type: ACTIVITY_WATCHING,
    status_display_type: STATUS_DISPLAY_DETAILS,
    details: a.details,
    ...(a.state && { state: a.state }),
    ...(a.start !== undefined && { timestamps: { start: a.start, ...(a.end !== undefined && { end: a.end }) } }),
    assets: {
      large_image: a.largeImage,
      large_text: a.largeText,
      ...(a.smallImage && { small_image: a.smallImage, small_text: a.smallText }),
    },
    instance: false,
  };
}

function withTimeout<T>(p: Promise<T>, what: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Tempo esgotado: ${what}`)), TIMEOUT_MS);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
}

// Stateless signaling relay. It forwards SDP and ICE for a few minutes.
// It does not store trips, and it does not log message bodies.
import { ROOM_TTL_MS, roomAlarmAction, roomFresh, signalAllowed } from "./protocol.js";

export class Room {
  constructor(state) {
    this.state = state;
  }

  async fetch(request) {
    const persist = new URL(request.url).searchParams.get("persist") === "1";
    const born = await this.#born(persist);
    if (born.mode !== "persist" && !roomFresh(born.at, Date.now())) {
      await this.#expire();
      return new Response("expired", { status: 410 });
    }
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("websocket required", { status: 426 });
    }
    if (this.state.getWebSockets().length >= 2) {
      return new Response("full", { status: 409 });
    }
    const pair = new WebSocketPair();
    this.state.acceptWebSocket(pair[1]);
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws, message) {
    const text = typeof message === "string" ? message : "";
    if (!signalAllowed(text)) {
      try { ws.close(1008, "rejected"); } catch { /* already gone */ }
      return;
    }
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { parsed = null; }
    if (parsed && parsed.t === "ping") {
      try { ws.send(JSON.stringify({ t: "pong" })); } catch { /* already gone */ }
      return;
    }
    for (const other of this.state.getWebSockets()) {
      if (other !== ws) other.send(message);
    }
  }

  async webSocketClose() {
    const mode = await this.state.storage.get("mode");
    if (mode !== "persist") return;
    const sockets = this.state.getWebSockets();
    if (sockets.length === 1) {
      try { sockets[0].close(1000, "peer-left"); } catch { /* already gone */ }
      return;
    }
    if (sockets.length === 0) await this.state.storage.setAlarm(Date.now() + 60 * 1000);
  }

  async alarm() {
    const mode = await this.state.storage.get("mode");
    const action = roomAlarmAction({ mode, sockets: this.state.getWebSockets().length });
    if (action === "hold") {
      await this.state.storage.setAlarm(Date.now() + 30 * 60 * 1000);
      return;
    }
    await this.#expire();
  }

  async #born(persist) {
    let born = await this.state.storage.get("born");
    let mode = await this.state.storage.get("mode");
    if (typeof born !== "number") {
      born = Date.now();
      mode = persist ? "persist" : "pair";
      await this.state.storage.put("born", born);
      await this.state.storage.put("mode", mode);
      if (mode === "persist") await this.state.storage.setAlarm(Date.now() + 30 * 60 * 1000);
      else await this.state.storage.setAlarm(born + ROOM_TTL_MS);
    }
    return { at: born, mode: mode === "persist" ? "persist" : "pair" };
  }

  async #expire() {
    for (const ws of this.state.getWebSockets()) {
      try { ws.close(1000, "expired"); } catch { /* already gone */ }
    }
    await this.state.storage.deleteAll();
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const match = url.pathname.match(/^\/room\/([a-f0-9]{32})$/);
    if (!match) return new Response("not found", { status: 404 });
    const id = env.ROOMS.idFromName(match[1]);
    return env.ROOMS.get(id).fetch(request);
  },
};

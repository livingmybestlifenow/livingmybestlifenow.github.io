// Stateless signaling relay. It forwards SDP and ICE for a few minutes.
// It does not store trips, and it does not log message bodies.
import { ROOM_TTL_MS, roomFresh, signalAllowed } from "./protocol.js";

export class Room {
  constructor(state) {
    this.state = state;
  }

  async fetch(request) {
    const born = await this.#born();
    if (!roomFresh(born, Date.now())) {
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
    if (!signalAllowed(typeof message === "string" ? message : "")) {
      try { ws.close(1008, "rejected"); } catch { /* already gone */ }
      return;
    }
    for (const other of this.state.getWebSockets()) {
      if (other !== ws) other.send(message);
    }
  }

  async webSocketClose() {}

  async alarm() {
    await this.#expire();
  }

  async #born() {
    let born = await this.state.storage.get("born");
    if (typeof born !== "number") {
      born = Date.now();
      await this.state.storage.put("born", born);
      await this.state.storage.setAlarm(born + ROOM_TTL_MS);
    }
    return born;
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

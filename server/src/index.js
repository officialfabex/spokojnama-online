export class GlobalRoom {
  constructor(ctx) {
    this.ctx = ctx;
  }

  async fetch(request) {
    if (request.headers.get("Upgrade") !== "websocket") {
      return new Response("Spokojnama global server online", { status: 200 });
    }
    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket, message) {
    let payload;
    try {
      payload = typeof message === "string" ? JSON.parse(message) : JSON.parse(new TextDecoder().decode(message));
    } catch {
      return;
    }
    let data;
    if (payload.kind === "player" && typeof payload.id === "string") {
      socket.serializeAttachment({ id: payload.id });
      data = JSON.stringify(payload);
    } else if (payload.kind === "chat" && typeof payload.nick === "string" && typeof payload.text === "string") {
      const nick = payload.nick.trim().slice(0, 20);
      const text = payload.text.trim().slice(0, 240);
      if (!nick || !text) return;
      data = JSON.stringify({ kind: "chat", nick, text });
    } else if (payload.kind === "action" && socket.deserializeAttachment()?.id === payload.id) {
      if (payload.action === "shot" && [payload.x, payload.z, payload.dx, payload.dz].every(Number.isFinite)) {
        data = JSON.stringify({ kind: "action", action: "shot", id: payload.id, x: payload.x, z: payload.z, dx: payload.dx, dz: payload.dz });
      } else if (payload.action === "bomb" && [payload.x, payload.z].every(Number.isFinite)) {
        data = JSON.stringify({ kind: "action", action: "bomb", id: payload.id, x: payload.x, z: payload.z });
      } else if (payload.action === "spray" && [payload.x, payload.z].every(Number.isFinite) && Number.isInteger(payload.color) && payload.color >= 1 && payload.color <= 9) {
        data = JSON.stringify({ kind: "action", action: "spray", id: payload.id, x: payload.x, z: payload.z, color: payload.color });
      } else return;
    } else if (payload.kind === "hit" && socket.deserializeAttachment()?.id === payload.id && typeof payload.target === "string") {
      data = JSON.stringify({ kind: "hit", target: payload.target, damage: Math.min(25, Math.max(0, Number(payload.damage) || 0)) });
      for (const client of this.ctx.getWebSockets()) {
        if (client.deserializeAttachment()?.id === payload.target) {
          try { client.send(data); } catch {}
        }
      }
      return;
    } else if (payload.kind === "hp" && socket.deserializeAttachment()?.id === payload.id && Number.isFinite(payload.hp)) {
      data = JSON.stringify({ kind: "hp", id: payload.id, hp: Math.max(0, Math.min(100, payload.hp)) });
    } else {
      return;
    }
    for (const client of this.ctx.getWebSockets()) {
      if (payload.kind === "player" && client === socket) continue;
      try { client.send(data); } catch {}
    }
  }

  webSocketClose(socket) {
    const id = socket.deserializeAttachment()?.id;
    if (!id) return;
    const data = JSON.stringify({ kind: "leave", id });
    for (const client of this.ctx.getWebSockets()) {
      try { client.send(data); } catch {}
    }
  }

  webSocketError(socket) {
    try { socket.close(1011, "connection error"); } catch {}
  }
}

export default {
  fetch() {
    return new Response("Spokojnama global Durable Object worker", { status: 200 });
  }
};


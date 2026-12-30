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
    } else {
      return;
    }
    for (const client of this.ctx.getWebSockets()) {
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


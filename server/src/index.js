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
    if (payload.kind !== "player" || typeof payload.id !== "string") return;
    socket.serializeAttachment({ id: payload.id });
    const data = JSON.stringify(payload);
    for (const client of this.ctx.getWebSockets()) {
      if (client !== socket) {
        try { client.send(data); } catch {}
      }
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


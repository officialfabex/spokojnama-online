export class GlobalRoom {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }

  async ipHash(ip) {
    if (!ip || !this.env?.IP_HASH_SECRET) return "";
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(this.env.IP_HASH_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(ip));
    return Array.from(new Uint8Array(sig)).map(x => x.toString(16).padStart(2, "0")).join("");
  }

  maskIp(ip) {
    const value = String(ip || "").trim();
    const ipv4 = value.replace(/^::ffff:/i, "").split(".");
    if (ipv4.length === 4 && ipv4.every(part => /^\\d{1,3}$/.test(part) && Number(part) <= 255)) {
      return `${ipv4[0]}.${ipv4[1]}.***.***`;
    }
    if (value.includes(":")) {
      const groups = value.split(":").filter(Boolean);
      return groups.length ? `${groups.slice(0, 2).join(":")}:…` : "IPv6:…";
    }
    return "";
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/api/admin" && request.headers.get("Upgrade") !== "websocket") return this.adminRequest(request);
    if (url.pathname === "/api/pass" && request.headers.get("Upgrade") !== "websocket") {
      const ip = request.headers.get("X-Game-Client-IP") || request.headers.get("CF-Connecting-IP") || "";
      const hash = await this.ipHash(ip);
      const skippyPass = Boolean(hash && await this.ctx.storage.get("skippyPass:" + hash));
      return Response.json({ skippyPass });
    }
    if (request.headers.get("Upgrade") !== "websocket") return new Response("Spokojnama global server online", { status: 200 });
    // Shutdown now means "restart the round". Clear any legacy pause flag so it cannot lock the game permanently.
    if (await this.ctx.storage.get("serverPaused")) await this.ctx.storage.delete("serverPaused");
    const ip = request.headers.get("X-Game-Client-IP") || request.headers.get("CF-Connecting-IP") || "";
    const hash = await this.ipHash(ip);
    if (hash) {
      const bans = await this.ctx.storage.get("ipBans") || [];
      if (bans.some(b => b.hash === hash)) return new Response("Access denied", { status: 403 });
    }
    const pair = new WebSocketPair(), client = pair[0], server = pair[1];
    server.serializeAttachment({ ipHash: hash, ipMasked: this.maskIp(ip) });
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async removeWallGraffiti(wallId, bucket) {
    const meta = await this.ctx.storage.get("graffitiMeta");
    if (!meta || meta.bucket !== bucket || !Number.isFinite(meta.count) || meta.count <= 0) return 0;
    const marks = [];
    for (let i = 0; i < Math.ceil(meta.count / 100); i++) {
      const chunk = await this.ctx.storage.get("graffiti:" + bucket + ":" + i);
      if (!Array.isArray(chunk)) continue;
      for (const mark of chunk) if (!(Array.isArray(mark) && mark[8] === wallId)) marks.push(mark);
    }
    const removed = meta.count - marks.length;
    if (removed <= 0) return 0;
    for (let i = 0; i < Math.ceil(meta.count / 100); i++) await this.ctx.storage.delete("graffiti:" + bucket + ":" + i);
    for (let i = 0; i < Math.ceil(marks.length / 100); i++) {
      await this.ctx.storage.put("graffiti:" + bucket + ":" + i, marks.slice(i * 100, (i + 1) * 100));
    }
    await this.ctx.storage.put("graffitiMeta", { bucket, count: marks.length });
    return removed;
  }

  async resetRound(startedAt = Date.now()) {
    for (const prefix of ["worldDrop:", "graffiti:", "worldWall:", "mapBlast:", "pendingBomb:"]) {
      const entries = await this.ctx.storage.list({ prefix });
      for (const key of entries.keys()) await this.ctx.storage.delete(key);
    }
    await this.ctx.storage.delete("graffitiMeta");
    await this.ctx.storage.delete("lootState");
    await this.ctx.storage.delete("serverPaused");
    await this.ctx.storage.delete("planeState");
    await this.ctx.storage.delete("scooterState");
    await this.ctx.storage.delete("footballState");
    await this.ctx.storage.put("roundStartedAt", startedAt);
    const message = JSON.stringify({ kind: "roundReset", startedAt });
    for (const client of this.ctx.getWebSockets()) {
      try { client.send(message); } catch {}
    }
    return startedAt;
  }

  async adminRequest(request) {
    const token = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    if (!this.env?.ADMIN_TOKEN || token !== this.env.ADMIN_TOKEN) return Response.json({ error: "Unauthorized" }, { status: this.env?.ADMIN_TOKEN ? 401 : 503 });
    if (request.method === "GET") {
      const players = this.ctx.getWebSockets().map(ws => {
        const a = ws.deserializeAttachment() || {};
        return { id: a.id || "", nick: a.nick || "Gracz", joinedAt: a.joinedAt || 0, skippyPass: a.skippyPass === true, ipMasked: a.ipMasked || "" };
      }).filter(p => p.id);
      const bans = (await this.ctx.storage.get("ipBans") || []).map(b => ({ id: b.id, nick: b.nick, createdAt: b.createdAt, ipMasked: b.ipMasked || "" }));
      return Response.json({ players, bans, paused: Boolean(await this.ctx.storage.get("serverPaused")) });
    }
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    let body; try { body = await request.json(); } catch { return Response.json({ error: "Invalid JSON" }, { status: 400 }); }
    if (body.action === "skippyPass") {
      const target = this.ctx.getWebSockets().find(ws => ws.deserializeAttachment()?.id === body.playerId);
      if (!target) return Response.json({ error: "Player not found" }, { status: 404 });
      const attachment = target.deserializeAttachment() || {};
      if (!attachment.ipHash) return Response.json({ error: "Nie udało się ustalić skrótu IP tego gracza." }, { status: 409 });
      const enabled = body.enabled === true;
      const key = "skippyPass:" + attachment.ipHash;
      if (enabled) {
        await this.ctx.storage.put(key, { nick: String(attachment.nick || "Gracz").slice(0, 20), grantedAt: Date.now() });
      } else {
        await this.ctx.storage.delete(key);
      }
      const premiumFiles = ["jax_spokojnama", "realistyczny_burger", "realistyczny_chase", "realistyczny_jeremiasz", "realistyczny_wiesniak", "miwosh", "piesel", "jeszyk", "chomik_precel", "gami_ber", "bandera", "kasane_teto", "kasane_lysy"];
      const affected = [];
      for (const ws of this.ctx.getWebSockets()) {
        const current = ws.deserializeAttachment() || {};
        if (current.ipHash !== attachment.ipHash || !current.id) continue;
        const file = !enabled && premiumFiles.includes(current.file) ? "jeremiasz" : (current.file || "jeremiasz");
        ws.serializeAttachment({ ...current, skippyPass: enabled, file });
        affected.push({ id: current.id, file });
      }
      for (const client of this.ctx.getWebSockets()) {
        for (const player of affected) {
          try { client.send(JSON.stringify({ kind: "passState", id: player.id, skippyPass: enabled, file: player.file })); } catch {}
        }
      }
      return Response.json({ ok: true, skippyPass: enabled, updated: affected.length });
    }
    if (body.action === "kick" || body.action === "ban") {
      const target = this.ctx.getWebSockets().find(ws => ws.deserializeAttachment()?.id === body.playerId);
      if (!target) return Response.json({ error: "Player not found" }, { status: 404 });
      const a = target.deserializeAttachment() || {};
      if (body.action === "ban") {
        if (!a.ipHash) return Response.json({ error: "Nie udało się ustalić IP tego połączenia. Gracz nie został zbanowany." }, { status: 409 });
        const bans = await this.ctx.storage.get("ipBans") || [];
        if (!bans.some(b => b.hash === a.ipHash)) bans.push({ id: crypto.randomUUID(), hash: a.ipHash, ipMasked: a.ipMasked || "", nick: String(a.nick || "Gracz").slice(0, 20), createdAt: Date.now() });
        await this.ctx.storage.put("ipBans", bans);
        const sameIpSockets = this.ctx.getWebSockets().filter(ws => ws.deserializeAttachment()?.ipHash === a.ipHash);
        for (const ws of sameIpSockets) {
          try { ws.close(4001, "IP banned"); } catch {}
        }
        return Response.json({ ok: true, disconnected: sameIpSockets.length });
      }
      try { target.close(4003, "Kicked by admin"); } catch {}
      return Response.json({ ok: true, disconnected: 1 });
    }
    if (body.action === "unban") {
      const bans = await this.ctx.storage.get("ipBans") || [];
      const next = bans.filter(b => b.id !== body.banId);
      if (next.length === bans.length) return Response.json({ error: "Ban not found" }, { status: 404 });
      await this.ctx.storage.put("ipBans", next);
      return Response.json({ ok: true });
    }
    if (body.action === "shutdown") {
      const startedAt = await this.resetRound(Date.now());
      return Response.json({ ok: true, paused: false, restarted: true, roundStartedAt: startedAt });
    }
    if (body.action === "resume") {
      await this.ctx.storage.delete("serverPaused");
      return Response.json({ ok: true, paused: false });
    }
    return Response.json({ error: "Unknown action" }, { status: 400 });
  }

  async webSocketMessage(socket, message) {
    let payload;
    try {
      payload = typeof message === "string" ? JSON.parse(message) : JSON.parse(new TextDecoder().decode(message));
    } catch {
      return;
    }
    let data;

    if (payload.kind === "scooterSync" && socket.deserializeAttachment()?.id === payload.id) {
      const startedAt = await this.ctx.storage.get("roundStartedAt");
      if (!Number.isFinite(startedAt) || payload.roundStartedAt !== startedAt) return;
      let state = await this.ctx.storage.get("scooterState");
      if (!state || state.roundStartedAt !== startedAt || !Array.isArray(state.items)) {
        const initial = Array.isArray(payload.initial) ? payload.initial.slice(0, 3) : [];
        if (initial.length !== 3 || initial.some(s => !s || typeof s.id !== "string" || s.id.length > 64 ||
            ![s.x, s.z, s.yaw].every(Number.isFinite) || Math.abs(s.x) > 500 || Math.abs(s.z) > 500)) return;
        state = { roundStartedAt: startedAt, items: initial.map(s => ({
          id: s.id, x: s.x, z: s.z, yaw: Math.atan2(Math.sin(s.yaw), Math.cos(s.yaw)),
          rider: null, owner: null, spawned: true
        })) };
        await this.ctx.storage.put("scooterState", state);
      }
      try { socket.send(JSON.stringify({ kind: "scooterState", scooters: state.items })); } catch {}
      return;
    } else if (payload.kind === "scooterPlace") {
      const attachment = socket.deserializeAttachment() || {};
      const now = Date.now(), startedAt = await this.ctx.storage.get("roundStartedAt");
      const state = await this.ctx.storage.get("scooterState");
      const valid = attachment.id && attachment.id === payload.id && attachment.held === "kukirin" &&
        typeof payload.scooterId === "string" && payload.scooterId.length <= 64 &&
        [payload.x, payload.z, payload.yaw].every(Number.isFinite) &&
        Math.abs(payload.x) <= 500 && Math.abs(payload.z) <= 500 &&
        Number.isFinite(attachment.lastPositionAt) && now - attachment.lastPositionAt < 1000 &&
        Math.hypot(payload.x - attachment.x, payload.z - attachment.z) <= 4;
      if (!valid || !state || state.roundStartedAt !== startedAt || !Array.isArray(state.items) ||
          state.items.length >= 18 || state.items.some(s => s.id === payload.scooterId) ||
          now - (attachment.lastScooterPlaceAt || 0) < 400) {
        try { socket.send(JSON.stringify({ kind: "scooterAction", action: "place", ok: false })); } catch {}
        return;
      }
      const scooter = {
        id: payload.scooterId, x: payload.x, z: payload.z,
        yaw: Math.atan2(Math.sin(payload.yaw), Math.cos(payload.yaw)),
        rider: null, owner: attachment.id, spawned: false
      };
      state.items.push(scooter);
      await this.ctx.storage.put("scooterState", state);
      socket.serializeAttachment({ ...attachment, lastScooterPlaceAt: now });
      const reply = JSON.stringify({ kind: "scooterAdded", scooter });
      for (const client of this.ctx.getWebSockets()) { try { client.send(reply); } catch {} }
      return;
    } else if (payload.kind === "scooterMount" || payload.kind === "scooterDismount") {
      const attachment = socket.deserializeAttachment() || {};
      if (!attachment.id || attachment.id !== payload.id || typeof payload.scooterId !== "string") return;
      const state = await this.ctx.storage.get("scooterState");
      if (!state || !Array.isArray(state.items)) {
        try { socket.send(JSON.stringify({ kind: "scooterAction", action: "mount", ok: false, reason: "not_ready" })); } catch {}
        return;
      }
      const scooter = state.items.find(s => s.id === payload.scooterId);
      if (!scooter) { try { socket.send(JSON.stringify({ kind: "scooterAction", action: "mount", ok: false, reason: "missing" })); } catch {} return; }

      if (payload.kind === "scooterMount") {
        const now = Date.now();
        const mountX = Number.isFinite(payload.x) ? payload.x : attachment.x;
        const mountZ = Number.isFinite(payload.z) ? payload.z : attachment.z;
        const positionFresh = Number.isFinite(attachment.lastPositionAt) && now - attachment.lastPositionAt <= 4000;
        const positionMatches = Number.isFinite(attachment.x) && Number.isFinite(attachment.z) &&
          Math.hypot(mountX - attachment.x, mountZ - attachment.z) <= 5.5;
        if (!positionFresh || !Number.isFinite(mountX) || !Number.isFinite(mountZ) ||
            !positionMatches || Math.abs(mountX) > 500 || Math.abs(mountZ) > 500) {
          try { socket.send(JSON.stringify({ kind: "scooterAction", action: "mount", ok: false, reason: "position" })); } catch {}
          return;
        }

        // Stary rider ID nie blokuje pojazdu. Aktywny gracz musi mieć
        // przypisany ten sam pojazd i świeżą pozycję.
        const riderSocket = scooter.rider ? this.ctx.getWebSockets().find(client => {
          const rider = client.deserializeAttachment() || {};
          return rider.id === scooter.rider &&
            rider.mountedScooterId === scooter.id &&
            Number.isFinite(rider.lastPositionAt) &&
            now - rider.lastPositionAt <= 2500;
        }) : null;
        if (scooter.rider && !riderSocket) {
          scooter.rider = null;
          await this.ctx.storage.put("scooterState", state);
          const released = JSON.stringify({ kind: "scooterUpdate", scooter });
          for (const client of this.ctx.getWebSockets()) { try { client.send(released); } catch {} }
        }

        if (scooter.rider && scooter.rider !== attachment.id) {
          try { socket.send(JSON.stringify({ kind: "scooterAction", action: "mount", ok: false, reason: "occupied" })); } catch {}
          return;
        }
        if (Math.hypot(scooter.x - mountX, scooter.z - mountZ) > 3.8) {
          try { socket.send(JSON.stringify({ kind: "scooterAction", action: "mount", ok: false, reason: "too_far" })); } catch {}
          return;
        }
        // Zapisz świeżą pozycję z żądania, a potem przypisz hulajnogę.
        socket.serializeAttachment({ ...attachment, x: mountX, z: mountZ, lastPositionAt: now, mountedScooterId: scooter.id });
        scooter.rider = attachment.id;
      } else {
        if (scooter.rider !== attachment.id) return;
        scooter.rider = null;
        socket.serializeAttachment({ ...attachment, mountedScooterId: null });
      }
      await this.ctx.storage.put("scooterState", state);
      const reply = JSON.stringify({ kind: "scooterUpdate", scooter });
      for (const client of this.ctx.getWebSockets()) { try { client.send(reply); } catch {} }
      return;
    } else if (payload.kind === "scooterMove") {
      const attachment = socket.deserializeAttachment() || {};
      if (!attachment.id || attachment.id !== payload.id || typeof payload.scooterId !== "string" ||
          ![payload.x, payload.z, payload.yaw].every(Number.isFinite) ||
          Math.abs(payload.x) > 500 || Math.abs(payload.z) > 500) return;
      const now = Date.now(), state = await this.ctx.storage.get("scooterState");
      if (!state || !Array.isArray(state.items)) return;
      const scooter = state.items.find(s => s.id === payload.scooterId);
      if (!scooter || scooter.rider !== attachment.id || now - (attachment.lastScooterMoveAt || 0) < 85 ||
          !Number.isFinite(attachment.lastPositionAt) || now - attachment.lastPositionAt > 1000 ||
          Math.hypot(payload.x - attachment.x, payload.z - attachment.z) > 3.5 ||
          Math.hypot(payload.x - scooter.x, payload.z - scooter.z) > 3.5) return;
      scooter.x = payload.x; scooter.z = payload.z;
      scooter.yaw = Math.atan2(Math.sin(payload.yaw), Math.cos(payload.yaw));
      await this.ctx.storage.put("scooterState", state);
      socket.serializeAttachment({ ...attachment, lastScooterMoveAt: now, x: payload.x, z: payload.z, lastPositionAt: now });
      data = JSON.stringify({ kind: "scooterUpdate", scooter });
    } else if (payload.kind === "roundSync" && socket.deserializeAttachment()?.id === payload.id) {
      const now = Date.now();
      let startedAt = await this.ctx.storage.get("roundStartedAt");
      if (!Number.isFinite(startedAt) || now - startedAt >= 1800000 || now < startedAt) {
        startedAt = await this.resetRound(now);
      } else {
        try { socket.send(JSON.stringify({ kind: "roundState", startedAt })); } catch {}
      }
      return;
    } else if (payload.kind === "footballSync" && socket.deserializeAttachment()?.id === payload.id) {
      const state = await this.ctx.storage.get("footballState");
      try { socket.send(JSON.stringify({ kind: "footballState", state, serverNow: Date.now() })); } catch {}
      return;
    } else if (payload.kind === "mapBlastSync" && socket.deserializeAttachment()?.id === payload.id) {
      const stored = await this.ctx.storage.list({ prefix: "mapBlast:" });
      const items = Array.from(stored.values()).filter(blast => blast && Number.isFinite(blast.x) && Number.isFinite(blast.z));
      try { socket.send(JSON.stringify({ kind: "mapBlastState", items })); } catch {}
      return;
    } else if (payload.kind === "dropSync" && socket.deserializeAttachment()?.id === payload.id) {
      const now = Date.now();
      const stored = await this.ctx.storage.list({ prefix: "worldDrop:" });
      const items = [];
      for (const [key, drop] of stored) {
        if (!drop || !Number.isFinite(drop.createdAt) || now - drop.createdAt > 1800000) {
          await this.ctx.storage.delete(key);
          continue;
        }
        items.push({ dropId: key.slice("worldDrop:".length), item: drop.item, x: drop.x, z: drop.z });
      }
      try { socket.send(JSON.stringify({ kind: "dropState", items })); } catch {}
      return;
    } else if (payload.kind === "wallSync" && socket.deserializeAttachment()?.id === payload.id) {
      const stored = await this.ctx.storage.list({ prefix: "worldWall:" });
      const items = Array.from(stored.values()).filter(wall => wall && typeof wall.id === "string");
      try { socket.send(JSON.stringify({ kind: "wallState", items })); } catch {}
      return;
    } else if (payload.kind === "lootSync" && socket.deserializeAttachment()?.id === payload.id) {
      const now = Date.now();
      const bucket = Math.floor(now / 300000);
      let state = await this.ctx.storage.get("lootState");
      if (!state || !Array.isArray(state.taken)) state = { taken: [] };
      state.taken = state.taken.filter(entry => entry && typeof entry === "object" && typeof entry.id === "string" && Number.isFinite(entry.at) && now - entry.at < 300000);
      await this.ctx.storage.put("lootState", state);
      try { socket.send(JSON.stringify({ kind: "lootState", bucket, taken: state.taken })); } catch {}
      return;
    } else if (payload.kind === "lootTake" && socket.deserializeAttachment()?.id === payload.id) {
      const now = Date.now();
      const bucket = Math.floor(now / 300000);
      let state = await this.ctx.storage.get("lootState");
      if (!state || !Array.isArray(state.taken)) state = { taken: [] };
      state.taken = state.taken.filter(entry => entry && typeof entry === "object" && typeof entry.id === "string" && Number.isFinite(entry.at) && now - entry.at < 300000);
      const containerId = typeof payload.containerId === "string" && payload.containerId.length <= 64 ? payload.containerId : "";
      const validItem = ["coins", "spray", "burger", "sandwich", "bat", "boxinggloves", "hammer", "knife", "pogo", "lawnmower", "rifle", "kebab", "fries", "icecream", "pizza", "skippy", "apple", "glock", "bomb", "bottle", "bottle_green", "bottle_blue", "bottle_amber", "bottle_clear", "bottle_purple", "boombox"].includes(payload.item);
      const alreadyTaken = state.taken.some(entry => entry.id === containerId);
      const accepted = Boolean(containerId && validItem && payload.bucket === bucket && !alreadyTaken);
      if (accepted) {
        state.taken.push({ id: containerId, at: now });
        await this.ctx.storage.put("lootState", state);
      }
      const reply = JSON.stringify({ kind: "lootTaken", bucket, containerId, by: payload.id, accepted });
      for (const client of this.ctx.getWebSockets()) {
        try { client.send(reply); } catch {}
      }
      return;
    } else if (payload.kind === "graffitiSync" && socket.deserializeAttachment()?.id === payload.id) {
      const bucket = Math.floor(Date.now() / 1800000);
      let state = await this.ctx.storage.get("graffitiMeta");
      if (state && state.bucket !== bucket) {
        for (let i = 0; i < Math.ceil((state.count || 0) / 100); i++) await this.ctx.storage.delete("graffiti:" + state.bucket + ":" + i);
        state = null;
      }
      if (!state) {
        state = { bucket, count: 0 };
        await this.ctx.storage.put("graffitiMeta", state);
      }
      const marks = [];
      for (let i = 0; i < Math.ceil((state.count || 0) / 100); i++) {
        const chunk = await this.ctx.storage.get("graffiti:" + bucket + ":" + i);
        if (Array.isArray(chunk)) marks.push(...chunk);
      }
      try { socket.send(JSON.stringify({ kind: "graffitiState", bucket, marks })); } catch {}
      return;
    } else if (payload.kind === "player" && typeof payload.id === "string" && payload.id.length > 0 && payload.id.length <= 64) {
      const old = socket.deserializeAttachment() || {};
      if (old.id && old.id !== payload.id) return;
      if (!old.id && this.ctx.getWebSockets().some(client => client !== socket && client.deserializeAttachment()?.id === payload.id)) return;
      if (![payload.x, payload.z, payload.hp].every(Number.isFinite) || (payload.y !== undefined && !Number.isFinite(payload.y))) return;
      const nick = String(payload.nick || old.nick || "Gracz").replace(/[<>]/g, "").trim().slice(0, 20) || "Gracz";
      const premiumFiles = ["jax_spokojnama", "realistyczny_burger", "realistyczny_chase", "realistyczny_jeremiasz", "realistyczny_wiesniak", "miwosh", "piesel", "jeszyk", "chomik_precel", "gami_ber", "bandera", "kasane_teto", "kasane_lysy"];
      const basicFiles = ["jeremiasz", "burger", "chase", "wiesniak"];
      const skippyPass = typeof old.skippyPass === "boolean" ? old.skippyPass : Boolean(old.ipHash && await this.ctx.storage.get("skippyPass:" + old.ipHash));
      const requestedFile = typeof payload.file === "string" ? payload.file : "jeremiasz";
      const file = basicFiles.includes(requestedFile) || (skippyPass && premiumFiles.includes(requestedFile)) ? requestedFile : "jeremiasz";
      const heldItems = ["glock", "rifle", "bat", "boxinggloves", "sandwich", "hammer", "knife", "pogo", "lawnmower", "burger", "bomb", "spray", "fries", "icecream", "pizza", "skippy", "miwosh_toy", "bottle", "bottle_green", "bottle_blue", "bottle_amber", "bottle_clear", "bottle_purple", "boombox", "kukirin"];
      const held = typeof payload.held === "string" && heldItems.includes(payload.held) ? payload.held : "";
      const x = Math.max(-500, Math.min(500, payload.x));
      const z = Math.max(-500, Math.min(500, payload.z));
      const hp = Math.max(0, Math.min(100, payload.hp));
      const y = Number.isFinite(payload.y) ? Math.max(-10, Math.min(80, payload.y)) : (Number.isFinite(old.y) ? old.y : 0);
      const jumping = payload.jumping === true;
      const pogoJump = payload.pogoJump === true && held === "pogo" && jumping;
      const eating = payload.eating === true;
      const miwoshBounce = payload.miwoshBounce === true && held === "miwosh_toy";
      const ry = Number.isFinite(payload.ry) ? Math.atan2(Math.sin(payload.ry), Math.cos(payload.ry)) : 0;
      socket.serializeAttachment({ ...old, id: payload.id, nick, file, skippyPass, x, y, z, jumping, pogoJump, eating, miwoshBounce, hp, held, musicOn: payload.musicOn === true, lastPositionAt: Date.now(), joinedAt: old.joinedAt || Date.now() });
      if (!old.id || old.skippyPass !== skippyPass || old.file !== file) {
        try { socket.send(JSON.stringify({ kind: "passState", skippyPass, file })); } catch {}
      }
      data = JSON.stringify({ kind: "player", id: payload.id, nick, file, skippyPass, x, y, z, jumping, pogoJump, eating, miwoshBounce, hp, held, ry, musicOn: payload.musicOn === true });
    } else if (payload.kind === "planeSync") {
      const trip = Math.floor(Date.now() / 45000);
      let state = await this.ctx.storage.get("planeState");
      if (!state || state.trip !== trip) {
        state = { trip, hp: 100, downed: null };
        await this.ctx.storage.put("planeState", state);
      }
      try { socket.send(JSON.stringify({ kind: "planeState", ...state, serverNow: Date.now() })); } catch {}
      return;
    } else if (payload.kind === "chat" && typeof payload.text === "string") {
      const attachment = socket.deserializeAttachment() || {};
      if (!attachment.id) return;
      const now = Date.now();
      if (now - (attachment.lastChatAt || 0) < 450) return;
      const text = payload.text.trim().slice(0, 240);
      if (!text) return;
      socket.serializeAttachment({ ...attachment, lastChatAt: now });
      data = JSON.stringify({ kind: "chat", id: attachment.id, nick: attachment.nick || "Gracz", text });
    } else if (payload.kind === "action") {
      const attachment = socket.deserializeAttachment() || {};
      if (!attachment.id || attachment.id !== payload.id) return;
      const now = Date.now();
      const nearPlayer = (x, z, maxDistance) =>
        Number.isFinite(attachment.x) && Number.isFinite(attachment.z) &&
        Number.isFinite(x) && Number.isFinite(z) &&
        now - (attachment.lastPositionAt || 0) < 1000 &&
        Math.hypot(x - attachment.x, z - attachment.z) <= maxDistance;
      if (payload.action === "mowerTick" && [payload.x, payload.z].every(Number.isFinite)) {
        if (attachment.held !== "lawnmower" || now - (attachment.lastMowerTickAt || 0) < 100 || !nearPlayer(payload.x, payload.z, 1.5)) return;
        socket.serializeAttachment({ ...attachment, lastMowerTickAt: now });
        for (const target of this.ctx.getWebSockets()) {
          if (target === socket) continue;
          const state = target.deserializeAttachment() || {};
          if (!state.id || state.held === "lawnmower" || !Number.isFinite(state.x) || !Number.isFinite(state.z) || now - (state.lastPositionAt || 0) > 1000 || now - (state.lastMowerHitAt || 0) < 110) continue;
          const dx = state.x - payload.x, dz = state.z - payload.z, distance = Math.hypot(dx, dz);
          if (distance > 1.85) continue;
          target.serializeAttachment({ ...state, lastMowerHitAt: now });
          try { target.send(JSON.stringify({ kind: "hit", id: state.id, shooterId: attachment.id, target: state.id, damage: 4, kx: distance > .01 ? dx / distance * 1.1 : 0, kz: distance > .01 ? dz / distance * 1.1 : 0 })); } catch {}
        }
        return;
      } else if (payload.action === "drop" && typeof payload.item === "string" && typeof payload.dropId === "string" && payload.dropId.length <= 64 && ["glock", "rifle", "bat", "boxinggloves", "sandwich", "hammer", "knife", "pogo", "lawnmower", "burger", "bomb", "spray", "fries", "icecream", "pizza", "skippy", "bottle", "bottle_green", "bottle_blue", "bottle_amber", "bottle_clear", "bottle_purple", "boombox", "kukirin"].includes(payload.item) && [payload.x, payload.z, payload.vx, payload.vz].every(Number.isFinite)) {
        const speed = Math.hypot(payload.vx, payload.vz);
        const dropKey = "worldDrop:" + payload.dropId;
        if (now - (attachment.lastDropAt || 0) < 65 || !nearPlayer(payload.x, payload.z, 3.8) || speed > 5.5 || await this.ctx.storage.get(dropKey)) return;
        await this.ctx.storage.put(dropKey, { item: payload.item, x: payload.x, z: payload.z, createdAt: now });
        socket.serializeAttachment({ ...attachment, lastDropAt: now, ...(payload.item === "boombox" ? { musicOn: false } : {}) });
        data = JSON.stringify({ kind: "action", action: "drop", id: attachment.id, dropId: payload.dropId, item: payload.item, x: payload.x, z: payload.z, vx: payload.vx, vz: payload.vz });
      } else if (payload.action === "pickup" && typeof payload.dropId === "string" && payload.dropId.length <= 64) {
        const dropKey = "worldDrop:" + payload.dropId;
        const drop = await this.ctx.storage.get(dropKey);
        if (!drop || now - drop.createdAt > 1800000 || !nearPlayer(drop.x, drop.z, 3.1)) return;
        await this.ctx.storage.delete(dropKey);
        data = JSON.stringify({ kind: "action", action: "pickup", id: attachment.id, by: attachment.id, dropId: payload.dropId, item: drop.item });
      } else if ((payload.action === "shot" || payload.action === "rifleShot") && [payload.x, payload.z, payload.dx, payload.dz].every(Number.isFinite)) {
        const directionLength = Math.hypot(payload.dx, payload.dz), rifle = payload.action === "rifleShot";
        const lastAt = rifle ? attachment.lastRifleShotAt : attachment.lastShotAt;
        if (now - (lastAt || 0) < (rifle ? 100 : 300) || !nearPlayer(payload.x, payload.z, 3) || directionLength < .02 || directionLength > 1.01) return;
        socket.serializeAttachment({ ...attachment, ...(rifle ? { lastRifleShotAt: now } : { lastShotAt: now }) });
        data = JSON.stringify({ kind: "action", action: payload.action, id: attachment.id, x: payload.x, z: payload.z, dx: payload.dx, dz: payload.dz });
      } else if (payload.action === "bomb" && typeof payload.bombId === "string" && payload.bombId.length <= 64 && [payload.x, payload.z].every(Number.isFinite)) {
        if (now - (attachment.lastBombAt || 0) < 500 || !nearPlayer(payload.x, payload.z, 3) || await this.ctx.storage.get("pendingBomb:" + payload.bombId)) return;
        await this.ctx.storage.put("pendingBomb:" + payload.bombId, { owner: attachment.id, x: payload.x, z: payload.z, createdAt: now });
        socket.serializeAttachment({ ...attachment, lastBombAt: now });
        data = JSON.stringify({ kind: "action", action: "bomb", id: attachment.id, bombId: payload.bombId, x: payload.x, z: payload.z });
      } else if (payload.action === "spray" && [payload.x, payload.y, payload.z, payload.nx, payload.ny, payload.nz].every(Number.isFinite) && Number.isInteger(payload.color) && payload.color >= 1 && payload.color <= 10 && Number.isInteger(payload.size ?? 1) && (payload.size ?? 1) >= 1 && (payload.size ?? 1) <= 9) {
        if (now - (attachment.lastSprayAt || 0) < 18 || !nearPlayer(payload.x, payload.z, 19.5)) return;
        let wallId = null;
        if (payload.wallId !== undefined && payload.wallId !== null) {
          if (typeof payload.wallId !== "string" || payload.wallId.length > 64) return;
          const wall = await this.ctx.storage.get("worldWall:" + payload.wallId);
          if (!wall || !nearPlayer(wall.x, wall.z, 6.2)) return;
          const dx = payload.x - wall.x, dz = payload.z - wall.z;
          const c = Math.cos(wall.yaw || 0), sn = Math.sin(wall.yaw || 0);
          const localX = dx * c - dz * sn, localZ = dx * sn + dz * c;
          if (Math.abs(localX) > 2.08 || Math.abs(localZ) > 0.42 || payload.y < wall.y - 1.6 || payload.y > wall.y + 1.6) return;
          wallId = wall.id;
        }
        socket.serializeAttachment({ ...attachment, lastSprayAt: now });
        const bucket = Math.floor(now / 1800000);
        let graffitiMeta = await this.ctx.storage.get("graffitiMeta");
        if (graffitiMeta && graffitiMeta.bucket !== bucket) {
          for (let i = 0; i < Math.ceil((graffitiMeta.count || 0) / 100); i++) await this.ctx.storage.delete("graffiti:" + graffitiMeta.bucket + ":" + i);
          graffitiMeta = null;
        }
        if (!graffitiMeta) graffitiMeta = { bucket, count: 0 };
        {
          const chunkIndex = Math.floor(graffitiMeta.count / 100);
          const chunkKey = "graffiti:" + bucket + ":" + chunkIndex;
          const chunk = await this.ctx.storage.get(chunkKey) || [];
          chunk.push([payload.x, payload.y, payload.z, payload.nx, payload.ny, payload.nz, payload.color, payload.size ?? 1, wallId]);
          await this.ctx.storage.put(chunkKey, chunk);
          graffitiMeta.count++;
          await this.ctx.storage.put("graffitiMeta", graffitiMeta);
        }
        data = JSON.stringify({ kind: "action", action: "spray", id: attachment.id, x: payload.x, y: payload.y, z: payload.z, nx: payload.nx, ny: payload.ny, nz: payload.nz, color: payload.color, size: payload.size ?? 1, wallId });
      } else if (payload.action === "footballKick" && [payload.x, payload.z, payload.vx, payload.vz].every(Number.isFinite)) {
        if (now - (attachment.lastKickAt || 0) < 250 || !nearPlayer(payload.x, payload.z, 3.5) || Math.hypot(payload.vx, payload.vz) > 11) return;
        const state = { x: payload.x, z: payload.z, vx: payload.vx, vz: payload.vz, at: now, owner: attachment.id };
        await this.ctx.storage.put("footballState", state);
        socket.serializeAttachment({ ...attachment, lastKickAt: now });
        data = JSON.stringify({ kind: "action", action: "footballKick", id: attachment.id, x: payload.x, z: payload.z, vx: payload.vx, vz: payload.vz, at: now });
      } else if (payload.action === "footballUpdate" && [payload.x, payload.z, payload.vx, payload.vz].every(Number.isFinite)) {
        const state = await this.ctx.storage.get("footballState");
        if (!state || state.owner !== attachment.id || now - (attachment.lastFootballUpdateAt || 0) < 450 || Math.hypot(payload.vx, payload.vz) > 11 || Math.abs(payload.x) > 200 || Math.abs(payload.z) > 200) return;
        const next = { x: payload.x, z: payload.z, vx: payload.vx, vz: payload.vz, at: now, owner: attachment.id };
        await this.ctx.storage.put("footballState", next);
        socket.serializeAttachment({ ...attachment, lastFootballUpdateAt: now });
        data = JSON.stringify({ kind: "action", action: "footballUpdate", id: attachment.id, owner: attachment.id, ...next });
      } else if (payload.action === "footballReset" && [payload.x, payload.z].every(Number.isFinite)) {
        if (now - (attachment.lastFootballResetAt || 0) < 350 || Math.abs(payload.x) > 200 || Math.abs(payload.z) > 200) return;
        const state = { x: payload.x, z: payload.z, vx: 0, vz: 0, at: now, owner: null };
        await this.ctx.storage.put("footballState", state);
        socket.serializeAttachment({ ...attachment, lastFootballResetAt: now });
        data = JSON.stringify({ kind: "action", action: "footballReset", id: attachment.id, ...state });
      } else if (payload.action === "melee" && ["bat", "boxinggloves", "knife"].includes(payload.weapon) && [payload.x, payload.z, payload.dx, payload.dz].every(Number.isFinite)) {
        const directionLength = Math.hypot(payload.dx, payload.dz);
        if (now - (attachment.lastMeleeAt || 0) < 300 || !nearPlayer(payload.x, payload.z, 3) || directionLength < .02 || directionLength > 1.01) return;
        socket.serializeAttachment({ ...attachment, lastMeleeAt: now });
        data = JSON.stringify({ kind: "action", action: "meleeFx", id: attachment.id, weapon: payload.weapon });
      } else if (payload.action === "buildWall" && typeof payload.wallId === "string" && payload.wallId.length <= 64 && ["plain", "window", "door", "stairs", "floor", "ceiling"].includes(payload.type) && [payload.x, payload.y, payload.z, payload.yaw].every(Number.isFinite)) {
        if (now - (attachment.lastWallBuildAt || 0) < 5000 || !nearPlayer(payload.x, payload.z, 5.2) || Math.abs(payload.y) > 100) return;
        const wallKey = "worldWall:" + payload.wallId;
        if (await this.ctx.storage.get(wallKey)) return;
        const wall = { id: payload.wallId, type: payload.type, x: payload.x, y: payload.y, z: payload.z, yaw: Math.atan2(Math.sin(payload.yaw), Math.cos(payload.yaw)), hp: 100, owner: attachment.id, createdAt: now };
        await this.ctx.storage.put(wallKey, wall);
        socket.serializeAttachment({ ...attachment, lastWallBuildAt: now });
        data = JSON.stringify({ kind: "action", action: "buildWall", ...wall });
      } else if (payload.action === "wallDamage" && typeof payload.wallId === "string" && ["bat", "glock", "rifle", "boxinggloves", "knife"].includes(payload.weapon)) {
        if (now - (attachment.lastWallHitAt || 0) < 90) return;
        const wallKey = "worldWall:" + payload.wallId, wall = await this.ctx.storage.get(wallKey);
        if (!wall || !nearPlayer(wall.x, wall.z, 6.2)) return;
        const damage = { bat: 20, glock: 20, rifle: 8, boxinggloves: 10, knife: 15 }[payload.weapon];
        wall.hp = Math.max(0, (Number(wall.hp) || 100) - damage);
        let removedGraffiti = 0;
        if (wall.hp <= 0) {
          await this.ctx.storage.delete(wallKey);
          removedGraffiti = await this.removeWallGraffiti(wall.id, Math.floor(now / 1800000));
        } else await this.ctx.storage.put(wallKey, wall);
        socket.serializeAttachment({ ...attachment, lastWallHitAt: now });
        data = JSON.stringify({ kind: "action", action: "wallDamage", wallId: wall.id, hp: wall.hp, damage, destroyed: wall.hp <= 0, removedGraffiti });
      } else if (payload.action === "bombWalls" && typeof payload.bombId === "string" && payload.bombId.length <= 64) {
        const bombKey = "pendingBomb:" + payload.bombId, bomb = await this.ctx.storage.get(bombKey);
        if (!bomb || bomb.owner !== attachment.id || now - bomb.createdAt < 1500 || now - bomb.createdAt > 15000 || await this.ctx.storage.get("mapBlast:" + payload.bombId)) return;
        await this.ctx.storage.delete(bombKey);
        const blast = { id: payload.bombId, x: bomb.x, z: bomb.z, createdAt: now };
        await this.ctx.storage.put("mapBlast:" + payload.bombId, blast);
        const storedWalls = await this.ctx.storage.list({ prefix: "worldWall:" }), updates = [];
        for (const [key, wall] of storedWalls) {
          if (!wall || Math.hypot(wall.x - bomb.x, wall.z - bomb.z) >= 5.5) continue;
          wall.hp = Math.max(0, (Number(wall.hp) || 100) - 80);
          let removedGraffiti = 0;
          if (wall.hp <= 0) {
            await this.ctx.storage.delete(key);
            removedGraffiti = await this.removeWallGraffiti(wall.id, Math.floor(now / 1800000));
          } else await this.ctx.storage.put(key, wall);
          updates.push({ wallId: wall.id, hp: wall.hp, damage: 80, destroyed: wall.hp <= 0, removedGraffiti });
        }
        data = JSON.stringify({ kind: "action", action: "bombWalls", bombId: payload.bombId, x: bomb.x, z: bomb.z, updates });
      } else return;
    } else if (payload.kind === "plane" && payload.action === "damage") {
      const attachment = socket.deserializeAttachment() || {};
      const now = Date.now(), trip = Math.floor(now / 45000);
      const expectedDamage = attachment.held === "rifle" ? 7 : attachment.held === "glock" ? 20 : 0;
      const cooldown = attachment.held === "rifle" ? 90 : 320;
      if (!attachment.id || payload.trip !== trip || !expectedDamage || payload.damage !== expectedDamage ||
          now - (attachment.lastPositionAt || 0) > 1000 || now - (attachment.lastPlaneHitAt || 0) < cooldown ||
          ![payload.x, payload.y, payload.z, payload.ix, payload.iz].every(Number.isFinite) ||
          payload.y < 20 || payload.y > 50 ||
          Math.abs(payload.x) > 2000 || Math.abs(payload.z) > 2000 ||
          Math.abs(payload.ix) > 2000 || Math.abs(payload.iz) > 2000 ||
          Math.hypot(payload.x - (attachment.x || 0), payload.z - (attachment.z || 0)) > 350) return;
      let state = await this.ctx.storage.get("planeState");
      if (!state || state.trip !== trip) state = { trip, hp: 100, downed: null };
      if (state.downed || state.hp <= 0) return;
      const hp = Math.max(0, state.hp - expectedDamage);
      const downed = hp === 0 ? {
        trip,
        x: Math.round(payload.x * 10) / 10,
        y: Math.round(payload.y * 10) / 10,
        z: Math.round(payload.z * 10) / 10,
        ix: Math.round(payload.ix * 10) / 10,
        iz: Math.round(payload.iz * 10) / 10,
        at: now
      } : null;
      state = { trip, hp, downed };
      await this.ctx.storage.put("planeState", state);
      socket.serializeAttachment({ ...attachment, lastPlaneHitAt: now });
      data = JSON.stringify({ kind: "planeState", ...state, serverNow: now });
    } else if (payload.kind === "hit" && socket.deserializeAttachment()?.id === payload.id && payload.target === payload.id && typeof payload.shooterId === "string" && payload.shooterId !== payload.id) {
      const shooter = this.ctx.getWebSockets().find(client => client !== socket && client.deserializeAttachment()?.id === payload.shooterId);
      const shooterState = shooter?.deserializeAttachment() || {};
      const victim = socket.deserializeAttachment() || {};
      const now = Date.now();
      const damage = Math.min(20, Math.max(0, Number(payload.damage) || 0));
      if (!shooter || now - (shooterState.lastShotAt || 0) > 900 || now - (victim.lastHitAt || 0) < 120 || damage <= 0) return;
      socket.serializeAttachment({ ...victim, lastHitAt: now });
      data = JSON.stringify({ kind: "hit", id: payload.id, shooterId: payload.shooterId, target: payload.target, damage });
      try { socket.send(data); } catch {}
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
    // Server-authoritative arcade hit test against each target's latest X/Z position.
    if (payload.kind === "action" && (payload.action === "shot" || payload.action === "rifleShot" || payload.action === "melee")) {
      const length = Math.hypot(payload.dx, payload.dz);
      if (length > .02) {
        const dirX = payload.dx / length, dirZ = payload.dz / length, now = Date.now();
        const melee = payload.action === "melee";
        const range = melee ? ({ bat: 3.35, boxinggloves: 2.85, knife: 2.5 }[payload.weapon] || 2.5) : 28;
        const sideLimit = melee ? 1.25 : .9;
        const damage = melee ? ({ bat: 25, boxinggloves: 40, knife: 20 }[payload.weapon] || 20) : (payload.action === "rifleShot" ? 10 : 20);
        const push = melee ? ({ bat: 9, boxinggloves: 16, knife: 6 }[payload.weapon] || 6) : 0;
        for (const target of this.ctx.getWebSockets()) {
          if (target === socket) continue;
          const state = target.deserializeAttachment() || {};
          if (!state.id || !Number.isFinite(state.x) || !Number.isFinite(state.z) || now - (state.lastPositionAt || 0) > 1000 || now - (state.lastHitAt || 0) < (melee ? 240 : 120)) continue;
          const rx = state.x - payload.x, rz = state.z - payload.z;
          const along = rx * dirX + rz * dirZ;
          const side = Math.abs(rx * dirZ - rz * dirX);
          if (along > (melee ? -.15 : .45) && along < range && side < sideLimit) {
            target.serializeAttachment({ ...state, lastHitAt: now });
            try { target.send(JSON.stringify({ kind: "hit", id: state.id, shooterId: payload.id, target: state.id, damage, kx: dirX * push, kz: dirZ * push })); } catch {}
          }
        }
      }
    }
  }

  async webSocketClose(socket) {
    const id = socket.deserializeAttachment()?.id;
    if (!id) return;
    const state = await this.ctx.storage.get("scooterState");
    if (state && Array.isArray(state.items)) {
      const released = state.items.filter(scooter => scooter.rider === id);
      if (released.length) {
        for (const scooter of released) scooter.rider = null;
        await this.ctx.storage.put("scooterState", state);
        for (const scooter of released) {
          const update = JSON.stringify({ kind: "scooterUpdate", scooter });
          for (const client of this.ctx.getWebSockets()) { try { client.send(update); } catch {} }
        }
      }
    }
    const data = JSON.stringify({ kind: "leave", id });
    for (const client of this.ctx.getWebSockets()) { try { client.send(data); } catch {} }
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


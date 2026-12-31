export async function onRequest({ request, env }) {
  const id = env.GAME_ROOM.idFromName("spokojnama-global-world");
  const headers = new Headers(request.headers);
  const clientIp = request.headers.get("CF-Connecting-IP");
  if (clientIp) headers.set("X-Game-Client-IP", clientIp);
  return env.GAME_ROOM.get(id).fetch(new Request(request, { headers }));
}

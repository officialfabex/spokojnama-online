export async function onRequest({ request, env }) {
  const id = env.GAME_ROOM.idFromName("spokojnama-global-world");
  return env.GAME_ROOM.get(id).fetch(request);
}


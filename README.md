# Spokojnama Online

Prosty prototyp 3D na płaskiej baseplate. Ruch WASD, HP, monety i jeden wspólny serwer WebSocket oparty o Cloudflare Durable Objects.

## Cloudflare

Pages obsługuje stronę i `functions/api/online.js`. Globalny serwer Durable Object jest osobnym Workerem w `server/` (`spokojnama-global`). Wdróż ten Worker z katalogu `server`, a potem w Pages dodaj Durable Object binding `GAME_ROOM` do klasy `GlobalRoom` z Workera `spokojnama-global` i uruchom ponowne wdrożenie.


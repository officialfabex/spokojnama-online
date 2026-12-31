# Spokojnama Online

Przeglądarkowa gra 3D z ruchem WASD, wspólnym światem, czatem, ekwipunkiem, przedmiotami, monetami i serwerem WebSocket opartym o Cloudflare Durable Objects.

## Cloudflare

Pages obsługuje stronę i `functions/api/online.js`. Globalny serwer Durable Object jest osobnym Workerem w `server/` (`spokojnama-global`). Wdróż ten Worker z katalogu `server`, a potem w Pages dodaj Durable Object binding `GAME_ROOM` do klasy `GlobalRoom` z Workera `spokojnama-global` i uruchom ponowne wdrożenie.



## Panel administratora

Panel jest dostępny pod adresem `/#admin`. API jest chronione sekretem `ADMIN_TOKEN` przechowywanym wyłącznie po stronie Workera Durable Objects — nie wpisuj go do plików strony ani repozytorium.

1. W terminalu przejdź do katalogu `server`.
2. Ustaw długi, losowy token poleceniem `npx wrangler secret put ADMIN_TOKEN`.
3. Ustaw osobny, stabilny klucz do skrótów IP poleceniem `npx wrangler secret put IP_HASH_SECRET` (nie zmieniaj go, jeśli chcesz zachować istniejące bany).
4. Wdróż Worker poleceniem `npx wrangler deploy`.
5. Otwórz `https://spokojnama-online.pages.dev/#admin` i zaloguj się tym tokenem.

Panel pokazuje nicki i identyfikatory graczy, umożliwia wyrzucenie gracza, ban IP, unban oraz zatrzymanie i ponowne uruchomienie serwera. Adresy IP są przechowywane jako HMAC-SHA-256 z osobnym sekretem IP_HASH_SECRET; panel nigdy nie wyświetla surowych adresów. Ban IP obejmuje połączenia z tego samego publicznego adresu IP.

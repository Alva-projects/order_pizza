# 46elks AI-assistent-demo

En pizzeria-meny på webben + en AI som svarar i telefon och tar emot beställningar via 46elks realtids-röst-API (WebSocket) och OpenAI Realtime API.

## Kom igång

```bash
npm install
cp .env.example .env   # fyll i OPENAI_API_KEY och PIZZERIA_PHONE
npm start               # menysidan, http://localhost:3000
npm run start:voice     # röst-bryggan, lyssnar på WS_PORT (default 8095)
```

Röst-bryggan måste vara nåbar från internet eftersom 46elks kopplar upp en utgående WebSocket-anslutning till den (t.ex. via en publik server, eller en TCP-tunnel som ngrok vid lokal utveckling).

## Konfigurera numret hos 46elks

46elks realtids-röst-API kräver två nummer:

1. Ditt vanliga telefonnummer (det som visas på sidan) ska ha `voice_start` satt till:
   ```json
   {"connect": "DITT-WEBSOCKET-NUMMER"}
   ```
2. Ett andra "websocket-nummer" vars `voice_start` pekar direkt på din servers adress:
   ```
   ws://din-server-ip:8095
   ```

Båda ställs in i 46elks kontrollpanel eller via `POST https://api.46elks.com/a1/numbers/{id}`.

## Hur det fungerar

- `server.js` — Express-app som visar menyn (`menu.js`) och telefonnumret på `public/index.html`, samt en adminsida (`public/admin.html`, användare `admin` / lösenord `admin123`) som listar inkomna ordrar.
- `voice-server.js` — tar emot samtalet från 46elks över WebSocket, kopplar upp en egen WebSocket mot OpenAI Realtime API, och strömmar ljud i båda riktningarna. Menyn skickas med som instruktion till AI:n så den känner till rätter och priser.
- AI:n har tillgång till funktionen `skapa_order` som den anropar när kunden valt pizza/pizzor och gett en adress. Det anropet skickas vidare som `POST /api/orders` till `server.js` (styrt av `APP_URL` i `.env`) och dyker sedan upp på adminsidan.
- Om den som ringer börjar prata medan AI:n svarar skickas `interrupt` till 46elks och `response.cancel` till OpenAI, så AI:n tystnar direkt.

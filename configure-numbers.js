import 'dotenv/config';

const { ELKS_API_USERNAME, ELKS_API_PASSWORD } = process.env;

if (!ELKS_API_USERNAME || !ELKS_API_PASSWORD) {
  console.error('Missing ELKS_API_USERNAME/ELKS_API_PASSWORD in .env');
  process.exit(1);
}

const MAIN_NUMBER = '+46766862192';
const WEBSOCKET_NUMBER = '+4600700363';
const VOICE_SERVER_URL = 'wss://pizza-voice-server.onrender.com';

const auth = 'Basic ' + Buffer.from(`${ELKS_API_USERNAME}:${ELKS_API_PASSWORD}`).toString('base64');

async function findNumberId(number) {
  const res = await fetch('https://api.46elks.com/a1/numbers', {
    headers: { Authorization: auth },
  });
  if (!res.ok) throw new Error(`Failed to list numbers: ${await res.text()}`);
  const body = await res.json();
  const numbers = Array.isArray(body) ? body : body.data;
  const match = numbers.find((n) => n.number === number || n.number === number.replace('+', ''));
  if (!match) throw new Error(`Number ${number} not found among: ${numbers.map((n) => n.number).join(', ')}`);
  return match.id;
}

async function setVoiceStart(id, voiceStart) {
  const res = await fetch(`https://api.46elks.com/a1/numbers/${id}`, {
    method: 'POST',
    headers: {
      Authorization: auth,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ voice_start: voiceStart }),
  });
  if (!res.ok) throw new Error(`Failed to update ${id}: ${await res.text()}`);
  console.log(`Updated ${id} -> ${voiceStart}`);
}

const mainId = await findNumberId(MAIN_NUMBER);
const wsId = await findNumberId(WEBSOCKET_NUMBER);

await setVoiceStart(mainId, JSON.stringify({ connect: WEBSOCKET_NUMBER }));
await setVoiceStart(wsId, VOICE_SERVER_URL);

console.log('Done');

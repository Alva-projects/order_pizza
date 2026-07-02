import 'dotenv/config';
import http from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import { on, once } from 'node:events';
import { MENU } from './menu.js';

const { OPENAI_API_KEY, PORT, WS_PORT = 8095, APP_URL = 'http://localhost:3000' } = process.env;
const LISTEN_PORT = PORT || WS_PORT;

if (!OPENAI_API_KEY) {
  console.error('Missing OPENAI_API_KEY in .env');
  process.exit(1);
}

const OPENAI_REALTIME_URL = 'wss://api.openai.com/v1/realtime?model=gpt-4o-realtime-preview';
const AUDIO_FORMAT = 'pcm_24000';

const menuText = MENU.map((p) => `${p.name} (${p.price} kr) – ${p.desc}`).join('\n');
const INSTRUCTIONS = `Du är en AI-assistent som svarar i telefon åt en pizzeria. Ta emot beställningar utifrån denna meny:

${menuText}

Var vänlig och kortfattad. När kunden har valt pizza/pizzor och gett en leveransadress, anropa funktionen skapa_order. Svara på svenska.`;

const ORDER_TOOL = {
  type: 'function',
  name: 'skapa_order',
  description: 'Skapa en pizzaorder när kunden har bestämt vilka pizzor de vill beställa och gett en leveransadress.',
  parameters: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: { type: 'string', enum: MENU.map((p) => p.name) },
        description: 'Beställda pizzor',
      },
      address: { type: 'string', description: 'Leveransadress' },
    },
    required: ['items', 'address'],
  },
};

async function createOrder(phone, args) {
  const res = await fetch(`${APP_URL}/api/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, items: args.items, address: args.address }),
  });
  if (!res.ok) console.error('Failed to save order:', await res.text());
}

async function connectToOpenAI() {
  const openaiSocket = new WebSocket(OPENAI_REALTIME_URL, {
    headers: {
      Authorization: `Bearer ${OPENAI_API_KEY}`,
      'OpenAI-Beta': 'realtime=v1',
    },
  });
  await once(openaiSocket, 'open');

  openaiSocket.send(JSON.stringify({
    type: 'session.update',
    session: {
      instructions: INSTRUCTIONS,
      input_audio_format: 'pcm16',
      output_audio_format: 'pcm16',
      voice: 'alloy',
      turn_detection: { type: 'server_vad' },
      tools: [ORDER_TOOL],
      tool_choice: 'auto',
    },
  }));

  return openaiSocket;
}

// One call = one 46elks websocket paired with one OpenAI Realtime websocket.
// Audio is relayed in both directions until 46elks sends "bye".
async function handleCall(elksSocket) {
  const controller = new AbortController();
  elksSocket.once('close', () => controller.abort());

  const [helloRaw] = await once(elksSocket, 'message');
  const hello = JSON.parse(helloRaw.toString());
  console.log(`Received ${hello.to} <- ${hello.from} (${hello.callid})`);

  elksSocket.send(JSON.stringify({ t: 'listening', format: AUDIO_FORMAT }));
  elksSocket.send(JSON.stringify({ t: 'sending', format: AUDIO_FORMAT }));

  const openaiSocket = await connectToOpenAI();
  openaiSocket.once('close', () => controller.abort());

  let aiIsSpeaking = false;

  async function relayCallerAudio() {
    for await (const [raw] of on(elksSocket, 'message', { signal: controller.signal })) {
      const msg = JSON.parse(raw.toString());

      if (msg.t === 'audio') {
        openaiSocket.send(JSON.stringify({ type: 'input_audio_buffer.append', audio: msg.data }));
      }

      if (msg.t === 'bye') {
        console.log('Call ended:', msg.message);
        break;
      }
    }
  }

  async function relayAiAudio() {
    for await (const [raw] of on(openaiSocket, 'message', { signal: controller.signal })) {
      const event = JSON.parse(raw.toString());

      if (event.type === 'response.audio.delta') {
        aiIsSpeaking = true;
        elksSocket.send(JSON.stringify({ t: 'audio', data: event.delta }));
      }

      if (event.type === 'response.audio.done') {
        aiIsSpeaking = false;
      }

      if (event.type === 'input_audio_buffer.speech_started' && aiIsSpeaking) {
        elksSocket.send(JSON.stringify({ t: 'interrupt' }));
        elksSocket.send(JSON.stringify({ t: 'sending', format: AUDIO_FORMAT }));
        openaiSocket.send(JSON.stringify({ type: 'response.cancel' }));
        aiIsSpeaking = false;
      }

      if (event.type === 'response.function_call_arguments.done' && event.name === 'skapa_order') {
        const args = JSON.parse(event.arguments);
        await createOrder(hello.from, args);
        openaiSocket.send(JSON.stringify({
          type: 'conversation.item.create',
          item: {
            type: 'function_call_output',
            call_id: event.call_id,
            output: JSON.stringify({ ok: true }),
          },
        }));
        openaiSocket.send(JSON.stringify({ type: 'response.create' }));
      }
    }
  }

  try {
    await Promise.race([relayCallerAudio(), relayAiAudio()]);
  } catch (err) {
    if (err.name !== 'AbortError') throw err;
  } finally {
    controller.abort();
    openaiSocket.close();
  }
}

// Plain HTTP requests get a 200 (46elks appears to probe the voice_start URL
// over HTTP before opening the websocket connection for the actual call).
const server = http.createServer((req, res) => {
  res.writeHead(200);
  res.end();
});
const wss = new WebSocketServer({ server });
server.listen(LISTEN_PORT);
console.log(`Voice bridge listening on ws://0.0.0.0:${LISTEN_PORT}`);

wss.on('connection', (elksSocket) => {
  handleCall(elksSocket).catch((err) => console.error('Call error:', err));
});

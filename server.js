import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import { MENU } from './menu.js';

const { PIZZERIA_PHONE, PORT = 3000 } = process.env;

const ADMIN_USERNAME = 'admin';
const ADMIN_PASSWORD = 'admin123';
const orders = [];
const adminTokens = new Set();

const app = express();
app.use(express.json());
app.use(express.static('public'));

app.get('/menu', (req, res) => res.json(MENU));
app.get('/config', (req, res) => res.json({ phone: PIZZERIA_PHONE }));

app.post('/admin/login', (req, res) => {
  const { username, password } = req.body;
  if (username !== ADMIN_USERNAME || password !== ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'fel användarnamn eller lösenord' });
  }
  const token = crypto.randomUUID();
  adminTokens.add(token);
  res.json({ ok: true, token });
});

function requireAdmin(req, res, next) {
  const token = req.get('X-Admin-Token');
  if (!token || !adminTokens.has(token)) {
    return res.status(401).json({ error: 'not authenticated' });
  }
  next();
}

app.get('/api/orders', requireAdmin, (req, res) => res.json(orders));

// Called by voice-server.js when the AI assistant has gathered a complete order.
app.post('/api/orders', (req, res) => {
  const { phone, items, address } = req.body;
  if (!phone || !items?.length || !address) {
    return res.status(400).json({ error: 'phone, items and address required' });
  }

  const total = items.reduce((sum, name) => {
    const item = MENU.find((m) => m.name.toLowerCase() === String(name).toLowerCase());
    return sum + (item?.price ?? 0);
  }, 0);

  const order = { id: crypto.randomUUID(), phone, items, address, total, createdAt: new Date().toISOString() };
  orders.push(order);
  console.log('New order:', order);
  res.json({ ok: true, order });
});

app.listen(PORT, () => console.log(`Menu page on http://localhost:${PORT}`));

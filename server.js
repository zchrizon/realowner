const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const nodemailer = require('nodemailer');
const { v4: uuidv4 } = require('uuid');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-change-me';

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const dataDir = path.join(__dirname, 'data');
const usersFile = path.join(dataDir, 'users.json');
const itemsFile = path.join(dataDir, 'items.json');
const paymentsFile = path.join(dataDir, 'payments.json');
const verificationsFile = path.join(dataDir, 'verifications.json');

function ensureDataFiles() {
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  for (const f of [usersFile, itemsFile, paymentsFile, verificationsFile]) {
    if (!fs.existsSync(f)) fs.writeFileSync(f, '[]', 'utf-8');
  }
}

function loadJSON(file) {
  try {
    const txt = fs.readFileSync(file, 'utf-8');
    return JSON.parse(txt || '[]');
  } catch (e) {
    return [];
  }
}

function saveJSON(file, data) {
  fs.writeFileSync(file, JSON.stringify(data, null, 2));
}

ensureDataFiles();

const PRICES = {
  register: { car: 2, phone: 1, other: 1 },
  verify: { car: 2, phone: 1, other: 1 }
};

async function getMailer() {
  const testAccount = await nodemailer.createTestAccount();
  const transporter = nodemailer.createTransport({
    host: testAccount.smtp.host,
    port: testAccount.smtp.port,
    secure: testAccount.smtp.secure,
    auth: { user: testAccount.user, pass: testAccount.pass }
  });
  return transporter;
}

function authMiddleware(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Missing token' });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    req.user = payload;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid token' });
  }
}

app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/auth/register', async (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'Missing fields' });
  const users = loadJSON(usersFile);
  if (users.find(u => u.email.toLowerCase() === email.toLowerCase())) {
    return res.status(409).json({ error: 'Email already registered' });
  }
  const hashed = await bcrypt.hash(password, 10);
  const user = { id: uuidv4(), name, email, password: hashed, createdAt: new Date().toISOString() };
  users.push(user);
  saveJSON(usersFile, users);
  const token = jwt.sign({ id: user.id, email: user.email, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  const users = loadJSON(usersFile);
  const user = users.find(u => u.email.toLowerCase() === (email || '').toLowerCase());
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });
  const ok = await bcrypt.compare(password || '', user.password);
  if (!ok) return res.status(401).json({ error: 'Invalid credentials' });
  const token = jwt.sign({ id: user.id, email: user.email, name: user.name }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: { id: user.id, name: user.name, email: user.email } });
});

app.post('/api/items/register', authMiddleware, async (req, res) => {
  const { type, serialNumber, title, description, paymentMethod } = req.body;
  const validType = ['car', 'phone', 'other'].includes((type || '').toLowerCase()) ? type.toLowerCase() : null;
  if (!validType || !serialNumber) return res.status(400).json({ error: 'Invalid type or missing serial number' });
  const price = PRICES.register[validType];
  const items = loadJSON(itemsFile);
  const exists = items.find(i => i.type === validType && i.serialNumber.toLowerCase() === serialNumber.toLowerCase());
  if (exists) return res.status(409).json({ error: 'Item already registered' });

  const payments = loadJSON(paymentsFile);
  const payment = {
    id: uuidv4(),
    kind: 'register',
    amountUSD: price,
    method: paymentMethod || 'bank_transfer',
    status: paymentMethod === 'card' ? 'succeeded' : 'pending',
    userId: req.user.id,
    createdAt: new Date().toISOString()
  };
  payments.push(payment);
  saveJSON(paymentsFile, payments);

  if (payment.status !== 'succeeded') {
    return res.json({ ok: true, paymentStatus: payment.status, message: 'Awaiting bank transfer confirmation', price });
  }

  const item = {
    id: uuidv4(),
    ownerId: req.user.id,
    type: validType,
    serialNumber,
    title: title || '',
    description: description || '',
    createdAt: new Date().toISOString()
  };
  items.push(item);
  saveJSON(itemsFile, items);
  res.json({ ok: true, item, price });
});

app.post('/api/verify', async (req, res) => {
  const { type, serialNumber, email, paymentMethod } = req.body;
  const validType = ['car', 'phone', 'other'].includes((type || '').toLowerCase()) ? type.toLowerCase() : null;
  if (!validType || !serialNumber || !email) return res.status(400).json({ error: 'Missing fields' });
  const price = PRICES.verify[validType];
  const payments = loadJSON(paymentsFile);
  const payment = {
    id: uuidv4(),
    kind: 'verify',
    amountUSD: price,
    method: paymentMethod || 'bank_transfer',
    status: paymentMethod === 'card' ? 'succeeded' : 'pending',
    createdAt: new Date().toISOString()
  };
  payments.push(payment);
  saveJSON(paymentsFile, payments);

  if (payment.status !== 'succeeded') {
    return res.json({ ok: true, paymentStatus: payment.status, message: 'Awaiting bank transfer confirmation', price });
  }

  const items = loadJSON(itemsFile);
  const users = loadJSON(usersFile);
  const item = items.find(i => i.type === validType && i.serialNumber.toLowerCase() === serialNumber.toLowerCase());

  const transporter = await getMailer();
  let mailInfo;
  if (item) {
    const owner = users.find(u => u.id === item.ownerId);
    mailInfo = await transporter.sendMail({
      from: 'no-reply@realowner.test',
      to: email,
      subject: 'RealOwner Verification Result',
      text: `Item found.\nType: ${item.type}\nSerial: ${item.serialNumber}\nOwner name: ${owner?.name || 'N/A'}\nOwner email: ${owner?.email || 'N/A'}`
    });
  } else {
    mailInfo = await transporter.sendMail({
      from: 'no-reply@realowner.test',
      to: email,
      subject: 'RealOwner Verification Result',
      text: 'No record found for the provided item information.'
    });
  }

  const previewUrl = nodemailer.getTestMessageUrl(mailInfo);
  const verifications = loadJSON(verificationsFile);
  verifications.push({ id: uuidv4(), type: validType, serialNumber, email, result: !!item, createdAt: new Date().toISOString() });
  saveJSON(verificationsFile, verifications);
  res.json({ ok: true, price, emailPreviewUrl: previewUrl, result: !!item });
});

app.post('/api/contact', async (req, res) => {
  const { name, email, subject, message } = req.body;
  if (!name || !email || !message) return res.status(400).json({ error: 'Missing fields' });
  const transporter = await getMailer();
  const mailInfo = await transporter.sendMail({
    from: 'website@realowner.test',
    to: 'support@realowner.test',
    subject: subject || 'Contact from RealOwner',
    text: `From: ${name} <${email}>\n\n${message}`
  });
  const previewUrl = nodemailer.getTestMessageUrl(mailInfo);
  res.json({ ok: true, emailPreviewUrl: previewUrl });
});

app.listen(PORT, () => {
  console.log(`RealOwner server running on http://localhost:${PORT}`);
});
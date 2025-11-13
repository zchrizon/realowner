const tabs = document.querySelectorAll('.tabs button');
const sections = document.querySelectorAll('.tab');
tabs.forEach(btn => {
  btn.addEventListener('click', () => {
    sections.forEach(s => s.classList.remove('active'));
    document.getElementById(btn.dataset.tab).classList.add('active');
  });
});

document.getElementById('year').textContent = new Date().getFullYear();

const state = { token: null };
function setResult(id, msg, ok=false, warn=false) {
  const el = document.getElementById(id);
  el.textContent = msg;
  el.className = 'result' + (ok ? ' ok' : '') + (warn ? ' warn' : '');
}

function serialLabelFor(type) {
  if (type === 'car') return 'VIN/Chassis';
  if (type === 'phone') return 'IMEI';
  return 'Serial Number';
}

function bindSerialLabel(formId, prefix) {
  const form = document.getElementById(formId);
  const select = form.querySelector('select[name="type"]');
  const label = document.getElementById(`${prefix}-serial-label`);
  const input = document.getElementById(`${prefix}-serial-input`);
  const update = () => {
    const t = select.value;
    const text = serialLabelFor(t);
    label.textContent = text;
    input.placeholder = text;
  };
  select.addEventListener('change', update);
  update();
}

bindSerialLabel('verify-form', 'verify');
bindSerialLabel('register-item-form', 'register');

function priceFor(type) {
  if (type === 'car') return 2;
  if (type === 'phone') return 1;
  return 1;
}

function bindPriceHint(formId, prefix) {
  const form = document.getElementById(formId);
  const select = form.querySelector('select[name="type"]');
  const hint = document.getElementById(`${prefix}-price`);
  const update = () => {
    const t = select.value;
    if (t) hint.textContent = `Price: $${priceFor(t)}`;
    else hint.textContent = '';
  };
  select.addEventListener('change', update);
  update();
}

bindPriceHint('verify-form', 'verify');
bindPriceHint('register-item-form', 'register');

document.getElementById('signup-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  const res = await fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (data.token) { state.token = data.token; setResult('signup-result', 'Account created and signed in.', true); }
  else setResult('signup-result', data.error || 'Error');
});

document.getElementById('signin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (data.token) { state.token = data.token; setResult('signin-result', 'Signed in.', true); }
  else setResult('signin-result', data.error || 'Error');
});

document.getElementById('register-item-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  const res = await fetch('/api/items/register', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': state.token ? `Bearer ${state.token}` : '' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (data.ok) {
    const msg = data.paymentStatus === 'pending' ? `Payment pending via bank transfer. Price: $${data.price}.` : `Registered successfully. Price: $${data.price}.`;
    setResult('register-item-result', msg, true, data.paymentStatus === 'pending');
  } else setResult('register-item-result', data.error || 'Error');
});

document.getElementById('verify-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  const res = await fetch('/api/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (data.ok) {
    const base = data.result ? 'Item found. Email sent.' : 'No record found. Email sent.';
    const msg = `${base} Price: $${data.price}.` + (data.emailPreviewUrl ? ` Preview: ${data.emailPreviewUrl}` : '');
    setResult('verify-result', msg, true);
  } else setResult('verify-result', data.error || 'Error');
});

document.getElementById('contact-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const payload = Object.fromEntries(fd.entries());
  const res = await fetch('/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
  const data = await res.json();
  if (data.ok) setResult('contact-result', `Mail queued. Preview: ${data.emailPreviewUrl}`, true);
  else setResult('contact-result', data.error || 'Error');
});
'use strict';

const $ = (id) => document.getElementById(id);
const rupees = (value) => `₹${Number(value).toFixed(2)}`;
let token = sessionStorage.getItem('token');
let user = JSON.parse(sessionStorage.getItem('user') || 'null');
const charts = {};
let bill = null;
let qrTimer = null;
let scanner = null;
let statusTimer = null;

function say(message) {
  $('status').textContent = message;
  $('status').hidden = false;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { $('status').hidden = true; }, 5000);
}

// Every request to the backend goes through this function.
async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`/api${path}`, { method, headers, body: body && JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && token) logout();
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

// Run an action and show any error to the user.
const run = (fn) => async (event) => {
  event?.preventDefault();
  try { await fn(event); } catch (error) { say(error.message); }
};

// Build elements with textContent, so user input is never treated as HTML.
function el(tag, text, props = {}) {
  const node = Object.assign(document.createElement(tag), props);
  if (text !== undefined) node.textContent = text;
  return node;
}
const rowOf = (cells) => {
  const tr = el('tr');
  for (const cell of cells) {
    const td = el('td');
    td.append(cell instanceof Node ? cell : String(cell));
    tr.append(td);
  }
  return tr;
};
function fill(id, nodes, emptyText) {
  const box = $(id);
  if (!nodes.length) {
    const columns = box.closest('table')?.querySelectorAll('th').length;
    nodes = [columns ? el('tr') : el('li', emptyText, { className: 'muted' })];
    if (columns) nodes[0].append(el('td', emptyText, { colSpan: columns, className: 'muted' }));
  }
  box.replaceChildren(...nodes);
}
function drawChart(id, labels, values, label) {
  if (!window.Chart) return;                    // CDN unavailable
  charts[id]?.destroy();
  charts[id] = new Chart($(id), {
    type: 'bar',
    data: { labels, datasets: [{ label, data: values, backgroundColor: '#1f6f43' }] },
    options: { maintainAspectRatio: false, scales: { y: { beginAtZero: true } } },
  });
}

/* ---------- session ---------- */
async function signIn(path, form) {
  const data = await api(path, { method: 'POST', body: Object.fromEntries(new FormData(form)) });
  token = data.token;
  user = data.user;
  sessionStorage.setItem('token', token);
  sessionStorage.setItem('user', JSON.stringify(user));
  form.reset();
  await showView();
}
function logout() {
  sessionStorage.clear();
  location.reload();
}
async function showView() {
  $('authView').hidden = Boolean(user);
  $('studentView').hidden = user?.role !== 'student';
  $('adminView').hidden = user?.role !== 'admin';
  $('logout').hidden = !user;
  $('who').textContent = user?.name || '';
  if (user?.role === 'student') await loadStudent();
  if (user?.role === 'admin') await loadAdmin();
}

// Today and this month in the browser's local time.
const localDate = () => new Date().toLocaleDateString('en-CA');

/* ---------- student ---------- */
async function loadStudent() {
  $('billMonth').value ||= localDate().slice(0, 7);
  const [profile, meals] = await Promise.all([api('/students/profile'), api('/meals')]);
  $('balance').textContent = rupees(profile.balance);
  fill('todayMeals', meals.map((meal) => {
    const li = el('li');
    li.append(
      el('span', `${meal.meal_type}: ${meal.menu} (${rupees(meal.price)})`),
      el('button', 'Show QR', { type: 'button', onclick: run(() => showQR(meal)) }));
    return li;
  }), 'No menu has been added for today.');
  await Promise.all([loadHistory(), loadBill()]);
}
async function showQR(meal) {
  const data = await api(`/students/qr?mealId=${meal.id}`);
  clearInterval(qrTimer);
  $('qrImage').src = data.image;
  $('qrText').value = data.token;
  $('qrImage').hidden = false;
  $('qrBox').hidden = false;
  const expires = Date.now() + data.seconds * 1000;
  const update = () => {
    const left = Math.ceil((expires - Date.now()) / 1000);
    if (left > 0) {
      $('qrNote').textContent = `${meal.meal_type}: show this to mess staff. Expires in ${left}s.`;
      return;
    }
    clearInterval(qrTimer);
    $('qrImage').hidden = true;
    $('qrText').value = '';
    $('qrNote').textContent = 'Code expired. Select Show QR again.';
    run(loadStudent)();                          // picks up the new balance
  };
  update();
  qrTimer = setInterval(update, 1000);
}
async function loadHistory() {
  const history = await api('/attendance/history');
  fill('history', history.map((h) => rowOf([h.date, h.meal_type, h.menu, rupees(h.amount)])), 'No meals yet.');
}
async function loadBill() {
  bill = await api(`/billing/monthly?month=${$('billMonth').value}`);
  $('billTotal').textContent = `${bill.meals.length} meals, ${rupees(bill.total)}`;
  const byDay = {};
  for (const m of bill.meals) byDay[m.date] = (byDay[m.date] || 0) + Number(m.amount);
  drawChart('spendChart', Object.keys(byDay).map((d) => d.slice(8)), Object.values(byDay), 'Spent per day (₹)');
}
function downloadBill() {
  if (!bill?.meals.length) return say('There are no meals in that month.');
  const lines = ['date,meal,amount', ...bill.meals.map((m) => `${m.date},${m.meal_type},${m.amount}`), `,total,${bill.total.toFixed(2)}`];
  const link = el('a', undefined, {
    href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/csv' })),
    download: `mess-bill-${bill.month}.csv`,
  });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/* ---------- admin ---------- */
async function loadAdmin() {
  $('day').value ||= localDate();
  $('mealForm').date.value ||= localDate();
  $('reportMonth').value ||= localDate().slice(0, 7);
  await Promise.all([loadMeals(), loadDay(), loadReport(), loadStudents()]);
}
async function loadMeals() {
  const meals = await api(`/meals?date=${$('mealForm').date.value}`);
  fill('adminMeals', meals.map((meal) => {
    const li = el('li');
    li.append(
      el('span', `${meal.meal_type}: ${meal.menu} (${rupees(meal.price)})`),
      el('button', 'Edit', { type: 'button', onclick: () => {
        const form = $('mealForm');
        form.mealType.value = meal.meal_type;
        form.menu.value = meal.menu;
        form.price.value = meal.price;
        form.menu.focus();
      } }),
      el('button', 'Delete', { type: 'button', onclick: run(async () => {
        if (!confirm(`Delete ${meal.meal_type}?`)) return;
        await api(`/meals/${meal.id}`, { method: 'DELETE' });
        await Promise.all([loadMeals(), loadDay()]);
      }) }));
    return li;
  }), 'No meals for this date.');
}
// Updates the meal if one exists for that date and type, otherwise adds it.
async function saveMeal() {
  const body = Object.fromEntries(new FormData($('mealForm')));
  const existing = (await api(`/meals?date=${body.date}`)).find((m) => m.meal_type === body.mealType);
  await api(existing ? `/meals/${existing.id}` : '/meals', { method: existing ? 'PUT' : 'POST', body });
  say(existing ? 'Meal updated.' : 'Meal added.');
  await Promise.all([loadMeals(), loadDay()]);
}
async function loadDay() {
  const data = await api(`/admin/dashboard?date=${$('day').value}`);
  fill('counts', data.counts.map((c) => el('li', `${c.meal_type}: ${c.students} students, ${rupees(c.revenue)}`)), 'No meals on this date.');
  fill('attendance', data.attendance.map((a) => rowOf([a.name, a.email, a.meal_type])), 'Nobody has been marked yet.');
}
async function loadReport() {
  const rows = await api(`/admin/report?month=${$('reportMonth').value}`);
  const total = rows.reduce((sum, r) => sum + Number(r.revenue), 0);
  const meals = rows.reduce((sum, r) => sum + r.meals, 0);
  $('reportTotal').textContent = `${meals} meals, ${rupees(total)}`;
  drawChart('revenueChart', rows.map((r) => r.date.slice(8)), rows.map((r) => Number(r.revenue)), 'Revenue per day (₹)');
}
async function loadStudents() {
  const students = await api('/admin/students');
  fill('students', students.map((s) => {
    const amount = el('input', undefined, { type: 'number', min: 1, max: 20000, step: '0.01', ariaLabel: `Amount for ${s.name}` });
    const add = el('span');
    add.append(amount, el('button', 'Add', { type: 'button', onclick: run(async () => {
      await api(`/admin/students/${s.id}/topup`, { method: 'POST', body: { amount: amount.value } });
      say(`Added ${rupees(amount.value)} for ${s.name}.`);
      await loadStudents();
    }) }));
    const toggle = el('button', s.active ? 'Disable' : 'Enable', { type: 'button', onclick: run(async () => {
      await api(`/admin/students/${s.id}`, { method: 'PATCH', body: { active: !s.active } });
      await loadStudents();
    }) });
    return rowOf([s.name, s.email, rupees(s.wallet_balance), add, toggle]);
  }), 'No students have registered.');
}
async function mark(code) {
  $('scanResult').textContent = '';
  try {
    const r = await api('/attendance/mark', { method: 'POST', body: { token: code } });
    $('scanResult').textContent = `✓ ${r.name}: ${r.mealType}, ${rupees(r.charged)} charged`;
    await Promise.all([loadDay(), loadReport(), loadStudents()]);
  } catch (error) {
    $('scanResult').textContent = `✗ ${error.message}`;
  }
}
async function toggleCamera() {
  if (scanner) {
    await scanner.stop();
    scanner = null;
    $('camera').textContent = 'Start camera';
    return;
  }
  if (!window.Html5Qrcode) throw new Error('The scanner library did not load. Paste the code instead.');
  let last = '';
  const next = new Html5Qrcode('reader');
  await next.start({ facingMode: 'environment' }, { fps: 10, qrbox: 220 }, (code) => {
    if (code === last) return;                   // the camera reads the same code many times
    last = code;
    mark(code);
  });
  scanner = next;
  $('camera').textContent = 'Stop camera';
}

/* ---------- events ---------- */
$('loginForm').onsubmit = run(() => signIn('/auth/login', $('loginForm')));
$('registerForm').onsubmit = run(() => signIn('/auth/register', $('registerForm')));
$('logout').onclick = logout;
$('billMonth').onchange = run(loadBill);
$('downloadBill').onclick = run(downloadBill);
$('mealForm').onsubmit = run(saveMeal);
$('mealForm').date.onchange = run(loadMeals);
$('day').onchange = run(loadDay);
$('reportMonth').onchange = run(loadReport);
$('scanForm').onsubmit = run(async () => {
  await mark($('scanForm').token.value.trim());
  $('scanForm').reset();
});
$('camera').onclick = run(toggleCamera);

run(showView)();

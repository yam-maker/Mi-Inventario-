'use strict';
const KEY = 'miInventario.v1';
const $ = id => document.getElementById(id);
const ROLES = {admin: 'Administrador', cajero: 'Vendedor cajero', almacenero: 'Almacenero', fiscal: 'Fiscalizador'};
const TABS = {admin: ['venta', 'turnos', 'cierre', 'envios', 'inv', 'hist', 'aj'], cajero: ['venta', 'turnos', 'envios', 'inv', 'hist', 'aj'], almacenero: ['envios', 'inv', 'hist', 'aj'], fiscal: ['turnos', 'cierre', 'envios', 'inv', 'hist', 'aj']};
const empty = () => ({version: 1, syncId: newId(), rates: {CUP: null, EUR: null}, products: [], log: []});

// El dinero se guarda en centavos (enteros) para evitar errores de decimales.
const isInt = (n, min) => Number.isSafeInteger(n) && n >= min;
const isRate = r => r === null || (Number.isFinite(r) && r > 0);
const validUsers = u => u === undefined || (Array.isArray(u) && u.every(x => x && [x.id, x.name, x.salt, x.hash].every(v => typeof v === 'string') &&
  Object.hasOwn(ROLES, x.role) && typeof x.active === 'boolean') && (!u.length || u.some(x => x.role === 'admin' && x.active)));
const CUR = ['USD', 'CUP', 'EUR'];
const validCash = o => !!o && CUR.every(c => isInt(o[c], 0));
const str = v => typeof v === 'string';
const validShifts = s => s === undefined || (Array.isArray(s) && s.every(x => x && ['id', 'seller', 'name', 'start'].every(k => str(x[k])) &&
  ['open', 'handover', 'closed'].includes(x.status) && validCash(x.opening) &&
  (x.status !== 'handover' || !!x.handover) &&
  (!x.handover || (validCash(x.handover.counted) && validCash(x.handover.expected) && str(x.handover.byName) && str(x.handover.by) && str(x.handover.date) &&
    Array.isArray(x.handover.stock) && x.handover.stock.every(i => i && str(i.name) && Number.isSafeInteger(i.counted) && Number.isSafeInteger(i.system)))) &&
  (!x.received || (!!x.handover && validCash(x.received.counted) && str(x.received.byName) && str(x.received.by) && str(x.received.date)))) &&
  s.filter(x => x.status !== 'closed').length <= 1);
const validReport = r => !!r && [r.count, r.voided, r.usd, r.voids].every(Number.isSafeInteger) &&
  ['cash', 'change'].every(k => !!r[k] && CUR.every(c => Number.isSafeInteger(r[k][c]))) &&
  (r.cost === undefined || [r.cost, r.profit, r.nocost].every(Number.isSafeInteger)) &&
  Array.isArray(r.units) && r.units.every(u => u && str(u.name) && Number.isSafeInteger(u.qty)) &&
  Array.isArray(r.sellers) && r.sellers.every(s => s && str(s.name) && Number.isSafeInteger(s.count) && Number.isSafeInteger(s.usd)) &&
  Array.isArray(r.shifts) && r.shifts.every(str) && (r.ships === undefined || (Array.isArray(r.ships) && r.ships.every(str))) &&
  (r.stock === undefined || (Array.isArray(r.stock) && r.stock.every(s => s && str(s.name) && Number.isSafeInteger(s.stock))));
const validClosings = c => c === undefined || (Array.isArray(c) && c.every(x => x && ['id', 'day', 'at', 'byName'].every(k => str(x[k])) &&
  /^\d{4}-\d{2}-\d{2}$/.test(x.day) && validReport(x.report)) && new Set(c.map(x => x.day)).size === c.length);
const validShipments = s => s === undefined || (Array.isArray(s) && s.every(x => x && Number.isSafeInteger(x.no) && ['id', 'date', 'by', 'byName'].every(k => str(x[k])) &&
  ['transit', 'received', 'cancelled'].includes(x.status) && Array.isArray(x.items) && x.items.every(i => i && str(i.id) && str(i.name) && isInt(i.qty, 0)) &&
  (x.status !== 'received' || (!!x.received && str(x.received.date) && str(x.received.by) && str(x.received.byName) && Array.isArray(x.received.items) &&
    x.received.items.every(i => i && str(i.name) && isInt(i.sent, 0) && isInt(i.got, 0))))));
function valid(d) {
  return !!d && validUsers(d.users) && validShifts(d.shifts) && validClosings(d.closings) && validShipments(d.shipments) && !!d && d.version === 1 && !!d.rates && isRate(d.rates.CUP) && isRate(d.rates.EUR) &&
    Array.isArray(d.products) && d.products.every(p => p && typeof p.id === 'string' &&
      typeof p.name === 'string' && isInt(p.price, 1) && Number.isSafeInteger(p.stock) && (p.wstock === undefined || Number.isSafeInteger(p.wstock)) && (p.cost === undefined || isInt(p.cost, 0))) &&
    new Set(d.products.map(p => p.id)).size === d.products.length &&
    (d.syncId === undefined || typeof d.syncId === 'string') &&
    Array.isArray(d.log) && d.log.every(e => e && typeof e.date === 'string' && typeof e.text === 'string' && (e.id === undefined || typeof e.id === 'string') &&
      (e.st === undefined || (Array.isArray(e.st) && e.st.every(s => s && typeof s.p === 'string' && (s.l === undefined || Number.isSafeInteger(s.l)) && (s.w === undefined || Number.isSafeInteger(s.w))))));
}

// Pone al día los datos de versiones anteriores (identificadores y bases de existencias).
function fnv(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
function migrate(d) {
  let ch = false;
  if (!d.syncId) { d.syncId = newId(); ch = true; }
  const seen = new Map();
  d.log.forEach(e => { if (e.id) return; const b = 'L' + fnv(`${e.date}|${e.text}|${e.by || ''}`), k = seen.get(b) || 0; seen.set(b, k + 1); e.id = k ? `${b}-${k}` : b; ch = true; });
  d.log.forEach(e => { for (const k of ['void', 'request']) if (e[k] && e[k].rid === undefined && d.log[e[k].ref]) { e[k].rid = d.log[e[k].ref].id; ch = true; } });
  for (const p of d.products) {
    if (p.b === undefined) { p.b = p.stock; p.wb = p.wstock || 0; ch = true; }
    if (p.mt === undefined) { p.mt = 0; ch = true; }
  }
  for (const u of d.users || []) if (u.mt === undefined) { u.mt = 0; ch = true; }
  for (const s of d.shifts || []) if (s.mt === undefined) { s.mt = Date.parse((s.received && s.received.date) || (s.handover && s.handover.date) || s.start) || 0; ch = true; }
  for (const s of d.shipments || []) if (s.mt === undefined) { s.mt = Date.parse((s.received && s.received.date) || s.date) || 0; ch = true; }
  if (d.ratesMt === undefined) { d.ratesMt = 0; ch = true; }
  return ch;
}
let broken = false;
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return empty();
    const d = JSON.parse(raw);
    if (valid(d)) { if (migrate(d)) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {} } return d; }
  } catch (e) {}
  broken = true; // no sobrescribir datos que no se pudieron leer
  return empty();
}
let db = load();
let cart = [];
let me = null; // sesión: hay que entrar cada vez que se abre la app
const hasUsers = d => !!d.users && d.users.length > 0;
const sameSession = d => !!me && (d.users || []).some(u => u.id === me.id && u.active && u.role === me.role && u.hash === me.hash);
const can = (...roles) => !!me && roles.includes(me.role);
function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2); }
const hex = bytes => Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
async function hashPass(pass, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 200000}, key, 256));
}
async function makeUser(name, pass, role) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return {id: newId(), name, role, active: true, salt, hash: await hashPass(pass, salt), mt: Date.now()};
}

function say(text) { $('msg').textContent = text; $('msg').hidden = false; clearTimeout(say.t); say.t = setTimeout(() => $('msg').hidden = true, 5000); }

// Aplica un cambio sobre una copia; solo se acepta si se pudo guardar.
function commit(change, restoring, roles = ['admin']) {
  if (broken && !restoring) { say('No se pueden leer los datos guardados. Restaura una copia en Ajustes.'); return false; }
  try {
    const next = restoring ? restoring : load();
    if (!restoring && broken) throw new Error('Datos ilegibles');
    const current = restoring && !broken ? load() : next;
    if (!broken && hasUsers(current)) {
      if (!sameSession(current)) { logout(); throw new Error('Vuelve a iniciar sesión'); }
      if (!roles.includes(me.role)) throw new Error('Tu rol no tiene permiso');
    }
    if (change) change(next);
    delete next._st;
    localStorage.setItem(KEY, JSON.stringify(next));
    db = next; broken = false;
  } catch (e) { say('No se guardó: ' + e.message); return false; }
  render(); return true;
}
function record(d, text, extra) {
  const e = {id: newId(), date: new Date().toISOString(), text: me ? `${text} · Por: ${me.name}` : text, ...(me ? {by: me.id} : {}), ...extra};
  if (d._st && d._st.length) e.st = d._st;
  delete d._st; d.log.push(e);
}
// Todo cambio de existencias se anota como diferencia en el registro: así se pueden unir los cambios de varios móviles.
function bump(d, p, l, w) {
  p.stock += l; if (w) p.wstock = (p.wstock || 0) + w;
  (d._st = d._st || []).push({p: p.id, ...(l ? {l} : {}), ...(w ? {w} : {})});
}
const money = (cents, cur) => (cents / 100).toFixed(2) + ' ' + cur;
const dualC = (usd, cup) => Number.isSafeInteger(cup) && cup > 0 ? `${money(cup, 'CUP')} (≈ ${money(usd, 'USD')})` : money(usd, 'USD');
const dual = (usd, rc = db && db.rates && db.rates.CUP) => rc > 0 ? dualC(usd, Math.round(usd * rc)) : money(usd, 'USD');
const signedD = v => (v > 0 ? '+' : v < 0 ? '−' : '') + dual(Math.abs(v));
const find = (d, id) => { const p = d.products.find(x => x.id === id); if (!p) throw new Error('El producto no existe'); return p; };
const rate = (d, cur) => cur === 'USD' ? 1 : d.rates[cur];
const totalUSD = () => cart.reduce((s, i) => s + i.price * i.qty, 0);

function el(tag, text, cls) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; }
function card(...children) { const c = el('div', undefined, 'card'); c.append(...children); return c; }

function render() {
  if (!$('pCur').dataset.init && db.rates && db.rates.CUP > 0) { $('pCur').value = 'CUP'; $('pCur').dataset.init = '1'; }
  for (const id of ['sProd', 'mProd']) {
    const s = $(id), old = s.value;
    s.replaceChildren(...db.products.map(p => { const o = el('option', `${p.name} (quedan ${p.stock})`); o.value = p.id; return o; }));
    if (db.products.some(p => p.id === old)) s.value = old;
  }
  $('list').replaceChildren(...db.products.map(p => card(el('b', p.name), el('div', dual(p.price)),
    el('div', `En el local: ${p.stock}${p.stock < 0 ? ' · ⚠ revisar: salió más de lo que había' : p.stock <= 5 ? ' · poca existencia' : ''}`, p.stock <= 5 ? 'low' : 'muted'),
    ...(can('admin', 'almacenero', 'fiscal') ? [el('div', `Almacén: ${p.wstock || 0}${(p.wstock || 0) < 0 ? ' · ⚠ revisar' : ''}`, (p.wstock || 0) < 0 ? 'low' : 'muted')] : []),
    ...(can('admin', 'fiscal') ? [el('div', p.cost === undefined ? 'Costo: sin registrar' : `Costo: ${dual(p.cost)} · Ganancia por unidad: ${signedD(p.price - p.cost)}`, p.cost === undefined ? 'low' : 'muted')] : []),
    ...(can('admin') ? [button('Editar', c => editForm(c, p))] : []))));
  if (!db.products.length) $('list').append(el('p', 'Aún no hay productos. Añade el primero arriba.', 'muted'));
  $('cart').replaceChildren(...cart.map((i, n) => {
    const b = el('button', 'Quitar', 'alt'); b.type = 'button'; b.onclick = () => { cart.splice(n, 1); render(); };
    const row = el('div', undefined, 'row'); row.append(el('span', `${i.qty} × ${i.name} = ${dual(i.price * i.qty)}`), b); return card(row);
  }));
  renderPay();
  $('log').replaceChildren(...db.log.map((e, n) => ({e, n})).filter(({e}) => can('admin', 'fiscal') || (!!me && e.by === me.id)).slice(-100).reverse().map(({e, n}) => {
    const c = card(el('div', new Date(e.date).toLocaleString('es'), 'muted'), el('div', e.text));
    if (e.sale) {
      if (isVoided(db, n)) c.append(el('div', 'ANULADA', 'low'));
      else {
        const req = db.log.find(x => x.request && x.request.ref === n);
        if (req) c.append(el('div', 'Anulación solicitada: ' + req.request.reason, 'low'));
        if (can('admin')) c.append(button('Anular venta', box => voidForm(box, n, e.date)));
        else if (can('cajero') && !req) c.append(button('Pedir anulación', box => requestForm(box, n, e.date)));
      }
    }
    return c;
  }));
  renderAccess();
  renderShifts();
  renderCierre();
  renderTest();
  renderShip();
  renderValue(); showSync();
  $('rCUP').value = db.rates.CUP ?? ''; $('rEUR').value = db.rates.EUR ?? '';
}

function button(text, onClick) {
  const b = el('button', text, 'alt'); b.type = 'button'; b.style.marginTop = '10px';
  b.onclick = () => onClick(b.parentElement); return b;
}
// Formulario que se abre dentro de una tarjeta.
function inlineForm(box, fields, okText, onOk) {
  if (box.querySelector('form')) return;
  const f = el('form'); f.style.marginTop = '12px';
  const inputs = fields.map(([text, attrs]) => {
    const label = el('label', text), input = el(attrs.select ? 'select' : 'input');
    if (attrs.select) { attrs.select.forEach(o => input.append(el('option', o))); Object.assign(input, {value: attrs.value}); } else Object.assign(input, {required: true}, attrs);
    label.append(input); f.append(label); return input;
  });
  const row = el('div', undefined, 'row'), cancel = el('button', 'Cancelar', 'alt');
  cancel.type = 'button'; cancel.onclick = () => f.remove();
  row.append(el('button', okText), cancel); f.append(row);
  f.onsubmit = e => { e.preventDefault(); onOk(inputs.map(i => i.value.trim())); };
  box.append(f);
  return f;
}

const centsOrUndef = text => (text === '' ? undefined : Math.round(Number(text) * 100));
// Convierte lo escrito en la moneda elegida a centavos de USD (NaN si falta la tasa)
const toUSD = (text, cur) => {
  if (text === '') return undefined;
  const n = Number(text), r = cur === 'USD' ? 1 : db.rates[cur];
  return r > 0 ? Math.round(n * 100 / r) : NaN;
};
const fromUSD = (cents, cur) => (cur === 'USD' ? cents / 100 : cents * db.rates[cur] / 100).toFixed(2);
const defCur = () => (db.rates.CUP > 0 ? 'CUP' : 'USD');
const cstr = c => (c === undefined ? '' : `, costo ${dual(c)}`);
function editForm(box, old) {
  const cur0 = defCur();
  const f = inlineForm(box, [
    ['Nombre', {value: old.name, maxLength: 80}],
    ['Moneda en que escribes el precio y el costo', {select: ['USD', 'CUP', 'EUR'], value: cur0}],
    ['Precio de venta', {type: 'number', min: '0.01', step: '0.01', value: fromUSD(old.price, cur0)}],
    ['Costo por unidad (opcional)', {required: false, type: 'number', min: '0', step: '0.01', value: old.cost === undefined ? '' : fromUSD(old.cost, cur0)}]
  ], 'Guardar cambios', ([name, cur, text, costText]) => {
    if (cur !== 'USD' && !(db.rates[cur] > 0)) return say(`Falta la tasa de ${cur} (en Ajustes).`);
    const price = text === fromUSD(old.price, cur) ? old.price : toUSD(text, cur);
    const cost = old.cost !== undefined && costText === fromUSD(old.cost, cur) ? old.cost : toUSD(costText, cur);
    if (!name || !isInt(price, 1) || (cost !== undefined && !isInt(cost, 0))) return say('Revisa el nombre, el precio y el costo.');
    if (name === old.name && price === old.price && cost === old.cost) return say('No hiciste cambios.');
    if (commit(d => {
      const p = find(d, old.id);
      if (p.name !== old.name || p.price !== old.price || p.cost !== old.cost) throw new Error('El producto cambió. Vuelve a abrir la app');
      if (d.products.some(x => x.id !== p.id && x.name.toLowerCase() === name.toLowerCase())) throw new Error('Ya existe un producto con ese nombre');
      p.name = name; p.price = price; p.mt = Date.now(); if (cost === undefined) delete p.cost; else p.cost = cost;
      record(d, `Producto editado: ${old.name}, ${dual(old.price)}${cstr(old.cost)} → ${name}, ${dual(price)}${cstr(cost)}`);
    })) say('Cambios guardados.');
  });
  if (f) {
    const sel = f.querySelector('select'), ins = f.querySelectorAll('input');
    sel.onchange = () => {
      if (sel.value !== 'USD' && !(db.rates[sel.value] > 0)) { say(`Falta la tasa de ${sel.value} (en Ajustes).`); sel.value = 'USD'; }
      ins[1].value = fromUSD(old.price, sel.value); ins[2].value = old.cost === undefined ? '' : fromUSD(old.cost, sel.value);
    };
  }
}
// La venta original no se modifica: la anulación es un registro nuevo.
const isVoided = (d, n) => d.log.some(e => e.void && e.void.ref === n);
function voidForm(box, n, date) {
  inlineForm(box, [['Motivo de la anulación', {maxLength: 120}]], 'Confirmar anulación', ([reason]) => {
    if (!reason) return say('Escribe el motivo.');
    if (!confirm('¿Anular esta venta? La mercancía volverá al inventario. Si ya cobraste, devuelve el dinero.')) return;
    if (commit(d => {
      const e = d.log[n];
      if (!e || !e.sale || e.date !== date) throw new Error('No se encontró la venta');
      if (isVoided(d, n)) throw new Error('Esta venta ya estaba anulada');
      const own = shifts(d).find(s => s.id === e.sale.shift);
      if (own && own.status === 'handover') throw new Error('La entrega de ese turno está pendiente. Recíbela o cancélala primero');
      for (const i of e.sale.items) {
        const p = find(d, i.id);
        if (!isInt(p.stock + i.qty, 0)) throw new Error('Cantidad no válida');
        bump(d, p, i.qty, 0);
      }
      record(d, `Anulación de la venta del ${new Date(date).toLocaleString('es')} (${e.sale.currency === 'USD' ? dual(e.sale.total, e.sale.rates && e.sale.rates.CUP) : money(e.sale.total, e.sale.currency)}). Motivo: ${reason}`, {void: {ref: n, rid: e.id}, once: 'void:' + e.id});
    })) say('Venta anulada. La mercancía volvió al inventario.');
  });
}

function requestForm(box, n, date) {
  inlineForm(box, [['Motivo de la solicitud', {maxLength: 120}]], 'Enviar solicitud', ([reason]) => {
    if (!reason) return say('Escribe el motivo.');
    if (commit(d => {
      const e = d.log[n];
      if (!e || !e.sale || e.date !== date || e.by !== me.id) throw new Error('No se encontró tu venta');
      if (isVoided(d, n) || d.log.some(x => x.request && x.request.ref === n)) throw new Error('Ya fue solicitada o anulada');
      record(d, `Solicitud de anulación de la venta del ${new Date(date).toLocaleString('es')}. Motivo: ${reason}`, {request: {ref: n, rid: e.id, reason}});
    }, null, ['cajero'])) say('Solicitud guardada. El administrador debe revisarla.');
  });
}

// ---------- Colores: cada usuario elige los suyos (se guardan en este móvil) ----------
const THEMEKEY = 'miInventario.theme', THEME_COLORS = {morado: '#12102B', azul: '#0B1F33', naranja: '#121212', claro: '#F4F6FB'};
function themes() { try { return JSON.parse(localStorage.getItem(THEMEKEY) || '{}'); } catch (e) { return {}; } }
function applyTheme(name) {
  if (!THEME_COLORS[name]) name = 'morado';
  document.documentElement.dataset.theme = name;
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = THEME_COLORS[name];
  return name;
}
function themeFor(user) { const t = themes(); return user ? t[user.id] || 'morado' : t._last || 'morado'; }
function menu(open) {
  document.querySelector('nav').classList.toggle('open', open);
  $('scrim').hidden = !open; $('menuBtn').setAttribute('aria-expanded', String(open));
}
$('menuBtn').onclick = () => menu(!document.querySelector('nav').classList.contains('open'));
$('scrim').onclick = () => menu(false);
document.addEventListener('keydown', e => { if (e.key === 'Escape') menu(false); });
function show(tab) {
  menu(false);
  const tb = document.querySelector(`nav button[data-t="${tab}"]`); $('barTitle').textContent = tb ? tb.textContent : 'Mi Inventario';
  const name = applyTheme(themeFor(me)); $('themeSel').value = name;
  if (me) { const t = themes(); if (t._last !== name) { t._last = name; try { localStorage.setItem(THEMEKEY, JSON.stringify(t)); } catch (e) {} } }
  document.querySelectorAll('section').forEach(s => s.classList.toggle('on', s.id === tab));
  document.querySelectorAll('nav button').forEach(x => x.dataset.t === tab ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current'));
  scrollTo(0, 0);
  if (me && TABS[me.role].includes(tab)) renderHelp(tab);
}
function logout() {
  me = null; cart = [];
  for (const c of CUR) $('pay' + c).value = '';
  $('wipeBox').replaceChildren(); $('shipBox').replaceChildren();
  document.querySelectorAll('main form').forEach(f => f.reset());
  document.querySelectorAll('.card > form').forEach(f => f.remove());
  render(); show('login');
}
function renderAccess() {
  const setup = !hasUsers(db);
  $('lTitle').textContent = setup ? 'Crea el administrador' : 'Entrar';
  $('lHelp').textContent = setup ? 'Usa al menos 6 caracteres y guarda bien la contraseña: no hay forma de recuperarla desde la app.' : '';
  $('lBtn').textContent = setup ? 'Crear y entrar' : 'Entrar';
  $('lRepeatBox').hidden = !setup; $('rescue').hidden = !(broken || setup);
  document.querySelector('nav').style.display = me ? '' : 'none';
  document.querySelectorAll('nav button').forEach(b => b.hidden = !me || !TABS[me.role].includes(b.dataset.t));
  $('fProd').hidden = !can('admin'); $('fMove').hidden = !can('admin');
  $('mType').options[1].hidden = $('mType').options[1].disabled = !can('admin');
  if (!can('admin')) $('mType').value = '1';
  $('fObs').hidden = !can('fiscal'); $('adminBox').hidden = !can('admin');
  $('bar').hidden = !me; $('navWho').textContent = me ? `${me.name} · ${ROLES[me.role]}` : '';
  $('who').textContent = me ? `${me.name} · ${ROLES[me.role]}` : '';
  if (!me) for (const id of ['list', 'log', 'users', 'cart']) $(id).replaceChildren();
  $('users').replaceChildren(...(can('admin') ? (db.users || []) : []).map(u => {
    const c = card(el('b', u.name), el('div', `${ROLES[u.role]}${u.active ? '' : ' · desactivado'}`, 'muted'));
    if (u.id !== me.id) c.append(
      button(u.active ? 'Desactivar' : 'Activar', () => changeUser(u.id, x => x.active = !u.active, u.active ? 'desactivado' : 'activado')),
      ' ', button('Nueva contraseña', box => inlineForm(box, [['Contraseña nueva (mínimo 6)', {type: 'password', minLength: 6}]], 'Guardar', async () => {
        const pass = box.querySelector('input').value;
        if (pass.length < 6) return say('Mínimo 6 caracteres.');
        const fresh = await makeUser(u.name, pass, u.role);
        changeUser(u.id, x => { x.salt = fresh.salt; x.hash = fresh.hash; }, 'contraseña cambiada');
      })));
    return c;
  }));
}
function changeUser(id, change, what) {
  if (commit(d => { const u = d.users.find(x => x.id === id); if (!u || u.id === me.id) throw new Error('No permitido'); change(u); u.mt = Date.now(); record(d, `Usuario ${u.name}: ${what}`); })) say('Usuario actualizado.');
}

// ---------- Turnos ----------
const shifts = d => d.shifts || [];
const activeShift = d => shifts(d).find(s => s.status !== 'closed');
const myOpen = d => (me ? shifts(d).find(s => s.status === 'open' && s.seller === me.id) : undefined);
const voidedSet = d => new Set(d.log.filter(e => e.void).map(e => e.void.ref));
const shiftSales = (d, s) => { const v = voidedSet(d); return d.log.filter((e, n) => e.sale && e.sale.shift === s.id && !v.has(n)); };
// Movimiento de efectivo de una venta por moneda (cobrado menos vuelto). Las ventas antiguas se cobraron en una sola moneda.
function saleCash(e) {
  const m = {USD: 0, CUP: 0, EUR: 0}, s = e.sale;
  if (Array.isArray(s.payments)) {
    for (const p of s.payments) if (p && CUR.includes(p.currency) && Number.isSafeInteger(p.amount)) m[p.currency] += p.amount;
    if (s.change && CUR.includes(s.change.currency) && Number.isSafeInteger(s.change.amount)) m[s.change.currency] -= s.change.amount;
  } else if (CUR.includes(s.currency) && Number.isSafeInteger(s.total)) m[s.currency] += s.total;
  return m;
}
const saleUSD = s => (Array.isArray(s.payments) ? s.total : Math.round(s.total / (s.rate || 1)));
function expectedCash(d, s) { const t = {...s.opening}; for (const e of shiftSales(d, s)) { const m = saleCash(e); for (const c of CUR) t[c] += m[c]; } return t; }
const cashText = o => CUR.map(c => money(o[c], c)).join(' · ');
const diffCash = (a, b) => Object.fromEntries(CUR.map(c => [c, a[c] - b[c]]));
const signed = (v, c) => (v > 0 ? '+' : v < 0 ? '−' : '') + money(Math.abs(v), c);
const diffText = o => { const p = CUR.filter(c => o[c] !== 0).map(c => signed(o[c], c)); return p.length ? p.join(' · ') : 'sin diferencias'; };
const stockDiffText = list => { const p = list.filter(i => i.counted !== i.system).map(i => `${i.name} ${i.counted - i.system > 0 ? '+' : ''}${i.counted - i.system}`); return p.length ? p.join(', ') : 'sin diferencias'; };
const when = iso => new Date(iso).toLocaleString('es');
const cashFields = prefix => CUR.map(c => [`${prefix} ${c}`, {type: 'number', min: '0', step: '0.01', value: ''}]);
const cashFrom = vals => Object.fromEntries(CUR.map((c, i) => [c, Math.round(Number(vals[i]) * 100)]));
const cashOk = o => CUR.every(c => isInt(o[c], 0));
const optional = {required: false, maxLength: 200};

function startForm(box) {
  inlineForm(box, cashFields('Efectivo inicial en'), 'Iniciar turno', vals => {
    const opening = cashFrom(vals);
    if (!cashOk(opening)) return say('Revisa los montos.');
    if (commit(d => {
      if (shifts(d).some(s => s.status !== 'closed')) throw new Error('Ya hay un turno activo');
      d.shifts = shifts(d);
      d.shifts.push({id: newId(), seller: me.id, name: me.name, start: new Date().toISOString(), status: 'open', opening, mt: Date.now()});
      record(d, `Turno iniciado. Efectivo inicial: ${cashText(opening)}`);
    }, null, ['admin', 'cajero'])) say('Turno iniciado.');
  });
}

function handoverForm(box, sh) {
  const ids = db.products.map(p => p.id);
  const fields = [...cashFields('Efectivo contado en'), ...db.products.map(p => [`Unidades contadas: ${p.name}`, {type: 'number', min: '0', step: '1', value: ''}]), ['Observación (opcional)', optional]];
  inlineForm(box, fields, 'Entregar turno', vals => {
    const counted = cashFrom(vals), counts = vals.slice(3, 3 + ids.length).map(Number), note = vals[3 + ids.length];
    if (!cashOk(counted) || !counts.every(n => isInt(n, 0))) return say('Revisa los montos y las cantidades.');
    if (!confirm('¿Entregar el turno? No podrás vender hasta que otra persona lo reciba.')) return;
    if (commit(d => {
      const s = shifts(d).find(x => x.id === sh.id);
      if (!s || s.status !== 'open') throw new Error('El turno ya no está abierto');
      if (s.seller !== me.id && me.role !== 'admin') throw new Error('Solo quien tiene el turno puede entregarlo');
      if (d.products.length !== ids.length) throw new Error('Cambió la lista de productos. Cuenta otra vez');
      const stock = ids.map((id, i) => { const p = find(d, id); return {id, name: p.name, counted: counts[i], system: p.stock}; });
      const expected = expectedCash(d, s);
      s.status = 'handover'; s.mt = Date.now();
      s.handover = {date: new Date().toISOString(), by: me.id, byName: me.name, counted, expected, stock, note};
      record(d, `Entrega del turno de ${s.name}. Efectivo contado: ${cashText(counted)}. Diferencia de efectivo: ${diffText(diffCash(counted, expected))}. Mercancía: ${stockDiffText(stock)}${note ? '. Nota: ' + note : ''}`);
    }, null, ['admin', 'cajero'])) say('Turno entregado. Otra persona debe recibirlo.');
  });
}

function receiveForm(box, sh) {
  inlineForm(box, [...cashFields('Efectivo que recibes en'), ['Observación (opcional)', optional]], 'Recibir turno', vals => {
    const counted = cashFrom(vals), note = vals[3];
    if (!cashOk(counted)) return say('Revisa los montos.');
    if (commit(d => {
      const s = shifts(d).find(x => x.id === sh.id);
      if (!s || s.status !== 'handover') throw new Error('No hay una entrega pendiente');
      if (s.handover.by === me.id || s.seller === me.id) throw new Error('No puedes recibir tu propia entrega');
      const now = new Date().toISOString();
      s.received = {date: now, by: me.id, byName: me.name, counted, note};
      s.status = 'closed'; s.end = now; s.mt = Date.now();
      d.shifts.push({id: newId(), seller: me.id, name: me.name, start: now, status: 'open', opening: counted, mt: Date.now()});
      record(d, `Turno de ${s.name} recibido por ${me.name}. Efectivo recibido: ${cashText(counted)}. Diferencia con lo entregado: ${diffText(diffCash(counted, s.handover.counted))}${note ? '. Nota: ' + note : ''}`);
    }, null, ['admin', 'cajero'])) say('Turno recibido. Ya puedes vender.');
  });
}

function cancelHandover(sh) {
  if (!confirm('¿Cancelar la entrega? El turno volverá a estar abierto.')) return;
  if (commit(d => {
    const s = shifts(d).find(x => x.id === sh.id);
    if (!s || s.status !== 'handover') throw new Error('No hay una entrega pendiente');
    if (s.handover.by !== me.id && me.role !== 'admin') throw new Error('Solo quien entregó puede cancelarla');
    s.status = 'open'; s.mt = Date.now(); delete s.handover;
    record(d, `Entrega cancelada: el turno de ${s.name} sigue abierto`);
  }, null, ['admin', 'cajero'])) say('Entrega cancelada.');
}

function renderShifts() {
  if (!me) { $('shiftStatus').replaceChildren(); $('shiftList').replaceChildren(); return; }
  const mine = myOpen(db), act = activeShift(db), full = can('admin', 'fiscal'), seller = can('admin', 'cajero');
  $('noShift').hidden = !(seller && !mine);
  $('noShift').textContent = act && act.status === 'handover' ? 'Hay una entrega de turno pendiente. Recíbela en Turnos para poder vender.' : 'No tienes un turno abierto. Ve a Turnos.';
  const box = card();
  if (!act) {
    box.append(el('b', 'Sin turno activo'), el('div', 'Nadie está vendiendo ahora.', 'muted'));
    if (seller) box.append(button('Iniciar turno', startForm));
  } else if (act.status === 'open') {
    box.append(el('b', `Turno abierto: ${act.name}`), el('div', `Desde ${when(act.start)}`, 'muted'), el('div', `Ventas: ${shiftSales(db, act).length}`));
    if (full) box.append(el('div', `Efectivo esperado: ${cashText(expectedCash(db, act))}`, 'muted'));
    if (seller && (act.seller === me.id || can('admin'))) box.append(button('Entregar turno', b => handoverForm(b, act)));
  } else {
    const h = act.handover;
    box.append(el('b', `Entrega pendiente de ${act.name}`), el('div', `Entregado el ${when(h.date)} por ${h.byName}`, 'muted'));
    if (full) box.append(el('div', `Efectivo contado: ${cashText(h.counted)}`), el('div', `Diferencia de efectivo: ${diffText(diffCash(h.counted, h.expected))}`), el('div', `Mercancía: ${stockDiffText(h.stock)}`));
    if (seller && h.by !== me.id && act.seller !== me.id) box.append(button('Recibir turno', b => receiveForm(b, act)));
    if (seller && (h.by === me.id || can('admin'))) box.append(button('Cancelar entrega', () => cancelHandover(act)));
  }
  $('shiftStatus').replaceChildren(box);
  const tone = t => (t === 'sin diferencias' ? 'muted' : 'low');
  $('shiftList').replaceChildren(...shifts(db).slice().reverse()
    .filter(s => full || s.seller === me.id || (s.received && s.received.by === me.id)).slice(0, 30).map(s => {
      const c = card(el('b', s.name), el('div', `${when(s.start)} → ${s.end ? when(s.end) : s.status === 'handover' ? 'entrega pendiente' : 'en curso'}`, 'muted'),
        el('div', `Efectivo inicial: ${cashText(s.opening)}`, 'muted'));
      if (s.handover) {
        const dc = diffText(diffCash(s.handover.counted, s.handover.expected)), ds = stockDiffText(s.handover.stock);
        c.append(el('div', `Entregó ${s.handover.byName}: ${cashText(s.handover.counted)}`), el('div', `Diferencia de efectivo: ${dc}`, tone(dc)), el('div', `Mercancía: ${ds}`, tone(ds)));
        if (s.handover.note) c.append(el('div', `Nota: ${s.handover.note}`, 'muted'));
      }
      if (s.received) {
        const dr = diffText(diffCash(s.received.counted, s.handover.counted));
        c.append(el('div', `Recibió ${s.received.byName}: ${cashText(s.received.counted)}`), el('div', `Diferencia con lo entregado: ${dr}`, tone(dr)));
        if (s.received.note) c.append(el('div', `Nota: ${s.received.note}`, 'muted'));
      }
      return c;
    }));
}

// ---------- Cierre del día ----------
const localDay = iso => { const d = new Date(iso); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function dayReport(d, day) {
  const v = voidedSet(d), names = Object.fromEntries((d.users || []).map(u => [u.id, u.name]));
  const r = {count: 0, voided: 0, usd: 0, cup: 0, cash: {USD: 0, CUP: 0, EUR: 0}, change: {USD: 0, CUP: 0, EUR: 0}, units: [], sellers: [], voids: 0, shifts: [], ships: [], cost: 0, profit: 0, nocost: 0,
    stock: d.products.map(p => ({name: p.name, stock: p.stock}))};
  const units = new Map(), sellers = new Map();
  d.log.forEach((e, n) => {
    if (localDay(e.date) !== day) return;
    if (e.void) r.voids++;
    if (!e.sale) return;
    if (v.has(n)) { r.voided++; return; }
    r.count++;
    const usd = saleUSD(e.sale); r.usd += usd;
    const cr = e.sale.rates && e.sale.rates.CUP, cupv = cr > 0 ? Math.round(usd * cr) : 0; r.cup += cupv;
    let missing = false;
    for (const i of Array.isArray(e.sale.items) ? e.sale.items : []) {
      if (i && Number.isSafeInteger(i.cost) && Number.isSafeInteger(i.price) && Number.isSafeInteger(i.qty)) { r.cost += i.cost * i.qty; r.profit += (i.price - i.cost) * i.qty; }
      else missing = true;
    }
    if (missing) r.nocost++;
    const m = saleCash(e); for (const c of CUR) r.cash[c] += m[c];
    if (e.sale.change && CUR.includes(e.sale.change.currency) && Number.isSafeInteger(e.sale.change.amount)) r.change[e.sale.change.currency] += e.sale.change.amount;
    for (const i of Array.isArray(e.sale.items) ? e.sale.items : []) if (i && Number.isSafeInteger(i.qty)) units.set(String(i.name), (units.get(String(i.name)) || 0) + i.qty);
    const who = names[e.by] || 'Sin usuario', w = sellers.get(who) || {name: who, count: 0, usd: 0, cup: 0};
    w.count++; w.usd += usd; w.cup += cupv; sellers.set(who, w);
  });
  r.units = [...units].map(([name, qty]) => ({name, qty})).sort((a, b) => b.qty - a.qty);
  r.sellers = [...sellers.values()].sort((a, b) => b.usd - a.usd);
  for (const s of shifts(d)) if (s.handover && localDay(s.handover.date) === day)
    r.shifts.push(`${s.name}: efectivo ${diffText(diffCash(s.handover.counted, s.handover.expected))} · mercancía ${stockDiffText(s.handover.stock)}`);
  for (const s of shipments(d)) if (s.received && localDay(s.received.date) === day)
    r.ships.push(`nº ${s.no}: ${shipDiff(s.received.items)}`);
  return r;
}
const reportLines = (r, withStock) => [
  `Ventas: ${r.count}${r.voided ? ` (anuladas: ${r.voided})` : ''}`,
  `Total vendido: ${dualC(r.usd, r.cup)}`,
  ...(r.cost !== undefined ? [`Costo de lo vendido: ${dual(r.cost)}`, `Ganancia estimada: ${dual(r.profit)}`,
    ...(r.nocost ? [`Atención: ${r.nocost} venta(s) incluyen productos sin costo registrado; esos productos no entran en el cálculo.`] : [])] : []),
  `Efectivo neto recibido: ${cashText(r.cash)}`,
  `Vuelto entregado: ${cashText(r.change)}`,
  `Anulaciones hechas este día: ${r.voids}`,
  ...(r.units.length ? ['Unidades vendidas:', ...r.units.map(u => `  ${u.name}: ${u.qty}`)] : []),
  ...(r.sellers.length ? ['Por vendedor:', ...r.sellers.map(s => `  ${s.name}: ${s.count} ventas, ${dualC(s.usd, s.cup)}`)] : []),
  ...(r.shifts.length ? ['Entregas de turno:', ...r.shifts.map(t => '  ' + t)] : []),
  ...(r.ships && r.ships.length ? ['Envíos recibidos:', ...r.ships.map(t => '  ' + t)] : []),
  ...(withStock && r.stock ? ['Existencias al guardar el cierre:', ...r.stock.map(s => `  ${s.name}: ${s.stock}`)] : [])
];
const lineEl = t => { const e = el('div', t); e.style.whiteSpace = 'pre-wrap'; return e; };
function saveText(name, text) {
  const a = el('a'); a.href = URL.createObjectURL(new Blob([text], {type: 'text/plain'})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function saveClosing(day) {
  if (!confirm(`¿Guardar el cierre del ${day}? Después no se puede borrar.`)) return;
  if (commit(d => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day > localDay(new Date().toISOString())) throw new Error('Día no válido');
    d.closings = d.closings || [];
    if (d.closings.some(c => c.day === day)) throw new Error('Ese día ya está cerrado');
    const report = dayReport(d, day);
    d.closings.push({id: newId(), day, at: new Date().toISOString(), by: me.id, byName: me.name, report});
    record(d, `Cierre del día ${day}: ${report.count} ventas, ${dualC(report.usd, report.cup)}`);
  }, null, ['admin'])) say('Cierre guardado.');
}
function renderCierre() {
  if (!me || !can('admin', 'fiscal')) { $('cBody').replaceChildren(); return; }
  if (!$('cDay').value) $('cDay').value = localDay(new Date().toISOString());
  const day = $('cDay').value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) { $('cBody').replaceChildren(card(el('div', 'Elige un día.', 'muted'))); return; }
  const live = dayReport(db, day), saved = (db.closings || []).find(c => c.day === day), out = [];
  if (saved) {
    const r = saved.report;
    out.push(card(el('b', `Cierre guardado: ${day}`), el('div', `Guardado el ${when(saved.at)} por ${saved.byName}`, 'muted'), ...reportLines(r, true).map(lineEl),
      button('Descargar informe', () => saveText(`cierre-${day}.txt`, reportLines(r, true).join('\n')))));
    if (r.count !== live.count || r.usd !== live.usd || r.voided !== live.voided || CUR.some(c => r.cash[c] !== live.cash[c]))
      out.push(card(el('div', 'Hubo cambios después del cierre (por ejemplo, anulaciones). El informe de abajo es el actual.', 'low')));
  } else if (can('admin')) out.push(card(el('b', 'Este día aún no está cerrado'), button('Guardar cierre de este día', () => saveClosing(day))));
  out.push(card(el('b', saved ? 'Informe actual' : `Informe del ${day}`), ...reportLines(live, false).map(lineEl),
    button('Descargar informe', () => saveText(`informe-${day}.txt`, reportLines(live, false).join('\n')))));
  $('cBody').replaceChildren(...out);
}
$('cDay').onchange = renderCierre;

function onSubmit(id, fn) { $(id).onsubmit = e => { e.preventDefault(); fn(); }; }

onSubmit('fProd', () => {
  const name = $('pName').value.trim(), cur = $('pCur').value, price = toUSD($('pPrice').value.trim(), cur), stock = Number($('pStock').value), cost = toUSD($('pCost').value.trim(), cur);
  if (cur !== 'USD' && !(db.rates[cur] > 0)) return say(`Falta la tasa de ${cur} (en Ajustes).`);
  if (!name || !isInt(price, 1) || !isInt(stock, 0) || (cost !== undefined && !isInt(cost, 0))) return say('Revisa los datos del producto.');
  if (commit(d => {
    if (d.products.some(p => p.name.toLowerCase() === name.toLowerCase())) throw new Error('Ya existe un producto con ese nombre');
    const np = {id: newId(), name, price, stock: 0, wstock: 0, b: 0, wb: 0, mt: Date.now(), ...(cost !== undefined ? {cost} : {})};
    d.products.push(np); bump(d, np, stock, 0);
    record(d, `Producto creado: ${name}, ${dual(price)}${cstr(cost)}, existencia ${stock}`);
  })) { $('fProd').reset(); $('pCur').value = cur; say('Producto guardado.'); }
});

onSubmit('fMove', () => {
  const id = $('mProd').value, qty = Number($('mQty').value), sign = Number($('mType').value), note = $('mNote').value.trim();
  if (!isInt(qty, 1) || !note) return say('Escribe una cantidad entera y el motivo.');
  if (commit(d => {
    const p = find(d, id), stock = p.stock + sign * qty;
    if (!isInt(stock, 0)) throw new Error('No hay existencia suficiente');
    if (me.role === 'almacenero' && sign !== 1) throw new Error('Tu rol solo registra entradas');
    bump(d, p, sign * qty, 0); record(d, `${sign > 0 ? 'Entrada' : 'Salida'}: ${qty} × ${p.name}. Motivo: ${note}`);
  }, null, ['admin'])) { $('fMove').reset(); say('Movimiento registrado.'); }
});

onSubmit('fCart', () => {
  const p = db.products.find(x => x.id === $('sProd').value), qty = Number($('sQty').value);
  if (!p || !isInt(qty, 1)) return say('Elige un producto y una cantidad entera.');
  const item = cart.find(i => i.id === p.id), wanted = qty + (item ? item.qty : 0);
  if (wanted > p.stock) return say('No hay existencia suficiente.');
  if (item) item.qty = wanted; else cart.push({id: p.id, name: p.name, price: p.price, qty});
  $('sQty').value = 1; render();
});

const TOL = 1; // tolerancia de redondeo: 1 centavo de USD
function payState() {
  const T = totalUSD(), rates = {USD: 1, CUP: db.rates.CUP, EUR: db.rates.EUR}, pays = [];
  let V = 0;
  for (const c of CUR) {
    const raw = $('pay' + c).value.trim(); if (!raw) continue;
    const amount = Math.round(Number(raw) * 100);
    if (!Number.isFinite(Number(raw)) || !isInt(amount, 0)) return {T, rates, pays, error: `Revisa el monto en ${c}.`};
    if (amount === 0) continue;
    if (!rates[c]) return {T, rates, pays, error: `Falta la tasa de ${c} (en Ajustes).`};
    pays.push({currency: c, amount}); V += amount / rates[c];
  }
  const short = V < T - TOL ? T - V : 0, cc = $('chg').value;
  if (!short && V - T > 0 && !rates[cc]) return {T, rates, pays, V, error: `Falta la tasa de ${cc} para dar el vuelto.`};
  const amt = short ? 0 : Math.round(Math.max(0, V - T) * rates[cc]);
  return {T, rates, pays, V, short, change: amt > 0 ? {currency: cc, amount: amt} : null};
}
const otherCur = (ps, usdCents) => CUR.filter(c => c !== 'USD' && ps.rates[c]).map(c => money(Math.round(usdCents * ps.rates[c]), c));
function renderPay() {
  const ps = payState();
  $('total').textContent = 'Total: ' + dual(ps.T);
  $('eq').textContent = ps.T && db.rates.CUP && db.rates.EUR ? '= ' + otherCur(ps, ps.T).join(' · ') : (ps.T ? 'Configura las tasas en Ajustes para cobrar en CUP o EUR.' : '');
  let info = '';
  if (ps.error) info = ps.error;
  else if (!ps.T) info = '';
  else if (!ps.pays.length) info = 'Escribe lo recibido en cada moneda.';
  else if (ps.short) info = `Falta: ${money(Math.round(ps.short), 'USD')}` + (otherCur(ps, ps.short).length ? ` (${otherCur(ps, ps.short).join(' · ')})` : '');
  else info = `Recibido: ${ps.pays.map(p => money(p.amount, p.currency)).join(' + ')}. ` + (ps.change ? `Vuelto: ${money(ps.change.amount, ps.change.currency)}` : 'Sin vuelto.');
  $('payInfo').textContent = info; $('payInfo2').textContent = info;
}
['payUSD', 'payCUP', 'payEUR', 'chg'].forEach(id => { $(id).oninput = renderPay; $(id).onchange = renderPay; });
document.querySelectorAll('#exact button').forEach(b => b.onclick = () => {
  const c = b.dataset.x, T = totalUSD(), r = c === 'USD' ? 1 : db.rates[c];
  if (!T) return say('Añade productos primero.');
  if (!r) return say(`Falta la tasa de ${c} (en Ajustes).`);
  for (const k of CUR) $('pay' + k).value = k === c ? (Math.round(T * r) / 100).toFixed(2) : '';
  renderPay();
});
$('sell').onclick = () => {
  if (!cart.length) return say('Añade al menos un producto.');
  const ps = payState();
  if (ps.error) return say(ps.error);
  if (!ps.pays.length) return say('Escribe lo recibido.');
  if (ps.short) return say('Falta cobrar ' + money(Math.round(ps.short), 'USD') + '.');
  const ok = commit(d => {
    if (d.rates.CUP !== ps.rates.CUP || d.rates.EUR !== ps.rates.EUR) throw new Error('Las tasas cambiaron. Revisa el cobro');
    const sh = myOpen(d); if (!sh) throw new Error('Necesitas un turno abierto a tu nombre. Ve a Turnos');
    const items = [];
    for (const i of cart) {
      const p = find(d, i.id);
      if (p.price !== i.price) throw new Error(`Cambió el precio de ${p.name}. Quítalo y añádelo otra vez`);
      if (i.qty > p.stock) throw new Error(`No hay suficiente ${p.name}`);
      bump(d, p, -i.qty, 0); items.push({...i, cost: Number.isSafeInteger(p.cost) ? p.cost : null});
    }
    const total = totalUSD();
    record(d, `Venta: ${cart.map(i => `${i.qty} × ${i.name}`).join(', ')}. Total ${money(total, 'USD')}. Cobrado: ${ps.pays.map(p => money(p.amount, p.currency)).join(' + ')}` +
      (ps.change ? `. Vuelto: ${money(ps.change.amount, ps.change.currency)}` : ''),
      {sale: {items, currency: 'USD', rate: 1, total, shift: sh.id, payments: ps.pays, change: ps.change, rates: {CUP: ps.rates.CUP, EUR: ps.rates.EUR}}});
  }, null, ['admin', 'cajero']);
  if (ok) {
    cart = []; for (const c of CUR) $('pay' + c).value = '';
    render(); say('Venta registrada.' + (ps.change ? ` Entrega ${money(ps.change.amount, ps.change.currency)} de vuelto.` : ''));
  }
};

onSubmit('fRate', () => {
  const CUP = Number($('rCUP').value), EUR = Number($('rEUR').value);
  if (!(CUP > 0 && EUR > 0)) return say('Las tasas deben ser mayores que cero.');
  if (commit(d => { d.rates = {CUP, EUR}; d.ratesMt = Date.now(); record(d, `Tasas por 1 USD: ${CUP} CUP, ${EUR} EUR`); })) say('Tasas guardadas.');
});

// ---------- Valor del inventario (solo administrador y fiscalizador) ----------
function renderValue() {
  if (!me || !can('admin', 'fiscal')) { $('invValue').replaceChildren(); return; }
  let local = 0, wh = 0, none = 0;
  for (const p of db.products) { if (Number.isSafeInteger(p.cost)) { local += p.stock * p.cost; wh += (p.wstock || 0) * p.cost; } else none++; }
  $('invValue').replaceChildren(card(el('b', 'Valor del inventario al costo'), el('div', `En el local: ${dual(local)}`), el('div', `En el almacén: ${dual(wh)}`),
    ...(none ? [el('div', `${none} producto(s) sin costo no se cuentan.`, 'low')] : [])));
}

// ---------- Almacén y envíos ----------
const shipments = d => d.shipments || [];
const shipDiff = items => stockDiffText(items.map(i => ({name: i.name, counted: i.got, system: i.sent})));
const SHIPST = {transit: 'En camino', received: 'Recibido', cancelled: 'Cancelado'};

onSubmit('fWIn', () => {
  const id = $('wProd').value, qty = Number($('wQty').value), sign = Number($('wType').value), note = $('wNote').value.trim();
  if (!isInt(qty, 1) || !note) return say('Escribe una cantidad entera y el motivo.');
  if (commit(d => {
    const p = find(d, id), w = (p.wstock || 0) + sign * qty;
    if (sign < 0 && me.role !== 'admin') throw new Error('Solo el administrador registra salidas');
    if (!isInt(w, 0)) throw new Error('No hay existencia suficiente en el almacén');
    bump(d, p, 0, sign * qty); record(d, `Almacén: ${sign > 0 ? 'entrada' : 'salida'} de ${qty} × ${p.name}. Motivo: ${note}`);
  }, null, ['admin', 'almacenero'])) { $('fWIn').reset(); say('Movimiento del almacén registrado.'); }
});

function shipForm(box) {
  const ps = db.products.filter(p => (p.wstock || 0) > 0);
  if (!ps.length) return say('No hay existencias en el almacén. Registra una entrada primero.');
  inlineForm(box, [...ps.map(p => [`${p.name} (en almacén: ${p.wstock})`, {type: 'number', min: '0', max: String(p.wstock), step: '1', value: '0'}]), ['Observación (opcional)', optional]], 'Enviar', vals => {
    const qtys = vals.slice(0, ps.length).map(Number), note = vals[ps.length];
    if (!qtys.every(n => isInt(n, 0)) || !qtys.some(n => n > 0)) return say('Escribe al menos una cantidad entera.');
    if (commit(d => {
      const items = [];
      ps.forEach((p0, i) => {
        if (qtys[i] <= 0) return;
        const p = find(d, p0.id);
        if (qtys[i] > (p.wstock || 0)) throw new Error(`No hay suficiente ${p.name} en el almacén`);
        bump(d, p, 0, -qtys[i]); items.push({id: p.id, name: p.name, qty: qtys[i]});
      });
      d.shipments = shipments(d);
      const no = d.shipments.length + 1;
      d.shipments.push({id: newId(), no, date: new Date().toISOString(), by: me.id, byName: me.name, status: 'transit', items, note, mt: Date.now()});
      record(d, `Envío nº ${no} preparado: ${items.map(i => `${i.qty} × ${i.name}`).join(', ')}${note ? '. Nota: ' + note : ''}`);
    }, null, ['admin', 'almacenero'])) say('Envío preparado. Quien lo reciba en el local debe confirmarlo.');
  });
}
$('newShip').onclick = () => shipForm($('shipBox'));

function recvShipForm(box, sh) {
  inlineForm(box, [...sh.items.map(i => [`Unidades recibidas: ${i.name}`, {type: 'number', min: '0', step: '1', value: ''}]), ['Observación (opcional)', optional]], 'Confirmar recepción', vals => {
    const counts = vals.slice(0, sh.items.length).map(Number), note = vals[sh.items.length];
    if (!counts.every(n => isInt(n, 0))) return say('Escribe cantidades enteras.');
    if (commit(d => {
      const s = shipments(d).find(x => x.id === sh.id);
      if (!s || s.status !== 'transit') throw new Error('Ese envío ya no está en camino');
      if (s.by === me.id) throw new Error('No puedes recibir un envío que preparaste tú');
      const items = s.items.map((it, i) => ({id: it.id, name: it.name, sent: it.qty, got: counts[i]}));
      for (const it of items) { const p = find(d, it.id); if (!isInt(p.stock + it.got, 0)) throw new Error('Cantidad no válida'); bump(d, p, it.got, 0); }
      s.mt = Date.now(); s.status = 'received'; s.received = {date: new Date().toISOString(), by: me.id, byName: me.name, items, note};
      record(d, `Envío nº ${s.no} recibido por ${me.name}: ${items.map(i => `${i.got} × ${i.name}`).join(', ')}. Diferencias: ${shipDiff(items)}${note ? '. Nota: ' + note : ''}`, {once: 'shipend:' + s.id});
    }, null, ['admin', 'cajero'])) say('Envío recibido. Las unidades ya están en el local.');
  });
}

function cancelShip(sh) {
  if (!confirm('¿Cancelar este envío? Las unidades volverán al almacén.')) return;
  if (commit(d => {
    const s = shipments(d).find(x => x.id === sh.id);
    if (!s || s.status !== 'transit') throw new Error('Ese envío ya no está en camino');
    if (s.by !== me.id && me.role !== 'admin') throw new Error('Solo quien lo preparó puede cancelarlo');
    for (const it of s.items) { const p = find(d, it.id); bump(d, p, 0, it.qty); }
    s.status = 'cancelled'; s.mt = Date.now();
    record(d, `Envío nº ${s.no} cancelado. Las unidades volvieron al almacén`, {once: 'shipend:' + s.id});
  }, null, ['admin', 'almacenero'])) say('Envío cancelado.');
}

function renderShip() {
  if (!me) { for (const id of ['wList', 'shipList']) $(id).replaceChildren(); return; }
  const mk = can('admin', 'almacenero'), seeW = can('admin', 'almacenero', 'fiscal');
  $('fWIn').hidden = !mk; $('shipNew').hidden = !mk; $('wHead').hidden = !seeW; $('wList').hidden = !seeW;
  $('wType').options[1].hidden = $('wType').options[1].disabled = !can('admin'); if (!can('admin')) $('wType').value = '1';
  const sel = $('wProd'), old = sel.value;
  sel.replaceChildren(...db.products.map(p => { const o = el('option', p.name); o.value = p.id; return o; }));
  if (db.products.some(p => p.id === old)) sel.value = old;
  $('wList').replaceChildren(...(seeW ? db.products : []).map(p => card(el('b', p.name), el('div', `Almacén: ${p.wstock || 0} · Local: ${p.stock}`, 'muted'))));
  $('shipList').replaceChildren(...shipments(db).slice().reverse().slice(0, 30).map(s => {
    const full = seeW || s.status !== 'transit';
    const c = card(el('b', `Envío nº ${s.no} · ${SHIPST[s.status]}`), el('div', `${when(s.date)} · preparado por ${s.byName}`, 'muted'),
      el('div', 'Productos: ' + s.items.map(i => (full ? `${i.qty} × ${i.name}` : i.name)).join(', ')));
    if (s.note) c.append(el('div', `Nota: ${s.note}`, 'muted'));
    if (s.received) {
      const dd = shipDiff(s.received.items);
      c.append(el('div', `Recibió ${s.received.byName}: ${s.received.items.map(i => `${i.got} × ${i.name}`).join(', ')}`), el('div', `Diferencias: ${dd}`, dd === 'sin diferencias' ? 'muted' : 'low'));
      if (s.received.note) c.append(el('div', `Nota de recepción: ${s.received.note}`, 'muted'));
    }
    if (s.status === 'transit') {
      if (can('admin', 'cajero') && s.by !== me.id) c.append(button('Recibir envío', b => recvShipForm(b, s)));
      if (can('admin', 'almacenero') && (s.by === me.id || can('admin'))) c.append(button('Cancelar envío', () => cancelShip(s)));
    }
    return c;
  }));
}

// ---------- Datos de prueba y borrado total ----------
function renderTest() {
  $('testBanner').hidden = !(me && db.testData);
  $('loadTest').hidden = !(can('admin') && !db.products.length && !shifts(db).length && !db.log.some(e => e.sale));
}
$('loadTest').onclick = async () => {
  if (!can('admin') || busy) return;
  const d0 = load();
  if (d0.products.length || shifts(d0).length || d0.log.some(e => e.sale)) return say('Solo se puede cargar en una app sin productos, turnos ni ventas.');
  busy = true;
  try {
    const users = [];
    for (const [name, role] of [['caja1', 'cajero'], ['caja2', 'cajero'], ['alma', 'almacenero'], ['fisca', 'fiscal']]) users.push(await makeUser(name, 'prueba123', role));
    if (commit(d => {
      if (d.products.length || shifts(d).length || d.log.some(e => e.sale)) throw new Error('Ya hay datos');
      for (const u of users) if (d.users.some(x => x.name.toLowerCase() === u.name.toLowerCase())) throw new Error(`Ya existe el usuario ${u.name}`);
      d.users.push(...users);
      if (d.rates.CUP === null && d.rates.EUR === null) { d.rates = {CUP: 100, EUR: 0.9}; d.ratesMt = Date.now(); }
      for (const [name, price, cost] of [['PRUEBA A', 250, 150], ['PRUEBA B', 100, 60]]) {
        const np = {id: newId(), name, price, stock: 0, wstock: 0, b: 0, wb: 0, mt: Date.now(), cost};
        d.products.push(np); bump(d, np, 20, 30);
      }
      d.testData = true;
      record(d, 'Datos de prueba cargados (usuarios caja1, caja2, alma y fisca con la contraseña prueba123)');
    })) say('Datos de prueba cargados. Los usuarios de prueba usan la contraseña prueba123.');
  } catch (e) { say('No se pudo cargar: ' + e.message); }
  finally { busy = false; }
};
$('wipe').onclick = () => inlineForm($('wipeBox'), [
  ['Tu contraseña de administrador', {type: 'password', maxLength: 100}],
  ['Escribe BORRAR para confirmar', {maxLength: 10}]
], 'Borrar todo', async ([pass, word]) => {
  if (!can('admin') || busy) return;
  if (word !== 'BORRAR') return say('Escribe BORRAR, con mayúsculas.');
  busy = true;
  try {
    const u = (load().users || []).find(x => x.id === me.id);
    if (!u || await hashPass(pass, u.salt) !== u.hash) return say('Contraseña incorrecta.');
    if (!confirm('ÚLTIMO AVISO: se borrarán TODOS los datos de este teléfono (usuarios, productos, ventas, turnos y cierres). ¿Continuar?')) return;
    if (commit(null, empty())) { logout(); say('Datos borrados. Crea el administrador para empezar.'); }
  } catch (e) { say('No se pudo borrar: ' + e.message); }
  finally { busy = false; }
});

$('exp').onclick = () => {
  if (broken) return say('No se pueden leer los datos guardados.');
  if (!can('admin') || !sameSession(load())) return logout();
  const a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(load())], {type: 'application/json'}));
  a.download = 'copia-inventario-' + new Date().toISOString().slice(0, 19).replace(/:/g, '-') + '.json';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
// ---------- Ayuda de primera vez ----------
// La primera vez que alguien abre una pantalla, ve una explicación abierta. Después queda un botón para volver a verla.
const HELPKEY = 'miInventario.help';
function helpSeen() { try { return JSON.parse(localStorage.getItem(HELPKEY) || '{}'); } catch (e) { return {}; } }
function helpSave(o) { try { localStorage.setItem(HELPKEY, JSON.stringify(o)); } catch (e) {} }
const HELP_TITLES = {venta: 'Cómo se vende', turnos: 'Cómo funcionan los turnos', cierre: 'Cómo funciona el cierre del día', envios: 'Cómo funciona el almacén y los envíos', inv: 'Cómo funciona el inventario', hist: 'Cómo funciona el historial', aj: 'Cómo funcionan los ajustes'};
function helpLines(tab, role) {
  const seller = role === 'admin' || role === 'cajero', adm = role === 'admin';
  const H = {
    venta: seller ? ['Aquí registras cada venta. Para vender necesitas un turno abierto a tu nombre: se abre en la pestaña Turnos.',
      'Paso a paso: 1) elige el producto y la cantidad y toca Añadir. 2) Escribe lo que te entrega el cliente en cada moneda (puedes combinar USD, CUP y EUR) o toca uno de los botones Exacto. 3) Si hay vuelto, elige en qué moneda lo das. 4) Toca Confirmar venta.',
      'La app te dice cuánto falta o cuánto debes dar de vuelto. Una venta confirmada no se puede editar: si hubo un error, ' + (adm ? 'puedes anularla en Historial.' : 'pide la anulación en Historial.')] : [],
    turnos: seller ? ['Aquí se abre, se entrega y se recibe el turno. Solo hay un turno activo a la vez.',
      'Iniciar turno: escribes el efectivo con que empiezas en cada moneda. Entregar turno: cuentas el efectivo y las unidades de cada producto, y la app guarda la diferencia con lo que esperaba. Recibir turno: cuentas el efectivo que te dan y empieza tu turno.',
      'Si la entrega viene de otro móvil, primero recibe su archivo en Ajustes → Recibir datos de otro móvil.'] : ['Aquí ves los turnos: quién los abrió, el efectivo esperado y el contado, y las diferencias de efectivo y de mercancía al entregarlos. Es solo de lectura.'],
    cierre: adm ? ['Aquí ves el informe de un día: ventas, total, costo y ganancia estimada, efectivo por moneda, vuelto, anulaciones, unidades vendidas y entregas de turno.',
      'Toca Guardar cierre de este día para dejarlo guardado. Solo se puede una vez por día y no se borra. También puedes descargar el informe como archivo de texto.'] : ['Aquí ves el informe de cada día y los cierres guardados por el administrador. Puedes descargarlos como archivo de texto.'],
    envios: adm ? ['Aquí manejas el almacén: registras entradas y salidas, preparas envíos al local y recibes los que llegan.',
      'Preparar envío: escribes cuántas unidades de cada producto salen del almacén. Queda En camino hasta que alguien en el local cuente lo que llegó. Lo que llegó se suma al local y se guarda la diferencia.']
      : role === 'almacenero' ? ['Aquí registras las entradas de mercancía al almacén y preparas los envíos al local.',
      'Preparar envío: escribes cuántas unidades de cada producto salen. Queda En camino hasta que alguien en el local cuente lo que llegó. Puedes cancelarlo mientras esté en camino.']
      : role === 'cajero' ? ['Aquí ves los envíos que vienen del almacén. Cuando llegue uno, toca Recibir envío, cuenta las unidades que llegaron y confirma.',
      'Lo que llegó se suma al local y se guarda la diferencia con lo que dijeron que enviaban.'] : ['Aquí ves las existencias del almacén y los envíos con sus diferencias. Es solo de lectura.'],
    inv: adm ? ['Aquí manejas los productos del local. Nuevo producto: nombre, precio, costo (opcional) y existencia inicial. Puedes escribir el precio y el costo en CUP, USD o EUR.',
      'Ajuste de existencias: entradas o salidas con su motivo. Editar cambia el nombre, el precio y el costo. Aquí ves el costo, la ganancia por unidad y el valor del inventario. La app avisa cuando quedan 5 o menos.']
      : role === 'fiscal' ? ['Aquí ves las existencias del local y del almacén, los costos, la ganancia por unidad y el valor del inventario. Es solo de lectura.']
      : ['Aquí ves cuántas unidades hay de cada producto' + (role === 'almacenero' ? ', en el local y en el almacén' : ' en el local') + '. Cuando quedan 5 o menos, la app lo avisa.'],
    hist: role === 'fiscal' ? ['Aquí está el registro de todo lo que ocurre en la app y no se puede borrar. Puedes añadir una observación o un conteo con el formulario de arriba.']
      : adm ? ['Aquí está el registro de todo lo que ocurre en la app y no se puede borrar. Para anular una venta, toca Anular venta e indica el motivo: la mercancía vuelve al inventario. Si un cajero pidió la anulación, la verás marcada.']
      : role === 'cajero' ? ['Aquí ves solo tus propios movimientos. Si una venta tuya tuvo un error, toca Pedir anulación e indica el motivo. El administrador decide.'] : ['Aquí ves solo tus propios movimientos.'],
    aj: ['Aquí cierras sesión y sincronizas con otros móviles. Enviar mis datos manda un archivo con todo lo de este móvil; Recibir datos de otro móvil lo junta con lo que ya tienes. Sincroniza al empezar y al terminar el día.']
  };
  const out = H[tab] || [];
  if (tab === 'aj' && adm) out.push('Como administrador también creas usuarios, guardas las tasas de cambio, descargas copias de seguridad y puedes borrar todos los datos.');
  return out;
}
function renderHelp(tab) {
  const sec = document.getElementById(tab); if (!sec || !me) return;
  const old = sec.querySelector(':scope > .help'); if (old) old.remove();
  const lines = helpLines(tab, me.role); if (!lines.length) return;
  const seen = helpSeen(), mine = seen[me.id] || {}, first = !mine[tab];
  if (first) { mine[tab] = 1; seen[me.id] = mine; helpSave(seen); }
  const box = el('div', undefined, 'card help'), body = el('div'), toggle = el('button', 'ℹ Cómo funciona esta pantalla', 'alt hb');
  toggle.type = 'button'; toggle.style.marginTop = '0';
  lines.forEach(t => body.append(el('p', t)));
  const ok = el('button', 'Entendido', 'hb'); ok.type = 'button'; ok.onclick = () => { body.hidden = true; };
  body.append(ok); body.hidden = !first;
  toggle.onclick = () => { body.hidden = !body.hidden; };
  box.append(el('b', HELP_TITLES[tab]), el('div', undefined), toggle, body);
  box.children[1].style.height = '8px';
  sec.querySelector('h1').after(box);
}
$('themeSel').onchange = () => {
  if (!me) return;
  const t = themes(), name = applyTheme($('themeSel').value); t[me.id] = name; t._last = name;
  try { localStorage.setItem(THEMEKEY, JSON.stringify(t)); } catch (e) {}
};
applyTheme(themeFor(null));
$('helpReset').onclick = () => { if (!me) return; const o = helpSeen(); delete o[me.id]; helpSave(o); say('Las ayudas se mostrarán otra vez, abiertas, la próxima vez que abras cada pantalla.'); };

// ---------- Sincronización sin servidor ----------
// Cada móvil guarda todo. Un paquete es una copia completa; al recibirlo se UNE con lo local:
// el registro se une por identificador, las existencias se recalculan sumando diferencias,
// y los demás datos (productos, usuarios, tasas, turnos, envíos) se quedan con la versión más reciente.
const SYNC_KIND = 'mi-inventario-sync';
const ALL_ROLES = Object.keys(ROLES);
const jstr = x => JSON.stringify(x);
const newer = (x, y, mt) => { const a = mt(x) || 0, b = mt(y) || 0; if (a !== b) return a > b ? x : y; return jstr(x) >= jstr(y) ? x : y; };
function unionBy(A, B, key, mt) { const m = new Map(); for (const x of [...A, ...B]) { const k = key(x), o = m.get(k); m.set(k, o ? newer(o, x, mt) : x); } return [...m.values()]; }
const byStart = (x, y) => (x.start < y.start ? -1 : x.start > y.start ? 1 : x.id < y.id ? -1 : 1);
function mergeDbs(a, b) {
  const A = structuredClone(a), B = structuredClone(b), out = {version: 1, syncId: A.syncId};
  const rp = newer({r: A.rates, mt: A.ratesMt}, {r: B.rates, mt: B.ratesMt}, x => x.mt);
  out.rates = rp.r; out.ratesMt = rp.mt || 0;
  if (A.users || B.users) out.users = unionBy(A.users || [], B.users || [], u => u.id, u => u.mt);
  if (A.testData || B.testData) out.testData = true;
  const logs = unionBy(A.log, B.log, e => e.id, () => 0);
  if (A.shifts || B.shifts) {
    const sh = unionBy(A.shifts || [], B.shifts || [], s => s.id, s => s.mt).sort(byStart);
    const act = sh.filter(s => s.status !== 'closed').sort(byStart), keep = act[act.length - 1];
    for (const s of act) if (s !== keep) {
      s.status = 'closed'; s.conflict = true; s.end = s.end || s.start; s.mt = (s.mt || 0) + 1;
      if (!logs.some(e => e.id === 'conf-' + s.id)) logs.push({id: 'conf-' + s.id, date: s.start, conflict: true,
        text: `Aviso de sincronización: el turno de ${s.name} (inicio ${new Date(s.start).toLocaleString('es')}) se cerró automáticamente porque otro móvil tenía otro turno activo. Revisa su efectivo y su mercancía.`});
    }
    out.shifts = sh;
  }
  if (A.shipments || B.shipments) out.shipments = unionBy(A.shipments || [], B.shipments || [], s => s.id, s => s.mt).sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.id < y.id ? -1 : 1));
  if (A.closings || B.closings) out.closings = unionBy(A.closings || [], B.closings || [], c => c.day, c => -Date.parse(c.at)).sort((x, y) => (x.day < y.day ? -1 : 1));
  logs.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : x.id < y.id ? -1 : 1));
  for (let pass = 0; pass < logs.length; pass++) { // una anulación o solicitud va después de su venta
    const idx = new Map(logs.map((e, i) => [e.id, i])); let moved = false;
    for (let i = 0; i < logs.length; i++) {
      const e = logs[i], r = (e.void && e.void.rid) || (e.request && e.request.rid), t = r === undefined ? undefined : idx.get(r);
      if (t !== undefined && t > i) { logs.splice(i, 1); logs.splice(t, 0, e); moved = true; break; }
    }
    if (!moved) break;
  }
  const idx = new Map(logs.map((e, i) => [e.id, i]));
  for (const e of logs) for (const k of ['void', 'request']) if (e[k] && idx.has(e[k].rid)) e[k].ref = idx.get(e[k].rid);
  out.log = logs;
  const acc = new Map(), seen = new Set();
  for (const e of logs) {
    if (!e.st) continue;
    if (e.once) { if (seen.has(e.once)) continue; seen.add(e.once); }
    for (const s of e.st) { const o = acc.get(s.p) || {l: 0, w: 0}; o.l += s.l || 0; o.w += s.w || 0; acc.set(s.p, o); }
  }
  out.products = unionBy(A.products, B.products, p => p.id, p => p.mt).map(p => { const o = acc.get(p.id) || {l: 0, w: 0}; return {...p, stock: (p.b || 0) + o.l, wstock: (p.wb || 0) + o.w}; });
  return out;
}
function importSync(text) {
  let pkg; try { pkg = JSON.parse(text); } catch (e) { throw new Error('El archivo no se puede leer.'); }
  if (!pkg || pkg.kind !== SYNC_KIND || !valid(pkg.db)) throw new Error('Ese archivo no es un paquete de sincronización válido.');
  const inc = structuredClone(pkg.db); migrate(inc);
  if (broken) throw new Error('Los datos de este móvil no se pueden leer. Restaura una copia primero.');
  const local = load();
  if (!hasUsers(local) && !local.products.length && !local.log.length) { // móvil nuevo: adopta los datos recibidos
    if (!hasUsers(inc)) throw new Error('El paquete no tiene usuarios.');
    if (!commit(null, inc, ALL_ROLES)) return;
    markSync('in'); logout(); say('Datos recibidos. Entra con tu usuario y contraseña.'); return;
  }
  if (!me) throw new Error('Entra con tu usuario primero.');
  if (local.syncId !== inc.syncId) throw new Error('Este paquete viene de otra instalación (otros datos). No se puede unir con los de este móvil.');
  const merged = mergeDbs(local, inc);
  if (!valid(merged)) throw new Error('No se pudo unir: los datos no son compatibles.');
  const before = new Set(local.log.map(e => e.id)), added = merged.log.filter(e => !before.has(e.id));
  if (!commit(null, merged, ALL_ROLES)) return;
  markSync('in');
  if (!sameSession(db)) { logout(); say('Datos unidos. Tu usuario cambió: entra otra vez.'); return; }
  const neg = merged.products.some(p => p.stock < 0 || (p.wstock || 0) < 0), conf = added.some(e => e.conflict);
  say(added.length ? `Datos unidos: ${added.length} registro(s) nuevo(s), ${added.filter(e => e.sale).length} venta(s).` : 'No había nada nuevo en ese paquete.')
  if (neg || conf) say($('msg').textContent + (conf ? ' Atención: hubo turnos en conflicto (mira el Historial).' : '') + (neg ? ' Atención: hay existencias negativas, revisa el Stock.' : ''));
}
function markSync(k) {
  try { const o = JSON.parse(localStorage.getItem('miInventario.sync') || '{}'); o[k] = new Date().toISOString(); localStorage.setItem('miInventario.sync', JSON.stringify(o)); } catch (e) {}
  showSync();
}
function showSync() {
  let o = {}; try { o = JSON.parse(localStorage.getItem('miInventario.sync') || '{}'); } catch (e) {}
  const t = k => (o[k] ? new Date(o[k]).toLocaleString('es') : 'nunca');
  $('syncInfo').textContent = `Último envío: ${t('out')} · Última recepción: ${t('in')}`;
}
function packageText() { return jstr({kind: SYNC_KIND, v: 1, at: new Date().toISOString(), by: me.name, db: load()}); }
const stamp = () => new Date().toISOString().slice(0, 19).replace(/:/g, '-');
function saveBlob(name, text, type) {
  const a = el('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function syncReady() { if (broken) { say('No se pueden leer los datos guardados.'); return false; } if (!sameSession(load())) { logout(); return false; } return true; }
$('syncSend').onclick = async () => {
  if (!syncReady()) return;
  const text = packageText(), name = `datos-inventario-${stamp()}.json`;
  let file; try { file = new File([text], name, {type: 'application/json'}); } catch (e) {}
  if (file && navigator.canShare && navigator.canShare({files: [file]})) {
    try { await navigator.share({files: [file], title: 'Datos del inventario'}); markSync('out'); say('Datos enviados.'); return; }
    catch (e) { if (e && e.name === 'AbortError') return; }
  }
  saveBlob(name, text, 'application/json'); markSync('out'); say('Se guardó el archivo. Envíalo por WhatsApp u otra vía.');
};
$('syncSave').onclick = () => {
  if (!syncReady()) return;
  saveBlob(`datos-inventario-${stamp()}.json`, packageText(), 'application/json'); markSync('out'); say('Archivo guardado en este móvil.');
};
$('imp').onchange = $('imp2').onchange = $('syncIn').onchange = async event => {
  const input = event.target, file = input.files[0]; if (!file) return;
  try {
    const text = await file.text();
    let data; try { data = JSON.parse(text); } catch (e) { throw new Error('El archivo no es válido.'); }
    if (data && data.kind === SYNC_KIND) importSync(text);
    else if (input.id === 'syncIn') throw new Error('Ese archivo es una copia de seguridad, no un paquete de sincronización.');
    else {
      if (!valid(data)) throw new Error('El archivo no es una copia válida.');
      if (confirm('Esto reemplazará TODOS los datos actuales. ¿Continuar?') && commit(null, data)) { logout(); say('Copia restaurada. Entra con un usuario de esa copia.'); }
    }
  } catch (e) { say(e.message || 'El archivo no es una copia válida.'); }
  input.value = '';
};

document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  db = load(); if (!sameSession(db)) return logout();
  if (TABS[me.role].includes(b.dataset.t)) show(b.dataset.t);
});

$('uRole').replaceChildren(...Object.entries(ROLES).map(([v, t]) => { const o = el('option', t); o.value = v; return o; }));
$('uRole').value = 'cajero';
let busy = false;
onSubmit('fLogin', async () => {
  if (busy) return;
  const name = $('lUser').value.trim(), pass = $('lPass').value, d = load();
  if (broken) return say('Restaura una copia válida.');
  busy = true;
  try {
    if (!hasUsers(d)) {
      if (!name || pass.length < 6) return say('Escribe un usuario y una contraseña de 6 caracteres o más.');
      if (pass !== $('lPass2').value) return say('Las contraseñas no coinciden.');
      const u = await makeUser(name, pass, 'admin');
      if (!commit(x => { if (hasUsers(x)) throw new Error('Ya hay un administrador'); x.users = [u]; record(x, `Administrador creado: ${name}`); })) return;
      me = {...u};
    } else {
      const u = d.users.find(x => x.name.toLowerCase() === name.toLowerCase() && x.active);
      if (!u || await hashPass(pass, u.salt) !== u.hash) return say('Usuario o contraseña incorrectos.');
      me = {...u}; db = d;
    }
    $('fLogin').reset(); $('msg').hidden = true; render(); show(TABS[me.role][0]);
  } catch (e) { say('No se pudo entrar: ' + e.message); }
  finally { busy = false; }
});
$('logout').onclick = logout;

onSubmit('fUser', async () => {
  const name = $('uName').value.trim(), pass = $('uPass').value, role = $('uRole').value;
  if (!can('admin') || busy) return;
  if (!name || pass.length < 6) return say('Escribe un usuario y una contraseña de 6 caracteres o más.');
  busy = true;
  try {
    const u = await makeUser(name, pass, role);
    if (commit(d => {
      if (d.users.some(x => x.name.toLowerCase() === name.toLowerCase())) throw new Error('Ese usuario ya existe');
      d.users.push(u); record(d, `Usuario creado: ${name} (${ROLES[role]})`);
    })) { $('fUser').reset(); $('uRole').value = 'cajero'; say('Usuario creado.'); }
  } catch (e) { say('No se pudo crear: ' + e.message); }
  finally { busy = false; }
});

onSubmit('fObs', () => {
  const text = $('obs').value.trim(); if (!text) return;
  if (commit(d => record(d, 'Observación: ' + text), null, ['fiscal'])) { $('fObs').reset(); say('Observación registrada.'); }
});
addEventListener('storage', () => { broken = false; db = load(); if (me && !sameSession(db)) logout(); else render(); });
render();
if (broken) say('No se pueden leer los datos guardados. No se han borrado.');
// ---------- Ojito para ver la contraseña ----------
const EYE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/><path d="M3 3l18 18"/></svg>';
function addEyes() {
  document.querySelectorAll('input[type=password]').forEach(inp => {
    if (inp.dataset.eye) return;
    inp.dataset.eye = '1';
    const wrap = document.createElement('div'); wrap.className = 'pw';
    inp.parentNode.insertBefore(wrap, inp); wrap.append(inp);
    const b = document.createElement('button'); b.type = 'button'; b.className = 'eye'; b.innerHTML = EYE;
    b.setAttribute('aria-label', 'Mostrar contraseña');
    b.onclick = () => { const show = inp.type === 'password'; inp.type = show ? 'text' : 'password'; b.innerHTML = show ? EYE_OFF : EYE; b.setAttribute('aria-label', show ? 'Ocultar contraseña' : 'Mostrar contraseña'); };
    wrap.append(b);
  });
}
addEyes();
new MutationObserver(addEyes).observe(document.body, {childList: true, subtree: true});
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => say('No se pudo activar el modo sin conexión.'));

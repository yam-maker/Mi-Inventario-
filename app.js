'use strict';
const KEY = 'miInventario.v1';
const $ = id => document.getElementById(id);
const empty = () => ({version: 1, rates: {CUP: null, EUR: null}, products: [], log: []});

// El dinero se guarda en centavos (enteros) para evitar errores de decimales.
const isInt = (n, min) => Number.isSafeInteger(n) && n >= min;
const isRate = r => r === null || (Number.isFinite(r) && r > 0);
function valid(d) {
  return !!d && d.version === 1 && !!d.rates && isRate(d.rates.CUP) && isRate(d.rates.EUR) &&
    Array.isArray(d.products) && d.products.every(p => p && typeof p.id === 'string' &&
      typeof p.name === 'string' && isInt(p.price, 1) && isInt(p.stock, 0)) &&
    new Set(d.products.map(p => p.id)).size === d.products.length &&
    Array.isArray(d.log) && d.log.every(e => e && typeof e.date === 'string' && typeof e.text === 'string');
}

let broken = false;
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return empty();
    const d = JSON.parse(raw);
    if (valid(d)) return d;
  } catch (e) {}
  broken = true; // no sobrescribir datos que no se pudieron leer
  return empty();
}
let db = load();
let cart = [];

function say(text) { $('msg').textContent = text; $('msg').hidden = false; clearTimeout(say.t); say.t = setTimeout(() => $('msg').hidden = true, 5000); }

// Aplica un cambio sobre una copia; solo se acepta si se pudo guardar.
function commit(change, restoring) {
  if (broken && !restoring) { say('No se pueden leer los datos guardados. Restaura una copia en Ajustes.'); return false; }
  try {
    const next = restoring ? restoring : load();
    if (!restoring && broken) throw new Error('Datos ilegibles');
    if (change) change(next);
    localStorage.setItem(KEY, JSON.stringify(next));
    db = next; broken = false; render(); return true;
  } catch (e) { say('No se guardó: ' + e.message); return false; }
}
const record = (d, text, extra) => d.log.push({date: new Date().toISOString(), text, ...extra});
const money = (cents, cur) => (cents / 100).toFixed(2) + ' ' + cur;
const find = (d, id) => { const p = d.products.find(x => x.id === id); if (!p) throw new Error('El producto no existe'); return p; };
const rate = (d, cur) => cur === 'USD' ? 1 : d.rates[cur];
const totalUSD = () => cart.reduce((s, i) => s + i.price * i.qty, 0);

function el(tag, text, cls) { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; }
function card(...children) { const c = el('div', undefined, 'card'); c.append(...children); return c; }

function render() {
  for (const id of ['sProd', 'mProd']) {
    const s = $(id), old = s.value;
    s.replaceChildren(...db.products.map(p => { const o = el('option', `${p.name} (quedan ${p.stock})`); o.value = p.id; return o; }));
    if (db.products.some(p => p.id === old)) s.value = old;
  }
  $('list').replaceChildren(...db.products.map(p => card(el('b', p.name), el('div', money(p.price, 'USD')),
    el('div', `Existencia: ${p.stock}${p.stock <= 5 ? ' · poca existencia' : ''}`, p.stock <= 5 ? 'low' : 'muted'))));
  if (!db.products.length) $('list').append(el('p', 'Aún no hay productos. Añade el primero arriba.', 'muted'));
  $('cart').replaceChildren(...cart.map((i, n) => {
    const b = el('button', 'Quitar', 'alt'); b.type = 'button'; b.onclick = () => { cart.splice(n, 1); render(); };
    const row = el('div', undefined, 'row'); row.append(el('span', `${i.qty} × ${i.name} = ${money(i.price * i.qty, 'USD')}`), b); return card(row);
  }));
  const cur = $('cur').value, r = rate(db, cur);
  $('total').textContent = r ? 'Total: ' + money(Math.round(totalUSD() * r), cur) : `Falta la tasa de ${cur} (en Ajustes)`;
  $('log').replaceChildren(...db.log.slice(-100).reverse().map(e => card(el('div', new Date(e.date).toLocaleString('es'), 'muted'), el('div', e.text))));
  $('rCUP').value = db.rates.CUP ?? ''; $('rEUR').value = db.rates.EUR ?? '';
}

function onSubmit(id, fn) { $(id).onsubmit = e => { e.preventDefault(); fn(); }; }

onSubmit('fProd', () => {
  const name = $('pName').value.trim(), price = Math.round(Number($('pPrice').value) * 100), stock = Number($('pStock').value);
  if (!name || !isInt(price, 1) || !isInt(stock, 0)) return say('Revisa los datos del producto.');
  if (commit(d => {
    if (d.products.some(p => p.name.toLowerCase() === name.toLowerCase())) throw new Error('Ya existe un producto con ese nombre');
    d.products.push({id: Date.now().toString(36) + Math.random().toString(36).slice(2), name, price, stock});
    record(d, `Producto creado: ${name}, ${money(price, 'USD')}, existencia ${stock}`);
  })) { $('fProd').reset(); say('Producto guardado.'); }
});

onSubmit('fMove', () => {
  const id = $('mProd').value, qty = Number($('mQty').value), sign = Number($('mType').value), note = $('mNote').value.trim();
  if (!isInt(qty, 1) || !note) return say('Escribe una cantidad entera y el motivo.');
  if (commit(d => {
    const p = find(d, id), stock = p.stock + sign * qty;
    if (!isInt(stock, 0)) throw new Error('No hay existencia suficiente');
    p.stock = stock; record(d, `${sign > 0 ? 'Entrada' : 'Salida'}: ${qty} × ${p.name}. Motivo: ${note}`);
  })) { $('fMove').reset(); say('Movimiento registrado.'); }
});

onSubmit('fCart', () => {
  const p = db.products.find(x => x.id === $('sProd').value), qty = Number($('sQty').value);
  if (!p || !isInt(qty, 1)) return say('Elige un producto y una cantidad entera.');
  const item = cart.find(i => i.id === p.id), wanted = qty + (item ? item.qty : 0);
  if (wanted > p.stock) return say('No hay existencia suficiente.');
  if (item) item.qty = wanted; else cart.push({id: p.id, name: p.name, price: p.price, qty});
  $('sQty').value = 1; render();
});

$('sell').onclick = () => {
  if (!cart.length) return say('Añade al menos un producto.');
  const cur = $('cur').value, shown = rate(db, cur);
  if (!shown) return say('Configura la tasa en Ajustes.');
  const ok = commit(d => {
    if (rate(d, cur) !== shown) throw new Error('La tasa cambió. Revisa el total');
    for (const i of cart) {
      const p = find(d, i.id);
      if (p.price !== i.price) throw new Error(`Cambió el precio de ${p.name}. Quítalo y añádelo otra vez`);
      if (i.qty > p.stock) throw new Error(`No hay suficiente ${p.name}`);
      p.stock -= i.qty;
    }
    const total = Math.round(totalUSD() * shown);
    record(d, `Venta: ${cart.map(i => `${i.qty} × ${i.name}`).join(', ')}. Cobrado ${money(total, cur)} (tasa ${shown} por USD)`,
      {sale: {items: cart.map(i => ({...i})), currency: cur, rate: shown, total}});
  });
  if (ok) { cart = []; render(); say('Venta registrada.'); }
};
$('cur').onchange = render;

onSubmit('fRate', () => {
  const CUP = Number($('rCUP').value), EUR = Number($('rEUR').value);
  if (!(CUP > 0 && EUR > 0)) return say('Las tasas deben ser mayores que cero.');
  if (commit(d => { d.rates = {CUP, EUR}; record(d, `Tasas por 1 USD: ${CUP} CUP, ${EUR} EUR`); })) say('Tasas guardadas.');
});

$('exp').onclick = () => {
  if (broken) return say('No se pueden leer los datos guardados.');
  const a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(load())], {type: 'application/json'}));
  a.download = 'copia-inventario-' + new Date().toISOString().slice(0, 19).replace(/:/g, '-') + '.json';
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
$('imp').onchange = async () => {
  const file = $('imp').files[0]; if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!valid(data)) throw new Error();
    if (confirm('Esto reemplazará TODOS los datos actuales. ¿Continuar?') && commit(null, data)) { cart = []; render(); say('Copia restaurada.'); }
  } catch (e) { say('El archivo no es una copia válida.'); }
  $('imp').value = '';
};

document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('section').forEach(s => s.classList.toggle('on', s.id === b.dataset.t));
  document.querySelectorAll('nav button').forEach(x => x === b ? x.setAttribute('aria-current', 'page') : x.removeAttribute('aria-current'));
  scrollTo(0, 0);
});
addEventListener('storage', () => { broken = false; db = load(); render(); });
render();
if (broken) say('No se pueden leer los datos guardados. No se han borrado.');
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => say('No se pudo activar el modo sin conexión.'));

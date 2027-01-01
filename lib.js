// Biblioteca: libros y notas. Se guarda en este dispositivo (IndexedDB) y se copia a un repositorio privado de GitHub.
{
const $ = i => document.getElementById(i);
const el = (tag, p = {}, ...kids) => { const e = document.createElement(tag); for (const k in p) k === 'aria' ? Object.entries(p.aria).forEach(([a, v]) => e.setAttribute('aria-' + a, v)) : e[k] = p[k]; e.append(...kids.filter(k => k != null)); return e; };
const STATES = ['Por leer', 'Leyendo', 'Leído'], CATS = ['Desarrollo personal', 'Psicología', 'Filosofía', 'Comunicación', 'Negocios', 'Historia', 'Ciencia', 'Ficción'];
const PAL = ['#7a1f2b', '#1e5b4f', '#1f3a8a', '#b8401c', '#4b2e83', '#1a1a1d', '#3f4f1f', '#0c6b85', '#8a4b08', '#8c2f63'];
const NOTES = [['phrase', 'El libro en una frase'], ['learned', 'Lo que aprendí'], ['apply', 'Lo que voy a aplicar'], ['chapters', 'Notas por capítulo'], ['quotes', 'Frases que me marcaron']];
const D = {books: {}}, IMG = new Map, V = {seg: 'all', q: '', st: '', cat: ''}; let cfg = {}, cur = null, ready;

// --- almacenamiento local ---
const db = new Promise((ok, no) => { const r = indexedDB.open('biblioteca', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
const kv = async (mode, f) => { const d = await db; return new Promise((ok, no) => { const t = d.transaction('kv', mode), r = f(t.objectStore('kv')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); };
const get = k => kv('readonly', s => s.get(k)), put = (k, v) => kv('readwrite', s => s.put(v, k));
const today = () => { const d = new Date; return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const alive = () => Object.values(D.books).filter(b => !b.del);

let wt; const persist = () => put('data', {books: D.books}).catch(e => { console.error(e); state('bad', 'No se pudo guardar en este dispositivo'); });
// cada campo lleva la fecha de su último cambio: así se unen los cambios de dos dispositivos
function set(b, k, v) { const now = Math.max(Date.now(), (b.f[k] || 0) + 1); b[k] = v; b.f[k] = now; persist(); clearTimeout(wt); wt = setTimeout(sync, 2500); if (cfg.token) state('', 'Guardando…'); }
function create(p) { const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7), b = D.books[id] = {id, f: {}}; for (const [k, v] of Object.entries({title: '', author: '', status: 'Por leer', cat: '', added: today(), ...p})) set(b, k, v); return b; }
function merge(into, from) {
  let n = 0;
  for (const [id, r] of Object.entries(from || {})) {
    if (!r || typeof r !== 'object' || !r.f || !/^[\w-]{1,60}$/.test(id)) continue;
    const b = into[id] ||= {id, f: {}};
    for (const k in r.f) if (!['id', 'f', '__proto__'].includes(k) && r.f[k] > (b.f[k] || 0)) { b[k] = r[k]; b.f[k] = r.f[k]; n++; }
  }
  return n;
}
const sorted = o => Array.isArray(o) ? o.map(sorted) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map(k => [k, sorted(o[k])])) : o;
const dump = books => JSON.stringify(sorted({version: 1, books}), null, 1);

// --- copia en GitHub ---
const api = async (path, o = {}) => fetch('https://api.github.com/repos/' + cfg.repo + path, {cache: 'no-store', ...o, headers: {Authorization: 'Bearer ' + cfg.token, Accept: o.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28'}});
const fail = r => { const e = new Error('HTTP ' + r.status); e.status = r.status; return e; };
const b64 = s => { const u = new TextEncoder().encode(s); let t = ''; for (let i = 0; i < u.length; i += 8192) t += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(t); };
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
const state = (c, t) => { $('state').className = c; $('state').textContent = t; };
const idle = () => cfg.token ? state('ok', 'Guardado en GitHub') : state('', 'Solo en este dispositivo');
let busy = null, again = false;
function sync() {
  if (!cfg.token) { idle(); return Promise.resolve(false); }
  if (busy) { again = true; return busy; }
  return busy = (async () => {
    state('', 'Guardando…');
    try { await round(0); cfg.last = Date.now(); await put('cfg', cfg); idle(); return true; }
    catch (e) { console.warn(e); if (![401, 403, 404].includes(e.status) && navigator.onLine) { clearTimeout(wt); wt = setTimeout(sync, 15000); } state('bad', e.status === 401 ? 'La llave de GitHub venció. Toca para cambiarla' : e.status === 403 || e.status === 404 ? 'GitHub no dio acceso. Toca para revisar' : navigator.onLine ? 'No se pudo copiar a GitHub. Toca para revisar' : 'Sin conexión. Se copia al volver'); return false; }
    finally { busy = null; if (again) { again = false; clearTimeout(wt); wt = setTimeout(sync, 800); } }
  })();
}
async function putFile(path, body, n = 0) { const w = await api(path, {method: 'PUT', body: JSON.stringify(body)}); if (w.status === 409 && n < 3) { await new Promise(r => setTimeout(r, 600 * (n + 1))); return putFile(path, body, n + 1); } return w; }
async function round(n) {
  const r = await api('/contents/datos.json'); let sha, old = null;
  if (r.ok) { const j = await r.json(); sha = j.sha; if (j.content) old = unb64(j.content); else { const q = await api('/contents/datos.json', {raw: true}); if (!q.ok) throw fail(q); old = await q.text(); } }
  else if (r.status !== 404) throw fail(r);
  else { const q = await api(''); if (!q.ok) throw fail(q); }
  // si el archivo remoto está dañado, JSON.parse falla y no se sobrescribe
  if (old != null && merge(D.books, JSON.parse(old).books)) { await persist(); render(); if (cur && !$('d-b').contains(document.activeElement)) sheetBook(cur); }
  const up = new Set(await get('up') || []);
  for (const b of Object.values(D.books)) if (b.img && !b.del) {
    const key = b.id + '-' + b.img;
    if (!IMG.has(key)) { const q = await api(`/contents/portadas/${key}.jpg`); if (q.ok) { const j = await q.json(); IMG.set(key, 'data:image/jpeg;base64,' + j.content.replace(/\s/g, '')); await put('img:' + key, IMG.get(key)); up.add(key); render(); } }
    else if (!up.has(key)) { const q = await putFile(`/contents/portadas/${key}.jpg`, {message: 'Portada', content: IMG.get(key).split(',')[1]}); if (!q.ok && q.status !== 422) throw fail(q); up.add(key); }
  }
  await put('up', [...up]);
  const now = dump(D.books); if (now === old || (old == null && !Object.keys(D.books).length)) return;
  const w = await api('/contents/datos.json', {method: 'PUT', body: JSON.stringify({message: `Biblioteca: ${alive().length} libros`, content: b64(now), ...(sha && {sha})})});
  if ((w.status === 409 || w.status === 422) && n < 3) { await new Promise(r => setTimeout(r, 600 * (n + 1))); return round(n + 1); }
  if (!w.ok) throw fail(w);
}

// --- portadas ---
const hash = s => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
function cover(b) {
  const c = el('div', {className: 'cv'}), t = b.title || 'Sin título', long = Math.max(...t.split(/[\s-]+/).map(w => w.length)), fs = Math.max(8, Math.min(22, 122 / long, t.length > 45 ? 11 : t.length > 26 ? 15 : 22));
  c.style.setProperty('--c', PAL[hash(t) % PAL.length]);
  c.append(el('div', {className: 't', textContent: t, style: `font-size:${fs}cqw`}), el('div', {className: 'a', textContent: b.author || ''}));
  const src = b.img ? IMG.get(b.id + '-' + b.img) : /^https:\/\/covers\.openlibrary\.org\//.test(b.url || '') ? b.url : '';
  if (src) { const i = el('img', {alt: '', loading: 'lazy', src}); i.onerror = () => i.remove(); c.append(i); }
  return c;
}
async function setImage(b, blob) {
  const u = URL.createObjectURL(blob), i = new Image; i.src = u;
  try { await i.decode(); } finally { URL.revokeObjectURL(u); }
  const s = Math.min(1, 480 / i.width, 900 / i.height), c = el('canvas', {width: Math.round(i.width * s), height: Math.round(i.height * s)}), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(i, 0, 0, c.width, c.height);
  const v = Date.now(), key = b.id + '-' + v; IMG.set(key, c.toDataURL('image/jpeg', .82)); await put('img:' + key, IMG.get(key)); set(b, 'img', v);
}

// --- vista general ---
const year = b => b.status === 'Leído' ? (b.end || '').slice(0, 4) || 'Sin fecha' : '';
const norm = s => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(), num = n => n + (n === 1 ? ' libro' : ' libros');
const byNew = (a, b) => (b.end || b.start || b.added || '').localeCompare(a.end || a.start || a.added || '') || a.title.localeCompare(b.title);
const lastRev = b => (b.reviews || []).reduce((m, r) => r.d > m ? r.d : m, '');
const day = s => s ? new Date(s + 'T12:00').toLocaleDateString('es', {day: 'numeric', month: 'short', year: 'numeric'}) : '';
function card(b, info) { const c = el('button', {className: 'card', onclick: () => openBook(b)}, cover(b), el('b', {textContent: b.title || 'Sin título'}), el('span', {textContent: b.author || ''}), el('small', {textContent: info || (b.status === 'Leído' ? '★'.repeat(b.stars || 0) || 'Leído' : b.status)})); return c; }
const group = (t, L, info) => [el('h2', {textContent: t}, el('small', {textContent: num(L.length)})), el('div', {className: 'grid'}, ...L.map(b => card(b, info?.(b))))];
function render() {
  const all = alive(), Y = String(new Date().getFullYear()), read = all.filter(b => b.status === 'Leído'), per = {}; read.forEach(b => { if (b.end) per[year(b)] = (per[year(b)] || 0) + 1; });
  const ys = Object.keys(per).sort(), mx = Math.max(1, ...Object.values(per));
  $('stats').className = 'stats' + (ys.length ? ' two' : '');
  $('stats').replaceChildren(el('div', {className: 'big'}, el('b', {textContent: per[Y] || 0}), el('span', {textContent: `${per[Y] === 1 ? 'libro leído' : 'libros leídos'} en ${Y}`}), el('br'), `${read.length} en total`),
    ...(ys.length ? [el('div', {className: 'years'}, ...ys.map(y => el('button', {onclick: () => { V.seg = 'year'; render(); $('y' + y)?.scrollIntoView({behavior: 'smooth'}); }, aria: {label: `${y}: ${num(per[y])}`}}, String(per[y]), el('i', {style: `height:${Math.round(74 * per[y] / mx)}px`}), y)))] : []));
  const cats = [...new Set([...CATS, ...all.map(b => b.cat).filter(Boolean)])];
  const sel = (id, first, L, v) => $(id).replaceChildren(...[['', first], ...L.map(x => [x, x])].map(([a, t]) => el('option', {value: a, textContent: t, selected: a === v})));
  sel('fs', 'Estado', STATES, V.st); sel('fc', 'Categoría', cats, V.cat); $('cats').replaceChildren(...cats.map(c => el('option', {value: c})));
  document.querySelectorAll('.segs button').forEach(b => b.setAttribute('aria-pressed', b.dataset.s === V.seg));
  const q = norm(V.q), L = all.filter(b => (!V.st || b.status === V.st) && (!V.cat || b.cat === V.cat) && (!q || norm([b.title, b.author, b.cat, ...NOTES.map(n => b[n[0]]), ...(b.reviews || []).map(r => r.t)].join(' ')).includes(q))).sort(byNew), out = [];
  if (V.seg === 'all') for (const s of ['Leyendo', 'Leído', 'Por leer']) { const g = L.filter(b => b.status === s); if (g.length) out.push(...group(s === 'Leído' ? 'Leídos' : s, g, s === 'Leído' ? null : b => b.cat || ' ')); }
  if (V.seg === 'year') { const g = Object.groupBy ? Object.groupBy(L.filter(year), year) : L.filter(year).reduce((a, b) => ((a[year(b)] ||= []).push(b), a), {}); Object.keys(g).sort((a, b) => a === 'Sin fecha' ? 1 : b === 'Sin fecha' ? -1 : b - a).forEach(y => { const r = group(y, g[y]); r[0].id = 'y' + y; out.push(...r); }); }
  if (V.seg === 'cat') [...cats, ''].forEach(c => { const g = L.filter(b => (b.cat || '') === c); if (g.length) out.push(...group(c || 'Sin categoría', g, b => b.status)); });
  if (V.seg === 'rev') { const g = L.filter(b => b.status === 'Leído').sort((a, b) => lastRev(a).localeCompare(lastRev(b)) || byNew(b, a)); if (g.length) out.push(...group('Para repasar', g, b => lastRev(b) ? 'Repasado ' + day(lastRev(b)) : 'Sin repasar')); }
  if (!out.length) out.push(el('p', {className: 'empty', textContent: !all.length ? 'Todavía no hay libros. Agrega el primero.' : V.q || V.st || V.cat ? 'Ningún libro coincide con esos filtros.' : 'Aquí aparecen los libros que marques como leídos.'}));
  $('shelf').replaceChildren(...out); $('warnlocal').hidden = !!cfg.token || !all.length;
}

// --- ficha del libro ---
const grow = t => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; };
const area = (v, f, label) => { const t = el('textarea', {value: v || '', rows: 3, oninput: () => { grow(t); f(t.value); }}); if (label) t.setAttribute('aria-label', label); return t; };
function openBook(b) { cur = b; sheetBook(b); if (!$('d-b').open) $('d-b').showModal(); $('bb').scrollTop = 0; $('bb').querySelectorAll('textarea').forEach(grow); document.activeElement?.blur(); }
function sheetBook(b) {
  const top = $('bb').scrollTop, cv = el('div', {}, cover(b)), re = () => cv.replaceChildren(cover(b));
  const inp = (k, t, type = 'text', x = {}) => el('label', {textContent: t}, el('input', {type, value: b[k] || '', autocomplete: 'off', oninput: e => { set(b, k, e.target.value); if (k === 'title' || k === 'author') re(); }, ...x}));
  const cat = inp('cat', 'Categoría'); cat.lastChild.setAttribute('list', 'cats');
  const file = el('input', {type: 'file', accept: 'image/*', className: 'vh', id: 'bimg', onchange: async e => { const f = e.target.files[0]; if (!f) return; try { await setImage(b, f); re(); } catch { msg.textContent = 'No pude abrir esa imagen. Prueba con un JPG o PNG.'; } }}), msg = el('p', {role: 'status'});
  const revs = el('div'), drawRevs = () => { revs.replaceChildren(...(b.reviews || []).map((r, i) => el('div', {className: 'rev'}, el('div', {}, el('b', {textContent: day(r.d)}), el('button', {textContent: 'Quitar', onclick: e => { if (r.t && !e.target.dataset.ok) { e.target.dataset.ok = 1; e.target.textContent = 'Toca otra vez para quitar'; return; } set(b, 'reviews', b.reviews.filter((_, j) => j !== i)); drawRevs(); }})), area(r.t, v => set(b, 'reviews', b.reviews.map((x, j) => j === i ? {...x, t: v} : x)), 'Repaso del ' + day(r.d))))); revs.querySelectorAll('textarea').forEach(grow); };
  drawRevs();
  const del = el('button', {className: 'wide red', textContent: 'Borrar libro', onclick: () => { if (!del.dataset.ok) { del.dataset.ok = 1; del.textContent = 'Toca otra vez para borrarlo'; return; } set(b, 'del', true); $('d-b').close(); }});
  $('bb').replaceChildren(el('div', {className: 'bk'}, cv, el('div', {className: 'mid'}, file, el('label', {className: 'b', htmlFor: 'bimg', textContent: 'Cambiar portada', style: 'display:inline-flex;margin-bottom:10px'}), msg),
    el('div', {className: 'st'}, ...STATES.map(s => el('button', {textContent: s, aria: {pressed: b.status === s}, onclick: () => { set(b, 'status', s); if (s === 'Leyendo' && !b.start) set(b, 'start', today()); if (s === 'Leído' && !b.end) set(b, 'end', today()); sheetBook(b); }}))),
    el('div', {className: 'stars'}, ...[1, 2, 3, 4, 5].map(n => el('button', {textContent: '★', className: n <= (b.stars || 0) ? 'on' : '', aria: {label: n + ' de 5'}, onclick: () => { set(b, 'stars', b.stars === n ? 0 : n); sheetBook(b); }}))),
    inp('title', 'Título'), inp('author', 'Autor'), cat, el('div', {className: 'two2'}, inp('start', 'Empecé', 'date'), inp('end', 'Terminé', 'date')),
    ...NOTES.flatMap(([k, t]) => [el('h3', {textContent: t}), area(b[k], v => set(b, k, v), t)]),
    el('h3', {textContent: 'Repasos'}), revs, el('button', {className: 'wide', textContent: 'Agregar repaso de hoy', onclick: () => { set(b, 'reviews', [...(b.reviews || []), {d: today(), t: ''}]); drawRevs(); revs.lastChild.querySelector('textarea').focus(); }}), el('p', {style: 'height:18px;margin:0'}), del));
  $('bb').querySelectorAll('textarea').forEach(grow); $('bb').scrollTop = top;
}
$('d-b').addEventListener('close', () => { cur = null; render(); sync(); });

// --- agregar: busca título, autor y portada en Open Library ---
let hs = 0, ht;
const addManual = () => { const t = $('hq').value.trim(); $('d-n').close(); openBook(create({title: t})); };
$('newb').onclick = () => { $('hq').value = ''; $('hits').replaceChildren(); $('hm').textContent = ''; $('hman').disabled = true; $('d-n').showModal(); $('hq').focus(); };
$('hman').onclick = addManual;
$('hq').oninput = () => { clearTimeout(ht); hs++; const q = $('hq').value.trim(); $('hman').disabled = !q; if (q.length < 3) { $('hits').replaceChildren(); $('hm').textContent = ''; return; } ht = setTimeout(() => find(q), 500); };
async function find(q) {
  const my = ++hs; $('hm').textContent = 'Buscando…';
  try {
    const r = await fetch('https://openlibrary.org/search.json?limit=8&fields=title,author_name,cover_i,first_publish_year&q=' + encodeURIComponent(q)); if (!r.ok) throw fail(r); const j = await r.json(); if (my !== hs) return;
    $('hm').textContent = j.docs.length ? '' : 'No lo encontré. Agrégalo a mano.';
    $('hits').replaceChildren(...j.docs.map(d => { const b = {title: String(d.title || ''), author: (d.author_name || []).slice(0, 2).join(', '), ...(d.cover_i > 0 && {url: `https://covers.openlibrary.org/b/id/${Number(d.cover_i)}-L.jpg`})}; const s = {...b, url: b.url?.replace('-L.', '-S.')}; return el('button', {className: 'hit', onclick: () => { $('d-n').close(); openBook(create(b)); }}, cover(s), el('div', {}, b.title, el('span', {textContent: [b.author, d.first_publish_year].filter(Boolean).join(' · ')}))); }));
  } catch (e) { if (my === hs) { console.warn(e); $('hits').replaceChildren(); $('hm').textContent = 'La búsqueda no respondió. Agrégalo a mano.'; } }
}

// --- tus datos ---
function dataSheet() {
  $('con').hidden = !cfg.token; $('coff').hidden = !!cfg.token; $('rp').value = cfg.repo || 'adrenhernandez/biblioteca-datos'; $('tk').value = ''; $('ce').textContent = '';
  if (cfg.token) $('cinfo').textContent = `Conectado a ${cfg.repo}.` + (cfg.last ? ' Última copia: ' + new Date(cfg.last).toLocaleString('es', {dateStyle: 'medium', timeStyle: 'short'}) + '.' : '');
}
$('state').onclick = $('wl').onclick = () => { dataSheet(); $('d-d').showModal(); document.activeElement.blur(); };
$('cgo').onclick = async () => {
  const repo = $('rp').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''), token = $('tk').value.trim(), say = t => $('ce').textContent = t;
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return say('Escribe el repositorio como usuario/nombre.'); if (!token) return say('Pega la llave de GitHub.');
  const old = cfg; $('cgo').disabled = true; say('Conectando…'); cfg = {repo, token};
  try {
    const r = await api(''); if (!r.ok) throw fail(r); const j = await r.json();
    if (!j.private) { cfg = old; return say('Ese repositorio es público y cualquiera podría leer tus notas. Hazlo privado e inténtalo otra vez.'); }
    if (busy) await busy; await put('up', []); await put('cfg', cfg);
    if (!await sync()) { cfg = old; await put('cfg', cfg); return say('Encontré el repositorio, pero la llave no puede escribir en él. Revisa que Contents esté en Read and write.'); }
    dataSheet(); render();
  } catch (e) { cfg = old; say(e.status === 401 ? 'GitHub no reconoce esa llave. Cópiala completa.' : e.status ? 'La llave no tiene acceso a ese repositorio, o el nombre no coincide.' : 'No pude conectar con GitHub. Revisa tu internet.'); }
  finally { $('cgo').disabled = false; }
};
$('cnow').onclick = async () => { $('cinfo').textContent = 'Copiando…'; const ok = await sync(); dataSheet(); if (!ok) $('cinfo').textContent = $('state').textContent + '.'; };
$('cout').onclick = async () => { cfg = {}; await put('cfg', cfg); idle(); dataSheet(); render(); };
$('exp').onclick = async () => {
  const images = {}; for (const b of alive()) if (b.img && IMG.has(b.id + '-' + b.img)) images[b.id + '-' + b.img] = IMG.get(b.id + '-' + b.img);
  const u = URL.createObjectURL(new Blob([JSON.stringify({version: 1, books: D.books, images})], {type: 'application/json'})), a = el('a', {href: u, download: `biblioteca-${today()}.json`}); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 6e4);
};
$('imp').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const j = JSON.parse(await f.text()); if (!j.books) throw 0; for (const [k, v] of Object.entries(j.images || {})) if (/^[\w-]+$/.test(k) && /^data:image\/jpeg;base64,/.test(v)) { IMG.set(k, v); await put('img:' + k, v); } const n = merge(D.books, j.books); await persist(); render(); sync(); $('im').textContent = n ? 'Listo. La copia quedó en tu biblioteca.' : 'Esa copia no traía nada nuevo.'; }
  catch { $('im').textContent = 'Ese archivo no es una copia de la biblioteca.'; }
};

// --- pestañas y controles ---
const tab = t => { document.body.dataset.tab = t; document.querySelectorAll('#tabs button').forEach(b => b.setAttribute('aria-selected', b.dataset.t === t)); scrollTo(0, 0); };
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => tab(b.dataset.t));
document.querySelectorAll('.segs button').forEach(b => b.onclick = () => { V.seg = b.dataset.s; render(); });
$('fq').oninput = e => { V.q = e.target.value; render(); }; $('fs').onchange = e => { V.st = e.target.value; render(); }; $('fc').onchange = e => { V.cat = e.target.value; render(); };
addEventListener('online', sync); document.addEventListener('visibilitychange', () => { clearTimeout(wt); sync(); });
ready = (async () => {
  try { const d = await db; Object.assign(D.books, (await get('data'))?.books); cfg = await get('cfg') || {};
    await new Promise((ok, no) => { const r = d.transaction('kv').objectStore('kv').openCursor(IDBKeyRange.bound('img:', 'img;')); r.onsuccess = () => { const c = r.result; if (!c) return ok(); IMG.set(c.key.slice(4), c.value); c.continue(); }; r.onerror = () => no(r.error); });
    navigator.storage?.persist?.(); idle(); render(); sync();
  } catch (e) { console.error(e); render(); state('bad', 'Este navegador no deja guardar datos'); }
})();
// el convertidor manda aquí el libro que acaba de convertir
window.Lib = {async add({title, author, blob}) { await ready; const old = alive().find(b => norm(b.title) === norm(title)); tab('lib'); if (old) return openBook(old); const b = create({title, author}); if (blob) try { await setImage(b, blob); } catch (e) { console.warn(e); } openBook(b); }};
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(console.warn);
}

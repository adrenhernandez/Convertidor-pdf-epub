// PDF -> EPUB. Idea central: se dibuja cada página SIN letras; todo lo que queda es gráfico.
const Conv = (() => {
  const SC = 1.5;            // escala del análisis (px por punto)
  const CELL = 3;            // px por celda de la rejilla (2 pt)
  const med = a => a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0;
  const mode = (a, w) => { const m = new Map; a.forEach((v, i) => m.set(v, (m.get(v) || 0) + (w ? w[i] : 1))); return [...m].sort((x, y) => y[1] - x[1])[0]?.[0]; };
  const esc = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const B = (x, y, x2, y2) => ({x, y, x2, y2});
  const U = (a, b) => B(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x2, b.x2), Math.max(a.y2, b.y2));
  const ov = (a1, a2, b1, b2) => Math.min(a2, b2) - Math.max(a1, b1);
  const gapOf = (a, b) => Math.max(-ov(a.x, a.x2, b.x, b.x2), -ov(a.y, a.y2, b.y, b.y2));
  const inside = (l, r, p = 0) => { const cx = (l.x + l.x2) / 2, cy = (l.y + l.y2) / 2; return cx > r.x - p && cx < r.x2 + p && cy > r.y - p && cy < r.y2 + p; };
  const W = b => b.x2 - b.x, H = b => b.y2 - b.y;
  const CAP = /^\s*(fig(ura|ure|\.)?|gr[aá]f(ico|ica|\.)?|graph|tabla|tab\.|table|tableau|quadro|cuadro|ilustraci[oó]n|illustration|imagen|image|diagrama?|mapa?|foto(graf[ií]a)?|photo|chart|esquema|l[aá]mina|plate|exhibit)\s*\.?\s*[\dIVX]/i;

  // ---------- lienzos ----------
  let noText = false, glyphs = 0, strokes = null; // strokes: letras con contorno = negrita simulada
  function mute(ctx) {
    const f = ctx.fillText.bind(ctx), s = ctx.strokeText.bind(ctx);
    ctx.fillText = (...a) => { glyphs++; if (!noText) f(...a); };
    ctx.strokeText = (...a) => { glyphs++; if (strokes) { const q = ctx.getTransform(); strokes.push([q.a * a[1] + q.c * a[2] + q.e, q.b * a[1] + q.d * a[2] + q.f]); } if (!noText) s(...a); };
    return ctx;
  }
  class Factory {
    create(w, h) { const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h; return {canvas, context: mute(canvas.getContext('2d', {willReadFrequently: false}))}; }
    reset(o, w, h) { o.canvas.width = w; o.canvas.height = h; }
    destroy(o) { o.canvas.width = o.canvas.height = 0; o.canvas = o.context = null; }
  }
  async function draw(page, scale, hide, box) {
    const vp = page.getViewport({scale, offsetX: box ? -box.x * scale : 0, offsetY: box ? -box.y * scale : 0});
    const w = Math.max(1, Math.round(box ? W(box) * scale : vp.width)), h = Math.max(1, Math.round(box ? H(box) * scale : vp.height));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = mute(c.getContext('2d', {willReadFrequently: true}));
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    noText = hide; glyphs = 0;
    try { await page.render({canvasContext: ctx, viewport: vp, annotationMode: 1}).promise; } finally { noText = false; }
    return {c, ctx, w, h, glyphs};
  }

  // ---------- texto ----------
  async function text(page) {
    const vp = page.getViewport({scale: 1}), tc = await page.getTextContent(), items = [], rot = [];
    const info = {};
    const font = n => {
      if (info[n]) return info[n];
      let name = ''; try { const f = page.commonObjs.get(n); name = f?.name || ''; if (f?.bold) name += ' bold'; if (f?.italic || slanted(f)) name += ' italic'; if (f?.black) name += ' black'; } catch {}
      const fam = name.replace(/^[A-Z]{6}\+/, '').toLowerCase().replace(/[-,_ ]?(bold|italic|oblique|regular|roman|medium|medi|regu|semi|demi|black|light|book|ital|mt|ps|std|pro)+/g, '').replace(/[^a-z]/g, '') || n;
      return info[n] = {fam, b: /bold|black|heavy|semib|demi|medi(?!um|a)|\bcmbx|-bd/i.test(name), i: /ital|obliq|slant|\bcmti/i.test(name), mo: /cour|mono|consol|menlo|cmtt|typewriter|inconsol/i.test(name), sc: /smallcap|small-cap|[-_]sc\b|sc700|cmcsc/i.test(name), m: /cmmi|cmsy|cmex|math|msam|msbm|eufm|symbolmt|mtsy|mtmi/i.test(name)};
    };
    for (const it of tc.items) {
      if (!it.str) continue;
      const m = pdfjsLib.Util.transform(vp.transform, it.transform), sz = Math.hypot(m[2], m[3]) || 1, f = font(it.fontName);
      if (Math.abs(m[1]) > Math.abs(m[0]) * 0.12 || m[0] < 0) {
        if (!it.str.trim()) continue;
        const L = Math.hypot(m[0], m[1]) || 1, ux = m[0] / L, uy = m[1] / L, vx = m[2] / sz, vy = m[3] / sz, xs = [], ys = [];
        for (const a of [0, it.width]) for (const b of [-0.25 * sz, 0.85 * sz]) { xs.push(m[4] + ux * a + vx * b); ys.push(m[5] + uy * a + vy * b); }
        rot.push({...B(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)), t: it.str, sz}); continue;
      }
      items.push({t: it.str, x: m[4], x2: m[4] + it.width, base: m[5], sz, ...f, i: f.i || Math.abs(m[2]) > sz * 0.12});
    }
    return {items, rot, W: vp.width, H: vp.height};
  }
  const angle = new WeakMap;
  function slanted(f) { // tabla 'post' de la fuente incrustada
    if (!f) return false; if (angle.has(f)) return angle.get(f); let ok = false;
    try { const d = f.data; if (d?.length > 12) { const v = new DataView(d.buffer, d.byteOffset, d.byteLength), n = v.getUint16(4); for (let i = 0; i < n; i++) { const o = 12 + i * 16; if (v.getUint32(o) === 0x706f7374) { const a = v.getInt32(v.getUint32(o + 8) + 4) / 65536; ok = Math.abs(a) > 4 && Math.abs(a) < 40; } } } f.data = null; } catch {}
    angle.set(f, ok); return ok;
  }
  const lt = l => l.runs.map(r => r.t).join('');
  const NOTE = /^\s*(?:\[(\d{1,3})\]|\((\d{1,3})\)|(\d{1,3})(?=[\s.):]|\p{L}|[¿¡“"«(])|([*†‡§¶]+))[.):]?\s*/u;

  function segments(items) {
    const every = items.filter(i => i.t.trim()), zm = med(every.map(i => i.sz)), rows = [];
    // letra capital: va aparte para que no se trague los renglones de al lado
    const caps = every.filter(i => i.t.trim().length <= 2 && /^\p{L}/u.test(i.t.trim()) && i.sz > zm * 1.8 && !every.some(q => q !== i && Math.abs(q.sz - i.sz) < i.sz * 0.3 && Math.abs(q.base - i.base) < i.sz * 0.5 && ov(q.x, q.x2, i.x - i.sz * 1.5, i.x2 + i.sz * 1.5) > 0)), real = every.filter(i => !caps.includes(i));
    // filas: primero los trozos grandes; los superíndices se pegan a su renglón
    for (const it of [...real].sort((a, b) => b.sz - a.sz || a.base - b.base)) {
      let best = null, bd = 1e9;
      for (const r of rows) { const d = Math.abs(r.base - it.base), tol = it.sz < r.sz * 0.86 ? r.sz * 0.62 : r.sz * 0.25; if (d <= tol && d < bd) { // cercanía horizontal para no mezclar
          if (it.sz < r.sz * 0.86) { if (!r.it.some(q => ov(q.x - r.sz * 0.7, q.x2 + r.sz * 0.7, it.x, it.x2) > 0)) continue;
            if (d > r.sz * 0.12 && (it.sz < r.sz * 0.4 || it.t.trim().length > 8 || (it.base > r.base && d > r.sz * 0.35) || r.it.some(q => q.sz >= r.sz * 0.86 && ov(q.x, q.x2, it.x, it.x2) > (it.x2 - it.x) * 0.5))) continue; } best = r; bd = d; } }
      if (best) best.it.push(it); else rows.push({base: it.base, sz: it.sz, it: [it]});
    }
    const out = [];
    for (const r of rows) {
      r.it.sort((a, b) => a.x - b.x);
      let cur = null, last = null;
      const spaces = items.filter(i => !i.t.trim() && Math.abs(i.base - r.base) < r.sz * 0.6);
      for (const it of r.it) {
        const g = last ? it.x - last.x2 : 0, S = Math.max(it.sz, last?.sz || 0);
        if (!cur || g > Math.max(S * 1.5, 11)) { cur = {items: []}; out.push(cur); last = null; }
        const sp = last && !/\s$/.test(last.t) && !/^\s/.test(it.t) && (g > S * 0.17 || spaces.some(q => q.x >= last.x2 - S * 0.3 && q.x2 <= it.x + S * 0.3 && q.x2 - q.x > S * 0.1 && g > S * 0.08));
        cur.items.push({...it, sp}); last = it;
      }
    }
    caps.forEach(i => out.push({items: [i]}));
    return out.map(finish).filter(s => lt(s).trim());
  }
  // acentos sueltos de PDF antiguos (´ı -> í, ˜n -> ñ) y ligaduras
  const AC = {'´': '\u0301', '`': '\u0300', '¨': '\u0308', 'ˆ': '\u0302', '˜': '\u0303', '¸': '\u0327', 'ˇ': '\u030c'};
  const tidy = t => t.replace(/[\ufb00-\ufb06]/g, c => c.normalize('NFKC')).replace(/([´`¨ˆ˜¸ˇ])\s?([aeiouncszyıAEIOUNCSZY])/g, (_, a, c) => ((c === 'ı' ? 'i' : c) + AC[a]).normalize('NFC')).normalize('NFC');
  function finish(s) {
    const it = s.items, sz = mode(it.map(i => Math.round(i.sz * 10) / 10), it.map(i => i.t.trim().length)), mainI = it.filter(i => Math.abs(i.sz - sz) < 0.2), base = med(mainI.map(i => i.base));
    const l = {sz, base, runs: [], x: it[0].x, x2: Math.max(...it.map(i => i.x2)), y: base - sz * 0.82, y2: base + sz * 0.24};
    for (const i of it) {
      const up = i.sz < sz * 0.86 && base - i.base > sz * 0.12, dn = i.sz < sz * 0.86 && i.base - base > sz * 0.05;
      l.y = Math.min(l.y, i.base - i.sz * 0.82); l.y2 = Math.max(l.y2, i.base + i.sz * 0.24);
      const zz = !up && !dn && Math.abs(i.sz / sz - 1) > 0.08 ? Math.round(i.sz / sz * 100) / 100 : undefined, r = {z: zz, t: (i.sp ? ' ' : '') + i.t, b: i.b, i: i.i, m: i.m, mo: i.mo, sc: i.sc, u: i.u, st: i.st, sup: up, sub: dn, img: i.img}, p = l.runs[l.runs.length - 1];
      if (up && i.sp) { r.t = i.t; }
      if (p && !r.img && !p.img && p.b === r.b && p.i === r.i && p.sup === r.sup && p.sub === r.sub && p.m === r.m && p.mo === r.mo && p.sc === r.sc && p.u === r.u && p.st === r.st && p.z === r.z) p.t += r.t; else l.runs.push(r);
    }
    l.runs.forEach(r => r.t = tidy(r.t));
    const t = lt(l).trim(), n = t.length || 1;
    l.n = n; l.b = l.runs.filter(r => r.b).reduce((a, r) => a + r.t.length, 0) > n * 0.8; l.i = l.runs.filter(r => r.i).reduce((a, r) => a + r.t.length, 0) > n * 0.8;
    l.math = l.runs.filter(r => r.m).reduce((a, r) => a + r.t.trim().length, 0) / n;
    l.bad = (t.match(/[\ue000-\uf8ff\ufffd\u0000-\u0008\u000e-\u001f]/g) || []).length / n > 0.25 && !/^[\ue000-\uf8ff]\s/.test(t);
    l.fam = mode(it.map(i => i.fam), it.map(i => i.t.trim().length)); l.key = l.fam + '|' + (l.b ? 'b' : '') + (l.i ? 'i' : '') + '|' + Math.round(sz * 2) / 2; l.mono = l.runs.filter(r => r.mo).reduce((a, r) => a + r.t.length, 0) > n * 0.6; l.items = it; return l;
  }
  // renglones que son parte de un párrafo (no etiquetas de un dibujo)
  function markPara(L) {
    L.forEach(l => l.para = false);
    for (const a of L) for (const b of L) {
      if (a === b) continue; const d = b.base - a.base;
      if (d < a.sz * 0.8 || d > a.sz * 2.1 || Math.abs(a.sz - b.sz) > a.sz * 0.06) continue;
      if (a.n >= 30 && Math.abs(a.x - b.x) < a.sz * 3.2 && ov(a.x, a.x2, b.x, b.x2) > Math.min(W(a), W(b)) * 0.7 && (b.n >= 30 || b.x2 <= a.x2 + a.sz)) a.para = b.para = true;
    }
  }

  // ---------- gráficos ----------
  function bgOf(d, w, b, step = 3) {
    const m = new Map; let n = 0;
    for (let y = b.y; y < b.y2; y += step) for (let x = b.x; x < b.x2; x += step) { const i = (y * w + x) * 4, k = (d[i] >> 2) << 12 | (d[i + 1] >> 2) << 6 | d[i + 2] >> 2; m.set(k, (m.get(k) || 0) + 1); n++; }
    const [k, c] = [...m].sort((a, b) => b[1] - a[1])[0] || [0xffffff, 0];
    return {r: (k >> 12 & 63) * 4 + 2, g: (k >> 6 & 63) * 4 + 2, b: (k & 63) * 4 + 2, share: c / (n || 1)};
  }
  // componentes conectados del dibujo, en puntos
  function comps(d, w, h, b, bg, erase, thr) {
    const gw = Math.ceil(W(b) / CELL), gh = Math.ceil(H(b) / CELL), g = new Uint8Array(gw * gh);
    const hit = i => Math.abs(d[i] - bg.r) + Math.abs(d[i + 1] - bg.g) + Math.abs(d[i + 2] - bg.b) > thr;
    for (let y = b.y; y < b.y2; y++) for (let x = b.x; x < b.x2; x++) if (hit((y * w + x) * 4)) g[((y - b.y) / CELL | 0) * gw + ((x - b.x) / CELL | 0)] = 1;
    for (const e of erase) for (let y = Math.max(0, Math.floor((e.y * SC - 1 - b.y) / CELL)); y <= Math.min(gh - 1, ((e.y2 * SC + 1 - b.y) / CELL)); y++) for (let x = Math.max(0, Math.floor((e.x * SC - 2 - b.x) / CELL)); x <= Math.min(gw - 1, ((e.x2 * SC + 2 - b.x) / CELL)); x++) g[y * gw + x] = 0;
    const seen = new Uint8Array(gw * gh), out = [], st = [];
    for (let s = 0; s < g.length; s++) {
      if (!g[s] || seen[s]) continue;
      let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, n = 0; const cells = []; st.push(s); seen[s] = 1;
      while (st.length) {
        const p = st.pop(), px = p % gw, py = p / gw | 0; n++; cells.push(p); if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
        for (let yy = Math.max(0, py - 1); yy <= Math.min(gh - 1, py + 1); yy++) for (let xx = Math.max(0, px - 1); xx <= Math.min(gw - 1, px + 1); xx++) { const q = yy * gw + xx; if (g[q] && !seen[q]) { seen[q] = 1; st.push(q); } }
      }
      // borde exacto en píxeles, para no cortar ni un trazo
      const X0 = b.x + x0 * CELL, Y0 = b.y + y0 * CELL, X1 = Math.min(b.x2, b.x + (x1 + 1) * CELL), Y1 = Math.min(b.y2, b.y + (y1 + 1) * CELL);
      let a = X1, c = Y1, e = X0, f = Y0;
      for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) if ((y - Y0 < CELL || Y1 - y <= CELL || x - X0 < CELL || X1 - x <= CELL) && hit((y * w + x) * 4)) { if (x < a) a = x; if (x + 1 > e) e = x + 1; if (y < c) c = y; if (y + 1 > f) f = y + 1; }
      if (e <= a) continue;
      out.push({...B(a / SC, c / SC, e / SC, f / SC), n, cells, gw, gh});
    }
    return out;
  }

  async function analyse(page, cfg) {
    const T = await (async () => { strokes = []; const v = await draw(page, SC, true), sk = strokes.map(q => [q[0] / SC, q[1] / SC]); strokes = null; const t = await text(page); if (sk.length) for (const i of t.items) if (sk.some(q => q[0] > i.x - 1 && q[0] < i.x2 && Math.abs(q[1] - i.base) < i.sz * 0.3)) i.b = true; return {...t, v}; })();
    const {v, items, rot} = T, d = v.ctx.getImageData(0, 0, v.w, v.h).data, PW = T.W, PH = T.H;
    let segs = segments(items);
    const chars = items.reduce((a, i) => a + i.t.replace(/\s/g, '').length, 0);
    const P = {W: PW, H: PH, regs: [], boxes: [], rules: [], chars, scan: false, rot};
    const full = {x: 0, y: 0, x2: v.w, y2: v.h}, bg = bgOf(d, v.w, full);
    const drawnText = v.glyphs > chars * 0.5;
    const erase = drawnText ? [] : segs.concat(rot);
    v.c.width = v.c.height = 0;
    if (chars < 8) { P.noText = true;
      const cs = comps(d, v.w, v.h, full, bg, [], 40);
      if (cs.length) { const all = cs.reduce((a, b) => U(a, b)); P.scan = W(all) * H(all) > PW * PH * 0.5; P.regs.push({...(P.scan ? B(0, 0, PW, PH) : pad(all, PW, PH)), k: 'img'}); }
      P.segs = P.scan ? [] : segs; return P;
    }
    markPara(segs); P.toc = isToc(segs); if (P.toc) segs.forEach(s => s.para = false);
    const body = mode(segs.map(s => Math.round(s.sz * 2) / 2), segs.map(s => s.n));
    const raw = [];
    if (bg.share < 0.25 && chars < 500) { P.regs.push({...B(0, 0, PW, PH), k: 'img'}); P.segs = []; return P; }
    const walk = (b, g, depth, parent) => {
      for (const c of comps(d, v.w, v.h, b, g, erase, drawnText ? 20 : 110)) {
        const pl = segs.filter(s => s.para && inside(s, c));
        if (pl.length >= 2 && depth < 3) {
          const q = {x: Math.round(c.x * SC), y: Math.round(c.y * SC), x2: Math.round(c.x2 * SC), y2: Math.round(c.y2 * SC)}, lb = bgOf(d, v.w, q, 2);
          // ¿hay algo dibujado en el centro o es solo un marco / fondo?
          const m = 7, iq = {x: q.x + m, y: q.y + m, x2: q.x2 - m, y2: q.y2 - m};
          if (iq.x2 - iq.x > 20 && iq.y2 - iq.y > 20) {
            const inn = comps(d, v.w, v.h, iq, lb, erase, drawnText ? 20 : 110), big = inn.find(k => W(k) * H(k) > W(c) * H(c) * 0.7);
            let grid = false;
            if (big) { const cx1 = big.gw * 0.12, cx2 = big.gw * 0.88, cy1 = big.gh * 0.12, cy2 = big.gh * 0.88; grid = big.cells.some(p => { const x = p % big.gw, y = p / big.gw | 0; return x > cx1 && x < cx2 && y > cy1 && y < cy2; }); }
            if (!grid && lb.share > 0.3) { P.boxes.push({...B(c.x, c.y, c.x2, c.y2), bg: lb}); walk(iq, lb, depth + 1, c); continue; }
          }
        }
        raw.push({...B(c.x, c.y, c.x2, c.y2), n: c.n});
      }
    };
    walk(full, bg, 0);
    regions(P, segs, raw, rot, body, erase.length > 0);
    return P;
  }
  const pad = (b, w, h, p = 3) => ({...b, x: Math.max(0, b.x - p), y: Math.max(0, b.y - p), x2: Math.min(w, b.x2 + p), y2: Math.min(h, b.y2 + p)});

  function regions(P, segs, raw, rot, body, scanned) {
    const {W: PW, H: PH} = P, art = [], hr = [], inline = [];
    for (const c of raw) {
      const w = W(c), h = H(c), near = segs.filter(s => ov(s.x - 2, s.x2 + 2, c.x, c.x2) > 0 && ov(s.y - 3, s.y2 + 3, c.y, c.y2) > 0);
      if (scanned && (Math.max(w, h) < 14 || (h < body * 2.6 && segs.some(q => ov(q.y, q.y2, c.y, c.y2) > 0 && gapOf(q, c) < body * 1.5)))) continue;
      if (Math.max(w, h) < 1.2 || (P.toc && h < 4)) continue;
      if (h <= 3 && w > 8) { // línea horizontal: subrayado, separador, tabla o eje
        const u = near.find(s => c.y > s.base - s.sz * 0.45 && c.y2 < s.base + s.sz * 0.42 && ov(s.x, s.x2, c.x, c.x2) > w * 0.8 && s.sz > 5);
        if (u && !segs.some(s => s !== u && s.y > c.y - 3 && s.y < c.y2 + s.sz * 0.6 && ov(s.x, s.x2, c.x, c.x2) > w * 0.3 && s.n < 30 && !s.para)) { c.under = u; if (u.para || u.n > 12) continue; }
        hr.push(c); continue;
      }
      if (near.some(s => s.para && w <= W(s) + 8 && h <= s.sz * 1.7 && ov(s.y, s.y2, c.y, c.y2) > h * 0.7 && ov(s.x, s.x2, c.x, c.x2) > w * 0.85)) continue; // resaltado
      const row = segs.find(s => ov(s.y, s.y2, c.y, c.y2) > h * 0.55 && gapOf(s, c) < s.sz * 2.2);
      if (row && h <= row.sz * 1.7 && w <= row.sz * 4) { c.row = row; inline.push(c); continue; }
      art.push(c);
    }
    let R = art.map(c => ({...c, k: 'img'}));
    const bf = mode(segs.map(s => s.fam), segs.map(s => s.para ? s.n : 0)), paraIn = b => segs.filter(s => s.para && s.fam === bf && inside(s, b));
    const merge = lim => { for (let go = true; go;) { go = false; for (let i = 0; i < R.length && !go; i++) for (let j = i + 1; j < R.length; j++) {
      const a = R[i], b = R[j]; if (gapOf(a, b) > lim) continue; const u = U(a, b);
      if (gapOf(a, b) > 0 && paraIn(u).length > paraIn(a).length + paraIn(b).length) continue;
      if (segs.some(s => s.cap && inside(s, u) && !inside(s, a) && !inside(s, b))) continue;
      R[i] = {...a, ...u, k: a.k === 'tab' || b.k === 'tab' ? 'tab' : a.k, n: (a.n || 0) + (b.n || 0)}; R.splice(j, 1); go = true; break; } } };
    // pies de figura: nunca entran en la captura
    segs.forEach(s => s.cap = !P.toc && CAP.test(lt(s)));
    // zona de notas al pie: separador corto + letra pequeña abajo
    const below = (y, x, x2) => segs.filter(s => s.y2 > y && ov(s.x, s.x2, x, x2) > 0), folio = s => s.y > PH * 0.9 && s.n < 8;
    segs.forEach(s => s.note = false);
    const mark = (f, y) => { let x = f.x, x2 = f.x2; const L = below(y, x, x2).filter(s => s.y >= y - 1 && s.sz < body * 0.97 && !folio(s)); L.forEach(s => s.note = true); };
    let sep = null; const seps = [];
    for (const c of hr) { if (P.toc || c.y < PH * 0.3 || W(c) > PW * 0.6) continue;
      const u = below(c.y2 + 0.5, c.x - 4, c.x + 60).filter(s => s.y > c.y2 - 3 && !folio(s)).sort((a, b) => a.base - b.base), f = u[0];
      if (f && !f.cap && f.y - c.y2 < 26 && Math.abs(f.x - c.x) < 26 && u.every(s => s.sz < body * 0.97) && !segs.some(s => s.y2 < c.y + 1 && c.y - s.y2 < 4 && s.sz < body * 0.9 && s.n < 25 && ov(s.x, s.x2, c.x, c.x2) > 0)) { seps.push(c); mark({x: Math.min(f.x, c.x), x2: Math.max(...u.map(s => s.x2))}, c.y2 - 2); } }
    for (const f of segs.filter(s => !P.toc && !s.note && s.y > PH * 0.4 && s.sz < body * 0.94 && NOTE.test(lt(s)) && !s.cap).sort((a, b) => a.base - b.base)) { if (f.note) continue;
      const u = below(f.y - 1, f.x, f.x2).filter(s => s.y >= f.y - 1 && !folio(s)); if (u.every(s => s.sz < body * 0.94) && (f.runs[0].sup || f.n > 25) && !raw.some(c => c.y > f.y2 && ov(c.x, c.x2, f.x, f.x2) > 0 && H(c) > 8)) mark(f, f.y - 1); }
    const isNote = s => s.note;
    // separadores pegados a un pie de figura: no son parte del dibujo
    for (const c of hr) if (segs.some(s => s.cap && s.y - c.y2 > -3 && s.y - c.y2 < 14 && ov(s.x, s.x2, c.x, c.x2) > 0) && W(c) > 60 && !segs.some(s => !s.para && s.y2 < c.y + 2 && c.y - s.y2 < 6 && s.sz < body * 0.96)) c.capRule = true;
    // tablas con líneas: dos o más líneas del mismo ancho y columnas entre ellas
    const free = hr.filter(c => !seps.includes(c) && !(c.capRule && !hr.some(q => q !== c && Math.abs(q.x - c.x) < 5 && Math.abs(q.x2 - c.x2) < 5 && c.y - q.y < 260 && c.y > q.y)));
    const used = new Set;
    free.sort((a, b) => a.y - b.y).forEach((a, i) => {
      if (used.has(a) || W(a) < 60) return; const g = [a];
      for (const b of free.slice(i + 1)) if (Math.abs(a.x - b.x) < 5 && Math.abs(a.x2 - b.x2) < 5 && !segs.some(s => s.para && s.n > 45 && s.y > g[g.length - 1].y && s.y2 < b.y && W(s) > W(a) * 0.85)) g.push(b);
      if (g.length < 2) return; const u = g.reduce((p, q) => U(p, q)), inn = segs.filter(s => inside(s, u)), rows = new Map;
      inn.forEach(s => rows.set(Math.round(s.base / 3), (rows.get(Math.round(s.base / 3)) || 0) + 1));
      if (inn.length >= 4 && [...rows.values()].filter(v => v > 1).length >= Math.max(1, rows.size * 0.4)) { g.forEach(q => used.add(q)); R.push({...B(u.x, u.y, u.x2, u.y2), k: 'tab', n: 9}); }
    });
    // fórmulas: barra de fracción con algo encima y debajo, o renglón suelto en fuente matemática
    const col = segs.filter(s => s.para), colW = med(col.map(W)) || PW * 0.6, colL = med(col.map(s => s.x)) || 0;
    const eq = b => { let u = {...b}; for (let k = 0; k < 4; k++) for (const s of segs) if (!s.para && !s.cap && !isNote(s) && ov(s.y, s.y2, u.y, u.y2) > Math.min(H(s), H(u)) * 0.25 && gapOf(s, u) < 40) u = U(u, s); return u; };
    for (const c of free) { if (used.has(c)) continue;
      const up = segs.find(s => !s.para && c.y - s.base > -2 && c.y - s.base < s.sz * 1.1 && ov(s.x, s.x2, c.x, c.x2) > Math.min(W(s), W(c)) * 0.5 && W(s) < W(c) * 1.3), dn = segs.find(s => !s.para && s.y - c.y2 > -5 && s.y - c.y2 < s.sz && ov(s.x, s.x2, c.x, c.x2) > Math.min(W(s), W(c)) * 0.5 && W(s) < W(c) * 1.3);
      if (up && dn && W(c) < 260 && !isNote(up)) { used.add(c); R.push({...eq(U(U(c, up), dn)), k: 'eq', n: 9}); } }
    for (const s of segs) if (s.math > 0.28 && !s.para && !s.cap && !isNote(s) && W(s) < colW * 0.85 && s.x - colL > s.sz && !R.some(r => inside(s, r))) R.push({...eq(s), k: 'eq', n: 9});
    // letras sin mapa Unicode (salen como símbolos raros): se captura el bloque completo
    for (const s of segs) if (s.bad) R.push({...B(s.x, s.y, s.x2, s.y2), k: 'raw', n: 9});
    // tablas sin líneas
    if (!P.toc) { const rows = []; for (const s of [...segs].filter(s => !s.para && !isNote(s)).sort((a, b) => a.base - b.base)) { const r = rows[rows.length - 1]; if (r && Math.abs(r[0].base - s.base) < 2) r.push(s); else rows.push([s]); }
      let g = []; const end = () => { if (g.length >= 3) { const u = g.flat().reduce((a, b) => U(a, b)); if (!R.some(r => inside(u, r))) R.push({...B(u.x, u.y, u.x2, u.y2), k: 'tab', n: 9}); } g = []; };
      for (const r of rows) { const p = g[g.length - 1]; if (r.length >= 3 && (!p || r[0].base - p[0].base < r[0].sz * 3.2 && r.filter(s => p.some(q => Math.abs(q.x - s.x) < 6 || Math.abs(q.x2 - s.x2) < 6 || Math.abs(q.x + q.x2 - s.x - s.x2) < 12)).length >= 2)) g.push(r); else { end(); if (r.length >= 3) g.push(r); } } end(); }
    // encabezado y última fila de la tabla, aunque queden fuera de las líneas
    for (const t of R) if (t.k === 'tab') for (let k = 0; k < 6; k++) { let ch = false;
      for (const s of segs) { const wide = s.items.filter((q, i) => i && q.x - s.items[i - 1].x2 > s.sz * 0.5).length >= 3; if ((s.para && !wide) || s.cap || s.note || inside(s, t) || s.x < t.x - 12 || s.x2 > t.x2 + 12) continue; const g = Math.max(t.y - s.y2, s.y - t.y2); if (g > s.sz * 0.9 || g < -s.sz) continue;
        const row = segs.filter(q => Math.abs(q.base - s.base) < 2 && q.x > t.x - 12 && q.x2 < t.x2 + 12); if (wide || (row.length >= 2 && !row.some(q => q.para || q.cap))) { row.forEach(q => Object.assign(t, U(t, q))); ch = true; } }
      for (const c of free) if (!used.has(c) && Math.abs(c.x - t.x) < 14 && Math.abs(c.x2 - t.x2) < 14 && gapOf(c, t) < 9) { used.add(c); Object.assign(t, U(t, c)); ch = true; }
      if (!ch) break; }
    // líneas sueltas que tocan un dibujo (ejes, conectores)
    for (const c of free) if (!used.has(c)) { const r = R.find(r => gapOf(r, c) < 16); if (r && !c.under) { Object.assign(r, U(r, c)); used.add(c); } }
    { const rest = free.filter(c => !used.has(c) && !c.under && !(W(c) > colW * 0.9 && (c.y < PH * 0.14 || c.y > PH * 0.86))); // varias líneas sueltas juntas también son un dibujo
      for (const c of rest) { const f = rest.filter(q => q !== c && gapOf(q, c) < 30); if (f.length >= 2 && !paraIn(f.reduce((a, b) => U(a, b), c)).length) R.push({...c, k: 'img', n: 9}); else P.rules.push(c); } }
    R = R.filter(r => r.k !== 'img' || Math.max(W(r), H(r)) > 5);
    const label = (s, r) => {
      if (s.cap || isNote(s)) return false;
      if (inside(s, r)) return !s.para || r.k !== 'img' || W(r) * H(r) > 0 && ov(s.x, s.x2, r.x, r.x2) > W(s) * 0.8;
      if (s.para || r.k === 'tab' || r.k === 'eq' || r.k === 'raw') return false;
      const touch = gapOf(s, r) < 0;
      if (touch) return true;
      if (s.sz > body * 1.12 || s.n > 45) return false;
      const side = ov(s.y, s.y2, r.y, r.y2) > H(s) * 0.4, g = gapOf(s, r);
      if (side) return g < (s.sz < body * 0.96 ? 16 : 10) && W(s) < colW * 0.45;
      const c = ov(s.x, s.x2, r.x, r.x2) > W(s) * 0.5;
      return c && (s.sz < body * 0.93 ? g < 9 : g < 5 && s.n < 24) && !(s.b && s.sz >= body && s.y < r.y);
    };
    // el recuadro crece hasta incluir todas las etiquetas y trazos que toca
    for (let k = 0; k < 6; k++) {
      merge(k ? 9 : 13); let ch = false;
      for (const r of R) {
        for (const s of segs) if (label(s, r)) { const u = U(r, s); if (u.x < r.x - 0.1 || u.y < r.y - 0.1 || u.x2 > r.x2 + 0.1 || u.y2 > r.y2 + 0.1) { if (!s.para && paraIn(u).length > paraIn(r).length) continue; Object.assign(r, u); ch = true; } }
        for (const q of rot) if (gapOf(q, r) < 18) { const u = U(r, q); if (W(u) * H(u) > W(r) * H(r) + 1) { Object.assign(r, u); ch = true; } }
        for (const c of raw) if (gapOf(c, r) < 1 && !(c.row && c.row.para) && !c.under && !seps.includes(c) && !c.capRule) { const u = U(r, c); if (W(u) * H(u) > W(r) * H(r) + 1 && paraIn(u).length <= paraIn(r).length) { Object.assign(r, u); ch = true; } }
      }
      if (!ch) break;
    }
    { const lit = s => /^\s*\(?[a-zA-Z]\)?[.)]?\s*$/.test(lt(s)) || /^\s*\([a-z]\)/.test(lt(s)) && s.n < 40;
      for (const q of R) if (q.k === 'img') for (const s of segs) if (!s.para && !s.cap && !s.note && lit(s) && s.y - q.y2 > -4 && s.y - q.y2 < 20 && inside({...s, y: q.y, y2: q.y2}, q, 6)) Object.assign(q, U(q, s)); }
    for (let go = true; go;) { go = false; for (let i = 0; i < R.length && !go; i++) for (let j = i + 1; j < R.length; j++) { const a = R[i], b = R[j]; if (a.k !== 'img' || b.k !== 'img') continue; const u = U(a, b), oy = ov(a.y, a.y2, b.y, b.y2), ox = ov(a.x, a.x2, b.x, b.x2);
      if (((oy > Math.min(H(a), H(b)) * 0.5 && ox > -42) || (ox > Math.min(W(a), W(b)) * 0.5 && oy > -26)) && !segs.some(s => inside(s, u) && !inside(s, a) && !inside(s, b) && (s.para || s.cap || s.n > 30))) { R[i] = {...a, ...u}; R.splice(j, 1); go = true; break; } } }
    merge(2);
    P.regs = R.map(r => ({...pad(r, PW, PH), k: r.k}));
    // iconos dentro de un renglón
    P.inl = inline.filter(c => !P.regs.some(r => inside(c, r)));
    for (const c of P.inl) { if (c.row.x > c.x2 - 1 && c.row.x - c.x2 < c.row.sz * 2.2 && Math.max(W(c), H(c)) < c.row.sz * 0.85) { c.row.bullet = true; c.drop = true; } else if (Math.max(W(c), H(c)) < 3.5) c.drop = true; }
    P.inl = P.inl.filter(c => !c.drop);
    for (const c of raw) if (c.under || (H(c) <= 3 && W(c) > 6)) for (let k = 0; k < segs.length; k++) { const s = segs[k]; if (P.regs.some(q => inside(s, q)) || ov(s.x, s.x2, c.x, c.x2) < 4) continue;
      const my = (c.y + c.y2) / 2, st = my < s.base - s.sz * 0.16 && my > s.base - s.sz * 0.42, un = my >= s.base - 0.5 && my < s.base + s.sz * 0.34; if (!st && !un || W(c) > W(s) * 1.15 + 6) continue;
      const it = []; for (const i of s.items) { const n = i.t.length, cw = (i.x2 - i.x) / (n || 1); if (i.x2 <= c.x + 1 || i.x >= c.x2 - 1) { it.push(i); continue; }
        // corte aproximado, ajustado al borde de palabra más cercano
        const snap = v => { v = Math.round(v); if (v <= 1) return 0; if (v >= n - 1) return n; let best = v, bd = 1e9; for (let q = 0; q <= n; q++) if (q === 0 || q === n || (/\s/.test(i.t[q - 1]) !== /\s/.test(i.t[q]))) if (Math.abs(q - v) < bd) { bd = Math.abs(q - v); best = q; } return bd <= 4 ? best : v; };
        const a = snap((c.x - i.x) / cw), z = snap((c.x2 - i.x) / cw), part = (f, t, o) => { if (t > f) it.push({...i, ...o, t: i.t.slice(f, t), x: i.x + f * cw, x2: i.x + t * cw, sp: f ? false : i.sp}); }; part(0, a, {}); part(a, z, st ? {st: true} : {u: true}); part(z, n, {}); }
      const f = finish({items: it}); Object.assign(s, {runs: f.runs, items: f.items}); }
    P.body = body; P.segs = segs;
  }
  const isToc = L => { const rows = []; for (const s of [...L].sort((a, b) => a.base - b.base || a.x - b.x)) { const q = rows[rows.length - 1]; if (q && Math.abs(q[0].base - s.base) < 2) q.push(s); else rows.push([s]); }
    const hit = rows.filter(q => { const t = q.map(lt).join('  ').trim(); return /(\.\s?|·\s?|…\s?){3,}\s*([\divxlc]{1,5})\s*$/i.test(t) || (q.length > 1 && /^\s*[\divxlc]{1,5}\s*$/i.test(lt(q[q.length - 1])) && /\p{L}{2}/u.test(t)); }).length, title = rows.slice(0, 5).some(q => /^\s*([ií]ndice|contenidos?|tabla de contenidos?|(table of )?contents|sum[aá]rio|sommaire|table des mati[eè]res)\b/i.test(q.map(lt).join(' ')));
    return hit >= (title ? 3 : 5) && hit >= rows.length * 0.4; };

  // ---------- documento ----------
  async function load(file, onProg) {
    const task = pdfjsLib.getDocument({data: await file.arrayBuffer(), isEvalSupported: false, useSystemFonts: true, fontExtraProperties: true, canvasFactory: new Factory, verbosity: 0});
    const pdf = await task.promise, meta = await pdf.getMetadata().catch(() => null), pages = [];
    let outline = []; try { for (const o of await pdf.getOutline() || []) { let ds = o.dest; if (typeof ds === 'string') ds = await pdf.getDestination(ds); if (!ds) continue; const pg = typeof ds[0] === 'number' ? ds[0] : await pdf.getPageIndex(ds[0]); outline.push({t: o.title.trim(), p: pg}); } } catch { outline = []; }
    for (let i = 0; i < pdf.numPages; i++) {
      onProg?.(i, pdf.numPages);
      const pg = await pdf.getPage(i + 1);
      try { pages.push(await analyse(pg)); } catch (e) { console.warn('página', i + 1, e); const v = pg.getViewport({scale: 1}); pages.push({W: v.width, H: v.height, segs: [], regs: [{...B(0, 0, v.width, v.height), k: 'img'}], boxes: [], rules: [], rot: [], inl: [], chars: 0, scan: true}); }
      if (i < 4 || i === pdf.numPages - 1) try { const v = await draw(pg, 200 / pg.getViewport({scale: 1}).width, false), q = document.createElement('canvas'); q.width = 20; q.height = 28; const x = q.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(v.c, 0, 0, 20, 28); const d = x.getImageData(0, 0, 20, 28).data; pages[i].sig = Array.from({length: 560}, (_, k) => (d[k * 4] + d[k * 4 + 1] + d[k * 4 + 2]) / 3); } catch {}
      pg.cleanup(); await new Promise(r => setTimeout(r));
    }
    const doc = {pdf, pages, outline, title: meta?.info?.Title || '', author: meta?.info?.Author || '', cache: new Map};
    ornaments(doc); running(doc); labels(doc); covers(doc);
    return doc;
  }
  // adornos repetidos (logos, marcos, marcas de agua) en la misma posición
  function ornaments({pages}) {
    const m = new Map, key = r => [r.x, r.y, r.x2, r.y2].map(v => Math.round(v / 3)).join();
    pages.forEach((p, i) => p.regs.forEach(r => { const k = key(r); (m.get(k) || m.set(k, new Set).get(k)).add(i); }));
    const lim = Math.max(4, pages.length * 0.25);
    pages.forEach(p => { if (p.scan) return; p.regs = p.regs.filter(r => !(m.get(key(r)).size >= lim && W(r) * H(r) < p.W * p.H * 0.5)); });
  }
  // ¿rótulo del gráfico o título del texto? Se decide con varias pistas a la vez
  const TIT = /^\s*(cap[ií]tulo|chapter|chapitre|parte|part|secci[oó]n|section|lecci[oó]n|unidad|ap[eé]ndice|appendix)\b|^\s*\d{1,2}(\.\d{1,2})+\.?\s+\p{L}|^\s*(fuente|source|nota|note|elaboraci[oó]n|adaptad[oa]|cr[eé]dito|foto(graf[ií]a)?)\s*(propia)?\s*[:.]/iu;
  function labels(doc) {
    const {pages, outline} = doc, nz = s => s.toLowerCase().replace(/[^\p{L}\d]/gu, ''), ot = new Set(outline.map(o => nz(o.t))), all = pages.flatMap(p => p.segs), body = mode(all.map(s => s.key), all.map(s => s.para ? s.n : 0)), bz = +(body || '||11').split('|')[2] || 11;
    const pics = p => p.regs.filter(r => r.k === 'img' && !p.scan && !p.noText), used = new Map, inFig = new Map;
    // letras que el libro usa para sus títulos: renglones sueltos, lejos de cualquier gráfico, con párrafo debajo
    pages.forEach((p, pi) => { const R = pics(p); for (const s of p.segs) { if (R.some(r => inside(s, r))) { inFig.set(s.key, (inFig.get(s.key) || 0) + 1); continue; }
      if (s.para || s.note || s.cap || p.run.has(s) || s.key === body || R.some(r => gapOf(s, r) < 40)) continue;
      if (p.segs.some(q => q.para && q.base > s.base && q.y - s.y2 < s.sz * 3.5 && ov(q.x, q.x2, s.x, s.x2) > 0)) (used.get(s.key) || used.set(s.key, new Set).get(s.key)).add(pi); } });
    for (const p of pages) for (const r of pics(p)) {
      const free = s => !s.note && !s.cap && !p.run.has(s) && !p.regs.some(q => inside(s, q)), par = p.segs.filter(s => s.para && s.key === body), colL = mode(par.map(s => Math.round(s.x))) ?? 0;
      for (let k = 0; k < 14; k++) {
        const inn = p.segs.filter(s => inside(s, r)), keys = new Set(inn.map(s => s.key)), fams = new Set(inn.filter(s => s.fam !== (body || '').split('|')[0]).map(s => s.fam)); let hit = null;
        for (const s of p.segs) { if (!free(s)) continue; const t = lt(s).trim(), dn = s.y - r.y2, up = r.y - s.y2, vert = ov(s.x, s.x2, r.x, r.x2) > W(s) * 0.5, side = ov(s.y, s.y2, r.y, r.y2) > H(s) * 0.5;
          const g = vert ? Math.max(dn, up) : side ? Math.max(s.x - r.x2, r.x - s.x2) : 1e9; if (g > Math.min(44, Math.max(s.sz, bz) * 3) || (!vert && g > 26)) continue;
          if (TIT.test(t) || ot.has(nz(t)) || (s.para && (s.key === body || !keys.has(s.key))) || s.n > 110) continue;
          // no saltar por encima de otro renglón
          const mid = dn > up ? B(s.x, r.y2, s.x2, s.y) : B(s.x, s.y2, s.x2, r.y); if (vert && p.segs.some(q => q !== s && free(q) && ov(q.x, q.x2, mid.x, mid.x2) > 0 && (q.y + q.y2) / 2 > mid.y && (q.y + q.y2) / 2 < mid.y2)) continue;
          let v = 0; const row = p.segs.filter(q => q !== s && free(q) && Math.abs(q.base - s.base) < 3 && q.x > r.x - 20 && q.x2 < r.x2 + 20 && !q.para);
          if (keys.has(s.key)) v += 3; else if (fams.has(s.fam)) v += 2; else if (inFig.get(s.key) >= 2) v += 1;
          if (row.length) v += 2;
          if (vert) { // distancia: un rótulo está pegado al gráfico; un título, a su párrafo
            const o = p.segs.filter(q => q !== s && free(q) && Math.abs(q.base - s.base) > 3 && ov(q.x, q.x2, r.x, r.x2) > 0 && (dn > up ? q.base > s.base : q.base < s.base)).map(q => dn > up ? q.y - s.y2 : s.y - q.y2), d2 = o.length ? Math.max(0, Math.min(...o)) : 60;
            if (Math.max(0, g) < d2 * 0.65) v += 1; if (d2 < Math.max(0, g) * 0.8) v -= 2; }
          if (g < 8) v += 1;
          if (Math.abs((s.x + s.x2) - (r.x + r.x2)) < W(r) * 0.08) v += 1; else if (s.x > colL + bz * 1.5) v += 1; else if (Math.abs(s.x - colL) < 3) v -= 1;
          if ((used.get(s.key)?.size || 0) >= 2) v -= keys.has(s.key) && row.length ? 2 : 4; else if (used.get(s.key)?.size === 1) v -= 1;
          if (v >= (s.key === body ? 3 : 2)) { hit = s; break; } }
        if (!hit) break;
        Object.assign(r, U(r, pad(hit, p.W, p.H, 4)));
      }
    }
    // recuadros que ahora se tocan son un solo gráfico
    for (const p of pages) for (let go = true; go;) { go = false; for (let i = 0; i < p.regs.length && !go; i++) for (let j = i + 1; j < p.regs.length; j++) { const a = p.regs[i], b = p.regs[j]; if (gapOf(a, b) < -3) { p.regs[i] = {...a, ...U(a, b), k: a.k === 'img' || b.k === 'img' ? 'img' : a.k}; p.regs.splice(j, 1); go = true; break; } } }
  }
  // la portada (y sus copias en las primeras páginas) no se repite dentro del libro
  function covers(doc) {
    const P = doc.pages, a = P[0]; doc.covers = new Set; if (!a || P.length < 2) return;
    const area = a.regs.reduce((t, r) => t + W(r) * H(r), 0) / (a.W * a.H), par = a.segs.filter(s => s.para).length;
    if (!(a.noText || a.scan || (area > 0.35 && par < 8) || (a.chars < 260 && !par))) return;
    doc.covers.add(0);
    const like = (x, y) => { if (!x || !y) return false; let d = 0, sd = 0, m = x.reduce((p, q) => p + q, 0) / x.length; x.forEach((v, i) => { d += Math.abs(v - y[i]); sd += Math.abs(v - m); }); return d / x.length < 14 && d < sd * 0.45; };
    for (const i of [1, 2, 3, P.length - 1]) if (P[i] && i !== 0 && like(a.sig, P[i].sig) && P[i].chars < 400) doc.covers.add(i);
  }
  // encabezados, pies y números de página
  function running({pages}) {
    const norm = s => lt(s).toLowerCase().replace(/\d+/g, '#').replace(/[^\p{L}#]+/gu, ' ').trim(), cnt = new Map, edge = [], bz = mode(pages.flatMap(p => p.segs.map(s => Math.round(s.sz * 2) / 2)), pages.flatMap(p => p.segs.map(s => s.para ? s.n : 0))) || 11;
    pages.forEach((p, i) => {
      const f = p.segs.filter(s => !p.regs.some(r => inside(s, r))).sort((a, b) => a.base - b.base), bases = [...new Set(f.map(s => Math.round(s.base / 2)))];
      const E = new Set([...bases.slice(0, 2), ...bases.slice(-2)]);
      edge[i] = f.filter(s => E.has(Math.round(s.base / 2)) && (s.y < p.H * 0.14 || s.y2 > p.H * 0.86));
      edge[i].forEach(s => { const k = norm(s) + '|' + (s.y < p.H / 2 ? 't' : 'b') + Math.round(s.base / 6); (cnt.get(k) || cnt.set(k, new Set).get(k)).add(i); s.rk = k; });
    });
    pages.forEach((p, i) => { p.run = new Set;
      for (const s of edge[i]) if (cnt.get(s.rk).size >= 3 && !s.para && s.sz < bz * 1.12 && !/^#?$/.test(norm(s))) p.run.add(s);
      for (const s of edge[i]) { const t = lt(s).trim(); if ((/^[-–—\s.|]*(\d{1,4}|[ivxlc]{1,6})[-–—\s.|]*$/i.test(t) || /^(p[aá]g(ina|e|\.)?)\s*\d+/i.test(t)) && !p.segs.some(q => q !== s && !p.run.has(q) && Math.abs(q.base - s.base) < 3)) p.run.add(s); } });
  }

  // ---------- armado ----------
  // franjas con columnas: un pasillo vertical libre con párrafos a ambos lados
  function columns(L, figs) {
    const T = L.filter(l => l.para); if (T.length < 10) return [];
    const x0 = Math.min(...L.map(l => l.x)), x1 = Math.max(...L.map(l => l.x2)), w = x1 - x0, all = [...L, ...figs].sort((a, b) => a.y - b.y);
    const runs = (cut, A) => { const cr = A.filter(l => l.x < cut - 3 && l.x2 > cut + 3), out = [], ys = [-1e9, ...cr.flatMap(c => [c.y, c.y2]).sort((a, b) => a - b), 1e9];
      for (let k = 0; k < ys.length - 1; k++) { const a = ys[k], b = ys[k + 1]; if (b - a < 20 || cr.some(c => c.y < b - 1 && c.y2 > a + 1)) continue; const I = A.filter(l => (l.y + l.y2) / 2 > a && (l.y + l.y2) / 2 < b), t = I.filter(l => l.para), l = t.filter(q => q.x2 <= cut + 3), r = t.filter(q => q.x >= cut - 3);
        if (l.length >= 3 && r.length >= 3 && med(l.map(W)) > w * 0.2 && med(r.map(W)) > w * 0.2 && Math.min(...r.map(q => q.x)) - Math.max(...l.map(q => q.x2)) >= 6) out.push({a, b, n: Math.min(l.length, r.length)}); }
      return out; };
    let best = null; for (let x = x0 + w * 0.22; x < x0 + w * 0.8; x += 2) { const q = runs(x, all), n = q.reduce((a, b) => a + b.n, 0); if (q.some(b => b.n >= 5) && (!best || n > best.n || (n === best.n && x < best.x1 + 2.5 && (best.x1 = x)))) if (!best || n > best.n) best = {x, x1: x, n, q}; }
    if (!best) return [];
    const cut = (best.x + best.x1) / 2;
    return best.q.map(b => { const I = all.filter(l => (l.y + l.y2) / 2 > b.a && (l.y + l.y2) / 2 < b.b), ed = [cut];
      for (const side of [I.filter(l => l.x2 <= cut + 3), I.filter(l => l.x >= cut - 3)]) { const sx = Math.min(...side.map(l => l.x)), sw = Math.max(...side.map(l => l.x2)) - sx; if (sw < w * 0.42) continue; for (let x = sx + sw * 0.35; x < sx + sw * 0.65; x += 2) if (runs(x, side).some(q => q.n >= 5 && q.a < -1e8 && q.b > 1e8)) { ed.push(x + 2); break; } }
      return {...b, ed: [-1e9, ...ed.sort((a, b) => a - b), 1e9]}; });
  }
  function ordered(p, o) {
    const skip = s => (o.head && p.run.has(s)) || s.bad || p.regs.some(r => !r.off && inside(s, r));
    let L = p.segs.filter(s => !skip(s));
    const figs = p.regs.filter(r => !r.off).map(r => ({...r, fig: r})), bands = columns(L.filter(s => !s.note), figs);
    const setCol = e => { const y = (e.y + e.y2) / 2; e.col = 0; const b = bands.find(b => y > b.a && y < b.b) || (e.note && bands[bands.length - 1]); if (b) for (let i = 0; i < b.ed.length - 1; i++) if (e.x >= b.ed[i] - 4 && e.x2 <= b.ed[i + 1] + 4) e.col = i + 1; };
    L.forEach(setCol);
    { // vuelve a unir los trozos de un mismo renglón
      const m = []; for (const s of [...L].sort((a, b) => a.base - b.base || a.x - b.x)) { const q = m.find(z => z.col === s.col && Math.abs(z.base - s.base) < 1.5 && Math.max(z.sz, s.sz) < Math.min(z.sz, s.sz) * 1.6 && s.x >= z.x2 - 1); if (q) { const gap = q.mono && s.mono ? '\u00a0'.repeat(Math.min(12, Math.max(1, Math.round((s.x - q.x2) / (s.sz * 0.6)) - 1))) : '', u = finish({items: [...q.items, {...s.items[0], sp: true, t: gap + s.items[0].t}, ...s.items.slice(1)]}); m[m.indexOf(q)] = {...u, col: q.col, para: q.para || s.para, note: q.note, cap: q.cap, bullet: q.bullet}; } else m.push(s); } L = m; }
    // iconos en línea
    for (const c of p.inl || []) { const l = L.find(l => ov(l.y, l.y2, c.y, c.y2) > H(c) * 0.5 && gapOf(l, c) < l.sz * 2.3); if (l && !l.icon?.includes(c)) { const id = {...pad(c, p.W, p.H, 1), k: 'ico'}; const it = [...l.items.map(i => ({...i})), {t: '', x: c.x, x2: c.x2, base: l.base, sz: l.sz, img: id, sp: false}].sort((a, b) => a.x - b.x); const f = finish({items: it}); L[L.indexOf(l)] = {...f, para: l.para, note: l.note, cap: l.cap, icon: [c]}; } }
    const all = [...L, ...figs]; all.forEach(setCol);
    all.sort((a, b) => (a.fig ? a.y : a.base - a.sz * 0.82) - (b.fig ? b.y : b.base - b.sz * 0.82) || a.x - b.x);
    if (!bands.length) return all;
    const out = []; let band = []; const flush = () => { band.sort((a, b) => a.col - b.col); out.push(...band); band = []; };
    for (const e of all) { if (!e.col) { flush(); out.push(e); } else band.push(e); } flush(); return out;
  }
  const add = (b, r) => { const p = b.runs[b.runs.length - 1]; if (p && !p.img && !r.img && !p.ref && !r.ref && !p.b === !r.b && !p.i === !r.i && !p.sup === !r.sup && !p.sub === !r.sub && !p.mo === !r.mo && !p.sc === !r.sc && !p.u === !r.u && !p.st === !r.st && p.z === r.z && !p.dc && !r.dc) p.t += r.t; else b.runs.push({...r}); };
  function join(b, l, dict) {
    const a = [...b.runs].reverse().find(r => !r.img), first = lt(l).trimStart(), rs = l.runs.map(r => ({...r})); if (rs[0]) rs[0].t = rs[0].t.trimStart();
    if (a) { a.t = a.t.trimEnd(); const w = b.runs.map(r => r.t).join('').match(/([\p{L}]+)([-\u00ad\u2010])$/u), n = first.match(/^\p{L}+/u);
      if (w && n && (w[2] === '\u00ad' || /^\p{Ll}/u.test(first) || dict.has((w[1] + n[0]).toLowerCase()))) { const A = w[1].toLowerCase(), C = n[0].toLowerCase(); if (w[2] === '\u00ad' || dict.has(A + C) || !dict.has(A + '-' + C)) a.t = a.t.slice(0, -1); }
      else if (!/[—\/]$|\p{L}-$/u.test(a.t)) add(b, {...a, t: ' ', sup: false, sub: false, ref: undefined, dc: undefined, z: undefined}); }
    rs.forEach(r => add(b, r));
  }
  const DIA = /^\s*[–—―-]\s*(?=[\p{L}¿¡"“«…])/u, END = /[.!?…:;»”"’)\]]\s*$/, BUL = /^\s*([•●▪■◦‣·○]|\uf0b7|\uf0a7)\s*/, NUM = /^\s*(\d{1,2}|[a-z])[.)]\s+/;

  function build(doc, o) {
    const {pages} = doc, sizes = [], ws = [];
    pages.forEach(p => p.segs.forEach(s => { if (!s.note) { sizes.push(Math.round(s.sz * 2) / 2); ws.push(s.para ? s.n : s.n * 0.3); } }));
    const body = mode(sizes, ws) || 11, dict = new Set;
    pages.forEach(p => p.segs.forEach(s => (lt(s).toLowerCase().match(/\p{L}+(?:-\p{L}+)*/gu) || []).forEach(w => dict.add(w))));
    const boldBody = (() => { let a = 0, n = 0; pages.forEach(p => p.segs.forEach(s => { if (s.para) { n += s.n; if (s.b) a += s.n; } })); return a > n * 0.4; })();
    const lead = med(pages.flatMap(p => { const L = p.segs.filter(s => s.para && Math.abs(s.sz - body) < 0.6).sort((a, b) => a.x - b.x > 20 ? 1 : a.base - b.base), g = []; for (let i = 1; i < L.length; i++) { const d = L[i].base - L[i - 1].base; if (d > body * 0.8 && d < body * 2.2) g.push(d); } return g; })) || body * 1.25;
    // margen izquierdo típico de páginas pares e impares, y si el texto va justificado
    const parity = [0, 1].map(k => mode(pages.filter((p, i) => i % 2 === k).flatMap(p => p.segs.filter(s => s.para && Math.abs(s.sz - body) < 0.6).map(s => Math.round(s.x)))));
    let jy = 0, jn = 0; pages.forEach(p => { const L = p.segs.filter(s => s.para && Math.abs(s.sz - body) < 0.6), m = new Map; L.forEach(s => { const k = Math.round(s.x2 / 2); m.set(k, (m.get(k) || 0) + 1); }); jn += L.length; jy += Math.max(0, ...[...m].map(([k, v]) => v + (m.get(k + 1) || 0))); });
    const just = jy > jn * 0.45, out = [], notes = []; let cur = null, held = [], lastNote = null, prev = null, pp = -1;
    const flush = () => { if (cur) out.push(cur); cur = null; out.push(...held); held = []; };
    pages.forEach((p, pi) => {
      if (o.skip?.has(pi) || doc.covers.has(pi)) return;
      if (p.whole) { flush(); out.push({k: 'fig', page: pi, r: {...B(0, 0, p.W, p.H), k: 'img'}, w: 1, whole: true}); prev = null; return; }
      const E = ordered(p, o), txt = E.filter(e => !e.fig && !e.note);
      // márgenes de cada columna
      const mg = {}; for (const c of new Set(E.map(e => e.col))) { const L = txt.filter(e => e.col === c && e.para && Math.abs(e.sz - body) < body * 0.15 && !box(p, e)); if (L.length > 1) { const xs = L.map(l => Math.round(l.x)); const m = mode(xs); const lo = Math.min(...xs.filter(x => xs.filter(z => Math.abs(z - x) < 2).length >= Math.max(2, L.length * 0.12)), m); mg[c] = {L: lo, R: [...L].map(l => l.x2).sort((a, b) => b - a)[Math.floor(L.length * 0.08)]}; } }
      if (Object.keys(mg).some(k => k > 0)) mg[0] = {L: Math.min(...txt.map(t => t.x)), R: Math.max(...txt.map(t => t.x2))};
      const PL = parity[pi % 2]; if (mg[0] && PL != null && !Object.keys(mg).some(k => k > 0) && mg[0].L > PL + 2 && mg[0].L < PL + body * 4 && txt.some(t => Math.abs(t.x - PL) < 2)) mg[0].L = PL;
      p.mg = mg; const near = c => { for (let k = 2; k < 13; k += 2) if (pages[pi - k]?.mg?.[c]) return pages[pi - k].mg[c]; return pages[pi - 1]?.mg?.[c]; }, M = c => mg[c] || near(c) || {L: Math.min(...txt.map(t => t.x), p.W * 0.2), R: Math.max(...txt.map(t => t.x2), p.W * 0.8)};
      const taken = new Set;
      // pies de figura
      for (const f of E) if (f.fig) { const c = [];
        const cand = txt.filter(s => !taken.has(s) && !s.fig && ov(s.x, s.x2, f.x, f.x2) > Math.min(W(s), W(f)) * 0.3);
        let h = cand.filter(s => s.cap && ((s.y - f.y2 > -6 && s.y - f.y2 < 34) || (f.y - s.y2 > -6 && f.y - s.y2 < 40))).sort((a, b) => Math.abs((a.y + a.y2) / 2 - (f.y + f.y2) / 2) - Math.abs((b.y + b.y2) / 2 - (f.y + f.y2) / 2))[0];
        if (!h && f.k === 'img') h = cand.find(s => s.y - f.y2 > -4 && s.y - f.y2 < 16 && s.sz < body * 0.93 && !s.para);
        if (h) { c.push(h); let q = h; for (const s of txt.filter(s => s.base > h.base).sort((a, b) => a.base - b.base)) if (s.base - q.base < h.sz * 1.7 && Math.abs(s.sz - h.sz) < 0.4 && ov(s.x, s.x2, h.x, h.x2) > 0 && (s.sz < body * 0.96 || Math.abs((s.x + s.x2) - (h.x + h.x2)) < 8 || (q.n > 30 && s.i === h.i && s.i) || (Math.abs(s.x - h.x) < 2 && s.base - q.base < h.sz * 1.32))) { c.push(s); q = s; } else if (s.base - q.base > h.sz * 2) break; c.forEach(s => taken.add(s)); }
        f.cap2 = c; }
      const caps = new Set, beside = (q0, f) => txt.filter(q => q !== q0 && !taken.has(q) && q.x > f.x + 2 && q.x - f.x2 < body * 1.8 && q.x - f.x2 > -body * 0.6 && ov(q.y, q.y2, f.y, f.y2) > 1 && q.n > 12).sort((a, b) => a.base - b.base);
      // letra capital: conserva su tamaño y se une al primer renglón que tiene a la derecha
      for (const l of txt) if (!taken.has(l) && l.n <= 2 && l.sz > body * 1.8 && /^\s*\p{L}/u.test(lt(l))) { const side = beside(l, l); if (side.length) { const a = side[0]; a.pre = {t: lt(l).trim(), b: l.b, i: l.i}; const z = Math.min(6, l.sz / a.sz); if (Math.abs(a.base - l.base) < a.sz * 0.35) a.pre.z = Math.round(z * 100) / 100; else a.pre.dc = Math.round(z * 100) / 100; side.forEach(q => q.dc = l); caps.add(l); } }
      // capital dibujada o figura pequeña con el texto a la derecha: flota a la izquierda
      for (const f of E) if (f.fig && f.k === 'img' && !f.cap2.length && W(f) < body * 8 && H(f) < body * 9 && H(f) > body * 1.5) { const side = beside(f, f); if (side.length >= 2 && Math.abs(side[0].y - f.y) < body * 1.1 && !side[0].pre) { side[0].pre = {t: '', img: {...f.fig, k: 'cap', w: W(f) / body}}; side.forEach(q => q.dc = f); caps.add(f); } }
      let note = null, nn = 0, first = true;
      for (let ei = 0; ei < E.length; ei++) {
        const l = E[ei];
        if (caps.has(l)) continue;
        if (l.fig) { const m = M(l.col), capt = {runs: []}; l.cap2.forEach(s => join(capt, s, dict));
          const b = {k: 'fig', kind: l.k, page: pi, r: l.fig, w: Math.min(1, W(l) / Math.max(60, m.R - m.L)), cap: capt.runs.length ? capt.runs : null, csz: l.cap2[0]?.sz, alt: p.segs.filter(s => inside(s, l)).map(s => lt(s).trim()).join(' ').slice(0, 300)};
          held.push(b); continue; }
        if (taken.has(l)) continue;
        const t = lt(l).trim(); if (!t && !l.runs.some(r => r.img)) continue;
        if (l.note) { // nota al pie, siempre como texto
          const m = t.match(NOTE), num = m && (m[1] || m[2] || m[3]), sup = l.runs[0].sup || l.runs[0].t.trim() === (num || m?.[4]);
          if (m && (m[4] || sup || !note || +num === nn + 1)) { const c = {t: num || m[4], page: pi, sz: l.sz, runs: []}; let cut = l.runs.map(r => r.t).join('').match(NOTE)[0].length; for (const r of l.runs) { const z = Math.min(cut, r.t.length); cut -= z; const u = r.t.slice(z); if (u) add(c, {...r, t: u}); } if (c.runs[0]) c.runs[0].t = c.runs[0].t.trimStart(); notes.push(c); note = lastNote = c; if (num) nn = +num; }
          else if (note || lastNote) join(note || lastNote, l, dict); else { note = lastNote = {t: '', sz: l.sz, page: pi, runs: l.runs.map(r => ({...r}))}; notes.push(note); }
          continue;
        }
        const m = M(l.col), bx = box(p, l), Lx = bx ? Math.min(...txt.filter(s => box(p, s) === bx).map(s => s.x)) : m.L, Rx = bx ? Math.max(...txt.filter(s => box(p, s) === bx).map(s => s.x2)) : m.R, wid = Rx - Lx || 1;
        const same = prev && pp === pi && prev.col === l.col, gap = same ? l.base - prev.base : 1e9, x = l.dc ? Lx : l.x, ind = x - Lx, rgt = Rx - l.x2;
        const big = l.sz > body * 1.13, center = Math.abs(ind - rgt) < Math.max(6, wid * 0.03) && ind > body * 1.2 && rgt > body * 1.2, short = W(l) < wid * 0.88;
        const alone = !l.para || gap > lead * 1.25;
        const head = (big && l.n < 160) || (l.b && !boldBody && l.n < 110 && short && !l.para && l.sz >= body * 0.95 && !/[,;]$/.test(t) && !BUL.test(t) && (gap > lead * 1.15 || (cur?.k === 'h' && Math.abs(cur.sz - l.sz) < 0.5)));
        const start = k => { flush(); cur = {page: pi, y: l.y, ...k, runs: []}; if (l.pre) add(cur, l.pre); l.runs.forEach((r, i) => add(cur, i ? r : {...r, t: l.pre ? r.t.trimStart() : r.t.trimStart()})); };
        if (p.toc) { // índice impreso: un renglón por entrada, con enlace si el capítulo existe
          const g = t.match(/^(.*?)[\s.·…]*?([\s.·…]{2,}|\s)([\divxlc]{1,5})$/i), num = g && (/([.·…]\s*){2}/.test(g[2] + g[1].slice(-3)) || (l.items.length > 1 && l.x2 - l.items[l.items.length - 1].x < l.sz * 4 && l.items[l.items.length - 1].x - l.items[l.items.length - 2].x2 > l.sz)) ? g[3] : '';
          if (num) { start({k: 'p', toc: num, sz: l.sz, n: 1, q: Math.max(0, ind)}); let cut = l.runs.reduce((a, r) => a + r.t.length, 0) - lt(l).trimStart().length; const keep = g[1].replace(/[\s.·…]+$/, '').length; let c = 0; cur.runs = cur.runs.map(r => { const u = r.t.slice(0, Math.max(0, keep - c)); c += r.t.length; return {...r, t: u}; }).filter(r => r.t); prev = l; pp = pi; continue; }
          if (cur?.toc) flush();
        }
        if (head) {
          if (cur?.k === 'h' && Math.abs(cur.sz - l.sz) < 0.6 && (gap < l.sz * 1.75) && cur.b === l.b) join(cur, l, dict);
          else start({k: 'h', sz: l.sz, b: l.b, center});
        } else {
          const li = l.bullet || BUL.test(t) || (NUM.test(t) && !l.para) || (NUM.test(t) && gap > lead * 0.9 && cur?.li);
          const chg = cur && cur.k === 'p' && !!cur.mono !== !!l.mono; const bsz = Math.abs((cur?.sz || 0) - l.sz) < l.sz * 0.08, cont = cur && cur.k === 'p' && bsz && cur.bx === bx;
          let nw = !cont || li || chg;
          if (cont && same && DIA.test(t) && (END.test(lt(prev)) || prev.x2 < Rx - body * 2)) nw = true;
          if (cont && same && l.mono) {  }
          if (cont && !li && l.mono && cur.mono) nw = !same || gap > l.sz * 2.4;
          else if (cont && !li && !nw) {
            if (same) {
              const inc = l.x - (prev.dc ? Lx : prev.x), pShort = prev.x2 < Rx - Math.max(body * 2.2, wid * 0.12);
              if (l.dc) nw = false;
              else if (gap > Math.max(lead, l.sz * 1.15) * 1.32) nw = true;
              else if (cur.center && center) nw = !!o.verse;
              else if (cur.n === 1 && cur.x0 != null && l.x < cur.x0 - body * 0.6) nw = false;            // primera línea con sangría, sigue normal
              else if (cur.n === 1 && inc > body * 0.6 && !pShort) { cur.hang = true; nw = false; }           // sangría francesa
              else if (cur.hang && inc < -body * 0.6) nw = true;
              else if (inc > body * 0.6) nw = !cur.hang || pShort;
              else if (Math.abs(inc) < body * 0.6 && pShort && (END.test(lt(prev)) || /^[\p{Lu}¿¡—–"«“\d]/u.test(t))) nw = true;
              else if (inc < -body * 0.6 && cur.n > 1) nw = true;
            } else { // cambio de página o columna
              const last = cur.runs.map(r => r.t).join('');
              nw = (ind > body * 0.7 && !(cur.q > 0 && Math.abs(cur.q - ind) < 4)) || (END.test(last) && !/^\p{Ll}/u.test(t)) || (cur.li && /^\p{Lu}/u.test(t)) || cur.center;
            }
          }
          if (nw) { const nx0 = E.slice(ei + 1).find(s => !s.fig), quote = nx0 && nx0.base > l.base && nx0.base - l.base < l.sz * 2 && Math.abs(nx0.x - l.x) < 2 && (Math.abs(nx0.x2 - l.x2) < 4 || nx0.x2 < l.x2); const k = {mono: l.mono, k: 'p', sz: l.sz, bx, n: 0, x0: x, li, center: center && short && !quote, right: !center && !l.para && ind > wid * 0.35 && rgt < 3, sp: same && gap > lead * 1.5, first: prev == null || out[out.length - 1]?.k === 'h'}; start(k); cur.cx = nx0 && l.mono && nx0.mono ? Math.min(l.x, nx0.x) : l.x;
            // ¿sangría, cita con margen o normal? Se mira el renglón siguiente
            const nx = E.slice(ei + 1).find(s => !s.fig), nsame = nx && nx.col === l.col && nx.base - l.base < l.sz * 2 && nx.base > l.base;
            if (li) { cur.q = Math.max(0, ind); if (BUL.test(t)) { const f = cur.runs[0]; const all = cur.runs.map(r => r.t).join('').match(BUL)[0].length; let c = all; for (const r of cur.runs) { const z = Math.min(c, r.t.length); r.t = r.t.slice(z); c -= z; } } cur.mark = BUL.test(t) || l.bullet ? '•' : ''; }
            else if (!cur.center && !cur.right) { if (ind > body * 0.6) { if (nsame && Math.abs(nx.x - l.x) < body * 0.5 && l.x2 > Rx - ind * 1.6 - body * 2 && !DIA.test(t) && !DIA.test(lt(nx)) && !(END.test(t) && l.x2 < Rx - body)) cur.q = ind; else cur.ind = Math.min(ind / l.sz, 4); } }
            else cur.q = 0; }
          else { if (l.mono && cur.mono) { const pad = Math.max(0, Math.round((l.x - cur.cx) / (l.sz * 0.6))); add(cur, {t: '\n' + '\u00a0'.repeat(Math.min(24, pad)), mo: true}); l.runs.forEach(r => add(cur, r)); } else join(cur, l, dict); if (cur.li) cur.hang = false; }
          cur.n = (cur.n || 0) + 1;
        }
        prev = l; pp = pi; first = false;
      }
    });
    flush();
    const ch = chapters(out, doc, body); link(out, notes, ch);
    return {blocks: out, notes, body, lead, just, chapters: ch};
  }
  const box = (p, l) => p.boxes.filter(b => inside(l, b) && W(b) * H(b) < p.W * p.H * 0.6).sort((a, b) => W(a) * H(a) - W(b) * H(b))[0] || null;

  // une cada llamada (superíndice) con su nota
  function link(blocks, notes, ch) {
    const by = new Map; notes.forEach((n, i) => { n.id = i + 1; by.set(n.page + '|' + n.t, n); });
    for (const b of blocks) { const lists = [b.runs, b.cap].filter(Boolean); for (const R of lists) for (let i = 0; i < R.length; i++) { const r = R[i], m = r.t && r.t.trim().replace(/[\[\]()]/g, ''); if (!m || r.ref) continue;
      if (r.sup || /^[*†‡§¶]+$/.test(m)) { const parts = r.t.split(/([,\s]+)/), rep = parts.map(q => { const k = q.replace(/[\[\]()]/g, ''), n = k && (by.get(b.page + '|' + k) || by.get(b.page + 1 + '|' + k)); return n && !n.used ? (n.used = true, {...r, t: k, ref: n}) : {...r, t: q}; }); if (rep.some(q => q.ref)) { R.splice(i, 1, ...rep.filter(q => q.t)); i += rep.length - 1; } }
      else { const g = r.t.match(/^(.*?)(\[(\d{1,3})\]|[*†‡]+)(.*)$/s); if (g) { const n = by.get(b.page + '|' + (g[3] || g[2])); if (n && !n.used) { n.used = true; R.splice(i, 1, ...[{...r, t: g[1]}, {...r, t: g[3] || g[2], ref: n}, {...r, t: g[4]}].filter(q => q.t)); } } } } }
    // cada nota va al final de SU página: tras el último bloque que empieza en ella
    blocks.forEach((b, i) => [b.runs, b.cap].forEach(R => R?.forEach(r => { if (r.ref) r.ref.from = i; })));
    notes.forEach(n => { let k = 0; blocks.forEach((b, i) => { if (b.page <= n.page) k = i; }); if (n.from != null) { const c = ch.find(c => n.from >= c.from && n.from < c.to); if (c) k = Math.max(c.from, Math.min(k, c.to - 1)); } n.at = k; });
  }
  function chapters(bl, doc, body) {
    const T = b => b.runs.map(r => r.t).join('').replace(/\s+/g, ' ').trim(), tocP = new Set(bl.filter(b => b.toc).map(b => b.page)), hs = bl.map((b, i) => b.k === 'h' && !(tocP.has(b.page) && !/^\s*([ií]ndice|contenido|tabla|contents|table|sum|somm)/i.test(T(b))) ? i : -1).filter(i => i >= 0), nz = s => s.toLowerCase().replace(/[^\p{L}\d]/gu, '');
    const sz = [...new Set(hs.map(i => Math.round(bl[i].sz)))].sort((a, b) => b - a); hs.forEach(i => bl[i].lv = Math.min(4, sz.indexOf(Math.round(bl[i].sz)) + 1));
    let st = [];
    if (doc.outline.length > 1) { for (const o of doc.outline) { let i = hs.find(i => bl[i].page === o.p && (nz(T(bl[i])).includes(nz(o.t)) || nz(o.t).includes(nz(T(bl[i]))) )); if (i == null) i = bl.findIndex(b => b.page >= o.p && b.k); if (i >= 0 && !st.some(s => s.i === i)) st.push({i, t: o.t}); } }
    if (st.length < 2) { const re = /^(cap[ií]tulo|chapter|chapitre|parte|part|pr[oó]logo|prologue|ep[ií]logo|epilogue|introducci[oó]n|introduction|introdu[cç][aã]o|ap[eé]ndice|appendix|conclusi[oó]n|conclusion|lecci[oó]n|unidad|unit)\b/i;
      let c = hs.filter(i => re.test(T(bl[i])) && bl[i].sz > body * 1.12); if (c.length < 2) { const s = sz.find(z => hs.filter(i => Math.round(bl[i].sz) === z).length >= 2 && z > body * 1.13); c = s ? hs.filter(i => Math.round(bl[i].sz) >= s) : hs.slice(0, 1); }
      if (c.length > 1) { const z = Math.min(...c.map(i => Math.round(bl[i].sz))); c = hs.filter(i => c.includes(i) || Math.round(bl[i].sz) >= z); }
      st = c.map(i => ({i, t: T(bl[i])}));
      // "Capítulo 1" + título en otro tamaño
      st = st.filter((s, k) => { const p = st[k - 1]; return !(p && bl.slice(p.i + 1, s.i).every(b => b.k === 'h')) || (p.t += '. ' + s.t, false); });
      st.forEach(s => { const n = bl[s.i + 1]; if (n?.k === 'h' && /^(cap|chap|part|\d|[IVX]+\b)/i.test(s.t) && s.t.length < 16) s.t += '. ' + T(n); }); }
    st.sort((a, b) => a.i - b.i); if (!st.length || st[0].i > 0) st.unshift({i: 0, t: st.length ? 'Inicio' : doc.title || 'Texto'});
    return st.map((s, k) => ({t: s.t.slice(0, 160), from: s.i, to: st[k + 1]?.i ?? bl.length})).filter(c => c.to > c.from);
  }

  // ---------- muestra: tres páginas variadas para la vista previa ----------
  const NAMES = {titulo: 'título', subtitulo: 'subtítulo', parrafo: 'párrafos', sangria: 'sangrías', nota: 'nota al pie', negrita: 'negrita', cursiva: 'cursiva', grafico: 'gráfico', tabla: 'tabla', formula: 'fórmula', capital: 'letra capital', cita: 'cita', lista: 'lista', subrayado: 'subrayado', tachado: 'tachado', recuadro: 'recuadro', centrado: 'texto centrado', codigo: 'código', pie: 'pie de figura'};
  const WT = {titulo: 3, subtitulo: 3, sangria: 2, nota: 4, negrita: 2.5, cursiva: 2.5, capital: 3, cita: 2, lista: 2, tabla: 2.5, grafico: 2, parrafo: 1};
  function samples(doc, res, skip) {
    const P = new Map, top = Math.min(9, ...res.blocks.filter(b => b.k === 'h').map(b => b.lv || 2));
    res.blocks.forEach((b, i) => {
      if (skip?.has(b.page) || doc.covers.has(b.page)) return;
      const p = P.get(b.page) || P.set(b.page, {page: b.page, from: i, to: i + 1, n: 0, f: new Set, toc: 0, whole: false}).get(b.page); p.to = i + 1; const f = p.f, on = (c, k) => c && f.add(k);
      if (b.whole || (b.k === 'fig' && doc.pages[b.page].noText)) p.whole = true;
      const t = (b.runs || []).reduce((a, r) => a + r.t.length, 0); if (b.toc) p.toc++;
      if (b.k === 'fig') { f.add({tab: 'tabla', eq: 'formula'}[b.kind] || 'grafico'); on(b.cap, 'pie'); return; }
      if (b.k === 'h') { f.add((b.lv || 2) === top ? 'titulo' : 'subtitulo'); return; }
      p.n += t; on(t > 120, 'parrafo'); on(b.ind > 0.5, 'sangria'); on(b.q > 2 && !b.li, 'cita'); on(b.li, 'lista'); on(b.center, 'centrado'); on(b.bx, 'recuadro'); on(b.mono, 'codigo');
      for (const q of b.runs) { if (q.t.trim().length < 2 && !q.dc && !q.img && !q.ref) continue; on(q.b, 'negrita'); on(q.i, 'cursiva'); on(q.u, 'subrayado'); on(q.st, 'tachado'); on(q.dc || q.z > 1.6 || q.img?.k === 'cap', 'capital'); }
    });
    for (const n of res.notes) for (const p of P.values()) if (n.at >= p.from && n.at < p.to) p.f.add('nota');
    let L = [...P.values()].filter(p => !p.whole && p.toc < 3 && p.n + p.f.size > 0); if (!L.length) L = [...P.values()];
    const max = Math.max(1, ...L.map(p => p.n)), out = [], seen = new Set, val = p => [...p.f].reduce((a, k) => a + (WT[k] || 1.5) * (seen.has(k) ? 0.35 : 1), 0) + 3 * Math.min(1, p.n / max);
    const take = (kind, C) => { const c = C.filter(p => !out.some(o => o.page === p.page)).sort((a, b) => val(b) - val(a) || b.n - a.n)[0]; if (!c) return; c.f.forEach(k => seen.add(k)); out.push({kind, page: c.page, from: c.from, to: c.to, has: Object.keys(NAMES).filter(k => c.f.has(k)).map(k => NAMES[k])}); };
    take('Texto', L.filter(p => p.n >= max * 0.7));                       // 1: de las que más texto tienen, la más variada
    const G = L.filter(p => ['grafico', 'tabla', 'formula'].some(k => p.f.has(k))), g2 = G.filter(p => p.f.has('grafico'));
    const free = C => C.some(p => !out.some(o => o.page === p.page)); if (free(g2) || free(G)) take('Gráficos', free(g2) ? g2 : G); else take('Texto', L); // 2: con gráfico, si hay
    take('Variada', L);                                                     // 3: la que más elementos nuevos aporta
    return out;
  }

  // ---------- imágenes ----------
  async function shot(doc, pi, r, max = 1800) {
    const key = [pi, r.x.toFixed(1), r.y.toFixed(1), r.x2.toFixed(1), r.y2.toFixed(1), max].join(); if (doc.cache.has(key)) return doc.cache.get(key);
    const pg = await doc.pdf.getPage(pi + 1), p = doc.pages[pi], s = Math.min(4, max / Math.max(W(r), H(r))), v = await draw(pg, Math.max(s, 0.5), false, r);
    // tapa solo los renglones del texto normal que asoman por el borde
    if (r.k !== 'ico' && !p.scan) for (const l of p.segs) if (!inside(l, r) && gapOf(l, r) < 0 && (l.para || l.cap || l.sz >= p.body * 0.96)) { const q = B(Math.max(l.x, r.x), Math.max(l.y, r.y), Math.min(l.x2, r.x2), Math.min(l.y2, r.y2)); if (Math.min(H(q), W(q)) > 4) continue; const e = v.ctx.getImageData(Math.min(v.w - 1, Math.max(0, (q.x - r.x) * s - 2 | 0)), Math.min(v.h - 1, Math.max(0, (q.y - r.y) * s | 0)), 1, 1).data; v.ctx.fillStyle = `rgb(${e[0]},${e[1]},${e[2]})`; v.ctx.fillRect((q.x - r.x) * s - 1, (q.y - r.y) * s - 1, W(q) * s + 2, H(q) * s + 2); }
    const d = v.ctx.getImageData(0, 0, v.w, v.h).data, set = new Set; for (let i = 0; i < d.length; i += 4 * 37) set.add((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3);
    const photo = set.size > 700 || (p.scan && v.w * v.h > 1e6), blob = await new Promise(ok => v.c.toBlob(ok, photo ? 'image/jpeg' : 'image/png', 0.88)), res = {blob, w: v.w, h: v.h, ext: photo ? 'jpg' : 'png'};
    v.c.width = v.c.height = 0; pg.cleanup(); doc.cache.set(key, res); return res;
  }

  // ---------- XHTML ----------
  const CSS = `body{margin:0 4%;line-height:1.5}p{margin:0;text-align:justify;-webkit-hyphens:auto;hyphens:auto}p.sp{margin-top:1em}p.c{text-align:center}p.r{text-align:right}p.li{margin:.3em 0 .3em 1.4em;text-indent:-1.1em;text-align:left}p.hang{padding-left:1.6em;text-indent:-1.6em}h1,h2,h3,h4{line-height:1.2;text-align:left;margin:1.4em 0 .7em;page-break-after:avoid;break-after:avoid;-webkit-hyphens:none;hyphens:none}.hc{text-align:center}figure{margin:1.2em 0;text-align:center;page-break-inside:avoid;break-inside:avoid}figure img{max-width:100%;height:auto;max-height:95vh;background:#fff}body.rag p{text-align:left;-webkit-hyphens:manual;hyphens:manual}p.toc{text-align:left;margin:.25em 0}.dc{float:left;line-height:.78;padding:.06em .08em 0 0}img.cap{float:left;margin:.15em .5em .1em 0;height:auto}figcaption{margin-top:.5em;text-align:center}img.ico{height:1.1em;width:auto;vertical-align:-.15em}.box{border:1px solid #999;padding:.7em .9em;margin:1em 0}a.fn{font-size:.72em;vertical-align:super;line-height:0;text-decoration:none}.sc{font-variant:small-caps}code{font-family:monospace;font-size:.88em}p.pre{text-align:left;-webkit-hyphens:none;hyphens:none;margin:.8em 0}sup,sub{line-height:0;font-size:.72em}.fns{margin:1em 0 1.4em;clear:both}.fns hr{width:28%;margin:0 auto 0 0;border:0;border-top:1px solid #888}.nt{margin:.35em 0}.nt p{text-indent:0}.cov{margin:0;text-align:center}.cov img{max-width:100%;max-height:100vh}`;
  const inl = (R, img) => R.map(r => { if (r.img) return img(r.img, r.img.k === 'cap' ? 'cap' : 'ico'); if (r.ref) return `<a class="fn" epub:type="noteref" role="doc-noteref" id="r${r.ref.id}" href="#n${r.ref.id}">${esc(r.ref.t)}</a>`; const [, a, c, z] = r.t.match(/^([^\S\n]*)([\s\S]*?)([^\S\n]*)$/); let t = esc(c).replace(/\n/g, '<br/>'); if (!t.trim()) return esc(a) + t + esc(z); if (r.sc) t = `<span class="sc">${t}</span>`; if (r.mo) t = `<code>${t}</code>`; if (r.st) t = `<s>${t}</s>`; if (r.u) t = `<u>${t}</u>`; if (r.sup) t = `<sup>${t}</sup>`; if (r.sub) t = `<sub>${t}</sub>`; if (r.i) t = `<i>${t}</i>`; if (r.b) t = `<b>${t}</b>`; if (r.dc) return `<span class="dc" style="font-size:${r.dc}em">${t}</span>`; if (r.z) t = `<span style="font-size:${r.z}em;line-height:1">${t}</span>`; return esc(a) + t + esc(z); }).join('');
  function html(res, c, img) {
    const o = []; let bx = null; const em = z => { const q = Math.round((z || res.body) / res.body * 100) / 100; return Math.abs(q - 1) < 0.04 ? 0 : Math.max(0.6, Math.min(2.6, q)); }, nz = s => s.toLowerCase().replace(/[^\p{L}\d]/gu, ''), css = a => { const t = a.filter(Boolean).join(';'); return t ? ` style="${t}"` : ''; };
    const close = () => { if (bx) o.push('</div>'); bx = null; };
    for (let i = c.from; i < c.to; i++) {
      const b = res.blocks[i];
      if (b.k !== 'fig' && b.bx !== bx) { close(); bx = b.bx || null; if (bx) o.push('<div class="box">'); }
      if (b.k === 'h') { const h = 'h' + (b.lv || 2), z = em(b.sz); o.push(`<${h}${b.center ? ' class="hc"' : ''} style="font-size:${z || 1}em${b.b ? '' : ';font-weight:normal'}">${inl(b.runs.map(r => ({...r, b: false})), img)}</${h}>`); }
      else if (b.k === 'fig') o.push(`<figure>${img(b.r, '', b)}${b.cap ? `<figcaption${css([em(b.csz) && `font-size:${em(b.csz)}em`])}>${inl(b.cap, img)}</figcaption>` : ''}</figure>`);
      else if (b.toc) { const t = nz(b.runs.map(r => r.t).join('')), k = res.chapters.findIndex(q => q !== c && t.length > 2 && (nz(q.t) === t || (t.length > 5 && nz(q.t).endsWith(t)) || (nz(q.t).length > 5 && t.endsWith(nz(q.t))))), x = `${inl(b.runs, img)} … ${esc(b.toc)}`; o.push(`<p class="toc"${css([em(b.sz) && `font-size:${em(b.sz)}em`, b.q > 4 && `margin-left:${Math.min(6, b.q / b.sz).toFixed(1)}em`])}>${k >= 0 ? `<a href="c${k + 1}.xhtml">${x}</a>` : x}</p>`); }
      else { const cl = [b.center && 'c', b.right && 'r', b.li && 'li', b.hang && !b.li && !b.mono && 'hang', b.mono && 'pre', b.sp && 'sp'].filter(Boolean).join(' ');
        o.push(`<p${cl ? ` class="${cl}"` : ''}${css([em(b.sz) && `font-size:${em(b.sz)}em`, b.ind && !b.hang && !b.mono && `text-indent:${b.ind.toFixed(1)}em`, b.q > 2 && !b.li && `margin-left:${Math.min(5, b.q / b.sz).toFixed(1)}em`, b.q > 2 && !b.li && 'margin-right:1em'])}>${b.mark ? b.mark + ' ' : ''}${inl(b.runs, img)}</p>`); }
      const N = res.notes.filter(n => n.at === i);
      if (N.length) { close(); o.push('<div class="fns"><hr/>' + N.map(n => { const z = em(n.sz) || 1; return `<div class="nt" epub:type="footnote" role="doc-footnote" id="n${n.id}" style="font-size:${z}em"><p>${n.t ? (n.used ? `<a href="#r${n.id}">${esc(n.t)}</a> ` : `<sup>${esc(n.t)}</sup> `) : ''}${inl(n.runs, img)}</p></div>`; }).join('\n') + '</div>'); }
    }
    close(); return o.join('\n');
  }

  async function epub(doc, res, m, onProg) {
    const z = new JSZip, L = m.lang || 'es', TT = esc(m.title || 'Sin título'), imgs = new Map, man = [], fig = [];
    z.file('mimetype', 'application/epub+zip', {compression: 'STORE'});
    z.file('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>');
    const all = []; for (const b of res.blocks) { if (b.r) all.push([b.page, b.r]); b.runs?.forEach(r => { if (r.img) all.push([b.page, r.img]); }); } res.notes.forEach(n => n.runs.forEach(r => { if (r.img) all.push([n.page, r.img]); }));
    let k = 0; for (const [pi, r] of all) { onProg?.(k, all.length); const s = await shot(doc, pi, r), f = `img/g${++k}.${s.ext}`; z.file('OEBPS/' + f, s.blob, {compression: 'STORE'}); man.push(`<item id="g${k}" href="${f}" media-type="image/${s.ext === 'jpg' ? 'jpeg' : 'png'}"/>`); imgs.set(r, f); await new Promise(q => setTimeout(q)); }
    const img = (r, c, b) => `<img src="../${imgs.get(r)}" alt="${esc(b?.alt || '')}"${c === 'cap' ? ` class="cap" style="width:${Math.min(8, r.w).toFixed(1)}em"` : c ? ` class="${c}"` : ` style="width:${Math.round(Math.max(0.12, b.w) * 100)}%"`}/>`;
    const X = (t, b, bt = '') => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="${L}" lang="${L}"><head><title>${esc(t)}</title><link rel="stylesheet" type="text/css" href="../style.css"/></head><body${bt}>${b}</body></html>`;
    z.file('OEBPS/style.css', CSS); const ch = res.chapters, nm = i => `c${i + 1}`;
    ch.forEach((c, i) => { z.file(`OEBPS/text/${nm(i)}.xhtml`, X(c.t, html(res, c, img), res.just ? '' : ' class="rag"')); man.push(`<item id="${nm(i)}" href="text/${nm(i)}.xhtml" media-type="application/xhtml+xml"/>`); });
    const id = 'urn:uuid:' + (crypto.randomUUID?.() || '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)));
    let cov = '', csp = ''; if (m.cover) { z.file('OEBPS/img/cover.jpg', m.cover, {compression: 'STORE'}); z.file('OEBPS/text/cover.xhtml', X('Portada', '<div class="cov"><img src="../img/cover.jpg" alt="Portada"/></div>', ' epub:type="cover"')); cov = '<item id="cvi" href="img/cover.jpg" media-type="image/jpeg" properties="cover-image"/><item id="cv" href="text/cover.xhtml" media-type="application/xhtml+xml"/>'; csp = '<itemref idref="cv"/>'; }
    z.file('OEBPS/text/nav.xhtml', X('Índice', `<nav epub:type="toc" id="toc"><h1>Índice</h1><ol>${ch.map((c, i) => `<li><a href="${nm(i)}.xhtml">${esc(c.t)}</a></li>`).join('')}</ol></nav>`));
    z.file('OEBPS/toc.ncx', `<?xml version="1.0" encoding="UTF-8"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${id}"/></head><docTitle><text>${TT}</text></docTitle><navMap>${ch.map((c, i) => `<navPoint id="p${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(c.t)}</text></navLabel><content src="text/${nm(i)}.xhtml"/></navPoint>`).join('')}</navMap></ncx>`);
    z.file('OEBPS/book.opf', `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id" xml:lang="${L}"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">${id}</dc:identifier><dc:title>${TT}</dc:title>${m.author ? `<dc:creator>${esc(m.author)}</dc:creator>` : ''}<dc:language>${L}</dc:language><meta property="dcterms:modified">${new Date().toISOString().slice(0, 19)}Z</meta>${m.cover ? '<meta name="cover" content="cvi"/>' : ''}</metadata><manifest><item id="nav" href="text/nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="css" href="style.css" media-type="text/css"/>${cov}${man.join('')}</manifest><spine toc="ncx">${csp}${ch.map((c, i) => `<itemref idref="${nm(i)}"/>`).join('')}</spine></package>`);
    return z.generateAsync({type: 'blob', mimeType: 'application/epub+zip', compression: 'DEFLATE'});
  }
  return {load, build, samples, shot, html, epub, draw, esc, CSS};
})();

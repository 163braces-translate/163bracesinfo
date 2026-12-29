/* 後台「IG 留言抽獎」（/admin/giveaway）：匯入 Instagram 留言、依規則篩選、用可驗算的方式抽出得獎者。
   留言與規則只在瀏覽器裡處理（localStorage 的 giveaway.*），不會傳到網站；
   抽獎紀錄存在網站資料庫（/admin/api/giveaway/draws），換電腦登入後台也看得到。 */
{
'use strict';
const root = document.getElementById('giveaway');
if (root) {
const $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const fmt = n => n.toLocaleString('zh-TW');
const HANDLE = /^[A-Za-z0-9._]{1,30}$/;

/* ---------- 純函式：雜湊、解析、判定、抽籤 ---------- */
const K = [], H0 = [];
for (let n = 2; K.length < 64; n++) {
  let prime = true;
  for (let i = 2; i * i <= n; i++) if (n % i === 0) { prime = false; break; }
  if (!prime) continue;
  const frac = x => ((x - Math.floor(x)) * 2 ** 32) | 0;
  if (H0.length < 8) H0.push(frac(Math.sqrt(n)));
  K.push(frac(Math.cbrt(n)));
}
function sha256(str) {
  const src = new TextEncoder().encode(str), len = src.length;
  const buf = new Uint8Array(((len + 8 >> 6) + 1) * 64), dv = new DataView(buf.buffer);
  buf.set(src); buf[len] = 128;
  dv.setUint32(buf.length - 8, Math.floor(len / 2 ** 29)); dv.setUint32(buf.length - 4, len << 3);
  const h = H0.slice(), w = new Int32Array(64), rot = (x, n) => x >>> n | x << 32 - n;
  for (let p = 0; p < buf.length; p += 64) {
    for (let i = 0; i < 64; i++) {
      if (i < 16) { w[i] = dv.getInt32(p + i * 4); continue; }
      const a = w[i - 15], b = w[i - 2];
      w[i] = w[i - 16] + w[i - 7] + (rot(a, 7) ^ rot(a, 18) ^ a >>> 3) + (rot(b, 17) ^ rot(b, 19) ^ b >>> 10);
    }
    let [a, b, c, d, e, f, g, j] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = j + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + (e & f ^ ~e & g) + K[i] + w[i] | 0;
      const t2 = (rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + (a & b ^ a & c ^ b & c) | 0;
      j = g; g = f; f = e; e = d + t1 | 0; d = c; c = b; b = a; a = t1 + t2 | 0;
    }
    [a, b, c, d, e, f, g, j].forEach((v, i) => { h[i] = h[i] + v | 0; });
  }
  return h.map(v => (v >>> 0).toString(16).padStart(8, '0')).join('');
}

function toMs(v) {
  if (v == null || v === '') return null;
  if (/^\d{9,}(\.\d+)?$/.test(String(v))) { const n = +v; return n < 1e11 ? n * 1000 : n; }
  const t = Date.parse(String(v).replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
  return Number.isNaN(t) ? null : t;
}
function csv(text, sep) {
  const out = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && cell === '') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); out.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out.filter(r => r.some(x => x.trim()));
}
const NAMES = { user: ['username', 'user', 'author', 'ownerusername', 'owner_username', 'user name', '帳號', '使用者', '使用者名稱', '用戶名'], text: ['text', 'comment', 'content', 'message', 'comment text', '留言', '留言內容', '內容'], at: ['at', 'created_at', 'timestamp', 'date', 'time', 'created_time', '時間', '留言時間', '日期'], id: ['id', 'pk', 'comment_id', 'comment id'] };
function parse(raw) {
  const text = raw.replace(/^\uFEFF/, '').trim();
  if (!text) throw Error('內容是空的');
  let list = [], meta = {}, skipped = 0;
  const add = (user, body, at, id) => {
    const username = String(user ?? '').trim().replace(/^@/, '').toLowerCase();
    if (!HANDLE.test(username)) { skipped++; return; }
    list.push({ id: String(id || 'row-' + (list.length + skipped + 1)), username, text: String(body ?? ''), at: toMs(at) });
  };
  if (/^[[{]/.test(text)) {
    let data;
    try { data = JSON.parse(text); } catch { throw Error('JSON 格式不完整，請重新下載或複製一次'); }
    if (data.format === 'ig-giveaway-v1') meta = { post: data.post, complete: data.complete, reason: data.reason, replies: data.comments.reduce((s, c) => s + (c.replies || 0), 0), exportedAt: data.exportedAt };
    const rows = (Array.isArray(data) ? data : [data]).flatMap(x => x && (x.comments || x.data) || [x]);
    const pick = (o, keys) => { for (const k in o) if (keys.includes(k.toLowerCase()) && typeof o[k] !== 'object') return o[k]; };
    for (const o of rows) {
      if (!o || typeof o !== 'object') { skipped++; continue; }
      add((o.user && o.user.username) || (o.from && o.from.username) || pick(o, NAMES.user), pick(o, NAMES.text), pick(o, NAMES.at), pick(o, NAMES.id));
    }
  } else {
    const first = text.split(/\r?\n/, 1)[0], sep = first.includes('\t') ? '\t' : ',';
    const head = csv(first, sep)[0].map(x => x.trim().toLowerCase());
    const col = k => head.findIndex(h => NAMES[k].includes(h));
    if (col('user') >= 0 && col('text') >= 0) {
      const g = (r, k) => col(k) < 0 ? null : r[col(k)];
      for (const r of csv(text, sep).slice(1)) add(g(r, 'user'), g(r, 'text'), g(r, 'at'), g(r, 'id'));
    } else for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const m = line.trim().match(/^@?([A-Za-z0-9._]{1,30})[\s,:：，]+(.+)$/);
      if (m) add(m[1], m[2]); else skipped++;
    }
  }
  const seen = new Set();
  list = list.filter(c => !seen.has(c.id) && seen.add(c.id));
  if (!list.length) throw Error('找不到留言。每則需要有帳號和留言內容');
  return { list, meta, skipped };
}
const tagsIn = t => [...new Set([...t.matchAll(/(?<![A-Za-z0-9._])@([A-Za-z0-9._]{1,30})/g)].map(m => m[1].replace(/\.+$/, '').toLowerCase()).filter(Boolean))];
const handles = s => new Set(s.split(/[\s,，、]+/).map(x => x.replace(/^@/, '').toLowerCase()).filter(Boolean));
function judge(c, r) {
  const tags = tagsIn(c.text).filter(t => t !== c.username && t !== r.owner);
  let no = '';
  if (r.exclude.has(c.username)) no = '排除的帳號';
  else if (r.deadline && c.at == null) no = '沒有留言時間';
  else if (r.deadline && c.at > r.deadline) no = '超過截止時間';
  else if (tags.length < r.minTags) no = tags.length ? `只標記 ${tags.length} 人` : '沒有標記好友';
  else if (r.keyword && !c.text.toLowerCase().includes(r.keyword.toLowerCase())) no = '缺少指定文字';
  return { ...c, tags, no };
}
// 每張籤 = SHA-256(種子|籤)，由小到大排序；同一人只取最前面的籤
const ticketsOf = (ok, mode) => [...new Set(ok.map(c => mode === 'person' ? c.username : `${c.username}|${c.id}`))].sort();
function rank(tickets, seed) {
  const order = [];
  const seen = new Set();
  for (const [, t] of tickets.map(t => [sha256(`${seed}|${t}`), t]).sort((a, b) => a[0] < b[0] ? -1 : 1)) {
    const u = t.split('|')[0];
    if (!seen.has(u)) { seen.add(u); order.push(u); }
  }
  return order;
}
const newSeed = () => [...crypto.getRandomValues(new Uint8Array(32))].map(b => b.toString(16).padStart(2, '0')).join('');

/* ---------- 狀態 ---------- */
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem('giveaway.' + k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('giveaway.' + k, JSON.stringify(v)); return true; } catch { return false; } }
};
function sample() {
  const who = ['mia', 'leo', 'yuna', 'kai', 'nora', 'finn', 'iris', 'theo', 'ruby', 'owen', 'luna', 'hugo', 'vera', 'axel', 'zoe', 'milo', 'elsa', 'noah', 'ivy', 'jude', 'cleo', 'otto', 'tess', 'remy'].map(x => 'demo.' + x);
  const say = ['一起抽！', '這個好想要', '快來留言', '祝我們中獎', '明年一起用', '你不是一直想買'];
  const list = [];
  who.forEach((u, i) => {
    const f = who[(i * 7 + 3) % who.length];
    list.push([u, i % 8 === 5 ? '好想要，拜託抽中我' : i % 11 === 9 ? `@${u} 標記我自己` : `@${f}${i % 3 ? '' : ' @' + who[(i + 5) % who.length]} ${say[i % 6]}`]);
    if (i % 6 === 0) list.push([u, `@${who[(i + 9) % who.length]} 再留一次`]);
  });
  return { list: list.map(([username, text], i) => ({ id: 's' + i, username, text, at: null })), meta: {}, skipped: 0, sample: true };
}
let data = store.get('data', null) || sample();
let history = [];          // 抽獎紀錄：從網站讀，見 loadHistory()
let judged = [], ok = [], tickets = [], people = 0, view = 'ok', limit = 100, statLimit = 100, saved = true;
const statOpen = new Set();   // 參加者統計裡展開的帳號（重畫時保持展開）
const FIELDS = ['title', 'winners', 'backups', 'minTags', 'mode', 'deadline', 'keyword', 'exclude'];
const form = store.get('form', {});
for (const f of FIELDS) if (form[f] != null) $(f).value = form[f];

const int = (id, d) => { const n = Math.floor(+$(id).value); return $(id).value !== '' && n >= +$(id).min ? Math.min(n, +$(id).max) : d; };
const rules = () => ({ minTags: int('minTags', 1), mode: $('mode').value, deadline: $('deadline').value ? new Date($('deadline').value).getTime() : null, keyword: $('keyword').value.trim(), exclude: handles($('exclude').value), owner: (data.meta.post?.owner || '').toLowerCase() });

function refresh() {
  const r = rules();
  store.set('form', Object.fromEntries(FIELDS.map(f => [f, $(f).value])));
  judged = data.list.map(c => judge(c, r));
  ok = judged.filter(c => !c.no);
  tickets = ticketsOf(ok, r.mode);
  people = new Set(ok.map(c => c.username)).size;
  $('nAll').textContent = fmt(judged.length); $('nOk').textContent = fmt(ok.length); $('nPeople').textContent = fmt(people);

  const { post, complete, reason, replies } = data.meta, s = $('status'), msg = [];
  let warn = false;
  if (data.sample) msg.push('目前是範例資料，匯入你的留言後會全部換掉。');
  else {
    if (complete === false) { warn = true; msg.push(`匯出沒有完成（${reason || '原因不明'}），名單不完整，請重新匯出後再抽。`); }
    if (post?.commentCount) {
      const gap = post.commentCount - judged.length - replies;
      msg.push(`Instagram 顯示 ${fmt(post.commentCount)} 則，已讀到 ${fmt(judged.length)} 則主留言，另有 ${fmt(replies)} 則回覆不列入。`);
      if (gap > 0 && complete) { warn = true; msg.push(`還差 ${fmt(gap)} 則，可能是被隱藏或已刪除的留言，請到貼文確認。`); }
    }
    if (data.skipped) { warn = true; msg.push(`有 ${fmt(data.skipped)} 筆看不懂的資料沒有匯入。`); }
    if (!saved) msg.push('資料太大，重新整理後需要再匯入一次。');
    if (!msg.length) msg.push(`已匯入 ${data.name || '留言'}。`);
  }
  s.className = 'gw-status small' + (warn ? ' warn' : ''); s.textContent = msg.join('');
  preview(); postInfo(); clock();

  $('modeHelp').textContent = r.mode === 'person'
    ? '同一個帳號不管留幾則有效留言，都只算一張籤，每個人中獎機率一樣。'
    : '每則有效留言各算一張籤，留越多則機率越高；同一個人最多還是只會中一次。';
  const n = int('winners', 0), b = int('backups', 0);
  $('go').disabled = !n || n + b > people;
  $('go').textContent = data.sample ? '用範例試抽' : '開始抽獎';
  $('goNote').textContent = !n ? '請輸入要抽幾位' : n + b > people ? `有效參加者只有 ${people} 位，不夠抽 ${n} 位${b ? `加 ${b} 位候補` : ''}`
    : `${fmt(people)} 位有效參加者，` + (r.mode === 'person' ? '每人一張籤' : `共 ${fmt(tickets.length)} 張籤`) + `，抽出 ${n} 位得獎者${b ? `、${b} 位候補` : ''}，同一人不會重複。`;
  rows(); stats();
}
function rows() {
  const q = $('search').value.trim().toLowerCase();
  const list = (view === 'ok' ? ok : judged.filter(c => c.no)).filter(c => !q || c.username.includes(q.replace(/^@/, '')) || c.text.toLowerCase().includes(q));
  const [a, b] = $('tabs').children;
  a.textContent = `符合 ${fmt(ok.length)}`; b.textContent = `不符合 ${fmt(judged.length - ok.length)}`;
  for (const t of [a, b]) t.setAttribute('aria-pressed', t.dataset.v === view);
  $('rows').replaceChildren(...list.slice(0, limit).map(c => el('li', { className: c.no ? 'no' : '' },
    el('b', { textContent: '@' + c.username }), el('p', { textContent: c.text }), el('span', { textContent: c.no || `標記 ${c.tags.length} 人` }),
    c.no ? null : el('button', { type: 'button', className: 'btn small', textContent: '排除', ariaLabel: `排除 ${c.username}`, onclick() { $('exclude').value = ($('exclude').value.trim() + ' ' + c.username).trim(); refresh(); } }))));
  if (!list.length) $('rows').append(el('li', { className: 'empty' }, el('p', { textContent: '沒有符合的留言' })));
  $('more').hidden = list.length <= limit;
  $('rowsNote').textContent = list.length > 10 ? `共 ${fmt(list.length)} 則，在框框裡往下捲${list.length > limit ? '會繼續載入' : '可以看完'}。` : '';
}

// 參加者統計：每個帳號幾則合格留言，多的排前面；展開看他所有的留言（合格與不合格都列）
function stats() {
  const q = $('search').value.trim().toLowerCase(), by = new Map();
  for (const c of judged) {
    let p = by.get(c.username);
    if (!p) by.set(c.username, p = { username: c.username, ok: 0, list: [] });
    p.list.push(c); if (!c.no) p.ok++;
  }
  const all = [...by.values()].sort((a, b) => b.ok - a.ok || b.list.length - a.list.length || a.username.localeCompare(b.username, 'en', { numeric: true }));
  const list = all.filter(p => !q || p.username.includes(q.replace(/^@/, '')) || p.list.some(c => c.text.toLowerCase().includes(q)));
  $('statCount').textContent = `${fmt(all.length)} 個帳號，${fmt(all.filter(p => p.ok).length)} 個有合格留言`;
  $('statRows').replaceChildren(...list.slice(0, statLimit).map(p => {
    const box = el('details', { open: statOpen.has(p.username) },
      el('summary', {}, el('b', { textContent: '@' + p.username }),
        el('span', { className: p.ok ? 'chip blue' : 'chip', textContent: `合格 ${p.ok} 則` }),
        p.list.length > p.ok ? el('span', { className: 'small muted', textContent: `共 ${p.list.length} 則` }) : null),
      el('ul', {}, ...p.list.map(c => el('li', { className: c.no ? 'no' : '' },
        el('p', { textContent: c.text }),
        el('span', { textContent: (c.no || `標記 ${c.tags.length} 人`) + (c.at ? ' · ' + stamp(c.at).replace(/（.*/, '') : '') })))));
    box.addEventListener('toggle', () => { if (box.open) statOpen.add(p.username); else statOpen.delete(p.username); });
    return el('li', {}, box);
  }));
  if (!list.length) $('statRows').append(el('li', { className: 'empty' }, el('p', { textContent: '沒有符合的帳號' })));
  $('statMore').hidden = list.length <= statLimit;
}

/* ---------- 貼文預覽 ---------- */
let shownCode = null;
function preview() {
  const post = data.meta.post || {}, code = /^[\w-]{5,60}$/.test(post.code || '') ? post.code : '';
  $('postEmpty').hidden = !!code; $('postBody').hidden = !code;
  $('postEmpty').textContent = data.sample ? '匯入匯出檔後，這裡會顯示貼文預覽，確認是不是抽獎的那篇。' : '這份留言資料裡沒有貼文資訊，沒辦法顯示預覽。用匯出腳本下載的檔案才有。';
  if (code === shownCode) return;
  shownCode = code;
  $('embed').replaceChildren();
  if (!code) return;
  const url = `https://www.instagram.com/p/${code}/`;
  $('embed').append(el('iframe', { src: url + 'embed/captioned/', title: 'Instagram 貼文預覽' }));
}
function postInfo() {
  const { post, exportedAt } = data.meta;
  if (!shownCode) return;
  const items = [['貼文作者', post.owner ? '@' + post.owner : '檔案裡沒有'], ['匯出時間', exportedAt ? stamp(exportedAt) : '檔案裡沒有'], ['匯入的主留言', `${fmt(data.list.length)} 則`]];
  $('postInfo').replaceChildren(...items.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
  $('postLink').replaceChildren(el('a', { href: `https://www.instagram.com/p/${shownCode}/`, target: '_blank', rel: 'noopener noreferrer', textContent: '在 Instagram 打開這篇貼文' }));
}
// Instagram 的嵌入頁會回報自己的高度
addEventListener('message', e => {
  const frame = $('embed').firstElementChild;
  if (!frame || e.origin !== 'https://www.instagram.com' || e.source !== frame.contentWindow) return;
  try { const m = JSON.parse(e.data), h = m.type === 'MEASURE' && +m.details.height; if (h > 100) frame.style.height = Math.min(h, 1600) + 'px'; } catch {}
});

/* ---------- 對時 ---------- */
const zone = d => { const m = -d.getTimezoneOffset(), a = Math.abs(m); return `GMT${m < 0 ? '-' : '+'}${Math.floor(a / 60)}${a % 60 ? ':' + String(a % 60).padStart(2, '0') : ''}`; };
const p2 = n => String(n).padStart(2, '0');
const stamp = v => { const d = new Date(v); return `${d.getFullYear()}/${p2(d.getMonth() + 1)}/${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}（${zone(d)}）`; };
let offset = null, noServer = '';
async function syncClock() {
  if (location.protocol === 'file:') noServer = '沒有伺服器（直接開啟檔案）';
  else try {
    const t0 = Date.now(), res = await fetch(`${location.pathname}?clock=${t0}`, { method: 'HEAD', cache: 'no-store' }), t1 = Date.now();
    const at = Date.parse(res.headers.get('date') || '');
    if (Number.isNaN(at)) throw Error();
    // Date 標頭只精確到秒，補半秒；Age 是快取停留的秒數
    offset = at + 500 + (+res.headers.get('age') || 0) * 1000 - (t0 + t1) / 2; noServer = '';
  } catch { offset = null; noServer = '讀不到伺服器時間'; }
  clock();
}
function clock() {
  const now = Date.now(), cut = $('deadline').value ? new Date($('deadline').value) : null;
  $('tLocal').textContent = stamp(now);
  $('tDiff').className = '';
  if (offset == null) { $('tServer').textContent = $('tUtc').textContent = noServer || '讀取中…'; $('tDiff').textContent = ''; }
  else {
    const at = now + offset, off = Math.round(Math.abs(offset) / 1000);
    $('tServer').textContent = stamp(at);
    $('tUtc').textContent = new Date(at).toISOString().slice(0, 19).replace('T', ' ').replaceAll('-', '/');
    $('tDiff').textContent = off <= 2 ? '兩邊時間一致。' : `你的裝置比伺服器${offset < 0 ? '快' : '慢'} ${off < 120 ? off + ' 秒' : Math.round(off / 60) + ' 分鐘'}。`;
    if (off > 60) { $('tDiff').className = 'bad'; $('tDiff').textContent += '請檢查哪一邊的時鐘不準。'; }
  }
  $('tCut').textContent = cut ? `截止點是 ${stamp(cut)}。用 Instagram 記錄的留言時間比對，不受伺服器時區影響。` : '設定截止時間後，會用 Instagram 記錄的留言時間比對，不受伺服器時區影響。';
}

/* ---------- 匯入 ---------- */
const setBar = (id, v) => { const b = $(id).matches('.gw-bar') ? $(id) : $(id).querySelector('.gw-bar'); b.firstElementChild.style.transform = `scaleX(${v})`; b.setAttribute('aria-valuenow', Math.round(v * 100)); };
const tick = () => new Promise(r => setTimeout(r, calm ? 0 : 160));
async function load(getText, name) {
  $('loadbar').hidden = false; setBar('loadbar', 0);
  const step = async (t, v) => { $('loadtext').textContent = t; setBar('loadbar', v); await tick(); };
  try {
    await step('讀取檔案…', .15);
    const text = await getText();
    await step('解析留言…', .45);
    const next = parse(text);
    await step(`檢查 ${fmt(next.list.length)} 則留言…`, .8);
    const old = (data.meta.post?.owner || '').toLowerCase(), owner = (next.meta.post?.owner || '').toLowerCase();
    data = { ...next, name };
    saved = store.set('data', data);
    const ex = handles($('exclude').value);
    if (old && old !== owner) ex.delete(old);
    if (owner) ex.add(owner);
    $('exclude').value = [...ex].join(' ');
    limit = statLimit = 100; view = 'ok'; $('rowsBox').scrollTop = $('statBox').scrollTop = 0; statOpen.clear(); refresh();
    await step(`匯入完成，共 ${fmt(next.list.length)} 則留言`, 1);
    toast(`已匯入 ${fmt(next.list.length)} 則留言`);
  } catch (e) { setBar('loadbar', 0); $('loadtext').textContent = '匯入失敗：' + e.message; toast('匯入失敗：' + e.message); }
}

/* ---------- 開獎 ---------- */
let current = null, skipping = false, running = [];
const play = (node, frames, opt) => { const a = node.animate(frames, { fill: 'forwards', ...opt }); running.push(a); if (skipping) a.finish(); return a.finished; };
function winnersOf(d) { return d.order.slice(0, d.shown).filter(u => !d.out.includes(u)); }
// 候補 k 號＝抽籤順序排在得獎者後面的第 k 位；得獎者不符資格時依順序遞補，已遞補的仍保留原本的編號
function backupsOf(d) { return d.order.slice(d.count, d.count + (d.backups || 0)).map((u, i) => ({ u, no: i + 1, up: d.count + i < d.shown, out: d.out.includes(u) })); }
const backupNo = (d, u) => { const i = d.order.indexOf(u) - d.count; return i >= 0 && i < (d.backups || 0) ? i + 1 : 0; };
async function draw() {
  const r = rules(), n = int('winners', 0), b = int('backups', 0);
  if (!n || n + b > people) return;
  const listHash = sha256(tickets.join('\n'));
  const before = history.filter(h => h.listHash === listHash && !h.sample).length;
  if (before && !confirm(`這份名單已經抽過 ${before} 次。\n再抽會產生不同的結果，並另外留下一筆紀錄。要繼續嗎？`)) return;

  // 結果在動畫開始前就決定並存檔，動畫只負責揭曉
  const seed = newSeed(), order = rank(tickets, seed);
  const pick = u => ok.find(c => c.username === u);
  const rec = { at: new Date().toISOString(), title: $('title').value.trim(), url: data.meta.post?.url || '', sample: !!data.sample, seed, listHash, people, count: n, backups: b, shown: n, out: [],
    rules: { ...r, exclude: [...r.exclude] }, incomplete: data.meta.complete === false, order: order.slice(0, n + b + 30), texts: Object.fromEntries(order.slice(0, n + b + 30).map(u => [u, pick(u).text])), tickets };
  // 先存進網站才開獎：存不進去就不揭曉，免得結果只留在畫面上
  $('go').disabled = true; $('go').textContent = '儲存抽獎紀錄…';
  let saved;
  try { saved = await api('', rec); }
  catch (e) { alert(`抽獎紀錄存不進網站（${e.message}），這次沒有開獎，請再按一次。`); refresh(); return; }
  current = { ...rec, id: saved.id };
  history.unshift(current);
  openRecords.clear(); openRecords.add(current.id);   // 只展開剛抽的這筆，舊的收起來
  refresh();
  await show(current);
  records();
}
// 抽獎紀錄的 API：path 是 ''（新增）、'/編號'（改遞補）、'/編號/delete'；不給 body 就是讀全部
async function api(path = '', body) {
  const res = await fetch('/admin/api/giveaway/draws' + path, body === undefined ? { cache: 'no-store' }
    : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (res.redirected || res.status === 401) throw Error('登入過期，請重新登入後台');
  // 錯誤時網站回純文字（main.py 的錯誤處理），成功時回 JSON
  if (!res.ok) throw Error((await res.text().catch(() => '')).trim().slice(0, 120) || 'HTTP ' + res.status);
  return res.json();
}
async function loadHistory() {
  try { history = await api(); }
  catch (e) { $('history').replaceChildren(el('p', { className: 'flash error', textContent: `讀不到抽獎紀錄：${e.message}` })); return; }
  openRecords.clear(); if (history[0]) openRecords.add(history[0].id);
  records();
}
// 遞補：先存進網站，存成功才更新畫面
async function replace(d, u) {
  const change = { out: [...d.out, u], shown: d.shown + 1 };
  try { await api('/' + d.id, change); } catch (e) { toast('遞補沒有存進去：' + e.message); return; }
  Object.assign(d, change); records();
}
async function show(d) {
  const wins = winnersOf(d), pool = [...new Set(d.tickets.map(t => t.split('|')[0]))];
  const each = calm ? 0 : wins.length > 3 ? 2600 : 5200, rest = calm ? 0 : 900;
  skipping = calm; running = [];
  $('sTitle').textContent = (d.title || '留言抽獎') + (d.sample ? '（範例）' : '');
  $('podium').replaceChildren(); $('sBackups').hidden = true; $('sBackups').querySelector('ol').replaceChildren(); $('reel').hidden = false; $('during').hidden = false; $('after').hidden = true;
  $('toast').hidden = true; $('stage').showModal(); $('skip').focus();
  const bar = $('drawbar'), fill = bar.firstElementChild;
  fill.getAnimations().forEach(a => a.cancel()); setBar('drawbar', 0);
  const strip = $('reel').firstElementChild;

  for (let i = 0; i < wins.length; i++) {
    $('phase').textContent = `${fmt(d.people)} 位參加者，正在抽出第 ${i + 1} 位…`;
    const len = calm ? 3 : each > 3000 ? 46 : 28;
    // 滾動過程的名字只是畫面效果，倒數第二格才是已決定的得獎者
    const names = Array.from({ length: len }, () => pool[Math.floor(Math.random() * pool.length)]);
    names[len - 2] = wins[i];
    strip.replaceChildren(...names.map(u => el('li', {}, el('div', { textContent: '@' + u }))));
    const h = strip.firstElementChild.offsetHeight;
    play(fill, [{ transform: `scaleX(${i / wins.length})` }, { transform: `scaleX(${(i + 1) / wins.length})` }], { duration: each, easing: 'linear' });
    await play(strip, [{ transform: 'translateY(0)' }, { transform: `translateY(${-(len - 3) * h}px)` }], { duration: each, easing: 'cubic-bezier(.12,.6,.12,1)' });
    if (!$('stage').open) return;
    bar.setAttribute('aria-valuenow', Math.round((i + 1) / wins.length * 100));
    strip.children[len - 2].className = 'hit';
    $('phase').textContent = `第 ${i + 1} 位得獎者：@${wins[i]}`;
    const card = el('li', {}, el('small', { textContent: `第 ${i + 1} 位` }), el('b', { textContent: '@' + wins[i] }), el('p', { textContent: d.texts[wins[i]] }));
    $('podium').append(card);
    if (!calm) { confetti(); play(card, [{ transform: 'translateY(-60px) rotate(-6deg) scale(.7)', opacity: 0 }, { transform: 'translateY(6px) rotate(1deg) scale(1.04)', opacity: 1, offset: .7 }, { transform: 'none', opacity: 1 }], { duration: 650, easing: 'ease-out' }); }
    await play(strip, [{ opacity: 1 }, { opacity: 1 }], { duration: rest + (i < wins.length - 1 ? 700 : 0) });
    if (!$('stage').open) return;
  }
  const backs = backupsOf(d);
  if (backs.length) {
    $('phase').textContent = `接著公布 ${backs.length} 位候補…`;
    $('reel').hidden = true;
    await play($('phase'), [{ opacity: 1 }, { opacity: 1 }], { duration: rest });
    if (!$('stage').open) return;
    $('sBackups').hidden = false;
    for (const x of backs) {
      const li = el('li', {}, el('small', { textContent: `候補 ${x.no}` }), el('b', { textContent: '@' + x.u }));
      $('sBackups').querySelector('ol').append(li);
      if (!calm) await play(li, [{ transform: 'translateY(-12px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: backs.length > 10 ? 160 : 320, easing: 'ease-out' });
      if (!$('stage').open) return;
    }
  }
  $('phase').textContent = '恭喜得獎！';
  $('reel').hidden = true; $('during').hidden = true; $('after').hidden = false; $('copyWin').focus();
  if (!calm) confetti(220);
}
let bits = [], raf = 0;
function confetti(n = 110) {
  const c = $('fx'), g = c.getContext('2d'), dpr = Math.min(devicePixelRatio || 1, 2);
  c.width = innerWidth * dpr; c.height = innerHeight * dpr;
  const colors = ['#2f6fdb', '#6fa8f5', '#ffffff', '#ffd25e', '#1f4fa8'];
  for (let i = 0; i < n; i++) { const left = i % 2; bits.push({ x: left ? 0 : innerWidth, y: innerHeight * .75, vx: (left ? 1 : -1) * (3 + Math.random() * 13), vy: -9 - Math.random() * 15, w: 6 + Math.random() * 8, h: 10 + Math.random() * 10, a: Math.random() * 6, s: (Math.random() - .5) * .3, c: colors[i % 5] }); }
  if (raf) return;
  let last = performance.now();
  const frame = now => {
    const k = Math.min((now - last) / 16.7, 3); last = now;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight);
    bits = bits.filter(b => b.y < innerHeight + 30);
    for (const b of bits) {
      b.vy += .42 * k; b.vx *= .985 ** k; b.x += b.vx * k; b.y += b.vy * k; b.a += b.s * k;
      g.save(); g.translate(b.x, b.y); g.rotate(b.a); g.scale(1, Math.cos(b.a * 2)); g.fillStyle = b.c; g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h); g.restore();
    }
    raf = bits.length ? requestAnimationFrame(frame) : 0;
  };
  raf = requestAnimationFrame(frame);
}

/* ---------- 紀錄 ---------- */
const when = iso => new Date(iso).toLocaleString('zh-TW', { dateStyle: 'medium', timeStyle: 'medium' });
const announce = d => {
  const backs = backupsOf(d).filter(x => !x.up && !x.out);
  return `${d.title || '抽獎結果'}\n恭喜得獎者：\n${winnersOf(d).map(u => '@' + u).join('\n')}\n` +
    (backs.length ? `\n候補名單（得獎者不符資格時依序遞補）：\n${backs.map(x => `候補 ${x.no}：@${x.u}`).join('\n')}\n` : '') +
    `\n共 ${fmt(d.people)} 位有效參加者，抽獎時間 ${when(d.at)}`;
};
const HOW = mode => mode === 'person' ? '對籤單上的每個帳號計算 SHA-256(種子|帳號)，由小到大排序，排在最前面的就是得獎者。' : '對籤單上的每張籤計算 SHA-256(種子|帳號|留言編號)，由小到大排序，同一人只取第一次出現，排在最前面的就是得獎者。';
function saveRecord(d) {
  const out = { 活動: d.title, 貼文: d.url, 抽獎時間: d.at, 範例資料: d.sample, 匯出不完整: d.incomplete, 得獎者: winnersOf(d), 候補名單: backupsOf(d).map(x => ({ 順序: x.no, 帳號: x.u, 狀態: x.out ? '不符資格' : x.up ? '已遞補為得獎者' : '候補中' })), 遞補而取消資格: d.out, 規則: { ...d.rules, deadline: d.rules.deadline && new Date(d.rules.deadline).toISOString() }, 有效參加者人數: d.people, 種子: d.seed, 籤單指紋: d.listHash, 驗算方式: HOW(d.rules.mode) + ' 籤單指紋是把所有籤用換行連接後的 SHA-256。', 籤單: d.tickets };
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' })), download: `抽獎紀錄-${d.id}.json` });
  document.body.append(a); a.click(); a.remove();
}
// 每筆紀錄可以收合；收起來時摘要列仍顯示活動名稱與抽獎時間。展開狀態記在記憶體，遞補重畫時不會跳回去
const openRecords = new Set();
function records() {
  $('history').replaceChildren(...(history.length ? history.map((d, i) => {
    const again = history.slice(i + 1).filter(h => h.listHash === d.listHash).length;
    const backs = backupsOf(d), left = backs.filter(x => !x.up && !x.out);
    const box = el('details', { className: 'gw-draw', open: openRecords.has(d.id) },
      el('summary', {},
        el('span', { className: 'gw-draw-title', textContent: `${d.title || '未命名抽獎'}${d.sample ? '（範例）' : ''}` }),
        el('span', { className: 'gw-draw-when', textContent: when(d.at) }),
        el('span', { className: 'chip blue', textContent: `得獎 ${winnersOf(d).length} 位` }),
        backs.length ? el('span', { className: 'chip', textContent: `候補 ${backs.length} 位` }) : null),
      el('p', { className: 'small muted', textContent: `${fmt(d.people)} 位參加者${again ? `，同一份名單第 ${again + 1} 次抽獎` : ''}${d.incomplete ? '，匯出不完整' : ''}` }),
      el('h4', { textContent: '得獎者' }),
      el('ul', { className: 'gw-won' }, ...d.order.slice(0, d.shown).map(u => {
        const out = d.out.includes(u), no = backupNo(d, u);
        return el('li', { className: out ? 'out' : '' }, el('b', { textContent: '@' + u }),
          no ? el('span', { className: 'chip', textContent: `由候補 ${no} 遞補` }) : null,
          out ? el('span', { className: 'chip warn', textContent: '不符資格，已遞補' }) : d.sample ? null : el('a', { href: `https://www.instagram.com/${encodeURIComponent(u)}/`, target: '_blank', rel: 'noopener noreferrer', textContent: '打開個人檔案' }),
          out || d.shown >= d.order.length ? null : el('button', { type: 'button', className: 'btn small', textContent: left.length ? `不符資格，由候補 ${left[0].no} 遞補` : '不符資格，遞補下一位',
            onclick() { if (!confirm(left.length ? `取消 @${u} 的資格，由候補 ${left[0].no} @${left[0].u} 遞補？` : `取消 @${u} 的資格，依抽籤順序遞補下一位？`)) return; replace(d, u); } }));
      })),
      backs.length ? el('h4', { textContent: '候補名單' }) : null,
      backs.length ? el('ol', { className: 'gw-backups' }, ...backs.map(x => el('li', { className: x.up ? 'up' : '' },
        el('small', { textContent: `候補 ${x.no}` }), el('b', { textContent: '@' + x.u }),
        x.up ? el('span', { className: 'chip blue', textContent: x.out ? '已遞補，後來不符資格' : '已遞補為得獎者' }) : null))) : null,
      el('p', { className: 'gw-row' }, el('button', { type: 'button', className: 'btn small', textContent: '複製公告文字', onclick: () => copy(announce(d)) }), el('button', { type: 'button', className: 'btn small', textContent: '下載抽獎紀錄', onclick: () => saveRecord(d) }),
        el('button', { type: 'button', className: 'btn small danger', textContent: '刪除這筆紀錄', async onclick() {
          if (!confirm(`刪除「${d.title || '未命名抽獎'}」（${when(d.at)}）的抽獎紀錄？刪除後無法復原，建議先下載。`)) return;
          try { await api(`/${d.id}/delete`, {}); } catch (e) { return toast('刪除失敗：' + e.message); }
          history = history.filter(h => h !== d); records(); toast('已刪除');
        } })),
      el('details', { className: 'gw-more' }, el('summary', { textContent: '驗算資料' }), el('p', { className: 'help', textContent: HOW(d.rules.mode) }), el('p', {}, '種子 ', el('code', { textContent: d.seed })), el('p', {}, '籤單指紋 ', el('code', { textContent: d.listHash }))));
    box.addEventListener('toggle', () => { if (box.open) openRecords.add(d.id); else openRecords.delete(d.id); });
    return box;
  }) : [el('p', { className: 'empty', textContent: '還沒有抽獎紀錄' })]));
}

/* ---------- 雜項與事件 ---------- */
let tt;
function toast(t) { const box = $('stage').open ? $('stage') : root; box.append($('toast')); $('toast').textContent = t; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => { $('toast').hidden = true; }, 3000); }
async function copy(t) {
  try { await navigator.clipboard.writeText(t); }
  catch { const a = el('textarea', { value: t }); ($('stage').open ? $('stage') : root).append(a); a.select(); const done = document.execCommand('copy'); a.remove(); if (!done) return toast('無法複製，請手動選取'); }
  toast('已複製');
}
let script = '';
fetch(root.dataset.export).then(r => { if (!r.ok) throw Error(); return r.text(); })
  .then(t => { script = t.trim(); $('scriptView').textContent = script; })
  .catch(() => { $('scriptView').textContent = '讀不到匯出腳本，請重新整理頁面'; });
$('copyScript').onclick = () => script ? copy(script) : toast('匯出腳本還沒載入，請稍候或重新整理');
$('file').onchange = e => { const f = e.target.files[0]; if (f) load(() => f.text(), f.name); e.target.value = ''; };
$('usePaste').onclick = () => load(async () => $('paste').value, '貼上的內容');
addEventListener('dragover', e => { e.preventDefault(); $('drop').classList.add('on'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('drop').classList.remove('on'); });
addEventListener('drop', e => { e.preventDefault(); $('drop').classList.remove('on'); const f = e.dataTransfer.files[0]; if (f) load(() => f.text(), f.name); });
for (const f of FIELDS) $(f).addEventListener('input', refresh);
$('search').oninput = () => { limit = statLimit = 100; $('rowsBox').scrollTop = $('statBox').scrollTop = 0; rows(); stats(); };
$('tabs').onclick = e => { if (e.target.dataset.v) { view = e.target.dataset.v; limit = 100; $('rowsBox').scrollTop = 0; rows(); } };
// 捲到離底部不到 300px 時再載入 100 則
$('rowsBox').addEventListener('scroll', () => {
  const box = $('rowsBox');
  if (!$('more').hidden && box.scrollTop + box.clientHeight > box.scrollHeight - 300) { limit += 100; rows(); }
}, { passive: true });
$('statBox').addEventListener('scroll', () => {
  const box = $('statBox');
  if (!$('statMore').hidden && box.scrollTop + box.clientHeight > box.scrollHeight - 300) { statLimit += 100; stats(); }
}, { passive: true });
$('go').onclick = draw;
$('skip').onclick = () => { skipping = true; running.forEach(a => a.finish()); };
$('copyWin').onclick = () => copy(announce(current));
$('saveWin').onclick = () => saveRecord(current);
$('closeStage').onclick = () => $('stage').close();
$('stage').onclose = () => { skipping = true; running.forEach(a => a.finish()); records(); root.append($('toast')); };
$('wipe').onclick = () => {
  if (!confirm('要清除這台電腦上匯入的留言和規則設定嗎？抽獎紀錄存在網站，不會被清掉。')) return;
  for (const k of ['data', 'history', 'form']) try { localStorage.removeItem('giveaway.' + k); } catch {}
  location.reload();
};
refresh(); loadHistory();
syncClock(); setInterval(clock, 1000);
addEventListener('visibilitychange', () => { if (!document.hidden) syncClock(); });
}
}

/* 163braces 後台「IG 留言抽獎」的匯出腳本：在自己的 Instagram 貼文頁面的 Console 執行。 */
(async () => {
  const m = location.pathname.match(/\/(?:p|reel|reels|tv)\/([\w-]+)/);
  if (!/(^|\.)instagram\.com$/.test(location.hostname) || !m) return alert('請先打開抽獎貼文，網址要像 instagram.com/p/…');
  if (window.__igGiveaway) return alert('腳本已經在執行了');
  window.__igGiveaway = true;

  const code = m[1];
  const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let id = 0n;
  for (const c of code.slice(0, 11)) id = id * 64n + BigInt(ABC.indexOf(c));

  // 右下角進度面板
  const make = (tag, css, text) => { const e = document.createElement(tag); e.style.cssText = css; if (text) e.textContent = text; return e; };
  const box = make('div', 'position:fixed;right:20px;bottom:20px;z-index:2147483647;width:320px;padding:20px;border-radius:16px;background:#2f6fdb;color:#fff;font:15px/1.5 -apple-system,BlinkMacSystemFont,"PingFang TC","Microsoft JhengHei",sans-serif;box-shadow:0 8px 30px rgba(15,30,55,.3)');
  const head = make('div', 'font-weight:800;font-size:18px', '正在匯出留言');
  const info = make('div', 'margin:6px 0 10px', '讀取貼文資訊…');
  const track = make('div', 'height:12px;border-radius:6px;background:rgba(255,255,255,.25);overflow:hidden');
  const fill = make('div', 'height:100%;width:2%;border-radius:6px;background:#fff;transition:width .4s');
  const btns = make('div', 'display:flex;gap:8px;margin-top:14px;flex-wrap:wrap');
  const button = (text, fn) => { const b = make('button', 'border:0;border-radius:999px;padding:8px 16px;background:#fff;color:#1f4fa8;font:inherit;font-weight:700;cursor:pointer', text); b.onclick = fn; btns.append(b); };
  track.append(fill); box.append(head, info, track, btns); document.body.append(box);

  let stop = false;
  button('停止', () => { stop = true; info.textContent = '正在停止…'; });
  const sleep = async s => { for (let t = 0; t < s && !stop; t += 0.25) await new Promise(r => setTimeout(r, 250)); };

  // 被限流時等待後重試，不硬衝
  const get = async path => {
    for (let n = 0; ; n++) {
      let why;
      try {
        const r = await fetch('https://www.instagram.com/api/v1/' + path, { credentials: 'include', headers: { 'X-IG-App-ID': '936619743392459', 'X-Requested-With': 'XMLHttpRequest' } });
        const d = await r.json().catch(() => null);
        if (r.ok && d && !d.require_login && d.status !== 'fail') return d;
        why = d && d.require_login ? '需要登入，或請求太頻繁' : 'HTTP ' + r.status;
        if (r.status === 404 || r.status === 400) throw Object.assign(Error(why), { fatal: true });
      } catch (e) { if (e.fatal) throw e; why = why || '網路連線失敗'; }
      if (n >= 3 || stop) throw Error(why);
      const wait = 30 * 2 ** n;
      info.textContent = `${why}，${wait} 秒後重試`;
      await sleep(wait);
      if (stop) throw Error('已手動停止');
    }
  };

  const all = new Map();
  let post = {}, complete = false, reason = '';
  try {
    try {
      const it = (await get(`media/${id}/info/`)).items[0];
      if (it.code && it.code !== code) throw Error('貼文代碼不一致');
      post = { owner: it.user && it.user.username, commentCount: it.comment_count };
    } catch (e) { if (stop || e.message === '貼文代碼不一致') throw e; console.warn('讀不到貼文資訊，改為直接讀留言', e); }

    let query = '', idle = 0;
    const seen = new Set();
    while (true) {
      const d = await get(`media/${id}/comments/?can_support_threading=true&permalink_enabled=false${query}`);
      const before = all.size;
      for (const c of d.comments || []) if (c.user) all.set(String(c.pk), {
        id: String(c.pk), username: c.user.username, text: c.text || '', at: c.created_at || null, replies: c.child_comment_count || 0
      });
      let done = all.size;
      for (const c of all.values()) done += c.replies;
      if (post.commentCount) fill.style.width = Math.min(99, done / post.commentCount * 100) + '%';
      info.textContent = `已讀取 ${all.size} 則主留言` + (post.commentCount ? `（貼文共 ${post.commentCount} 則，含回覆）` : '');

      const flags = [d.has_more_headload_comments, d.has_more_comments].filter(v => v !== undefined);
      const more = flags.length ? flags.some(Boolean) : !!d.next_min_id;
      if (!more) { complete = true; break; }
      const [k, v] = d.next_min_id ? ['min_id', d.next_min_id] : ['max_id', d.next_max_id];
      idle = all.size === before ? idle + 1 : 0;
      if (!v || seen.has(k + v) || idle >= 3) { reason = 'Instagram 沒有再回傳新留言'; break; }
      seen.add(k + v);
      query = `&${k}=${encodeURIComponent(v)}`;
      await sleep(1.2 + Math.random() * 1.3);
      if (stop) { reason = '已手動停止'; break; }
    }
  } catch (e) { reason = e.message; }

  const json = JSON.stringify({ format: 'ig-giveaway-v1', post: { code, url: `https://www.instagram.com/p/${code}/`, ...post }, exportedAt: new Date().toISOString(), complete, reason, comments: [...all.values()] }, null, 1);
  const save = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    a.download = `ig-comments-${code}.json`;
    document.body.append(a); a.click(); a.remove();
  };
  btns.textContent = '';
  if (complete) { fill.style.width = '100%'; head.textContent = '匯出完成'; info.textContent = `共 ${all.size} 則主留言，檔案已下載`; save(); }
  else { head.textContent = '沒有讀完'; info.textContent = `${reason}。目前有 ${all.size} 則，名單不完整，建議過一陣子再重新執行。`; }
  if (all.size) {
    button(complete ? '再下載一次' : '仍要下載', save);
    button('複製資料', () => navigator.clipboard.writeText(json).then(() => { info.textContent = '已複製，可以貼到抽獎機'; }));
  }
  button('關閉', () => box.remove());
  window.__igGiveaway = false;
})();

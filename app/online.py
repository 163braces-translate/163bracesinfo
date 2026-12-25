"""後台首頁的「最近 5 分鐘有幾個人在用」。

每個前台請求記下「是誰、什麼時候」，後台數最近 5 分鐘內有幾個不同的人：
- 有登入的（帶 vsid）用登入的 cookie 認人，換頁、開好幾個分頁都算同一個人；
- 沒登入的用「IP＋瀏覽器」認人。兩種都先雜湊成亂碼才記，不存原本的 IP，也對不回是哪個帳號。
不算：CSS／JS／圖片這類檔案、爬蟲與 Azure 的健康檢查、後台，以及也登入了後台的瀏覽器（站方自己）。

資料庫在正式站的網路磁碟上，是最慢的地方（見 tools/loadtest-results.md），所以不是每個請求都寫：
每個 worker 先記在記憶體，背景每 30 秒才寫一次（一次一筆交易），後台再把所有 worker 寫進去的合起來數。
數字因此最多晚 30 秒左右。超過 15 分鐘沒再出現的順手刪掉，表裡永遠只有最近的人。

折線圖：每個 worker 每分鐘把「當下最近 5 分鐘有幾人」記一筆到 online_history（一分鐘一格，
幾個 worker 都記同一格就留最大的，因為晚寫的那個已經包含先寫進去的），只留 24 小時。
背景執行緒從啟動就開始跑，所以沒有人的時候也會記 0；某幾分鐘完全沒有資料＝網站那時候沒在跑（重開、部署）。
"""
import hashlib
import re
import threading
import time

from . import auth, db, visitors as V

WINDOW = 5 * 60             # 「最近幾秒內」算在線
FLUSH_EVERY = 30            # 每個 worker 多久寫一次資料庫
KEEP = 15 * 60              # 表裡留多久
HISTORY = 24 * 60           # 折線圖留幾分鐘

SKIP = ("/static/", "/media/", "/images/", "/sheets/thumb/", "/site-icon/", "/favicon", "/photos/img/",
        "/photos/video/", "/admin", "/robots.txt", "/sitemap.xml")
BOT = re.compile(r"bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|whatsapp|telegram|line-poker|"
                 r"curl|wget|python|httpx|go-http|java/|okhttp|headless|lighthouse|pingdom|uptime|monitor|"
                 r"alwayson|healthcheck|readyforrequest", re.I)

_lock = threading.Lock()
_pending = {}               # key → (logged_in, 最後出現的時間)，還沒寫進資料庫的
_thread = None
_recorded = (0, -1)         # 這個 worker 上次寫進折線圖的（第幾分鐘, 人數）：同一分鐘沒變多就不再寫


def client_ip(request):
    """Azure 前面有一層代理：真的 IP 在 X-Forwarded-For 的第一個，可能帶著 :port（IPv6 是 [::1]:port）。"""
    ip = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    if ip.startswith("["):
        ip = ip[1:].split("]")[0]
    elif ip.count(":") == 1:
        ip = ip.split(":")[0]
    return ip or (request.client.host if request.client else "")


def touch(request, status):
    """每個請求結束後呼叫（main.py 的 middleware）。只動記憶體，不碰資料庫。"""
    path = request.url.path
    if status >= 400 or path.startswith(SKIP) or request.cookies.get(auth.COOKIE):
        return
    ua = request.headers.get("user-agent") or ""
    if not ua or BOT.search(ua):
        return
    token = request.cookies.get(V.COOKIE)
    raw = "v|" + token if token else "a|%s|%s|%s" % (time.strftime("%Y%m%d"), client_ip(request), ua)
    key = hashlib.sha256(raw.encode()).hexdigest()[:24]
    with _lock:
        _pending[key] = (1 if token else 0, int(time.time()))


def start():
    """每個 worker 啟動時呼叫一次（main.py 的 lifespan）。"""
    global _thread
    with _lock:
        if _thread is None:
            _thread = threading.Thread(target=_loop, daemon=True)
            _thread.start()


def _loop():
    while True:
        time.sleep(FLUSH_EVERY)
        try:
            con = db.connect()
            try:
                flush(con)
                record(con)
            finally:
                con.close()
        except Exception:               # 資料庫一時忙不過來：下一輪再寫（_pending 留著）
            pass


def record(con):
    """折線圖的這一分鐘。一個 worker 一分鐘通常只寫一次；同一分鐘人數變多才再寫。"""
    global _recorded
    now = int(time.time())
    minute = now // 60
    c = counts(con, flush_first=False)
    if (minute, c["total"]) <= _recorded:
        return
    with con:
        con.execute("INSERT INTO online_history (minute, total, logged_in) VALUES (?, ?, ?) "
                    "ON CONFLICT(minute) DO UPDATE SET logged_in = CASE WHEN excluded.total > total "
                    "THEN excluded.logged_in ELSE logged_in END, total = MAX(total, excluded.total)",
                    (minute, c["total"], c["logged_in"]))
        con.execute("DELETE FROM online_history WHERE minute <= ?", (minute - HISTORY,))
    _recorded = (minute, c["total"])


def flush(con=None):
    """把這個 worker 記在記憶體的寫進資料庫。後台首頁打開時也會先寫一次自己這個 worker 的。"""
    with _lock:
        rows = [(k, v[0], v[1]) for k, v in _pending.items()]
        _pending.clear()
    if not rows:
        return
    own = con is None
    con = con or db.connect()
    try:
        with con:
            con.executemany("INSERT INTO online_seen (key, logged_in, last_seen) VALUES (?, ?, ?) "
                            "ON CONFLICT(key) DO UPDATE SET last_seen = MAX(last_seen, excluded.last_seen), "
                            "logged_in = excluded.logged_in", rows)
            con.execute("DELETE FROM online_seen WHERE last_seen < ?", (int(time.time()) - KEEP,))
    except Exception:
        with _lock:                     # 沒寫成功：放回去，下一輪再寫（新的時間比較晚就留新的）
            for k, logged_in, t in rows:
                if k not in _pending or _pending[k][1] < t:
                    _pending[k] = (logged_in, t)
        raise
    finally:
        if own:
            con.close()


def counts(con, flush_first=True):
    """最近 5 分鐘：{"total": 幾個人, "logged_in": 其中有登入的, "guests": 沒登入的}。"""
    if flush_first:
        try:
            flush(con)
        except Exception:
            pass
    row = con.execute("SELECT COUNT(*), COALESCE(SUM(logged_in), 0) FROM online_seen WHERE last_seen >= ?",
                      (int(time.time()) - WINDOW,)).fetchone()
    return {"total": row[0], "logged_in": row[1], "guests": row[0] - row[1], "minutes": WINDOW // 60}


def history(con):
    """折線圖：最近 24 小時，一分鐘一格。{"start": 第一格是第幾分鐘（Unix 秒數÷60）, "total": [...], "logged_in": [...]}，
    沒有資料的分鐘是 null（網站那時候沒在跑）。"""
    end = int(time.time()) // 60
    start = end - HISTORY + 1
    total, logged = [None] * HISTORY, [None] * HISTORY
    for m, t, li in con.execute("SELECT minute, total, logged_in FROM online_history WHERE minute >= ?", (start,)):
        if start <= m <= end:
            total[m - start], logged[m - start] = t, li
    return {"start": start, "total": total, "logged_in": logged}

"""資料庫連線與路徑。

Azure App Service 上只有 /home 會保留（重新部署、重啟都不會清掉），所以資料庫和上傳的圖片
都放在 /home 底下；靠 WEBSITE_SITE_NAME（Azure 自動設定的環境變數）判斷是不是在 Azure 上。

不開 WAL：Azure 的 /home 是網路磁碟，SQLite 官方文件說 WAL 不能用在網路檔案系統上。
"""
import datetime
import os
import sqlite3

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ON_AZURE = bool(os.environ.get("WEBSITE_SITE_NAME"))

DB_PATH = os.environ.get("DB_PATH") or (
    "/home/data/site.sqlite3" if ON_AZURE else os.path.join(BASE_DIR, "site.sqlite3")
)
MEDIA_ROOT = os.environ.get("MEDIA_ROOT") or (
    "/home/media" if ON_AZURE else os.path.join(BASE_DIR, "media")
)
SCHEMA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "schema.sql")

# 全站設定的預設值。資料庫沒有這個 key 時用這裡的值。
SETTINGS = {
    "site_name": "163braces 資訊站",
    "site_name_en": "163braces Info",
    "contact_email": "163braces.translate@gmail.com",
    "ga_measurement_id": "G-F0SJGQ41L1",   # Google Analytics（沿用舊站的）；只在正式站的前台載入
    "site_logo_id": "",                 # 頁首左上角與瀏覽器分頁圖示；空白就用內建的「163」圖示
    "home_hero_image_id": "",           # 首頁大標題方框的背景圖
    "home_hero_mode": "cover",          # cover 滿版背景／side 放在右半邊往左淡出
    "home_hero_overlay": "70",          # 白色遮罩濃度 0–100，越高圖越淡、字越清楚
    "home_hero_pos_x": "50",            # 背景圖對齊位置（0–100%），在後台「首頁大標題」用拖的設定
    "home_hero_pos_y": "50",
    "home_hero_zoom": "100",            # 背景圖放大比例（100–300%）
    "home_upcoming_count": "5",         # 首頁「即將演出」顯示幾場
    "home_recent_count": "3",           # 沒有即將演出時，改列幾場「最近的演出」；0＝不列
    "home_top_songs_count": "5",        # 首頁「最近常唱」顯示幾首
    "home_top_songs_window": "20",      # 「最近常唱」看最近幾場有歌單的演出
    "setlist_top_songs_count": "10",    # 歌單分頁的累積圖表預設顯示幾首
    "setlist_prob_window": "10",        # 歌單分頁「演出機率對照表」左邊預設看最近幾場
    "show_donation_call": "0",
    "donation_amount": "10",
    "replay_logo_id": "",
    "recap_year": "2026",               # 粉絲在「我的 → 回顧」看到哪一年的回顧（後台「設定」改）
    "recap_header_button": "0",         # 頁首放「▶ 2026 回顧」按鈕（點了到回顧頁自動播放）
    "charts_intro_html": "",
    "charts_intro_html_en": "",
    "setlist_intro_html": "",
    "replay_intro_html": "",
    "tab_status_charts": "live",        # 演出頁三個分頁各自的狀態（live／unpublished／draft），在後台分頁的編輯畫面改
    "tab_status_setlist": "live",
    "tab_status_replay": "live",
    "home_facts_json": "[]",
    "cache_version": "",                # 後台每次存檔就換一個，讓演出頁的快取作廢（見 pagecache.py）
    # 首頁各區塊要不要顯示（後台「設定 → 首頁要顯示的區塊」）
    "home_show_marquee": "1",
    "home_marquee_speed": "70",         # 跑馬燈每秒捲動幾像素（最少 10）；數字越大越快
    "home_show_upcoming": "1",
    "home_show_top_songs": "1",
    "home_show_listen": "1",
    "home_show_facts": "0",
    "home_show_articles": "0",
    "lyrics_other_position": "",        # 歌詞索引「其他歌詞」排在第幾張專輯後面；空白＝最後
    # 開放哪些投稿（後台「設定 → 粉絲投稿」）。0＝暫停：已經有的照樣顯示，只是不能再投（按鈕變灰）
    "submit_setlist": "1",
    "submit_show": "1",
    "submit_sheet": "1",
    "submit_marquee": "1",
    "submit_photo": "1",
    # 粉絲投稿要不要先審核才公開（後台「設定 → 粉絲投稿」）。1＝先審、0＝送出就公開
    "review_setlist": "1",              # 補歌單：0＝送出就直接換掉那場的歌單
    "review_show": "1",                 # 新增演出：0＝送出就直接加進演出列表
    "review_sheet": "1",                # 樂譜（含修改已公開的樂譜）
    "review_marquee": "0",             # 跑馬燈：1＝管理者在「投稿審核」按「沒問題」才顯示
    "review_photo": "1",                # 相簿照片：1＝管理者在「相簿」按「沒問題」才顯示
    "notify_email": "",                 # 投稿通知信寄到哪裡（後台「設定 → 投稿通知」）；空白＝不寄。寄件帳號在環境變數，見 notify.py
    "notify_contributions": "1",        # 哪幾種投稿要寄通知
    "notify_shows": "1",
    "notify_sheets": "1",
    "notify_marquee": "1",
    "notify_photos": "1",
    "review_mail_option": "0",          # 「我的 → 設定」顯示「投稿審核結果寄信通知我」；關掉就都不寄給投稿者
    "review_mail_contributions": "1",   # 哪幾種投稿的審核結果要寄
    "review_mail_shows": "1",
    "review_mail_sheets": "1",
    "notify_last_sent": "",             # 上一封通知信的時間（10 分鐘內的投稿合成一封）；程式自己用
    "notify_last_error": "",            # 上次寄信失敗的時間與原因，顯示在後台設定頁
}

REVIEW_KINDS = ("setlist", "show", "sheet", "marquee", "photo")


def now():
    return datetime.datetime.now().isoformat(timespec="seconds")


def connect(path=None, readonly=False):
    path = path or DB_PATH
    if readonly:
        con = sqlite3.connect("file:%s?mode=ro" % path, uri=True, timeout=30, check_same_thread=False)
    else:
        # FastAPI 的相依注入與路由函式可能跑在不同執行緒，連線本身仍只給一個請求用
        con = sqlite3.connect(path, timeout=30, check_same_thread=False)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA foreign_keys = ON")
    con.execute("PRAGMA busy_timeout = 30000")
    return con


def add_column(con, table, column_sql):
    """補欄位。正式站有兩個程序同時啟動、同時發現少了這個欄位：後加的那個會撞到「欄位已經有了」，當成成功。"""
    try:
        con.execute("ALTER TABLE %s ADD COLUMN %s" % (table, column_sql))
        con.commit()
    except sqlite3.OperationalError as e:
        if "duplicate column" not in str(e):
            raise
        con.rollback()


def init(con):
    with open(SCHEMA, encoding="utf-8") as f:
        con.executescript(f.read())
    # 舊版資料庫補欄位（CREATE TABLE IF NOT EXISTS 不會幫已經存在的表加欄位）
    from . import pagetree
    pagetree.ensure_schema(con)
    for table in ("pages", "lyrics"):
        if "status" not in [r["name"] for r in con.execute("PRAGMA table_info(%s)" % table)]:
            con.execute("ALTER TABLE %s ADD COLUMN status TEXT NOT NULL DEFAULT 'live' "
                        "CHECK (status IN ('live', 'unpublished', 'draft'))" % table)
            # 舊資料只知道有沒有發佈：沒發佈的當成草稿
            con.execute("UPDATE %s SET status = 'draft' WHERE published = 0" % table)
            con.commit()
    if "reviewed_at" not in [r["name"] for r in con.execute("PRAGMA table_info(marquee_posts)")]:
        con.execute("ALTER TABLE marquee_posts ADD COLUMN reviewed_at TEXT")
        con.execute("UPDATE marquee_posts SET reviewed_at = created_at")     # 加這個欄位之前的留言都當作看過了
        con.commit()
    sheet_cols = [r["name"] for r in con.execute("PRAGMA table_info(sheets)")]
    if "delete_requested_at" not in sheet_cols:
        con.execute("ALTER TABLE sheets ADD COLUMN delete_requested_at TEXT")
        con.commit()
    if "replaces_id" not in sheet_cols:
        con.execute("ALTER TABLE sheets ADD COLUMN replaces_id INTEGER REFERENCES sheets(id) ON DELETE SET NULL")
        con.commit()
    visitor_cols = [r["name"] for r in con.execute("PRAGMA table_info(visitors)")]
    if "home_district" not in visitor_cols:
        con.execute("ALTER TABLE visitors ADD COLUMN home_district TEXT NOT NULL DEFAULT ''")
        con.commit()
    if "email_reviews" not in visitor_cols:
        add_column(con, "visitors", "email_reviews INTEGER NOT NULL DEFAULT 0")
    perf_cols = [r["name"] for r in con.execute("PRAGMA table_info(performances)")]
    if "map_url" not in perf_cols:
        con.execute("ALTER TABLE performances ADD COLUMN map_url TEXT NOT NULL DEFAULT ''")
        con.execute("ALTER TABLE performances ADD COLUMN lat REAL")
        con.execute("ALTER TABLE performances ADD COLUMN lng REAL")
        con.commit()
    if "position" not in [r["name"] for r in con.execute("PRAGMA table_info(song_likes)")]:
        con.execute("ALTER TABLE song_likes ADD COLUMN position INTEGER NOT NULL DEFAULT 0")
        # 以前照按讚時間新到舊列出：照這個順序編號，粉絲看到的順序不變
        con.execute("UPDATE song_likes SET position = (SELECT COUNT(*) FROM song_likes k "
                    "WHERE k.visitor_id = song_likes.visitor_id AND k.created_at > song_likes.created_at)")
        con.commit()
    allow_album_page(con)


def allow_album_page(con):
    """pages 表的 kind 加上 'album'（相簿頁也是固定頁面）。SQLite 改不了 CHECK，只能整張表重建：
    照資料庫裡現有的建表語法（欄位順序、舊欄位都跟 schema.sql 不一定一樣）只改 kind 那一段，資料原封不動複製過去。
    兩個 worker 同時啟動時，用 BEGIN IMMEDIATE 排隊，第二個進來時會發現已經改好了。"""
    import re

    def current():
        return con.execute("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'pages'").fetchone()[0]
    if "'album'" in current():
        return
    con.commit()
    con.execute("PRAGMA foreign_keys = OFF")        # 別的表（與 pages 自己的 parent_id）參照 pages，重建期間先關掉
    try:
        con.execute("BEGIN IMMEDIATE")
        sql = current()
        if "'album'" not in sql:
            new = re.sub(r"(CHECK\s*\(\s*kind\s+IN\s*\([^)]*)\)", r"\1, 'album')", sql, count=1)
            new = re.sub(r'^CREATE TABLE\s+"?pages"?', "CREATE TABLE pages_new", new, count=1)
            if "'album'" not in new or "pages_new" not in new:
                raise RuntimeError("pages 表的建表語法認不出來，沒有改")
            before = con.execute("SELECT COUNT(*) FROM pages").fetchone()[0]
            con.execute(new)
            con.execute("INSERT INTO pages_new SELECT * FROM pages")
            con.execute("DROP TABLE pages")
            con.execute("ALTER TABLE pages_new RENAME TO pages")
            if con.execute("SELECT COUNT(*) FROM pages").fetchone()[0] != before or con.execute("PRAGMA foreign_key_check").fetchone():
                raise RuntimeError("pages 表重建後檢查沒過，已還原")
        con.commit()
    except Exception:
        con.rollback()
        raise
    finally:
        con.execute("PRAGMA foreign_keys = ON")


STATUSES = {"live": "線上", "unpublished": "取消發佈", "draft": "草稿"}


def status_after(action, current, is_new):
    """後台按鈕 → 新狀態。「儲存」不改狀態（新頁面存成草稿）；「發佈」上線；「取消發佈」只對線上的頁面有效。"""
    if action == "publish":
        return "live"
    if action == "unpublish":
        return "unpublished" if current == "live" else current
    return "draft" if is_new else current


def get_setting(con, key):
    row = con.execute("SELECT value FROM settings WHERE key = ?", (key,)).fetchone()
    return row["value"] if row else SETTINGS.get(key, "")


def album_published(con):
    """相簿頁（pages 表 kind='album'）有沒有上線。還沒建立時當作上線。"""
    row = con.execute("SELECT published FROM pages WHERE kind = 'album'").fetchone()
    return not row or bool(row[0])


def submissions_open(con, kind):
    """這種投稿目前開放嗎（kind 見 REVIEW_KINDS）。相簿頁取消發佈時照片也不收。"""
    if kind == "photo" and not album_published(con):
        return False
    return get_setting(con, "submit_" + kind) != "0"


def review_required(con, kind):
    """這種投稿要不要先審核才公開（kind 見 REVIEW_KINDS）。"""
    return get_setting(con, "review_" + kind) == "1"


def set_setting(con, key, value):
    con.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) "
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        (key, str(value)),
    )

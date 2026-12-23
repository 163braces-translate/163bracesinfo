"""粉絲投稿的通知信：有人投稿（歌單補充、新演出、樂譜、跑馬燈、相簿照片）就寄信給管理者。

- 寄件帳號在環境變數：NOTIFY_SMTP_USER（Gmail 帳號）、NOTIFY_SMTP_PASSWORD（Gmail 的應用程式密碼）。
  沒設就不寄。本機測試可以用 NOTIFY_SMTP_HOST／NOTIFY_SMTP_PORT 指到假的寄信伺服器（port 不是 465 就不加密）。
- 收件信箱、哪幾種要通知：後台「設定 → 投稿通知」。
- 投稿先記在 notify_queue，距離上一封信超過 10 分鐘就馬上寄；不到 10 分鐘就等時間到，把這段時間的投稿合成一封。
- 正式站有好幾個程序（uvicorn --workers 2）：誰要寄信先改資料庫裡的 notify_last_sent，改成功的那個才寄，不會重複寄。
- 寄信在背景執行緒裡做，投稿的人不用等；寄失敗不影響投稿（投稿已經存好了），錯誤記在 notify_last_error，下次再試。
- 另外，審核結果可以寄給投稿者（send_review，見檔案後半）。
"""
import datetime
import email.message
import email.utils
import logging
import os
import smtplib
import ssl
import threading

from . import db

log = logging.getLogger(__name__)

COOLDOWN = datetime.timedelta(minutes=10)
KINDS = {                       # 種類 → (後台開關的設定, 信裡的標籤)
    "contribution": ("notify_contributions", "歌單補充"),
    "show": ("notify_shows", "新演出"),
    "sheet": ("notify_sheets", "樂譜"),
    "marquee": ("notify_marquee", "跑馬燈"),
    "photo": ("notify_photos", "相簿照片"),       # 一次上傳一筆（不是一張一筆）
}

HELO = "163braces.info"         # 跟寄信伺服器打招呼用的名字；不給的話 Python 會去查本機名稱，有時要等好幾秒
_lock = threading.Lock()
_timer = None


def smtp_config():
    user, password = os.environ.get("NOTIFY_SMTP_USER", "").strip(), os.environ.get("NOTIFY_SMTP_PASSWORD", "").strip()
    if not user or not password:
        return None
    return {"host": os.environ.get("NOTIFY_SMTP_HOST", "smtp.gmail.com"),
            "port": int(os.environ.get("NOTIFY_SMTP_PORT", "465")), "user": user, "password": password}


def recipient(con):
    return (db.get_setting(con, "notify_email") or "").strip()


def add(con, request, kind, item_id, who, summary, path):
    """投稿存好之後呼叫（同一個交易裡，呼叫的地方負責 commit）：記一筆待通知，commit 後再 kick()。
    path 是後台審核的網址；用這次請求的網址開頭，本機測試的信會連到本機。"""
    base = str(request.base_url).rstrip("/")
    con.execute("INSERT INTO notify_queue (kind, item_id, who, summary, link, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (kind, item_id, who or "", (summary or "")[:300], base + path, db.now()))


def kick():
    """在背景檢查要不要寄（投稿後、網站啟動時呼叫）。"""
    threading.Thread(target=_run, daemon=True).start()


def _schedule(seconds):
    global _timer
    with _lock:
        if _timer and _timer.is_alive():
            return
        _timer = threading.Timer(seconds, _run)
        _timer.daemon = True
        _timer.start()


def _run():
    try:
        con = db.connect()
    except Exception:
        log.exception("notify: 連不到資料庫")
        return
    try:
        _send_pending(con)
    except Exception:
        log.exception("notify: 寄信時出錯")
    finally:
        con.close()


def _send_pending(con):
    # 關掉的種類、沒設收件信箱或寄件帳號時的投稿：標成略過，之後打開才不會一次寄一大堆舊的
    to, cfg = recipient(con), smtp_config()
    off = [k for k, (key, _) in KINDS.items() if db.get_setting(con, key) != "1"] if to and cfg else list(KINDS)
    if off:
        con.execute("UPDATE notify_queue SET sent_at = 'skipped' WHERE sent_at IS NULL AND kind IN (%s)"
                    % ",".join("?" * len(off)), off)
        con.commit()
    rows = con.execute("SELECT * FROM notify_queue WHERE sent_at IS NULL ORDER BY id").fetchall()
    if not rows:
        return
    last = db.get_setting(con, "notify_last_sent")
    now = datetime.datetime.now()
    if last:
        wait = (datetime.datetime.fromisoformat(last) + COOLDOWN - now).total_seconds()
        if wait > 0:
            _schedule(wait + 1)
            return
    # 搶寄信權：notify_last_sent 還是剛剛讀到的值才改得到（別的程序先寄了就改不到）
    stamp = now.isoformat(timespec="seconds")
    claimed = con.execute("UPDATE settings SET value = ? WHERE key = 'notify_last_sent' AND value = ?",
                          (stamp, last)).rowcount
    if not claimed and not last:                # 第一次寄：資料庫裡還沒有這個設定
        claimed = con.execute("INSERT OR IGNORE INTO settings (key, value) VALUES ('notify_last_sent', ?)",
                              (stamp,)).rowcount
    if not claimed:
        con.rollback()
        return
    ids = [r["id"] for r in rows]
    con.execute("UPDATE notify_queue SET sent_at = ? WHERE id IN (%s)" % ",".join("?" * len(ids)), [stamp] + ids)
    con.commit()
    try:
        send(cfg, to, *compose(con, rows))
    except Exception as e:
        # 沒寄出去：這幾筆改回待寄，下次（下一筆投稿、網站重新啟動、後台寄測試信）再試
        con.execute("UPDATE notify_queue SET sent_at = NULL WHERE id IN (%s)" % ",".join("?" * len(ids)), ids)
        db.set_setting(con, "notify_last_error", "%s　%s" % (stamp, describe_error(e)))
        con.commit()
        log.warning("notify: 寄信失敗：%s", e)
        return
    db.set_setting(con, "notify_last_error", "")
    con.commit()


def compose(con, rows):
    site = db.get_setting(con, "site_name") or "163braces"
    if len(rows) == 1:
        r = rows[0]
        subject = "%s：新的%s投稿｜%s" % (site, KINDS[r["kind"]][1], r["summary"][:40])
    else:
        subject = "%s：%d 筆新投稿" % (site, len(rows))
    lines = ["有新的粉絲投稿：", ""]
    for r in rows:
        lines += ["【%s】%s" % (KINDS[r["kind"]][1], r["summary"]),
                  "投稿者：%s　時間：%s" % (r["who"] or "（沒有名字）", r["created_at"].replace("T", " ")[:16]),
                  r["link"], ""]
    lines += ["——", "這封信是網站自動寄出的。收件信箱和要通知哪幾種投稿，在後台「設定 → 投稿通知」改。"]
    return subject, "\n".join(lines)


def send(cfg, to, subject, body, reply_to="", sender_name="163braces 投稿通知"):
    msg = email.message.EmailMessage()
    msg["Subject"] = subject
    msg["From"] = email.utils.formataddr((sender_name, cfg["user"]))
    msg["To"] = to
    if reply_to:
        msg["Reply-To"] = reply_to
    msg["Date"] = email.utils.formatdate(localtime=True)
    msg["Message-ID"] = email.utils.make_msgid(domain="163braces.info")
    msg.set_content(body)
    if cfg["port"] == 465:
        with smtplib.SMTP_SSL(cfg["host"], cfg["port"], local_hostname=HELO, context=ssl.create_default_context(),
                              timeout=30) as s:
            s.login(cfg["user"], cfg["password"])
            s.send_message(msg)
    else:                                       # 本機測試用的假伺服器：不加密；有支援 STARTTLS 才用
        with smtplib.SMTP(cfg["host"], cfg["port"], local_hostname=HELO, timeout=30) as s:
            s.ehlo()
            if s.has_extn("starttls"):
                s.starttls(context=ssl.create_default_context())
                s.ehlo()
            if s.has_extn("auth"):
                s.login(cfg["user"], cfg["password"])
            s.send_message(msg)


def describe_error(e):
    if isinstance(e, smtplib.SMTPAuthenticationError):
        return "Gmail 不接受這組帳號密碼（應用程式密碼錯了、被刪掉，或改過 Google 密碼）"
    if isinstance(e, smtplib.SMTPRecipientsRefused):
        return "收件信箱被拒收，請確認信箱有沒有打錯"
    return "%s: %s" % (type(e).__name__, str(e)[:200])


def send_test(con):
    """後台「寄測試信」：馬上寄，不排隊、不算冷卻時間。回傳 None 表示成功，不然回傳原因。"""
    to, cfg = recipient(con), smtp_config()
    if not to:
        return "還沒填收件信箱（先儲存設定再寄）"
    if not cfg:
        return "Azure 還沒設定寄件帳號（環境變數 NOTIFY_SMTP_USER、NOTIFY_SMTP_PASSWORD）"
    try:
        send(cfg, to, "%s：測試信" % (db.get_setting(con, "site_name") or "163braces"),
             "收到這封信，表示投稿通知設定好了。\n\n之後有粉絲投稿，就會寄到這個信箱。")
    except Exception as e:
        return describe_error(e)
    return None


# ==================================================================== 審核結果寄給投稿者
# 粉絲在「我的 → 設定」勾了「投稿審核結果寄信通知我」才寄；後台「設定」關掉這個選項（review_mail_option）就都不寄。
# 一筆審核一封、馬上寄（不合併）。回覆信會到網站的聯絡信箱（contact_email）。
# 信的內容是範本，在後台「粉絲 → 審核結果的信」改（存在 settings，空白＝用這裡的預設）。
# 代號：{名字} 投稿者的暱稱（沒有就用 Google 名字）、{投稿} 哪一筆投稿、{結果} 下面那句話、
#       {說明} 管理者寫的說明（沒寫的話這一行整行拿掉）、{連結} 投稿的頁面、{網站} 網站名稱。
REVIEW_RESULTS = [        # (結果, 後台的標籤)
    ("approved", "通過"), ("rejected", "沒通過"), ("removed", "樂譜下架"),
    ("deleted", "要求刪除 → 已刪除"), ("kept", "要求刪除 → 保留"),
]
REVIEW_DEFAULTS = {
    "review_mail_subject_approved": "{網站}：你的投稿已通過審核",
    "review_mail_subject_rejected": "{網站}：你的投稿沒有通過審核",
    "review_mail_subject_removed": "{網站}：你的投稿已下架",
    "review_mail_subject_deleted": "{網站}：你的樂譜已刪除",
    "review_mail_subject_kept": "{網站}：你的刪除要求",
    "review_mail_text_approved": "你投稿的{投稿}已經通過審核，網站上已經更新了。",
    "review_mail_text_approved_en": "Your submission ({投稿}) has been approved and is now on the site.",
    "review_mail_text_rejected": "你投稿的{投稿}沒有通過審核。",
    "review_mail_text_rejected_en": "Your submission ({投稿}) was not approved.",
    "review_mail_text_removed": "你投稿的{投稿}已經從網站上下架。",
    "review_mail_text_removed_en": "Your submission ({投稿}) has been taken down from the site.",
    "review_mail_text_deleted": "你要求刪除的{投稿}已經刪除了。",
    "review_mail_text_deleted_en": "The sheet music you asked us to delete ({投稿}) has been deleted.",
    "review_mail_text_kept": "你要求刪除的{投稿}，管理者決定先保留。",
    "review_mail_text_kept_en": "We've decided to keep the sheet music you asked us to delete ({投稿}).",
    "review_mail_body": "{名字} 你好：\n\n{結果}\n{說明}\n{連結}\n\n有問題可以直接回覆這封信。",
    "review_mail_body_en": "Hi {名字},\n\n{結果}\n{說明}\n{連結}\n\nYou can reply to this email if you have any questions.",
}
# 退訂的那一行固定加在每一段最後，範本改不掉（讓粉絲隨時可以自己取消，信才不會被當成垃圾信）
UNSUBSCRIBE = ("不想再收到審核結果的信，可以到「我的 → 設定」取消勾選：{url}",
               "To stop these emails, untick the option in My page → Settings: {url}")


def template(con, key):
    value = db.get_setting(con, key)
    return value if value.strip() else REVIEW_DEFAULTS[key]


def _fill(text, values):
    for k, v in values.items():
        text = text.replace("{%s}" % k, v)
    return text


def _body(con, key, values, note_label, note):
    """一段（中文或英文）的內文：{說明} 沒有內容時整行拿掉；換行統一成 \n，前後空行收掉。"""
    lines = []
    for line in template(con, key).replace("\r\n", "\n").split("\n"):
        if "{說明}" in line and not note:
            if not line.replace("{說明}", "").strip():
                continue
        lines.append(_fill(line, dict(values, 說明=(note_label + note) if note else "")))
    return "\n".join(lines).strip("\n")


def render_review(con, result, name, what_zh, what_en, note, base, path):
    """審核結果的信 → (主旨, 內文)。寄信、後台預覽、寄範例信都用這個。"""
    site = db.get_setting(con, "site_name") or "163braces"
    link_zh = base + path
    link_en = base + path if path.startswith("/en/") else base + "/en" + path
    zh = {"名字": name, "投稿": what_zh, "網站": site, "連結": link_zh}
    en = {"名字": name, "投稿": what_en, "網站": site, "連結": link_en}
    zh["結果"] = _fill(template(con, "review_mail_text_" + result), zh)
    en["結果"] = _fill(template(con, "review_mail_text_%s_en" % result), en)
    subject = " ".join(_fill(template(con, "review_mail_subject_" + result), zh).split())
    body = "\n\n".join([
        _body(con, "review_mail_body", zh, "管理者的說明：", note),
        UNSUBSCRIBE[0].format(url=base + "/me/?tab=settings"),
        "——",
        _body(con, "review_mail_body_en", en, "Note from the admin: ", note),
        UNSUBSCRIBE[1].format(url=base + "/en/me/?tab=settings"),
    ])
    return subject, body


SAMPLE = {"name": "小明", "what_zh": "「2026/11/27 某某音樂祭」歌單補充", "what_en": "setlist for 2026/11/27 某某音樂祭",
          "note": "謝謝補充！", "path": "/performances/"}


def send_review_sample(con, request, result="approved"):
    """後台「寄範例信」：用範例資料寄一封到投稿通知的收件信箱。回傳 None 表示成功，不然回傳原因。"""
    to, cfg = recipient(con), smtp_config()
    if not to:
        return "還沒填投稿通知的收件信箱（「設定 → 投稿通知」）"
    if not cfg:
        return "Azure 還沒設定寄件帳號（環境變數 NOTIFY_SMTP_USER、NOTIFY_SMTP_PASSWORD）"
    subject, body = render_review(con, result, SAMPLE["name"], SAMPLE["what_zh"], SAMPLE["what_en"], SAMPLE["note"],
                                  str(request.base_url).rstrip("/"), SAMPLE["path"])
    try:
        send(cfg, to, "（範例）" + subject, body, reply_to=(db.get_setting(con, "contact_email") or "").strip(),
             sender_name="163braces 資訊站")
    except Exception as e:
        return describe_error(e)
    return None


REVIEW_KINDS = {"contribution": "review_mail_contributions", "show": "review_mail_shows", "sheet": "review_mail_sheets"}


def review_enabled(con, kind):
    """後台有沒有開：總開關（粉絲看得到勾選）＋這一種投稿的開關。"""
    return db.get_setting(con, "review_mail_option") == "1" and db.get_setting(con, REVIEW_KINDS[kind]) == "1"


def review_recipient(con, visitor_id, kind):
    """要寄審核結果的話回傳投稿者的帳號資料，不寄回傳 None。"""
    if not visitor_id or not review_enabled(con, kind) or not smtp_config():
        return None
    v = con.execute("SELECT * FROM visitors WHERE id = ?", (visitor_id,)).fetchone()
    return v if v and v["email_reviews"] and v["email"] else None


def send_review(con, request, kind, visitor_id, result, what_zh, what_en, path, note=""):
    """審核結果寄給投稿者：組好信，在背景寄出。寄失敗只記在 notify_last_error，不影響審核。"""
    v = review_recipient(con, visitor_id, kind)
    if not v:
        return
    subject, body = render_review(con, result, v["nickname"] or v["google_name"], what_zh, what_en, note,
                                  str(request.base_url).rstrip("/"), path)
    reply_to = (db.get_setting(con, "contact_email") or "").strip()
    threading.Thread(target=_send_review_mail, args=(smtp_config(), v["email"], subject, body, reply_to),
                     daemon=True).start()


def _send_review_mail(cfg, to, subject, body, reply_to):
    try:
        send(cfg, to, subject, body, reply_to=reply_to, sender_name="163braces 資訊站")
    except Exception as e:
        log.warning("notify: 審核結果寄給投稿者失敗：%s", e)
        try:
            con = db.connect()
            db.set_setting(con, "notify_last_error", "%s　寄審核結果給投稿者時：%s" % (db.now(), describe_error(e)))
            con.commit()
            con.close()
        except Exception:
            log.exception("notify: 記錄錯誤失敗")

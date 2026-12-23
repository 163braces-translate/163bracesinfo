"""前台共用：模板、資料庫連線、語言、render()。

從 main.py 拆出來，讓其他前台路由（community.py 的粉絲功能）也能用同一個 render()，又不會循環 import。
"""
import os
import re
from functools import partial
from urllib.parse import quote

from fastapi.templating import Jinja2Templates
from markupsafe import Markup, escape

from . import auth, db, i18n, maps, navigation, queries as Q, visitors

HERE = os.path.dirname(os.path.abspath(__file__))
ASSET_VERSION = str(int(max(os.path.getmtime(os.path.join(HERE, "static", f))
                            for f in os.listdir(os.path.join(HERE, "static")))))

templates = Jinja2Templates(directory=os.path.join(HERE, "templates"))
templates.env.globals.update(image_url=Q.image_url, page_url=Q.page_url, song_cover_id=Q.song_cover_id,
                             asset_version=ASSET_VERSION, youtube_id=Q.youtube_id,
                             social_embed=Q.social_embed, social_names=Q.SOCIAL_NAMES)


def venue_url(p):
    """前台地點連到 Google 地圖：有原本的連結用連結，只有座標就用座標搜尋。"""
    if p["map_url"]:
        return p["map_url"]
    return maps.search_url(p["lat"], p["lng"]) if p["lat"] is not None else ""


templates.env.globals["venue_url"] = venue_url


def lines(text):
    """文字裡的 \n 換成 <br>（其他字照樣跳脫）。i18n 裡想換行的地方打 \n，模板用 {{ t('…') | lines }}。"""
    return Markup("<br>").join(escape(part) for part in str(text).split("\n"))


templates.env.filters["lines"] = lines


def get_con():
    con = db.connect()
    try:
        yield con
    finally:
        con.close()


def as_id(value):
    return int(value) if str(value or "").isdigit() else None


def lang_of(request):
    return getattr(request.state, "lang", "zh")


def ga_id(con):
    """Google Analytics 的評估 ID：只在正式站載入；格式不對（例如貼錯成整段程式碼）就不放，免得插進奇怪的東西。"""
    value = (db.get_setting(con, "ga_measurement_id") or "").strip()
    return value if db.ON_AZURE and re.fullmatch(r"G-[A-Z0-9]{4,20}", value) else ""


def render(request, con, name, ctx=None, status=200, page=None):
    lang = lang_of(request)
    path = request.url.path if lang == "zh" else "/en" + request.url.path
    alt = ("/en" + request.url.path) if lang == "zh" else request.url.path
    if request.url.query:
        alt += "?" + request.url.query
    kinds = Q.pages_by_kind(con)
    visitor = current_visitor(request, con)
    context = {
        "request": request,
        "lang": lang,
        "t": partial(i18n.t, lang),
        "tr": partial(i18n.tr, lang),
        "link": partial(i18n.link, lang),
        "weekday": partial(i18n.weekday, lang),
        "ym_label": partial(i18n.ym_label, lang),
        "nav": navigation.header(con, lang, request.url.path),
        "footer": navigation.footer(con, lang),
        "kinds": kinds,
        "lyrics_prefix": Q.lyrics_prefix(con),
        "site_name": db.get_setting(con, "site_name_en" if lang == "en" else "site_name"),
        "logo_id": as_id(db.get_setting(con, "site_logo_id")),
        "ga_id": ga_id(con),
        "visitor": visitor,
        "guest": visitors.is_guest(visitor),          # 自取暱稱的臨時帳號：不能投稿
        "login_available": visitors.login_available(),
        "current_path": path,
        "alt_url": alt,
        "page": page,
        "today": Q.today(),
        "needs_review": partial(db.review_required, con),    # 投稿要不要先審核（後台「設定 → 粉絲投稿」），說明文字跟著變
        "can_submit": partial(db.submissions_open, con),     # 暫停投稿的：投稿按鈕變灰、表單鎖住
        "recap_button": recap_button(con, lang, visitor),
    }
    context.update(ctx or {})
    return templates.TemplateResponse(request, name, context, status_code=status)


def recap_button(con, lang, visitor):
    """頁首的「▶ 2026 回顧」：後台打開才有。沒登入先去登入，登入後回到回顧頁自動播放。"""
    if db.get_setting(con, "recap_header_button") != "1" or not (visitor or visitors.login_available()):
        return None
    year = str(db.get_setting(con, "recap_year")).strip()
    target = i18n.link(lang, "/me/?tab=recap&play=1")
    return {"year": year if year.isdigit() else Q.today()[:4],
            "href": target if visitor else "/auth/login?next=" + quote(target, safe="")}


def current_visitor(request, con):
    """目前登入的粉絲（沒登入是 None）。同一個請求只查一次。"""
    if not hasattr(request.state, "visitor"):
        request.state.visitor = visitors.current_visitor(con, request.cookies.get(visitors.COOKIE))
    return request.state.visitor


def previewing(request, con):
    """從後台按「預覽」打開的（網址帶 ?preview=1，而且有登入後台）：沒上線的頁面也顯示。
    其他時候就算登入了後台，前台也跟訪客看到的一模一樣，方便確認上線後的樣子。"""
    return request.query_params.get("preview") == "1" and bool(auth.current_user(con, request.cookies.get(auth.COOKIE)))

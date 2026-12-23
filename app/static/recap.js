/* 「我的 → 回顧」：後台設定的那一年，像 IG 限時動態一樣一頁一頁播放（封面、總覽、類型與縣市、地圖與路線、歌、總結），
 * 最後一頁是分享圖（1080×1920，用 Canvas 畫，跟頁面上的預覽是同一張）。資料是頁面上的 recap-data。
 * 可以改的：風格（網站版可以再選 8 種主色；深夜藍、霓虹）、背景（風格本身或自己的照片；照片只在這次的頁面裡用，
 * 不上傳也不存）、住的地方（畫路線、算距離）。風格、背景設定只記在這台裝置（localStorage），不會送回伺服器；住的地方見 home-route.js。 */
(function () {
  "use strict";
  var D = JSON.parse(document.getElementById("recap-data").textContent);
  var T = D.text, YEAR = String(D.year);
  // 雲端粉絲版：這一年一場都沒勾、但有喜歡的歌。回顧是封面、喜歡的歌、自己寫的一段話（有寫才有）、分享圖；
  // 版面固定圖表版、不用住的地方
  var FAN = !D.shows.length;
  var FONT = '"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif';
  var NUM = '"Space Grotesk", ' + FONT;          // 數字用的字型（網站版以外的風格）
  var COLORS = ["#2f6fdb", "#7b5cd6", "#d9578f", "#d64545", "#e07b2a", "#2f9e6e", "#1f9bb4", "#59606b"];
  // 風格：網站版跟著網站（白底、可以換主色，圖表用網站的配色）；深夜藍只有一個主色，圖表用主色的深淺；
  // 霓虹是深紫底加紫、綠、橘三色，背景有光暈。deco：封面和分享圖右上角的圓環（ring）或光暈（orbs）
  var THEMES = {
    site: { deco: "ring" },
    midnight: { dark: true, deco: "ring", bg: "#0d1220", card: "#151c2d", border: "#253049", text: "#edf1f8", muted: "#8e99b0",
                accent: "#5b8cff", tones: [1, 0.7, 0.46, 0.28] },
    neon: { dark: true, deco: "orbs", bg: "#0b0716", bg2: "#1a0d30", card: "#160f26", border: "#2c2142", text: "#f6f1ff", muted: "#a99cc4",
            accent: "#b15cff", a2: "#3dff94", a3: "#ff8a1f",
            pal: ["#b15cff", "#3dff94", "#ff8a1f", "#ff4fa3", "#34d6ff", "#ffd23f", "#7c6cff", "#ff6b6b"] }
  };
  var THEME_IDS = Object.keys(THEMES);
  // 版面：圖表（各種圖表排成格子）、票根（一張演唱會門票）、海報（音樂祭陣容海報，越常聽的歌字越大）。配色都跟著風格
  var LAYOUTS = ["cards", "ticket", "poster"];
  var HOME_COLOR = "#eb6834";
  var reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }
  function fill(tpl, o) { return tpl.replace(/\{(\w+)\}/g, function (m, k) { return k in o ? o[k] : m; }); }
  function fmt(n) { return Number(n).toLocaleString(D.lang === "en" ? "en" : "zh-TW"); }
  function times(n) { return D.lang === "en" ? n + T.times : n + " " + T.times; }

  // ------------------------------------------------------------ 設定（記在這台裝置）
  var STORE = "recap-v2";
  var saved = {};
  try { saved = JSON.parse(localStorage.getItem(STORE) || localStorage.getItem("recap-v1")) || {}; } catch (e) { saved = {}; }
  var state = { theme: THEMES[saved.theme] ? saved.theme : "site", layout: LAYOUTS.indexOf(saved.layout) >= 0 ? saved.layout : "cards",
                bg: cleanBg(saved.bg), home: null, msg: cleanMsg(saved.msg) };
  if (FAN) state.layout = "cards";       // 只是這次用，不存（save 照樣記原本選的版面）
  var photo = null, photoUrl = "";       // 背景照片（縮過的 canvas 與給回顧用的網址）；只在這次打開的頁面裡，不存
  function cleanBg(b) {
    b = b || {};
    var color = COLORS.filter(function (c) { return c === String(b.color || "").toLowerCase(); })[0] || COLORS[0];
    return { mode: b.mode === "photo" ? "photo" : "color", color: color,
             tone: b.tone === "dark" ? "dark" : "light", veil: Math.min(60, Math.max(0, +b.veil || 0)) };
  }
  // 雲端粉絲版自己寫的一段話：換行當空白，最多 50 字（emoji 算一個字）
  var MSG_MAX = 50;
  function cleanMsg(m) { return Array.from(String(m || "").replace(/\s+/g, " ").trim()).slice(0, MSG_MAX).join(""); }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify({ theme: state.theme, layout: FAN ? saved.layout : state.layout, bg: state.bg, msg: state.msg })); } catch (e) { /* 無痕模式之類存不了，就不記 */ }
  }
  function photoMode() { return state.bg.mode === "photo" && !!photo; }

  // ------------------------------------------------------------ 顏色（分享圖與回顧共用）
  var C = {};
  function rgbOf(hex) { var n = parseInt(hex.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; }
  function rgba(c, a) { return "rgba(" + c[0] + ", " + c[1] + ", " + c[2] + ", " + a + ")"; }
  function mix(c, to, t) { return "rgb(" + c.map(function (v, i) { return Math.round(v + (to[i] - v) * t); }).join(", ") + ")"; }
  function luma(c) { return (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255; }
  function hexMix(a, b, t) { return mix(rgbOf(a), rgbOf(b), 1 - t); }     // a 佔 t、b 佔 1 - t
  // solid：不管照片模式，用風格本身的顏色（票根版的票是實心的）
  function applyTheme(id, solid) {
    var th = THEMES[id || state.theme], c;
    if (!th.bg) {          // 網站版：網站的顏色，主色可以換
      c = rgbOf(state.bg.color);
      C = { bg: "#fafafa", card: "#ffffff", border: "#e5e7eb", text: "#1f2328", muted: "#646a73",
            land: "#eef1f5", landLine: "#cfd5dd", zero: "#d3d7dd", halo: "#ffffff", inset: "#d5dae1", ring: "#ffffff",
            pal: D.colors, other: D.other_color, num: FONT };
      C.bg1 = mix(c, [255, 255, 255], 0.88);                       // 背景上方的淡色（藍色時就是網站的 #e8effc）
      C.primary = luma(c) > 0.6 ? mix(c, [0, 0, 0], 0.35) : state.bg.color;   // 太淺的顏色當字看不清楚，壓深一點
      C.track = C.bg1;
    } else {
      c = rgbOf(th.accent);
      C = { bg: th.bg, card: th.card, border: th.border, text: th.text, muted: th.muted, primary: th.accent, num: NUM,
            land: hexMix(th.text, th.card, 0.08), landLine: hexMix(th.text, th.card, 0.3), zero: hexMix(th.text, th.card, 0.22),
            halo: th.card, inset: hexMix(th.text, th.card, 0.3), ring: th.card, track: hexMix(th.text, th.card, 0.1),
            pal: th.pal || th.tones.map(function (t) { return hexMix(th.accent, th.card, t); }),
            other: hexMix(th.text, th.card, 0.25) };
    }
    C.id = id || state.theme; C.th = th; C.dark = !!th.dark; C.home = "#eb6834";
    C.a2 = th.a2 || C.primary; C.a3 = th.a3 || C.primary;
    C.dot = rgba(c, 0.75); C.line = rgba(c, th.dark ? 0.6 : 0.45);
    C.light = th.a2 || mix(c, [255, 255, 255], 0.4);          // 主色的淺色：漸層的另一端（海報的年份）
    C.band = th.a2 || mix(c, [255, 255, 255], 0.2);           // 票根色帶的另一端：淺一點就好，上面的白字才看得清楚
    C.clear = false; C.shadow = ""; C.block = C.card;
    if (solid || !photoMode()) return;
    var light = state.bg.tone === "light", ink = light ? [255, 255, 255] : [17, 20, 24];
    C.clear = true;
    if (!th.bg) C.primary = state.bg.color;
    C.text = rgba(ink, 1); C.muted = rgba(ink, 0.82); C.border = rgba(ink, 0.35); C.track = rgba(ink, 0.25);
    C.land = rgba(ink, light ? 0.18 : 0.1); C.landLine = rgba(ink, 0.55); C.zero = rgba(ink, 0.4); C.inset = rgba(ink, 0.5);
    C.halo = light ? "rgba(0, 0, 0, .55)" : "rgba(255, 255, 255, .75)";
    C.ring = light ? "rgba(0, 0, 0, .35)" : "#ffffff";
    C.shadow = light ? "rgba(0, 0, 0, .5)" : "rgba(255, 255, 255, .55)";     // 字的淡陰影：不是底色，只是讓字在照片上看得清楚
    C.block = light ? "rgba(0, 0, 0, .28)" : "rgba(255, 255, 255, .55)";    // 回顧裡的區塊：半透明，照片透得過來
  }
  // 圖表的顏色：類型照後台的排序、縣市照名次，超過配色數的用「其他」的灰
  function palColor(i) { return i < C.pal.length ? C.pal[i] : C.other; }
  var typeIndex = {};
  D.types.forEach(function (t, i) { typeIndex[t.id] = i; });
  function typeColor(id) { return palColor(typeIndex[id]); }

  // ------------------------------------------------------------ 統計（這一年勾了的場次，「我要去」也算）
  var cityById = {};
  D.cities.forEach(function (c) { cityById[c.id] = c; });
  var PLACE = HomeRoute.MapPlace(D.map, D.cities), NODES = PLACE.nodes;
  var ROUTE = HomeRoute.Route(D.shows, D.cities);

  var S = (function () {
    var byType = {}, byCity = {}, heard = {}, upcoming = 0;
    D.shows.forEach(function (s) {
      byType[s.t] = (byType[s.t] || 0) + 1;
      byCity[s.c] = (byCity[s.c] || 0) + 1;
      if (s.d > D.today) upcoming++;
      s.songs.forEach(function (k) { heard[k] = (heard[k] || 0) + 1; });
    });
    var buckets = [];
    for (var m = 1; m <= 12; m++) {
      var key = YEAR + "-" + (m < 10 ? "0" : "") + m, b = { key: key, m: m, label: fill(T.month, { m: m }), byType: {}, total: 0 };
      D.shows.forEach(function (s) {
        if (s.d.slice(0, 7) === key) { b.byType[s.t] = (b.byType[s.t] || 0) + 1; b.total++; }
      });
      buckets.push(b);
    }
    var heardRows = Object.keys(heard).map(function (k) { return { title: D.titles[k], n: heard[k] }; })
      .sort(function (a, b) { return b.n - a.n; });
    var types = D.types.filter(function (t) { return byType[t.id]; })
      .map(function (t) { return { id: t.id, name: t.name, n: byType[t.id] }; })
      .sort(function (a, b) { return b.n - a.n; });     // 多的在前；一樣多的照後台的排序（D.types 本來就照排序）
    var cities = D.cities.filter(function (c) { return byCity[c.id]; })
      .map(function (c) { return { id: c.id, name: c.name, n: byCity[c.id] }; })
      .sort(function (a, b) { return b.n - a.n; });
    return { n: D.shows.length, upcoming: upcoming, byType: byType, byCity: byCity, buckets: buckets, monthly: true,
             heard: heardRows, songs: heardRows.length, cities: Object.keys(byCity).length,
             typeRows: types, cityRows: cities, route: ROUTE, km: null };
  })();
  // 顏色跟著目前的風格（排版前呼叫）
  function typeRows() { return S.typeRows.map(function (r) { return { name: r.name, n: r.n, color: typeColor(r.id) }; }); }
  function cityRows() { return S.cityRows.map(function (r, i) { return { id: r.id, name: r.name, n: r.n, color: palColor(i) }; }); }
  function setHome(ll) {
    state.home = ll;
    S.km = ll && !FAN ? ROUTE.distance(ll).km : null;
  }

  // ================================================================ 分享圖（Canvas）
  var canvas = document.getElementById("recap-canvas");
  var ctx = canvas.getContext("2d", { alpha: false });
  var W = 1080, H = 1920, ROWS = 5;
  // 四周不放東西：限時動態的上方、下方會被 IG 的頭像、按鈕和回覆欄蓋住
  var SAFE = { t: Math.round(H * 0.10), r: Math.round(W * 0.94), b: Math.round(H * 0.90), l: Math.round(W * 0.06) };
  var HEADER = 136, FOOTER = 60, GAP = 20;
  var AREA = { t: SAFE.t + HEADER, r: SAFE.r, b: SAFE.b - FOOTER, l: SAFE.l };

  function font(size, weight, fam) { return (weight || 400) + " " + size + "px " + (fam || FONT); }
  function rr(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function fit(str, max) {          // 太長就截掉加「…」
    str = String(str);
    if (ctx.measureText(str).width <= max) return str;
    while (str.length > 1 && ctx.measureText(str + "…").width > max) str = str.slice(0, -1);
    return str + "…";
  }
  function fitFont(str, size, weight, max, min, fam) {    // 太長就把字縮小（最小 min）
    for (; size > min; size -= 2) { ctx.font = font(size, weight, fam); if (ctx.measureText(str).width <= max) return size; }
    ctx.font = font(min, weight, fam);
    return min;
  }
  function text(str, x, y, size, weight, color, align, fam) {
    ctx.font = font(size, weight, fam); ctx.fillStyle = color; ctx.textAlign = align || "left"; ctx.textBaseline = "alphabetic";
    if (C.shadow) { ctx.shadowColor = C.shadow; ctx.shadowBlur = Math.max(4, size / 5); }
    ctx.fillText(str, x, y);
    ctx.shadowBlur = 0; ctx.shadowColor = "transparent";
  }
  function card(bw, bh, title) {
    if (!C.clear) {             // 照片模式：透明底、沒有框，圖表直接疊在照片上
      rr(0, 0, bw, bh, 28); ctx.fillStyle = C.card; ctx.fill();
      ctx.lineWidth = 2; ctx.strokeStyle = C.border; ctx.stroke();
    }
    if (title) { ctx.font = font(30, 700); text(fit(title, bw - 56), 28, 54, 30, 700, C.text); }
  }

  // 卡片裡的台灣底圖，之後的座標就是地圖座標；畫完要 ctx.restore()
  function mapBase(bw, bh) {
    var M = D.map, box = [12, 72, bw - 24, bh - 84];
    var k = Math.min(box[2] / M.width, box[3] / M.height);
    ctx.save();
    ctx.translate(box[0] + (box[2] - M.width * k) / 2, box[1] + (box[3] - M.height * k) / 2);
    ctx.scale(k, k);
    ctx.fillStyle = C.land; ctx.strokeStyle = C.landLine; ctx.lineWidth = 1.2; ctx.lineJoin = "round";
    [M.mainland].concat(M.islands).forEach(function (d) { var p = new Path2D(d); ctx.fill(p); ctx.stroke(p); });
  }
  function insetBox(node) {
    ctx.setLineDash([3, 3]); ctx.strokeStyle = C.inset; ctx.lineWidth = 1;
    rr(node.inset[0], node.inset[1], node.inset[2], node.inset[3], 8); ctx.stroke(); ctx.setLineDash([]);
  }
  function mapLabel(str, x, y, align, bold, color) {      // 白邊的字，壓在線上也看得清楚
    ctx.font = font(15, bold ? 700 : 400); ctx.textAlign = align;
    ctx.lineWidth = 3; ctx.strokeStyle = C.halo; ctx.lineJoin = "round"; ctx.strokeText(str, x, y);
    ctx.fillStyle = color; ctx.fillText(str, x, y);
  }
  function cityLabel(c) { return D.lang === "en" ? c.name : NODES[c.id].name; }

  // 各種圖表都在「基準大小」下畫，排版時整張等比例縮放
  var BASE = { numbers: [1000, 190], years: [640, 400], types: [400, 500], cities: [400, 500], map: [380, 520],
               routes: [380, 520], heard: [400, 86 + ROWS * 50 + 26], likes: [400, 86 + ROWS * 50 + 26] };
  var DRAW = {
    numbers: function (bw, bh) {
      card(bw, bh);
      var tiles = [[S.n, T.n_shows], [S.songs, T.n_songs], [S.cities, T.n_cities]];
      if (S.km !== null) tiles.push([S.km, T.km]);
      var tw = bw / tiles.length;
      tiles.forEach(function (t, i) {
        var cx = tw * i + tw / 2;
        if (i) { ctx.fillStyle = C.border; ctx.fillRect(tw * i - 1, 40, 2, bh - 80); }
        var size = fitFont(fmt(t[0]), 76, 700, tw - 40, 36, C.num);
        text(fmt(t[0]), cx, 108, size, 700, C.id === "neon" ? [C.primary, C.a2, C.a3, C.text][i] : C.primary, "center", C.num);
        ctx.font = font(28); text(fit(t[1], tw - 30), cx, 152, 28, 400, C.muted, "center");
      });
    },

    years: function (bw, bh) {
      card(bw, bh, T.months);
      var B = S.buckets, x0 = 32, x1 = bw - 32, top = 104, base = 300;
      var max = Math.max.apply(null, B.map(function (b) { return b.total; }).concat([1]));
      var slot = (x1 - x0) / B.length, bar = Math.min(slot * 0.64, 70);
      B.forEach(function (b, i) {
        var cx = x0 + slot * (i + 0.5), y = base;
        D.types.forEach(function (t) {
          var n = b.byType[t.id];
          if (!n) return;
          var h = (base - top) * n / max;
          ctx.fillStyle = typeColor(t.id);
          if (C.clear) ctx.fillRect(cx - bar / 2, y - h + 2, bar, Math.max(0, h - 2));     // 色塊之間的縫：照片模式留空
          else { ctx.fillRect(cx - bar / 2, y - h, bar, h); ctx.fillStyle = C.card; ctx.fillRect(cx - bar / 2, y - h, bar, 2); }
          y -= h;
        });
        if (b.total) text(String(b.total), cx, y - 10, 24, 700, C.text, "center");
        text(b.label, cx, base + 34, 20, 400, C.muted, "center");
      });
      ctx.fillStyle = C.border; ctx.fillRect(x0, base, x1 - x0, 2);
      // 圖例：這一年有去過的類型
      var used = D.types.filter(function (t) { return S.byType[t.id]; });
      var size = 22, widths;
      for (; size >= 14; size -= 2) {
        ctx.font = font(size);
        widths = used.map(function (t) { return size + 8 + ctx.measureText(t.name).width; });
        if (widths.reduce(function (a, b) { return a + b + 22; }, -22) <= bw - 48) break;
      }
      var x = (bw - widths.reduce(function (a, b) { return a + b + 22; }, -22)) / 2;
      used.forEach(function (t, i) {
        ctx.fillStyle = typeColor(t.id); ctx.beginPath(); ctx.arc(x + size / 2 - 2, 372 - size / 3, size / 2 - 3, 0, Math.PI * 2); ctx.fill();
        text(t.name, x + size + 4, 372, size, 400, C.text);
        x += widths[i] + 22;
      });
    },

    types: function (bw, bh) { doughnut(bw, bh, T.types, typeRows(), S.n); },
    cities: function (bw, bh) { doughnut(bw, bh, T.cities, cityRows(), S.n); },

    map: function (bw, bh) {
      card(bw, bh, T.map);
      mapBase(bw, bh);
      var top = Math.max.apply(null, Object.keys(S.byCity).map(function (id) { return S.byCity[id]; }).concat([1]));
      D.cities.forEach(function (c) {
        var node = NODES[c.id], n = S.byCity[c.id] || 0, r = n ? 5 + 10 * Math.sqrt(n / top) : 3;
        if (node.inset) insetBox(node);
        ctx.beginPath(); ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
        ctx.fillStyle = n ? C.dot : C.zero; ctx.fill();
        ctx.lineWidth = 1.5; ctx.strokeStyle = C.ring; ctx.stroke();
        if (r >= 9) text(String(n), node.x, node.y + 4, 11, 700, "#ffffff", "center");
        if (!n && !node.inset) return;      // 沒去過的縣市只畫灰點，不寫名字
        if (node.inset) mapLabel(cityLabel(c), node.x, node.inset[1] + 12, "center", n, n ? C.text : C.muted);
        else if (node.left) mapLabel(cityLabel(c), node.x - r - 3, node.y + 4.5, "right", true, C.text);
        else mapLabel(cityLabel(c), node.x + r + 3, node.y + 4.5, "left", true, C.text);
      });
      ctx.restore();
    },

    routes: function (bw, bh) {
      card(bw, bh, T.routes);
      if (S.km !== null) text(fill(T.km_short, { km: fmt(S.km) }), bw - 28, 54, 26, 700, C.primary, "right");
      mapBase(bw, bh);
      var home = PLACE.home(state.home);
      Object.keys(S.byCity).forEach(function (id) {         // 有去過的框（金門、連江、海外）才畫出來
        var node = NODES[id];
        if (!node.inset) return;
        insetBox(node);
        mapLabel(cityLabel(cityById[id]), node.x, node.inset[1] + 12, "center", false, C.muted);
      });
      var dots = [];
      S.route.trips.forEach(function (day) {
        var stops = day.map(function (s) { return PLACE.stop(s, S.route.where(s)); });
        dots = dots.concat(stops);
        HomeRoute.legs(home, stops).forEach(function (l) {
          ctx.beginPath(); ctx.moveTo(l.a.x, l.a.y); ctx.quadraticCurveTo(l.c.x, l.c.y, l.b.x, l.b.y);
          ctx.setLineDash(l.a.far || l.b.far ? [4, 3] : []);        // 海外畫虛線
          ctx.strokeStyle = C.line; ctx.lineWidth = 1.6; ctx.stroke();
        });
        ctx.setLineDash([]);
      });
      dots.forEach(function (p) {
        ctx.beginPath(); ctx.arc(p.x, p.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = C.primary; ctx.fill(); ctx.lineWidth = 1.2; ctx.strokeStyle = C.ring; ctx.stroke();
      });
      if (home.abroad) insetBox(home);           // 住海外：右下角一個框，「家」寫在框的上緣
      ctx.beginPath(); ctx.arc(home.x, home.y, 6, 0, Math.PI * 2);
      ctx.fillStyle = C.home; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = C.ring; ctx.stroke();
      if (home.abroad) mapLabel(T.home, home.x, home.inset[1] + 12, "center", true, C.home);
      else mapLabel(T.home, home.x + 9, home.y + 5, "left", true, C.home);
      ctx.restore();
    },

    heard: function (bw, bh) { songList(bw, bh, T.heard, S.heard.slice(0, ROWS), S.heard.length ? S.heard[0].n : 1); },
    likes: function (bw, bh) { songList(bw, bh, T.likes, D.likes.slice(0, ROWS).map(function (t) { return { title: t }; })); }
  };

  function doughnut(bw, bh, title, rows, total) {
    card(bw, bh, title);
    var cx = bw / 2, cy = 200, r = 118, ri = r * 0.58, a = -Math.PI / 2;
    function ring(from, to) {            // 環的一段（中間是空的，照片模式才透得過去）
      ctx.beginPath(); ctx.arc(cx, cy, r, from, to); ctx.arc(cx, cy, ri, to, from, true); ctx.closePath();
    }
    var gap = C.clear && rows.length > 1 ? 0.025 : 0;
    rows.forEach(function (row) {       // 從 12 點鐘順時針，多的在前
      var b = a + Math.PI * 2 * row.n / total;
      ring(a + gap / 2, b - gap / 2);
      ctx.fillStyle = row.color; ctx.fill();
      if (!C.clear) { ctx.lineWidth = 3; ctx.strokeStyle = C.card; ctx.stroke(); }
      a = b;
    });
    text(String(total), cx, cy + 12, 56, 700, C.text, "center", C.num);
    text(T.shows, cx, cy + 44, 22, 400, C.muted, "center");
    legendRows(rows).forEach(function (row, i) {
      var y = 364 + i * 34;
      ctx.fillStyle = row.color; ctx.beginPath(); ctx.arc(40, y - 8, 8, 0, Math.PI * 2); ctx.fill();
      var right = row.n + " (" + Math.round(row.n / total * 100) + "%)";
      ctx.font = font(24, 700);
      var rw = ctx.measureText(right).width;
      text(right, bw - 28, y, 24, 700, C.text, "right");
      ctx.font = font(24);
      text(fit(row.name, bw - 28 - rw - 16 - 58), 58, y, 24, 400, C.text);
    });
  }
  // 圖例：前三名，其餘併成「其他」
  function legendRows(rows) {
    return rows.length > 4 ? rows.slice(0, 3).concat([{ name: T.other, color: C.other,
      n: rows.slice(3).reduce(function (s, x) { return s + x.n; }, 0) }]) : rows;
  }

  function songList(bw, bh, title, rows, max) {
    card(bw, bh, title);
    var pad = 36, x = pad + 30, w = bw - x - pad;          // 左右留白；曲名從編號右邊開始
    rows.forEach(function (row, i) {
      var y = 86 + i * 50;
      text(String(i + 1), pad + 8, y + 28, 20, 700, C.muted, "center");
      var right = 0;
      if (row.n) {
        var cnt = times(row.n);
        ctx.font = font(20, 700); right = ctx.measureText(cnt).width + 14;
        text(cnt, bw - pad, y + 28, 20, 700, C.primary, "right");
        ctx.fillStyle = C.track; rr(x, y + 37, w, 5, 2.5); ctx.fill();
        ctx.fillStyle = C.primary; rr(x, y + 37, Math.max(5, w * row.n / max), 5, 2.5); ctx.fill();
      }
      ctx.font = font(22);
      text(fit(row.title, w - right), x, y + 28, 22, 400, C.text);
    });
  }

  // 排版：照順序把圖表排成幾列，每列等高、剛好填滿寬度（放不下就整體縮小）。試過所有分列方式，
  // 挑「最小的那張圖」縮放比例最大的，也就是整張圖裡最小的字最大
  function layout(kinds) {
    var AW = AREA.r - AREA.l, AH = AREA.b - AREA.t;
    var ratios = kinds.map(function (k) { return BASE[k][0] / BASE[k][1]; }), n = kinds.length, best = null;
    for (var mask = 0; mask < (1 << (n - 1)); mask++) {
      var rows = [[0]];
      for (var i = 1; i < n; i++) {
        if (mask & (1 << (i - 1))) rows.push([i]); else rows[rows.length - 1].push(i);
      }
      var hs = rows.map(function (r) {
        return (AW - GAP * (r.length - 1)) / r.reduce(function (sum, j) { return sum + ratios[j]; }, 0);
      });
      var total = hs.reduce(function (a, b) { return a + b; }, 0) + GAP * (rows.length - 1);
      var smallest = Math.min.apply(null, rows.map(function (r, ri) {     // 這一列裡最小的縮放比例＝列高 ÷ 基準高
        return Math.min.apply(null, r.map(function (j) { return hs[ri] / BASE[kinds[j]][1]; }));
      }));
      var score = smallest * Math.min(1, AH / total);
      if (!best || score > best.score + 1e-6 || (Math.abs(score - best.score) <= 1e-6 && total > best.total)) {
        best = { rows: rows, hs: hs, total: total, score: score };
      }
    }
    var k = Math.min(1, AH / best.total), y = AREA.t + (AH - best.total * k) / 2, out = [];
    best.rows.forEach(function (r, ri) {
      var h = best.hs[ri] * k, x = AREA.l + (AW - AW * k) / 2;
      r.forEach(function (j) {
        var w = h * ratios[j];
        out.push({ kind: kinds[j], x: x, y: y, w: w });
        x += w + GAP * k;
      });
      y += h + GAP * k;
    });
    return out;
  }
  // 分享圖放哪些圖表：跟回顧的內容一樣。有住的地方就畫路線，沒有就畫去過的縣市；沒有的東西就不放
  function imageKinds() {
    return ["years", "types", "cities", state.home ? "routes" : "map"]
      .concat(S.heard.length ? ["heard"] : [], D.likes.length ? ["likes"] : [], ["numbers"]);
  }

  var logo = null;
  if (D.logo) {
    var logoImg = new Image();
    logoImg.onload = function () { logo = logoImg; schedule(); };
    logoImg.src = D.logo;
  }

  function render(id, lay) {
    applyTheme(id);
    lay = lay || state.layout;
    if (photoMode()) {
      // 照片填滿整張（多的裁掉、置中）；「淡化」是整張照片蓋一層跟字相反的顏色，字比較清楚
      var k = Math.max(W / photo.width, H / photo.height), pw = photo.width * k, ph = photo.height * k;
      ctx.drawImage(photo, (W - pw) / 2, (H - ph) / 2, pw, ph);
      if (state.bg.veil) {
        ctx.fillStyle = state.bg.tone === "light" ? "rgba(0, 0, 0, " + state.bg.veil / 100 + ")" : "rgba(255, 255, 255, " + state.bg.veil / 100 + ")";
        ctx.fillRect(0, 0, W, H);
      }
    } else drawBg();
    if (FAN) drawFan();
    else if (lay === "ticket") drawTicket(id);
    else if (lay === "poster") drawPoster();
    else drawCards();
    kmOut.textContent = S.km === null ? "" : fill(T.km_note, { km: fmt(S.km) });
  }
  // 圖表版：標題、各種圖表排成格子
  function drawCards() {
    drawTitle();
    layout(imageKinds()).forEach(function (wd) {
      var b = BASE[wd.kind], k = wd.w / b[0];
      ctx.save(); ctx.translate(wd.x, wd.y); ctx.scale(k, k);
      DRAW[wd.kind](b[0], b[1]);
      ctx.restore();
    });
    text("163braces.info", W / 2, SAFE.b - 16, 28, 400, C.muted, "center");      // 三種版面最下面都只寫網址
  }
  // 標題：Logo、「XXX的163braces回顧」、年份（圖表版、雲端粉絲版共用）
  function drawTitle() {
    var x = SAFE.l, maxW = SAFE.r - SAFE.l;
    if (logo) {
      var lh = 104, lw = Math.min(lh * logo.width / logo.height, 220);
      lh = lw * logo.height / logo.width;
      ctx.drawImage(logo, x, SAFE.t + (104 - lh) / 2, lw, lh);
      x += lw + 24; maxW -= lw + 24;
    }
    var title = fill(T.title, { name: D.name });
    var size = fitFont(title, 60, 700, maxW, 30), mid = x + maxW / 2;        // 標題、年份都置中在 Logo 右邊的文字區
    var ink = C.text;
    if (C.id === "neon" && !C.clear) {       // 霓虹：標題是紫、橘、綠的漸層字
      ctx.font = font(size, 700);
      var tw = ctx.measureText(title).width, g = ctx.createLinearGradient(mid - tw / 2, 0, mid + tw / 2, 0);
      g.addColorStop(0, C.primary); g.addColorStop(0.55, C.a3); g.addColorStop(1, C.a2);
      ink = g;
    }
    text(title, mid, SAFE.t + 58, size, 700, ink, "center");
    text(YEAR, mid, SAFE.t + 112, 44, 700, C.id === "neon" ? C.a2 : C.primary, "center", C.num);
  }

  // ================================================================ 雲端粉絲版的分享圖
  // 標題、「雲端粉絲」標籤、喜歡的歌前五名、自己寫的一段話（有寫才有）；整塊上下置中
  // 換行：中文一個字一個字斷，英文單字不拆開
  function wrapLines(str, size, weight, maxW) {
    ctx.font = font(size, weight);
    var lines = [], line = "";
    (str.match(/[A-Za-z0-9'’.,!?-]+|\s+|[\s\S]/g) || []).forEach(function (tok) {
      var next = line + tok;
      // 標點不放行首：放不下也先跟著上一行（稍微超出一點沒關係）
      if (line && ctx.measureText(next).width > maxW && !/^[，。！？、；：」』）〉》…,.!?;:)]$/.test(tok)) {
        lines.push(line.trim()); line = /^\s+$/.test(tok) ? "" : tok;
      }
      else line = next;
    });
    if (line.trim()) lines.push(line.trim());
    return lines;
  }
  function drawFan() {
    drawTitle();
    var L = SAFE.l, w = SAFE.r - SAFE.l, mid = W / 2;
    var rows = D.likes.slice(0, 5), msg = state.msg;
    var msgSize = 50, lines = msg ? wrapLines(msg, msgSize, 600, w - 80) : [];
    if (lines.length > 3) { msgSize = 40; lines = wrapLines(msg, msgSize, 600, w - 80); }
    var lead = Math.round(msgSize * 1.5);
    var tagH = 64, cardH = 120 + rows.length * 100, gap = 64, msgH = msg ? 96 + lines.length * lead : 0;
    var y = AREA.t + Math.max(30, (AREA.b - AREA.t - (tagH + gap + cardH + (msg ? gap + msgH : 0))) / 2);
    // 標籤（照片模式沒有底色，直接寫字）
    ctx.font = font(32, 700);
    var tagW = ctx.measureText(T.fan_tag).width + 64;
    if (!C.clear) {
      rr(mid - tagW / 2, y, tagW, tagH, tagH / 2); ctx.fillStyle = C.primary; ctx.fill();
      text(T.fan_tag, mid, y + 44, 32, 700, C.id === "neon" ? "#0b0716" : "#ffffff", "center");
    } else text(T.fan_tag, mid, y + 44, 32, 700, C.primary, "center");
    y += tagH + gap;
    // 喜歡的歌：第一名大一點
    ctx.save(); ctx.translate(L, y);
    card(w, cardH, "");
    text(T.fan_likes, 44, 76, 38, 700, C.text);
    rows.forEach(function (t, i) {
      var ry = 120 + i * 100 + 62, size = i ? 44 : 54;
      text(String(i + 1), 74, ry, i ? 36 : 44, 700, i ? C.muted : (C.id === "neon" ? C.a2 : C.primary), "center", C.num);
      ctx.font = font(size, i ? 500 : 700);
      text(fit(t, w - 170), 130, ry, size, i ? 500 : 700, C.text);
    });
    ctx.restore();
    y += cardH + gap;
    // 自己寫的一段話：上面一個大引號
    if (msg) {
      text("\u201c", mid, y + 96, 140, 700, C.id === "neon" ? C.a2 : C.primary, "center", "Georgia, serif");
      lines.forEach(function (ln, i) { text(ln, mid, y + 96 + (i + 1) * lead - lead * 0.25, msgSize, 600, C.text, "center"); });
    }
    text("163braces.info", W / 2, SAFE.b - 16, 28, 400, C.muted, "center");      // 三種版面最下面都只寫網址
  }

  // ---- 票根版、海報版共用的小工具
  function tw(str, size, weight, fam) { ctx.font = font(size, weight, fam); return ctx.measureText(str).width; }
  // 加字距的字（一個字一個字畫）；color 是 null 就只量寬度
  function spaced(str, x, y, size, weight, color, align, sp, fam) {
    ctx.font = font(size, weight, fam);
    var chars = Array.from(String(str)), ws = chars.map(function (ch) { return ctx.measureText(ch).width; });
    var total = ws.reduce(function (a, b) { return a + b; }, 0) + sp * Math.max(0, chars.length - 1);
    if (color === null) return total;
    var cx = align === "right" ? x - total : align === "center" ? x - total / 2 : x;
    chars.forEach(function (ch, i) { text(ch, cx, y, size, weight, color, "left", fam); cx += ws[i] + sp; });
    return total;
  }
  function drawLogo(x, y, h, maxW) {        // 回傳畫了多寬
    if (!logo) return 0;
    var w = Math.min(h * logo.width / logo.height, maxW), lh = w * logo.height / logo.width;
    ctx.drawImage(logo, x, y + (h - lh) / 2, w, lh);
    return w;
  }
  function dateRange() {
    var ds = D.shows.map(function (s) { return s.d.replace(/-/g, "."); }).sort();
    return ds[0] === ds[ds.length - 1] ? ds[0] : ds[0] + " — " + ds[ds.length - 1];
  }
  function cityName(id) { return cityById[id].name; }

  // ================================================================ 票根版：一張演唱會門票
  // 上半是票（場次、縣市／類型／歌、最常聽到的 3 首），撕線下面是票根（票號、最常去的縣市、每月場次畫成條碼）
  function drawTicket(id) {
    var X0 = 90, X1 = 990, TOP = 326, MID = 1336, BOT = 1590, NOTCH = 34, L = 146, RT = 934;
    var x = X0 + (logo ? drawLogo(X0, 248, 64, 160) + 18 : 0);
    ctx.font = font(30, 700);
    text(fit(T.tk_brand, X1 - x), x, 292, 30, 700, C.muted);
    text("163braces.info", W / 2, 1642, 26, 400, C.muted, "center");
    applyTheme(id, true);          // 票本身是實心的：照片模式也用風格的顏色
    // 票的外形：圓角長方形，撕線兩端各挖一個半圓
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, H);
    ctx.moveTo(X0 + NOTCH, MID); ctx.arc(X0, MID, NOTCH, 0, Math.PI * 2);
    ctx.moveTo(X1 + NOTCH, MID); ctx.arc(X1, MID, NOTCH, 0, Math.PI * 2);
    ctx.clip("evenodd");
    ctx.shadowColor = C.dark || photoMode() ? "rgba(0, 0, 0, .45)" : "rgba(20, 40, 90, .16)"; ctx.shadowBlur = 50; ctx.shadowOffsetY = 24;
    rr(X0, TOP, X1 - X0, BOT - TOP, 40); ctx.fillStyle = C.card; ctx.fill();
    ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
    if (C.dark) { ctx.lineWidth = 2; ctx.strokeStyle = C.border; ctx.stroke(); }
    rr(X0, TOP, X1 - X0, BOT - TOP, 40); ctx.clip();
    var band = ctx.createLinearGradient(X0, 0, X1, 0);
    band.addColorStop(0, C.primary); band.addColorStop(1, C.band);
    ctx.fillStyle = band; ctx.fillRect(X0, TOP, X1 - X0, 96);
    ctx.restore();
    var onBand = C.id === "neon" ? "#0b0716" : "#ffffff";
    spaced("163BRACES LIVE", L, TOP + 60, 26, 700, onBand, "left", 5);
    spaced(YEAR, RT, TOP + 60, 26, 700, onBand, "right", 5, C.num);

    var y = TOP + 96;
    ctx.font = font(34, 600);
    text(fit(fill(T.of, { name: D.name }), RT - L), L, y + 82, 34, 600, C.muted);
    var yw = tw(YEAR + " ", 66, 700, C.num);
    text(YEAR, L, y + 164, 66, 700, C.primary, "left", C.num);
    text(T.tk_title, L + yw, y + 164, fitFont(T.tk_title, 66, 800, RT - L - yw, 36), 800, C.text);
    var nStr = fmt(S.n), ns = fitFont(nStr, 220, 700, 420, 120, C.num), nw = tw(nStr, ns, 700, C.num);
    text(nStr, L - 6, y + 398, ns, 700, C.primary, "left", C.num);
    text(T.n_shows, L + nw + 18, y + 352, 40, 700, C.text);
    text(dateRange(), L + nw + 18, y + 394, 24, 400, C.muted, "left", C.num);

    // 三（或四）格：縣市、類型、歌（有住的地方再加公里數）
    var fields = [[S.cities, T.tk_city, T.tk_u_city], [S.typeRows.length, T.tk_type, T.tk_u_type], [S.songs, T.tk_songs, T.tk_u_songs]];
    if (S.km !== null) fields.push([S.km, T.tk_km, T.tk_u_km]);
    var FT = y + 453, FB = FT + 177, cw = (RT - L) / fields.length;
    ctx.fillStyle = C.border;
    ctx.fillRect(L, FT, RT - L, 2); ctx.fillRect(L, FB, RT - L, 2);
    for (var i = 1; i < fields.length; i++) ctx.fillRect(L + cw * i, FT, 2, FB - FT);
    fields.forEach(function (f, i) {
      var fx = L + cw * i + (i ? 28 : 0), v = fmt(f[0]);
      spaced(f[1], fx, FT + 42, 20, 700, C.muted, "left", 4);
      text(v, fx, FT + 114, fitFont(v, 64, 700, cw - (i ? 40 : 12), 30, C.num), 700, C.text, "left", C.num);
      if (f[2]) text(f[2], fx, FT + 152, 24, 400, C.muted);
    });

    // 最常聽到的 3 首（沒有歌單就放喜歡的歌）
    var rows = S.heard.length ? S.heard.slice(0, 3) : D.likes.slice(0, 3).map(function (t) { return { title: t }; });
    if (rows.length) spaced(S.heard.length ? T.tk_setlist : T.tk_likes, L, FB + 46, 20, 700, C.muted, "left", 4);
    rows.forEach(function (r, i) {
      var ry = FB + 100 + i * 62, right = 0;
      text("0" + (i + 1), L, ry, 26, 700, C.primary, "left", C.num);
      if (r.n) { right = tw("×" + r.n, 28, 500, C.num) + 20; text("×" + r.n, RT, ry, 28, 500, C.muted, "right", C.num); }
      ctx.font = font(36, 600);
      text(fit(r.title, RT - L - 64 - right), L + 64, ry, 36, 600, C.text);
    });

    // 撕線
    ctx.save();
    ctx.setLineDash([12, 10]); ctx.strokeStyle = C.border; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(X0 + NOTCH + 14, MID); ctx.lineTo(X1 - NOTCH - 14, MID); ctx.stroke();
    ctx.restore();

    // 票根：票號＝年份－場次、GATE＝最常去的縣市、每月場次畫成條碼（去越多次條紋越多，沒去的月份是淡的）
    var sy = MID + 58;
    var no = spaced("NO.", L, sy, 22, 700, C.muted, "left", 4);
    var left = L + no + 14 + spaced(YEAR + "-" + ("000" + S.n).slice(-4), L + no + 14, sy, 22, 700, C.text, "left", 3, C.num);
    var right = RT - spaced(T.tk_monthly, RT, sy, 22, 700, C.muted, "right", 4);
    if (S.cityRows.length) {        // GATE 放在左右兩段中間；縣市名太長就截掉
      var gw = spaced("GATE", 0, 0, 22, 700, null, "left", 4), room = right - left - 60 - gw - 14;
      ctx.font = font(22, 700);
      var gate = fit(cityName(S.cityRows[0].id), room), cwid = spaced(gate, 0, 0, 22, 700, null, "left", 4);
      var gx = (left + right) / 2 - (gw + 14 + cwid) / 2;
      spaced("GATE", gx, sy, 22, 700, C.muted, "left", 4);
      spaced(gate, gx + gw + 14, sy, 22, 700, C.text, "left", 4);
    }
    var BT = sy + 26, BH = 100, groups = S.buckets.map(function (b) {
      var bars = [];
      for (var k = 0; k < Math.max(2, b.total * 2 + 1); k++) bars.push([3 + (k % 3) * 2, k ? 3 + (k * 7 % 4) : 0]);
      return { n: b.total, m: b.m, bars: bars, w: bars.reduce(function (sum, x) { return sum + x[0] + x[1]; }, 0) };
    });
    var natural = groups.reduce(function (sum, g) { return sum + g.w; }, 0);
    var k = Math.min(1, (RT - L - 14 * 11) / natural), gap = (RT - L - natural * k) / 11, bx0 = L;
    groups.forEach(function (g) {
      var bx = bx0;
      ctx.fillStyle = C.text; ctx.globalAlpha = g.n ? 1 : 0.22;
      g.bars.forEach(function (b) { bx += b[1] * k; ctx.fillRect(bx, BT, b[0] * k, BH); bx += b[0] * k; });
      ctx.globalAlpha = 1;
      text(String(g.m), bx0 + g.w * k / 2, BT + BH + 30, 18, 400, C.muted, "center");
      bx0 += g.w * k + gap;
    });
  }

  // ================================================================ 海報版：音樂祭的陣容海報
  // 大大的年份、場次／縣市／歌數，最常聽到的歌照次數排（越常聽字越大），最下面是去過的縣市
  var TIERS = [[1, 128, 800], [2, 80, 800], [4, 56, 700], [5, 40, 600], [8, 30, 500]];      // [幾首, 字級, 粗細]
  function packLines(items, size, weight, maxW, gapW) {     // 一個一個放，放不下就換行
    var lines = [], cur = null;
    items.forEach(function (it) {
      var w = Math.min(maxW, tw(it, size, weight));
      if (cur && cur.w + gapW + w <= maxW) { cur.items.push([it, w]); cur.w += gapW + w; }
      else { cur = { items: [[it, w]], w: w, size: size, weight: weight }; lines.push(cur); }
    });
    return lines;
  }
  function drawLines(lines, y, lead, first) {
    lines.forEach(function (ln) {
      var sep = tw(" · ", ln.size, ln.weight), x = W / 2 - ln.w / 2;
      y += ln.size * lead;
      ln.items.forEach(function (it, i) {
        if (i) {
          ctx.globalAlpha = 0.7; text("·", x + sep / 2, y, ln.size, ln.weight, C.primary, "center"); ctx.globalAlpha = 1;
          x += sep;
        }
        ctx.font = font(ln.size, ln.weight);
        text(fit(it[0], it[1]), x, y, ln.size, ln.weight, first && ln.first ? C.primary : C.text);
        x += it[1];
      });
    });
    return y;
  }
  function posterHeading(label, y) {
    var w = spaced(label, W / 2, y, 24, 700, C.muted, "center", 7);
    ctx.fillStyle = C.border;
    ctx.fillRect(70, y - 9, W / 2 - w / 2 - 88, 3);
    ctx.fillRect(W / 2 + w / 2 + 18, y - 9, 1010 - (W / 2 + w / 2 + 18), 3);
  }
  function drawPoster() {
    var CX = W / 2, L = 70, R = 1010, MW = R - L;
    var pre = fill(T.ps_presents, { name: D.name }), ps = 28;
    while (ps > 18 && spaced(pre, 0, 0, ps, 700, null, "left", ps * 0.3) > MW) ps -= 2;
    spaced(pre, CX, 262, ps, 700, C.muted, "center", ps * 0.3);
    var yg = ctx.createLinearGradient(0, 315, 0, 495);
    yg.addColorStop(0, C.primary); yg.addColorStop(1, C.light);
    text(YEAR, CX, 496, 250, 700, yg, "center", C.num);
    spaced(T.ps_title, CX, 566, fitFont(T.ps_title, 52, 800, MW, 30), 800, C.text, "center", 3);

    // 膠囊：場、縣市、首歌
    var segs = [[S.n, T.ps_shows], [S.cities, T.ps_cities], [S.songs, T.ps_songs]].map(function (sg) {
      var nw = tw(fmt(sg[0]), 38, 700, C.num), uw = tw(sg[1], 30, 700);
      return { n: fmt(sg[0]), u: sg[1], nw: nw, w: 34 + nw + 8 + uw + 34 };
    });
    var total = segs.reduce(function (a, b) { return a + b.w; }, 0), px = CX - total / 2, PT = 598, PH = 62;
    ctx.lineWidth = 3; ctx.strokeStyle = C.text;
    rr(px, PT, total, PH, PH / 2); ctx.stroke();
    segs.forEach(function (sg, i) {
      if (i) { ctx.fillStyle = C.text; ctx.fillRect(px - 1.5, PT, 3, PH); }
      text(sg.n, px + 34, PT + 44, 38, 700, C.primary, "left", C.num);
      text(sg.u, px + 34 + sg.nw + 8, PT + 43, 30, 700, C.text);
      px += sg.w;
    });

    // 陣容：最常聽到的歌（沒有歌單就放喜歡的歌），下面是去過的縣市；放不下就從最小的那排開始少放
    var songs = S.heard.length ? S.heard.map(function (h) { return h.title; }) : D.likes.slice();
    var cities = S.cityRows.map(function (c) { return cityName(c.id); });
    var cityLines = packLines(cities, 30, 600, MW, tw(" · ", 30, 600));
    var FOOT = 1576, cityH = cities.length ? cityLines.length * 45 + 70 : 0, bottom = FOOT - 70 - cityH;
    var y = 700, count = 0, lines;
    TIERS.forEach(function (t) { count += t[0]; });
    count = Math.min(count, songs.length);
    function build(n) {
      var out = [], at = 0;
      TIERS.forEach(function (t, ti) {
        var part = songs.slice(at, Math.min(n, at + t[0]));
        at += t[0];
        if (!part.length) return;
        packLines(part, t[1], t[2], MW, tw(" · ", t[1], t[2])).forEach(function (ln) { ln.first = ti === 0; out.push(ln); });
      });
      return out;
    }
    function height(ls) { return ls.reduce(function (a, ln) { return a + ln.size * 1.25; }, 0); }
    for (lines = build(count); count > 1 && y + 70 + height(lines) > bottom; lines = build(--count)) { /* 少放一首再試 */ }
    // 歌少、縣市少的時候下面會空一塊：把多的空間分一些到兩段之間
    var extra = Math.max(0, bottom - (y + (songs.length ? 70 + height(lines) : 0))), pad = Math.min(90, extra / 3);
    y += pad;
    if (songs.length) {
      posterHeading(S.heard.length ? T.ps_heard : T.likes, y + 10);
      y = drawLines(lines, y + 40, 1.25, true) + 30 + pad;
    }
    if (cities.length) {
      posterHeading(T.ps_places, y + 22);
      drawLines(cityLines, y + 30, 1.5, false);
    }
    // 最下面：Logo、日期、網址
    var foot = dateRange(), dw = tw(foot, 26, 700, C.num), site = "163braces.info", sw = tw(site, 26, 400);
    var lw = logo ? Math.min(56 * logo.width / logo.height, 140) : 0, fw = (lw ? lw + 18 : 0) + dw + 24 + sw, fx = CX - fw / 2;
    if (lw) { drawLogo(fx, FOOT - 46, 56, 140); fx += lw + 18; }
    text(foot, fx, FOOT - 8, 26, 700, C.text, "left", C.num);
    text(site, fx + dw + 24, FOOT - 8, 26, 400, C.muted);
  }
  // 風格的縮圖：每種風格各畫一次整張，縮小貼到按鈕裡；最後畫回目前選的。改了設定之後稍等一下才重畫（比較省）
  var thumbTimer = 0;
  function drawThumbs() {
    clearTimeout(thumbTimer);
    thumbTimer = setTimeout(function () {
      themeBox.querySelectorAll("canvas").forEach(function (tc) {
        render(tc.dataset.theme);
        tc.getContext("2d").drawImage(canvas, 0, 0, tc.width, tc.height);
      });
      if (!FAN) layoutBox.querySelectorAll("canvas").forEach(function (tc) {
        render(null, tc.dataset.layout);
        tc.getContext("2d").drawImage(canvas, 0, 0, tc.width, tc.height);
      });
      render();
    }, 250);
  }
  // 背景：網站版是主色淡到灰白的漸層；其他風格是底色。裝飾只畫在上下會被 IG 蓋住的地方（圓環），或整張淡淡的光暈（霓虹）
  function drawBg() {
    if (C.id === "site") {
      var bg = ctx.createLinearGradient(0, 0, 0, H);
      bg.addColorStop(0, C.bg1); bg.addColorStop(0.6, C.bg); bg.addColorStop(1, C.bg);
      ctx.fillStyle = bg;
    } else if (C.id === "neon") {
      var rg = ctx.createRadialGradient(W / 2, 0, 0, W / 2, 0, H * 0.75);
      rg.addColorStop(0, C.th.bg2); rg.addColorStop(1, C.bg);
      ctx.fillStyle = rg;
    } else ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    if (C.th.deco === "orbs") {
      [[180, 420, 620, C.primary, 0.42], [960, 1050, 560, C.a3, 0.3], [260, 1800, 560, C.a2, 0.26]].forEach(function (o) {
        var g = ctx.createRadialGradient(o[0], o[1], 0, o[0], o[1], o[2]), c = rgbOf(o[3]);
        g.addColorStop(0, rgba(c, o[4])); g.addColorStop(1, rgba(c, 0));
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      });
    } else {
      ctx.strokeStyle = C.primary;
      ctx.globalAlpha = C.dark ? 0.9 : 0.75; ctx.lineWidth = 18;
      ctx.beginPath(); ctx.arc(W + 30, -30, 210, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 0.35; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(W + 30, -30, 160, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(-40, H + 40, 230, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  var pending = false;
  function schedule() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () { pending = false; render(); drawThumbs(); if (story.open) story.retheme(); });
  }

  // 存圖：手機用分享選單（可以直接「儲存影像」到相簿）；電腦選資料夾；都不支援就照瀏覽器的下載設定
  var fileName = T.file + "-" + YEAR + ".jpg";
  function saveImage(done) {
    render();
    canvas.toBlob(function (blob) {
      function plain() {
        var a = document.createElement("a"), url = URL.createObjectURL(blob);
        a.href = url; a.download = fileName;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      }
      function finish(p) { (p || Promise.resolve()).then(done, done); }
      var file = window.File && new File([blob], fileName, { type: "image/jpeg" });
      var touch = window.matchMedia && matchMedia("(pointer: coarse)").matches;
      if (touch && file && navigator.canShare && navigator.canShare({ files: [file] })) {
        return finish(navigator.share({ files: [file] }).catch(function (e) { if (e.name !== "AbortError") plain(); }));
      }
      if (window.showSaveFilePicker) {
        return finish(window.showSaveFilePicker({ suggestedName: fileName, types: [{ description: "JPEG", accept: { "image/jpeg": [".jpg"] } }] })
          .then(function (h) { return h.createWritable().then(function (w) { return w.write(blob).then(function () { return w.close(); }); }); })
          .catch(function (e) { if (e.name !== "AbortError") plain(); }));
      }
      plain(); finish();
    }, "image/jpeg", 0.92);
  }

  // ================================================================ 頁面上的設定
  var bgBox = document.getElementById("recap-bg"), swatches = document.getElementById("recap-swatches");
  var photoIn = document.getElementById("recap-photo"), photoOpts = document.getElementById("recap-photo-opts");
  var photoNote = document.getElementById("recap-photo-note"), veilIn = document.getElementById("recap-veil");
  var kmOut = document.getElementById("recap-km"), names = T.color_names.split(",");
  var themeBox = document.getElementById("recap-themes"), colorBox = document.getElementById("recap-color-box");
  var layoutBox = document.getElementById("recap-layouts");
  layoutBox.innerHTML = LAYOUTS.map(function (id) {
    return '<button type="button" class="recap-theme" role="radio" data-layout="' + id + '"><canvas width="135" height="240" data-layout="' + id +
      '"></canvas><span>' + esc(T["layout_" + id]) + "</span></button>";
  }).join("");
  layoutBox.addEventListener("click", function (e) {
    var b = e.target.closest(".recap-theme");
    if (b) { state.layout = b.dataset.layout; bgChanged(); }
  });
  themeBox.innerHTML = THEME_IDS.map(function (id) {
    return '<button type="button" class="recap-theme" role="radio" data-theme="' + id + '"><canvas width="135" height="240" data-theme="' + id +
      '"></canvas><span>' + esc(T["theme_" + id]) + "</span></button>";
  }).join("");
  themeBox.addEventListener("click", function (e) {
    var b = e.target.closest(".recap-theme");
    if (b) { state.theme = b.dataset.theme; bgChanged(); }
  });
  swatches.innerHTML = COLORS.map(function (c, i) {
    return '<button type="button" class="recap-swatch" role="radio" data-color="' + c + '" style="background:' + c + '" aria-label="' + esc(names[i] || c) + '"></button>';
  }).join("");
  function syncBg() {
    bgBox.querySelectorAll('input[name="recap-bg"]').forEach(function (r) { r.checked = r.value === state.bg.mode; });
    bgBox.querySelectorAll('input[name="recap-tone"]').forEach(function (r) { r.checked = r.value === state.bg.tone; });
    swatches.querySelectorAll(".recap-swatch").forEach(function (b) {
      b.setAttribute("aria-checked", b.dataset.color === state.bg.color ? "true" : "false");
    });
    veilIn.value = state.bg.veil;
    themeBox.querySelectorAll(".recap-theme").forEach(function (b) {
      b.setAttribute("aria-checked", b.dataset.theme === state.theme ? "true" : "false");
    });
    layoutBox.querySelectorAll(".recap-theme").forEach(function (b) {
      b.setAttribute("aria-checked", b.dataset.layout === state.layout ? "true" : "false");
    });
    colorBox.hidden = state.theme !== "site";
    photoOpts.hidden = state.bg.mode !== "photo";
    photoNote.textContent = state.bg.mode === "photo" && !photo ? T.photo_need : "";
  }
  function bgChanged() { save(); syncBg(); schedule(); }
  bgBox.addEventListener("change", function (e) {
    var t = e.target;
    if (t.name === "recap-bg") state.bg.mode = t.value;
    else if (t.name === "recap-tone") state.bg.tone = t.value;
    else return;
    bgChanged();
  });
  veilIn.addEventListener("input", function () { state.bg.veil = +veilIn.value; bgChanged(); });
  swatches.addEventListener("click", function (e) {
    var b = e.target.closest(".recap-swatch");
    if (b) { state.bg.color = b.dataset.color; bgChanged(); }
  });
  // 選照片：在瀏覽器裡讀進來、縮到最長邊 2400，看整體亮暗自動選白字或黑字。不會上傳
  photoIn.addEventListener("change", function () {
    var file = photoIn.files[0];
    if (!file) return;
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () {
      var k = Math.min(1, 2400 / Math.max(img.naturalWidth, img.naturalHeight));
      var c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      var t = document.createElement("canvas"); t.width = t.height = 24;
      var tc = t.getContext("2d"); tc.drawImage(c, 0, 0, 24, 24);
      var px = tc.getImageData(0, 0, 24, 24).data, sum = 0;
      for (var i = 0; i < px.length; i += 4) sum += luma([px[i], px[i + 1], px[i + 2]]);
      photo = c;
      photoUrl = c.toDataURL("image/jpeg", 0.85);
      state.bg.mode = "photo";
      state.bg.tone = sum / (px.length / 4) < 0.55 ? "light" : "dark";
      bgChanged();
    };
    img.onerror = function () { URL.revokeObjectURL(url); photoNote.textContent = T.photo_bad; };
    img.src = url;
  });
  syncBg();

  // 上方的提醒：還沒取暱稱、還沒填住的地方。住的地方的清單是另外載入的，一開始先看帳號或這台裝置有沒有記過，免得閃一下
  var todo = document.getElementById("recap-todo"), todoHome = todo.querySelector('[data-todo="home"]'), hadHome = !!D.home_saved;
  try { hadHome = hadHome || !!localStorage.getItem("recap-home"); } catch (e) { /* 讀不到就當沒有 */ }
  function syncTodo() {
    todoHome.hidden = FAN || (todoHome.dataset.seen ? !!state.home : hadHome);     // 雲端粉絲版用不到住的地方；選單還沒還原之前，先照「有沒有記過」
    if (todoMsg) todoMsg.hidden = !!state.msg;                                     // 雲端粉絲版：還沒寫「想說的話」
    todo.hidden = !todo.querySelector("li:not([hidden])");
  }
  var todoMsg = todo.querySelector('[data-todo="msg"]');
  if (todoMsg) document.getElementById("recap-todo-msg").addEventListener("click", function (e) {
    e.preventDefault();
    var box = document.getElementById("recap-msg-in");
    box.closest(".card").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    box.focus({ preventScroll: true });
  });
  document.getElementById("recap-todo-home").addEventListener("click", function (e) {
    e.preventDefault();
    var county = document.getElementById("recap-county");
    county.closest(".card").scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "center" });
    county.focus({ preventScroll: true });
  });
  syncTodo();

  // 住的行政區（清單另外載入，記在這台裝置；跟「我的足跡」共用）
  HomeRoute.picker({
    county: document.getElementById("recap-county"), town: document.getElementById("recap-town"), custom: document.getElementById("recap-custom"), resolve: "/api/me/maplink",
    url: D.districts, lang: D.lang, saved: D.home_saved, remember: document.getElementById("recap-remember"),
    onChange: function (ll) { setHome(ll); todoHome.dataset.seen = "1"; syncTodo(); schedule(); }
  });

  var downloadBtn = document.getElementById("recap-download");
  downloadBtn.addEventListener("click", function () {
    downloadBtn.disabled = true;
    saveImage(function () { downloadBtn.disabled = false; });
  });

  // ================================================================ 回顧（限動）
  var DUR = [4.5, 6.5, 6.5, 7, 7, 6];        // 每頁停幾秒；最後一頁進度條填滿後停住，不自動關掉（雲端粉絲版另外算，見 fanSlides）
  var LAST = DUR.length - 1, TAP_ZONE = 0.32, HOLD_MS = 180, SWIPE_PX = 45;
  var playBtn = document.getElementById("recap-play");

  var story = (function () {
    var root, cardEl, stage, bars, pausedEl, idx = 0, elapsed = 0, holding = false, saving = false, raf = 0, last = 0;
    var gesture = null, shotUrl = "", prevOverflow = "";
    var api = { open: false, retheme: retheme };

    function build() {
      root = document.createElement("div");
      root.className = "rs-root";
      root.hidden = true;
      root.setAttribute("role", "dialog");
      root.setAttribute("aria-modal", "true");
      root.setAttribute("aria-label", T.dialog);
      root.innerHTML = '<div class="rs-backdrop"></div><div class="rs-card" tabindex="-1"><div class="rs-photo"></div>' +
        '<div class="rs-progress">' + DUR.map(function () { return "<span><i></i></span>"; }).join("") + "</div>" +
        '<div class="rs-top"><span class="rs-topbrand">163braces · ' + YEAR + '</span><span class="rs-paused" hidden>' + esc(T.paused) + "</span>" +
        '<button type="button" class="rs-x" aria-label="' + esc(T.close) + '">×</button></div><div class="rs-stage" aria-live="polite"></div></div>';
      document.body.appendChild(root);
      cardEl = root.querySelector(".rs-card");
      stage = root.querySelector(".rs-stage");
      bars = [].slice.call(root.querySelectorAll(".rs-progress i"));
      pausedEl = root.querySelector(".rs-paused");
      root.querySelector(".rs-backdrop").addEventListener("click", close);
      root.querySelector(".rs-x").addEventListener("click", close);
      cardEl.addEventListener("pointerdown", down);
      cardEl.addEventListener("pointerup", function (e) { up(e, false); });
      cardEl.addEventListener("pointercancel", function (e) { up(e, true); });
      cardEl.addEventListener("contextmenu", function (e) { if (!e.target.closest(".rs-shot")) e.preventDefault(); });
      stage.addEventListener("click", function (e) {
        var b = e.target.closest("[data-act]");
        if (!b) return;
        if (b.dataset.act === "next") go(1);
        else if (b.dataset.act === "replay") { quotePick++; show(0, -1); }       // 重新播放換下一句
        else if (b.dataset.act === "save") {
          b.disabled = true; b.textContent = T.making; saving = true;
          saveImage(function () { b.disabled = false; b.textContent = T.save; saving = false; });
        }
      });
    }

    // 風格、主色、背景跟著頁面上的設定（CSS 變數；各風格的裝飾在 site.css 的 [data-theme]）
    function retheme() {
      if (!cardEl) return;
      applyTheme();
      var photoOn = photoMode(), st = cardEl.style, light = state.bg.tone === "light";
      var bg = C.id === "site" ? "linear-gradient(180deg, " + C.bg1 + " 0%, " + C.bg + " 60%)"
             : C.id === "neon" ? "radial-gradient(120% 70% at 50% 0%, " + C.th.bg2 + ", " + C.bg + " 60%)" : C.bg;
      var vars = { "--rs-bg": photoOn ? "#111418" : bg, "--rs-a": C.primary, "--rs-a2": C.a2, "--rs-a3": C.a3, "--rs-ink": C.text,
                   "--rs-dim": C.muted, "--rs-block": C.block, "--rs-line": C.border, "--rs-track": C.track, "--rs-land": C.land,
                   "--rs-land-line": C.landLine, "--rs-ring": C.ring, "--rs-halo": C.halo, "--rs-shadow": C.shadow || "transparent",
                   "--rs-num": C.num };
      applyTheme(null, true);       // 封面的票是實心的：照片模式也用風格本身的顏色
      vars["--rs-light"] = C.light; vars["--rs-band"] = C.band;
      vars["--rs-tk-card"] = C.card; vars["--rs-tk-ink"] = C.text; vars["--rs-tk-dim"] = C.muted; vars["--rs-tk-line"] = C.border;
      vars["--rs-tk-on"] = C.id === "neon" ? "#0b0716" : "#ffffff";
      applyTheme();
      Object.keys(vars).forEach(function (k) { st.setProperty(k, vars[k]); });
      cardEl.dataset.theme = C.id;
      cardEl.dataset.layout = state.layout;
      cardEl.classList.toggle("is-photo", photoOn);
      cardEl.classList.toggle("is-dark", photoOn ? light : C.dark);
      var ph = root.querySelector(".rs-photo");
      ph.style.backgroundImage = photoOn ? "url(" + photoUrl + ")" : "";
      ph.style.setProperty("--rs-veil", photoOn && state.bg.veil ? (light ? "rgba(0,0,0," : "rgba(255,255,255,") + state.bg.veil / 100 + ")" : "transparent");
    }

    function open() {
      quotePick = Math.floor(Math.random() * 1000);
      if (FAN) fanSlides();
      if (!root) build();
      else if (FAN) {          // 頁數可能變了（寫了或刪了那段話）：進度條重做
        root.querySelector(".rs-progress").innerHTML = DUR.map(function () { return "<span><i></i></span>"; }).join("");
        bars = [].slice.call(root.querySelectorAll(".rs-progress i"));
      }
      retheme();
      root.hidden = false;
      api.open = true;
      prevOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      document.addEventListener("keydown", key);
      show(0, 1);
      cardEl.focus({ preventScroll: true });
      last = performance.now();
      raf = requestAnimationFrame(tick);
    }
    function close() {
      if (!api.open) return;
      api.open = false;
      root.hidden = true;
      cancelAnimationFrame(raf);
      document.body.style.overflow = prevOverflow;
      document.removeEventListener("keydown", key);
      stage.innerHTML = "";
      if (shotUrl) { URL.revokeObjectURL(shotUrl); shotUrl = ""; }
      playBtn.focus();
    }

    function show(n, dir) {
      applyTheme();
      idx = Math.max(0, Math.min(LAST, n));
      elapsed = 0;
      var el = document.createElement("div");
      // 樣式照頁號（rs-slide-0 封面、rs-slide-5 分享圖）；雲端粉絲版中間兩頁是 rs-slide-fan1、fan2
      var cls = FAN ? (idx === LAST ? 5 : idx ? "fan" + idx : 0) : idx;
      el.className = "rs-slide rs-slide-" + cls + (dir < 0 ? " rs-from-left" : " rs-from-right");
      el.innerHTML = SLIDES[idx]();
      stage.innerHTML = "";
      stage.appendChild(el);
      if (idx === LAST) shot(el);
      // 下一格畫面才加 rs-on，CSS 的轉場（長條、圓環、路線、淡入）才會從頭播
      requestAnimationFrame(function () { requestAnimationFrame(function () {
        el.classList.add("rs-on");
        countUps(el);
      }); });
    }
    function go(step) {
      if (step < 0 && idx === 0) { elapsed = 0; return; }      // 第一頁再按上一頁＝重播本頁
      if (step > 0 && idx === LAST) return;
      show(idx + step, step);
    }
    function paused() { return holding || saving || document.hidden; }
    function tick(now) {
      if (!api.open) return;
      var dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (!paused()) elapsed += dt;
      var p = Math.min(1, elapsed / DUR[idx]);
      bars.forEach(function (b, i) { b.style.transform = "scaleX(" + (i < idx ? 1 : i === idx ? p : 0) + ")"; });
      pausedEl.hidden = !holding;
      if (p >= 1 && idx < LAST && !paused()) go(1);
      raf = requestAnimationFrame(tick);
    }
    function key(e) {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight" || e.key === "ArrowDown") go(1);
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") go(-1);
      else if (e.key === " " && !e.target.closest("button")) { e.preventDefault(); holding = !holding; }
    }
    // 手勢：點左邊 32% 上一頁、其他地方下一頁；按住暫停；左右或上下滑動換頁
    function down(e) {
      if (e.button > 0 || e.target.closest("button, a, .rs-shot")) return;
      var g = { x: e.clientX, y: e.clientY, held: false };
      g.timer = setTimeout(function () { g.held = true; holding = true; }, HOLD_MS);
      gesture = g;
    }
    function up(e, cancelled) {
      var g = gesture;
      if (!g) return;
      clearTimeout(g.timer);
      gesture = null;
      if (g.held) holding = false;
      if (cancelled) return;
      var dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) return go(dx < 0 ? 1 : -1);
      if (Math.abs(dy) > SWIPE_PX * 1.3) return go(dy < 0 ? 1 : -1);
      if (g.held || Math.abs(dx) > 10 || Math.abs(dy) > 10) return;
      var r = cardEl.getBoundingClientRect();
      go((e.clientX - r.left) / r.width < TAP_ZONE ? -1 : 1);
    }
    // 總結頁：放分享圖本身（看到的就是存下來的）
    function shot(el) {
      render();
      canvas.toBlob(function (blob) {
        if (shotUrl) URL.revokeObjectURL(shotUrl);
        shotUrl = URL.createObjectURL(blob);
        el.querySelectorAll(".rs-shot, .rs-shot-bg").forEach(function (img) { img.src = shotUrl; });
      }, "image/jpeg", 0.92);
    }
    function countUps(el) {
      el.querySelectorAll("[data-count]").forEach(function (node) {
        var target = +node.dataset.count, t0 = null, ms = +node.dataset.ms || 1500;
        if (reduceMotion) { node.textContent = fmt(target); return; }
        (function step(t) {
          if (t0 === null) t0 = t;
          var p = Math.min(1, (t - t0) / ms);
          node.textContent = fmt(Math.round(target * (1 - Math.pow(1 - p, 3))));
          if (p < 1 && el.isConnected) requestAnimationFrame(step);
        })(performance.now());
      });
    }

    api.show = open;
    return api;
  })();
  playBtn.addEventListener("click", story.show);
  // 頁首「▶ 回顧」按鈕：已經在回顧頁就直接播，不用重新載入
  var headBtn = document.querySelector(".recap-head");
  if (headBtn) headBtn.addEventListener("click", function (e) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    story.show();
  });

  // ------------------------------------------------------------ 各頁內容（HTML；動畫在 site.css 的 .rs-on）
  function d(s) { return ' style="--d:' + s + 's"'; }
  // 總覽頁最下面的一句話：每個場次區間有三句，每次播放隨機挑一句（同一次播放裡翻來翻去不會變）
  var quotePick = 0;
  function comment(n) {
    var lines = (n >= 20 ? T.c20 : n >= 10 ? T.c10 : n >= 5 ? T.c5 : T.c1).split("\n");
    return lines[quotePick % lines.length];
  }
  function legend(rows, total) {
    return '<ul class="rs-legend">' + legendRows(rows).map(function (r) {
      return '<li><i style="background:' + r.color + '"></i><span>' + esc(r.name) + "</span><b>" + r.n +
        (total ? '<small> · ' + Math.round(r.n / total * 100) + "%</small>" : "") + "</b></li>";
    }).join("") + "</ul>";
  }
  function donut(rows, total, delay) {
    var acc = 0;
    return '<svg class="rs-donut" viewBox="0 0 100 100" role="img" aria-label="' + esc(rows.map(function (r) { return r.name + " " + r.n; }).join("、")) + '">' +
      '<circle cx="50" cy="50" r="38" class="rs-donut-track"/>' +
      rows.map(function (r, i) {
        var len = r.n / total * 100, off = acc; acc += len;
        return '<circle cx="50" cy="50" r="38" pathLength="100" class="rs-seg" stroke="' + r.color + '" stroke-dashoffset="' + (-off) +
          '" style="--dash:' + Math.max(0, len - 0.6) + " " + (100 - len + 0.6) + ";--d:" + (delay + i * 0.12) + 's"/>';
      }).join("") +
      '<text x="50" y="52" class="rs-donut-n">' + total + '</text><text x="50" y="65" class="rs-donut-u">' + esc(T.shows) + "</text></svg>";
  }
  function monthBars(delay) {
    var max = Math.max.apply(null, S.buckets.map(function (b) { return b.total; }).concat([1]));
    return '<div class="rs-mbars">' + S.buckets.map(function (b, i) {
      return '<div class="rs-mcol"><span class="rs-mnum">' + (b.total || "") + '</span><div class="rs-mstack rs-grow" style="height:' +
        (b.total / max * 100) + "%;--d:" + (delay + i * 0.05) + 's">' +
        D.types.map(function (t) { return b.byType[t.id] ? '<i style="flex-grow:' + b.byType[t.id] + ";background:" + typeColor(t.id) + '"></i>' : ""; }).join("") +
        '</div><span class="rs-mlabel">' + b.m + "</span></div>";
    }).join("") + "</div>" +
      '<ul class="rs-legend rs-legend-row">' + typeRows().map(function (t) { return '<li><i style="background:' + t.color + '"></i><span>' + esc(t.name) + "</span></li>"; }).join("") + "</ul>";
  }
  function mapSvg() {
    var M = D.map, home = state.home && PLACE.home(state.home), out = [];
    out.push('<svg class="rs-map" viewBox="0 0 ' + M.width + " " + M.height + '" role="img" aria-label="' +
      esc(S.cityRows.map(function (c) { return c.name + " " + c.n; }).join("、")) + '">');
    [M.mainland].concat(M.islands).forEach(function (p) { out.push('<path d="' + p + '" class="rs-land"/>'); });
    function inset(node) {
      return '<rect x="' + node.inset[0] + '" y="' + node.inset[1] + '" width="' + node.inset[2] + '" height="' + node.inset[3] + '" rx="8" class="rs-inset"/>';
    }
    S.cityRows.forEach(function (c) {
      var node = NODES[c.id];
      if (node.inset) out.push(inset(node) + '<text x="' + node.x + '" y="' + (node.inset[1] + 12) + '" class="rs-mlbl rs-mid">' + esc(cityLabel(c)) + "</text>");
    });
    if (home) {             // 路線：每一天從家出發、照順序到場地、再回家
      var i = 0;
      S.route.trips.forEach(function (day) {
        var stops = day.map(function (s) { return PLACE.stop(s, S.route.where(s)); });
        HomeRoute.legs(home, stops).forEach(function (l) {
          out.push('<path d="M' + l.a.x + " " + l.a.y + "Q" + l.c.x + " " + l.c.y + " " + l.b.x + " " + l.b.y + '" pathLength="1" class="rs-leg' +
            (l.a.far || l.b.far ? " rs-far" : "") + '"' + d(0.4 + Math.min(i++, 40) * 0.04) + "/>");
        });
      });
      if (home.abroad) out.push(inset(home));
    }
    // 跟「我的足跡」的移動路線一樣的小點（r 3）：有住的地方是每個場地一個點、家 r 5.5；
    // 沒有住的地方是每個去過的縣市一個點。縣市名寫在旁邊，場次看下面的清單
    var k = 0;
    if (home) {
      S.route.trips.forEach(function (day) {
        day.forEach(function (s) {
          var p = PLACE.stop(s, S.route.where(s));
          out.push('<circle cx="' + p.x + '" cy="' + p.y + '" r="3" class="rs-stop rs-pop"' + d(0.3 + Math.min(k++, 30) * 0.03) + "/>");
        });
      });
    }
    S.cityRows.forEach(function (c, i) {
      var node = NODES[c.id], r = 3;
      if (!home) out.push('<circle cx="' + node.x + '" cy="' + node.y + '" r="3" class="rs-stop rs-pop"' + d(0.3 + i * 0.08) + "/>");
      if (node.inset) return;
      out.push('<text x="' + (node.left ? node.x - r - 3 : node.x + r + 3) + '" y="' + (node.y + 4) + '" class="rs-mlbl' + (node.left ? " rs-end" : "") + '">' +
        esc(cityLabel(c)) + "</text>");
    });
    if (home) {
      out.push('<circle cx="' + home.x + '" cy="' + home.y + '" r="5.5" class="rs-home"/>');
      out.push(home.abroad ? '<text x="' + home.x + '" y="' + (home.inset[1] + 12) + '" class="rs-mlbl rs-mid rs-home-lbl">' + esc(T.home) + "</text>"
                           : '<text x="' + (home.x + 8) + '" y="' + (home.y + 4) + '" class="rs-mlbl rs-home-lbl">' + esc(T.home) + "</text>");
    }
    out.push("</svg>");
    return out.join("");
  }
  function rank(rows, max) {
    return '<ol class="rs-rank">' + rows.map(function (s, i) {
      return '<li class="rs-in"' + d(0.25 + i * 0.08) + '><span class="rs-no">' + (i + 1) + '</span><div><div class="rs-rank-line"><strong>' + esc(s.title) +
        "</strong><em>" + esc(times(s.n)) + '</em></div><div class="rs-bar"><i class="rs-grow-x" style="width:' + (s.n / max * 100) + "%;--d:" + (0.4 + i * 0.08) + 's"></i></div></div></li>';
    }).join("") + "</ol>";
  }
  function list(rows) {
    return '<ol class="rs-list">' + rows.map(function (t, i) { return '<li><span class="rs-no">' + (i + 1) + "</span><span>" + esc(t) + "</span></li>"; }).join("") + "</ol>";
  }

  // 封面的裝飾：霓虹的光暈每個版面都有；圓環只有圖表版（票根、海報的字比較多，圓環會壓到）
  function deco() {
    return C.th.deco === "orbs" ? '<div class="rs-orb rs-orb-a"></div><div class="rs-orb rs-orb-b"></div><div class="rs-orb rs-orb-c"></div>' : "";
  }
  function coverFoot() {
    return '<div class="rs-cover-foot rs-in"' + d(0.9) + '><button type="button" class="rs-cta" data-act="next">' + esc(T.start) + "</button>" +
      '<span class="rs-hint">' + esc(T.hint) + "</span></div>";
  }
  // 票根版的封面：一張票從下面浮上來
  function coverTicket() {
    return deco() + '<div class="rs-tk rs-pop-in"' + d(0.1) + '><div class="rs-tk-band"><span>163BRACES LIVE</span><span>' + YEAR + "</span></div>" +
      '<div class="rs-tk-main">' + (D.logo ? '<img class="rs-tk-logo" src="' + esc(D.logo) + '" alt="">' : "") +
      '<p class="rs-tk-of rs-in"' + d(0.35) + ">" + esc(fill(T.of, { name: D.name })) + "</p>" +
      '<h1 class="rs-tk-brand rs-in"' + d(0.45) + ">" + T.brand + "</h1>" +
      '<p class="rs-year rs-pop-in"' + d(0.6) + ">" + YEAR + "</p></div>" +
      '<div class="rs-tk-stub"><span>NO. <b>' + YEAR + "-" + ("000" + S.n).slice(-4) + "</b></span><span>" +
      (S.cityRows.length ? "GATE <b>" + esc(cityName(S.cityRows[0].id)) + "</b>" : "") + "</span></div></div>" + coverFoot();
  }
  // 海報版的封面：PRESENTS、大大的年份、最常聽到的三首先預告
  function coverPoster() {
    var top3 = S.heard.slice(0, 3).map(function (h) { return h.title; });
    return deco() + (D.logo ? '<img class="rs-logo rs-in" src="' + esc(D.logo) + '" alt=""' + d(0) + ">" : "") +
      '<div class="rs-ps"><p class="rs-ps-pre rs-in"' + d(0.15) + ">" + esc(fill(T.ps_presents, { name: D.name })) + "</p>" +
      '<p class="rs-ps-year rs-pop-in"' + d(0.3) + ">" + YEAR + "</p>" +
      '<p class="rs-ps-title rs-in"' + d(0.5) + ">" + esc(T.ps_title) + "</p>" +
      (top3.length ? '<p class="rs-ps-top rs-in"' + d(0.7) + "><b>" + esc(top3[0]) + "</b>" +
        (top3.length > 1 ? "<span>" + top3.slice(1).map(esc).join("<i>·</i>") + "</span>" : "") + "</p>" : "") +
      "</div>" + coverFoot();
  }

  var SLIDES = [
    function cover() {
      if (state.layout === "ticket") return coverTicket();
      if (state.layout === "poster") return coverPoster();
      return (C.th.deco === "orbs" ? '<div class="rs-orb rs-orb-a"></div><div class="rs-orb rs-orb-b"></div><div class="rs-orb rs-orb-c"></div>'
                                   : '<div class="rs-ring"></div><div class="rs-ring rs-ring-2"></div>') +
        (D.logo ? '<img class="rs-logo rs-in" src="' + esc(D.logo) + '" alt=""' + d(0) + ">" : "") +
        '<div class="rs-cover-body"><p class="rs-label rs-in"' + d(0.15) + ">" + esc(fill(T.of, { name: D.name })) + "</p>" +
        '<h1 class="rs-brand rs-in"' + d(0.3) + ">" + T.brand + "</h1>" +
        '<p class="rs-year rs-pop-in"' + d(0.5) + ">" + YEAR + "</p>" +
        (FAN ? '<p class="rs-fan-tag rs-in"' + d(0.7) + ">" + esc(T.fan_tag) + "</p>" : "") + "</div>" +
        '<div class="rs-cover-foot rs-in"' + d(0.9) + '><button type="button" class="rs-cta" data-act="next">' + esc(T.start) + "</button>" +
        '<span class="rs-hint">' + esc(T.hint) + "</span></div>";
    },
    function overview() {
      var km = S.km === null ? '<b>—</b>' : '<b data-count="' + S.km + '" data-ms="1900">0</b>';
      return '<div class="rs-glow"></div><p class="rs-label">' + esc(fill(T.went, { year: YEAR })) + "</p>" +
        '<div class="rs-mega"><span class="rs-mega-num" data-count="' + S.n + '">0</span><span class="rs-mega-unit">' + esc(T.shows) + "</span></div>" +
        (S.upcoming ? '<p class="rs-note rs-in"' + d(0.4) + ">" + esc(fill(T.upcoming, { n: S.upcoming })) + "</p>" : "") +
        '<div class="rs-trio">' +
        '<div class="rs-cell rs-in"' + d(0.25) + '><b data-count="' + S.songs + '" data-ms="1700">0</b><span>' + esc(T.n_songs) + "</span></div>" +
        '<div class="rs-cell rs-in"' + d(0.33) + '><b data-count="' + S.cities + '" data-ms="1700">0</b><span>' + esc(T.n_cities) + "</span></div>" +
        '<div class="rs-cell rs-in"' + d(0.41) + ">" + km + "<span>" + esc(T.km) + "</span></div></div>" +
        '<section class="rs-block rs-in"' + d(0.6) + "><h3>" + esc(T.months) + "</h3>" + monthBars(0.8) + "</section>" +
        '<p class="rs-quote rs-in"' + d(1.6) + ">" + esc(comment(S.n)) + "</p>";
    },
    function mix() {
      var top = S.typeRows[0];
      return '<p class="rs-label">' + esc(T.types_label) + "</p>" +
        '<h2 class="rs-h">' + esc(fill(T.types_h, { type: top.name, n: top.n })) + "</h2>" +
        '<section class="rs-block rs-pair rs-in"' + d(0.2) + ">" + donut(typeRows(), S.n, 0.4) + "<div><h3>" + esc(T.types) + "</h3>" + legend(typeRows(), S.n) + "</div></section>" +
        '<section class="rs-block rs-pair rs-in"' + d(0.45) + ">" + donut(cityRows(), S.n, 0.8) + "<div><h3>" + esc(T.cities) + "</h3>" + legend(cityRows(), S.n) + "</div></section>";
    },
    function map() {
      var km = S.km !== null;
      return '<p class="rs-label">' + esc(T.map_label) + "</p>" +
        '<h2 class="rs-h">' + (km ? fill(T.map_km, { km: '<span class="rs-accent" data-count="' + S.km + '" data-ms="2200">0</span>' })
                                  : fill(T.map_n, { n: '<span class="rs-accent">' + S.cities + "</span>" }).replace(/<\/?b>/g, "")) + "</h2>" +
        '<div class="rs-mapwrap"><div class="rs-mapbox">' + mapSvg() + "</div>" +
        '<ol class="rs-citylist">' + S.cityRows.slice(0, 8).map(function (c, i) {
          return '<li class="rs-in"' + d(0.3 + i * 0.08) + '><span class="rs-no">' + (i + 1) + "</span><span>" + esc(cityLabel(c)) + "</span><b>" + c.n + "</b></li>";
        }).join("") + "</ol></div>" +
        '<p class="rs-hint">' + esc(km ? T.map_hint : T.map_need_home) + "</p>";
    },
    function songs() {
      var h = S.heard;
      return '<p class="rs-label">' + esc(T.heard) + "</p>" +
        '<h2 class="rs-h">' + esc(h.length ? fill(T.songs_h, { song: h[0].title, n: h[0].n }) : T.songs_none) + "</h2>" +
        (h.length ? rank(h.slice(0, 5), h[0].n) : "") +
        (D.likes.length ? '<section class="rs-block rs-in"' + d(1) + "><h3>" + esc(T.likes) + "</h3>" + list(D.likes.slice(0, 5)) + "</section>" : "");
    },
    function summary() {
      return '<img class="rs-shot-bg" alt="">' + '<img class="rs-shot" alt="' + esc(fill(T.title, { name: D.name }) + " " + YEAR) + '">' +
        '<div class="rs-actions"><button type="button" class="rs-btn rs-btn-main" data-act="save">' + esc(T.save) + "</button>" +
        '<button type="button" class="rs-btn" data-act="replay">' + esc(T.replay) + "</button></div>";
    }
  ];

  // 雲端粉絲版：封面、喜歡的歌、自己寫的一段話（有寫才有）、分享圖
  var FULL_SLIDES = SLIDES;
  function fanLikes() {
    return '<p class="rs-label">' + esc(T.fan_likes) + "</p>" +
      '<h2 class="rs-h">' + esc(fill(T.fan_likes_h, { song: D.likes[0] })) + "</h2>" +
      '<section class="rs-block rs-in"' + d(0.4) + ">" + list(D.likes.slice(0, 5)) + "</section>" +
      '<p class="rs-quote rs-in"' + d(1.2) + ">" + esc(T.fan_likes_quote) + "</p>";
  }
  function fanMsg() {
    return '<div class="rs-glow"></div><p class="rs-label">' + esc(fill(T.fan_msg, { name: D.name })) + "</p>" +
      '<p class="rs-fan-quote rs-pop-in"' + d(0.1) + ">\u201c</p>" +
      '<p class="rs-fan-msg rs-in"' + d(0.35) + ">" + esc(state.msg) + "</p>";
  }
  function fanSlides() {
    SLIDES = [FULL_SLIDES[0], fanLikes].concat(state.msg ? [fanMsg] : [], [FULL_SLIDES[5]]);
    DUR = state.msg ? [4.5, 6.5, 6, 6] : [4.5, 6.5, 6];
    LAST = DUR.length - 1;
  }
  if (FAN) fanSlides();

  // 雲端粉絲版：自己寫的一段話（只存在這台裝置）
  var msgIn = document.getElementById("recap-msg-in"), msgCount = document.getElementById("recap-msg-count");
  if (msgIn) {
    msgIn.value = state.msg;
    var countMsg = function () { msgCount.textContent = Array.from(msgIn.value).length + " / " + MSG_MAX; };
    countMsg();
    msgIn.addEventListener("input", function () {
      if (Array.from(msgIn.value).length > MSG_MAX) msgIn.value = Array.from(msgIn.value).slice(0, MSG_MAX).join("");
      countMsg();
      state.msg = cleanMsg(msgIn.value);
      save(); schedule(); syncTodo();
    });
  }

  // ------------------------------------------------------------ 開始：字型載入後再畫一次，不然第一次可能用到備用字型
  render();
  drawThumbs();
  // 從頁首按鈕來的（?play=1）：直接播放，網址拿掉 play，重新整理才不會又自動播
  if (/[?&]play=1(&|$)/.test(location.search)) {
    history.replaceState(null, "", location.pathname + location.search.replace(/([?&])play=1(&|$)/, function (m, a, b) { return b ? a : ""; }) + location.hash);
    story.show();
  }
  if (document.fonts) {
    Promise.all([font(60, 700), font(28, 400), font(76, 700, NUM)].map(function (f) { return document.fonts.load(f, "回顧163"); }))
      .then(schedule, schedule);
  }
})();

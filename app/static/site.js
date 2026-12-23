/* 甜甜圈圖：最大的三塊在色塊外面拉一條線，標上名稱和「數量 (%)」。
 * 統計頁（stats.js）與我的足跡（me.js）共用：畫圖時 plugins: [window.doughnutTopLabels]，
 * 再把甜甜圈縮小一點（radius: DOUGHNUT_RADIUS）留位置給文字。 */
window.DOUGHNUT_RADIUS = "68%";
window.doughnutTopLabels = {
  id: "doughnutTopLabels",
  afterDatasetsDraw: function (chart) {
    var ds = chart.data.datasets[0], meta = chart.getDatasetMeta(0);
    if (!ds || !meta.data.length) return;
    var shown = ds.data.map(function (v, i) { return i; })
      .filter(function (i) { return chart.getDataVisibility(i) && ds.data[i] > 0; });
    var total = shown.reduce(function (n, i) { return n + ds.data[i]; }, 0);
    if (!total) return;
    // 「其他」是好幾個併在一起的，不算一名
    var top3 = shown.filter(function (i) { return ["其他", "Other"].indexOf(String(chart.data.labels[i])) < 0; })
      .sort(function (a, b) { return ds.data[b] - ds.data[a]; }).slice(0, 3);
    var css = getComputedStyle(document.documentElement);
    var font = getComputedStyle(document.body).fontFamily;
    var ctx = chart.ctx;
    ctx.save();
    top3.forEach(function (i) {
      var arc = meta.data[i].getProps(["x", "y", "startAngle", "endAngle", "outerRadius"], true);
      var mid = (arc.startAngle + arc.endAngle) / 2, cos = Math.cos(mid), sin = Math.sin(mid);
      var right = cos >= 0;
      var x1 = arc.x + cos * (arc.outerRadius + 3), y1 = arc.y + sin * (arc.outerRadius + 3);
      var x2 = arc.x + cos * (arc.outerRadius + 14), y2 = arc.y + sin * (arc.outerRadius + 14);
      var x3 = x2 + (right ? 10 : -10);
      var color = Array.isArray(ds.backgroundColor) ? ds.backgroundColor[i] : ds.backgroundColor;
      ctx.strokeStyle = color; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y2); ctx.stroke();
      var name = String(chart.data.labels[i]);
      var value = ds.data[i] + " (" + Math.round(ds.data[i] / total * 100) + "%)";
      ctx.font = "500 12px " + font;
      var w = Math.max(ctx.measureText(name).width, (ctx.font = "12px " + font, ctx.measureText(value).width));
      // 文字超出畫布就往內推
      var tx = right ? Math.min(x3 + 4, chart.width - w - 2) : Math.max(x3 - 4, w + 2);
      ctx.textAlign = right ? "left" : "right";
      ctx.textBaseline = "middle";
      ctx.font = "500 12px " + font; ctx.fillStyle = css.getPropertyValue("--text").trim() || "#1f2328";
      ctx.fillText(name, tx, y2 - 7);
      ctx.font = "12px " + font; ctx.fillStyle = css.getPropertyValue("--muted").trim() || "#646a73";
      ctx.fillText(value, tx, y2 + 8);
    });
    ctx.restore();
  }
};

/* 前台共用的小互動。每段都先檢查頁面上有沒有對應的元素，沒有就略過。 */
(function () {
  "use strict";
  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  // ---- 手機版選單
  var toggle = $(".nav-toggle"), nav = $("#site-nav");
  if (toggle && nav) {
    toggle.addEventListener("click", function () {
      var open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    });
  }

  // ---- 頁首下拉選單：觸控螢幕沒有 hover，點 ▾ 展開／收合
  document.addEventListener("click", function (e) {
    var caret = e.target.closest(".nav-caret");
    $$(".nav-group.open").forEach(function (g) {
      if (!caret || g !== caret.parentElement) { g.classList.remove("open"); $(".nav-caret", g).setAttribute("aria-expanded", "false"); }
    });
    if (caret) {
      var open = caret.parentElement.classList.toggle("open");
      caret.setAttribute("aria-expanded", open ? "true" : "false");
    }
  });

  // ---- YouTube：點縮圖才換成播放器
  document.addEventListener("click", function (e) {
    var yt = e.target.closest(".yt[data-yt]");
    if (!yt || yt.classList.contains("playing")) return;
    var iframe = document.createElement("iframe");
    iframe.src = "https://www.youtube-nocookie.com/embed/" + yt.dataset.yt + "?autoplay=1&rel=0";
    iframe.allow = "autoplay; encrypted-media; picture-in-picture";
    iframe.allowFullscreen = true;
    // YouTube 要看得到是哪個網站在嵌入（Referer），看不到就顯示「錯誤 153：影片播放器設定錯誤」。
    // 明確指定，免得網站或主機哪天加了 Referrer-Policy: same-origin（舊站就是這樣）把它擋掉
    iframe.referrerPolicy = "strict-origin-when-cross-origin";
    iframe.title = yt.getAttribute("aria-label") || "YouTube";
    yt.appendChild(iframe);
    yt.classList.add("playing");
  });

  // ---- Instagram／Threads／Facebook：卡片捲到畫面附近就換成官方嵌入碼、載入官方程式（它們會換成貼文並自己調高度）
  function loadScript(src, onload) {
    var s = document.createElement("script");
    s.async = true; s.src = src;
    if (onload) s.onload = onload;
    document.body.appendChild(s);
  }
  function permalinkBlock(cls, attrs, url) {
    var q = document.createElement("blockquote"), a = document.createElement("a");
    q.className = cls;
    Object.keys(attrs).forEach(function (k) { q.setAttribute(k, attrs[k]); });
    a.href = url; a.target = "_blank"; a.rel = "noopener"; a.textContent = url;
    q.appendChild(a);
    return q;
  }
  function loadEmbed(box) {
    if (box.classList.contains("loaded")) return;
    var kind = box.dataset.embed, url = box.dataset.embedUrl, btn = $(".social-load", box);
    box.classList.add("loaded");
    if (btn) box.removeChild(btn);
    if (kind === "instagram") {
      box.appendChild(permalinkBlock("instagram-media", {"data-instgrm-permalink": url, "data-instgrm-version": "14",
                                                         "data-instgrm-captioned": ""}, url));
      if (window.instgrm) window.instgrm.Embeds.process();
      else loadScript("https://www.instagram.com/embed.js");
    } else if (kind === "threads") {
      box.appendChild(permalinkBlock("text-post-media", {"data-text-post-permalink": url, "data-text-post-version": "0"}, url));
      loadScript("https://www.threads.com/embed.js");
    } else {
      // Facebook 外掛的寬度要 350～750px，量容器的寬度給它
      var div = document.createElement("div");
      div.className = kind === "facebook_video" ? "fb-video" : "fb-post";
      div.setAttribute("data-href", url);
      div.setAttribute("data-width", String(Math.max(350, Math.min(750, box.clientWidth || 480))));
      div.setAttribute("data-show-text", "true");
      box.appendChild(div);
      if (window.FB) window.FB.XFBML.parse(box);
      else {
        if (!$("#fb-root")) { var root = document.createElement("div"); root.id = "fb-root"; document.body.insertBefore(root, document.body.firstChild); }
        loadScript("https://connect.facebook.net/" + (document.documentElement.lang === "en" ? "en_US" : "zh_TW") + "/sdk.js#xfbml=1&version=v21.0");
      }
    }
  }
  var embeds = $$(".social-embed[data-embed]");
  if (embeds.length && "IntersectionObserver" in window) {
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { if (en.isIntersecting) { seen.unobserve(en.target); loadEmbed(en.target); } });
    }, {rootMargin: "400px 0px"});
    embeds.forEach(function (box) { seen.observe(box); });
  } else {
    embeds.forEach(loadEmbed);
  }
  // 卡片本身也還能點（自動載入之前、或上面沒跑到時）
  document.addEventListener("click", function (e) {
    var btn = e.target.closest(".social-load");
    if (btn) loadEmbed(btn.parentElement);
  });

  // ---- 首頁：換一首
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-another]");
    if (!btn) return;
    var slot = $("#listen-slot");
    btn.disabled = true;
    var prefix = document.documentElement.lang === "en" ? "/en" : "";
    fetch(prefix + "/api/random-song?exclude=" + encodeURIComponent(btn.dataset.another))
      .then(function (r) { return r.text(); })
      .then(function (html) { slot.innerHTML = html; })
      .catch(function () { btn.disabled = false; });
  });

  // ---- 演出頁上方的說明：手機版只露出第一行。超過一行才出現「顯示更多」
  var intro = $("[data-intro]");
  if (intro) {
    var more = $(".intro-more", intro), text = $(".intro", intro);
    var fitIntro = function () {
      if (intro.classList.contains("expanded")) return;
      var first = text.firstElementChild || text;      // 只有一段很長的話：被「…」截掉也算超過一行
      more.hidden = text.scrollHeight <= text.clientHeight + 2 && first.scrollWidth <= first.clientWidth + 1;
    };
    more.addEventListener("click", function () {
      var open = intro.classList.toggle("expanded");
      more.textContent = open ? more.dataset.less : more.dataset.more;
      more.setAttribute("aria-expanded", open ? "true" : "false");
    });
    fitIntro();
    window.addEventListener("resize", fitIntro);
  }

  // ---- 演出頁：篩選
  var form = $("#filters");
  if (form) {
    var ftoggle = $(".filters-toggle", form);
    ftoggle.addEventListener("click", function () {
      var open = form.classList.toggle("open");
      ftoggle.setAttribute("aria-expanded", open ? "true" : "false");
    });

    // 日期模式：之後只要起日、之前只要迄日、期間兩個都要；迄日不能早於起日
    var mode = $("#date-mode"), dFrom = $("#date-from"), dTo = $("#date-to");
    var syncDates = function () {
      dFrom.hidden = mode.value === "before";
      dTo.hidden = mode.value === "after";
      dTo.min = mode.value === "range" ? dFrom.value : "";
    };
    mode.addEventListener("change", syncDates);
    dFrom.addEventListener("change", syncDates);
    syncDates();

    // 我的足跡：選整年 → 填好那一年的 1/1～12/31 直接送出（網址只留日期，不留 year）
    var yearSel = $("#fp-year", form);
    if (yearSel) {
      yearSel.addEventListener("change", function () {
        mode.value = "range";
        dFrom.value = yearSel.value ? yearSel.value + "-01-01" : "";
        dTo.value = yearSel.value ? yearSel.value + "-12-31" : "";
        syncDates();
        yearSel.disabled = true;
        if (form.requestSubmit) form.requestSubmit(); else form.submit();
      });
    }

    // 送出前把被隱藏的日期欄清掉，網址才乾淨
    form.addEventListener("submit", function () {
      if (dFrom.hidden) dFrom.value = "";
      if (dTo.hidden) dTo.value = "";
      if ($("#fp-year", form)) $("#fp-year", form).disabled = true;   // 整年已經換成日期了，不用再送 year
      $$("input, select", form).forEach(function (el) {
        if (!el.value || (el.name === "sort" && el.value === "event_date_desc") ||
            (el.name === "date_filter_type" && !dFrom.value && !dTo.value)) el.disabled = true;
      });
    });

    // 上一頁回來時（瀏覽器快取了頁面）把送出時停用的欄位恢復
    window.addEventListener("pageshow", function () {
      $$("input, select", form).forEach(function (el) { el.disabled = false; });
    });

    // 地圖、海外按鈕：切換對應城市的勾選後直接送出
    var toggleCity = function (id) {
      var box = $('input[name=city][value="' + id + '"]', form);
      if (!box) {
        box = document.createElement("input");
        box.type = "checkbox"; box.name = "city"; box.value = id; box.hidden = true;
        form.appendChild(box);
      }
      box.checked = !box.checked;
      if (form.requestSubmit) form.requestSubmit(); else form.submit();
    };
    $$(".tw-map [data-city]").forEach(function (el) {
      el.addEventListener("click", function () { toggleCity(el.dataset.city); });
      el.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggleCity(el.dataset.city); }
      });
    });
  }

  // ---- 演出頁（電腦版）：點活動名稱展開歌單
  document.addEventListener("click", function (e) {
    var btn = e.target.closest(".perf-name");
    if (!btn || e.target.closest("a")) return;          // 名稱後面的 📷 是連結：照常開相簿，不展開歌單
    var row = document.getElementById(btn.getAttribute("aria-controls"));
    var open = btn.getAttribute("aria-expanded") !== "true";
    btn.setAttribute("aria-expanded", open ? "true" : "false");
    row.hidden = !open;
  });
  document.addEventListener("keydown", function (e) {     // 活動名稱是 span（不是 button），Enter／空白鍵要自己處理
    if ((e.key === "Enter" || e.key === " ") && e.target.classList && e.target.classList.contains("perf-name")) {
      e.preventDefault();
      e.target.click();
    }
  });

  // ---- 演出頁：列表／行事曆切換。行事曆用 #cal-data（篩選後的每一場＋放假日）在這裡畫，
  // 放假日照人事行政總處的辦公日曆表（後台「國定假日」匯入）：放假的日期紅字，補行上班的週六是黑字。
  // 那一年還沒有資料就只把週六日標紅。目前的顯示方式和月份記在網址（view、month），重新整理、分享都會停在同一個月。
  var cal = $("[data-calendar]"), listView = $("[data-list-view]");
  if (cal && listView) {
    var calData = JSON.parse($("#cal-data").textContent), cd = cal.dataset, zh = cd.lang !== "en";
    var hol = calData.holidays.days, calToday = cd.today;
    var WD = zh ? ["日", "一", "二", "三", "四", "五", "六"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    var byDate = {};
    calData.shows.forEach(function (s) { (byDate[s.d] = byDate[s.d] || []).push(s); });
    Object.keys(byDate).forEach(function (d) { byDate[d].sort(function (a, b) { return a.id - b.id; }); });
    var pad = function (n) { return (n < 10 ? "0" : "") + n; };
    var esc = function (s) {
      return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
    };
    var dow = function (iso) { return new Date(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)).getDay(); };
    var dayInfo = function (iso) {      // {off: 放假, note: 國定假日名稱／補假／補行上班}
      var h = hol[iso], w = dow(iso);
      return { off: h ? h[0] === 1 : (w === 0 || w === 6), note: h && zh ? h[1] : "" };
    };

    // 一開始看哪個月：網址指定的；不然今天這個月在結果的範圍內就看這個月，否則看離今天最近的那一場
    var ym = /^\d{4}-\d{2}$/.test(cd.month) ? cd.month : calToday.slice(0, 7);
    if (!cd.month && calData.shows.length) {
      var dates = calData.shows.map(function (s) { return s.d; }).sort();
      var first = dates[0].slice(0, 7), last = dates[dates.length - 1].slice(0, 7);
      if (ym < first) ym = first; else if (ym > last) ym = last;
    }
    var selected = null;

    var setUrl = function (view) {
      var url = new URL(location.href);
      if (view === "calendar") { url.searchParams.set("view", "calendar"); url.searchParams.set("month", ym); }
      else { url.searchParams.delete("view"); url.searchParams.delete("month"); }
      history.replaceState(history.state, "", url.pathname + url.search + url.hash);
      var vi = $("[data-view-input]"), mi = $("[data-month-input]");
      if (vi) vi.value = view === "calendar" ? "calendar" : "";
      if (mi) mi.value = view === "calendar" ? ym : "";
    };

    var showCard = function (s) {
      var soon = s.d >= calToday;
      var venue = s.v ? (s.u ? '<a class="venue-link" href="' + esc(s.u) + '" target="_blank" rel="noopener">' + esc(s.v) + "</a>" : esc(s.v)) : "";
      return '<article class="perf-card' + (soon ? " soon" : "") + '">' +
        '<div class="perf-card-top"><span class="d">' + s.d.slice(5).replace("-", "/") + " (" + WD[dow(s.d)] + ")</span>" +
        (s.t ? '<span class="chip">' + esc(s.t) + "</span>" : "") + (soon ? '<span class="chip blue">' + esc(cd.soon) + "</span>" : "") + "</div>" +
        '<div class="n">' + esc(s.n) + "</div>" +
        '<div class="m">' + esc(s.c) + (venue ? " · " + venue : "") + "</div>" +
        '<div class="perf-extra">' + (s.s ? '<span class="chip blue">♪ ' + esc(cd.songs.replace("{n}", s.s)) + "</span>" : "") +
        (s.ph != null ? '<a class="chip photo-chip" href="' + esc(cd.photoUrl + s.id + "/") + '">📷 ' + (s.ph ? s.ph : esc(cd.photos)) + "</a>" : "") +
        '<a class="small" href="#" data-goto="' + s.id + '">' + esc(cd.toList) + " →</a></div></article>";
    };

    var drawCal = function () {
      var y = +ym.slice(0, 4), mo = +ym.slice(5, 7), days = new Date(y, mo, 0).getDate(), lead = new Date(y, mo - 1, 1).getDay();
      var title = zh ? y + " 年 " + mo + " 月" : MON[mo - 1] + " " + y;
      var html = '<div class="cal-head">' +
        '<button type="button" class="cal-nav" data-step="-1" aria-label="' + esc(cd.prev) + '">‹</button>' +
        '<h2 class="cal-title" aria-live="polite">' + title + "</h2>" +
        '<button type="button" class="cal-nav" data-step="1" aria-label="' + esc(cd.next) + '">›</button>' +
        '<button type="button" class="btn small cal-now"' + (ym === calToday.slice(0, 7) ? " disabled" : "") + ">" + esc(cd.thisMonth) + "</button></div>";
      html += '<div class="cal-grid">';
      WD.forEach(function (w, i) { html += '<div class="cal-wd' + (i === 0 || i === 6 ? " off" : "") + '">' + w + "</div>"; });
      for (var i = 0; i < lead; i++) html += '<div class="cal-day blank" aria-hidden="true"></div>';
      var monthShows = [];
      for (var d = 1; d <= days; d++) {
        var iso = ym + "-" + pad(d), info = dayInfo(iso), list = byDate[iso] || [];
        monthShows = monthShows.concat(list);
        var cls = "cal-day" + (info.off ? " off" : "") + (iso === calToday ? " today" : "") + (list.length ? " has" : "") + (iso === selected ? " sel" : "");
        var inner = '<span class="cal-top"><span class="cal-num">' + d + "</span>" +
          (info.note ? '<span class="cal-note" title="' + esc(info.note) + '">' + esc(info.note) + "</span>" : "") + "</span>";
        if (list.length) {
          var shown = list.length > 3 ? 2 : list.length;
          inner += '<span class="cal-evs">' + list.slice(0, shown).map(function (s) {
            return '<span class="cal-ev' + (s.d < calToday ? " past" : "") + '">' + esc(s.n) + "</span>";
          }).join("") + (list.length > shown ? '<span class="cal-more">' + esc(cd.more.replace("{n}", list.length - shown)) + "</span>" : "") + "</span>" +
          '<span class="cal-dots" aria-hidden="true">' + list.slice(0, 3).map(function (s) {
            return '<i class="' + (s.d < calToday ? "past" : "") + '"></i>';
          }).join("") + "</span>";
          html += '<button type="button" class="' + cls + '" data-date="' + iso + '" aria-pressed="' + (iso === selected) + '" aria-label="' +
            esc(mo + "/" + d + " " + list.map(function (s) { return s.n; }).join("、")) + '">' + inner + "</button>";
        } else {
          html += '<div class="' + cls + '">' + inner + "</div>";
        }
      }
      var tail = (7 - (lead + days) % 7) % 7;
      for (var j = 0; j < tail; j++) html += '<div class="cal-day blank" aria-hidden="true"></div>';
      html += "</div>";

      // 下面的清單：點了哪天就列那天的，沒點就列整個月
      var picked = selected && byDate[selected];
      var head;
      if (picked) {
        var si = dayInfo(selected);
        head = (zh ? +selected.slice(5, 7) + " 月 " + +selected.slice(8) + " 日（" + WD[dow(selected)] + "）"
                   : WD[dow(selected)] + ", " + MON[+selected.slice(5, 7) - 1] + " " + +selected.slice(8)) +
          (si.note ? ' <span class="cal-list-note' + (si.off ? " off" : "") + '">' + esc(si.note) + "</span>" : "");
      } else head = esc(cd.monthAll);
      var items = picked || monthShows;
      html += '<div class="cal-list"><h3 class="month-head">' + head + "</h3>" +
        (items.length ? '<div class="card-grid">' + items.map(showCard).join("") + "</div>" : '<p class="empty">' + esc(cd.none) + "</p>") + "</div>";
      cal.innerHTML = html;
    };

    var switchView = function (view) {
      $$("[data-view]").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.view === view ? "true" : "false"); });
      cal.hidden = view !== "calendar";
      listView.hidden = view === "calendar";
      if (view === "calendar") drawCal();
      setUrl(view);
    };
    $$("[data-view]").forEach(function (b) {
      b.addEventListener("click", function () { switchView(b.dataset.view); });
    });
    if (!cal.hidden) drawCal();

    cal.addEventListener("click", function (e) {
      var nav = e.target.closest(".cal-nav"), now = e.target.closest(".cal-now"), day = e.target.closest(".cal-day[data-date]");
      var go = e.target.closest("[data-goto]");
      if (nav || now) {
        if (now) ym = calToday.slice(0, 7);
        else {
          var dt = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + +nav.dataset.step, 1);
          ym = dt.getFullYear() + "-" + pad(dt.getMonth() + 1);
        }
        selected = null;
        drawCal();
        setUrl("calendar");
      } else if (day) {
        selected = selected === day.dataset.date ? null : day.dataset.date;
        drawCal();
        var listHead = $(".cal-list", cal);
        if (selected && listHead.getBoundingClientRect().top > window.innerHeight - 80) listHead.scrollIntoView({ behavior: "smooth", block: "start" });
      } else if (go) {
        // 在列表中查看：切回列表、捲到那一場（電腦版是表格那一列，手機版是方塊），閃一下
        e.preventDefault();
        switchView("list");
        var target = [document.getElementById("p" + go.dataset.goto), document.getElementById("m" + go.dataset.goto)]
          .filter(function (el) { return el && el.offsetParent !== null; })[0];
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "center" });
          target.classList.remove("flash"); void target.offsetWidth; target.classList.add("flash");
        }
      }
    });
  }

  // ---- 歌詞索引：全部展開／全部收起（按鈕文字跟著目前狀態）
  var menu = $("[data-lyrics-menu]");
  if (menu) {
    var toggleAll = $("[data-toggle-all]", menu);
    var items = $$("details", menu);
    var sync = function () {
      var allOpen = items.every(function (d) { return d.open; });
      toggleAll.textContent = allOpen ? toggleAll.dataset.collapse : toggleAll.dataset.expand;
    };
    toggleAll.addEventListener("click", function () {
      var open = !items.every(function (d) { return d.open; });
      items.forEach(function (d) { d.open = open; });
      sync();
    });
    items.forEach(function (d) { d.addEventListener("toggle", sync); });
    sync();
  }

  // ---- 投稿樂譜的圖檔：縮圖格預覽、拖曳或 ← → 排順序、✕ 移除；選檔按鈕一直往格子裡加。
  // 選好的圖先在瀏覽器裡縮小（最長邊 2400px、JPEG）：手機照片常常超過 5MB 的上限，
  // 伺服器收到後本來就會縮成這個大小，所以畫質不會比較差，只是上傳快很多。縮不了就照原檔上傳。
  // 送出時把新圖照格子的順序放回選檔欄位，順序寫在 order（k:舊圖 id、n:第幾張新圖）。
  var gallery = $("[data-sheet-gallery]");
  var sheetInput = $("[data-shrink]");
  if (gallery && sheetInput && window.DataTransfer) {
    var SHRINK_SIDE = 2400, SMALL_ENOUGH = 2.5 * 1024 * 1024;
    var sheetForm = sheetInput.form, glist = $(".gallery-list", gallery), gcount = $("[data-gallery-count]", gallery);
    var shrinkNote = $("[data-shrink-note]"), sheetSubmit = $("button[type=submit]", sheetForm);
    var maxImages = Number(gallery.dataset.max), gitems = [];
    var mb = function (n) { return (n / 1024 / 1024).toFixed(1) + "MB"; };
    var shrink = function (file) {
      if (!window.createImageBitmap) return Promise.resolve(file);
      return createImageBitmap(file, { imageOrientation: "from-image" }).then(function (bmp) {
        var scale = Math.min(1, SHRINK_SIDE / Math.max(bmp.width, bmp.height));
        if (scale === 1 && file.size <= SMALL_ENOUGH) return file;
        var canvas = document.createElement("canvas");
        canvas.width = Math.round(bmp.width * scale);
        canvas.height = Math.round(bmp.height * scale);
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#fff";                       // 透明背景的 PNG 轉 JPEG 時墊白底
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
        return new Promise(function (resolve) {
          canvas.toBlob(function (blob) {
            resolve(blob && blob.size < file.size
              ? new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : file);
          }, "image/jpeg", 0.88);
        });
      }).catch(function () { return file; });
    };
    var renderGallery = function () {
      var d = gallery.dataset;
      glist.innerHTML = gitems.map(function (it, i) {
        return '<li class="g-item" data-i="' + i + '"><img src="' + it.src + '" alt="' + (i + 1) + '" draggable="false">' +
          '<span class="g-num">' + (i + 1) + '</span><span class="g-tools">' +
          '<button type="button" data-g="left" aria-label="' + d.left + '"' + (i ? "" : " disabled") + '>←</button>' +
          '<button type="button" data-g="right" aria-label="' + d.right + '"' + (i < gitems.length - 1 ? "" : " disabled") + '>→</button>' +
          '<button type="button" data-g="remove" aria-label="' + d.remove + '">✕</button></span></li>';
      }).join("");
      var over = gitems.length > maxImages;
      gcount.textContent = gitems.length ? (over ? d.tooMany : d.count.replace("{n}", gitems.length)) : "";
      gcount.classList.toggle("over", over);
      sheetSubmit.disabled = over;
    };
    // 舊圖（編輯時）：從沒有 JavaScript 用的勾選框搬進格子，勾選框整塊拿掉
    $$(".keep-files label").forEach(function (label) {
      gitems.push({ kind: "k", id: $("input", label).value, src: $("img", label).src });
    });
    var keepBlock = $(".keep-files-block");
    if (keepBlock) keepBlock.remove();
    gallery.hidden = false;
    renderGallery();

    sheetInput.addEventListener("change", function () {
      var files = Array.prototype.slice.call(sheetInput.files);
      sheetInput.value = "";                          // 清掉，才能再選同一張；要上傳的檔案存在格子裡
      if (!files.length) return;
      sheetSubmit.disabled = true;
      shrinkNote.textContent = sheetInput.dataset.working;
      Promise.all(files.map(shrink)).then(function (out) {
        out.forEach(function (f) { gitems.push({ kind: "n", file: f, src: URL.createObjectURL(f) }); });
        var before = files.reduce(function (n, f) { return n + f.size; }, 0);
        var after = out.reduce(function (n, f) { return n + f.size; }, 0);
        shrinkNote.textContent = after < before ? sheetInput.dataset.done.replace("{a}", mb(before)).replace("{b}", mb(after)) : "";
        renderGallery();
      });
    });
    glist.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-g]");
      if (!btn) return;
      var i = Number(btn.closest("li").dataset.i), it = gitems[i];
      if (btn.dataset.g === "remove") {
        gitems.splice(i, 1);
        if (it.kind === "n") URL.revokeObjectURL(it.src);
      } else {
        var j = btn.dataset.g === "left" ? i - 1 : i + 1;
        gitems[i] = gitems[j]; gitems[j] = it;
      }
      renderGallery();
    });
    // 拖曳：按住縮圖移到別張的左半邊或右半邊（pointer 事件，手機也能拖）
    var gdrag = null;
    glist.addEventListener("pointerdown", function (e) {
      var li = e.target.closest(".g-item");
      if (!li || e.target.closest("button")) return;
      gdrag = li;
      li.classList.add("dragging");
      li.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    glist.addEventListener("pointermove", function (e) {
      if (!gdrag) return;
      var over = document.elementFromPoint(e.clientX, e.clientY);
      var li = over && over.closest(".g-item");
      if (!li || li === gdrag || li.parentNode !== glist) return;
      var r = li.getBoundingClientRect();
      glist.insertBefore(gdrag, e.clientX < r.left + r.width / 2 ? li : li.nextSibling);
    });
    var gdrop = function () {
      if (!gdrag) return;
      gdrag = null;
      gitems = $$(".g-item", glist).map(function (li) { return gitems[Number(li.dataset.i)]; });
      renderGallery();
    };
    glist.addEventListener("pointerup", gdrop);
    glist.addEventListener("pointercancel", gdrop);

    sheetForm.addEventListener("submit", function () {
      var dt = new DataTransfer(), order = [];
      gitems.forEach(function (it) {
        if (it.kind === "k") order.push("k:" + it.id);
        else { dt.items.add(it.file); order.push("n:" + (dt.items.length - 1)); }
      });
      sheetInput.files = dt.files;
      var field = $("input[name=order]", sheetForm) || sheetForm.appendChild(Object.assign(document.createElement("input"), { type: "hidden", name: "order" }));
      field.value = order.join(",");
    });
  }

  // 刪除之類的按鈕：先跳確認（按鈕上寫 data-confirm）
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-confirm]");
    if (btn && !window.confirm(btn.dataset.confirm)) e.preventDefault();
  });

  // ---- 粉絲功能的按鈕：沒登入時伺服器回 401，帶著現在的網址去登入頁
  function postJSON(url, body) {
    return fetch(url, { method: "POST", body: body || null, credentials: "same-origin",
                        headers: { "X-Return-To": location.pathname + location.search } })
      .then(function (r) {
        return r.json().then(function (data) {
          if (r.status === 401 && data.login_url) { location.href = data.login_url; throw new Error("login"); }
          if (!r.ok) throw new Error(data.error || "error");
          return data;
        });
      });
  }

  // 我去過／我要去：按了就存。同一場在頁面上可能有好幾個按鈕（表格、展開的歌單、手機方塊），一起更新。
  // 連按好幾下：同一場一次只送一個請求，送完如果最後要的狀態跟剛存的不一樣再送一次（以最後一下為準）
  var attendWant = {}, attendBusy = {};
  function attendButtons(id) { return $$('[data-attend="' + id + '"]'); }
  function showAttend(id, on) {
    attendButtons(id).forEach(function (b) {
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.textContent = on ? b.dataset.on : b.dataset.off;
    });
  }
  function saveAttend(id) {
    var on = attendWant[id], body = new FormData();
    body.append(on ? "on" : "off", id);
    attendBusy[id] = true;
    postJSON("/api/me/attendance", body).then(function (res) {
      attendButtons(id).forEach(function (b) { b.dataset.saved = on ? "1" : "0"; });
      Object.keys(res.counts).forEach(function (pid) {
        $$('[data-attend-count="' + pid + '"]').forEach(function (c) {
          c.textContent = res.counts[pid] ? c.dataset.label.replace("{n}", res.counts[pid]) : "";
        });
      });
    }).catch(function (err) {
      if (err.message === "login") return;
      // 沒存成功：按鈕上寫「沒存成功」兩秒，再改回資料庫裡的狀態
      attendWant[id] = attendButtons(id)[0].dataset.saved === "1";
      attendButtons(id).forEach(function (b) { b.classList.add("failed"); b.textContent = b.dataset.failed; });
      setTimeout(function () {
        attendButtons(id).forEach(function (b) { b.classList.remove("failed"); });
        showAttend(id, attendWant[id]);
      }, 2000);
    }).then(function () {
      attendBusy[id] = false;
      if (attendWant[id] !== (attendButtons(id)[0].dataset.saved === "1")) saveAttend(id);
    });
  }
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-attend]");
    if (!btn) return;
    if (btn.dataset.login) { location.href = btn.dataset.login; return; }
    if (btn.classList.contains("failed")) return;
    var id = btn.dataset.attend;
    attendWant[id] = !btn.classList.contains("on");
    showAttend(id, attendWant[id]);
    if (!attendBusy[id]) saveAttend(id);
    // 回顧頁補勾場次：勾了任何一場就出現「看我的回顧」
    var ready = $("[data-recap-ready]");
    if (ready) ready.hidden = !$$("#recap-pick [data-attend].on").length;
  });

  // ---- 我的 → 喜歡的歌：拖曳 ⋮⋮ 或按 ↑↓ 排順序，放開就存（手機也能拖：用 pointer 事件，不用 HTML5 拖放）
  var likeList = $("[data-like-order]");
  if (likeList) {
    var saveOrder = function () {
      var body = new FormData();
      body.append("ids", $$("li[data-song]", likeList).map(function (li) { return li.dataset.song; }).join(","));
      postJSON("/api/me/likes/order", body).catch(function () {});
    };
    var dragging = null;
    likeList.addEventListener("pointerdown", function (e) {
      var handle = e.target.closest("[data-drag]");
      if (!handle) return;
      dragging = handle.closest("li");
      dragging.classList.add("dragging");
      handle.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    likeList.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      var over = document.elementFromPoint(e.clientX, e.clientY);
      var li = over && over.closest("li[data-song]");
      if (!li || li === dragging || li.parentNode !== likeList) return;
      var r = li.getBoundingClientRect();
      likeList.insertBefore(dragging, e.clientY < r.top + r.height / 2 ? li : li.nextSibling);
    });
    var drop = function () {
      if (!dragging) return;
      dragging.classList.remove("dragging");
      dragging = null;
      saveOrder();
    };
    likeList.addEventListener("pointerup", drop);
    likeList.addEventListener("pointercancel", drop);
    likeList.addEventListener("click", function (e) {
      var btn = e.target.closest("[data-move]");
      if (!btn) return;
      var li = btn.closest("li");
      if (btn.dataset.move === "up" && li.previousElementSibling) likeList.insertBefore(li, li.previousElementSibling);
      else if (btn.dataset.move === "down" && li.nextElementSibling) likeList.insertBefore(li.nextElementSibling, li);
      else return;
      btn.focus();
      saveOrder();
    });
  }

  // ♥ 喜歡
  document.addEventListener("click", function (e) {
    var btn = e.target.closest("[data-like]");
    if (!btn) return;
    btn.disabled = true;
    postJSON(btn.dataset.likeUrl || "/api/me/likes/" + btn.dataset.like).then(function (res) {     // 樂譜的讚有自己的網址
      btn.classList.toggle("on", res.on);
      btn.setAttribute("aria-pressed", res.on ? "true" : "false");
      var c = $("[data-like-count]", btn);
      if (c) c.textContent = res.count || ("hideZero" in c.dataset ? "" : 0);     // 歌詞索引的小愛心：0 不顯示數字
    }).catch(function () {}).then(function () { btn.disabled = false; });
  });

  // 從「我的投稿」點「去首頁留言」（網址帶 #marquee）：直接打開留言框
  var compose = document.getElementById("marquee");
  var openCompose = function () {
    if (!compose || location.hash !== "#marquee") return;
    compose.open = true;
    var field = compose.querySelector("input[name=text]");
    if (field) field.focus();
  };
  openCompose();
  window.addEventListener("hashchange", openCompose);       // 已經在首頁時只換 #，頁面不會重新載入

  // ---- 首頁跑馬燈
  // 字數：一個中文字算 1、一個英文單字算 1（跟伺服器 visitors.text_units 一樣的規則）
  function textUnits(text) {
    var cjk = (text.match(/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/g) || []).length;
    var words = (text.match(/[A-Za-z0-9]+(?:['’\-][A-Za-z0-9]+)*/g) || []).length;
    return cjk + words;
  }
  var mform = $("[data-marquee-form]");
  if (mform) {
    var input = $("input[name=text]", mform), counter = $("[data-units]", mform), status = $("[data-marquee-status]", mform);
    var max = Number(mform.dataset.max);
    var update = function () {
      var left = max - textUnits(input.value);
      counter.textContent = (left < 0 ? counter.dataset.over : counter.dataset.label).replace("{n}", Math.abs(left));
      counter.classList.toggle("over", left < 0);
    };
    input.addEventListener("input", update);
    update();
    mform.addEventListener("submit", function (e) {
      e.preventDefault();
      status.textContent = "";
      postJSON("/api/marquee", new FormData(mform)).then(function (data) {
        // 後台設定成要先審核：首頁還不會出現，不用重新整理
        if (data.pending) { status.textContent = mform.dataset.pending; input.value = ""; update(); return; }
        status.textContent = mform.dataset.sent;
        setTimeout(function () { location.reload(); }, 700);
      }).catch(function (err) { if (err.message !== "login") status.textContent = err.message; });
    });
  }
  // 捲動速度固定（每秒幾 px，在後台「設定 → 首頁」調整），內容多就跑久一點
  $$(".marquee-track").forEach(function (track) {
    var speed = Number(track.dataset.speed) || 70;
    track.style.animationDuration = Math.max(20 * 70 / speed, track.scrollWidth / 2 / speed) + "s";
  });

  // ---- 歌詞頁：中英對照／只看中文／只看英文
  $$("[data-lyrics-view]").forEach(function (group) {
    var bodies = $$(".lyrics-body.bilingual");
    group.addEventListener("click", function (e) {
      var btn = e.target.closest("button[data-view]");
      if (!btn) return;
      $$("button", group).forEach(function (b) { b.setAttribute("aria-pressed", b === btn ? "true" : "false"); });
      bodies.forEach(function (b) {
        b.classList.remove("only-left", "only-right");
        if (btn.dataset.view !== "both") b.classList.add("only-" + btn.dataset.view);
      });
      try { localStorage.setItem("lyricsViewMode", btn.dataset.view); } catch (err) {}
    });
    try {
      // 換過 key：舊版預設是雙語，存過的舊值不能蓋掉新的預設（只看主要語言）
      var saved = localStorage.getItem("lyricsViewMode");
      var btn = saved && $('button[data-view="' + saved + '"]', group);
      if (btn) btn.click();
    } catch (err) {}
  });
})();

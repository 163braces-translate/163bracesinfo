// 後台總覽：現在有幾個人在用＋過去 24 小時折線圖（資料見 app/online.py）。
// 每 30 秒抓一次 /admin/api/online；分頁切到背景就不抓。一分鐘一格，null＝網站那時候沒在跑，線斷開。
(function () {
  var card = document.querySelector("[data-online]");
  if (!card) return;
  var SVG = "http://www.w3.org/2000/svg";
  var plot = card.querySelector("[data-online-plot]");
  var data = JSON.parse(card.querySelector("[data-online-history]").textContent);
  var hover = null;                 // 目前十字線停在第幾格（null＝沒有）

  function set(sel, v) { card.querySelector(sel).textContent = v; }
  function pad(n) { return String(n).padStart(2, "0"); }
  function timeOf(i) { var d = new Date((data.start + i) * 60000); return pad(d.getHours()) + ":" + pad(d.getMinutes()); }
  function el(name, attrs, parent) {
    var e = document.createElementNS(SVG, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function niceStep(max) {          // 刻度：1、2、5、10、20、50…，最多 4 格
    var steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];
    for (var i = 0; i < steps.length; i++) if (max / steps[i] <= 4) return steps[i];
    return Math.ceil(max / 4);
  }

  function draw() {
    var hadFocus = plot.contains(document.activeElement);    // 每 30 秒重畫：用鍵盤在看的人焦點不要掉
    plot.textContent = "";
    var T = data.total, n = T.length;
    var W = plot.clientWidth, H = plot.clientHeight;
    var L = 34, R = 10, Top = 12, B = 22, w = W - L - R, h = H - Top - B;
    var svg = el("svg", {viewBox: "0 0 " + W + " " + H, role: "img", tabindex: "0",
                         "aria-label": "過去 24 小時每分鐘的在線人數，左右方向鍵可以逐分鐘看"}, plot);
    var max = 0, peak = -1, have = false;
    for (var i = 0; i < n; i++) if (T[i] != null) { have = true; if (T[i] >= max) { max = T[i]; peak = i; } }
    var step = niceStep(Math.max(max, 4)), top = Math.ceil(Math.max(max, 4) / step) * step;
    function x(i) { return L + (n > 1 ? i / (n - 1) : 0) * w; }
    function y(v) { return Top + h - v / top * h; }

    for (var v = 0; v <= top; v += step) {          // 橫線＋左邊的人數
      el("line", {x1: L, x2: L + w, y1: y(v), y2: y(v), "class": "grid"}, svg);
      el("text", {x: L - 8, y: y(v) + 4, "text-anchor": "end", "class": "tick"}, svg).textContent = v;
    }
    for (i = 0; i < n; i++) {                        // 下面的時間：整點、每 3 小時
      var d = new Date((data.start + i) * 60000);
      if (d.getMinutes() === 0 && d.getHours() % 3 === 0 && x(i) > L + 16 && x(i) < L + w - 16)
        el("text", {x: x(i), y: H - 4, "text-anchor": "middle", "class": "tick"}, svg).textContent = pad(d.getHours()) + ":00";
    }
    if (!have) {
      el("text", {x: L + w / 2, y: Top + h / 2, "text-anchor": "middle", "class": "empty"}, svg)
        .textContent = "還沒有資料：網站啟動後每分鐘記一筆";
    }

    var line = "", area = "", run = [], lone = [];   // 有資料的一段一段畫，中間沒資料就斷開
    function close() {
      if (!run.length) return;
      if (run.length === 1) lone.push(run[0]);         // 前後都沒資料的單獨一分鐘：畫不出線，畫個小點
      line += "M" + run.map(function (i) { return x(i).toFixed(1) + " " + y(T[i]).toFixed(1); }).join("L");
      area += "M" + x(run[0]).toFixed(1) + " " + y(0) + "L" +
              run.map(function (i) { return x(i).toFixed(1) + " " + y(T[i]).toFixed(1); }).join("L") +
              "L" + x(run[run.length - 1]).toFixed(1) + " " + y(0) + "Z";
      run = [];
    }
    for (i = 0; i < n; i++) { if (T[i] == null) close(); else run.push(i); }
    close();
    el("path", {d: area, "class": "area"}, svg);
    el("path", {d: line, "class": "line"}, svg);
    lone.forEach(function (i) { el("circle", {cx: x(i), cy: y(T[i]), r: 2, "class": "lone"}, svg); });

    if (peak >= 0 && max > 0) {                      // 最高點：圓點＋標籤
      el("circle", {cx: x(peak), cy: y(max), r: 4, "class": "dot"}, svg);
      var right = x(peak) > L + w - 90;
      el("text", {x: x(peak) + (right ? -8 : 8), y: Math.max(y(max) - 8, 11), "text-anchor": right ? "end" : "start",
                  "class": "peak-label"}, svg).textContent = "最高 " + max + " 人（" + timeOf(peak) + "）";
    }

    var cross = el("line", {y1: Top, y2: Top + h, "class": "cross", visibility: "hidden"}, svg);
    var cdot = el("circle", {r: 4, "class": "dot", visibility: "hidden"}, svg);
    var tip = document.createElement("div");
    tip.className = "online-tip"; tip.hidden = true; plot.appendChild(tip);

    function show(i) {
      hover = i;
      if (i == null) { cross.setAttribute("visibility", "hidden"); cdot.setAttribute("visibility", "hidden"); tip.hidden = true; return; }
      cross.setAttribute("x1", x(i)); cross.setAttribute("x2", x(i)); cross.setAttribute("visibility", "visible");
      tip.textContent = "";
      var b = document.createElement("b"), t = document.createElement("span"), sub = document.createElement("div");
      if (T[i] == null) {
        b.textContent = "沒有資料"; sub.textContent = "網站那時候沒在跑（重開或部署）";
        cdot.setAttribute("visibility", "hidden");
      } else {
        b.textContent = T[i] + " 人";
        sub.textContent = "登入 " + data.logged_in[i] + "・沒登入 " + (T[i] - data.logged_in[i]);
        cdot.setAttribute("cx", x(i)); cdot.setAttribute("cy", y(T[i])); cdot.setAttribute("visibility", "visible");
      }
      t.textContent = timeOf(i);
      tip.appendChild(b); tip.appendChild(t); tip.appendChild(sub);
      tip.hidden = false;
      var left = x(i) + 12;
      if (left + tip.offsetWidth > W) left = x(i) - 12 - tip.offsetWidth;
      tip.style.left = Math.max(0, left) + "px";
    }
    svg.addEventListener("pointermove", function (e) {
      var r = svg.getBoundingClientRect(), px = (e.clientX - r.left) * W / r.width;
      show(Math.max(0, Math.min(n - 1, Math.round((px - L) / w * (n - 1)))));
    });
    svg.addEventListener("pointerleave", function () { show(null); });
    svg.addEventListener("blur", function () { show(null); });
    svg.addEventListener("keydown", function (e) {
      var k = {ArrowLeft: -1, ArrowRight: 1, PageDown: -60, PageUp: 60}[e.key];
      if (e.key === "Home") k = -n; else if (e.key === "End") k = n;
      if (!k) return;
      e.preventDefault();
      show(Math.max(0, Math.min(n - 1, (hover == null ? n - 1 : hover) + k)));
    });
    if (hadFocus) svg.focus();
    if (hover != null) show(hover);
    table();
  }

  function table() {                                 // 不用滑鼠也看得到：每小時最高幾人（新的在上面）
    var hours = [], T = data.total;
    for (var i = 0; i < T.length; i++) {
      var d = new Date((data.start + i) * 60000), key = d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate() + " " + d.getHours();
      var last = hours[hours.length - 1];
      if (!last || last.key !== key) hours.push(last = {key: key, label: pad(d.getMonth() + 1) + "/" + pad(d.getDate()) + " " + pad(d.getHours()) + ":00", max: null});
      if (T[i] != null) last.max = Math.max(last.max == null ? 0 : last.max, T[i]);
    }
    var box = card.querySelector("[data-online-table]"), tb = document.createElement("table");
    var head = tb.insertRow(), th1 = document.createElement("th"), th2 = document.createElement("th");
    th1.textContent = "時間"; th2.textContent = "最多幾人"; head.appendChild(th1); head.appendChild(th2);
    hours.reverse().forEach(function (hr) {
      var row = tb.insertRow();
      row.insertCell().textContent = hr.label;
      row.insertCell().textContent = hr.max == null ? "沒有資料" : hr.max;
    });
    box.textContent = ""; box.appendChild(tb);
  }

  function refresh() {
    if (document.hidden) return;
    fetch("/admin/api/online", {credentials: "same-origin"}).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).then(function (d) {
      set("[data-online-total]", d.total);
      set("[data-online-logged]", d.logged_in);
      set("[data-online-guests]", d.guests);
      var now = new Date();
      set("[data-online-updated]", now.getHours() + ":" + pad(now.getMinutes()) + " 更新");
      data = d.history;
      draw();
    }).catch(function () {});
  }

  draw();
  setInterval(refresh, 30000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden) refresh(); });
  var timer;
  window.addEventListener("resize", function () { clearTimeout(timer); timer = setTimeout(draw, 150); });
})();

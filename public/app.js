/* Thin enhancement layer only — every page is already complete SSR HTML.
   Slideshow, AI chat, server pills, episode selection. No catalog boot. */
(function () {
  "use strict";

  /* Hero slideshow */
  var slides = document.querySelectorAll(".hero-slide");
  var dots = document.querySelectorAll(".hero-dots button");
  var cur = 0, timer = null;
  function show(i) {
    cur = (i + slides.length) % slides.length;
    slides.forEach(function (s, k) { s.classList.toggle("on", k === cur); });
    dots.forEach(function (d, k) { d.classList.toggle("on", k === cur); });
  }
  function auto() { timer = setInterval(function () { show(cur + 1); }, 5000); }
  if (slides.length) {
    show(0); auto();
    dots.forEach(function (d, k) {
      d.addEventListener("click", function () { clearInterval(timer); show(k); auto(); });
    });
  }

  /* Server pills on the watch page: swap the player source without a reload */
  function setPlayer(src, isVideo) {
    var box = document.getElementById("playerBox");
    if (!box) return;
    if (isVideo) {
      box.innerHTML = '<video controls playsinline preload="metadata" src="' + src.replace(/"/g, "&quot;") + '"></video>';
      var v = box.querySelector("video");
      if (v) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
    } else {
      box.innerHTML = '<iframe src="' + src.replace(/"/g, "&quot;") + '" allowfullscreen allow="autoplay; fullscreen; encrypted-media" referrerpolicy="no-referrer" loading="lazy"></iframe>';
    }
  }
  document.addEventListener("click", function (e) {
    var btn = e.target.closest ? e.target.closest(".pill-btn[data-src]") : null;
    if (!btn) return;
    document.querySelectorAll(".pill-btn[data-src]").forEach(function (b) { b.classList.remove("on"); });
    btn.classList.add("on");
    setPlayer(btn.getAttribute("data-src"), btn.getAttribute("data-video") === "1");
  });

  /* Episode selection */
  document.addEventListener("click", function (e) {
    var ep = e.target.closest ? e.target.closest(".ep-item[data-ep]") : null;
    if (!ep) return;
    var data;
    try { data = JSON.parse(ep.getAttribute("data-ep")); } catch (err) { return; }
    document.querySelectorAll(".ep-item").forEach(function (x) { x.classList.remove("on"); });
    ep.classList.add("on");
    if (data.embed) setPlayer(data.embed, false);
    else if (data.mp4) setPlayer(data.mp4, true);
    var t = document.getElementById("epNow");
    if (t && data.label) t.textContent = data.label;
    if (data.url) { try { history.replaceState(null, "", data.url); } catch (err2) {} }
  });

  /* AI chat (talks to /api/chat — same contract as the old assistant) */
  var fab = document.getElementById("aiFab"), panel = document.getElementById("aiPanel");
  if (!fab || !panel) return;
  var log = document.getElementById("aiLog"), form = document.getElementById("aiForm"), input = document.getElementById("aiInput");
  var history = [];
  function add(cls, text) {
    var d = document.createElement("div");
    d.className = "ai-msg " + cls;
    d.textContent = text;
    log.appendChild(d);
    log.scrollTop = log.scrollHeight;
    return d;
  }
  fab.addEventListener("click", function () {
    panel.hidden = !panel.hidden;
    if (!panel.hidden && !log.children.length) add("a", "Muraho! I'm the Camaflix AI. Ask me for any movie or series, a dubber, or what to watch tonight.");
    if (!panel.hidden) input.focus();
  });
  document.getElementById("aiClose").addEventListener("click", function () { panel.hidden = true; });
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var msg = (input.value || "").trim();
    if (!msg) return;
    input.value = "";
    add("u", msg);
    var bubble = add("a", "…");
    var acc = "";
    fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: msg, history: history.slice(-8), currentPath: location.pathname })
    }).then(function (r) {
      if (!r.ok || !r.body) throw new Error("chat " + r.status);
      var reader = r.body.getReader(), dec = new TextDecoder(), buf = "";
      function step() {
        return reader.read().then(function (c) {
          if (c.done) { finalize(); return; }
          buf += dec.decode(c.value, { stream: true });
          var nl;
          while ((nl = buf.indexOf("\n")) !== -1) {
            var line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (line.indexOf("data:") !== 0) continue;
            var ev;
            try { ev = JSON.parse(line.slice(5).trim()); } catch (er) { continue; }
            if (ev.delta) { acc += ev.delta; bubble.textContent = acc; log.scrollTop = log.scrollHeight; }
            if (ev.error && !acc) bubble.textContent = ev.error;
          }
          return step();
        });
      }
      return step();
    }).catch(function () {
      bubble.textContent = "Connection problem — please try again.";
    });
    function finalize() {
      if (acc) { history.push({ role: "user", parts: [{ text: msg }] }); history.push({ role: "model", parts: [{ text: acc }] }); }
      else if (bubble.textContent === "…") bubble.textContent = "Empty response — please try again.";
    }
  });
})();

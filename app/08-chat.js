/* Camaflix AI - Gemini-style assistant widget.
   Sections: Storage & Multi-Session Memory | Image Compression & Upload |
   TTS & Speech Recognition | Gemini UI, Drawer & Cards | Voice Overlay |
   Wake Word | Event Listeners. All CSS is injected here (no extra files). */
(function () {
  if (document.getElementById('cf-chat-btn')) return;

  /* ========================= Storage & Multi-Session Memory ========================= */
  var SESSIONS_KEY = 'camaflix_ai_sessions';
  var CURRENT_KEY = 'camaflix_ai_session';
  var MEMORY_KEY = 'camaflix_ai_memory';
  var TTS_KEY = 'camaflix_ai_tts';
  var WAKE_KEY = 'camaflix_ai_wakeword';
  var PROGRESS_KEY = 'camaflix_progress_v1';
  var FAV_KEY = 'camaflix_favorites_v1';
  var HISTORY_LIMIT = 16;

  function lsGet(k, fallback) { try { return localStorage.getItem(k); } catch (e) { return fallback; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }
  function jsonGet(k, fallback) { try { var v = JSON.parse(lsGet(k, 'null')); return v == null ? fallback : v; } catch (e) { return fallback; } }

  function loadSessions() { var s = jsonGet(SESSIONS_KEY, []); return Array.isArray(s) ? s : []; }
  function saveSessions(s) { lsSet(SESSIONS_KEY, JSON.stringify(s.slice(-20))); }
  function currentId() { return lsGet(CURRENT_KEY, ''); }
  function setCurrentId(id) { lsSet(CURRENT_KEY, id); }

  var curId = currentId();
  var sessions = loadSessions();
  var cur = null;
  for (var si = 0; si < sessions.length; si++) if (sessions[si].id === curId) cur = sessions[si];
  if (!cur) {
    cur = { id: 's' + Date.now(), title: 'New chat', ts: Date.now(), history: [] };
    sessions.push(cur);
    setCurrentId(cur.id);
  }
  var chatHistory = Array.isArray(cur.history) ? cur.history : [];

  function persistSession() {
    cur.history = chatHistory.slice(-HISTORY_LIMIT * 2);
    cur.ts = Date.now();
    saveSessions(sessions);
  }

  function getUserMemory() { return jsonGet(MEMORY_KEY, {}) || {}; }
  function applyMemoryUpdate(mu) {
    if (!mu || typeof mu !== 'object') return;
    var m = getUserMemory();
    ['name', 'favoriteInterpreter', 'favoriteGenre'].forEach(function (k) {
      if (mu[k] && typeof mu[k] === 'string') m[k] = mu[k].slice(0, 60);
    });
    lsSet(MEMORY_KEY, JSON.stringify(m));
    renderMemory();
  }
  function getContinueWatching() {
    var map = jsonGet(PROGRESS_KEY, {}) || {};
    return Object.keys(map).slice(0, 8).map(function (title) {
      var e = map[title] || {};
      return { title: title, pct: e.d ? Math.round((e.p / e.d) * 100) : 0 };
    });
  }
  function getMyList() {
    var fav = jsonGet(FAV_KEY, []);
    return (Array.isArray(fav) ? fav : []).slice(0, 12).map(function (t) { return { title: String(t) }; });
  }

  /* ============================== Injected styles ============================== */
  var style = document.createElement('style');
  style.textContent = `
    @keyframes cfAiFloat{0%,100%{transform:translateY(0)}50%{transform:translateY(-5px)}}
    @keyframes cfOrbPulse{0%,100%{transform:scale(1);opacity:.9}50%{transform:scale(1.08);opacity:1}}
    @keyframes cfOrbSpin{to{transform:rotate(360deg)}}
    #cf-chat-btn{position:fixed;bottom:84px;right:22px;z-index:9998;width:56px;height:56px;background:#fff;border:none;border-radius:16px;box-shadow:0 8px 24px rgba(0,0,0,.55);cursor:pointer;display:flex;align-items:center;justify-content:center;padding:6px;transition:transform .25s cubic-bezier(.22,1,.36,1),box-shadow .25s ease;animation:cfAiFloat 3.5s ease-in-out infinite}
    #cf-chat-btn:hover{transform:translateY(-4px) scale(1.05);box-shadow:0 12px 28px rgba(78,24,168,.45)}
    #cf-chat-btn:active{transform:scale(.96)}
    #cf-chat-btn svg{width:100%;height:100%;overflow:visible}
    #cf-chat-box{position:fixed;bottom:150px;right:22px;z-index:9999;width:360px;max-width:calc(100vw - 32px);height:480px;max-height:calc(100vh - 180px);background:#11151f;border:1px solid #262c3d;border-radius:16px;box-shadow:0 14px 36px rgba(0,0,0,.8);display:none;flex-direction:column;overflow:hidden;font-family:inherit}
    #cf-chat-box.open{display:flex}
    #cf-chat-box.fullscreen{width:100vw;height:100vh;max-width:none;max-height:none;right:0;bottom:0;border-radius:0}
    #cf-chat-header{background:#171c29;padding:10px 12px;display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #262c3d;color:#fff;font-weight:600;font-size:14px;gap:6px}
    #cf-chat-header-title{display:flex;align-items:center;gap:7px;min-width:0}
    #cf-chat-header-title svg{flex:0 0 auto}
    .cf-hbtn{background:none;border:none;color:#9ca3af;font-size:16px;line-height:1;cursor:pointer;padding:4px 5px;border-radius:8px;flex:0 0 auto}
    .cf-hbtn:hover{color:#fff;background:#232a3d}
    .cf-hbtn.active{color:#7cd4ff}
    #cf-chat-close:hover{color:#fff}
    #cf-drawer{position:absolute;top:0;left:0;bottom:0;width:250px;max-width:80%;background:#0d1119;border-right:1px solid #262c3d;z-index:5;transform:translateX(-102%);transition:transform .25s ease;display:flex;flex-direction:column;padding:12px;gap:10px;overflow-y:auto}
    #cf-drawer.open{transform:translateX(0)}
    #cf-new-chat{background:linear-gradient(135deg,#7c3aed,#4e18a8);color:#fff;border:none;border-radius:20px;padding:9px 14px;font-weight:700;font-size:13px;cursor:pointer;width:100%}
    .cf-drawer-h{color:#8b93a7;font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;margin:6px 0 2px}
    #cf-sessions{display:flex;flex-direction:column;gap:4px;max-height:130px;overflow-y:auto}
    .cf-session{display:flex;align-items:center;gap:6px;background:#161c2a;border:1px solid #232a3d;border-radius:9px;padding:7px 9px;color:#d1d5db;font-size:12.5px;cursor:pointer}
    .cf-session.active{border-color:#7c3aed;color:#fff}
    .cf-session span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .cf-session .cf-sdel{background:none;border:none;color:#6b7280;cursor:pointer;font-size:13px;padding:2px}
    .cf-session .cf-sdel:hover{color:#ef4444}
    #cf-memory-box{background:#161c2a;border:1px solid #232a3d;border-radius:9px;padding:8px;font-size:12px;color:#d1d5db}
    #cf-memory-box b{color:#a78bfa}
    #cf-clear-memory{background:none;border:1px solid #ef4444;color:#ef4444;border-radius:14px;padding:4px 10px;font-size:11px;cursor:pointer;margin-top:6px;width:100%}
    .cf-vrow{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;color:#d1d5db}
    .cf-switch{position:relative;width:36px;height:20px;flex:0 0 auto}
    .cf-switch input{opacity:0;width:0;height:0}
    .cf-switch i{position:absolute;inset:0;background:#232a3d;border-radius:20px;transition:.2s;cursor:pointer}
    .cf-switch i:before{content:"";position:absolute;width:14px;height:14px;left:3px;top:3px;background:#9ca3af;border-radius:50%;transition:.2s}
    .cf-switch input:checked + i{background:#7c3aed}
    .cf-switch input:checked + i:before{transform:translateX(16px);background:#fff}
    #cf-chat-messages{flex:1;padding:12px;overflow-y:auto;display:flex;flex-direction:column;gap:10px;font-size:13.5px;line-height:1.45}
    #cf-welcome{margin:auto;text-align:center;padding:10px}
    #cf-welcome .cf-orb-static{width:64px;height:64px;margin:0 auto 12px;border-radius:50%;background:conic-gradient(from 0deg,#4e18a8,#7c3aed,#22d3ee,#4e18a8);animation:cfOrbSpin 6s linear infinite;display:flex;align-items:center;justify-content:center}
    #cf-welcome .cf-orb-static svg{width:30px;height:30px}
    #cf-welcome h4{margin:0 0 4px;color:#fff;font-size:15px}
    #cf-welcome p{margin:0 0 12px;color:#9ca3af;font-size:12.5px}
    .cf-pgrid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    .cf-pcard{background:#171c29;border:1px solid #262c3d;border-radius:11px;padding:10px 8px;color:#e5e7eb;font-size:11.5px;line-height:1.3;cursor:pointer;text-align:left}
    .cf-pcard:hover{border-color:#7c3aed}
    .cf-msg{padding:9px 12px;border-radius:11px;max-width:88%;word-wrap:break-word}
    .cf-msg.bot{background:#1c2232;color:#e5e7eb;align-self:flex-start;border-bottom-left-radius:3px}
    .cf-msg.user{background:#4e18a8;color:#fff;align-self:flex-end;border-bottom-right-radius:3px}
    .cf-msg-img{max-width:100%;border-radius:8px;margin-bottom:6px;display:block}
    .cf-line{margin:2px 0}
    .cf-h3{font-weight:700;color:#fff;margin:7px 0 3px;font-size:13.5px}
    .cf-bullet{display:flex;gap:6px;margin:3px 0}
    .cf-dot-bullet{color:#7c3aed;flex:0 0 auto}
    .cf-link{color:#7cd4ff;text-decoration:underline}
    .cf-action{display:inline-flex;align-items:center;gap:4px;background:linear-gradient(135deg,#b8860b,#f5b800);color:#111;font-weight:700;padding:3px 10px;border-radius:14px;text-decoration:none;margin:2px 2px 2px 0;font-size:12px}
    .cf-sug{display:inline-block;background:#232a3d;border:1px solid #34405a;color:#bcd0ff;border-radius:14px;padding:4px 10px;margin:2px 3px 2px 0;font-size:12px;cursor:pointer}
    .cf-sug:hover{border-color:#7c3aed}
    .cf-cards{display:flex;flex-direction:column;gap:8px;margin-top:8px}
    .cf-mcard{display:flex;gap:9px;background:#151a28;border:1px solid #262c3d;border-radius:11px;padding:8px}
    .cf-mcard-poster{width:60px;height:90px;object-fit:cover;border-radius:7px;flex:0 0 auto;background:#1a1a1a}
    .cf-mcard-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
    .cf-mcard-title{color:#fff;font-weight:700;font-size:12.5px;line-height:1.25}
    .cf-mcard-sub{color:#9ca3af;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .cf-status{display:inline-block;font-size:9.5px;font-weight:800;padding:1px 7px;border-radius:9px;text-transform:uppercase;letter-spacing:.04em}
    .cf-status.free{background:#14532d;color:#86efac}
    .cf-status.vip{background:#78350f;color:#fcd34d}
    .cf-status.soon{background:#1e3a8a;color:#93c5fd}
    .cf-mcard-btns{display:flex;gap:6px;margin-top:4px;flex-wrap:wrap}
    .cf-mbtn{display:inline-block;background:#ff2d2d;color:#fff;font-weight:700;font-size:11px;padding:4px 10px;border-radius:9px;text-decoration:none;border:none;cursor:pointer}
    .cf-mbtn.trailer{background:#232a3d;color:#fcd34d}
    .cf-trailer{margin-top:8px}
    .cf-trailer-frame{position:relative;width:100%;aspect-ratio:16/9;background:#000;border-radius:10px;overflow:hidden}
    .cf-trailer-frame iframe,.cf-trailer-frame video{position:absolute;inset:0;width:100%;height:100%;border:0}
    .cf-trailer-btns{display:flex;gap:6px;margin-top:6px;flex-wrap:wrap}
    .cf-wa-btn{display:inline-flex;align-items:center;gap:6px;background:#25D366;color:#08310f;font-weight:800;font-size:12px;padding:6px 12px;border-radius:16px;text-decoration:none;margin-top:8px}
    .cf-nav-pill{display:flex;align-items:center;gap:8px;background:#232a3d;border:1px solid #7c3aed;border-radius:14px;padding:6px 10px;margin-top:8px;font-size:12px;color:#e5e7eb}
    .cf-nav-pill b{color:#c4b5fd}
    .cf-nav-cancel{background:none;border:1px solid #6b7280;color:#9ca3af;border-radius:12px;padding:2px 9px;font-size:11px;cursor:pointer}
    .cf-replay{background:none;border:none;color:#6b7280;font-size:11px;cursor:pointer;padding:2px 4px;margin-top:2px}
    .cf-replay:hover{color:#7cd4ff}
    #cf-thumb{display:none;align-items:center;gap:7px;padding:6px 10px;background:#171c29;border-bottom:1px solid #262c3d}
    #cf-thumb img{width:34px;height:34px;object-fit:cover;border-radius:6px}
    #cf-thumb span{color:#9ca3af;font-size:11.5px;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    #cf-thumb button{background:none;border:none;color:#9ca3af;cursor:pointer;font-size:14px}
    #cf-chat-form{display:flex;align-items:center;gap:6px;padding:10px;border-top:1px solid #262c3d;background:#141926}
    #cf-attach{background:none;border:none;color:#9ca3af;font-size:17px;cursor:pointer;padding:4px}
    #cf-attach:hover{color:#fff}
    #cf-chat-input{flex:1;background:#1c2232;border:1px solid #2a3247;color:#fff;border-radius:20px;padding:9px 13px;font-size:13px;outline:none;min-width:0}
    #cf-chat-input:focus{border-color:#7c3aed}
    #cf-chat-voice{background:none;border:none;color:#9ca3af;font-size:16px;cursor:pointer;padding:4px}
    #cf-chat-voice.listening{color:#22c55e;animation:cfOrbPulse 1.2s ease-in-out infinite}
    #cf-chat-send{background:linear-gradient(135deg,#7c3aed,#4e18a8);color:#fff;border:none;border-radius:18px;padding:8px 14px;font-weight:700;font-size:12.5px;cursor:pointer}
    #cf-chat-send:disabled{opacity:.5}
    #cf-overlay{position:fixed;inset:0;z-index:10001;background:rgba(8,13,26,.95);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);display:none;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:24px;color:#fff}
    #cf-overlay.open{display:flex}
    #cf-orb{width:130px;height:130px;border-radius:50%;position:relative;background:conic-gradient(from 0deg,#4e18a8,#7c3aed,#22d3ee,#4e18a8);animation:cfOrbSpin 8s linear infinite;filter:blur(1px)}
    #cf-orb:before{content:"";position:absolute;inset:12px;border-radius:50%;background:rgba(8,13,26,.92)}
    #cf-orb.listening{animation:cfOrbSpin 2.5s linear infinite,cfOrbPulse 1.3s ease-in-out infinite}
    #cf-orb.speaking{animation:cfOrbSpin 3.5s linear infinite,cfOrbPulse .8s ease-in-out infinite}
    #cf-ov-status{font-size:13px;color:#9ca3af}
    #cf-ov-transcript{font-size:16px;color:#fff;text-align:center;max-width:560px;min-height:24px}
    #cf-ov-reply{font-size:13.5px;color:#c7cdd9;text-align:center;max-width:600px;max-height:26vh;overflow-y:auto;line-height:1.5}
    #cf-ov-cards{width:100%;max-width:420px;max-height:30vh;overflow-y:auto}
    .cf-ov-row{display:flex;gap:12px;align-items:center}
    #cf-ov-mic{width:62px;height:62px;border-radius:50%;border:2px solid #7c3aed;background:#171c29;color:#c4b5fd;font-size:24px;cursor:pointer}
    #cf-ov-mic.listening{background:#7c3aed;color:#fff;animation:cfOrbPulse 1.1s ease-in-out infinite}
    #cf-ov-text{background:none;border:1px solid #34405a;color:#9ca3af;border-radius:18px;padding:7px 16px;font-size:12.5px;cursor:pointer}
    #cf-ov-close{position:absolute;top:18px;right:20px;background:none;border:none;color:#9ca3af;font-size:22px;cursor:pointer}
    @media (max-width:640px){
      #cf-chat-btn{bottom:132px;right:16px;width:52px;height:52px}
      #cf-chat-box{bottom:196px;right:12px}
    }
  `;
  document.head.appendChild(style);

  var SPARKLE = '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="cfGemGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#8b5cf6"/><stop offset="50%" stop-color="#22d3ee"/><stop offset="100%" stop-color="#4e18a8"/></linearGradient></defs><path fill="url(#cfGemGrad)" d="M12 2c.6 4.8 2.4 7.4 7.2 8-4.8.6-6.6 3.2-7.2 8-.6-4.8-2.4-7.4-7.2-8 4.8-.6 6.6-3.2 7.2-8z"/><path fill="url(#cfGemGrad)" d="M19 14c.3 2.4 1.2 3.7 3.6 4-2.4.3-3.3 1.6-3.6 4-.3-2.4-1.2-3.7-3.6-4 2.4-.3 3.3-1.6 3.6-4z" opacity=".85"/></svg>';

  /* ========================= Gemini UI, Drawer & Cards ========================= */
  var btn = document.createElement('button');
  btn.id = 'cf-chat-btn';
  btn.type = 'button';
  btn.setAttribute('aria-label', 'Open Camaflix AI');
  btn.title = 'Camaflix AI - tap to chat, hold for voice';
  btn.innerHTML = SPARKLE;

  var box = document.createElement('div');
  box.id = 'cf-chat-box';
  box.innerHTML = `
    <button id="cf-drawer-backdrop" style="display:none;position:absolute;inset:0;z-index:4;background:rgba(0,0,0,.45);border:none" aria-hidden="true"></button>
    <div id="cf-drawer">
      <button id="cf-new-chat" type="button">+ New Chat</button>
      <div class="cf-drawer-h">Recent chats</div>
      <div id="cf-sessions"></div>
      <div class="cf-drawer-h">\uD83E\uDDEE Saved memory</div>
      <div id="cf-memory-box"></div>
      <button id="cf-clear-memory" type="button">Clear Memory</button>
      <div class="cf-drawer-h">Voice settings</div>
      <div class="cf-vrow"><span>Female Voice TTS</span><label class="cf-switch"><input type="checkbox" id="cf-tts-toggle"><i></i></label></div>
      <div class="cf-vrow"><span>"Hey Camaflix" wake word</span><label class="cf-switch"><input type="checkbox" id="cf-wakeword-toggle"><i></i></label></div>
    </div>
    <div id="cf-chat-header">
      <div id="cf-chat-header-title">
        <button class="cf-hbtn" id="cf-drawer-btn" title="Menu" aria-label="Menu">\u2630</button>
        ${SPARKLE.replace('id="cfGemGrad"', 'id="cfGemGrad2"')}
        <span>Camaflix AI</span>
      </div>
      <div style="display:flex;align-items:center">
        <button class="cf-hbtn" id="cf-chat-speak" title="Read replies aloud">\uD83D\uDD08</button>
        <button class="cf-hbtn" id="cf-voice-overlay-btn" title="Voice mode" aria-label="Voice mode">\uD83C\uDF99</button>
        <button class="cf-hbtn" id="cf-chat-expand" title="Full screen">\u2922</button>
        <button class="cf-hbtn" id="cf-chat-close" title="Close">\u2715</button>
      </div>
    </div>
    <div id="cf-chat-messages">
      <div id="cf-welcome">
        <div class="cf-orb-static">${SPARKLE.replace('id="cfGemGrad"', 'id="cfGemGrad3"')}</div>
        <h4 id="cf-welcome-title">Hi there! What are we watching?</h4>
        <p>Ask me anything - or send a screenshot and I'll name that movie.</p>
        <div class="cf-pgrid">
          <button type="button" class="cf-pcard" data-q="Guess a movie from this plot: a man wakes up with no memory in Kigali">\uD83D\uDD0D Guess a movie from plot or photo</button>
          <button type="button" class="cf-pcard" data-q="Top action movies by Rocky Kimomo">\uD83D\uDD25 Top action by Rocky</button>
          <button type="button" class="cf-pcard" data-q="Resume what I was watching">\u25B6 Resume what I was watching</button>
          <button type="button" class="cf-pcard" data-q="Cheer me up with a comedy">\uD83D\uDE02 Cheer me up with a comedy</button>
        </div>
      </div>
    </div>
    <div id="cf-thumb"><img alt=""><span>Screenshot ready - add a question or just send</span><button type="button" id="cf-thumb-remove" title="Remove">\u2715</button></div>
    <form id="cf-chat-form">
      <button id="cf-attach" type="button" title="Attach image / screenshot" aria-label="Attach image">\uD83D\uDCF7</button>
      <input type="file" id="cf-image-input" accept="image/*" hidden>
      <input id="cf-chat-input" type="text" maxlength="1000" placeholder="Ask anything, or send a screenshot..." autocomplete="off" />
      <button id="cf-chat-voice" type="button" aria-label="Voice input" title="Voice input">\uD83C\uDF99</button>
      <button id="cf-chat-send" type="submit">Send</button>
    </form>
  `;

  document.body.appendChild(btn);
  document.body.appendChild(box);

  var messages = document.getElementById('cf-chat-messages');
  var form = document.getElementById('cf-chat-form');
  var input = document.getElementById('cf-chat-input');
  var sendBtn = document.getElementById('cf-chat-send');
  var voiceBtn = document.getElementById('cf-chat-voice');
  var speakBtn = document.getElementById('cf-chat-speak');
  var closeBtn = document.getElementById('cf-chat-close');
  var expandBtn = document.getElementById('cf-chat-expand');
  var drawer = document.getElementById('cf-drawer');
  var drawerBtn = document.getElementById('cf-drawer-btn');
  var drawerBackdrop = document.getElementById('cf-drawer-backdrop');
  var newChatBtn = document.getElementById('cf-new-chat');
  var sessionsEl = document.getElementById('cf-sessions');
  var memoryEl = document.getElementById('cf-memory-box');
  var clearMemoryBtn = document.getElementById('cf-clear-memory');
  var ttsToggle = document.getElementById('cf-tts-toggle');
  var wakeToggle = document.getElementById('cf-wakeword-toggle');
  var overlayBtn = document.getElementById('cf-voice-overlay-btn');
  var thumbBar = document.getElementById('cf-thumb');
  var thumbImg = thumbBar.querySelector('img');
  var attachBtn = document.getElementById('cf-attach');
  var imageInput = document.getElementById('cf-image-input');

  function welcomeTitle() {
    var m = getUserMemory();
    var el = document.getElementById('cf-welcome-title');
    if (el && m.name) el.textContent = 'Hello, ' + m.name + '! What are we watching?';
  }

  /* ------------------------------ renderers ------------------------------ */
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function mdInline(s) {
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, txt, href) {
      if (/^\/[A-Za-z0-9\-._~\/]*$/.test(href) || /^https:\/\/[^\s]+$/.test(href)) {
        var cls = /^[\u25B6\u2B07]/.test(txt) ? ' class="cf-action"' : ' class="cf-link"';
        return '<a href="' + href + '"' + cls + '>' + txt + '</a>';
      }
      return txt;
    });
    return s;
  }

  function renderBotHtml(text) {
    var lines = escapeHtml(text).split('\n');
    var out = [];
    var tryAsk = false;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i];
      var t = line.trim();
      if (!t) continue;
      if (/^#{2,4}\s+/.test(t)) {
        tryAsk = false;
        out.push('<div class="cf-h3">' + mdInline(t.replace(/^#{2,4}\s+/, '')) + '</div>');
      } else if (/^[-*]\s+/.test(t)) {
        var body = t.replace(/^[-*]\s+/, '');
        if (tryAsk) out.push('<div class="cf-sug" data-q="' + escapeHtml(body.replace(/\*\*/g, '')) + '">' + mdInline(body) + '</div>');
        else out.push('<div class="cf-bullet"><span class="cf-dot-bullet">\u2022</span><span>' + mdInline(body) + '</span></div>');
      } else {
        tryAsk = /^try asking\b/i.test(t);
        out.push('<div class="cf-line">' + mdInline(t) + '</div>');
      }
    }
    return out.join('');
  }

  function statusPill(c) {
    var cls = c.is_coming_soon ? 'soon' : (c.is_vip ? 'vip' : 'free');
    var label = c.is_coming_soon ? 'Coming Soon' : (c.is_vip ? 'VIP' : 'Free');
    return '<span class="cf-status ' + cls + '">' + label + '</span>';
  }

  function renderCard(c) {
    return '<div class="cf-mcard" data-slug="' + escapeHtml(c.slug) + '">'
      + '<img class="cf-mcard-poster" src="' + escapeHtml(c.poster_url) + '" alt="' + escapeHtml(c.title) + ' poster" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=\'/icon-192.png\'">'
      + '<div class="cf-mcard-body">'
      + '<span class="cf-mcard-title">' + escapeHtml(c.title) + '</span>'
      + '<span class="cf-mcard-sub">' + escapeHtml(c.interpreter) + ' \u2022 ' + escapeHtml(c.year || '') + ' ' + (c.type === 'series' ? 'Series' : 'Movie') + ' ' + statusPill(c) + '</span>'
      + '<div class="cf-mcard-btns">'
      + '<a class="cf-mbtn" href="' + escapeHtml(c.watch_url) + '">\u25B6 Watch</a>'
      + (c.trailer_url ? '<button type="button" class="cf-mbtn trailer" data-trailer-url="' + escapeHtml(c.trailer_url) + '" data-watch="' + escapeHtml(c.watch_url) + '" data-title="' + escapeHtml(c.title) + '">\uD83C\uDFAC Trailer</button>' : '')
      + '</div><div class="cf-trailer"></div>'
      + '</div></div>';
  }

  function renderCards(list) {
    if (!Array.isArray(list) || !list.length) return '';
    var html = '<div class="cf-cards">';
    for (var i = 0; i < list.length; i++) html += renderCard(list[i]);
    return html + '</div>';
  }

  function appendMessage(text, sender, imageDataUrl) {
    var welcome = document.getElementById('cf-welcome');
    if (welcome) welcome.remove();
    var div = document.createElement('div');
    div.className = 'cf-msg ' + sender;
    if (sender === 'bot') {
      div.innerHTML = renderBotHtml(text);
      var rp = document.createElement('button');
      rp.type = 'button';
      rp.className = 'cf-replay';
      rp.title = 'Replay aloud';
      rp.textContent = '\uD83D\uDD0A replay';
      rp.addEventListener('click', function () { speakText(text); });
      div.appendChild(rp);
    } else {
      if (imageDataUrl) {
        var im = document.createElement('img');
        im.className = 'cf-msg-img';
        im.src = imageDataUrl;
        im.alt = 'sent screenshot';
        div.appendChild(im);
      }
      var span = document.createElement('span');
      span.textContent = text;
      div.appendChild(span);
    }
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
    return div;
  }

  /* ---------------------- trailer / whatsapp / navigate ---------------------- */
  function destroyTrailers(except) {
    document.querySelectorAll('.cf-trailer').forEach(function (t) {
      if (except && t === except) return;
      t.innerHTML = '';
    });
  }

  function youtubeEmbed(url) {
    var m = String(url).match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/);
    return m ? 'https://www.youtube.com/embed/' + m[1] + '?autoplay=1&rel=0' : null;
  }

  function trailerOpen() { return !!document.querySelector('.cf-trailer-frame'); }

  function mountTrailer(host, url, watchUrl, title) {
    if (!host || !url) return;
    stopSpeaking();
    destroyTrailers(host);
    pauseWake();
    var frame = '<div class="cf-trailer-frame">';
    var embed = youtubeEmbed(url);
    if (embed) frame += '<iframe src="' + escapeHtml(embed) + '" allow="autoplay; fullscreen; encrypted-media" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>';
    else if (/\.mp4(\?|$)/i.test(url)) frame += '<video src="' + escapeHtml(url) + '" controls autoplay playsinline></video>';
    else frame += '<video src="' + escapeHtml(url) + '" controls playsinline></video>';
    frame += '</div>';
    host.innerHTML = frame
      + '<div class="cf-trailer-btns">'
      + '<button type="button" class="cf-mbtn trailer" data-close-trailer="1">\u2715 Close Trailer</button>'
      + '<a class="cf-mbtn" href="' + escapeHtml(watchUrl) + '">\u25B6 Watch Full Movie</a>'
      + '</div>';
  }

  function requestWhatsAppBtn(movie) {
    var a = document.createElement('a');
    a.className = 'cf-wa-btn';
    a.target = '_blank';
    a.rel = 'noopener';
    a.href = 'https://wa.me/250798373539?text=' + encodeURIComponent('Muraho Camaflix! Nasaba "' + movie + '" muri Camaflix Films. Mubashimbikize?');
    a.innerHTML = '\uD83D\uDCF2 Request "' + escapeHtml(movie) + '" on WhatsApp';
    return a;
  }

  function showNavigate(label, url) {
    var pill = document.createElement('div');
    pill.className = 'cf-nav-pill';
    pill.innerHTML = '<b>' + escapeHtml(label) + '</b>';
    var cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'cf-nav-cancel';
    cancel.textContent = 'Cancel';
    pill.appendChild(cancel);
    messages.appendChild(pill);
    messages.scrollTop = messages.scrollHeight;
    speakText(label.replace(/\.\.\.$/, ''));
    var timer = setTimeout(function () { location.href = url; }, 1200);
    cancel.addEventListener('click', function () { clearTimeout(timer); pill.remove(); });
  }

  /* ========================= Image Compression & Upload ========================= */
  var pendingImage = null; // { mimeType, data, dataUrl }

  function compressImage(file, cb) {
    var reader = new FileReader();
    reader.onload = function () {
      var img = new Image();
      img.onload = function () {
        var max = 1024;
        var w = img.width, h = img.height;
        if (w > max || h > max) {
          var r = Math.min(max / w, max / h);
          w = Math.round(w * r); h = Math.round(h * r);
        }
        var canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        var dataUrl = canvas.toDataURL('image/jpeg', 0.8);
        cb({ mimeType: 'image/jpeg', data: dataUrl.split(',')[1] || '', dataUrl: dataUrl });
      };
      img.onerror = function () { cb(null); };
      img.src = reader.result;
    };
    reader.onerror = function () { cb(null); };
    reader.readAsDataURL(file);
  }

  function setPendingImage(img) {
    pendingImage = img;
    if (img) { thumbImg.src = img.dataUrl; thumbBar.style.display = 'flex'; }
    else thumbBar.style.display = 'none';
  }

  attachBtn.addEventListener('click', function () { imageInput.click(); });
  imageInput.addEventListener('change', function () {
    var f = imageInput.files && imageInput.files[0];
    imageInput.value = '';
    if (!f || !/^image\//.test(f.type)) return;
    compressImage(f, function (img) { if (img) setPendingImage(img); });
  });
  document.getElementById('cf-thumb-remove').addEventListener('click', function () { setPendingImage(null); });
  input.addEventListener('paste', function (e) {
    var items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    for (var i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.indexOf('image/') === 0) {
        var f = items[i].getAsFile();
        if (f) { e.preventDefault(); compressImage(f, function (img) { if (img) setPendingImage(img); }); }
        return;
      }
    }
  });

  /* ============================ TTS & Speech Recognition ============================ */
  var ttsEnabled = lsGet(TTS_KEY, '1') !== '0';
  var femaleVoice = null;
  var ttsSpeaking = false;

  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    var voices = window.speechSynthesis.getVoices() || [];
    var wanted = ['google uk english female', 'google us english', 'aria', 'jenny', 'emma', 'ava', 'samantha', 'victoria', 'zira', 'susan', 'karen', 'moira', 'tessa', 'fiona'];
    for (var i = 0; i < voices.length; i++) {
      var n = (voices[i].name || '').toLowerCase();
      if (wanted.indexOf(n) !== -1) { femaleVoice = voices[i]; return; }
    }
    for (var j = 0; j < voices.length; j++) {
      var nm = (voices[j].name || '').toLowerCase();
      if (/^en([-_]|$)/i.test(voices[j].lang || '') && (nm.indexOf('female') !== -1 || nm.indexOf('natural') !== -1)) { femaleVoice = voices[j]; return; }
    }
    for (var k = 0; k < voices.length; k++) if (/^en([-_]|$)/i.test(voices[k].lang || '')) { femaleVoice = voices[k]; return; }
    femaleVoice = voices[0] || null;
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    window.speechSynthesis.onvoiceschanged = pickVoice;
  }

  function speakPlain(text) {
    return String(text)
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[\u2190-\u2BFF\u2600-\u27BF]/g, '')
      .replace(/[\uD800-\uDFFF]/g, '')
      .replace(/[#*_>`~|]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 600);
  }

  function speakText(text, onend) {
    if (!ttsEnabled || !('speechSynthesis' in window)) { if (onend) onend(); return; }
    try {
      window.speechSynthesis.cancel();
      var plain = speakPlain(text);
      if (!plain) { if (onend) onend(); return; }
      var u = new SpeechSynthesisUtterance(plain);
      if (femaleVoice) u.voice = femaleVoice;
      u.lang = (femaleVoice && femaleVoice.lang) || (navigator && navigator.language) || 'en-US';
      u.rate = 1.02;
      u.pitch = 1.04;
      u.onstart = function () { ttsSpeaking = true; setOrbState('speaking'); };
      u.onend = function () { ttsSpeaking = false; setOrbState('idle'); if (onend) onend(); };
      u.onerror = function () { ttsSpeaking = false; setOrbState('idle'); if (onend) onend(); };
      window.speechSynthesis.speak(u);
    } catch (eTTS) { ttsSpeaking = false; if (onend) onend(); }
  }

  function stopSpeaking() {
    if ('speechSynthesis' in window) { try { window.speechSynthesis.cancel(); } catch (eSC) {} }
    ttsSpeaking = false;
    setOrbState('idle');
  }

  function setSpeakBtn() {
    speakBtn.classList.toggle('active', ttsEnabled);
    speakBtn.textContent = ttsEnabled ? '\uD83D\uDD0A' : '\uD83D\uDD08';
    speakBtn.title = ttsEnabled ? 'Female voice replies: ON' : 'Read replies aloud';
  }
  speakBtn.addEventListener('click', function () {
    ttsEnabled = !ttsEnabled;
    lsSet(TTS_KEY, ttsEnabled ? '1' : '0');
    if (!ttsEnabled) stopSpeaking();
    setSpeakBtn();
    if (ttsToggle) ttsToggle.checked = ttsEnabled;
  });

  /* one SpeechRecognition at a time: inline mic, overlay, or wake word */
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var activeRecog = null;
  var listening = false;

  function newRecog(onText, onEnd, continuous) {
    if (!SR) return null;
    var r;
    try { r = new SR(); } catch (eSR0) { return null; }
    r.lang = (navigator && navigator.language) || 'en-US';
    r.interimResults = true;
    r.maxAlternatives = 1;
    r.continuous = !!continuous;
    r.addEventListener('result', function (ev) {
      var t = '';
      for (var i = 0; i < ev.results.length; i++) t += (ev.results[i] && ev.results[i][0] && ev.results[i][0].transcript) || '';
      if (onText) onText(t.trim());
    });
    r.addEventListener('end', function () { if (onEnd) onEnd(); });
    r.addEventListener('error', function () { if (onEnd) onEnd(); });
    return r;
  }

  function stopListening() {
    listening = false;
    if (activeRecog) { try { activeRecog.stop(); } catch (eSR1) {} activeRecog = null; }
    voiceBtn.classList.remove('listening');
    if (ovMic) ovMic.classList.remove('listening');
  }

  /* ============================== Voice Overlay ============================== */
  var overlay = document.createElement('div');
  overlay.id = 'cf-overlay';
  overlay.innerHTML = `
    <button id="cf-ov-close" title="Close">\u2715</button>
    <div id="cf-orb"></div>
    <div id="cf-ov-status">Tap the mic and speak</div>
    <div id="cf-ov-transcript"></div>
    <div id="cf-ov-reply"></div>
    <div id="cf-ov-cards"></div>
    <div class="cf-ov-row">
      <button id="cf-ov-mic" title="Talk / interrupt">\uD83C\uDFA4</button>
      <button id="cf-ov-text" type="button">Switch to text</button>
    </div>
  `;
  document.body.appendChild(overlay);

  var orb = document.getElementById('cf-orb');
  var ovStatus = document.getElementById('cf-ov-status');
  var ovTranscript = document.getElementById('cf-ov-transcript');
  var ovReply = document.getElementById('cf-ov-reply');
  var ovCards = document.getElementById('cf-ov-cards');
  var ovMic = document.getElementById('cf-ov-mic');

  function setOrbState(state) {
    if (!orb) return;
    orb.classList.remove('listening', 'speaking');
    if (state) orb.classList.add(state);
  }

  var lastSent = '';

  function openOverlay() {
    stopSpeaking();
    stopListening();
    overlay.classList.add('open');
    setOrbState('idle');
    ovStatus.textContent = 'Tap the mic and speak';
    overlayVoiceTurn();
  }
  function closeOverlay() {
    overlay.classList.remove('open');
    stopSpeaking();
    stopListening();
    resumeWake();
  }

  function overlayVoiceTurn() {
    if (!SR) { ovStatus.textContent = 'Voice is not supported in this browser'; return; }
    stopListening();
    pauseWake();
    var r = newRecog(
      function (t) { ovTranscript.textContent = t; },
      function () {
        listening = false;
        ovMic.classList.remove('listening');
        setOrbState('idle');
        var said = ovTranscript.textContent.trim();
        if (said && said !== lastSent) { lastSent = said; sendToAI(said, true); }
      },
      false
    );
    if (!r) { ovStatus.textContent = 'Voice is not supported in this browser'; return; }
    activeRecog = r;
    try {
      r.start();
      listening = true;
      ovMic.classList.add('listening');
      ovStatus.textContent = 'Listening...';
      setOrbState('listening');
    } catch (eOV) { listening = false; }
  }

  ovMic.addEventListener('click', function () {
    if (ttsSpeaking) { stopSpeaking(); overlayVoiceTurn(); return; }
    if (listening) { stopListening(); setOrbState('idle'); return; }
    overlayVoiceTurn();
  });
  document.getElementById('cf-ov-text').addEventListener('click', closeOverlay);
  document.getElementById('cf-ov-close').addEventListener('click', closeOverlay);
  overlayBtn.addEventListener('click', openOverlay);

  /* ------------------------------- wake word ------------------------------- */
  var wakeEnabled = lsGet(WAKE_KEY, '0') === '1';
  var wakePaused = false;
  var wakeRecog = null;

  function chime() {
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      var ctx = new Ctx();
      var t0 = ctx.currentTime;
      [[880, 0], [1320, 0.16]].forEach(function (pair) {
        var o = ctx.createOscillator();
        var g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = pair[0];
        g.gain.setValueAtTime(0.0001, t0 + pair[1]);
        g.gain.exponentialRampToValueAtTime(0.18, t0 + pair[1] + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + pair[1] + 0.22);
        o.connect(g); g.connect(ctx.destination);
        o.start(t0 + pair[1]); o.stop(t0 + pair[1] + 0.25);
      });
      setTimeout(function () { try { ctx.close(); } catch (eAu) {} }, 800);
    } catch (eCh) {}
  }

  function wakeLoop() {
    if (!wakeEnabled || wakePaused || !SR) return;
    if (ttsSpeaking || trailerOpen() || overlay.classList.contains('open') || activeRecog) return;
    if (wakeRecog) { try { wakeRecog.abort(); } catch (eW0) {} wakeRecog = null; }
    wakeRecog = newRecog(
      function (t) {
        if (/\b(hey|ok|okay)\s+camaflix\b/i.test(t)) {
          chime();
          openOverlay();
        }
      },
      function () { wakeRecog = null; setTimeout(wakeLoop, 500); },
      false
    );
    if (!wakeRecog) return;
    try { wakeRecog.start(); } catch (eW1) { wakeRecog = null; }
  }
  function pauseWake() { wakePaused = true; if (wakeRecog) { try { wakeRecog.abort(); } catch (eW2) {} wakeRecog = null; } }
  function resumeWake() { wakePaused = false; if (wakeEnabled) setTimeout(wakeLoop, 600); }
  function setWake(on) {
    wakeEnabled = on;
    lsSet(WAKE_KEY, on ? '1' : '0');
    if (on) resumeWake(); else pauseWake();
  }

  /* ------------------------------ inline mic ------------------------------ */
  if (!SR) voiceBtn.style.display = 'none';
  voiceBtn.addEventListener('click', function () {
    if (!SR) return;
    if (listening) { stopListening(); return; }
    stopListening();
    input.value = '';
    var r = newRecog(
      function (t) { input.value = t; },
      function () {
        listening = false;
        voiceBtn.classList.remove('listening');
        if (input.value.trim() && !input.disabled) {
          if (typeof form.requestSubmit === 'function') form.requestSubmit();
          else form.dispatchEvent(new Event('submit', { cancelable: true }));
        }
      },
      false
    );
    if (!r) return;
    activeRecog = r;
    try {
      r.start();
      listening = true;
      voiceBtn.classList.add('listening');
      pauseWake();
    } catch (eVStart) { listening = false; }
  });

  /* ============================ Drawer & sessions ============================ */
  function renderSessions() {
    sessionsEl.innerHTML = '';
    var list = sessions.slice().sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); }).slice(0, 12);
    for (var i = 0; i < list.length; i++) {
      (function (s) {
        var row = document.createElement('div');
        row.className = 'cf-session' + (s.id === cur.id ? ' active' : '');
        var label = document.createElement('span');
        label.textContent = s.title || 'New chat';
        row.appendChild(label);
        var del = document.createElement('button');
        del.type = 'button';
        del.className = 'cf-sdel';
        del.title = 'Delete chat';
        del.textContent = '\uD83D\uDDD1';
        del.addEventListener('click', function (e) {
          e.stopPropagation();
          sessions = sessions.filter(function (x) { return x.id !== s.id; });
          saveSessions(sessions);
          if (s.id === cur.id) startNewChat();
          else renderSessions();
        });
        row.appendChild(del);
        row.addEventListener('click', function () { switchSession(s.id); });
        sessionsEl.appendChild(row);
      })(list[i]);
    }
  }

  function renderMemory() {
    var m = getUserMemory();
    var bits = [];
    if (m.name) bits.push('Name: <b>' + escapeHtml(m.name) + '</b>');
    if (m.favoriteInterpreter) bits.push('Favorite interpreter: <b>' + escapeHtml(m.favoriteInterpreter) + '</b>');
    if (m.favoriteGenre) bits.push('Favorite genre: <b>' + escapeHtml(m.favoriteGenre) + '</b>');
    memoryEl.innerHTML = bits.length ? bits.join('<br>') : 'Nothing yet - tell me your name or your favorite interpreter and I will remember.';
  }

  function renderThread() {
    messages.querySelectorAll('.cf-msg, .cf-nav-pill').forEach(function (n) { n.remove(); });
    if (!chatHistory.length) {
      var old = document.getElementById('cf-welcome');
      if (old) old.remove();
      buildWelcome();
      return;
    }
    for (var i = 0; i < chatHistory.length; i++) {
      var m = chatHistory[i];
      appendMessage(m.text, m.role === 'user' ? 'user' : 'bot');
    }
  }

  function switchSession(id) {
    persistSession();
    var target = null;
    for (var i = 0; i < sessions.length; i++) if (sessions[i].id === id) target = sessions[i];
    if (!target) return;
    cur = target;
    setCurrentId(cur.id);
    chatHistory = Array.isArray(cur.history) ? cur.history.slice() : [];
    renderThread();
    renderSessions();
    closeDrawer();
  }

  function startNewChat() {
    if (chatHistory.length) persistSession();
    cur = { id: 's' + Date.now(), title: 'New chat', ts: Date.now(), history: [] };
    sessions.push(cur);
    setCurrentId(cur.id);
    chatHistory = [];
    renderThread();
    renderSessions();
    closeDrawer();
  }

  function buildWelcome() {
    var w = document.createElement('div');
    w.id = 'cf-welcome';
    w.innerHTML = `
      <div class="cf-orb-static">${SPARKLE.replace('id="cfGemGrad"', 'id="cfGemGrad4"')}</div>
      <h4 id="cf-welcome-title">Hi there! What are we watching?</h4>
      <p>Ask me anything - or send a screenshot and I'll name that movie.</p>
      <div class="cf-pgrid">
        <button type="button" class="cf-pcard" data-q="Guess a movie from this plot: a man wakes up with no memory in Kigali">\uD83D\uDD0D Guess a movie from plot or photo</button>
        <button type="button" class="cf-pcard" data-q="Top action movies by Rocky Kimomo">\uD83D\uDD25 Top action by Rocky</button>
        <button type="button" class="cf-pcard" data-q="Resume what I was watching">\u25B6 Resume what I was watching</button>
        <button type="button" class="cf-pcard" data-q="Cheer me up with a comedy">\uD83D\uDE02 Cheer me up with a comedy</button>
      </div>`;
    messages.appendChild(w);
    welcomeTitle();
  }

  function openDrawer() { drawer.classList.add('open'); drawerBackdrop.style.display = 'block'; renderSessions(); renderMemory(); }
  function closeDrawer() { drawer.classList.remove('open'); drawerBackdrop.style.display = 'none'; }
  drawerBtn.addEventListener('click', function () {
    if (drawer.classList.contains('open')) closeDrawer(); else openDrawer();
  });
  drawerBackdrop.addEventListener('click', closeDrawer);
  newChatBtn.addEventListener('click', startNewChat);
  clearMemoryBtn.addEventListener('click', function () { lsDel(MEMORY_KEY); renderMemory(); welcomeTitle(); });
  ttsToggle.checked = ttsEnabled;
  ttsToggle.addEventListener('change', function () {
    ttsEnabled = ttsToggle.checked;
    lsSet(TTS_KEY, ttsEnabled ? '1' : '0');
    if (!ttsEnabled) stopSpeaking();
    setSpeakBtn();
  });
  wakeToggle.checked = wakeEnabled;
  wakeToggle.addEventListener('change', function () { setWake(wakeToggle.checked); });

  /* ------------------------------ open / close ------------------------------ */
  var pressTimer = null, longPressFired = false;
  btn.addEventListener('pointerdown', function () {
    longPressFired = false;
    pressTimer = setTimeout(function () { longPressFired = true; openOverlay(); }, 550);
  });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
    btn.addEventListener(ev, function () { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } });
  });
  btn.addEventListener('click', function () {
    if (longPressFired) { longPressFired = false; return; }
    box.classList.toggle('open');
    if (box.classList.contains('open')) { input.focus(); welcomeTitle(); }
  });
  closeBtn.addEventListener('click', function () { box.classList.remove('open'); stopSpeaking(); stopListening(); });
  document.addEventListener('pointerdown', function (e) {
    if (!box.classList.contains('open')) return;
    if (box.contains(e.target) || btn.contains(e.target) || overlay.contains(e.target)) return;
    box.classList.remove('open');
    stopSpeaking(); stopListening();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (overlay.classList.contains('open')) closeOverlay();
      else if (box.classList.contains('open')) { box.classList.remove('open'); stopSpeaking(); }
    }
  });
  expandBtn.addEventListener('click', function () {
    box.classList.toggle('fullscreen');
    expandBtn.title = box.classList.contains('fullscreen') ? 'Exit full screen' : 'Full screen';
  });

  messages.addEventListener('click', function (e) {
    var sug = e.target && e.target.closest ? e.target.closest('.cf-sug') : null;
    if (sug && !input.disabled) {
      input.value = sug.getAttribute('data-q') || '';
      if (typeof form.requestSubmit === 'function') form.requestSubmit();
      else form.dispatchEvent(new Event('submit', { cancelable: true }));
      return;
    }
    var pcard = e.target && e.target.closest ? e.target.closest('.cf-pcard') : null;
    if (pcard && !input.disabled) {
      input.value = pcard.getAttribute('data-q') || '';
      if (typeof form.requestSubmit === 'function') form.requestSubmit();
      else form.dispatchEvent(new Event('submit', { cancelable: true }));
      return;
    }
    var tbtn = e.target && e.target.closest ? e.target.closest('[data-trailer-url]') : null;
    if (tbtn) {
      var host = tbtn.closest('.cf-mcard').querySelector('.cf-trailer');
      mountTrailer(host, tbtn.getAttribute('data-trailer-url'), tbtn.getAttribute('data-watch'), tbtn.getAttribute('data-title'));
      return;
    }
    if (e.target && e.target.closest && e.target.closest('[data-close-trailer]')) {
      var frame = e.target.closest('.cf-trailer');
      if (frame) frame.innerHTML = '';
      resumeWake();
    }
  });

  /* ============================== Event Listeners ============================== */
  function sendToAI(text, fromOverlay) {
    if (fromOverlay) {
      ovStatus.textContent = 'Thinking...';
      setOrbState('idle');
    }
    var past = chatHistory.slice(-HISTORY_LIMIT).map(function (m) { return { role: m.role === 'user' ? 'user' : 'model', text: m.text }; });
    var payload = {
      message: text,
      history: past,
      currentPath: (location && location.pathname) || '/',
      userMemory: getUserMemory(),
      continueWatching: getContinueWatching(),
      myList: getMyList()
    };
    if (pendingImage && !fromOverlay) {
      payload.image = { mimeType: pendingImage.mimeType, data: pendingImage.data };
    }

    var loadingMsg = fromOverlay ? null : appendMessage('Thinking...', 'bot');

    fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (d) { return { ok: res.ok, data: d }; }); })
      .then(function (r) {
        var data = r.data || {};
        var reply = (r.ok && data.reply) ? data.reply : (data.error || 'Hmm, that did not go through - say it once more?');
        if (data.memoryUpdate) applyMemoryUpdate(data.memoryUpdate);
        var imgDataUrl = (pendingImage && !fromOverlay) ? pendingImage.dataUrl : null;
        if (pendingImage && !fromOverlay) setPendingImage(null);

        if (fromOverlay) {
          ovStatus.textContent = '';
          ovReply.innerHTML = renderBotHtml(reply);
          ovCards.innerHTML = renderCards(data.cards || []);
          if (data.action && data.action.type === 'request_whatsapp') ovCards.appendChild(requestWhatsAppBtn(data.action.movie));
          var trailerCard = ovCards.querySelector('[data-trailer-url]');
          if (data.action && data.action.type === 'trailer' && data.action.trailer_url && trailerCard) {
            mountTrailer(trailerCard.closest('.cf-mcard').querySelector('.cf-trailer'), data.action.trailer_url, data.action.slug ? ('/watch/' + data.action.slug) : '#', data.action.title || 'Trailer');
          }
          speakText(reply, function () {
            if (overlay.classList.contains('open') && !trailerOpen()) setTimeout(overlayVoiceTurn, 500);
          });
        } else {
          if (loadingMsg) loadingMsg.remove();
          appendMessage(text, 'user', imgDataUrl);
          var bubble = appendMessage(reply, 'bot', null);
          var cardHost = document.createElement('div');
          cardHost.innerHTML = renderCards(data.cards || []);
          while (cardHost.firstChild) bubble.appendChild(cardHost.firstChild);
          if (data.action && data.action.type === 'request_whatsapp') bubble.appendChild(requestWhatsAppBtn(data.action.movie));
          if (data.action && data.action.type === 'trailer' && data.action.trailer_url) {
            var firstCard = bubble.querySelector('.cf-mcard .cf-trailer');
            if (firstCard) mountTrailer(firstCard, data.action.trailer_url, data.action.slug ? ('/watch/' + data.action.slug) : '#', data.action.title || 'Trailer');
          }
          if (data.action && data.action.type === 'navigate' && data.action.url) showNavigate(data.action.label || 'Opening...', data.action.url);
          speakText(reply);
        }

        chatHistory.push({ role: 'user', text: text });
        chatHistory.push({ role: 'model', text: reply });
        if (chatHistory.length === 2) cur.title = text.slice(0, 40);
        persistSession();
        renderSessions();
      })
      .catch(function () {
        var msg = 'Connection hiccup - try that once more.';
        if (fromOverlay) ovStatus.textContent = msg;
        else if (loadingMsg) loadingMsg.innerHTML = renderBotHtml(msg);
      });
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var text = input.value.trim();
    if (!text && !pendingImage) return;
    input.value = '';
    input.disabled = true;
    sendBtn.disabled = true;
    stopSpeaking();
    sendToAI(text || 'What movie is this?', false);
    input.disabled = false;
    sendBtn.disabled = false;
    input.focus();
  });

  /* restore previous thread, or show the welcome screen */
  if (chatHistory.length) {
    for (var ri = 0; ri < chatHistory.length; ri++) {
      var hm = chatHistory[ri];
      appendMessage(hm.text, hm.role === 'user' ? 'user' : 'bot');
    }
  } else {
    buildWelcome();
  }
  welcomeTitle();
  renderSessions();
  renderMemory();
  setSpeakBtn();
  if (wakeEnabled) setTimeout(wakeLoop, 1500);
})();

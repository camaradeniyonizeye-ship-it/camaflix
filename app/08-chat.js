/* Camaflix AI — Gemini-style assistant UI.
   Sections: Style | Storage & Multi-Session Memory | Image Compression & Upload |
   TTS & Speech Recognition | Gemini UI, Drawer & Cards | Voice Overlay | Event Listeners.
   All CSS is injected here; no separate stylesheet needed. */
(function () {
  if (document.getElementById('cf-chat-btn')) return;

  /* ============================================================
     SECTION 1: STYLE (injected, no separate CSS file)
     ============================================================ */
  const style = document.createElement('style');
  style.textContent = `
    #cf-chat-btn {
      position: fixed; bottom: 84px; right: 22px; z-index: 9998;
      width: 56px; height: 56px; background-color: #ffffff; border: none;
      border-radius: 16px; box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
      cursor: pointer; display: flex; align-items: center; justify-content: center;
      padding: 6px; user-select: none; -webkit-user-select: none; touch-action: manipulation;
      transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.25s ease;
      animation: cfAiFloat 3.5s ease-in-out infinite;
    }
    #cf-chat-btn:hover { transform: translateY(-4px) scale(1.05); box-shadow: 0 12px 28px rgba(78, 24, 168, 0.45); }
    #cf-chat-btn:active { transform: scale(0.96); }
    #cf-chat-btn svg { width: 100%; height: 100%; overflow: visible; }
    @keyframes cfAiFloat { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-5px); } }
    @keyframes cfSparklePulse { 0%, 100% { filter: drop-shadow(0 0 3px rgba(29, 86, 216, 0.6)); } 50% { filter: drop-shadow(0 0 9px rgba(158, 0, 126, 0.75)); } }
    #cf-chat-btn .cf-spark-glow { animation: cfSparklePulse 2.6s ease-in-out infinite; }

    #cf-chat-box {
      position: fixed; bottom: 150px; right: 22px; z-index: 9999;
      width: 340px; max-width: calc(100vw - 32px); height: 460px;
      max-height: calc(100vh - 180px); background: #11151f;
      border: 1px solid #262c3d; border-radius: 14px;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.8);
      display: none; flex-direction: column; overflow: hidden; font-family: inherit;
    }
    #cf-chat-box.open { display: flex; }

    #cf-chat-drawer {
      position: absolute; top: 0; left: 0; bottom: 0; width: 250px; z-index: 30;
      background: #0c0f17; border-right: 1px solid #262c3d;
      transform: translateX(-100%); transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1);
      display: flex; flex-direction: column; padding: 12px; gap: 8px; overflow-y: auto;
    }
    #cf-chat-drawer.open { transform: translateX(0); box-shadow: 14px 0 30px rgba(0,0,0,0.6); }
    .cf-drawer-label { font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #6b7280; margin: 6px 2px 0; }
    #cf-drawer-new {
      background: linear-gradient(135deg, #9e007e, #1d56d8); color: #fff; border: none;
      border-radius: 999px; padding: 9px 12px; font-weight: 700; font-size: 13px; cursor: pointer; width: 100%;
    }
    #cf-drawer-sessions { display: flex; flex-direction: column; gap: 2px; max-height: 160px; overflow-y: auto; }
    .cf-session-row {
      display: flex; align-items: center; gap: 6px; padding: 7px 8px; border-radius: 8px;
      color: #cbd5e1; font-size: 12.5px; cursor: pointer;
    }
    .cf-session-row:hover { background: #1c2232; }
    .cf-session-row.active { background: #1c2232; color: #fff; }
    .cf-session-title { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cf-session-del { background: none; border: none; color: #6b7280; cursor: pointer; font-size: 13px; padding: 2px 4px; flex: 0 0 auto; }
    .cf-session-del:hover { color: #f87171; }
    #cf-drawer-memory { font-size: 12px; color: #9ca3af; line-height: 1.5; padding: 4px 2px; }
    #cf-drawer-memory b { color: #e5e7eb; }
    #cf-memory-clear {
      background: #1c2232; color: #f87171; border: 1px solid #2d3548; border-radius: 8px;
      padding: 6px 10px; font-size: 12px; font-weight: 600; cursor: pointer; width: 100%;
    }
    .cf-drawer-toggle-row { display: flex; align-items: center; justify-content: space-between; padding: 7px 2px; font-size: 12.5px; color: #cbd5e1; }
    .cf-switch { position: relative; width: 36px; height: 20px; flex: 0 0 auto; }
    .cf-switch input { opacity: 0; width: 0; height: 0; }
    .cf-switch span { position: absolute; inset: 0; background: #2d3548; border-radius: 999px; cursor: pointer; transition: background 0.2s; }
    .cf-switch span:before { content: ""; position: absolute; width: 14px; height: 14px; border-radius: 50%; left: 3px; top: 3px; background: #fff; transition: transform 0.2s; }
    .cf-switch input:checked + span { background: #1d56d8; }
    .cf-switch input:checked + span:before { transform: translateX(16px); }

    #cf-chat-header {
      background: #171c29; padding: 10px 12px; display: flex; justify-content: space-between;
      align-items: center; border-bottom: 1px solid #262c3d; color: #ffffff; font-weight: 600; font-size: 14px;
    }
    #cf-chat-header-title { display: flex; align-items: center; gap: 7px; }
    #cf-chat-header-title svg { width: 20px; height: 20px; }
    #cf-chat-menu { background: none; border: none; color: #9ca3af; font-size: 18px; cursor: pointer; padding: 4px 8px 4px 0; line-height: 1; }
    #cf-chat-menu:hover { color: #fff; }
    #cf-chat-header-actions { display: flex; align-items: center; gap: 2px; }
    #cf-chat-tts, #cf-chat-voice, #cf-chat-expand {
      background: none; border: none; color: #9ca3af; font-size: 15px; line-height: 1; cursor: pointer; padding: 2px 5px;
    }
    #cf-chat-tts:hover, #cf-chat-voice:hover, #cf-chat-expand:hover { color: #ffffff; }
    #cf-chat-tts.off { color: #4b5563; }
    #cf-chat-close { background: none; border: none; color: #9ca3af; font-size: 18px; line-height: 1; cursor: pointer; padding: 2px 6px; }
    #cf-chat-close:hover { color: #ffffff; }

    #cf-chat-welcome { display: none; flex: 1; flex-direction: column; align-items: center; justify-content: center; padding: 16px; gap: 14px; }
    #cf-chat-welcome.show { display: flex; }
    #cf-welcome-emblem {
      width: 58px; height: 58px; border-radius: 18px; display: flex; align-items: center; justify-content: center;
      background: linear-gradient(135deg, #9e007e, #4e18a8, #1d56d8);
      box-shadow: 0 0 26px rgba(78, 24, 168, 0.55);
    }
    #cf-welcome-emblem svg { width: 34px; height: 34px; }
    #cf-welcome-greet { color: #f3f4f6; font-size: 16px; font-weight: 700; text-align: center; }
    #cf-welcome-sub { color: #9ca3af; font-size: 12.5px; text-align: center; margin-top: -8px; }
    #cf-welcome-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; width: 100%; max-width: 300px; }
    .cf-wcard {
      background: #171c29; border: 1px solid #262c3d; border-radius: 12px; padding: 10px;
      color: #cbd5e1; font-size: 12px; font-weight: 600; text-align: left; cursor: pointer; line-height: 1.35;
      transition: border-color 0.15s ease, color 0.15s ease;
    }
    .cf-wcard:hover { border-color: #4e18a8; color: #ffffff; }

    #cf-chat-messages {
      flex: 1; padding: 12px; overflow-y: auto; display: flex; flex-direction: column;
      gap: 10px; font-size: 13.5px; line-height: 1.45; scrollbar-width: none;
    }
    #cf-chat-messages::-webkit-scrollbar { display: none; }
    .cf-msg { padding: 9px 12px; border-radius: 11px; max-width: 88%; word-wrap: break-word; }
    .cf-msg.bot { background: #1c2232; color: #e5e7eb; align-self: flex-start; border-bottom-left-radius: 3px; }
    .cf-msg.user { background: #4e18a8; color: #ffffff; align-self: flex-end; border-bottom-right-radius: 3px; white-space: pre-wrap; }
    .cf-msg-img { max-width: 200px; max-height: 150px; border-radius: 8px; display: block; margin-bottom: 6px; }
    #cf-chat-messages strong { color: #ffffff; font-weight: 600; }
    .cf-h3 { font-weight: 700; color: #ffffff; font-size: 13.5px; margin: 8px 0 4px; }
    .cf-line { margin: 0 0 4px; }
    .cf-bullet { display: flex; align-items: flex-start; gap: 7px; margin: 0 0 4px; }
    .cf-dot-bullet { color: #ff4d6d; flex: 0 0 auto; line-height: 1.45; }
    .cf-link { color: #60a5fa; text-decoration: underline; }
    .cf-link:hover { color: #93c5fd; }
    .cf-tts-replay { background: none; border: none; color: #6b7280; font-size: 12px; cursor: pointer; padding: 4px 0 0; display: inline-block; }
    .cf-tts-replay:hover { color: #93c5fd; }

    .cf-cards-row { display: flex; gap: 8px; overflow-x: auto; padding: 8px 0 2px; scrollbar-width: none; }
    .cf-cards-row::-webkit-scrollbar { display: none; }
    .cf-card { flex: 0 0 150px; width: 150px; background: #171c29; border: 1px solid #262c3d; border-radius: 12px; overflow: hidden; text-align: left; }
    .cf-card-poster { display: block; width: 100%; aspect-ratio: 2 / 3; background: #0d1017; overflow: hidden; }
    .cf-card-poster img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .cf-card-info { padding: 7px 8px 8px; }
    .cf-card-title { display: block; color: #ffffff; font-size: 12px; font-weight: 700; text-decoration: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cf-card-sub { color: #9ca3af; font-size: 10.5px; margin: 2px 0 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .cf-card-pill { display: inline-block; font-size: 9.5px; font-weight: 700; letter-spacing: 0.04em; border-radius: 999px; padding: 2px 7px; text-transform: uppercase; }
    .cf-pill-free { background: rgba(34, 197, 94, 0.16); color: #4ade80; }
    .cf-pill-vip { background: rgba(250, 204, 21, 0.16); color: #facc15; }
    .cf-pill-soon { background: rgba(96, 165, 250, 0.16); color: #60a5fa; }
    .cf-card-btns { display: flex; gap: 5px; margin-top: 7px; }
    .cf-card-btn { flex: 1; border: none; border-radius: 7px; padding: 5px 0; font-size: 10.5px; font-weight: 700; cursor: pointer; background: #2d3548; color: #e5e7eb; }
    .cf-card-btn:hover { background: #3a4359; }
    .cf-card-btn.watch { background: linear-gradient(135deg, #9e007e, #1d56d8); color: #fff; }

    .cf-trailer-wrap { margin-top: 8px; border-radius: 10px; overflow: hidden; background: #000; }
    .cf-trailer-frame { position: relative; width: 100%; padding-top: 56.25%; }
    .cf-trailer-frame iframe, .cf-trailer-frame video { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
    .cf-trailer-actions { display: flex; gap: 6px; padding: 7px 8px; background: #0d1017; }
    .cf-trailer-actions button { flex: 1; border: none; border-radius: 7px; padding: 6px 0; font-size: 11px; font-weight: 700; cursor: pointer; }
    .cf-trailer-close { background: #2d3548; color: #e5e7eb; }
    .cf-trailer-watch { background: linear-gradient(135deg, #9e007e, #1d56d8); color: #fff; }

    .cf-action-pill {
      display: flex; align-items: center; gap: 8px; margin-top: 8px; background: rgba(29, 86, 216, 0.14);
      border: 1px solid rgba(29, 86, 216, 0.5); color: #93c5fd; border-radius: 999px;
      padding: 6px 12px; font-size: 12px; font-weight: 600;
    }
    .cf-action-pill .cf-spinner {
      width: 12px; height: 12px; border: 2px solid rgba(147, 197, 253, 0.3);
      border-top-color: #93c5fd; border-radius: 50%; animation: cfSpin 0.8s linear infinite; flex: 0 0 auto;
    }
    @keyframes cfSpin { to { transform: rotate(360deg); } }
    .cf-action-cancel { background: none; border: none; color: #93c5fd; text-decoration: underline; cursor: pointer; font-size: 11.5px; padding: 0; margin-left: auto; }
    .cf-wa-btn {
      display: inline-flex; align-items: center; gap: 6px; margin-top: 8px; background: #22c55e; color: #052e16;
      border: none; border-radius: 999px; padding: 8px 14px; font-size: 12px; font-weight: 700; cursor: pointer; text-decoration: none;
    }
    .cf-wa-btn:hover { background: #4ade80; }

    #cf-chat-image-preview { display: none; padding: 6px 10px 0; background: #11151f; }
    #cf-chat-image-preview.show { display: flex; }
    .cf-img-pill { display: flex; align-items: center; gap: 8px; background: #1c2232; border: 1px solid #2d3548; border-radius: 10px; padding: 5px 8px; }
    .cf-img-pill img { width: 42px; height: 42px; object-fit: cover; border-radius: 6px; }
    .cf-img-pill span { color: #cbd5e1; font-size: 11.5px; }
    .cf-img-pill button { background: none; border: none; color: #9ca3af; cursor: pointer; font-size: 14px; }

    #cf-chat-form { display: flex; align-items: center; padding: 10px; gap: 7px; background: #171c29; border-top: 1px solid #262c3d; }
    #cf-chat-cam { background: #1c2232; border: 1px solid #2d3548; color: #cbd5e1; font-size: 16px; width: 36px; height: 36px; border-radius: 50%; cursor: pointer; flex: 0 0 auto; line-height: 1; }
    #cf-chat-cam:hover { color: #fff; border-color: #4e18a8; }
    #cf-chat-input { flex: 1; background: #0d1017; border: 1px solid #2d3548; border-radius: 999px; padding: 9px 13px; color: #ffffff; font-size: 13.5px; outline: none; min-width: 0; }
    #cf-chat-input:focus { border-color: #1d56d8; }
    #cf-chat-send { background: linear-gradient(135deg, #9e007e, #1d56d8); color: #ffffff; border: none; border-radius: 50%; width: 36px; height: 36px; font-size: 15px; cursor: pointer; flex: 0 0 auto; }
    #cf-chat-send:disabled { opacity: 0.5; cursor: not-allowed; }

    #cf-chat-box.fullscreen {
      inset: 0; width: 100vw; height: 100vh; max-width: 100vw; max-height: 100vh;
      border-radius: 0; z-index: 10000; bottom: 0; right: 0;
    }
    #cf-chat-box.fullscreen #cf-chat-messages, #cf-chat-box.fullscreen #cf-chat-form, #cf-chat-box.fullscreen #cf-welcome-cards { max-width: 760px; margin: 0 auto; width: 100%; }
    #cf-chat-box.fullscreen #cf-chat-header { max-width: 760px; margin: 0 auto; width: 100%; }

    /* Voice overlay */
    #cf-voice-overlay {
      position: fixed; inset: 0; z-index: 10001; display: none; flex-direction: column;
      align-items: center; background: rgba(8, 13, 26, 0.95);
      -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px);
      color: #e5e7eb; font-family: inherit; padding: 24px 16px;
    }
    #cf-voice-overlay.open { display: flex; }
    #cf-voice-orb {
      width: 130px; height: 130px; border-radius: 50%; margin: 9vh auto 12px; position: relative;
      background: conic-gradient(from 0deg, #9e007e, #4e18a8, #1d56d8, #1488f5, #9e007e);
      filter: blur(2px); opacity: 0.85; transition: transform 0.4s ease;
      animation: cfOrbIdle 4s ease-in-out infinite;
    }
    #cf-voice-orb:after { content: ""; position: absolute; inset: 12px; border-radius: 50%; background: rgba(8, 13, 26, 0.92); }
    @keyframes cfOrbIdle { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.05); } }
    @keyframes cfOrbListen { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.14); } }
    @keyframes cfOrbSpeak { 0%, 100% { transform: scale(1.06); } 25% { transform: scale(0.96); } 50% { transform: scale(1.12); } 75% { transform: scale(0.98); } }
    #cf-voice-overlay.listening #cf-voice-orb { animation: cfOrbListen 1.1s ease-in-out infinite; }
    #cf-voice-overlay.speaking #cf-voice-orb { animation: cfOrbSpeak 0.9s ease-in-out infinite; }
    #cf-voice-state { font-size: 13px; font-weight: 600; color: #9ca3af; text-align: center; min-height: 18px; }
    #cf-voice-transcript { color: #ffffff; font-size: 16px; font-weight: 600; text-align: center; margin: 14px 0 4px; max-width: 620px; min-height: 22px; }
    #cf-voice-reply { color: #cbd5e1; font-size: 13.5px; line-height: 1.5; text-align: center; max-width: 620px; max-height: 26vh; overflow-y: auto; scrollbar-width: none; }
    #cf-voice-reply::-webkit-scrollbar { display: none; }
    #cf-voice-reply .cf-cards-row { justify-content: center; }
    #cf-voice-reply .cf-trailer-wrap { text-align: left; }
    #cf-voice-controls { display: flex; align-items: center; gap: 18px; margin-top: auto; padding: 18px 0 6px; }
    #cf-voice-mic {
      width: 64px; height: 64px; border-radius: 50%; border: none; cursor: pointer; font-size: 24px;
      background: linear-gradient(135deg, #9e007e, #1d56d8); color: #fff;
      box-shadow: 0 6px 22px rgba(78, 24, 168, 0.55);
    }
    #cf-voice-text-btn, #cf-voice-close {
      background: #1c2232; border: 1px solid #2d3548; color: #cbd5e1; border-radius: 999px;
      padding: 9px 16px; font-size: 12.5px; font-weight: 600; cursor: pointer;
    }
    #cf-voice-close { border-color: #3f1d2b; color: #f8a5b8; }

    @media (max-width: 768px) {
      #cf-chat-btn { bottom: 132px; right: 16px; width: 52px; height: 52px; border-radius: 14px; }
      #cf-chat-box { bottom: 192px; right: 16px; width: calc(100vw - 32px); height: 400px; }
      #cf-chat-close, #cf-chat-expand, #cf-chat-tts, #cf-chat-voice { min-width: 38px; min-height: 38px; padding: 0 6px; font-size: 18px; }
      #cf-chat-close { font-size: 22px; }
      #cf-welcome-cards { max-width: 100%; }
    }
  `;
  document.head.appendChild(style);

  /* ============================================================
     SECTION 2: STORAGE & MULTI-SESSION MEMORY
     ============================================================ */
  const HISTORY_KEY = 'camaflix_ai_history';
  const SESSIONS_KEY = 'camaflix_ai_sessions';
  const MEMORY_KEY = 'camaflix_ai_memory';
  const TTS_KEY = 'camaflix_ai_tts';
  const WAKE_KEY = 'camaflix_ai_wakeword';
  const HISTORY_LIMIT = 12;

  function lsGet(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function lsSet(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }

  function loadHistory() {
    const arr = lsGet(HISTORY_KEY, []);
    return Array.isArray(arr) ? arr.filter(m => m && typeof m.text === 'string').slice(-HISTORY_LIMIT) : [];
  }
  function saveToHistory(role, text) {
    const arr = loadHistory();
    arr.push({ role: role, text: text });
    lsSet(HISTORY_KEY, arr.slice(-HISTORY_LIMIT));
  }

  function loadMemory() { const m = lsGet(MEMORY_KEY, {}); return (m && typeof m === 'object' && !Array.isArray(m)) ? m : {}; }
  function mergeMemory(update) {
    if (!update || typeof update !== 'object') return loadMemory();
    const mem = loadMemory();
    Object.keys(update).forEach(k => { mem[k] = update[k]; });
    lsSet(MEMORY_KEY, mem);
    renderDrawerMemory();
    return mem;
  }
  function clearMemory() { try { localStorage.removeItem(MEMORY_KEY); } catch (e) {} renderDrawerMemory(); }

  function loadSessions() { const s = lsGet(SESSIONS_KEY, []); return Array.isArray(s) ? s : []; }
  function saveSessions(s) { lsSet(SESSIONS_KEY, s.slice(-20)); }

  let sessionId = null;
  function collectThread() {
    const out = [];
    document.querySelectorAll('#cf-chat-messages .cf-msg').forEach(el => {
      const role = el.classList.contains('user') ? 'user' : 'bot';
      const text = el.dataset.raw || el.textContent || '';
      if (text && text !== 'Thinking...') out.push({ role: role, text: text });
    });
    return out;
  }
  function sessionTitle(msgs) {
    const first = (msgs.find(m => m.role === 'user') || {}).text || 'New chat';
    return first.replace(/\s+/g, ' ').trim().slice(0, 42) || 'New chat';
  }
  function persistCurrentSession() {
    const msgs = collectThread();
    if (!msgs.length) return;
    const sessions = loadSessions();
    if (!sessionId) sessionId = 's' + Date.now();
    const existing = sessions.find(s => s.id === sessionId);
    const entry = { id: sessionId, title: sessionTitle(msgs), ts: Date.now(), messages: msgs.slice(-60) };
    if (existing) Object.assign(existing, entry); else sessions.push(entry);
    saveSessions(sessions);
    renderDrawerSessions();
  }

  /* ============================================================
     SECTION 3: IMAGE COMPRESSION & UPLOAD
     ============================================================ */
  let pendingImage = null; // { mimeType, data }

  function compressImage(file) {
    return new Promise((resolve) => {
      if (!file || !/^image\//.test(file.type)) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          try {
            const MAX = 1024;
            let w = img.naturalWidth, h = img.naturalHeight;
            if (w > MAX || h > MAX) {
              const r = Math.min(MAX / w, MAX / h);
              w = Math.round(w * r); h = Math.round(h * r);
            }
            const canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
            resolve({ mimeType: 'image/jpeg', data: dataUrl.split(',')[1] || '' });
          } catch (e) { resolve(null); }
        };
        img.onerror = () => resolve(null);
        img.src = reader.result;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  }

  function setPendingImage(img) {
    pendingImage = img;
    const wrap = document.getElementById('cf-chat-image-preview');
    if (!img) { wrap.classList.remove('show'); wrap.innerHTML = ''; return; }
    wrap.innerHTML = '<div class="cf-img-pill"><img src="data:' + img.mimeType + ';base64,' + img.data + '" alt=""><span>Screenshot attached</span><button type="button" id="cf-img-remove" aria-label="Remove image">✕</button></div>';
    wrap.classList.add('show');
    document.getElementById('cf-img-remove').addEventListener('click', () => setPendingImage(null));
  }

  /* ============================================================
     SECTION 4: TTS & SPEECH RECOGNITION
     ============================================================ */
  let ttsEnabled = lsGet(TTS_KEY, true) !== false;
  let wakeEnabled = lsGet(WAKE_KEY, false) === true;
  let femaleVoice = null;
  let speechUnlocked = false;

  function pickVoice() {
    if (!window.speechSynthesis) return;
    const voices = speechSynthesis.getVoices() || [];
    const prefer = ['Google UK English Female', 'Google US English', 'Aria', 'Jenny', 'Emma', 'Ava', 'Samantha', 'Victoria'];
    for (const name of prefer) {
      const hit = voices.find(v => v.name === name);
      if (hit) { femaleVoice = hit; return; }
    }
    femaleVoice = voices.find(v => /^en/i.test(v.lang) && /female|natural|neural/i.test(v.name)) ||
                  voices.find(v => /^en/i.test(v.lang)) || voices[0] || null;
  }
  if (window.speechSynthesis) {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
  }

  function stripForSpeech(text) {
    return String(text || '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[*_#`>|]/g, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function unlockSpeech() {
    if (speechUnlocked || !window.speechSynthesis) return;
    speechUnlocked = true;
    try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } catch (e) {}
  }

  function cancelSpeech() {
    if (window.speechSynthesis) { try { speechSynthesis.cancel(); } catch (e) {} }
    voiceState('speaking', false);
  }

  function speak(text, onDone) {
    if (!ttsEnabled || !window.speechSynthesis) { if (onDone) onDone(); return; }
    const clean = stripForSpeech(text);
    if (!clean) { if (onDone) onDone(); return; }
    cancelSpeech();
    const u = new SpeechSynthesisUtterance(clean.slice(0, 600));
    if (femaleVoice) u.voice = femaleVoice;
    u.rate = 1.02; u.pitch = 1.04; u.lang = (femaleVoice && femaleVoice.lang) || 'en-US';
    u.onstart = () => voiceState('speaking', true);
    u.onend = () => { voiceState('speaking', false); if (onDone) onDone(); };
    u.onerror = () => voiceState('speaking', false);
    try { speechSynthesis.speak(u); } catch (e) { if (onDone) onDone(); }
  }

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let wakeRec = null, wakeListening = false, voiceRec = null, voiceListening = false;

  /* ============================================================
     SECTION 5: GEMINI UI, DRAWER & CARDS
     ============================================================ */
  const SPARKLE_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="cfSparkGrad" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stop-color="#9e007e"/><stop offset="50%" stop-color="#4e18a8"/><stop offset="100%" stop-color="#1488f5"/></linearGradient></defs><path class="cf-spark-glow" d="M12 2 C13.2 8 16 10.8 22 12 C16 13.2 13.2 16 12 22 C10.8 16 8 13.2 2 12 C8 10.8 10.8 8 12 2 Z" fill="url(#cfSparkGrad)"/></svg>';

  const btn = document.createElement('button');
  btn.id = 'cf-chat-btn';
  btn.type = 'button';
  btn.setAttribute('aria-label', 'Open Camaflix AI');
  btn.title = 'Camaflix AI — tap to chat, hold for voice';
  btn.innerHTML = SPARKLE_SVG;

  const box = document.createElement('div');
  box.id = 'cf-chat-box';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Camaflix AI Assistant');
  box.innerHTML = `
    <div id="cf-chat-drawer">
      <button id="cf-drawer-new" type="button">+ New Chat</button>
      <div class="cf-drawer-label">Recent Chats</div>
      <div id="cf-drawer-sessions"></div>
      <div class="cf-drawer-label">🧠 Saved Memory</div>
      <div id="cf-drawer-memory"></div>
      <button id="cf-memory-clear" type="button">Clear Memory</button>
      <div class="cf-drawer-label">Voice Settings</div>
      <div class="cf-drawer-toggle-row"><span>Female Voice TTS</span><label class="cf-switch"><input type="checkbox" id="cf-tts-toggle"><span></span></label></div>
      <div class="cf-drawer-toggle-row"><span>"Hey Camaflix" Wake Word</span><label class="cf-switch"><input type="checkbox" id="cf-wake-toggle"><span></span></label></div>
    </div>
    <div id="cf-chat-main" style="display:flex;flex-direction:column;flex:1;min-height:0">
      <div id="cf-chat-header">
        <div id="cf-chat-header-title">
          <button id="cf-chat-menu" type="button" aria-label="Menu">☰</button>
          ${SPARKLE_SVG.replace('cfSparkGrad', 'cfSparkGrad2')}
          <span>Camaflix AI</span>
        </div>
        <div id="cf-chat-header-actions">
          <button id="cf-chat-tts" type="button" aria-label="Toggle voice replies" title="Voice replies">🔊</button>
          <button id="cf-chat-voice" type="button" aria-label="Voice mode" title="Voice mode">🎙️</button>
          <button id="cf-chat-expand" type="button" aria-label="Full screen" title="Full screen">⤢</button>
          <button id="cf-chat-close" type="button" aria-label="Close chat">✕</button>
        </div>
      </div>
      <div id="cf-chat-messages"></div>
      <div id="cf-chat-welcome">
        <div id="cf-welcome-emblem">${SPARKLE_SVG.replace('cfSparkGrad', 'cfSparkGrad3')}</div>
        <div>
          <div id="cf-welcome-greet">Hi there! What are we watching?</div>
          <div id="cf-welcome-sub">Ask me anything — movies, VIP, homework, life.</div>
        </div>
        <div id="cf-welcome-cards">
          <button type="button" class="cf-wcard" data-q="Guess a movie from this plot: a man fights ghosts for money">🕵️ Guess a movie from plot or photo</button>
          <button type="button" class="cf-wcard" data-q="Top action movies by Rocky Kimomo">🔥 Top action by Rocky</button>
          <button type="button" class="cf-wcard" data-q="Resume what I was watching">▶ Resume what I was watching</button>
          <button type="button" class="cf-wcard" data-q="Cheer me up with a comedy">😂 Cheer me up with a comedy</button>
        </div>
      </div>
      <div id="cf-chat-image-preview"></div>
      <form id="cf-chat-form">
        <button id="cf-chat-cam" type="button" aria-label="Attach image or screenshot" title="Attach image / screenshot">📷</button>
        <input id="cf-chat-file" type="file" accept="image/*" hidden>
        <input id="cf-chat-input" type="text" maxlength="500" placeholder="Ask Camaflix AI..." autocomplete="off">
        <button id="cf-chat-send" type="submit" aria-label="Send">➤</button>
      </form>
    </div>
  `;

  const overlay = document.createElement('div');
  overlay.id = 'cf-voice-overlay';
  overlay.innerHTML = `
    <div id="cf-voice-orb"></div>
    <div id="cf-voice-state">Tap the mic and speak</div>
    <div id="cf-voice-transcript"></div>
    <div id="cf-voice-reply"></div>
    <div id="cf-voice-controls">
      <button id="cf-voice-text-btn" type="button">⌨️ Switch to Text</button>
      <button id="cf-voice-mic" type="button" aria-label="Microphone">🎙️</button>
      <button id="cf-voice-close" type="button">✕ Close</button>
    </div>
  `;

  document.body.appendChild(btn);
  document.body.appendChild(box);
  document.body.appendChild(overlay);

  const menuBtn = document.getElementById('cf-chat-menu');
  const drawer = document.getElementById('cf-chat-drawer');
  const closeBtn = document.getElementById('cf-chat-close');
  const expandBtn = document.getElementById('cf-chat-expand');
  const ttsBtn = document.getElementById('cf-chat-tts');
  const voiceBtn = document.getElementById('cf-chat-voice');
  const form = document.getElementById('cf-chat-form');
  const input = document.getElementById('cf-chat-input');
  const sendBtn = document.getElementById('cf-chat-send');
  const messages = document.getElementById('cf-chat-messages');
  const welcome = document.getElementById('cf-chat-welcome');
  const fileInput = document.getElementById('cf-chat-file');
  const camBtn = document.getElementById('cf-chat-cam');
  const sessionsEl = document.getElementById('cf-drawer-sessions');
  const memoryEl = document.getElementById('cf-drawer-memory');
  const ttsToggle = document.getElementById('cf-tts-toggle');
  const wakeToggle = document.getElementById('cf-wake-toggle');
  const voiceOverlayEl = overlay;
  const voiceMicBtn = document.getElementById('cf-voice-mic');
  const voiceStateEl = document.getElementById('cf-voice-state');
  const voiceTranscriptEl = document.getElementById('cf-voice-transcript');
  const voiceReplyEl = document.getElementById('cf-voice-reply');

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function mdInline(s) {
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, txt, href) {
      if (/^\/[A-Za-z0-9\-._~/]*$/.test(href) || /^https:\/\/[^\s]+$/.test(href)) {
        return '<a href="' + href + '" class="cf-link">' + txt + '</a>';
      }
      return txt;
    });
    return s;
  }

  function renderBotHtml(text) {
    const lines = escapeHtml(text).split('\n');
    const out = [];
    for (let line of lines) {
      const t = line.trim();
      if (!t) continue;
      if (/^#{2,4}\s+/.test(t)) {
        out.push('<div class="cf-h3">' + mdInline(t.replace(/^#{2,4}\s+/, '')) + '</div>');
      } else if (/^[-*]\s+/.test(t)) {
        out.push('<div class="cf-bullet"><span class="cf-dot-bullet">•</span><span>' + mdInline(t.replace(/^[-*]\s+/, '')) + '</span></div>');
      } else {
        out.push('<div class="cf-line">' + mdInline(t) + '</div>');
      }
    }
    return out.join('');
  }

  const WELCOME_TEXT = 'Hello! I can help you find movies and series, guess a movie from a photo, answer general questions, or explain VIP pass details.';

  function refreshWelcome() {
    const hasMsgs = messages.children.length > 0;
    welcome.classList.toggle('show', !hasMsgs);
    const mem = loadMemory();
    const greet = document.getElementById('cf-welcome-greet');
    if (greet) greet.textContent = mem && mem.name ? 'Hello, ' + mem.name + '!' : 'Hi there! What are we watching?';
  }

  function appendMessage(text, sender, opts) {
    opts = opts || {};
    const div = document.createElement('div');
    div.className = 'cf-msg ' + sender;
    if (sender === 'bot') {
      div.innerHTML = renderBotHtml(text) + (opts.noReplay ? '' :
        '<button type="button" class="cf-tts-replay" data-say="' + escapeHtml(text).slice(0, 400) + '">🔊 Replay</button>');
      div.dataset.raw = text;
    } else {
      if (opts.imageData) {
        const img = document.createElement('img');
        img.className = 'cf-msg-img';
        img.src = 'data:' + opts.imageData.mimeType + ';base64,' + opts.imageData.data;
        img.alt = 'Attached screenshot';
        div.appendChild(img);
      }
      if (text) div.appendChild(document.createTextNode(text));
    }
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
    refreshWelcome();
    return div;
  }

  /* --- Movie cards --- */
  function watchPathOf(c) {
    return c.type === 'series' ? '/watch/tv/' + c.slug + '/1/1' : '/watch/' + c.slug;
  }
  function pillOf(c) {
    if (c.is_coming_soon) return '<span class="cf-card-pill cf-pill-soon">Coming Soon</span>';
    if (c.is_vip) return '<span class="cf-card-pill cf-pill-vip">VIP</span>';
    return '<span class="cf-card-pill cf-pill-free">Free</span>';
  }
  function posterSrc(u) {
    if (typeof posterUrl === 'function') { try { return posterUrl(u, 300) || u; } catch (e) {} }
    return u || '/icon-512.png';
  }
  function cardsRowHtml(cards) {
    if (!cards || !cards.length) return '';
    const items = cards.map(c => `
      <div class="cf-card" data-slug="${escapeHtml(c.slug)}">
        <a class="cf-card-poster" href="${watchPathOf(c)}"><img src="${escapeHtml(posterSrc(c.poster_url))}" alt="${escapeHtml(c.title)} poster" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-512.png'"></a>
        <div class="cf-card-info">
          <a class="cf-card-title" href="${watchPathOf(c)}">${escapeHtml(c.title)}</a>
          <div class="cf-card-sub">${escapeHtml([c.interpreter, c.year, c.type === 'series' ? 'Series' : 'Movie'].filter(Boolean).join(' • '))}</div>
          ${pillOf(c)}
          <div class="cf-card-btns">
            <button type="button" class="cf-card-btn watch" data-nav="${watchPathOf(c)}">▶ Watch</button>
            ${c.trailer_url ? '<button type="button" class="cf-card-btn" data-trailer-card="' + escapeHtml(c.slug) + '">🎬</button>' : ''}
          </div>
        </div>
      </div>`).join('');
    return '<div class="cf-cards-row">' + items + '</div>';
  }

  /* --- In-chat 16:9 trailer player --- */
  function videoPlaying() { return !!document.querySelector('.cf-trailer-frame video, .cf-trailer-frame iframe'); }
  function destroyTrailers(scope) {
    (scope || document).querySelectorAll('.cf-trailer-wrap').forEach(el => {
      el.querySelectorAll('iframe, video').forEach(f => { try { f.remove(); } catch (e) {} });
      el.remove();
    });
  }
  function trailerEmbedUrl(url) {
    const u = String(url || '');
    const yt = u.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
    if (yt) return 'https://www.youtube.com/embed/' + yt[1] + '?autoplay=1&rel=0';
    if (/\.(mp4|webm)([?#]|$)/i.test(u)) return null; // direct file → <video>
    return u;
  }
  function mountTrailer(container, url, card) {
    cancelSpeech();
    destroyTrailers(container);
    const wrap = document.createElement('div');
    wrap.className = 'cf-trailer-wrap';
    const embed = trailerEmbedUrl(url);
    if (embed) {
      wrap.innerHTML = '<div class="cf-trailer-frame"><iframe src="' + escapeHtml(embed) + '" allow="autoplay; encrypted-media; fullscreen" allowfullscreen title="Trailer"></iframe></div>';
    } else {
      wrap.innerHTML = '<div class="cf-trailer-frame"><video controls autoplay playsinline src="' + escapeHtml(url) + '"></video></div>';
    }
    const actions = document.createElement('div');
    actions.className = 'cf-trailer-actions';
    actions.innerHTML = '<button type="button" class="cf-trailer-close">✕ Close Trailer</button>' +
      (card ? '<button type="button" class="cf-trailer-watch" data-nav="' + watchPathOf(card) + '">▶ Watch Full Movie</button>' : '');
    wrap.appendChild(actions);
    container.appendChild(wrap);
    actions.querySelector('.cf-trailer-close').addEventListener('click', () => destroyTrailers(container));
    actions.querySelector('.cf-trailer-watch').addEventListener('click', () => {
      destroyTrailers(document);
      window.location.href = watchPathOf(card);
    });
    wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* --- Agent actions --- */
  let navTimer = null;
  function handleNavigate(action, container) {
    const pill = document.createElement('div');
    pill.className = 'cf-action-pill';
    pill.innerHTML = '<span class="cf-spinner"></span><span class="cf-action-label">' + escapeHtml(action.label || 'Opening...') + '</span><button type="button" class="cf-action-cancel">Cancel</button>';
    container.appendChild(pill);
    pill.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    speak(action.label || 'Opening...');
    navTimer = setTimeout(() => { navTimer = null; window.location.href = action.url; }, 1200);
    pill.querySelector('.cf-action-cancel').addEventListener('click', () => {
      if (navTimer) { clearTimeout(navTimer); navTimer = null; }
      pill.remove();
    });
  }
  function handleWhatsApp(action, container) {
    const a = document.createElement('a');
    a.className = 'cf-wa-btn';
    const text = 'Muraho Camaflix! Mdashaka ko muyongera "' + (action.movie || 'iri filimi') + '" kuri site. Murakoze!';
    a.href = 'https://wa.me/250798373539?text=' + encodeURIComponent(text);
    a.target = '_blank';
    a.rel = 'noopener';
    a.innerHTML = '📲 Request "' + escapeHtml(action.movie || 'this movie') + '" on WhatsApp';
    container.appendChild(a);
  }
  function handleTrailerAction(action, container) {
    if (!action.url) return;
    mountTrailer(container, action.url, action.card);
  }

  /* --- Drawer rendering --- */
  function renderDrawerSessions() {
    const sessions = loadSessions().slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
    sessionsEl.innerHTML = sessions.length ? '' : '<div style="color:#4b5563;font-size:12px;padding:4px">No saved chats yet</div>';
    sessions.forEach(s => {
      const row = document.createElement('div');
      row.className = 'cf-session-row' + (s.id === sessionId ? ' active' : '');
      row.innerHTML = '<span class="cf-session-title">' + escapeHtml(s.title) + '</span><button type="button" class="cf-session-del" aria-label="Delete chat">🗑</button>';
      row.querySelector('.cf-session-title').addEventListener('click', () => openSession(s.id));
      row.querySelector('.cf-session-del').addEventListener('click', (e) => { e.stopPropagation(); deleteSession(s.id); });
      sessionsEl.appendChild(row);
    });
  }
  function renderDrawerMemory() {
    const mem = loadMemory();
    const keys = Object.keys(mem);
    memoryEl.innerHTML = keys.length
      ? keys.map(k => '<div><b>' + escapeHtml(k) + ':</b> ' + escapeHtml(String(mem[k])) + '</div>').join('')
      : 'Nothing saved yet — tell me your name or favorite interpreter!';
  }
  function openSession(id) {
    persistCurrentSession();
    const s = loadSessions().find(x => x.id === id);
    if (!s) return;
    sessionId = id;
    lsSet(HISTORY_KEY, s.messages.slice(-HISTORY_LIMIT));
    messages.innerHTML = '';
    s.messages.forEach(m => appendMessage(m.text, m.role === 'user' ? 'user' : 'bot', { noReplay: true }));
    drawer.classList.remove('open');
    renderDrawerSessions();
    refreshWelcome();
  }
  function deleteSession(id) {
    saveSessions(loadSessions().filter(s => s.id !== id));
    if (id === sessionId) sessionId = null;
    renderDrawerSessions();
  }
  function newSession() {
    persistCurrentSession();
    try { localStorage.removeItem(HISTORY_KEY); } catch (e) {}
    sessionId = null;
    messages.innerHTML = '';
    destroyTrailers(messages);
    setPendingImage(null);
    appendMessage(WELCOME_TEXT, 'bot');
    drawer.classList.remove('open');
    renderDrawerSessions();
    refreshWelcome();
    input.focus();
  }

  /* ============================================================
     SECTION 6: VOICE OVERLAY
     ============================================================ */
  function voiceState(state, on) {
    voiceOverlayEl.classList.toggle(state, !!on);
    if (state === 'listening') voiceStateEl.textContent = on ? 'Listening...' : 'Tap the mic and speak';
    if (state === 'speaking' && on) voiceStateEl.textContent = 'Speaking... tap mic to interrupt';
  }

  function openVoiceOverlay() {
    box.classList.remove('open');
    voiceOverlayEl.classList.add('open');
    cancelSpeech();
    startVoiceListening();
  }
  function closeVoiceOverlay() {
    voiceOverlayEl.classList.remove('open');
    cancelSpeech();
    stopVoiceListening();
  }

  function startVoiceListening() {
    if (!SR) { voiceStateEl.textContent = 'Voice input is not supported on this browser'; return; }
    if (voiceListening) return;
    if (wakeRec) { try { wakeRec.abort(); } catch (e) {} }
    try {
      voiceRec = new SR();
      voiceRec.lang = 'en-US';
      voiceRec.continuous = false;
      voiceRec.interimResults = true;
      voiceRec.onstart = () => { voiceListening = true; voiceState('listening', true); voiceTranscriptEl.textContent = ''; };
      voiceRec.onresult = (e) => {
        const txt = Array.from(e.results).map(r => r[0].transcript).join('');
        voiceTranscriptEl.textContent = txt;
        if (e.results[e.results.length - 1].isFinal) {
          const final = txt.trim();
          voiceListening = false;
          voiceState('listening', false);
          if (final) sendAndSpeak(final, null);
        }
      };
      voiceRec.onend = () => { voiceListening = false; voiceState('listening', false); };
      voiceRec.onerror = () => { voiceListening = false; voiceState('listening', false); };
      voiceRec.start();
    } catch (e) { voiceStateEl.textContent = 'Could not start the microphone'; }
  }
  function stopVoiceListening() {
    if (voiceRec) { try { voiceRec.abort(); } catch (e) {} voiceRec = null; }
    voiceListening = false;
    voiceState('listening', false);
  }

  async function sendAndSpeak(text, image) {
    voiceStateEl.textContent = 'Thinking...';
    voiceReplyEl.innerHTML = '';
    const data = await requestChat(text, image, null);
    if (!data) {
      voiceReplyEl.innerHTML = renderBotHtml('Network error. Please check your connection.');
      voiceStateEl.textContent = 'Something went wrong — tap the mic to try again';
      return;
    }
    if (data.memoryUpdate) mergeMemory(data.memoryUpdate);
    voiceReplyEl.innerHTML = renderBotHtml(data.reply) + cardsRowHtml(data.cards);
    attachCardHandlers(voiceReplyEl, data);
    voiceStateEl.textContent = '';
    speak(data.reply, () => {
      if (voiceOverlayEl.classList.contains('open') && !videoPlaying()) startVoiceListening();
    });
  }

  /* --- Wake word ("Hey Camaflix") --- */
  function activationChime() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      [880, 1320].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.frequency.value = freq;
        osc.type = 'sine';
        gain.gain.setValueAtTime(0.12, ctx.currentTime + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.14 + 0.13);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.14);
        osc.stop(ctx.currentTime + i * 0.14 + 0.14);
      });
    } catch (e) {}
  }

  function startWakeWord() {
    if (!wakeEnabled || !SR || wakeListening || voiceListening) return;
    try {
      wakeRec = new SR();
      wakeRec.lang = 'en-US';
      wakeRec.continuous = true;
      wakeRec.interimResults = true;
      wakeRec.onresult = (e) => {
        if (window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending)) return;
        if (videoPlaying() || voiceOverlayEl.classList.contains('open')) return;
        const txt = Array.from(e.results).map(r => r[0].transcript).join(' ').toLowerCase();
        if (/hey\s+camaflix|hi\s+camaflix|ok\s+camaflix/.test(txt)) {
          try { wakeRec.abort(); } catch (er) {}
          activationChime();
          openVoiceOverlay();
        }
      };
      wakeRec.onend = () => {
        wakeListening = false;
        wakeRec = null;
        if (wakeEnabled && !document.hidden) setTimeout(startWakeWord, 500);
      };
      wakeRec.onerror = (ev) => {
        wakeListening = false;
        if (ev && (ev.error === 'not-allowed' || ev.error === 'service-not-allowed')) setWakeEnabled(false);
      };
      wakeRec.start();
      wakeListening = true;
    } catch (e) { wakeListening = false; }
  }
  function stopWakeWord() {
    if (wakeRec) { try { wakeRec.abort(); } catch (e) {} wakeRec = null; }
    wakeListening = false;
  }
  function setWakeEnabled(on) {
    wakeEnabled = !!on;
    lsSet(WAKE_KEY, wakeEnabled);
    wakeToggle.checked = wakeEnabled;
    if (wakeEnabled) startWakeWord(); else stopWakeWord();
  }
  function setTtsEnabled(on) {
    ttsEnabled = !!on;
    lsSet(TTS_KEY, ttsEnabled);
    ttsToggle.checked = ttsEnabled;
    ttsBtn.textContent = ttsEnabled ? '🔊' : '🔇';
    ttsBtn.classList.toggle('off', !ttsEnabled);
    if (!ttsEnabled) cancelSpeech();
  }

  /* ============================================================
     SECTION 7: API + EVENT LISTENERS
     ============================================================ */
  function continueWatchingPayload() {
    const map = lsGet('camaflix_progress_v1', {}) || {};
    return Object.keys(map).map(t => ({ title: t, percent: map[t] && map[t].d ? Math.round((map[t].p || 0) / map[t].d * 100) : 0, ts: (map[t] && map[t].ts) || 0 }))
      .sort((a, b) => b.ts - a.ts).slice(0, 5);
  }

  async function requestChat(text, image, loadingEl) {
    const past = loadHistory();
    const payload = {
      message: text || '',
      history: past.map(m => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text })),
      currentPath: window.location.pathname,
      userMemory: loadMemory(),
      continueWatching: continueWatchingPayload(),
      myList: lsGet('camaflix_favorites_v1', [])
    };
    if (image) payload.image = image;
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = data.error || 'Sorry, something went wrong.';
        if (loadingEl) loadingEl.innerHTML = renderBotHtml(msg);
        return null;
      }
      return data;
    } catch (err) {
      if (loadingEl) loadingEl.innerHTML = renderBotHtml('Network error. Please check your connection.');
      return null;
    }
  }

  function attachCardHandlers(scope, data) {
    scope.querySelectorAll('[data-nav]').forEach(el => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        const url = el.getAttribute('data-nav');
        cancelSpeech();
        destroyTrailers(scope);
        window.location.href = url;
      });
    });
    scope.querySelectorAll('[data-trailer-card]').forEach(el => {
      el.addEventListener('click', () => {
        const slug = el.getAttribute('data-trailer-card');
        const card = (data.cards || []).find(c => c.slug === slug);
        if (card && card.trailer_url) mountTrailer(el.closest('.cf-msg') || scope, card.trailer_url, card);
      });
    });
    scope.querySelectorAll('.cf-tts-replay').forEach(el => {
      el.addEventListener('click', () => speak(el.getAttribute('data-say') || ''));
    });
  }

  function applyChatResponse(data, bubble) {
    if (data.memoryUpdate) mergeMemory(data.memoryUpdate);
    if (data.cards && data.cards.length) bubble.insertAdjacentHTML('beforeend', cardsRowHtml(data.cards));
    if (data.action) {
      if (data.action.type === 'navigate') handleNavigate(data.action, bubble);
      else if (data.action.type === 'request_whatsapp') handleWhatsApp(data.action, bubble);
      else if (data.action.type === 'trailer') handleTrailerAction(data.action, bubble);
    }
    attachCardHandlers(bubble, data);
    speak(data.reply);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text && !pendingImage) return;
    appendMessage(text, 'user', { imageData: pendingImage });
    saveToHistory('user', text || '[screenshot]');
    const sentImage = pendingImage;
    setPendingImage(null);
    input.value = '';
    input.disabled = true;
    sendBtn.disabled = true;
    cancelSpeech();
    destroyTrailers(messages);

    const loadingMsg = appendMessage('Thinking...', 'bot', { noReplay: true });
    const data = await requestChat(text, sentImage, loadingMsg);

    if (data) {
      loadingMsg.innerHTML = renderBotHtml(data.reply) +
        '<button type="button" class="cf-tts-replay" data-say="' + escapeHtml(data.reply).slice(0, 400) + '">🔊 Replay</button>';
      loadingMsg.dataset.raw = data.reply;
      saveToHistory('bot', data.reply);
      persistCurrentSession();
      applyChatResponse(data, loadingMsg);
    }
    input.disabled = false;
    sendBtn.disabled = false;
    input.focus();
  });

  // Image upload: button + clipboard paste
  camBtn.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    const img = await compressImage(file);
    if (img) setPendingImage(img);
  });
  input.addEventListener('paste', async (e) => {
    const items = (e.clipboardData && e.clipboardData.items) || [];
    for (const it of items) {
      if (it.type && it.type.indexOf('image/') === 0) {
        e.preventDefault();
        const img = await compressImage(it.getAsFile());
        if (img) setPendingImage(img);
        return;
      }
    }
  });

  // Floating button: tap toggles chat, long-press (550ms) opens Voice Mode
  let pressTimer = null, longPressFired = false;
  btn.addEventListener('pointerdown', () => {
    unlockSpeech();
    longPressFired = false;
    pressTimer = setTimeout(() => { longPressFired = true; pressTimer = null; openVoiceOverlay(); }, 550);
  });
  const cancelPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };
  btn.addEventListener('pointerup', cancelPress);
  btn.addEventListener('pointerleave', cancelPress);
  btn.addEventListener('pointercancel', cancelPress);
  btn.addEventListener('click', () => {
    if (longPressFired) { longPressFired = false; return; }
    box.classList.toggle('open');
    if (box.classList.contains('open')) { refreshWelcome(); input.focus(); }
  });

  closeBtn.addEventListener('click', () => { box.classList.remove('open'); cancelSpeech(); });
  document.addEventListener('pointerdown', (e) => {
    if (!box.classList.contains('open')) return;
    if (box.contains(e.target) || btn.contains(e.target)) return;
    box.classList.remove('open');
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (voiceOverlayEl.classList.contains('open')) closeVoiceOverlay();
      else if (box.classList.contains('open')) box.classList.remove('open');
    }
  });

  expandBtn.addEventListener('click', () => {
    box.classList.toggle('fullscreen');
    expandBtn.title = box.classList.contains('fullscreen') ? 'Exit full screen' : 'Full screen';
  });

  menuBtn.addEventListener('click', () => drawer.classList.toggle('open'));
  document.getElementById('cf-drawer-new').addEventListener('click', newSession);
  document.getElementById('cf-memory-clear').addEventListener('click', clearMemory);

  ttsBtn.addEventListener('click', () => { unlockSpeech(); setTtsEnabled(!ttsEnabled); });
  ttsToggle.addEventListener('change', () => { unlockSpeech(); setTtsEnabled(ttsToggle.checked); });
  wakeToggle.addEventListener('change', () => setWakeEnabled(wakeToggle.checked));

  voiceBtn.addEventListener('click', openVoiceOverlay);
  document.getElementById('cf-voice-close').addEventListener('click', closeVoiceOverlay);
  document.getElementById('cf-voice-text-btn').addEventListener('click', () => {
    closeVoiceOverlay();
    box.classList.add('open');
    refreshWelcome();
    input.focus();
  });
  voiceMicBtn.addEventListener('click', () => {
    if (window.speechSynthesis && (speechSynthesis.speaking || speechSynthesis.pending)) {
      cancelSpeech();
      if (!videoPlaying()) startVoiceListening();
      return;
    }
    if (voiceListening) stopVoiceListening();
    else startVoiceListening();
  });

  // Welcome prompt cards
  document.querySelectorAll('.cf-wcard').forEach(card => {
    card.addEventListener('click', () => {
      if (input.disabled) return;
      input.value = card.dataset.q;
      if (typeof form.requestSubmit === 'function') form.requestSubmit();
      else form.dispatchEvent(new Event('submit', { cancelable: true }));
    });
  });

  // Init UI state
  setTtsEnabled(ttsEnabled);
  wakeToggle.checked = wakeEnabled;
  renderDrawerSessions();
  renderDrawerMemory();

  (function restoreHistory() {
    const saved = loadHistory();
    if (!saved.length) { appendMessage(WELCOME_TEXT, 'bot'); return; }
    saved.forEach(m => appendMessage(m.text, m.role === 'user' ? 'user' : 'bot', { noReplay: m.role !== 'user' }));
  })();
  refreshWelcome();
  if (wakeEnabled) startWakeWord();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopWakeWord(); if (voiceListening) stopVoiceListening(); }
    else if (wakeEnabled) startWakeWord();
  });
})();

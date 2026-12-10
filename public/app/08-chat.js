/* Camaflix AI — Google Gemini visual interface (v2).
   Sections: Style (tokens + layout) | Storage & Multi-Session Memory |
   Image Compression & Upload | TTS & Speech Recognition |
   Gemini UI, Drawer & Cards | Voice Overlay & Wake Word | API + Event Listeners.
   All CSS is injected here; no separate stylesheet needed. */
(function () {
  if (document.getElementById('gemini-fab') || document.getElementById('cf-chat-btn')) return;

  /* ============================================================
     SECTION 1: STYLE (Gemini tokens + layout, injected)
     ============================================================ */
  const style = document.createElement('style');
  style.textContent = `
    #camaflix-ai-root {
      --gem-canvas: #131314;
      --gem-sidebar: #1e1f20;
      --gem-surface: #1e1f20;
      --gem-surface-hover: #282a2c;
      --gem-text: #e3e3e3;
      --gem-muted: #c4c7c5;
      --gem-border: #333537;
      --gem-spark: linear-gradient(74deg, #00f0ff 0%, #ff2df7 45%, #8a2dff 100%);
      font-family: "Google Sans", "Plus Jakarta Sans", system-ui, sans-serif;
      font-size: 16px; line-height: 1.75;
    }

    /* Floating trigger button — transparent, glossy navy sparkle (no box) */
    #gemini-fab {
      position: fixed; bottom: 84px; right: 22px; z-index: 9998;
      width: 56px; height: 56px; background: transparent; border: none;
      box-shadow: none; border-radius: 16px;
      cursor: pointer; display: flex; align-items: center; justify-content: center;
      padding: 6px; user-select: none; -webkit-user-select: none; touch-action: manipulation;
      transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1), filter 0.25s ease;
      animation: gemFloat 3.5s ease-in-out infinite;
    }
    #gemini-fab:hover { transform: translateY(-4px) scale(1.05); filter: drop-shadow(0 6px 16px rgba(255, 45, 247, 0.65)); }
    #gemini-fab:active { transform: scale(0.96); }
    #gemini-fab svg { width: 100%; height: 100%; overflow: visible; filter: drop-shadow(0 3px 10px rgba(0, 240, 255, 0.55)); }
    #gemini-fab .gem-navy-glow { animation: gemNavyPulse 2.6s ease-in-out infinite; }
    @keyframes gemNavyPulse {
      0%, 100% { filter: drop-shadow(0 3px 8px rgba(0, 240, 255, 0.8)); }
      50% { filter: drop-shadow(0 5px 16px rgba(255, 45, 247, 0.9)); }
    }
    @keyframes gemFloat { 0%, 100% { transform: translateY(0px); } 50% { transform: translateY(-5px); } }
    @keyframes gemSparklePulse { 0%, 100% { filter: drop-shadow(0 0 4px rgba(0, 240, 255, 0.85)); } 50% { filter: drop-shadow(0 0 11px rgba(255, 45, 247, 0.95)); } }
    #gemini-fab .gem-spark-glow { animation: gemSparklePulse 2.6s ease-in-out infinite; }

    /* Panel: compact popup + fullscreen workspace */
    #gemini-panel {
      position: fixed; bottom: 150px; right: 22px; z-index: 9999;
      width: 384px; max-width: calc(100vw - 32px); height: 588px;
      max-height: calc(100vh - 180px);
      background: var(--gem-canvas); border: 1px solid var(--gem-border);
      border-radius: 16px; box-shadow: 0 14px 44px rgba(0, 0, 0, 0.8);
      display: none; flex-direction: column; overflow: hidden;
      color: var(--gem-text); font-family: inherit; font-size: 16px; line-height: 1.75;
    }
    #gemini-panel.open { display: flex; }
    #gemini-panel.fullscreen {
      inset: 0; width: 100vw; height: 100vh; max-width: 100vw; max-height: 100vh;
      height: 100dvh; max-height: 100dvh;
      border-radius: 0; border: none; bottom: 0; right: 0; z-index: 10000;
    }
    #gemini-body { display: flex; flex: 1; min-height: 0; position: relative; }
    #gemini-main { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }

    /* Top bar (64px) */
    #gemini-topbar {
      height: 64px; flex: 0 0 64px; display: flex; align-items: center; gap: 6px;
      padding: 0 10px 0 8px; color: var(--gem-text);
    }
    #gemini-menu {
      width: 40px; height: 40px; border-radius: 50%; border: none; background: none;
      color: var(--gem-muted); font-size: 18px; cursor: pointer; flex: 0 0 auto; line-height: 1;
    }
    #gemini-menu:hover { background: var(--gem-surface-hover); color: var(--gem-text); }
    #gemini-title { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 auto; overflow: hidden; }
    #gemini-title svg { width: 24px; height: 24px; flex: 0 0 auto; }
    #gemini-title-name { font-size: 16px; font-weight: 500; color: var(--gem-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    #gemini-model-badge {
      display: inline-flex; align-items: center; gap: 4px; margin-left: 4px;
      font-size: 11.5px; font-weight: 500; color: var(--gem-muted);
      border: 1px solid var(--gem-border); border-radius: 999px; padding: 2px 9px;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 120px;
    }
    #gemini-topbar-actions { margin-left: auto; display: flex; align-items: center; gap: 2px; }
    @media (max-width: 480px) {
      #gemini-topbar { padding: 0 6px 0 4px; gap: 4px; }
      #gemini-title { gap: 6px; }
      #gemini-title-name { font-size: 15px; }
      #gemini-model-badge { max-width: 88px; font-size: 10.5px; padding: 2px 7px; }
    }
    .gem-icon-btn {
      width: 36px; height: 36px; border-radius: 50%; border: none; background: none;
      color: var(--gem-muted); font-size: 15px; cursor: pointer; flex: 0 0 auto; line-height: 1;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .gem-icon-btn:hover { background: var(--gem-surface-hover); color: var(--gem-text); }
    .gem-icon-btn.off { color: #5f6368; }
    #gemini-title { position: relative; }
    .gem-model-menu {
      position: absolute; top: calc(100% + 8px); left: 30px; z-index: 60; min-width: 220px;
      background: #1e1f20; border: 1px solid var(--gem-border); border-radius: 14px;
      box-shadow: 0 10px 34px rgba(0, 0, 0, 0.65); padding: 6px; display: flex; flex-direction: column; gap: 2px;
    }
    .gem-model-opt {
      display: flex; flex-direction: column; align-items: flex-start; gap: 1px; text-align: left;
      background: none; border: none; border-radius: 10px; padding: 8px 10px; cursor: pointer; font-family: inherit;
    }
    .gem-model-opt:hover { background: var(--gem-surface-hover); }
    .gem-model-opt b { color: var(--gem-text); font-size: 13px; font-weight: 500; }
    .gem-model-opt span { color: var(--gem-muted); font-size: 11.5px; }
    .gem-model-opt.active b::after { content: ' \u2713'; color: #a8c7fa; }
    .gem-model-div {
      color: var(--gem-muted); font-size: 10.5px; font-weight: 600; text-transform: uppercase;
      letter-spacing: 0.5px; padding: 7px 10px 3px; border-top: 1px solid var(--gem-border); margin-top: 4px;
    }
    .gem-model-menu { max-height: 60vh; overflow-y: auto; scrollbar-width: thin; }
    .gem-gem-row {
      display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 999px;
      color: var(--gem-text); font-size: 13px; cursor: pointer;
    }
    .gem-gem-row:hover, .gem-gem-row.active { background: var(--gem-surface-hover); }
    .gem-gem-name {
      flex: 1; display: flex; align-items: center; gap: 8px; min-width: 0;
      background: none; border: none; color: inherit; font: inherit; cursor: pointer;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; text-align: left; padding: 0;
    }
    .gem-gem-dot { display: inline-flex; color: var(--gem-muted); flex: 0 0 auto; }
    .gem-gem-row.active .gem-gem-dot { color: #a8c7fa; }
    #gemini-gem-new {
      margin-top: 4px; background: none; border: 1px dashed var(--gem-border); border-radius: 999px;
      color: var(--gem-muted); font-size: 12.5px; padding: 7px 10px; cursor: pointer; font-family: inherit; width: 100%;
    }
    #gemini-gem-new:hover { color: var(--gem-text); border-color: var(--gem-muted); }
    .gem-file-more {
      display: inline-flex; align-items: center; justify-content: center;
      min-width: 22px; height: 22px; padding: 0 6px; margin-left: -10px; margin-top: 42px;
      background: #282a2c; border: 1px solid var(--gem-border); border-radius: 999px;
      color: var(--gem-muted); font-size: 11px; font-weight: 600;
    }
    .gem-img-pill .gem-file-ico { display: inline-flex; color: var(--gem-muted); }
    .gem-sources {
      margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--gem-border);
      display: flex; flex-direction: column; gap: 5px;
    }
    .gem-sources-t { color: var(--gem-muted); font-size: 11.5px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.4px; }
    .gem-sources a {
      color: #a8c7fa; font-size: 12.5px; text-decoration: none;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .gem-sources a:hover { text-decoration: underline; }

    /* Sidebar (260px): overlay drawer in compact, in-flow on fullscreen desktop */
    #gemini-sidebar {
      position: absolute; top: 0; left: 0; bottom: 0; width: 260px; z-index: 40;
      background: var(--gem-sidebar); border-right: 1px solid var(--gem-border);
      transform: translateX(-105%); transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1);
      display: flex; flex-direction: column; padding: 12px; gap: 4px; overflow-y: auto;
      scrollbar-width: none;
    }
    #gemini-sidebar::-webkit-scrollbar { display: none; }
    #gemini-sidebar.open { transform: translateX(0); box-shadow: 14px 0 34px rgba(0, 0, 0, 0.6); }
    #gemini-newchat {
      background: var(--gem-surface-hover); color: var(--gem-text); border: none;
      border-radius: 999px; padding: 10px 16px; font-weight: 500; font-size: 14px;
      cursor: pointer; width: 100%; text-align: left; font-family: inherit; margin-bottom: 8px;
    }
    #gemini-newchat:hover { box-shadow: 0 1px 6px rgba(0, 0, 0, 0.5); }
    .gem-side-label {
      font-size: 12px; font-weight: 500; color: var(--gem-muted);
      margin: 8px 6px 2px; white-space: nowrap;
    }
    #gemini-sessions { display: flex; flex-direction: column; gap: 1px; flex: 1; min-height: 80px; overflow-y: auto; scrollbar-width: none; }
    #gemini-sessions::-webkit-scrollbar { display: none; }
    .gem-session-row {
      display: flex; align-items: center; gap: 6px; padding: 8px 10px; border-radius: 999px;
      color: var(--gem-text); font-size: 13.5px; cursor: pointer;
    }
    .gem-session-row:hover, .gem-session-row.active { background: var(--gem-surface-hover); }
    .gem-session-title { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .gem-session-del { background: none; border: none; color: var(--gem-muted); cursor: pointer; font-size: 12px; padding: 2px 4px; flex: 0 0 auto; opacity: 0.7; }
    .gem-session-del:hover { color: #f28b82; opacity: 1; }
    .gem-side-bottom { margin-top: auto; display: flex; flex-direction: column; gap: 1px; }
    .gem-side-item {
      display: flex; align-items: center; gap: 12px; padding: 9px 10px; border-radius: 999px;
      color: var(--gem-text); font-size: 13.5px; cursor: pointer; border: none; background: none;
      width: 100%; text-align: left; font-family: inherit;
    }
    .gem-side-item:hover { background: var(--gem-surface-hover); }
    .gem-side-item .gem-sec-arrow { margin-left: auto; font-size: 10px; color: var(--gem-muted); }
    .gem-sec-body { display: none; padding: 4px 10px 8px 40px; }
    .gem-side-sec.exp .gem-sec-body { display: block; }
    .gem-side-sec.exp .gem-sec-arrow { transform: rotate(180deg); }
    #gemini-memory-body { font-size: 12.5px; color: var(--gem-muted); line-height: 1.6; }
    #gemini-memory-body b { color: var(--gem-text); }
    #gemini-memory-clear {
      margin-top: 6px; background: none; border: 1px solid var(--gem-border); color: #f28b82;
      border-radius: 999px; padding: 5px 12px; font-size: 12px; font-weight: 500; cursor: pointer;
      width: 100%; font-family: inherit;
    }
    #gemini-memory-clear:hover { background: rgba(242, 139, 130, 0.08); }
    .gem-toggle-row { display: flex; align-items: center; justify-content: space-between; padding: 6px 0; font-size: 13px; color: var(--gem-text); gap: 8px; }
    .gem-toggle-row span { font-size: 12.5px; color: var(--gem-muted); }
    .gem-switch { position: relative; width: 36px; height: 20px; flex: 0 0 auto; }
    .gem-switch input { opacity: 0; width: 0; height: 0; }
    .gem-switch em { position: absolute; inset: 0; background: #3c4043; border-radius: 999px; cursor: pointer; transition: background 0.2s; font-style: normal; }
    .gem-switch em:before { content: ""; position: absolute; width: 14px; height: 14px; border-radius: 50%; left: 3px; top: 3px; background: #e3e3e3; transition: transform 0.2s; }
    .gem-switch input:checked + em { background: rgba(138, 180, 248, 0.45); }
    .gem-switch input:checked + em:before { transform: translateX(16px); background: #a8c7fa; }
    #gemini-clear-chats {
      background: none; border: 1px solid var(--gem-border); color: var(--gem-muted);
      border-radius: 999px; padding: 5px 12px; font-size: 12px; cursor: pointer; width: 100%;
      font-family: inherit;
    }
    #gemini-clear-chats:hover { color: #f28b82; border-color: #f28b82; }

    /* Scroll area, greeting & suggestion cards */
    #gemini-scroll {
      flex: 1; min-height: 0; overflow-y: auto; scrollbar-width: none;
      display: flex; flex-direction: column;
    }
    #gemini-scroll::-webkit-scrollbar { display: none; }
    #gemini-greeting {
      display: none; flex-direction: column; justify-content: center; align-items: flex-start;
      max-width: 760px; width: 100%; margin: 0 auto; padding: 32px 20px 12px; flex: 1;
    }
    #gemini-greeting.show { display: flex; }
    .gem-greet-1 {
      font-size: 44px; font-weight: 600; line-height: 1.25;
      background: var(--gem-spark); -webkit-background-clip: text; background-clip: text;
      -webkit-text-fill-color: transparent; color: transparent;
    }
    .gem-greet-2 { font-size: 44px; font-weight: 600; line-height: 1.25; color: #444746; }
    #gemini-suggest {
      display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px;
      width: 100%; margin-top: 28px;
    }
    .gem-scard {
      background: #1e1f20; border: none; border-radius: 16px; min-height: 130px;
      padding: 16px; color: var(--gem-text); font-size: 14px; font-weight: 500;
      text-align: left; cursor: pointer; line-height: 1.5; font-family: inherit;
      display: flex; flex-direction: column; justify-content: space-between; gap: 8px;
      transition: background 0.15s ease;
    }
    .gem-scard:hover { background: var(--gem-surface-hover); }
    .gem-scard .gem-scard-ico { font-size: 18px; }

    /* Two-column stream */
    #gemini-stream {
      max-width: 760px; width: 100%; margin: 0 auto;
      padding: 16px 20px 8px; display: flex; flex-direction: column; gap: 26px;
    }
    .gem-msg { min-width: 0; }
    .gem-msg.gem-user { align-self: flex-end; display: flex; flex-direction: column; align-items: flex-end; max-width: 85%; }
    .gem-user-pill {
      background: #282a2c; color: var(--gem-text); border-radius: 24px 24px 4px 24px;
      padding: 11px 18px; white-space: pre-wrap; word-wrap: break-word; font-size: 15px;
    }
    .gem-user-img {
      border-radius: 16px; max-width: 240px; max-height: 240px; display: block;
      margin-bottom: 8px; border: 1px solid var(--gem-border);
    }
    .gem-msg.gem-ai { display: flex; gap: 14px; align-items: flex-start; }
    .gem-ai-spark { width: 32px; flex: 0 0 32px; display: flex; justify-content: center; padding-top: 2px; }
    .gem-ai-spark svg { width: 24px; height: 24px; animation: gemSparklePulse 2.6s ease-in-out infinite; }
    .gem-ai-body { flex: 1; min-width: 0; color: var(--gem-text); font-size: 15px; }
    .gem-ai-body strong { color: #ffffff; font-weight: 600; }
    .gem-h3 { font-weight: 500; color: #ffffff; font-size: 15.5px; margin: 10px 0 4px; }
    .gem-line { margin: 0 0 4px; }
    .gem-bullet { display: flex; align-items: flex-start; gap: 8px; margin: 0 0 4px; }
    .gem-dot-bullet { color: var(--gem-muted); flex: 0 0 auto; line-height: 1.75; }
    .gem-link { color: #a8c7fa; text-decoration: none; }
    .gem-link:hover { text-decoration: underline; }
    .gem-thinking { color: var(--gem-muted); display: inline-flex; gap: 7px; align-items: center; }
    .gem-thinking i { width: 6px; height: 6px; border-radius: 50%; background: #00f0ff; animation: gemBlink 1.2s infinite, gemNeonDot 2.4s linear infinite; font-style: normal; }
    .gem-thinking i:nth-child(2) { animation-delay: 0.2s, 0.8s; }
    .gem-thinking i:nth-child(3) { animation-delay: 0.4s, 1.6s; }
    @keyframes gemBlink { 0%, 80%, 100% { opacity: 0.25; } 40% { opacity: 1; } }
    @keyframes gemNeonDot {
      0%, 100% { background-color: #00f0ff; box-shadow: 0 0 6px rgba(0, 240, 255, 0.85); }
      33% { background-color: #ff2df7; box-shadow: 0 0 6px rgba(255, 45, 247, 0.85); }
      66% { background-color: #8a2dff; box-shadow: 0 0 6px rgba(138, 45, 255, 0.85); }
    }
    /* While thinking, the sparkle beside the dots cycles neon colors as the loader */
    .gem-loading-spark svg { animation: gemNeonSpin 1.6s linear infinite; }
    @keyframes gemNeonSpin {
      0% { filter: hue-rotate(0deg) drop-shadow(0 0 5px rgba(0, 240, 255, 0.95)) drop-shadow(0 0 12px rgba(0, 240, 255, 0.5)); transform: scale(1); }
      33% { filter: hue-rotate(120deg) drop-shadow(0 0 5px rgba(255, 45, 247, 0.95)) drop-shadow(0 0 12px rgba(255, 45, 247, 0.5)); transform: scale(1.12); }
      66% { filter: hue-rotate(240deg) drop-shadow(0 0 5px rgba(138, 45, 255, 0.95)) drop-shadow(0 0 12px rgba(138, 45, 255, 0.5)); transform: scale(1); }
      100% { filter: hue-rotate(360deg) drop-shadow(0 0 5px rgba(0, 240, 255, 0.95)) drop-shadow(0 0 12px rgba(0, 240, 255, 0.5)); transform: scale(1.12); }
    }

    /* Gemini bottom action toolbar */
    .gem-tools { display: flex; align-items: center; gap: 2px; margin-top: 8px; }
    .gem-tool {
      width: 30px; height: 30px; border-radius: 50%; border: none; background: none;
      color: var(--gem-muted); font-size: 13px; cursor: pointer; line-height: 1;
      display: inline-flex; align-items: center; justify-content: center; padding: 0;
    }
    .gem-tool:hover { background: var(--gem-surface-hover); color: var(--gem-text); }
    .gem-tool.active { color: #a8c7fa; }
    .gem-tool.gem-tool-listen { width: auto; border-radius: 999px; padding: 0 10px; font-size: 12px; gap: 5px; }
    .gem-tool.gem-tool-retry { width: auto; border-radius: 999px; padding: 0 10px; font-size: 12px; gap: 5px; margin-left: 6px; }

    /* Movie cards */
    .gem-cards-row { display: flex; gap: 10px; overflow-x: auto; padding: 12px 0 4px; scrollbar-width: none; }
    .gem-cards-row::-webkit-scrollbar { display: none; }
    .gem-card { flex: 0 0 150px; width: 150px; background: #1e1f20; border: 1px solid var(--gem-border); border-radius: 16px; overflow: hidden; text-align: left; }
    .gem-card-poster { display: block; width: 100%; aspect-ratio: 2 / 3; background: #0e0e0f; overflow: hidden; }
    .gem-card-poster img { width: 100%; height: 100%; object-fit: cover; display: block; }
    .gem-card-info { padding: 8px 10px 10px; }
    .gem-card-title { display: block; color: var(--gem-text); font-size: 13px; font-weight: 500; text-decoration: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .gem-card-title:hover { color: #ffffff; }
    .gem-card-sub { color: var(--gem-muted); font-size: 11px; margin: 2px 0 5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .gem-card-pill { display: inline-block; font-size: 9.5px; font-weight: 600; letter-spacing: 0.04em; border-radius: 999px; padding: 2px 8px; text-transform: uppercase; }
    .gem-pill-free { background: rgba(52, 168, 83, 0.16); color: #81c995; }
    .gem-pill-vip { background: rgba(251, 188, 5, 0.16); color: #fdd663; }
    .gem-pill-soon { background: rgba(66, 133, 244, 0.16); color: #8ab4f8; }
    .gem-card-btns { display: flex; gap: 5px; margin-top: 8px; }
    .gem-card-btn { flex: 1; border: 1px solid var(--gem-border); border-radius: 999px; padding: 5px 0; font-size: 11px; font-weight: 500; cursor: pointer; background: none; color: var(--gem-text); font-family: inherit; }
    .gem-card-btn:hover { background: var(--gem-surface-hover); }
    .gem-card-btn.watch { background: var(--gem-surface-hover); border-color: transparent; }

    /* Inline 16:9 trailer */
    .gem-trailer-wrap { margin-top: 10px; border-radius: 16px; overflow: hidden; background: #000; border: 1px solid var(--gem-border); }
    .gem-trailer-frame { position: relative; width: 100%; padding-top: 56.25%; }
    .gem-trailer-frame iframe, .gem-trailer-frame video { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
    .gem-trailer-actions { display: flex; gap: 6px; padding: 8px 10px; background: #1e1f20; }
    .gem-trailer-actions button { flex: 1; border: 1px solid var(--gem-border); border-radius: 999px; padding: 7px 0; font-size: 12px; font-weight: 500; cursor: pointer; background: none; color: var(--gem-text); font-family: inherit; }
    .gem-trailer-actions button:hover { background: var(--gem-surface-hover); }

    /* Navigate pill + WhatsApp request */
    .gem-action-pill {
      display: flex; align-items: center; gap: 8px; margin-top: 10px; background: rgba(138, 180, 248, 0.1);
      border: 1px solid rgba(138, 180, 248, 0.4); color: #a8c7fa; border-radius: 999px;
      padding: 6px 14px; font-size: 13px; font-weight: 500; align-self: flex-start;
    }
    .gem-action-pill .gem-spinner {
      width: 12px; height: 12px; border: 2px solid rgba(168, 199, 250, 0.3);
      border-top-color: #a8c7fa; border-radius: 50%; animation: gemSpin 0.8s linear infinite; flex: 0 0 auto;
    }
    @keyframes gemSpin { to { transform: rotate(360deg); } }
    a.gem-action-label { color: #a8c7fa; text-decoration: none; }
    a.gem-action-label:hover { text-decoration: underline; }
    .gem-action-cancel { background: none; border: none; color: #a8c7fa; text-decoration: underline; cursor: pointer; font-size: 12px; padding: 0; margin-left: auto; font-family: inherit; }
    .gem-wa-btn {
      display: inline-flex; align-items: center; gap: 6px; margin-top: 10px; background: #22c55e; color: #052e16;
      border: none; border-radius: 999px; padding: 9px 16px; font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none;
      font-family: inherit;
    }
    .gem-wa-btn:hover { background: #4ade80; }

    /* Two-row floating pill prompt bar */
    #gemini-promptbar {
      flex: 0 0 auto; width: calc(100% - 32px); max-width: 760px; margin: 0 auto 14px;
      background: #1e1f20; border: 1px solid var(--gem-border); border-radius: 28px;
      display: flex; flex-direction: column; transition: border-color 0.2s ease, box-shadow 0.2s ease;
    }
    #gemini-promptbar.focused { border-color: transparent; box-shadow: 0 0 0 1px #4285f4, 0 0 18px rgba(66, 133, 244, 0.18); }
    #gemini-attach-preview { display: none; padding: 12px 16px 0; }
    #gemini-attach-preview.show { display: block; }
    .gem-img-pill { display: inline-flex; align-items: center; gap: 8px; background: #282a2c; border: 1px solid var(--gem-border); border-radius: 12px; padding: 5px 8px; }
    .gem-img-pill img { width: 44px; height: 44px; object-fit: cover; border-radius: 8px; }
    .gem-img-pill span { color: var(--gem-muted); font-size: 12px; }
    .gem-img-pill button { background: none; border: none; color: var(--gem-muted); cursor: pointer; font-size: 14px; }
    .gem-img-pill button:hover { color: var(--gem-text); }
    #gemini-textarea {
      display: block; width: 100%; background: none; border: none; outline: none; resize: none;
      color: var(--gem-text); font-family: inherit; font-size: 15px; line-height: 1.55;
      padding: 14px 18px 4px; max-height: 160px; overflow-y: auto; scrollbar-width: none;
    }
    #gemini-textarea::-webkit-scrollbar { display: none; }
    #gemini-textarea::placeholder { color: var(--gem-muted); }
    .gem-prompt-row { display: flex; align-items: center; gap: 4px; padding: 6px 8px 10px 10px; }
    #gemini-plus {
      width: 36px; height: 36px; border-radius: 50%; border: none; background: none;
      color: var(--gem-muted); font-size: 20px; cursor: pointer; flex: 0 0 auto; line-height: 1;
    }
    #gemini-plus:hover { background: var(--gem-surface-hover); color: var(--gem-text); }
    #gemini-chip {
      display: inline-flex; align-items: center; gap: 5px; background: none; border: 1px solid var(--gem-border);
      color: var(--gem-muted); border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 500;
      cursor: pointer; font-family: inherit; white-space: nowrap; margin-left: 4px;
    }
    #gemini-chip:hover { background: var(--gem-surface-hover); color: var(--gem-text); }
    .gem-prompt-spacer { flex: 1; }
    #gemini-mic {
      width: 36px; height: 36px; border-radius: 50%; border: none; background: none;
      color: var(--gem-muted); font-size: 15px; cursor: pointer; flex: 0 0 auto; line-height: 1;
    }
    #gemini-mic:hover { background: var(--gem-surface-hover); color: var(--gem-text); }
    #gemini-send {
      width: 36px; height: 36px; border-radius: 50%; border: none; cursor: pointer; flex: 0 0 auto;
      background: var(--gem-spark); color: #ffffff; font-size: 15px; line-height: 1;
      display: inline-flex; align-items: center; justify-content: center;
    }
    #gemini-send:hover { opacity: 0.9; }
    #gemini-send:disabled { opacity: 0.4; cursor: not-allowed; }
    #gemini-file { display: none; }

    /* Floating jump-to-bottom button (appears when scrolled up) */
    #gemini-main { position: relative; }
    #gemini-jump {
      position: absolute; right: 16px; bottom: 104px; z-index: 20; display: none;
      align-items: center; gap: 6px; background: #282a2c; border: 1px solid var(--gem-border);
      color: var(--gem-text); border-radius: 999px; padding: 8px 14px; font-size: 12.5px;
      font-weight: 500; cursor: pointer; font-family: inherit;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.55);
    }
    #gemini-jump.show { display: inline-flex; }
    #gemini-jump:hover { background: #333537; }

    /* Voice overlay (fullscreen, frosted) */
    #gemini-voice-overlay {
      position: fixed; inset: 0; z-index: 10001; display: none; flex-direction: column;
      align-items: center; background: rgba(8, 13, 26, 0.95);
      -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px);
      color: var(--gem-text); font-family: inherit; font-size: 16px; line-height: 1.75;
      padding: 24px 16px;
    }
    #gemini-voice-overlay.open { display: flex; }
    #gemini-voice-orb {
      width: 130px; height: 130px; border-radius: 50%; margin: 9vh auto 12px; position: relative;
      background: conic-gradient(from 0deg, #00f0ff, #ff2df7, #8a2dff, #00f0ff);
      filter: blur(2px); opacity: 0.85; transition: transform 0.4s ease;
      animation: gemOrbIdle 4s ease-in-out infinite;
    }
    #gemini-voice-orb:after { content: ""; position: absolute; inset: 12px; border-radius: 50%; background: rgba(8, 13, 26, 0.92); }
    @keyframes gemOrbIdle { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.05); } }
    @keyframes gemOrbListen { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.14); } }
    @keyframes gemOrbSpeak { 0%, 100% { transform: scale(1.06); } 25% { transform: scale(0.96); } 50% { transform: scale(1.12); } 75% { transform: scale(0.98); } }
    #gemini-voice-overlay.listening #gemini-voice-orb { animation: gemOrbListen 1.1s ease-in-out infinite; }
    #gemini-voice-overlay.speaking #gemini-voice-orb { animation: gemOrbSpeak 0.9s ease-in-out infinite; }
    #gemini-voice-state { font-size: 13px; font-weight: 500; color: var(--gem-muted); text-align: center; min-height: 18px; }
    #gemini-voice-transcript { color: #ffffff; font-size: 16px; font-weight: 500; text-align: center; margin: 14px 0 4px; max-width: 620px; min-height: 22px; }
    #gemini-voice-reply { color: var(--gem-muted); font-size: 14px; line-height: 1.6; text-align: center; max-width: 620px; max-height: 26vh; overflow-y: auto; scrollbar-width: none; }
    #gemini-voice-reply::-webkit-scrollbar { display: none; }
    #gemini-voice-reply .gem-cards-row { justify-content: center; }
    #gemini-voice-reply .gem-trailer-wrap { text-align: left; }
    #gemini-voice-controls { display: flex; align-items: center; gap: 18px; margin-top: auto; padding: 18px 0 6px; }
    #gemini-voice-mic {
      width: 64px; height: 64px; border-radius: 50%; border: none; cursor: pointer; font-size: 24px;
      background: var(--gem-spark); color: #fff; box-shadow: 0 6px 22px rgba(0, 240, 255, 0.45);
    }
    #gemini-voice-text-btn, #gemini-voice-close {
      background: #282a2c; border: 1px solid var(--gem-border); color: var(--gem-muted); border-radius: 999px;
      padding: 9px 16px; font-size: 12.5px; font-weight: 500; cursor: pointer; font-family: inherit;
    }
    #gemini-voice-close { color: #f28b82; border-color: #3c2a2c; }

    /* Responsive */
    /* Live-streaming caret (Gemini-style blinking block cursor) */
    .gem-cursor {
      display: inline-block; width: 9px; height: 1.05em; margin-left: 3px;
      vertical-align: text-bottom; border-radius: 2px; background: var(--gem-text);
      animation: gemCursorBlink 0.9s steps(1) infinite;
    }
    @keyframes gemCursorBlink { 0%, 55% { opacity: 1; } 56%, 100% { opacity: 0; } }

    @media (max-width: 768px) {
      #gemini-fab { bottom: 132px; right: 16px; width: 52px; height: 52px; border-radius: 14px; }
      /* Gemini-app style: the chat opens as an edge-to-edge bottom sheet on
         phones. dvh + --gem-kb (set from visualViewport in JS) keep the
         promptbar above the on-screen keyboard: 88vh alone never shrinks when
         the keyboard opens, so the input ends up hidden behind it. */
      #gemini-panel:not(.fullscreen) {
        inset: auto; right: 0; bottom: 0; left: 0;
        width: 100vw; max-width: 100vw;
        height: var(--gem-kb, 88vh); max-height: var(--gem-kb, 88vh);
        height: var(--gem-kb, 88dvh); max-height: var(--gem-kb, 88dvh);
        border-radius: 18px 18px 0 0; border-bottom: none;
        box-shadow: 0 -14px 44px rgba(0, 0, 0, 0.8);
      }
      #gemini-promptbar { padding-bottom: 10px; padding-bottom: max(10px, env(safe-area-inset-bottom)); }
      .gem-greet-1, .gem-greet-2 { font-size: 30px; }
      #gemini-suggest { grid-template-columns: repeat(2, 1fr); }
      #gemini-chip { display: none; }
      #gemini-title-name { font-size: 14.5px; }
      /* 16px input font stops iOS Safari from auto-zooming on focus */
      #gemini-textarea { font-size: 16px; }
      /* Comfortable touch targets on phones (36px is too small) */
      .gem-icon-btn, #gemini-plus { width: 42px; height: 42px; }
      /* Header drag-to-dismiss the sheet */
      #gemini-topbar { touch-action: none; }
    }
    @media (min-width: 1025px) {
      #gemini-panel.fullscreen #gemini-sidebar {
        position: static; transform: none; box-shadow: none; height: auto; flex: 0 0 260px;
      }
      #gemini-panel.fullscreen.side-collapsed #gemini-sidebar { display: none; }
    }

    /* ---- Mobile usability: scroll containment, drawer backdrop, page lock ---- */
    #gemini-scroll, #gemini-sidebar {
      overscroll-behavior: contain; -webkit-overflow-scrolling: touch;
    }
    body.gem-chat-open { overflow: hidden; }
    #gemini-side-backdrop {
      display: none; position: absolute; inset: 0; z-index: 39;
      background: rgba(0, 0, 0, 0.5); border: none; padding: 0; cursor: default;
    }
    #gemini-side-backdrop.show { display: block; }
    #gemini-panel.fullscreen #gemini-side-backdrop { display: none !important; }

    /* ---- Workspace: projects, thread search, connector pills, rich cards ---- */
    #gemini-thread-search {
      width: 100%; background: #282a2c; border: 1px solid #333537; color: #e3e3e3;
      padding: 6px 10px; border-radius: 10px; font-size: 12px; outline: none;
      font-family: inherit; margin-bottom: 6px;
    }
    #gemini-thread-search::placeholder { color: var(--gem-muted); }
    #gemini-nb-list { display: flex; flex-direction: column; gap: 1px; margin-bottom: 6px; }
    .gem-nb-row {
      display: flex; align-items: center; justify-content: space-between; gap: 4px;
      padding: 5px 10px; border-radius: 8px; cursor: pointer; color: var(--gem-muted);
      font-size: 12.5px; font-family: inherit; border: none; background: none; width: 100%; text-align: left;
    }
    .gem-nb-row:hover { background: var(--gem-surface-hover); }
    .gem-nb-row.active { background: rgba(138, 180, 248, 0.12); color: var(--gem-text); font-weight: 600; }
    .gem-nb-row .gem-session-del { opacity: 0; }
    .gem-nb-row:hover .gem-session-del { opacity: 1; }
    #gemini-nb-form { display: none; padding: 2px 0 6px; }
    #gemini-nb-form.show { display: block; }
    #gemini-nb-form input, #gemini-nb-form textarea {
      width: 100%; background: #282a2c; border: 1px solid #333537; color: #e3e3e3;
      padding: 6px 8px; border-radius: 10px; font-size: 12px; outline: none;
      font-family: inherit; margin-bottom: 5px; resize: none;
    }
    #gemini-nb-save {
      width: 100%; background: #8ab4f8; color: #0b0e14; border: none; border-radius: 999px;
      padding: 6px 0; font-weight: 600; font-size: 12px; cursor: pointer; font-family: inherit;
    }
    .gem-conn-row { display: flex; align-items: center; gap: 5px; padding: 0 10px 6px; flex-wrap: wrap; }
    .gem-conn {
      display: inline-flex; align-items: center; gap: 4px; background: none;
      border: 1px solid var(--gem-border); color: var(--gem-muted); border-radius: 999px;
      padding: 3px 9px; font-size: 11px; cursor: pointer; font-family: inherit; font-weight: 500;
    }
    .gem-conn.on { color: #8ab4f8; border-color: #3c4a6b; background: rgba(66, 133, 244, 0.12); }
    .gem-badge {
      display: inline-flex; align-items: center; gap: 4px; font-size: 10.5px; font-weight: 500;
      border: 1px solid var(--gem-border); border-radius: 999px; padding: 2px 8px; color: var(--gem-muted);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 130px; flex: 0 0 auto;
    }
    .gem-badge.nb { color: #fdd663; border-color: #4a4331; background: rgba(253, 214, 99, 0.1); }
    .gem-badge.ctx { color: #81c995; border-color: #2d4a3a; background: rgba(129, 201, 149, 0.1); }
    .gem-genimg { margin-top: 10px; max-width: 300px; border: 1px solid var(--gem-border); border-radius: 14px; overflow: hidden; background: #1e1f20; }
    .gem-genimg img { display: block; width: 100%; }
    .gem-genimg-bar { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 10px; font-size: 11px; color: var(--gem-muted); }
    .gem-genimg-bar a { background: #8ab4f8; color: #0b0e14; border-radius: 999px; padding: 4px 12px; text-decoration: none; font-weight: 600; font-size: 11px; }
    .gem-tmdb { display: flex; gap: 10px; margin-top: 10px; padding: 10px; border: 1px solid var(--gem-border); border-radius: 14px; background: #1e1f20; }
    .gem-tmdb img { width: 64px; height: 96px; object-fit: cover; border-radius: 8px; flex: 0 0 auto; }
    .gem-tmdb-body { min-width: 0; font-size: 12.5px; color: var(--gem-text); }
    .gem-tmdb-body p { color: var(--gem-muted); margin: 4px 0 0; font-size: 12px; }
    @media (max-width: 480px) { .gem-badge { max-width: 92px; } }
  `;
  document.head.appendChild(style);

  // Plus Jakarta Sans fallback (Google Sans is proprietary; system-ui is final fallback)
  try {
    const fontLink = document.createElement('link');
    fontLink.rel = 'stylesheet';
    fontLink.href = 'https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600&display=swap';
    document.head.appendChild(fontLink);
  } catch (e) {}

  /* ============================================================
     SECTION 2: STORAGE & MULTI-SESSION MEMORY
     ============================================================ */
  const HISTORY_KEY = 'camaflix_ai_history';
  const SESSIONS_KEY = 'camaflix_ai_sessions';
  const MEMORY_KEY = 'camaflix_ai_memory';
  const TTS_KEY = 'camaflix_ai_tts';
  const WAKE_KEY = 'camaflix_ai_wakeword';
  const VOICE_KEY = 'camaflix_ai_voice';
  const VOICE_RATE_KEY = 'camaflix_ai_voice_rate';
  const MODEL_KEY = 'camaflix_ai_model';
  const GEMS_KEY = 'camaflix_ai_gems';
  const GEM_ACTIVE_KEY = 'camaflix_ai_gem_active';
  const NB_KEY = 'camaflix_ai_notebooks';
  const NB_ACTIVE_KEY = 'camaflix_ai_nb_active';
  const CONN_KEY = 'camaflix_ai_connectors';
  const TEMP_KEY = 'camaflix_ai_temp';
  const HISTORY_LIMIT = 12;
  const WEB_KEY = 'camaflix_ai_web';

  /* Temp chat (Gemini's incognito): nothing touches localStorage and the
     thread lives only in memory until it is switched off. */
  let tempChat = lsGet(TEMP_KEY, false) === true;
  let tempHistory = [];

  /* Composer + menu state: Create Image mode and the Web Search ON/OFF
     switch (grounding with google_search on the server). */
  let imageMode = false;
  let webOn = lsGet(WEB_KEY, true) !== false;

  function lsGet(key, fallback) {
    try { const v = JSON.parse(localStorage.getItem(key)); return v == null ? fallback : v; } catch (e) { return fallback; }
  }
  function lsSet(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }

  /* Haptic feedback (Android/Chrome; silently ignored elsewhere). */
  function buzz(pattern) { try { if (navigator.vibrate) navigator.vibrate(pattern); } catch (e) {} }

  function loadHistory() {
    if (tempChat) return tempHistory.slice(-HISTORY_LIMIT);
    const arr = lsGet(HISTORY_KEY, []);
    return Array.isArray(arr) ? arr.filter(m => m && typeof m.text === 'string').slice(-HISTORY_LIMIT) : [];
  }
  function saveToHistory(role, text) {
    if (tempChat) {
      tempHistory.push({ role: role, text: text });
      tempHistory = tempHistory.slice(-HISTORY_LIMIT);
      return;
    }
    const arr = loadHistory();
    arr.push({ role: role, text: text });
    lsSet(HISTORY_KEY, arr.slice(-HISTORY_LIMIT));
  }

  function loadMemory() { const m = lsGet(MEMORY_KEY, {}); return (m && typeof m === 'object' && !Array.isArray(m)) ? m : {}; }
  /* Auto-saved memory holds far more than names now: projects, attached files,
     tasks, notes, preferences... Values are trimmed and the store is capped
     at 40 keys (oldest dropped) so it never grows unbounded. */
  function mergeMemory(update) {
    if (!update || typeof update !== 'object') return loadMemory();
    const mem = loadMemory();
    Object.keys(update).forEach(k => {
      const key = String(k).trim().slice(0, 40);
      if (!key) return;
      mem[key] = String(update[k] == null ? '' : update[k]).slice(0, 300);
    });
    const keys = Object.keys(mem);
    if (keys.length > 40) keys.slice(0, keys.length - 40).forEach(k => { delete mem[k]; });
    lsSet(MEMORY_KEY, mem);
    renderSidebarMemory();
    return mem;
  }
  function clearMemory() { try { localStorage.removeItem(MEMORY_KEY); } catch (e) {} renderSidebarMemory(); }

  function loadSessions() { const s = lsGet(SESSIONS_KEY, []); return Array.isArray(s) ? s : []; }
  function saveSessions(s) { lsSet(SESSIONS_KEY, s.slice(-20)); }

  let sessionId = null;
  function collectThread() {
    const out = [];
    document.querySelectorAll('#gemini-stream .gem-msg').forEach(el => {
      const role = el.classList.contains('gem-user') ? 'user' : 'bot';
      const text = el.dataset.raw || el.textContent || '';
      if (text && !/Thinking/.test(text.slice(0, 20))) out.push({ role: role, text: text });
    });
    return out;
  }
  function sessionTitle(msgs) {
    const first = (msgs.find(m => m.role === 'user') || {}).text || 'New chat';
    return first.replace(/\s+/g, ' ').trim().slice(0, 42) || 'New chat';
  }
  function persistCurrentSession() {
    if (tempChat) return; /* temp chat: nothing is ever saved */
    const msgs = collectThread();
    if (!msgs.length) return;
    const sessions = loadSessions();
    if (!sessionId) sessionId = 's' + Date.now();
    const existing = sessions.find(s => s.id === sessionId);
    const entry = { id: sessionId, title: sessionTitle(msgs), ts: Date.now(), nb: activeNbId(), messages: msgs.slice(-60) };
    if (existing) Object.assign(existing, entry); else sessions.push(entry);
    saveSessions(sessions);
    renderSidebarSessions();
  }

  /* ============================================================
     SECTION 3: ATTACHMENTS (images, PDFs, videos) — like Gemini
     ============================================================ */
  let pendingFiles = []; // [{ mimeType, data, name }]
  const MAX_ATTACH = 3;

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

  function readFileB64(file) {
    return new Promise((resolve) => {
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = () => resolve({ mimeType: file.type, data: String(reader.result || '').split(',')[1] || '', name: file.name || '' });
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  }

  function filePillHtml(f, i) {
    if (/^image\//.test(f.mimeType)) {
      return '<div class="gem-img-pill"><img src="data:' + f.mimeType + ';base64,' + f.data + '" alt=""><span>' + escapeHtml(f.name || 'Image') + '</span><button type="button" class="gem-file-remove" data-i="' + i + '" aria-label="Remove attachment">' + IC.close + '</button></div>';
    }
    const ico = /^video\//.test(f.mimeType) ? IC.play : IC.doc;
    return '<div class="gem-img-pill gem-file-pill"><span class="gem-file-ico">' + ico + '</span><span>' + escapeHtml(f.name || (/^video\//.test(f.mimeType) ? 'Video' : 'PDF')) + '</span><button type="button" class="gem-file-remove" data-i="' + i + '" aria-label="Remove attachment">' + IC.close + '</button></div>';
  }

  function setPendingFiles(list) {
    pendingFiles = (list || []).slice(0, MAX_ATTACH);
    const wrap = document.getElementById('gemini-attach-preview');
    if (!wrap) return;
    if (!pendingFiles.length) { wrap.classList.remove('show'); wrap.innerHTML = ''; return; }
    wrap.innerHTML = pendingFiles.map(filePillHtml).join('');
    wrap.classList.add('show');
    wrap.querySelectorAll('.gem-file-remove').forEach(btn => {
      btn.addEventListener('click', () => {
        const i = parseInt(btn.getAttribute('data-i'), 10) || 0;
        const next = pendingFiles.slice();
        next.splice(i, 1);
        setPendingFiles(next);
      });
    });
  }
  function setPendingImage(img) { setPendingFiles(img ? [img] : []); }

  /* ============================================================
     SECTION 4: TTS & SPEECH RECOGNITION
     ============================================================ */
  let ttsEnabled = lsGet(TTS_KEY, false) === true; // TTS is OFF until the user enables it
  let wakeEnabled = lsGet(WAKE_KEY, false) === true;
  let femaleVoice = null;
  let speechUnlocked = false;

  function pickVoice() {
    if (!window.speechSynthesis) return;
    const voices = speechSynthesis.getVoices() || [];
    // 1) A voice the user explicitly picked in the sidebar
    const savedName = lsGet(VOICE_KEY, '');
    if (savedName) {
      const saved = voices.find(v => v.name === savedName);
      if (saved) { femaleVoice = saved; return; }
    }
    // 2) Auto default: natural female voice
    const prefer = ['Google UK English Female', 'Google US English', 'Aria', 'Jenny', 'Emma', 'Ava', 'Samantha', 'Victoria'];
    for (const name of prefer) {
      const hit = voices.find(v => v.name === name);
      if (hit) { femaleVoice = hit; return; }
    }
    femaleVoice = voices.find(v => /^en/i.test(v.lang) && /female|natural|neural/i.test(v.name)) ||
                  voices.find(v => /^en/i.test(v.lang)) || voices[0] || null;
  }

  function renderVoiceOptions() {
    if (!voiceSelect || !window.speechSynthesis) return;
    const voices = speechSynthesis.getVoices() || [];
    if (!voices.length) return;
    const current = (femaleVoice && femaleVoice.name) || '';
    const savedName = lsGet(VOICE_KEY, '');
    const active = savedName && voices.some(v => v.name === savedName) ? savedName : current;
    voiceSelect.innerHTML = '<option value="">Auto (default female)</option>' +
      voices.map(v => '<option value="' + escapeHtml(v.name) + '"' + (v.name === active ? ' selected' : '') + '>' +
        escapeHtml(v.name) + ' (' + escapeHtml(v.lang) + ')</option>').join('');
  }
  if (window.speechSynthesis) {
    pickVoice();
    speechSynthesis.onvoiceschanged = () => { pickVoice(); renderVoiceOptions(); };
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
    u.rate = voiceRate(); u.pitch = 1.04; u.lang = (femaleVoice && femaleVoice.lang) || 'en-US';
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
  // Existing custom Camaflix AI sparkle SVG (kept untouched)
  const SPARKLE_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="gemSparkGrad" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stop-color="#00f0ff"/><stop offset="45%" stop-color="#ff2df7"/><stop offset="100%" stop-color="#8a2dff"/></linearGradient></defs><path class="gem-spark-glow" d="M12 2 C13.2 8 16 10.8 22 12 C16 13.2 13.2 16 12 22 C10.8 16 8 13.2 2 12 C8 10.8 10.8 8 12 2 Z" fill="url(#gemSparkGrad)"/></svg>';

  // Line icons (SVG everywhere — no emojis in the UI)
  const IC = {
    menu: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
    speaker: '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="M3 9v6h4l5 4V5L7 9H3z"/><path d="M16.5 8.5a4.7 4.7 0 010 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    speakerOff: '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="M3 9v6h4l5 4V5L7 9H3z"/><path d="M16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    mic: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0013 0M12 17.5V21"/></svg>',
    send: '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="M3.4 20.4l17.8-8.4L3.4 3.6 3.4 10l12 2-12 2z"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5.5 5.5l13 13M18.5 5.5l-13 13"/></svg>',
    expand: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 15v5h-5M15 4h5v5M9 20H4v-5"/></svg>',
    collapse: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 20v-5h5M4 15h5v5M20 9h-5V4"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    copy: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/></svg>',
    check: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5l5 5L20 6.5"/></svg>',
    thumbUp: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M7 10.5V21H4a1 1 0 01-1-1v-8.5a1 1 0 011-1h3zm0 0l4.3-7.2A2.1 2.1 0 0115 5.2V9.5h4.4a2 2 0 012 2.4l-1.2 7A2 2 0 0118.2 21H7"/></svg>',
    thumbDown: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" transform="rotate(180 12 12)"><path d="M7 10.5V21H4a1 1 0 01-1-1v-8.5a1 1 0 011-1h3zm0 0l4.3-7.2A2.1 2.1 0 0115 5.2V9.5h4.4a2 2 0 012 2.4l-1.2 7A2 2 0 0118.2 21H7"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9.5 7V5a1 1 0 011-1h3a1 1 0 011 1v2M18 7l-1 13H7L6 7M10 11v6M14 11v6"/></svg>',
    brain: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3a2.5 2.5 0 00-2.5 2.5c-1.5.3-2.7 1.6-2.7 3.2 0 .8.3 1.5.8 2.1A3.2 3.2 0 006 16.4 2.8 2.8 0 009.5 21c.9 0 1.8-.4 2.5-1.1V4.1A2.5 2.5 0 009.5 3z"/><path d="M14.5 3A2.5 2.5 0 0117 5.5c1.5.3 2.7 1.6 2.7 3.2 0 .8-.3 1.5-.8 2.1a3.2 3.2 0 01.9 5.6 2.8 2.8 0 01-3.5 4.6c-.9 0-1.8-.4-2.5-1.1V4.1A2.5 2.5 0 0114.5 3z"/></svg>',
    gear: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 13.5a7.6 7.6 0 000-3l2-1.5-2-3.4-2.3 1a7.6 7.6 0 00-2.6-1.5L14 2.6h-4l-.5 2.5A7.6 7.6 0 006.9 6.6l-2.3-1-2 3.4 2 1.5a7.6 7.6 0 000 3l-2 1.5 2 3.4 2.3-1a7.6 7.6 0 002.6 1.5l.5 2.5h4l.5-2.5a7.6 7.6 0 002.6-1.5l2.3 1 2-3.4-2-1.5z"/></svg>',
    down: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4.5v14m0 0l-6-6m6 6l6-6"/></svg>',
    keyboard: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6.5 15.5h11"/></svg>',
    film: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7.5 4v16M16.5 4v16M3 9.5h4.5M3 14.5h4.5M16.5 9.5H21M16.5 14.5H21"/></svg>',
    play: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><path d="M7 4.5l13 7.5-13 7.5v-15z"/></svg>',
    search: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M20.5 20.5L16 16"/></svg>',
    flame: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 3s5.5 4.6 5.5 9.5a5.5 5.5 0 01-11 0c0-1.7.8-3.3 1.7-4.5C9.2 9.6 12 7.5 12 3z"/><path d="M12 21a5.5 5.5 0 01-5.5-5.5"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 11-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
    smile: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 14a4.6 4.6 0 007 0"/><path d="M9.2 9.6h.01M14.8 9.6h.01"/></svg>',
    wa: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M12 3.2a8.8 8.8 0 00-7.6 13.2L3.2 20.8l4.5-1.1A8.8 8.8 0 1012 3.2z"/><path d="M8.8 8.2c.4 3.2 3 5.9 6.2 6.4l1.2-1.7-2.2-1-1 .6c-1.2-.5-1.9-1.2-2.4-2.4l.6-1-1-2.2-1.4 1.3z" fill="currentColor" stroke="none"/></svg>',
    link: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a5 5 0 007.07 0l2.83-2.83a5 5 0 00-7.07-7.07L11 6"/><path d="M14 10a5 5 0 00-7.07 0L4.1 12.83a5 5 0 007.07 7.07L13 18"/></svg>',
    sparkles: '<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="M12 2.5l1.8 5.2 5.2 1.8-5.2 1.8L12 16.5l-1.8-5.2L5 9.5l5.2-1.8L12 2.5z"/><path d="M19 14l.9 2.6 2.6.9-2.6.9L19 21l-.9-2.6-2.6-.9 2.6-.9L19 14z"/></svg>',
    catalog: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7.5 4v16M16.5 4v16M3 9.5h4.5M3 14.5h4.5M16.5 9.5H21M16.5 14.5H21"/></svg>',
    chat: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a8 8 0 01-8 8H4l2.2-2.6A8 8 0 1121 12z"/><path d="M8.5 10.5h7M8.5 13.5h4.5"/></svg>',
    globe: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/></svg>',
    imageIc: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 18.5l5-5 3.5 3.5 3-3L21 18"/></svg>',
    bolt: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M13 2L4.5 13.5H11L9.5 22 19 9.5h-6.5L13 2z"/></svg>',
    star: '<svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor"><polygon points="12 2 15 9 22 9.3 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9.3 9 9"/></svg>',
    heart: '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21C7 16.5 2 13 2 8.5 2 5.4 4.4 3 7.5 3c1.8 0 3.4.9 4.5 2.3C13.1 3.9 14.7 3 16.5 3 19.6 3 22 5.4 22 8.5c0 4.5-5 8-10 12.5z"/></svg>'
  };

  const root = document.createElement('div');
  root.id = 'camaflix-ai-root';

  // Glossy navy-blue mirror sparkle for the floating button (no white box)
  const NAVY_SPARKLE_SVG = '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="gemNavyGrad" x1="0%" y1="100%" x2="100%" y2="0%"><stop offset="0%" stop-color="#00f0ff"/><stop offset="45%" stop-color="#ff2df7"/><stop offset="75%" stop-color="#8a2dff"/><stop offset="100%" stop-color="#00f0ff"/></linearGradient><linearGradient id="gemNavyGloss" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="rgba(255,255,255,0.55)"/><stop offset="40%" stop-color="rgba(255,255,255,0.08)"/><stop offset="100%" stop-color="rgba(255,255,255,0)"/></linearGradient></defs><path class="gem-navy-glow" d="M12 2 C13.2 8 16 10.8 22 12 C16 13.2 13.2 16 12 22 C10.8 16 8 13.2 2 12 C8 10.8 10.8 8 12 2 Z" fill="url(#gemNavyGrad)"/><path d="M12 2 C13.2 8 16 10.8 22 12 C16 13.2 13.2 16 12 22 C10.8 16 8 13.2 2 12 C8 10.8 10.8 8 12 2 Z" fill="url(#gemNavyGloss)"/></svg>';

  const fab = document.createElement('button');
  fab.id = 'gemini-fab';
  fab.type = 'button';
  fab.setAttribute('aria-label', 'Open Camaflix AI');
  fab.title = 'Camaflix AI \u2014 tap to chat, hold for voice';
  fab.innerHTML = NAVY_SPARKLE_SVG;

  const panel = document.createElement('div');
  panel.id = 'gemini-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', 'Camaflix AI Assistant');
  panel.innerHTML = `
    <div id="gemini-topbar">
      <button id="gemini-menu" type="button" aria-label="Menu">${IC.menu}</button>
      <div id="gemini-title">
        ${SPARKLE_SVG.replace('gemSparkGrad', 'gemSparkGrad2')}
        <span id="gemini-title-name">Camaflix AI</span>
        <button id="gemini-model-badge" type="button" title="Switch model">2.5 Flash \u25be</button>
        <span id="gemini-nb-badge" class="gem-badge nb" style="display:none"></span>
        <span id="gemini-page-badge" class="gem-badge ctx" style="display:none"></span>
      </div>
      <div id="gemini-topbar-actions">
        <button id="gemini-share" class="gem-icon-btn" type="button" aria-label="Share chat" title="Share chat">${IC.link}</button>
        <button id="gemini-tts" class="gem-icon-btn" type="button" aria-label="Toggle voice replies" title="Voice replies"></button>
        <button id="gemini-voice" class="gem-icon-btn" type="button" aria-label="Voice mode" title="Voice mode">${IC.mic}</button>
        <button id="gemini-expand" class="gem-icon-btn" type="button" aria-label="Full screen" title="Full screen">${IC.expand}</button>
        <button id="gemini-close" class="gem-icon-btn" type="button" aria-label="Close chat">${IC.close}</button>
      </div>
    </div>
    <div id="gemini-body">
      <button id="gemini-side-backdrop" type="button" tabindex="-1" aria-label="Close menu"></button>
      <div id="gemini-sidebar">
        <button id="gemini-newchat" type="button">+ New chat</button>
        <div class="gem-side-label">Projects</div>
        <div id="gemini-nb-list"></div>
        <div id="gemini-nb-form">
          <input id="gemini-nb-name" type="text" placeholder="Project name" maxlength="40">
          <textarea id="gemini-nb-ctx" rows="2" placeholder="Instructions the AI follows inside this project..." maxlength="1000"></textarea>
          <button id="gemini-nb-save" type="button">Save project</button>
        </div>
        <button id="gemini-nb-new" type="button">+ New project</button>
        <div class="gem-side-label">Recent</div>
        <input id="gemini-thread-search" type="text" placeholder="Search chats..." autocomplete="off">
        <div id="gemini-sessions"></div>
        <div class="gem-side-bottom">
          <div class="gem-side-sec" id="gem-sec-memory">
            <button type="button" class="gem-side-item">${IC.brain} <span>Memory</span><span class="gem-sec-arrow">\u25be</span></button>
            <div class="gem-sec-body">
              <div id="gemini-memory-body"></div>
              <button id="gemini-memory-clear" type="button">Clear Memory</button>
            </div>
          </div>
          <div class="gem-side-sec" id="gem-sec-voice">
            <button type="button" class="gem-side-item">${IC.speaker} <span>Voice &amp; TTS</span><span class="gem-sec-arrow">\u25be</span></button>
            <div class="gem-sec-body">
              <div class="gem-toggle-row"><span>Voice Replies (TTS)</span><label class="gem-switch"><input type="checkbox" id="gemini-tts-toggle"><em></em></label></div>
              <div class="gem-toggle-row"><span>"Hey Camaflix" Wake Word</span><label class="gem-switch"><input type="checkbox" id="gemini-wake-toggle"><em></em></label></div>
              <div class="gem-toggle-row" style="display:block">
                <span style="display:block;margin-bottom:4px">Assistant Voice (multi-voice)</span>
                <select id="gemini-voice-select" style="width:100%;background:#282a2c;border:1px solid #333537;color:#e3e3e3;padding:7px 8px;border-radius:10px;font-size:12px;outline:none;font-family:inherit"></select>
                <span style="display:block;margin:8px 0 4px">Speaking speed: <b id="gemini-voice-rate-val">1.0×</b></span>
                <input type="range" id="gemini-voice-rate" min="0.6" max="1.6" step="0.1" style="width:100%">
              </div>
            </div>
          </div>
          <div class="gem-side-sec" id="gem-sec-gems">
            <button type="button" class="gem-side-item">${IC.sparkles} <span>Gems</span><span class="gem-sec-arrow">\u25be</span></button>
            <div class="gem-sec-body">
              <div id="gemini-gems-list"></div>
              <button id="gemini-gem-new" type="button">+ New Gem</button>
            </div>
          </div>
          <div class="gem-side-sec" id="gem-sec-settings">
            <button type="button" class="gem-side-item">${IC.gear} <span>Settings</span><span class="gem-sec-arrow">\u25be</span></button>
            <div class="gem-sec-body">
              <div class="gem-toggle-row"><span>Temp chat (nothing saved)</span><label class="gem-switch"><input type="checkbox" id="gemini-temp-toggle"><em></em></label></div>
              <button id="gemini-clear-chats" type="button">Clear all chats</button>
            </div>
          </div>
        </div>
      </div>
      <div id="gemini-main">
        <div id="gemini-scroll">
          <div id="gemini-greeting">
            <div class="gem-greet-1" id="gem-greet-1">Hello there</div>
            <div class="gem-greet-2">What movie are we watching today?</div>
            <div id="gemini-suggest">
              <button type="button" class="gem-scard" data-q="Guess a movie from this plot: a man fights ghosts for money"><span class="gem-scard-ico">${IC.search}</span>Guess a movie from plot or photo</button>
              <button type="button" class="gem-scard" data-q="Top action movies by Rocky Kimomo"><span class="gem-scard-ico">${IC.flame}</span>Top action by Rocky</button>
              <button type="button" class="gem-scard" data-q="Resume what I was watching"><span class="gem-scard-ico">${IC.play}</span>Resume what I was watching</button>
              <button type="button" class="gem-scard" data-q="Cheer me up with a comedy"><span class="gem-scard-ico">${IC.smile}</span>Cheer me up with a comedy</button>
            </div>
          </div>
          <div id="gemini-stream"></div>
        </div>
        <form id="gemini-promptbar">
          <div class="gem-conn-row" id="gemini-conn-row">
            <button type="button" class="gem-conn" data-conn="catalog" title="Camaflix catalog grounding">${IC.catalog} Catalog</button>
            <button type="button" class="gem-conn" data-conn="tmdb" title="Live TMDB movie info">${IC.film} TMDB</button>
            <button type="button" class="gem-conn" data-conn="social" title="WhatsApp / YouTube channel links">${IC.chat} Social</button>
          </div>
          <div id="gemini-attach-preview"></div>
          <textarea id="gemini-textarea" rows="1" placeholder="Ask Camaflix AI" maxlength="4000"></textarea>
          <div class="gem-prompt-row">
            <button id="gemini-plus" type="button" aria-label="Attach image or screenshot" title="Attach image / screenshot">${IC.plus}</button>
            <input id="gemini-file" type="file" accept="image/*,.pdf,video/mp4,video/webm,.txt,.srt,.csv,.md,text/plain" multiple>
            <button id="gemini-chip" type="button" title="Ask about vision and the catalog">${IC.film} Vision &amp; Catalog</button>
            <span class="gem-prompt-spacer"></span>
            <button id="gemini-mic" type="button" aria-label="Voice mode" title="Voice mode">${IC.mic}</button>
            <button id="gemini-send" type="submit" aria-label="Send">${IC.send}</button>
          </div>
        </form>
        <button id="gemini-jump" type="button" aria-label="Scroll to latest">${IC.down} Latest</button>
      </div>
    </div>
  `;

  const overlay = document.createElement('div');
  overlay.id = 'gemini-voice-overlay';
  overlay.innerHTML = `
    <div id="gemini-voice-orb"></div>
    <div id="gemini-voice-state">Tap the mic and speak</div>
    <div id="gemini-voice-transcript"></div>
    <div id="gemini-voice-reply"></div>
    <div id="gemini-voice-controls">
      <button id="gemini-voice-text-btn" type="button">${IC.keyboard} Switch to Text</button>
      <button id="gemini-voice-mic" type="button" aria-label="Microphone">${IC.mic}</button>
      <button id="gemini-voice-close" type="button">${IC.close} Close</button>
    </div>
  `;

  root.appendChild(fab);
  root.appendChild(panel);
  root.appendChild(overlay);
  document.body.appendChild(root);

  const menuBtn = document.getElementById('gemini-menu');
  const sidebar = document.getElementById('gemini-sidebar');
  const closeBtn = document.getElementById('gemini-close');
  const expandBtn = document.getElementById('gemini-expand');
  const ttsBtn = document.getElementById('gemini-tts');
  const voiceBtn = document.getElementById('gemini-voice');
  const promptbar = document.getElementById('gemini-promptbar');
  const input = document.getElementById('gemini-textarea');
  const sendBtn = document.getElementById('gemini-send');
  const scrollEl = document.getElementById('gemini-scroll');
  const stream = document.getElementById('gemini-stream');
  const greeting = document.getElementById('gemini-greeting');
  const fileInput = document.getElementById('gemini-file');
  const plusBtn = document.getElementById('gemini-plus');
  const chipBtn = document.getElementById('gemini-chip');
  const micBtn = document.getElementById('gemini-mic');
  const jumpBtn = document.getElementById('gemini-jump');
  const voiceSelect = document.getElementById('gemini-voice-select');
  const sessionsEl = document.getElementById('gemini-sessions');
  const memoryEl = document.getElementById('gemini-memory-body');
  const ttsToggle = document.getElementById('gemini-tts-toggle');
  const wakeToggle = document.getElementById('gemini-wake-toggle');
  const voiceOverlayEl = overlay;
  const voiceMicBtn = document.getElementById('gemini-voice-mic');
  const voiceStateEl = document.getElementById('gemini-voice-state');
  const voiceTranscriptEl = document.getElementById('gemini-voice-transcript');
  const voiceReplyEl = document.getElementById('gemini-voice-reply');
  const shareBtn = document.getElementById('gemini-share');
  const gemsList = document.getElementById('gemini-gems-list');
  const gemNewBtn = document.getElementById('gemini-gem-new');
  const tempToggle = document.getElementById('gemini-temp-toggle');
  const nbList = document.getElementById('gemini-nb-list');
  const nbNewBtn = document.getElementById('gemini-nb-new');
  const nbForm = document.getElementById('gemini-nb-form');
  const nbNameIn = document.getElementById('gemini-nb-name');
  const nbCtxIn = document.getElementById('gemini-nb-ctx');
  const nbSaveBtn = document.getElementById('gemini-nb-save');
  const threadSearch = document.getElementById('gemini-thread-search');
  const connRow = document.getElementById('gemini-conn-row');
  const nbBadge = document.getElementById('gemini-nb-badge');
  const pageBadge = document.getElementById('gemini-page-badge');

  function setModelBadge(model) {
    const badge = document.getElementById('gemini-model-badge');
    if (!badge) return;
    const m = String(model || '');
    if (/2\.5-flash/.test(m) && !/lite/.test(m)) badge.textContent = '2.5 Flash \u25be';
    else if (/3\.5-flash-lite|flash-lite/.test(m)) badge.textContent = '3.5 Flash Lite \u25be';
    else if (m) badge.textContent = m.replace('gemini-', '').replace(/-/g, ' ') + ' \u25be';
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function mdInline(s) {
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, txt, href) {
      if (/^\/[A-Za-z0-9\-._~\/]*$/.test(href) || /^https:\/\/[^\s]+$/.test(href)) {
        return '<a href="' + href + '" class="gem-link">' + txt + '</a>';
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
        out.push('<div class="gem-h3">' + mdInline(t.replace(/^#{2,4}\s+/, '')) + '</div>');
      } else if (/^[-*]\s+/.test(t)) {
        out.push('<div class="gem-bullet"><span class="gem-dot-bullet">\u2022</span><span>' + mdInline(t.replace(/^[-*]\s+/, '')) + '</span></div>');
      } else {
        out.push('<div class="gem-line">' + mdInline(t) + '</div>');
      }
    }
    return out.join('');
  }

  function refreshWelcome() {
    const hasMsgs = stream.children.length > 0;
    greeting.classList.toggle('show', !hasMsgs);
    const mem = loadMemory();
    const g1 = document.getElementById('gem-greet-1');
    if (g1) g1.textContent = mem && mem.name ? 'Hello, ' + mem.name : 'Hello there';
  }

  /* --- Turn toolbars (Listen / thumbs up / thumbs down / Copy / Retry) --- */
  function copyText(raw, done) {
    const finish = () => { if (done) done(); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(raw).then(finish).catch(() => {});
    } else {
      try {
        const ta = document.createElement('textarea');
        ta.value = raw; document.body.appendChild(ta); ta.select();
        document.execCommand('copy'); ta.remove(); finish();
      } catch (e) {}
    }
  }
  /* Every bot turn gets the full toolbar: like / dislike sit side by side,
     copy rides with them, and Rerun is a labelled pill (icon + word) so the
     icon is always visible. opts.retry === false only hides it on restored
     history turns. */
  function toolsHtml(text, opts) {
    const retryBtn = (!opts || opts.retry !== false)
      ? '<button type="button" class="gem-tool gem-tool-retry" data-tool="retry" title="Rerun">' + IC.refresh + '<span>Rerun</span></button>'
      : '';
    return '<div class="gem-tools">' +
      '<button type="button" class="gem-tool gem-tool-listen" data-tool="listen" data-say="' + escapeHtml(text).slice(0, 400) + '" title="Listen">' + IC.speaker + '<span>Listen</span></button>' +
      '<button type="button" class="gem-tool" data-tool="up" title="Good response">' + IC.thumbUp + '</button>' +
      '<button type="button" class="gem-tool" data-tool="down" title="Bad response">' + IC.thumbDown + '</button>' +
      '<button type="button" class="gem-tool" data-tool="copy" title="Copy">' + IC.copy + '</button>' +
      retryBtn +
      '</div>';
  }
  function attachTurnTools(turn) {
    turn.querySelectorAll('.gem-tool').forEach(el => {
      el.addEventListener('click', () => {
        const kind = el.getAttribute('data-tool');
        buzz(12);
        if (kind === 'listen') speak(el.getAttribute('data-say') || turn.dataset.raw || '');
        else if (kind === 'copy') {
          const raw = turn.dataset.raw || '';
          copyText(raw, () => {
            buzz(18);
            el.innerHTML = IC.check; el.title = 'Copied!';
            setTimeout(() => { el.innerHTML = IC.copy; el.title = 'Copy'; }, 1600);
          });
        } else if (kind === 'retry') {
          buzz([15, 40, 15]);
          retryLastPrompt(turn);
        } else if (kind === 'up' || kind === 'down') {
          const tools = turn.querySelectorAll('.gem-tool[data-tool="up"],.gem-tool[data-tool="down"]');
          tools.forEach(t => t.classList.remove('active'));
          el.classList.add('active');
        }
      });
    });
  }

  function appendMessage(text, sender, opts) {
    opts = opts || {};
    const div = document.createElement('div');
    if (sender === 'bot') {
      div.className = 'gem-msg gem-ai';
      div.innerHTML = '<div class="gem-ai-spark' + (opts.loading ? ' gem-loading-spark' : '') + '">' + SPARKLE_SVG.replace('gemSparkGrad', 'gemSparkGrad' + (Date.now() % 97 + 3)) + '</div>' +
        '<div class="gem-ai-body">' + (opts.loading
          ? '<span class="gem-thinking"><i></i><i></i><i></i></span>'
          : renderBotHtml(text) + (opts.noTools ? '' : toolsHtml(text, { retry: false }))) + '</div>';
      if (!opts.loading) div.dataset.raw = text;
    } else {
      div.className = 'gem-msg gem-user';
      if (opts.imageData) {
        const img = document.createElement('img');
        img.className = 'gem-user-img';
        img.src = 'data:' + opts.imageData.mimeType + ';base64,' + opts.imageData.data;
        img.alt = 'Attached image';
        div.appendChild(img);
        if (opts.fileCount > 1) {
          const more = document.createElement('span');
          more.className = 'gem-file-more';
          more.textContent = '+' + (opts.fileCount - 1);
          div.appendChild(more);
        }
      }
      if (text) {
        const pill = document.createElement('div');
        pill.className = 'gem-user-pill';
        pill.textContent = text;
        div.appendChild(pill);
        /* Copy prompt tool on the user's own message. */
        const cp = document.createElement('button');
        cp.type = 'button';
        cp.className = 'gem-tool';
        cp.title = 'Copy prompt';
        cp.setAttribute('aria-label', 'Copy prompt');
        cp.innerHTML = IC.copy;
        cp.addEventListener('click', (ev) => {
          ev.preventDefault(); ev.stopPropagation();
          copyText(text, () => { buzz(18); cp.innerHTML = IC.check; cp.title = 'Copied!'; setTimeout(() => { cp.innerHTML = IC.copy; cp.title = 'Copy prompt'; }, 1600); });
        });
        div.appendChild(cp);
      }
    }
    stream.appendChild(div);
    scrollEl.scrollTop = scrollEl.scrollHeight;
    refreshWelcome();
    if (sender === 'bot' && !opts.loading) attachTurnTools(div);
    return div;
  }

  /* --- Smart auto-scroll + typewriter ---
     Follows the reply as it appears, pauses when the user scrolls up,
     and shows the ⬇️ Latest button to jump back down. */
  let autoScrollEnabled = true;
  function isNearBottom() {
    return scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight < 90;
  }
  function scrollToBottom() { scrollEl.scrollTop = scrollEl.scrollHeight; }
  scrollEl.addEventListener('scroll', () => {
    autoScrollEnabled = isNearBottom();
    jumpBtn.classList.toggle('show', !autoScrollEnabled);
  });
  jumpBtn.addEventListener('click', () => {
    scrollToBottom();
    autoScrollEnabled = true;
    jumpBtn.classList.remove('show');
  });

  function stopThinkingSpark(turn) {
    const sp = turn && turn.querySelector('.gem-loading-spark');
    if (sp) sp.classList.remove('gem-loading-spark');
  }

  async function typeOutResponse(turn, text) {
    stopThinkingSpark(turn);
    const body = turn.querySelector('.gem-ai-body');
    const parts = String(text || '').split(/(\s+)/);
    const step = Math.max(2, Math.ceil(parts.length / 70)); // finishes in ~70 ticks (~2s)
    let shown = 0;
    for (let i = 0; i < parts.length; i += step) {
      if (genStopped) break; /* user tapped Stop while it was typing out */
      shown = Math.min(parts.length, i + step);
      body.innerHTML = renderBotHtml(parts.slice(0, shown).join(''));
      if (autoScrollEnabled) scrollToBottom();
      await new Promise(r => setTimeout(r, 28));
    }
    body.innerHTML = renderBotHtml(genStopped ? parts.slice(0, shown).join('') + ' \u2026' : text);
    turn.dataset.raw = text;
    if (autoScrollEnabled) scrollToBottom();
  }

  /* --- Movie cards --- */
  function watchPathOf(c) {
    return c.type === 'series' ? '/watch/tv/' + c.slug + '/1/1' : '/watch/' + c.slug;
  }
  function pillOf(c) {
    if (c.is_coming_soon) return '<span class="gem-card-pill gem-pill-soon">Coming Soon</span>';
    if (c.is_vip) return '<span class="gem-card-pill gem-pill-vip">VIP</span>';
    return '<span class="gem-card-pill gem-pill-free">Free</span>';
  }
  function posterSrc(u) {
    if (typeof posterUrl === 'function') { try { return posterUrl(u, 300) || u; } catch (e) {} }
    return u || '/icon-512.png';
  }
  function cardsRowHtml(cards) {
    if (!cards || !cards.length) return '';
    const items = cards.map(c => `
      <div class="gem-card" data-slug="${escapeHtml(c.slug)}">
        <a class="gem-card-poster" href="${watchPathOf(c)}"><img src="${escapeHtml(posterSrc(c.poster_url))}" alt="${escapeHtml(c.title)} poster" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-512.png'"></a>
        <div class="gem-card-info">
          <a class="gem-card-title" href="${watchPathOf(c)}">${escapeHtml(c.title)}</a>
          <div class="gem-card-sub">${escapeHtml([c.interpreter, c.year, c.type === 'series' ? 'Series' : 'Movie'].filter(Boolean).join(' \u2022 '))}</div>
          ${pillOf(c)}
          <div class="gem-card-btns">
            <button type="button" class="gem-card-btn watch" data-nav="${watchPathOf(c)}">${IC.play} Watch</button>
            ${c.trailer_url ? '<button type="button" class="gem-card-btn" data-trailer-card="' + escapeHtml(c.slug) + '" title="Trailer">' + IC.film + '</button>' : ''}
            <button type="button" class="gem-card-btn" data-fav-card="${escapeHtml(c.title)}" title="+ My List">${IC.heart} My List</button>
          </div>
        </div>
      </div>`).join('');
    return '<div class="gem-cards-row">' + items + '</div>';
  }

  /* --- In-chat 16:9 trailer player --- */
  function videoPlaying() { return !!document.querySelector('.gem-trailer-frame video, .gem-trailer-frame iframe'); }
  function destroyTrailers(scope) {
    (scope || document).querySelectorAll('.gem-trailer-wrap').forEach(el => {
      el.querySelectorAll('iframe, video').forEach(f => { try { f.remove(); } catch (e) {} });
      el.remove();
    });
  }
  function trailerEmbedUrl(url) {
    const u = String(url || '');
    const yt = u.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
    if (yt) return 'https://www.youtube.com/embed/' + yt[1] + '?autoplay=1&rel=0';
    if (/\.(mp4|webm)([?#]|$)/i.test(u)) return null; // direct file \u2192 <video>
    return u;
  }
  function mountTrailer(container, url, card) {
    cancelSpeech();
    destroyTrailers(container);
    const wrap = document.createElement('div');
    wrap.className = 'gem-trailer-wrap';
    const embed = trailerEmbedUrl(url);
    if (embed) {
      wrap.innerHTML = '<div class="gem-trailer-frame"><iframe src="' + escapeHtml(embed) + '" allow="autoplay; encrypted-media; fullscreen" allowfullscreen title="Trailer"></iframe></div>';
    } else {
      wrap.innerHTML = '<div class="gem-trailer-frame"><video controls autoplay playsinline src="' + escapeHtml(url) + '"></video></div>';
    }
    const actions = document.createElement('div');
    actions.className = 'gem-trailer-actions';
    actions.innerHTML = '<button type="button" class="gem-trailer-close">' + IC.close + ' Close Trailer</button>' +
      (card ? '<button type="button" class="gem-trailer-watch" data-nav="' + watchPathOf(card) + '">' + IC.play + ' Watch Full Movie</button>' : '');
    wrap.appendChild(actions);
    container.appendChild(wrap);
    actions.querySelector('.gem-trailer-close').addEventListener('click', () => destroyTrailers(container));
    actions.querySelector('.gem-trailer-watch').addEventListener('click', () => {
      destroyTrailers(document);
      window.location.href = watchPathOf(card);
    });
    wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /* --- Agent actions --- */
  let navTimer = null;
  function handleNavigate(action, container) {
    const url = String(action.url || '');
    if (!/^\/[A-Za-z0-9\-._~\/]*$/.test(url)) return; // only relative site paths
    const pill = document.createElement('div');
    pill.className = 'gem-action-pill';
    pill.innerHTML = '<span class="gem-spinner"></span><a class="gem-action-label" href="' + escapeHtml(url) + '">' + escapeHtml(action.label || 'Opening...') + '</a><button type="button" class="gem-action-cancel">Cancel</button>';
    container.appendChild(pill);
    pill.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    speak(action.label || 'Opening...');
    navTimer = setTimeout(() => { navTimer = null; window.location.href = url; }, 1200);
    pill.querySelector('.gem-action-cancel').addEventListener('click', () => {
      if (navTimer) { clearTimeout(navTimer); navTimer = null; }
      pill.remove();
    });
  }
  function handleWhatsApp(action, container) {
    const a = document.createElement('a');
    a.className = 'gem-wa-btn';
    const text = 'Muraho Camaflix! Mdashaka ko muyongera "' + (action.movie || 'iri filimi') + '" kuri site. Murakoze!';
    a.href = 'https://wa.me/250798373539?text=' + encodeURIComponent(text);
    a.target = '_blank';
    a.rel = 'noopener';
    a.innerHTML = IC.wa + ' Request "' + escapeHtml(action.movie || 'this movie') + '" on WhatsApp';
    container.appendChild(a);
  }
  function handleTrailerAction(action, container) {
    if (!action.url) return;
    mountTrailer(container, action.url, action.card);
  }
  function processAction(action, container) {
    if (!action || !container) return;
    if (action.type === 'navigate') handleNavigate(action, container);
    else if (action.type === 'request_whatsapp') handleWhatsApp(action, container);
    else if (action.type === 'trailer') handleTrailerAction(action, container);
    else if (action.type === 'favorite' && action.title && typeof toggleFav === 'function') {
      const on = toggleFav(action.title);
      container.insertAdjacentHTML('beforeend',
        '<div class="gem-fav-note">' + IC.heart + ' ' + escapeHtml(action.title) + (on ? ' saved to My List' : ' removed from My List') + '</div>');
    }
  }

  /* --- Sidebar rendering & session ops --- */
  /* ---- Projects (Notebooks): threads grouped into workspace folders that
     carry their own AI instructions. All client-side, like Gemini's. ---- */
  function loadNotebooks() { const n = lsGet(NB_KEY, []); return Array.isArray(n) ? n : []; }
  function saveNotebooks(n) { lsSet(NB_KEY, Array.isArray(n) ? n : []); }
  function activeNbId() { const v = lsGet(NB_ACTIVE_KEY, null); return typeof v === 'string' ? v : null; }
  function activeNotebook() { return loadNotebooks().find(n => n && n.id === activeNbId()) || null; }
  function updateNbBadge() {
    const nb = activeNotebook();
    nbBadge.style.display = nb ? '' : 'none';
    if (nb) nbBadge.innerHTML = IC.film + ' ' + escapeHtml(nb.name);
  }
  function renderNotebooks() {
    const list = loadNotebooks(); const act = activeNbId();
    nbList.innerHTML = '<button type="button" class="gem-nb-row' + (!act ? ' active' : '') + '" data-nb="">' + IC.catalog + ' All threads</button>' +
      list.map(n => '<button type="button" class="gem-nb-row' + (act === n.id ? ' active' : '') + '" data-nb="' + escapeHtml(n.id) + '" title="' + escapeHtml(n.ctx || '') + '">' + IC.film + ' ' + escapeHtml(n.name) + '<span class="gem-session-del" role="button" aria-label="Delete project">' + IC.trash + '</span></button>').join('');
    nbList.querySelectorAll('.gem-nb-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('.gem-session-del')) return;
        const id = row.getAttribute('data-nb') || null;
        lsSet(NB_ACTIVE_KEY, id);
        renderNotebooks(); renderSidebarSessions(); updateNbBadge(); buzz(8);
      });
    });
    nbList.querySelectorAll('.gem-session-del').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = btn.closest('.gem-nb-row').getAttribute('data-nb');
        saveNotebooks(loadNotebooks().filter(n => n.id !== id));
        if (activeNbId() === id) lsSet(NB_ACTIVE_KEY, null);
        renderNotebooks(); renderSidebarSessions(); updateNbBadge(); buzz(12);
      });
    });
  }
  nbNewBtn.addEventListener('click', () => { nbForm.classList.toggle('show'); if (nbForm.classList.contains('show')) nbNameIn.focus(); });
  nbSaveBtn.addEventListener('click', () => {
    const name = (nbNameIn.value || '').trim();
    if (!name) { nbNameIn.focus(); return; }
    const nb = { id: 'nb' + Date.now(), name: name.slice(0, 40), ctx: (nbCtxIn.value || '').trim().slice(0, 1000) };
    saveNotebooks(loadNotebooks().concat([nb]));
    lsSet(NB_ACTIVE_KEY, nb.id);
    nbNameIn.value = ''; nbCtxIn.value = ''; nbForm.classList.remove('show');
    renderNotebooks(); renderSidebarSessions(); updateNbBadge(); buzz(12);
  });

  /* ---- Connector pills: which live sources the AI may use ---- */
  function loadConnectors() {
    const c = lsGet(CONN_KEY, {}); const o = c && typeof c === 'object' ? c : {};
    return { catalog: o.catalog !== false, tmdb: o.tmdb !== false, social: o.social !== false };
  }
  function renderConnectors() {
    if (!connRow) return;
    const c = loadConnectors();
    connRow.querySelectorAll('.gem-conn').forEach(p => p.classList.toggle('on', !!c[p.getAttribute('data-conn')]));
  }
  if (connRow) connRow.addEventListener('click', (e) => {
    const p = e.target.closest('.gem-conn'); if (!p) return;
    const c = loadConnectors(); const k = p.getAttribute('data-conn');
    c[k] = !c[k]; lsSet(CONN_KEY, c); renderConnectors(); buzz(12);
  });

  /* ---- Page-aware context badge (watch page / interpreter profile) ---- */
  function updatePageBadge() {
    if (!pageBadge) return;
    const p = window.location.pathname || '';
    let label = '';
    if (p.indexOf('/watch/') === 0) {
      const parts = p.split('/').filter(Boolean);
      const slug = (parts[1] === 'tv' ? parts[2] : parts[1]) || '';
      label = decodeURIComponent(slug).replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    } else if (p.indexOf('/umusobanuzi/') === 0) {
      label = decodeURIComponent(p.replace('/umusobanuzi/', '')).replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    }
    pageBadge.style.display = label ? '' : 'none';
    if (label) pageBadge.textContent = label;
  }

  function renderSidebarSessions() {
    const q = ((threadSearch && threadSearch.value) || '').trim().toLowerCase();
    const nb = activeNbId();
    const sessions = loadSessions().slice().sort((a, b) => (b.ts || 0) - (a.ts || 0))
      .filter(s => !nb || s.nb === nb)
      .filter(s => !q || String(s.title || '').toLowerCase().indexOf(q) !== -1);
    sessionsEl.innerHTML = sessions.length ? '' : '<div style="color:#5f6368;font-size:12.5px;padding:6px 10px">No saved chats yet</div>';
    sessions.forEach(s => {
      const row = document.createElement('div');
      row.className = 'gem-session-row' + (s.id === sessionId ? ' active' : '');
      row.innerHTML = '<span class="gem-session-title">' + escapeHtml(s.title) + '</span><button type="button" class="gem-session-del" aria-label="Delete chat">' + IC.trash + '</button>';
      row.querySelector('.gem-session-title').addEventListener('click', () => openSession(s.id));
      row.querySelector('.gem-session-del').addEventListener('click', (e) => { e.stopPropagation(); deleteSession(s.id); });
      sessionsEl.appendChild(row);
    });
  }
  function renderSidebarMemory() {
    const mem = loadMemory();
    const keys = Object.keys(mem);
    memoryEl.innerHTML = keys.length
      ? keys.map(k => '<div><b>' + escapeHtml(k) + ':</b> ' + escapeHtml(String(mem[k])) + '</div>').join('')
      : 'Nothing saved yet \u2014 tell me your name or favorite interpreter!';
  }
  function openSession(id) {
    persistCurrentSession();
    const s = loadSessions().find(x => x.id === id);
    if (!s) return;
    sessionId = id;
    lsSet(HISTORY_KEY, s.messages.slice(-HISTORY_LIMIT));
    stream.innerHTML = '';
    s.messages.forEach(m => appendMessage(m.text, m.role === 'user' ? 'user' : 'bot', { noTools: true }));
    closeSidebar();
    renderSidebarSessions();
    refreshWelcome();
  }
  function deleteSession(id) {
    saveSessions(loadSessions().filter(s => s.id !== id));
    if (id === sessionId) sessionId = null;
    renderSidebarSessions();
  }
  function newSession() {
    persistCurrentSession();
    try { localStorage.removeItem(HISTORY_KEY); } catch (e) {}
    tempHistory = [];
    sessionId = null;
    stream.innerHTML = '';
    destroyTrailers(stream);
    setPendingImage(null);
    closeSidebar();
    renderSidebarSessions();
    refreshWelcome();
    input.focus();
  }
  /* Drawer backdrop: tapping the dimmed area closes the sidebar (mobile). */
  const sideBackdrop = document.getElementById('gemini-side-backdrop');
  function syncSideBackdrop() {
    if (sideBackdrop) sideBackdrop.classList.toggle('show', sidebar.classList.contains('open') && !panel.classList.contains('fullscreen'));
  }
  function closeSidebar() {
    sidebar.classList.remove('open');
    panel.classList.remove('side-collapsed');
    syncSideBackdrop();
  }

  /* ============================================================
     SECTION 6: VOICE OVERLAY & WAKE WORD
     ============================================================ */
  function voiceState(state, on) {
    voiceOverlayEl.classList.toggle(state, !!on);
    if (state === 'listening') voiceStateEl.textContent = on ? 'Listening...' : 'Tap the mic and speak';
    if (state === 'speaking' && on) voiceStateEl.textContent = 'Speaking... tap mic to interrupt';
  }

  function openVoiceOverlay() {
    setPanel(false);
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
      voiceStateEl.textContent = 'Something went wrong \u2014 tap the mic to try again';
      return;
    }
    if (data.memoryUpdate) mergeMemory(data.memoryUpdate);
    setModelBadge(data.modelUsed);
    voiceReplyEl.innerHTML = renderBotHtml(data.reply) + cardsRowHtml(data.cards);
    attachCardHandlers(voiceReplyEl, data);
    if (data.action) processAction(data.action, voiceReplyEl);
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
    ttsBtn.innerHTML = ttsEnabled ? IC.speaker : IC.speakerOff;
    ttsBtn.classList.toggle('off', !ttsEnabled);
    if (!ttsEnabled) cancelSpeech();
  }

  /* --- Model picker (Auto / Fast / Balanced / Pro) --- */
  /* Every Gemini model the API currently offers is fetched live from
     /api/chat?models=1 (ListModels) and cached for a day, so new Google
     releases (3.x, thinking variants, anything next) appear in the picker
     automatically. */
  const MODELS_CACHE_KEY = 'camaflix_ai_models_v1';
  function loadModelCache() {
    const c = lsGet(MODELS_CACHE_KEY, null);
    if (c && c.ts && Date.now() - c.ts < 86400000 && Array.isArray(c.models) && c.models.length) return c.models;
    return null;
  }
  async function refreshModelList() {
    try {
      const res = await fetch('/api/chat?models=1');
      if (!res.ok) return;
      const data = await res.json();
      if (data && Array.isArray(data.models) && data.models.length) {
        lsSet(MODELS_CACHE_KEY, { ts: Date.now(), models: data.models.slice(0, 40) });
        if (modelMenu) renderModelMenu();
      }
    } catch (e) {}
  }
  function modelShortName(id) {
    return id.replace(/^gemini-/, '').replace(/-latest$/, '').split('-')
      .map(w => w === 'lite' ? 'Lite' : (/^\d/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
  }
  function updateModelBadge() {
    const badge = document.getElementById('gemini-model-badge');
    if (!badge) return;
    const v = String(lsGet(MODEL_KEY, '') || '');
    const labels = { '': 'Auto', 'fast': 'Fast', 'balanced': 'Balanced', 'pro': 'Thinking', 'thinking': 'Thinking' };
    badge.textContent = (labels[v] != null ? labels[v] : modelShortName(v)) + ' \u25be';
  }
  let modelMenu = null;
  function closeModelMenu() {
    if (modelMenu) { modelMenu.remove(); modelMenu = null; }
    document.removeEventListener('pointerdown', onModelMenuDoc, true);
  }
  function onModelMenuDoc(e) { if (modelMenu && !modelMenu.contains(e.target)) closeModelMenu(); }
  function renderModelMenu() {
    if (!modelMenu) return;
    const cur = String(lsGet(MODEL_KEY, '') || '');
    const base = [
      { id: '', name: 'Auto', desc: 'Picks the best model for you' },
      { id: 'fast', name: 'Fast', desc: 'gemini-2.5-flash \u2022 quickest replies + live tools' },
      { id: 'balanced', name: 'Balanced', desc: 'Smart and quick' },
      { id: 'thinking', name: 'Thinking', desc: 'gemini-2.5-pro \u2022 deep reasoning, shows its thought process' },
      { id: 'pro', name: 'Pro', desc: 'Deepest answers (slower)' }
    ];
    const live = loadModelCache() || [];
    const opts = live.length
      ? base.concat([{ divider: 'All models (' + live.length + ')' }], live.map(m => ({ id: m.id, name: m.name || modelShortName(m.id), desc: m.description || m.id })))
      : base;
    modelMenu.innerHTML = opts.map(o => o.divider
      ? '<div class="gem-model-div">' + escapeHtml(o.divider) + '</div>'
      : '<button type="button" class="gem-model-opt' + (cur === o.id ? ' active' : '') + '" data-v="' + escapeHtml(o.id) + '"><b>' + escapeHtml(o.name) + '</b><span>' + escapeHtml(o.desc) + '</span></button>'
    ).join('');
    modelMenu.querySelectorAll('.gem-model-opt').forEach(opt => {
      opt.addEventListener('click', () => {
        lsSet(MODEL_KEY, opt.getAttribute('data-v'));
        updateModelBadge();
        buzz(12);
        closeModelMenu();
      });
    });
  }
  document.getElementById('gemini-model-badge').addEventListener('click', (e) => {
    e.stopPropagation();
    buzz(8);
    if (modelMenu) { closeModelMenu(); return; }
    modelMenu = document.createElement('div');
    modelMenu.className = 'gem-model-menu';
    document.getElementById('gemini-title').appendChild(modelMenu);
    renderModelMenu();
    refreshModelList();
    setTimeout(() => document.addEventListener('pointerdown', onModelMenuDoc, true), 0);
  });

  /* --- Gems: saved personas with their own instructions --- */
  function loadGems() { const g = lsGet(GEMS_KEY, []); return Array.isArray(g) ? g : []; }
  function renderGems() {
    if (!gemsList) return;
    const gems = loadGems();
    const active = lsGet(GEM_ACTIVE_KEY, null);
    gemsList.innerHTML = gems.length ? '' : '<div style="color:#5f6368;font-size:12.5px;padding:4px 0">No Gems yet \u2014 create one to give the AI a role.</div>';
    gems.forEach(g => {
      const row = document.createElement('div');
      row.className = 'gem-gem-row' + (g.id === active ? ' active' : '');
      row.innerHTML = '<button type="button" class="gem-gem-name" title="Use this Gem"><span class="gem-gem-dot">' + IC.sparkles + '</span>' + escapeHtml(g.name) + '</button>' +
        '<button type="button" class="gem-session-del" aria-label="Delete Gem">' + IC.trash + '</button>';
      row.querySelector('.gem-gem-name').addEventListener('click', () => {
        const isActive = lsGet(GEM_ACTIVE_KEY, null) === g.id;
        lsSet(GEM_ACTIVE_KEY, isActive ? null : g.id);
        buzz(10);
        renderGems();
      });
      row.querySelector('.gem-session-del').addEventListener('click', (e) => {
        e.stopPropagation();
        lsSet(GEMS_KEY, loadGems().filter(x => x.id !== g.id));
        if (lsGet(GEM_ACTIVE_KEY, null) === g.id) lsSet(GEM_ACTIVE_KEY, null);
        buzz(12);
        renderGems();
      });
      gemsList.appendChild(row);
    });
  }
  gemNewBtn.addEventListener('click', () => {
    const name = (window.prompt('Name your Gem (e.g. Kinyarwanda tutor)') || '').trim().slice(0, 40);
    if (!name) return;
    const prompt = (window.prompt('What should this Gem always do? Its instructions.') || '').trim().slice(0, 2000);
    if (!prompt) return;
    const gems = loadGems();
    gems.push({ id: 'g' + Date.now(), name: name, prompt: prompt });
    lsSet(GEMS_KEY, gems);
    buzz(14);
    renderGems();
  });

  /* --- Temp chat: like Gemini's temporary chats, nothing is stored --- */
  function setTempEnabled(on) {
    tempChat = !!on;
    lsSet(TEMP_KEY, tempChat);
    tempToggle.checked = tempChat;
    if (tempChat) { tempHistory = []; sessionId = null; }
    renderSidebarSessions();
  }
  tempToggle.addEventListener('change', () => {
    setTempEnabled(tempToggle.checked);
    buzz(10);
  });

  /* --- Share: copies the whole conversation to the clipboard --- */
  shareBtn.addEventListener('click', () => {
    const msgs = collectThread();
    if (!msgs.length) { buzz([20, 40, 20]); return; }
    const text = 'Camaflix AI chat\n\n' + msgs.map(m => (m.role === 'user' ? 'Me: ' : 'Camaflix AI: ') + m.text).join('\n\n');
    copyText(text, () => {
      buzz(18);
      shareBtn.title = 'Copied!';
      setTimeout(() => { shareBtn.title = 'Share chat'; }, 1600);
    });
  });

  /* ============================================================
     SECTION 7: API + EVENT LISTENERS
     ============================================================ */
  function continueWatchingPayload() {
    const map = lsGet('camaflix_progress_v1', {}) || {};
    return Object.keys(map).map(t => ({ title: t, percent: map[t] && map[t].d ? Math.round((map[t].p || 0) / map[t].d * 100) : 0, ts: (map[t] && map[t].ts) || 0 }))
      .sort((a, b) => b.ts - a.ts).slice(0, 5);
  }

  /* Interruption support: the in-flight fetch can be aborted from the Stop
     button (send button swaps to Stop while generating). */
  let activeAbort = null;
  let generating = false;
  let genStopped = false;
  let lastPrompt = null;

  function stopGeneration() {
    if (!generating) return;
    genStopped = true;
    buzz([20, 40, 20]);
    if (activeAbort) { try { activeAbort.abort(); } catch (e) {} }
  }

  function setGeneratingUI(on) {
    generating = on;
    promptbar.classList.toggle('gem-generating', on);
    if (on) { sendBtn.innerHTML = IC.close; sendBtn.setAttribute('aria-label', 'Stop'); sendBtn.title = 'Stop generating'; }
    else { sendBtn.innerHTML = IC.send; sendBtn.setAttribute('aria-label', 'Send'); sendBtn.title = 'Send'; }
  }

  /* Reads the server's SSE chat stream: every Gemini token lands through
     onDelta() the instant it is generated (the real Gemini feel), and the
     closing done event carries the parsed reply + markers. Falls back to the
     plain JSON shape for older cached responses. */
  async function requestChat(text, image, loadingEl, onDelta, opts) {
    const past = loadHistory();
    const payload = {
      message: text || '',
      history: past.map(m => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text })),
      currentPath: window.location.pathname,
      userMemory: loadMemory(),
      continueWatching: continueWatchingPayload(),
      myList: lsGet('camaflix_favorites_v1', []),
      model: lsGet(MODEL_KEY, ''),
      web: webOn,
      gem: (function () { const g = (lsGet(GEMS_KEY, []) || []).find(g => g && g.id === lsGet(GEM_ACTIVE_KEY, null)); return g ? String(g.prompt || '').slice(0, 2000) : ''; })(),
      notebook: (function () { const nb = activeNotebook(); return nb && nb.ctx ? String(nb.ctx).slice(0, 2000) : ''; })(),
      connectors: loadConnectors(),
      tempChat: tempChat
    };
    if (opts && opts.imageGen) payload.imageGen = true;
    if (Array.isArray(image) && image.length) payload.files = image;
    else if (image && image.data) payload.files = [image];
    activeAbort = new AbortController();
    const signal = activeAbort.signal;
    const fail = (msg, retry) => {
      if (loadingEl) {
        stopThinkingSpark(loadingEl);
        loadingEl.querySelector('.gem-ai-body').innerHTML = renderBotHtml(msg) + toolsHtml(msg, { retry: !!retry });
        loadingEl.dataset.raw = msg;
        attachTurnTools(loadingEl);
      }
      buzz([30, 60, 30]);
      return null;
    };
    /* Create Image mode: plain JSON round-trip to the Imagen 3 endpoint
       instead of the streaming chat pipe. */
    if (opts && opts.imageGen) {
      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: signal,
          body: JSON.stringify(payload)
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) return fail(j.error || 'Image generation failed. Please try again.', true);
        return j;
      } catch (eImg) {
        return fail('Network error. Please check your connection.', true);
      }
    }
    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal
      });
      const ctype = res.headers.get('content-type') || '';
      if (res.ok && ctype.indexOf('text/event-stream') !== -1 && res.body && res.body.getReader) {
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '', acc = '', finalData = null, streamErr = null;
        for (;;) {
          let chunk;
          try { chunk = await reader.read(); }
          catch (eRead) { if (eRead && eRead.name === 'AbortError') throw eRead; break; }
          if (chunk.done) break;
          buf += dec.decode(chunk.value, { stream: true });
          let nl;
          while ((nl = buf.indexOf('\n')) !== -1) {
            const line = buf.slice(0, nl).trim();
            buf = buf.slice(nl + 1);
            if (line.indexOf('data:') !== 0) continue;
            const payload = line.slice(5).trim();
            if (!payload) continue;
            let ev = null;
            try { ev = JSON.parse(payload); } catch (eEv) { continue; }
            if (ev.delta && typeof onDelta === 'function') {
              acc += ev.delta;
              onDelta(acc, ev.delta);
            } else if (ev.delta) {
              acc += ev.delta;
            } else if (ev.done) {
              finalData = ev;
            } else if (ev.error) {
              streamErr = ev.error;
            }
          }
        }
        if (streamErr) return fail(streamErr, !acc);
        if (finalData) return finalData;
        if (acc) return { reply: acc, action: null, cards: [], memoryUpdate: null, interrupted: true };
        return fail('The assistant returned an empty response. Please try again.', true);
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return fail(data.error || 'Sorry, something went wrong.', true);
      return data;
    } catch (err) {
      if (err && err.name === 'AbortError') {
        if (loadingEl) {
          stopThinkingSpark(loadingEl);
          const msg = '\u23f9 Stopped.';
          loadingEl.querySelector('.gem-ai-body').innerHTML = renderBotHtml(msg) + toolsHtml(msg, { retry: true });
          loadingEl.dataset.raw = msg;
          attachTurnTools(loadingEl);
        }
        return { stopped: true };
      }
      return fail('Network error. Please check your connection.', true);
    } finally {
      activeAbort = null;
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
        if (card && card.trailer_url) mountTrailer(el.closest('.gem-msg') || scope, card.trailer_url, card);
      });
    });
    scope.querySelectorAll('[data-fav-card]').forEach(el => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        if (typeof toggleFav !== 'function') return;
        const on = toggleFav(el.getAttribute('data-fav-card'), e);
        el.innerHTML = IC.heart + ' ' + (on ? 'Saved' : 'My List');
        buzz(10);
      });
    });
    scope.querySelectorAll('.gem-follow').forEach(el => {
      el.addEventListener('click', () => {
        const q = el.getAttribute('data-q');
        if (q) runPrompt(q, null, true);
      });
    });
  }

  function applyChatResponse(data, bubble) {
    if (data.memoryUpdate) mergeMemory(data.memoryUpdate);
    /* Auto shows the model that actually answered; an explicit pick keeps
       showing the user's own selection. */
    if (String(lsGet(MODEL_KEY, '') || '')) updateModelBadge();
    else setModelBadge(data.modelUsed);
    const aiBody = bubble.querySelector('.gem-ai-body');
    if (data.thoughtSummary) {
      aiBody.insertAdjacentHTML('afterbegin',
        '<details class="gem-thought"><summary>' + IC.sparkles + ' Show Thinking</summary>' +
        '<div class="gem-thought-body">' + escapeHtml(data.thoughtSummary) + '</div></details>');
    }
    if (data.sources && data.sources.length) {
      aiBody.insertAdjacentHTML('beforeend',
        '<div class="gem-sources"><div class="gem-sources-t">Web Sources</div>' +
        '<div class="gem-src-row">' +
        data.sources.map(s => {
          let host = '';
          try { host = new URL(s.uri).hostname.replace(/^www\./, ''); } catch (eHost) {}
          const fav = host ? '<img class="gem-src-fav" src="https://www.google.com/s2/favicons?sz=32&domain=' + encodeURIComponent(host) + '" alt="" width="14" height="14" loading="lazy">' : '';
          return '<a class="gem-src-chip" href="' + escapeHtml(s.uri || '') + '" target="_blank" rel="noopener" title="' + escapeHtml(s.title || s.uri || '') + '">' + fav + '<span>' + escapeHtml(host || s.title || s.uri || 'source') + '</span></a>';
        }).join('') +
        '</div></div>');
    }
    if (data.tmdb && data.tmdb.found) {
      const t = data.tmdb;
      bubble.querySelector('.gem-ai-body').insertAdjacentHTML('beforeend',
        '<div class="gem-tmdb">' + (t.poster ? '<img src="' + escapeHtml(t.poster) + '" alt="" loading="lazy">' : '') +
        '<div class="gem-tmdb-body"><b>' + escapeHtml(t.title || '') + (t.year ? ' (' + escapeHtml(t.year) + ')' : '') + '</b>' +
        (t.rating != null ? ' ' + IC.star + ' ' + t.rating : '') +
        (t.overview ? '<p>' + escapeHtml(t.overview) + '</p>' : '') + '</div></div>');
    }
    if (data.image && data.image.url) {
      bubble.querySelector('.gem-ai-body').insertAdjacentHTML('beforeend',
        '<div class="gem-genimg"><img src="' + escapeHtml(data.image.url) + '" alt="' + escapeHtml(data.image.prompt || 'AI generated image') + '" loading="lazy">' +
        '<div class="gem-genimg-bar"><span>' + IC.sparkles + ' AI generated</span><a href="' + escapeHtml(data.image.url) + '" download="camaflix-ai-poster.png" target="_blank" rel="noopener">Download</a></div></div>');
    }
    if (data.cards && data.cards.length) bubble.querySelector('.gem-ai-body').insertAdjacentHTML('beforeend', cardsRowHtml(data.cards));
    if (Array.isArray(data.followUps) && data.followUps.length) {
      bubble.querySelector('.gem-ai-body').insertAdjacentHTML('beforeend',
        '<div class="gem-followups">' +
        data.followUps.map(f => '<button type="button" class="gem-follow" data-q="' + escapeHtml(f) + '">' + escapeHtml(f) + '</button>').join('') +
        '</div>');
    }
    if (data.action) processAction(data.action, bubble.querySelector('.gem-ai-body'));
    attachCardHandlers(bubble, data);
    speak(data.reply);
  }

  function autoGrow() {
    input.style.height = 'auto';
    input.style.height = Math.min(input.scrollHeight, 160) + 'px';
  }
  input.addEventListener('input', autoGrow);
  input.addEventListener('focus', () => promptbar.classList.add('focused'));
  input.addEventListener('blur', () => promptbar.classList.remove('focused'));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (typeof promptbar.requestSubmit === 'function') promptbar.requestSubmit();
      else promptbar.dispatchEvent(new Event('submit', { cancelable: true }));
    }
  });

  /* Free-tier message cap: 20 chats per day for non-VIP devices. VIP and
     owner devices (deviceVip()) are unlimited. Usage lives in localStorage
     per calendar day; the server adds a generous per-IP abuse brake. */
  const FREE_CHAT_LIMIT = 20;
  function chatUsage() {
    const today = new Date().toISOString().slice(0, 10);
    try {
      const u = JSON.parse(localStorage.getItem('camaflix_chat_usage') || '{}');
      if (u && u.date === today && typeof u.count === 'number') return u;
    } catch (e) {}
    return { date: today, count: 0 };
  }
  function bumpChatUsage() {
    const u = chatUsage();
    u.count += 1;
    try { localStorage.setItem('camaflix_chat_usage', JSON.stringify(u)); } catch (e) {}
  }
  function chatLimitReached() {
    if (typeof deviceVip === 'function' && deviceVip()) return false;
    return chatUsage().count >= FREE_CHAT_LIMIT;
  }
  function showChatLimitBubble() {
    const msg = 'You have used all ' + FREE_CHAT_LIMIT + ' free Camaflix AI messages for today. Your messages reset at midnight \u2014 or activate a VIP pass on this device for unlimited AI chats.';
    const m = appendMessage('', 'bot', {});
    const body = m.querySelector('.gem-ai-body');
    body.innerHTML = renderBotHtml(msg);
    m.dataset.raw = msg;
    attachTurnTools(m);
    if (autoScrollEnabled) scrollToBottom();
    buzz([30, 60, 30]);
  }

  async function runPrompt(text, files, appendUser) {
    if (generating) return;
    if (chatLimitReached()) { showChatLimitBubble(); return; }
    bumpChatUsage();
    const attachList = Array.isArray(files) ? files : (files ? [files] : []);
    lastPrompt = { text: text || '', image: attachList.length === 1 ? attachList[0] : null, files: attachList };
    if (appendUser) {
      const firstImg = attachList.find(f => /^image\//.test(f.mimeType));
      appendMessage(text, 'user', { imageData: firstImg || null, fileCount: attachList.length });
      saveToHistory('user', text || (firstImg ? '[screenshot]' : '[' + (attachList[0] && attachList[0].name || 'attachment') + ']'));
    }
    genStopped = false;
    input.value = '';
    autoGrow();
    input.disabled = true;
    cancelSpeech();
    destroyTrailers(stream);
    setGeneratingUI(true); /* send button becomes the Stop button */
    const loadingMsg = appendMessage('', 'bot', { loading: true });
    if (autoScrollEnabled) scrollToBottom();
    /* Live streaming: the reply renders token-by-token as Gemini generates it,
       with a blinking cursor, exactly like the real Gemini app. */
    let streamed = false;
    const onDelta = (acc) => {
      if (genStopped) return;
      if (!streamed) { streamed = true; stopThinkingSpark(loadingMsg); }
      const body = loadingMsg.querySelector('.gem-ai-body');
      body.innerHTML = renderBotHtml(acc) + '<span class="gem-cursor"></span>';
      if (autoScrollEnabled) scrollToBottom();
    };
    const data = await requestChat(text, attachList, loadingMsg, onDelta, { imageGen: imageMode && !attachList.length });
    imageMode = false;
    if (input) input.placeholder = 'Ask Camaflix AI';

    if (data && !data.stopped) {
      saveToHistory('bot', data.reply);
      if (!streamed) await typeOutResponse(loadingMsg, data.reply);
      else {
        const body = loadingMsg.querySelector('.gem-ai-body');
        body.innerHTML = renderBotHtml(data.reply);
        loadingMsg.dataset.raw = data.reply;
      }
      if (!genStopped || streamed) {
        applyChatResponse(data, loadingMsg);
        if (!data.interrupted) buzz(12);
      }
      /* The turn toolbar (like / dislike / copy / Rerun) must land on EVERY
         reply, streamed or typed out - streamed finals previously skipped it. */
      const finalBody = loadingMsg.querySelector('.gem-ai-body');
      if (finalBody && !finalBody.querySelector('.gem-tools')) finalBody.insertAdjacentHTML('beforeend', toolsHtml(data.reply));
      attachTurnTools(loadingMsg);
      persistCurrentSession();
      if (autoScrollEnabled) scrollToBottom();
    }
    setGeneratingUI(false);
    input.disabled = false;
    autoGrow();
    input.focus();
  }

  /* Rerun the last prompt after a failure or a stop — the failed bubble is
     removed and the exact same message + attachment is sent again. */
  function retryLastPrompt(bubbleEl) {
    if (!lastPrompt || generating) return;
    if (bubbleEl && bubbleEl.remove) bubbleEl.remove();
    runPrompt(lastPrompt.text, lastPrompt.image, false);
  }

  promptbar.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (generating) { stopGeneration(); return; } /* send button doubles as Stop */
    const text = input.value.trim();
    if (!text && !pendingFiles.length) return;
    const sentFiles = pendingFiles;
    setPendingFiles([]);
    buzz(10);
    await runPrompt(text, sentFiles, true);
  });

  // + menu: Upload Image/File, Create Image, Web Search ON/OFF, Fast/Thinking.
  let plusMenu = null;
  function closePlusMenu() {
    if (plusMenu) { plusMenu.remove(); plusMenu = null; }
    document.removeEventListener('pointerdown', onPlusMenuDoc, true);
  }
  function onPlusMenuDoc(e) { if (plusMenu && !plusMenu.contains(e.target) && e.target !== plusBtn) closePlusMenu(); }
  function renderPlusMenu() {
    if (!plusMenu) return;
    const cur = String(lsGet(MODEL_KEY, '') || '');
    plusMenu.innerHTML =
      '<button type="button" class="gem-plus-opt" data-pm="upload">' + IC.imageIc + ' Upload Image / File</button>' +
      '<button type="button" class="gem-plus-opt' + (imageMode ? ' active' : '') + '" data-pm="create">' + IC.sparkles + ' Create Image</button>' +
      '<button type="button" class="gem-plus-opt' + (webOn ? ' active' : '') + '" data-pm="web">' + IC.globe + ' Web Search: <b>' + (webOn ? 'ON' : 'OFF') + '</b></button>' +
      '<div class="gem-model-div">Answer mode</div>' +
      '<button type="button" class="gem-plus-opt' + (cur === 'fast' ? ' active' : '') + '" data-pm="fast">' + IC.bolt + ' Fast <span>gemini-2.5-flash \u2022 low latency + live tools</span></button>' +
      '<button type="button" class="gem-plus-opt' + (cur === 'thinking' || cur === 'pro' ? ' active' : '') + '" data-pm="thinking">' + IC.brain + ' Thinking <span>gemini-2.5-pro \u2022 deep reasoning</span></button>';
    plusMenu.querySelectorAll('.gem-plus-opt').forEach(opt => {
      opt.addEventListener('click', () => {
        const pm = opt.getAttribute('data-pm');
        buzz(8);
        if (pm === 'upload') { closePlusMenu(); fileInput.click(); return; }
        if (pm === 'create') { imageMode = !imageMode; input.placeholder = imageMode ? 'Describe the image to create...' : 'Ask Camaflix AI'; }
        else if (pm === 'web') { webOn = !webOn; lsSet(WEB_KEY, webOn); }
        else if (pm === 'fast') { lsSet(MODEL_KEY, 'fast'); updateModelBadge(); }
        else if (pm === 'thinking') { lsSet(MODEL_KEY, 'thinking'); updateModelBadge(); }
        renderPlusMenu();
      });
    });
  }
  plusBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    buzz(8);
    if (plusMenu) { closePlusMenu(); return; }
    plusMenu = document.createElement('div');
    plusMenu.className = 'gem-plus-menu';
    promptbar.appendChild(plusMenu);
    renderPlusMenu();
    document.addEventListener('pointerdown', onPlusMenuDoc, true);
  });
  fileInput.addEventListener('change', async () => {
    const picked = Array.from(fileInput.files || []).slice(0, MAX_ATTACH);
    fileInput.value = '';
    const next = pendingFiles.slice();
    for (const file of picked) {
      if (next.length >= MAX_ATTACH) break;
      if (/^image\//.test(file.type)) {
        const img = await compressImage(file);
        if (img) next.push({ mimeType: img.mimeType, data: img.data, name: file.name || 'Image' });
      } else if (/^application\/pdf$/.test(file.type) || /^video\/(mp4|webm)$/.test(file.type)) {
        if (file.size > 2600000) { continue; } // keeps base64 under the server cap
        const raw = await readFileB64(file);
        if (raw && raw.data) next.push(raw);
      } else if (/^(text\/plain|text\/csv|text\/markdown|application\/x-subrip)/.test(file.type) || /\.(txt|srt|csv|md)$/i.test(file.name || '')) {
        /* Documents: .txt, .srt subtitles, .csv, .md - read as plain text so
           Gemini can summarize/translate them (0.9 MB of text is plenty). */
        if (file.size > 900000) { continue; }
        const raw = await readFileB64(file);
        if (raw && raw.data) next.push({ mimeType: 'text/plain', data: raw.data, name: file.name || 'Document' });
      }
    }
    setPendingFiles(next);
  });
  input.addEventListener('paste', async (e) => {
    const items = (e.clipboardData && e.clipboardData.items) || [];
    for (const it of items) {
      if (it.type && it.type.indexOf('image/') === 0) {
        e.preventDefault();
        if (pendingFiles.length >= MAX_ATTACH) return;
        const img = await compressImage(it.getAsFile());
        if (img) setPendingFiles(pendingFiles.concat([{ mimeType: img.mimeType, data: img.data, name: 'Pasted image' }]));
        return;
      }
    }
  });

  // Floating button: tap toggles chat, long-press (550ms) opens Voice Mode
  let pressTimer = null, longPressFired = false;
  fab.addEventListener('pointerdown', () => {
    unlockSpeech();
    longPressFired = false;
    pressTimer = setTimeout(() => { longPressFired = true; pressTimer = null; openVoiceOverlay(); }, 550);
  });
  const cancelPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };
  fab.addEventListener('pointerup', cancelPress);
  fab.addEventListener('pointerleave', cancelPress);
  fab.addEventListener('pointercancel', cancelPress);
  /* ---- Mobile usability helpers ----
     setPanel(): the single open/close path; locks the page behind the phone
     sheet, keeps the keyboard-aware height in sync, and only auto-focuses
     the input (which pops the soft keyboard) when a real mouse pointer is
     present - on phones the welcome screen stays readable first. */
  const FOCUS_OK = !(window.matchMedia && matchMedia('(pointer: coarse)').matches && matchMedia('(max-width: 768px)').matches);
  function setPanel(open) {
    panel.classList.toggle('open', !!open);
    try { window.cfSetTitle && cfSetTitle(open ? ['Camaflix AI'] : null); } catch (eT) {}
    document.body.classList.toggle('gem-chat-open', !!open);
    if (open) { refreshWelcome(); if (FOCUS_OK) input.focus(); syncVv(); updatePageBadge(); }
    else { panel.style.removeProperty('--gem-kb'); panel.style.transform = ''; }
  }
  /* Track the visual viewport so the sheet is exactly as tall as the visible
     area: with the soft keyboard open the promptbar stays above it instead of
     being covered (100vh/88vh never shrinks on iOS/Android). */
  const vvp = window.visualViewport;
  function syncVv() {
    if (!vvp || !panel.classList.contains('open') || panel.classList.contains('fullscreen')) return;
    const kb = window.innerHeight - vvp.height - vvp.offsetTop;
    if (kb > 120) {
      panel.style.setProperty('--gem-kb', Math.round(vvp.height) + 'px');
      scrollEl.scrollTop = scrollEl.scrollHeight;
    } else {
      panel.style.removeProperty('--gem-kb');
    }
    panel.style.transform = vvp.offsetTop > 1 ? 'translateY(' + Math.round(vvp.offsetTop) + 'px)' : '';
  }
  if (vvp) { vvp.addEventListener('resize', syncVv); vvp.addEventListener('scroll', syncVv); }
  window.addEventListener('orientationchange', () => setTimeout(syncVv, 250));

  /* Swipe down on the header dismisses the phone bottom sheet. */
  const topbar = document.getElementById('gemini-topbar');
  let swipeY = null;
  topbar.addEventListener('pointerdown', (e) => {
    if (panel.classList.contains('fullscreen') || matchMedia('(min-width: 769px)').matches) return;
    swipeY = { y: e.clientY, id: e.pointerId };
  });
  topbar.addEventListener('pointermove', (e) => {
    if (!swipeY || e.pointerId !== swipeY.id) return;
    const dy = e.clientY - swipeY.y;
    panel.style.transform = dy > 0 ? 'translateY(' + Math.round(dy * 0.6) + 'px)' : '';
  });
  const endSwipe = (e) => {
    if (!swipeY || (e.pointerId !== undefined && e.pointerId !== swipeY.id)) return;
    const dy = e.clientY - swipeY.y;
    swipeY = null;
    panel.style.transform = '';
    if (dy > 90) setPanel(false);
  };
  topbar.addEventListener('pointerup', endSwipe);
  topbar.addEventListener('pointercancel', endSwipe);

  fab.addEventListener('click', () => {
    if (longPressFired) { longPressFired = false; return; }
    setPanel(!panel.classList.contains('open'));
  });

  closeBtn.addEventListener('click', () => { setPanel(false); cancelSpeech(); });
  document.addEventListener('pointerdown', (e) => {
    if (!panel.classList.contains('open')) return;
    if (panel.classList.contains('fullscreen')) return;
    if (panel.contains(e.target) || fab.contains(e.target)) return;
    setPanel(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (voiceOverlayEl.classList.contains('open')) closeVoiceOverlay();
      else if (panel.classList.contains('open')) setPanel(false);
    }
  });

  expandBtn.addEventListener('click', () => {
    panel.classList.toggle('fullscreen');
    expandBtn.innerHTML = panel.classList.contains('fullscreen') ? IC.collapse : IC.expand;
    expandBtn.title = panel.classList.contains('fullscreen') ? 'Exit full screen' : 'Full screen';
  });

  menuBtn.addEventListener('click', () => {
    if (panel.classList.contains('fullscreen')) panel.classList.toggle('side-collapsed');
    else sidebar.classList.toggle('open');
    syncSideBackdrop();
  });
  if (sideBackdrop) sideBackdrop.addEventListener('click', closeSidebar);
  document.getElementById('gemini-newchat').addEventListener('click', newSession);
  document.getElementById('gemini-memory-clear').addEventListener('click', clearMemory);
  document.getElementById('gemini-clear-chats').addEventListener('click', () => {
    try { localStorage.removeItem(SESSIONS_KEY); } catch (e) {}
    sessionId = null;
    renderSidebarSessions();
  });
  document.querySelectorAll('.gem-side-sec .gem-side-item').forEach(item => {
    item.addEventListener('click', () => item.closest('.gem-side-sec').classList.toggle('exp'));
  });

  ttsBtn.addEventListener('click', () => { unlockSpeech(); setTtsEnabled(!ttsEnabled); });
  ttsToggle.addEventListener('change', () => { unlockSpeech(); setTtsEnabled(ttsToggle.checked); });
  wakeToggle.addEventListener('change', () => setWakeEnabled(wakeToggle.checked));
  voiceSelect.addEventListener('change', () => {
    lsSet(VOICE_KEY, voiceSelect.value);
    buzz(12);
    pickVoice();
    renderVoiceOptions();
    if (ttsEnabled) speak('Voice changed.');
  });

  /* Speaking speed: 0.6 (slow) to 1.6 (fast), persisted per device. */
  function voiceRate() {
    const r = parseFloat(lsGet(VOICE_RATE_KEY, '1.02'));
    return (r >= 0.5 && r <= 2) ? r : 1.02;
  }

  const rateInput = document.getElementById('gemini-voice-rate');
  const rateVal = document.getElementById('gemini-voice-rate-val');
  if (rateInput && rateVal) {
    rateInput.value = String(voiceRate());
    rateVal.textContent = voiceRate().toFixed(1) + '\u00d7';
    rateInput.addEventListener('input', () => {
      const r = parseFloat(rateInput.value) || 1.02;
      lsSet(VOICE_RATE_KEY, String(r));
      rateVal.textContent = r.toFixed(1) + '\u00d7';
      buzz(6);
    });
  }

  voiceBtn.addEventListener('click', openVoiceOverlay);
  micBtn.addEventListener('click', openVoiceOverlay);
  document.getElementById('gemini-voice-close').addEventListener('click', closeVoiceOverlay);
  document.getElementById('gemini-voice-text-btn').addEventListener('click', () => {
    closeVoiceOverlay();
    setPanel(true);
    input.focus(); /* user explicitly switched to text: keyboard is wanted */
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

  // Suggestion cards + Vision & Catalog chip
  document.querySelectorAll('.gem-scard').forEach(card => {
    card.addEventListener('click', () => {
      if (input.disabled) return;
      input.value = card.dataset.q;
      autoGrow();
      if (typeof promptbar.requestSubmit === 'function') promptbar.requestSubmit();
      else promptbar.dispatchEvent(new Event('submit', { cancelable: true }));
    });
  });
  chipBtn.addEventListener('click', () => {
    if (input.disabled) return;
    input.value = 'What can you do with vision and the Camaflix catalog?';
    autoGrow();
    if (typeof promptbar.requestSubmit === 'function') promptbar.requestSubmit();
    else promptbar.dispatchEvent(new Event('submit', { cancelable: true }));
  });

  // Init UI state
  setTtsEnabled(ttsEnabled);
  wakeToggle.checked = wakeEnabled;
  tempToggle.checked = tempChat;
  updateModelBadge();
  renderNotebooks();
  renderConnectors();
  updateNbBadge();
  updatePageBadge();
  if (threadSearch) threadSearch.addEventListener('input', () => renderSidebarSessions());
  renderSidebarSessions();
  renderSidebarMemory();
  renderGems();
  renderVoiceOptions();
  refreshWelcome();

  (function restoreHistory() {
    const saved = loadHistory();
    saved.forEach(m => appendMessage(m.text, m.role === 'user' ? 'user' : 'bot', { noTools: m.role !== 'user' }));
  })();

  if (wakeEnabled) startWakeWord();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stopWakeWord(); if (voiceListening) stopVoiceListening(); }
    else if (wakeEnabled) startWakeWord();
  });
})();

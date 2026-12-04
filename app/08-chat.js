(function () {
  if (document.getElementById('cf-chat-btn')) return;

  const style = document.createElement('style');
  style.textContent = `
    #cf-chat-btn {
      position: fixed;
      bottom: 84px;
      right: 22px;
      z-index: 9998;
      width: 56px;
      height: 56px;
      background-color: #ffffff;
      border: none;
      border-radius: 16px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 6px;
      transition: transform 0.25s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.25s ease;
      animation: cfAiFloat 3.5s ease-in-out infinite;
    }
    #cf-chat-btn:hover {
      transform: translateY(-4px) scale(1.05);
      box-shadow: 0 12px 28px rgba(78, 24, 168, 0.45);
    }
    #cf-chat-btn:active {
      transform: scale(0.96);
    }
    #cf-chat-btn svg {
      width: 100%;
      height: 100%;
      overflow: visible;
    }

    @keyframes cfAiFloat {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(-5px); }
    }

    #cf-chat-box {
      position: fixed;
      bottom: 150px;
      right: 22px;
      z-index: 9999;
      width: 340px;
      max-width: calc(100vw - 32px);
      height: 430px;
      max-height: calc(100vh - 180px);
      background: #11151f;
      border: 1px solid #262c3d;
      border-radius: 14px;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.8);
      display: none;
      flex-direction: column;
      overflow: hidden;
      font-family: inherit;
    }
    #cf-chat-box.open { display: flex; }

    #cf-chat-header {
      background: #171c29;
      padding: 12px 14px;
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 1px solid #262c3d;
      color: #ffffff;
      font-weight: 600;
      font-size: 14px;
    }
    #cf-chat-header-title {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    #cf-chat-dot {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #22c55e;
    }
    #cf-chat-close {
      background: none;
      border: none;
      color: #9ca3af;
      font-size: 18px;
      line-height: 1;
      cursor: pointer;
      padding: 2px 6px;
    }
    #cf-chat-close:hover { color: #ffffff; }

    #cf-chat-messages {
      flex: 1;
      padding: 12px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 10px;
      font-size: 13.5px;
      line-height: 1.45;
    }
    .cf-msg {
      padding: 9px 12px;
      border-radius: 11px;
      max-width: 85%;
      word-wrap: break-word;
    }
    .cf-msg.bot {
      background: #1c2232;
      color: #e5e7eb;
      align-self: flex-start;
      border-bottom-left-radius: 3px;
    }
    .cf-msg.user {
      background: #4e18a8;
      color: #ffffff;
      align-self: flex-end;
      border-bottom-right-radius: 3px;
      white-space: pre-wrap;
    }
    #cf-chat-messages strong {
      color: #ffffff;
      font-weight: 600;
    }
    .cf-h3 {
      font-weight: 700;
      color: #ffffff;
      font-size: 13.5px;
      margin: 8px 0 4px;
    }
    .cf-line {
      margin: 0 0 4px;
    }
    .cf-bullet {
      display: flex;
      align-items: flex-start;
      gap: 7px;
      margin: 0 0 4px;
    }
    .cf-dot-bullet {
      color: #ff4d6d;
      flex: 0 0 auto;
      line-height: 1.45;
    }
    .cf-link {
      color: #60a5fa;
      text-decoration: underline;
    }
    .cf-link:hover {
      color: #93c5fd;
    }
    a.cf-action {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      background: linear-gradient(135deg, #f5b800, #facc15);
      color: #14171f !important;
      text-decoration: none !important;
      font-weight: 700;
      border-radius: 999px;
      padding: 4px 12px;
      margin: 3px 6px 3px 0;
      font-size: 12.5px;
    }
    a.cf-action:hover { color: #14171f !important; filter: brightness(1.08); }
    .cf-sug {
      background: #1c2232;
      border: 1px solid #2d3548;
      color: #cbd5e1;
      border-radius: 999px;
      padding: 5px 11px;
      margin: 0 0 4px;
      font-size: 12.5px;
      cursor: pointer;
      width: fit-content;
      max-width: 100%;
      transition: border-color 0.15s ease, color 0.15s ease;
    }
    .cf-sug:hover { border-color: #4e18a8; color: #ffffff; }
    #cf-chat-voice,
    #cf-chat-speak {
      background: #0d1017;
      border: 1px solid #2d3548;
      color: #cbd5e1;
      border-radius: 8px;
      flex: 0 0 auto;
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
    }
    #cf-chat-voice { width: 34px; height: 34px; }
    #cf-chat-speak { padding: 8px 9px; font-size: 13px; }
    #cf-chat-voice.listening {
      border-color: #ff4d6d;
      color: #ff6b81;
      animation: cfPulse 1s ease-in-out infinite;
    }
    #cf-chat-speak.active { border-color: #f5b800; color: #f5b800; }
    @keyframes cfPulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.55; }
    }

    #cf-chat-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding: 8px 10px 0;
      background: #11151f;
      border-top: 1px solid #262c3d;
    }
    .cf-chip {
      background: #1c2232;
      color: #cbd5e1;
      border: 1px solid #2d3548;
      border-radius: 999px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      transition: border-color 0.15s ease, color 0.15s ease;
    }
    .cf-chip:hover {
      border-color: #4e18a8;
      color: #ffffff;
    }

    #cf-chat-form {
      display: flex;
      padding: 10px;
      gap: 8px;
      background: #171c29;
      border-top: 1px solid #262c3d;
    }
    #cf-chat-input {
      flex: 1;
      background: #0d1017;
      border: 1px solid #2d3548;
      border-radius: 8px;
      padding: 8px 10px;
      color: #ffffff;
      font-size: 13.5px;
      outline: none;
    }
    #cf-chat-input:focus { border-color: #1d56d8; }
    #cf-chat-send {
      background: linear-gradient(135deg, #9e007e, #1d56d8);
      color: #ffffff;
      border: none;
      border-radius: 8px;
      padding: 0 14px;
      font-weight: 600;
      font-size: 13px;
      cursor: pointer;
    }
    #cf-chat-send:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    #cf-chat-expand,
    #cf-chat-clear {
      background: none;
      border: none;
      color: #9ca3af;
      font-size: 15px;
      line-height: 1;
      cursor: pointer;
      padding: 2px 5px;
    }
    #cf-chat-expand:hover,
    #cf-chat-clear:hover { color: #ffffff; }
    #cf-chat-header-actions {
      display: flex;
      align-items: center;
      gap: 2px;
    }

    #cf-chat-box.fullscreen {
      inset: 0;
      width: 100vw;
      height: 100vh;
      max-width: 100vw;
      max-height: 100vh;
      border-radius: 0;
      z-index: 10000;
      bottom: 0;
      right: 0;
    }
    #cf-chat-box.fullscreen #cf-chat-messages,
    #cf-chat-box.fullscreen #cf-chat-form,
    #cf-chat-box.fullscreen #cf-chat-chips {
      max-width: 760px;
      margin: 0 auto;
      width: 100%;
    }
    #cf-chat-box.fullscreen #cf-chat-header,
    #cf-chat-box.fullscreen #cf-chat-form {
      padding-left: 16px;
      padding-right: 16px;
    }
    #cf-chat-box.fullscreen #cf-chat-header {
      max-width: 760px;
      margin: 0 auto;
      width: 100%;
    }

    @media (max-width: 768px) {
      #cf-chat-btn {
        bottom: 132px;
        right: 16px;
        width: 52px;
        height: 52px;
        border-radius: 14px;
      }
      #cf-chat-box {
        bottom: 192px;
        right: 16px;
        width: calc(100vw - 32px);
        height: 380px;
      }
      #cf-chat-close,
      #cf-chat-expand,
      #cf-chat-clear {
        min-width: 40px;
        min-height: 40px;
        padding: 0 8px;
        font-size: 20px;
      }
      #cf-chat-close {
        font-size: 24px;
        background: #1c2232;
        border: 1px solid #2d3548;
        border-radius: 10px;
      }
    }
  `;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.id = 'cf-chat-btn';
  btn.type = 'button';
  btn.setAttribute('aria-label', 'Open Camaflix AI');
  btn.title = 'Camaflix AI';
  btn.innerHTML = `
    <svg viewBox="0 0 220 220" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="camaflixGrad" x1="15%" y1="90%" x2="85%" y2="10%">
          <stop offset="0%" stop-color="#9e007e" />
          <stop offset="40%" stop-color="#4e18a8" />
          <stop offset="75%" stop-color="#1d56d8" />
          <stop offset="100%" stop-color="#1488f5" />
        </linearGradient>
      </defs>
      <path d="M 106 42 H 56 A 24 24 0 0 0 32 66 V 176 A 24 24 0 0 0 56 200 H 158 A 24 24 0 0 0 182 176 V 104"
            fill="none" stroke="url(#camaflixGrad)" stroke-width="11.5" stroke-linecap="round" stroke-linejoin="round" />
      <text x="107" y="96" text-anchor="middle"
            font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"
            font-weight="700" font-size="31" letter-spacing="-0.5" fill="url(#camaflixGrad)">Camaflix</text>
      <path d="M 74 176 L 94 122 H 104 L 124 176 H 113.5 L 109 163 H 89 L 84.5 176 Z M 92 154 H 106 L 99 133.5 Z"
            fill="url(#camaflixGrad)" />
      <rect x="131" y="137" width="9.5" height="39" rx="1.5" fill="url(#camaflixGrad)" />
      <path d="M 135.75 111 Q 135.75 123.5 148.25 123.5 Q 135.75 123.5 135.75 136 Q 135.75 123.5 123.25 123.5 Q 135.75 123.5 135.75 111 Z"
            fill="url(#camaflixGrad)" />
      <path d="M 135 6 Q 135 28 157 28 Q 135 28 135 50 Q 135 28 113 28 Q 135 28 135 6 Z"
            fill="url(#camaflixGrad)" />
      <path d="M 180 22 Q 180 57 215 57 Q 180 57 180 92 Q 180 57 145 57 Q 180 57 180 22 Z"
            fill="url(#camaflixGrad)" />
    </svg>
  `;

  const box = document.createElement('div');
  box.id = 'cf-chat-box';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Camaflix AI Assistant');
  box.innerHTML = `
    <div id="cf-chat-header">
      <div id="cf-chat-header-title">
        <span id="cf-chat-dot"></span>
        <span>Camaflix AI</span>
      </div>
      <div id="cf-chat-header-actions">
        <button id="cf-chat-speak" type="button" aria-label="Read replies aloud" title="Read replies aloud">🔈</button>
        <button id="cf-chat-expand" type="button" aria-label="Full screen" title="Full screen">⛶</button>
        <button id="cf-chat-clear" type="button" aria-label="New chat" title="New chat">↺</button>
        <button id="cf-chat-close" type="button" aria-label="Close chat">✕</button>
      </div>
    </div>
    <div id="cf-chat-messages"></div>
    <div id="cf-chat-chips">
      <button type="button" class="cf-chip" data-q="Action movies">Action movies</button>
      <button type="button" class="cf-chip" data-q="Gaheza films">Gaheza films</button>
      <button type="button" class="cf-chip" data-q="How to buy VIP">How to buy VIP</button>
      <button type="button" class="cf-chip" data-q="Open Lupin for me">Open Lupin for me</button>
    </div>
    <form id="cf-chat-form">
      <button id="cf-chat-voice" type="button" aria-label="Voice input" title="Voice input">🎙</button>
      <input id="cf-chat-input" type="text" maxlength="1000" placeholder="Ask anything, or say a movie name..." autocomplete="off" required />
      <button id="cf-chat-send" type="submit">Send</button>
    </form>
  `;

  document.body.appendChild(btn);
  document.body.appendChild(box);

  const closeBtn = document.getElementById('cf-chat-close');
  const expandBtn = document.getElementById('cf-chat-expand');
  const clearBtn = document.getElementById('cf-chat-clear');
  const form = document.getElementById('cf-chat-form');
  const input = document.getElementById('cf-chat-input');
  const sendBtn = document.getElementById('cf-chat-send');
  const messages = document.getElementById('cf-chat-messages');
  const voiceBtn = document.getElementById('cf-chat-voice');
  const speakBtn = document.getElementById('cf-chat-speak');

  // Tap a suggestion chip inside a bot reply to ask it instantly.
  messages.addEventListener('click', (e) => {
    const sug = e.target && e.target.closest ? e.target.closest('.cf-sug') : null;
    if (!sug || input.disabled) return;
    input.value = sug.getAttribute('data-q') || '';
    if (typeof form.requestSubmit === 'function') form.requestSubmit();
    else form.dispatchEvent(new Event('submit', { cancelable: true }));
  });

  const HISTORY_KEY = 'camaflix_ai_history';
  const HISTORY_LIMIT = 16;
  const WELCOME = 'Hey! I\u2019m your Camaflix assistant \uD83D\uDC99 I can open any movie or series for you, grab download links, and chat about anything else. What are we watching today?';

  function loadHistory() {
    try {
      const arr = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      return Array.isArray(arr) ? arr.filter(m => m && typeof m.text === 'string').slice(-HISTORY_LIMIT) : [];
    } catch (e) { return []; }
  }

  function saveToHistory(role, text) {
    try {
      const arr = loadHistory();
      arr.push({ role: role, text: text });
      localStorage.setItem(HISTORY_KEY, JSON.stringify(arr.slice(-HISTORY_LIMIT)));
    } catch (e) {}
  }

  function resetChatWindow() {
    messages.innerHTML = '';
    const div = document.createElement('div');
    div.className = 'cf-msg bot';
    div.innerHTML = renderBotHtml(WELCOME);
    messages.appendChild(div);
  }

  (function restoreHistory() {
    const saved = loadHistory();
    if (!saved.length) { resetChatWindow(); return; }
    saved.forEach(m => {
      const div = document.createElement('div');
      div.className = 'cf-msg ' + (m.role === 'user' ? 'user' : 'bot');
      if (m.role === 'user') div.textContent = m.text;
      else div.innerHTML = renderBotHtml(m.text);
      messages.appendChild(div);
    });
    messages.scrollTop = messages.scrollHeight;
  })();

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
        const cls = /^[\u25B6\u2B07]/.test(txt) ? ' class="cf-action"' : ' class="cf-link"';
        return '<a href="' + href + '"' + cls + '>' + txt + '</a>';
      }
      return txt;
    });
    return s;
  }

  function renderBotHtml(text) {
    const lines = escapeHtml(text).split('\n');
    const out = [];
    let tryAsk = false;
    for (let line of lines) {
      const t = line.trim();
      if (!t) continue;
      if (/^#{2,4}\s+/.test(t)) {
        tryAsk = false;
        out.push('<div class="cf-h3">' + mdInline(t.replace(/^#{2,4}\s+/, '')) + '</div>');
      } else if (/^[-*]\s+/.test(t)) {
        const body = t.replace(/^[-*]\s+/, '');
        if (tryAsk) {
          out.push('<div class="cf-sug" data-q="' + body.replace(/\*\*/g, '') + '">' + mdInline(body) + '</div>');
        } else {
          out.push('<div class="cf-bullet"><span class="cf-dot-bullet">\u2022</span><span>' + mdInline(body) + '</span></div>');
        }
      } else {
        tryAsk = /^try asking\b/i.test(t);
        out.push('<div class="cf-line">' + mdInline(t) + '</div>');
      }
    }
    return out.join('');
  }

  function appendMessage(text, sender) {
    const div = document.createElement('div');
    div.className = 'cf-msg ' + sender;
    if (sender === 'bot') div.innerHTML = renderBotHtml(text);
    else div.textContent = text;
    messages.appendChild(div);
    messages.scrollTop = messages.scrollHeight;
    return div;
  }

  btn.addEventListener('click', () => {
    box.classList.toggle('open');
    if (box.classList.contains('open')) input.focus();
  });

  function stopSpeaking() {
    if ('speechSynthesis' in window) { try { window.speechSynthesis.cancel(); } catch (eSC) {} }
    if (listening && recog) { try { recog.stop(); } catch (eSR2) {} }
  }

  closeBtn.addEventListener('click', () => {
    box.classList.remove('open');
    stopSpeaking();
  });

  document.addEventListener('pointerdown', (e) => {
    if (!box.classList.contains('open')) return;
    if (box.contains(e.target) || btn.contains(e.target)) return;
    box.classList.remove('open');
    stopSpeaking();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && box.classList.contains('open')) box.classList.remove('open');
  });

  expandBtn.addEventListener('click', () => {
    box.classList.toggle('fullscreen');
    expandBtn.title = box.classList.contains('fullscreen') ? 'Exit full screen' : 'Full screen';
  });

  // --- Voice input (speech-to-text) + read-aloud (text-to-speech) ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recog = null, listening = false;
  if (SR) {
    try {
      recog = new SR();
      recog.lang = (navigator && navigator.language) || 'en-US';
      recog.interimResults = true;
      recog.maxAlternatives = 1;
      recog.continuous = false;
      recog.addEventListener('result', (ev) => {
        let t = '';
        for (let i = 0; i < ev.results.length; i++) t += (ev.results[i] && ev.results[i][0] && ev.results[i][0].transcript) || '';
        input.value = t.trim();
      });
      recog.addEventListener('end', () => {
        listening = false;
        voiceBtn.classList.remove('listening');
        if (input.value.trim() && !input.disabled) {
          if (typeof form.requestSubmit === 'function') form.requestSubmit();
          else form.dispatchEvent(new Event('submit', { cancelable: true }));
        }
      });
      recog.addEventListener('error', () => {
        listening = false;
        voiceBtn.classList.remove('listening');
      });
    } catch (eSRI) { recog = null; }
  }
  if (!recog) voiceBtn.style.display = 'none';
  voiceBtn.addEventListener('click', () => {
    if (!recog) return;
    if (listening) { try { recog.stop(); } catch (eVS) {} return; }
    try {
      input.value = '';
      recog.lang = (navigator && navigator.language) || 'en-US';
      recog.start();
      listening = true;
      voiceBtn.classList.add('listening');
    } catch (eVStart) {
      listening = false;
      voiceBtn.classList.remove('listening');
    }
  });

  let speakOn = false;
  try { speakOn = localStorage.getItem('camaflix_ai_speak') === '1'; } catch (eSP0) {}
  function speakText(text) {
    if (!speakOn || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const plain = String(text)
        .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '$1')
        .replace(/[#*_>`]/g, '')
        .slice(0, 600);
      const u = new SpeechSynthesisUtterance(plain);
      u.lang = (navigator && navigator.language) || 'en-US';
      u.rate = 1.02;
      window.speechSynthesis.speak(u);
    } catch (eSP1) {}
  }
  function setSpeakBtn() {
    speakBtn.classList.toggle('active', speakOn);
    speakBtn.textContent = speakOn ? '\uD83D\uDD0A' : '\uD83D\uDD08';
    speakBtn.title = speakOn ? 'Replies read aloud: ON' : 'Read replies aloud';
  }
  speakBtn.addEventListener('click', () => {
    speakOn = !speakOn;
    try { localStorage.setItem('camaflix_ai_speak', speakOn ? '1' : '0'); } catch (eSP2) {}
    if (!speakOn) stopSpeaking();
    setSpeakBtn();
  });
  setSpeakBtn();

  clearBtn.addEventListener('click', () => {
    try { localStorage.removeItem(HISTORY_KEY); } catch (e) {}
    resetChatWindow();
    input.value = '';
    input.focus();
  });

  document.querySelectorAll('#cf-chat-chips .cf-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      if (input.disabled) return;
      input.value = chip.dataset.q;
      if (typeof form.requestSubmit === 'function') form.requestSubmit();
      else form.dispatchEvent(new Event('submit', { cancelable: true }));
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) return;

    const past = loadHistory();
    appendMessage(text, 'user');
    saveToHistory('user', text);
    input.value = '';
    input.disabled = true;
    sendBtn.disabled = true;

    const loadingMsg = appendMessage('Thinking...', 'bot');

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: past.map(m => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text }))
        })
      });
      const data = await res.json();
      const reply = res.ok
        ? data.reply
        : (data.error || 'Hmm, that did not go through \u2014 say it once more?');
      loadingMsg.innerHTML = renderBotHtml(reply);
      if (res.ok) { saveToHistory('bot', reply); speakText(reply); }
    } catch (err) {
      loadingMsg.innerHTML = renderBotHtml('Connection hiccup \u2014 try that once more.');
    } finally {
      input.disabled = false;
      sendBtn.disabled = false;
      input.focus();
    }
  });
})();

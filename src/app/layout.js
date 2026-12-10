export const metadata = {
  title: "Camaflix Films",
  description: "Watch and download movies and series Agasobanuye in Kinyarwanda.",
  applicationName: "Camaflix Films",
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta name="theme-color" content="#0a0a0a" />
        <link rel="icon" type="image/png" href="/icon-512.png" />
        <link rel="apple-touch-icon" href="/icon-192.png" />
        <link rel="manifest" href="/site.webmanifest" />
        <link rel="preconnect" href="https://drive.google.com" />
        <link rel="preconnect" href="https://lh3.googleusercontent.com" />
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://tawnugozqkjukpchjehd.supabase.co" />
        <link rel="stylesheet" href="/styles.css?v=mpa70" />
      </head>
      <body style={{ margin: 0, background: "#0a0a0a" }}>
        <header>
          <div className="logo">
            <img src="/icon-192.png" alt="Camaflix Logo" />
            <b>Camaflix</b><span>Films</span>
          </div>
          <nav>
            <a id="nav-home" href="/">Home</a>
            <a id="nav-movies" href="/movies">
              <svg className="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/></svg>
              {" "}Movies
            </a>
            <a id="nav-series" href="/series">
              <svg className="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="m17 2-5 5-5-5"/></svg>
              {" "}Series
            </a>
            <a id="nav-dubbers" href="/abasobanuzi">Abasobanuzi</a>
            <a id="nav-favorites" href="/favorites">
              <svg className="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 21C7 16.5 2 13 2 8.5 2 5.4 4.4 3 7.5 3c1.8 0 3.4.9 4.5 2.3C13.1 3.9 14.7 3 16.5 3 19.6 3 22 5.4 22 8.5c0 4.5-5 8-10 12.5z"/></svg>
              {" "}My List
            </a>
            <a id="nav-about" href="/about">About Us</a>
            <span className="more">
              <a>More &#9662;</a>
              <div className="dropdown">
                <div className="dropdown-inner">
                  <a href="/">Home</a>
                  <a href="/movies">All Movies</a>
                  <a href="/abasobanuzi">Abasobanuzi</a>
                  <a href="/about">About Us</a>
                  <a id="navTournament" href="/vip#tournament" style={{ display: "none" }}>
                    <svg className="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M8 21h8M12 17v4M7 4h10v6a5 5 0 0 1-10 0z"/><path d="M7 6H4a2 2 0 0 0 2 5M17 6h3a2 2 0 0 1-2 5"/></svg>
                    {" "}Tournament
                  </a>
                  <a href="https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b" target="_blank" rel="noopener">
                    <img src="/whatsapp-icon.png" alt="WhatsApp" className="wa-icon" /> WhatsApp Channel
                  </a>
                </div>
              </div>
            </span>
          </nav>
          <div className="top-right">
            <button type="button" className="bell-btn" id="notifBellBtn" title="Notifications" aria-label="Notifications">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg>
              <span className="bell-badge" id="bellBadge" style={{ display: "none" }}>0</span>
            </button>
            <div id="notifBellPanel" className="notif-bell-panel" style={{ display: "none" }} />
            <button className="menu-btn" id="genreMenuBtn" title="Browse by genre" aria-label="Browse by genre">
              <svg className="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>
            </button>
            <button className="search-btn" title="Search movies or interpreters" aria-label="Search">
              <svg className="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
            </button>
            <a className="vip" href="/vip">
              <svg className="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg>
              {" "}Buy VIP
            </a>
            <button className="vip" id="installBtn" style={{ display: "none" }}>
              <svg className="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M12 6v8M8 10l4 4 4-4"/></svg>
              {" "}Install App
            </button>
          </div>
        </header>

        <div id="genreMenu" className="genre-menu">
          <div className="gm-links">
            <button type="button">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>
              {" "}Search
            </button>
            <a href="/vip">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg>
              {" "}Buy VIP
            </a>
            <button type="button" className="js-install" style={{ display: "none" }}>Install App</button>
            <a href="/about">About Us</a>
            <a href="https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b" target="_blank" rel="noopener">WhatsApp Channel</a>
          </div>
          <h3>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7" cy="7" r="1"/></svg>
            {" "}Genres
          </h3>
          <button className="genre-menu-close" aria-label="Close genres menu">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
          <div className="gchip-strip gchipStrip" />
        </div>

        <div id="searchOverlay" className="search-overlay" style={{ display: "none" }}>
          <div className="search-panel">
            <div className="search-row">
              <input id="globalSearch" placeholder="Search movies, series or interpreters..." autoComplete="off" />
              <button className="ghost">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
                {" "}Close
              </button>
            </div>
            <div className="search-results" id="searchResults" />
          </div>
        </div>

        <div id="installBanner" className="install-banner" style={{ display: "none" }}>
          <div className="ib-icon">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="7" y="2" width="10" height="20" rx="2"/><path d="M12 6v8M8 10l4 4 4-4"/></svg>
          </div>
          <div className="ib-text">
            <b>Install the Camaflix Films app</b>
            <small>Full screen, faster, and always one tap away.</small>
            <small id="ibIosHint" style={{ display: "none" }}>On iPhone: tap <b>Share</b> <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 21h14a2 2 0 0 0 2-2v-5M3 14v5a2 2 0 0 0 2 2"/></svg> at the bottom, then <b>Add to Home Screen</b>.</small>
          </div>
          <button className="ib-btn" id="ibInstall">Install</button>
          <button className="ib-close" title="Dismiss">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>

        <div className="mobile-bottom-nav">
          <a id="mnav-home" href="/"><span className="icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 9.5 12 3l9 6.5V21a1 1 0 0 1-1 1h-5v-7H8v7H4a1 1 0 0 1-1-1z"/></svg></span><span>Home</span></a>
          <a id="mnav-movies" href="/movies"><span className="icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/></svg></span><span>Movies</span></a>
          <a id="mnav-series" href="/series"><span className="icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="m17 2-5 5-5-5"/></svg></span><span>Series</span></a>
          <a id="mnav-dubbers" href="/abasobanuzi"><span className="icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/></svg></span><span>Abasobanuzi</span></a>
          <a id="mnav-favorites" href="/favorites"><span className="icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 21C7 16.5 2 13 2 8.5 2 5.4 4.4 3 7.5 3c1.8 0 3.4.9 4.5 2.3C13.1 3.9 14.7 3 16.5 3 19.6 3 22 5.4 22 8.5c0 4.5-5 8-10 12.5z"/></svg></span><span>My List</span></a>
          <a id="mnav-vip" href="/vip"><span className="icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg></span><span>VIP</span></a>
        </div>

        <div className="page-content">
          {children}
          <footer>
            <div className="f-grid">
              <div className="f-col">
                <div className="logo" style={{ cursor: "pointer" }}><img src="/icon-192.png" alt="Camaflix Films" /><b>Camaflix</b><span>Films</span></div>
                <p>Watch and download Agasobanuye movies anywhere for free. Professional Umusobanuzi: Rocky Kimomo, Junior Giti, Sankara, Savimbi, Gaheza and more.</p>
              </div>
              <div className="f-col">
                <h4>QUICK LINKS</h4>
                <a href="/about">About Us</a>
                <a href="https://camaflix-traillers.vercel.app" target="_blank" rel="noopener">Trailers</a>
                <a href="/privacy">Privacy Policy</a>
                <a href="/terms">Terms &amp; Conditions</a>
                <a href="/vip">VIP Subscription</a>
              </div>
              <div className="f-col">
                <h4>FOLLOW US</h4>
                <a href="https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b" target="_blank" rel="noopener"><img src="/whatsapp-icon.png" alt="WhatsApp" className="wa-icon" /> WhatsApp Channel</a>
                <a href="https://youtube.com/@camaflixfilms" target="_blank" rel="noopener">YouTube</a>
                <a href="https://www.tiktok.com/@camaflixfilms" target="_blank" rel="noopener">TikTok</a>
              </div>
              <div className="f-col">
                <h4>CONTACT</h4>
                <a href="tel:+250798373539">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3-8.7A2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.8a2 2 0 0 1-.5 2.1L8 10a16 16 0 0 0 6 6l1.4-1.3a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.8.7A2 2 0 0 1 22 16.9z"/></svg>
                  {" "}+250 798 373 539
                </a>
                <a href="https://wa.me/250798373539?text=Muraho%20CamaFlix%20Films" target="_blank" rel="noopener"><img src="/whatsapp-icon.png" alt="WhatsApp" className="wa-icon" /> WhatsApp Us</a>
              </div>
            </div>
            <div className="f-copy">Copyright &copy; 2026 Camaflix Films. All Rights Reserved.</div>
          </footer>
        </div>

        <a className="wa-fab" href="https://wa.me/250798373539?text=Muraho%20CamaFlix%20Films" target="_blank" rel="noopener" aria-label="Twandikire kuri WhatsApp">
          <svg viewBox="0 0 448 512" aria-hidden="true"><path d="M380.9 97.1C339 55.1 283.2 32 223.9 32c-122.4 0-222 99.6-222 222 0 39.1 10.2 77.3 29.6 111L0 480l117.7-30.9c32.4 17.7 68.9 27 106.1 27h.1c122.3 0 224.1-99.6 224.1-222 0-59.3-25.2-115-67.1-157zm-157 341.6c-33.2 0-65.7-8.9-94-25.7l-6.7-4-69.8 18.3L72 359.2l-4.4-7c-18.5-29.4-28.2-63.3-28.2-98.2 0-101.7 82.8-184.5 184.6-184.5 49.3 0 95.6 19.2 130.4 54.1 34.8 34.9 56.2 81.2 56.1 130.5 0 101.8-84.9 184.6-186.6 184.6zm101.2-138.2c-5.5-2.8-32.8-16.2-37.9-18-5.1-1.9-8.8-2.8-12.5 2.8-3.7 5.6-14.3 18-17.6 21.8-3.2 3.7-6.5 4.2-12 1.4-32.6-16.3-54-29.1-75.5-66-5.7-9.8 5.7-9.1 16.3-30.3 1.8-3.7.9-6.9-.5-9.7-1.4-2.8-12.5-30.1-17.1-41.2-4.5-10.8-9.1-9.3-12.5-9.5-3.2-.2-6.9-.2-10.6-.2-3.7 0-9.7 1.4-14.8 6.9-5.1 5.6-19.4 19-19.4 46.3 0 27.3 19.9 53.7 22.6 57.4 2.8 3.7 39.1 59.7 94.8 83.8 35.2 15.2 49 16.5 66.6 13.9 10.7-1.6 32.8-13.4 37.4-26.4 4.6-13 4.6-24.1 3.2-26.4-1.3-2.5-5-3.9-10.5-6.6z"/></svg>
        </a>

        <script defer src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
        <script defer src="/captions.js"></script>
        <script defer src="/app.js"></script>
        <script defer src="/prefetch.js"></script>
      </body>
    </html>
  );
}

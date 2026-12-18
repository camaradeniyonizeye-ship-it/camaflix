/* Root layout: a bare shell only. Every page renders its own full document
   via src/app/doc-page.js (head tags are hoisted by React 19 into <head>),
   so no metadata is exported here - that would inject duplicate <title>/
   <meta> tags next to the page's own.

   The cf-app-shell wrapper (relative, z-index 1) keeps page content painted
   above the plain page background. */

/* Site-wide viewport: doc-parse strips per-page viewport metas, so the root
   layout owns it. maximumScale 5 keeps pinch-zoom for low-vision users while
   stopping accidental zoom-on-tap. */
export const viewport = { width: "device-width", initialScale: 1, maximumScale: 5 };

/* Smart TV (10-foot) Mode: pre-paint detection so tv-mode CSS applies with
   zero layout flash. ?tv=1 / ?tv=0 wins, then the stored choice, then the
   Smart TV UA regex / unbranded TV heuristic. */
const TV_BOOT = "(function(){try{var m=location.search.match(/[?&]tv=(1|0)/);if(m)localStorage.setItem('camaflix_tv_mode',m[1]);var s=localStorage.getItem('camaflix_tv_mode');var on=s==='1'||(s!=='0'&&(/SmartTV|SMART-TV|Tizen|web0s|WebOS|NetCast|BRAVIA|Android TV|AFT[A-Z0-9]|MIBOX|Chromecast|CrKey|VIDAA|Hisense|Viera|Philips|Roku|HbbTV|Xbox|PlayStation|Nintendo|Kodi|AppleTV/i.test(navigator.userAgent)||window.matchMedia('(pointer: none)').matches||(window.matchMedia('(hover: none)').matches&&window.innerWidth>=960)));if(on){document.documentElement.classList.add('tv-mode');window.__IS_SMART_TV__=true;window.__CAMAFLIX_AD_FREE__=true;}}catch(e){}})();";

export default async function RootLayout({ children }) {
  return (
    /* suppressHydrationWarning: TV_BOOT runs pre-paint and may add tv-mode to
       <html>, which React must not treat as a hydration mismatch (error #418
       re-render flash). */
    <html lang="en" suppressHydrationWarning>
      <link rel="stylesheet" href="/tv-mode.css?v=tv3" precedence="default" />
      <body>
        <script dangerouslySetInnerHTML={{ __html: TV_BOOT }} />
        <div className="cf-app-shell">{children}</div>
        <script src="/tv-mode.js?v=tv2" defer />
      </body>
    </html>
  );
}

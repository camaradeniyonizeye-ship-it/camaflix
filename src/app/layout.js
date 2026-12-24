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

/* Site-wide top loading bar, synced with the browser's own loading: the bar
   is server-rendered at 12% so it is visible from the first paint, an inline
   script trickles it while the document loads and completes it exactly on the
   window load event (with a 20s safety valve and bfcache handling). It runs on
   every full page load; same-page content clicks reuse it via window.CFLoader.
   window.CFLoader guard makes the copy injected by lib/layout.js renderPage
   (re-emitted by doc-page.js) a no-op on these pages. */
const LOADER_BOOT = `(function(){try{if(window.CFLoader)return;var bar=document.getElementById('camaflix-top-loader');var cssBar='display:block;position:fixed;top:0;left:0;width:100%;height:3px;z-index:99999;pointer-events:none;background:rgba(255,255,255,.08)';var cssFill='height:100%;width:12%;background:linear-gradient(90deg,#e50914,#ff5a76);box-shadow:0 0 10px rgba(229,9,20,.85),0 0 3px rgba(255,90,118,.9);border-radius:0 2px 2px 0;';if(!bar){bar=document.createElement('div');bar.id='camaflix-top-loader';bar.style.cssText=cssBar;bar.innerHTML='<div class="camaflix-top-loader-fill"></div>';(document.body||document.documentElement).appendChild(bar);}var fill=bar.firstElementChild||bar.firstChild;if(!fill)return;fill.style.cssText=cssFill;var timer=null,finished=false,pos=12;function setWidth(w,ms){fill.style.transition='width '+ms+'ms cubic-bezier(.1,.7,.3,1)';fill.style.width=w+'%';}function trickle(){pos+=Math.max(0.5,(86-pos)*0.07);setWidth(pos.toFixed(1),240);if(pos<85){timer=setTimeout(trickle,240);}}function finish(){if(finished)return;finished=true;if(timer){clearTimeout(timer);timer=null;}setWidth(100,280);setTimeout(function(){fill.style.transition='opacity .45s ease';fill.style.opacity='0';},320);setTimeout(function(){bar.style.display='none';},850);}trickle();if(document.readyState==='complete'){finish();}else{window.addEventListener('load',finish);setTimeout(function(){if(!finished)finish();},20000);}window.addEventListener('pageshow',function(e){if(e.persisted)finish();});window.CFLoader={start:function(autoDoneMs){finished=false;if(timer){clearTimeout(timer);timer=null;}bar.style.display='block';fill.style.opacity='1';pos=12;setWidth(12,0);trickle();setTimeout(function(){if(!finished)finish();},autoDoneMs>0?autoDoneMs:10000);},finish:finish};}catch(e){}})();`;

export default async function RootLayout({ children }) {
  return (
    /* suppressHydrationWarning: TV_BOOT runs pre-paint and may add tv-mode to
       <html>, which React must not treat as a hydration mismatch (error #418
       re-render flash). */
    <html lang="en" suppressHydrationWarning>
      <link rel="stylesheet" href="/tv-mode.css?v=tv3" precedence="default" />
      <body>
        <div id="camaflix-top-loader" suppressHydrationWarning style={{ display: "block", position: "fixed", top: 0, left: 0, width: "100%", height: 3, zIndex: 99999, pointerEvents: "none", background: "rgba(255,255,255,.08)" }}>
          <div className="camaflix-top-loader-fill" suppressHydrationWarning style={{ height: "100%", width: "12%", background: "linear-gradient(90deg,#e50914,#ff5a76)", boxShadow: "0 0 10px rgba(229,9,20,.85),0 0 3px rgba(255,90,118,.9)", borderRadius: "0 2px 2px 0" }} />
        </div>
        <noscript dangerouslySetInnerHTML={{ __html: "<style>#camaflix-top-loader{display:none!important}</style>" }} />
        <script dangerouslySetInnerHTML={{ __html: LOADER_BOOT }} />
        <script dangerouslySetInnerHTML={{ __html: TV_BOOT }} />
        <div className="cf-app-shell">{children}</div>
        <script src="/tv-mode.js?v=tv2" defer />
      </body>
    </html>
  );
}

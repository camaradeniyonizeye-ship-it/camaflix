/* Executive VIP Membership page document builder for the App Router page
   (src/app/vip/page.js). Preserves the EXACT live pass contract from
   public/app/05-vip.js + lib/api/admin.js vipScope + vip_one_device_rls.sql:
     - POST /api/admin { scope:"vip", action:"activate", code, device }
     - localStorage "camaflix_vip_ok" holds the ISO expiry (legacy "1")
     - one-device lock: "bound" status saves a pending_device approval request
     - TOKEN_PLANS: Daily 500 RWF / Weekly 1,500 RWF / Monthly 3,000 RWF /
       Quarterly 8,000 RWF / Annual 12,000 RWF
     - MTN MoMo 1599372 (Camarade), USSD *182*8*1*1599372*AMOUNT#
     - Airtel Money 881599372 (Camarade), USSD *182*8*1*881599372*AMOUNT#
     - WhatsApp +250 798 373 539 (wa.me/250798373539) */
const L = require("./layout");
const ssr = require("./ssr");

const { SITE, esc, renderPage } = L;

const SVG = {
  crown: '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg>',
  play: '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
  check: '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
  x: '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  copy: '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  key: '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.78 7.78 5.5 5.5 0 0 1 7.78-7.78zm0 0L15.5 7.5m0 0 3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>',
  wa: '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm5.5 14.1c-.2.7-1.3 1.3-1.8 1.3-.5.1-1 .2-3.3-.7-2.8-1.1-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.9s.7-2 1-2.3c.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5s.8 1.9.8 2c.1.1.1.3 0 .5l-.4.6c-.2.2-.3.4-.1.7.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.1.5.1.7-.1l1-1.2c.2-.3.4-.2.7-.1l2 1c.3.1.5.2.5.3.1.1.1.7-.2 1.3z"/></svg>',
  dl: '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/></svg>',
  bolt: '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
  chev: '<svg class="ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>',
  phone: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/></svg>'
};

const MOMO_NUMBER = "1599372";
const MOMO_USSD_BASE = "*182*8*1*1599372*";
const AIRTEL_NUMBER = "881599372";
const AIRTEL_USSD_BASE = "*182*8*1*881599372*";
const WA_NUMBER = "+250 798 373 539";
const WA_LINK = "https://wa.me/250798373539";

const PLANS = [
  { key: "daily", name: "Daily Pass", badge: "Basic Pass", days: 1, price: "500", duration: "1 Day", perks: ["Full HD streaming", "Zero ads", "All movies + series"], popular: false },
  { key: "weekly", name: "Weekly Pass", badge: "Popular", days: 7, price: "1,500", duration: "7 Days", perks: ["Full HD streaming", "Zero ads", "All movies + series"], popular: false },
  { key: "monthly", name: "Monthly VIP", badge: "Most Popular", days: 30, price: "3,000", duration: "30 Days", perks: ["Full HD streaming", "Zero ads", "Direct downloads", "Priority movie requests"], popular: true },
  { key: "quarterly", name: "Quarterly Pro", badge: "Pro Pass", days: 90, price: "8,000", duration: "90 Days", perks: ["Everything in Monthly", "3 weeks free", "Early premieres", "Offline saves"], popular: false },
  { key: "annual", name: "Annual Ultra", badge: "Ultra Pro", days: 365, price: "12,000", duration: "365 Days", perks: ["Everything in Quarterly", "2 months free", "Early premieres", "Offline saves"], popular: false }
];

function fmt(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ","); }

function planCard(p) {
  return '<div class="vipx-card' + (p.popular ? " vipx-pop" : "") + '" data-plan="' + p.key + '" tabindex="0" role="button" aria-label="Select ' + esc(p.name) + " " + esc(p.price) + ' RWF" onclick="if(event.target.closest&&event.target.closest(\'.vipx-pay-btn\'))return;vipxSelectPlan(\'' + p.key + '\')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();vipxSelectPlan(\'' + p.key + '\')}">' +
    '<span class="vipx-badge vipx-badge-' + p.key + '">' + esc(p.badge) + "</span>" +
    '<h3>' + p.name + "</h3>" +
    '<div class="vipx-price">' + esc(p.price) + ' <small>RWF</small></div>' +
    '<div class="vipx-duration">' + esc(p.duration) + "</div>" +
    '<ul class="vipx-perks">' + p.perks.map(function (k) { return "<li>" + SVG.check + " " + esc(k) + "</li>"; }).join("") + "</ul>" +
    '<button type="button" class="vipx-pay-btn" onclick="vipxSelectPlan(\'' + p.key + '\')">' + SVG.play + " Pay &amp; Get Pass</button>" +
    "</div>";
}

const COMPARE_ROWS = [
  ["Ads during playback", "Yes — ad breaks", "Zero ads, ever"],
  ["Download speed", "Standard", "Instant direct downloads"],
  ["Early premieres", "Wait in line", "Watch before release wave"],
  ["Offline saves", "Not available", "Save and watch anywhere"],
  ["Priority movie requests", "Not available", "Your request jumps the queue"]
];

const FAQS = [
  ["How fast is my VIP pass activated after paying via MTN MoMo or Airtel Money?", "Instant automatic activation within 1-3 minutes once your payment reference or WhatsApp confirmation is verified."],
  ["Can I watch ad-free and download HD movies on both phone and PC?", "Yego! Your VIP pass unlocks zero-ad streaming and direct high-speed HD downloads across all your devices."],
  ["What happens when my VIP pass expires?", "Your account simply returns to the free tier with zero automatic hidden charges, and you can renew any pass anytime."],
  ["Ese nshobora gukoresha konti imwe ya VIP kuri telefoni no kuri mudasobwa (PC)?", "Yego! Iyo umaze kwishyura no kubona kode yawe ya VIP, ushobora kuyikoresha kuri telefoni yawe no kuri mudasobwa yawe nta matangazo akubangamira (Ad-Free) kandi ugakurura filime mu buryo bwihuse."]
];

function faqItem(f, i) {
  const open = i === 0;
  return '<div class="vipx-faq">' +
    '<button type="button" class="vipx-faq-btn" id="vipx-faq-btn-' + i + '" aria-expanded="' + (open ? "true" : "false") + '" onclick="vipxFaq(' + i + ')">' +
    "<span>" + esc(f[0]) + '</span><span class="vipx-chev">' + SVG.chev + "</span></button>" +
    '<div class="vipx-faq-body' + (open ? " open" : "") + '" id="vipx-faq-body-' + i + '"><p>' + esc(f[1]) + "</p></div>" +
    "</div>";
}

function vipxScript() {
  const plansJson = JSON.stringify(PLANS.map(function (p) { return { key: p.key, name: p.name, badge: p.badge, days: p.days, price: p.price }; }));
  return '<script>' +
    "var VIPX_PLANS=" + plansJson + ";" +
    "var VIPX_OWNER_CODES={\"CAMA-VIP\":365};" +
    "var VIPX_MOMO=\"" + MOMO_NUMBER + "\";var VIPX_AIRTEL=\"" + AIRTEL_NUMBER + "\";var VIPX_USSD_BASE=\"" + MOMO_USSD_BASE + "\";var VIPX_AIRTEL_BASE=\"" + AIRTEL_USSD_BASE + "\";" +
    "var VIPX_WA=\"" + WA_LINK + "\";var VIPX_SEL=null;var VIPX_TICK=null;" +
    "function vipxExp(){try{var v=localStorage.getItem(\"camaflix_vip_ok\");if(v===\"1\")return null;if(!v)return \"none\";var e=Date.parse(v);if(isNaN(e)||e<=Date.now()){localStorage.removeItem(\"camaflix_vip_ok\");return \"expired\";}return e;}catch(e){return \"none\";}}" +
    "function vipxDev(){try{return (typeof deviceId===\"function\")?deviceId():(\"dev_\"+Date.now());}catch(e){return \"dev_\"+Date.now();}}" +
    "function vipxBanner(){var b=document.getElementById(\"vipxBanner\");if(!b)return;var st=vipxExp();if(st===\"none\"||st===\"expired\"){b.style.display=\"none\";return;}b.style.display=\"block\";var el=document.getElementById(\"vipxExpCount\");var dt=document.getElementById(\"vipxExpDate\");if(dt)dt.innerText=st===null?\"Active on this device\":new Date(st).toLocaleDateString();function tick(){if(!el)return;if(st===null){el.innerText=\"Active\";return;}var ms=st-Date.now();if(ms<=0){el.innerText=\"Expired\";if(VIPX_TICK){clearInterval(VIPX_TICK);VIPX_TICK=null;}return;}var d=Math.floor(ms/86400000),h=Math.floor(ms%86400000/3600000),m=Math.floor(ms%3600000/60000);el.innerText=(d?d+\"d \":\"\")+h+\"h \"+m+\"m left\";}tick();if(VIPX_TICK)clearInterval(VIPX_TICK);VIPX_TICK=setInterval(tick,60000);}" +
    "function vipxSelectPlan(k,noScroll){VIPX_SEL=k;var cards=document.querySelectorAll(\".vipx-card\");for(var i=0;i<cards.length;i++){var mine=cards[i].getAttribute(\"data-plan\")===k;cards[i].classList.toggle(\"vipx-sel\",mine);cards[i].classList.toggle(\"vipx-pop\",mine);}var p=VIPX_PLANS.filter(function(x){return x.key===k;})[0];var hint=document.getElementById(\"vipxPlanHint\");if(hint&&p)hint.innerText=p.name+\" \\u2014 \"+p.price+\" RWF\";vipxWaLink();vipxUssd();var box=document.getElementById(\"vipActivate\");if(!noScroll&&box&&box.scrollIntoView)box.scrollIntoView({behavior:\"smooth\",block:\"start\"});}" +
    "function vipxWaLink(){var p=VIPX_SEL?VIPX_PLANS.filter(function(x){return x.key===VIPX_SEL;})[0]:null;var msg=\"Muraho Camaflix Films! Nishyuye VIP Pass:\"+(p?(\"\\n\\u2022 Plan: \"+p.name+\" (\"+p.badge+\")\\n\\u2022 Amount: \"+p.price+\" RWF\\n\\nNohereje payment SMS (evidence) kugira ngo mpabwe token yanjye.\"):\"\\nNohereje payment SMS (evidence) kugira ngo mpabwe token yanjye.\");var a=document.getElementById(\"vipxWaBtn\");if(a)a.href=VIPX_WA+\"?text=\"+encodeURIComponent(msg);}" +
    "function vipxAmount(){var p=VIPX_SEL?VIPX_PLANS.filter(function(x){return x.key===VIPX_SEL;})[0]:null;return p?Number(String(p.price).replace(/,/g,\"\")):Number(String(VIPX_PLANS[0].price).replace(/,/g,\"\"));}" +
    "function vipxFmt(n){return String(n).replace(/\\B(?=(\\d{3})+(?!\\d))/g,\",\");}" +
    "function vipxUssd(){var amt=vipxAmount();var mtn=VIPX_USSD_BASE+amt+\"#\";var art=VIPX_AIRTEL_BASE+amt+\"#\";var el=document.getElementById(\"vipxUssd\");if(el)el.innerText=mtn;var d=document.getElementById(\"vipxDial\");if(d)d.href=\"tel:\"+mtn.replace(/#/g,\"%23\");var el2=document.getElementById(\"vipxUssdAirtel\");if(el2)el2.innerText=art;var d2=document.getElementById(\"vipxDialAirtel\");if(d2)d2.href=\"tel:\"+art.replace(/#/g,\"%23\");var ml=document.getElementById(\"vipxMtnLabel\");if(ml)ml.innerText=\"Pay \"+vipxFmt(amt)+\" RWF with MTN MoMo\";var al=document.getElementById(\"vipxAirtelLabel\");if(al)al.innerText=\"Pay \"+vipxFmt(amt)+\" RWF with Airtel Money\";var pb=document.getElementById(\"vipxPayBtn\");if(pb)pb.innerText=\"Pay \"+vipxFmt(amt)+\" RWF Instantly\";}" +
    "function vipxToggleManual(){var m=document.getElementById(\"vipxManual\");if(!m)return;var open=m.classList.toggle(\"open\");var b=document.getElementById(\"vipxManualBtn\");if(b)b.setAttribute(\"aria-expanded\",open?\"true\":\"false\");var ch=document.getElementById(\"vipxManualChev\");if(ch)ch.style.transform=open?\"rotate(180deg)\":\"\";}" +
    "function vipxCopy(btn){function done(){if(btn){var t=btn.innerHTML;btn.innerHTML=\"Copied\";setTimeout(function(){btn.innerHTML=t;},1500);}}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(VIPX_MOMO).then(done).catch(function(){});}else{var ta=document.createElement(\"textarea\");ta.value=VIPX_MOMO;document.body.appendChild(ta);ta.select();try{document.execCommand(\"copy\");done();}catch(e){}document.body.removeChild(ta);}}" +
    "function vipxDash(){var el=document.getElementById(\"vipxDashStatus\");if(!el)return;var st=vipxExp();if(st===\"none\"||st===\"expired\"){el.innerText=\"Free Account \u2014 Upgrade to Remove Ads\";el.style.color=\"#9ca3af\";return;}el.innerText=\"VIP Active \u2014 Expires \"+(st===null?\"(this device)\":new Date(st).toLocaleDateString())+\" \u2014 Ad-free streaming & direct downloads unlocked\";el.style.color=\"#10b981\";}" +
    "function vipxFaq(i){var b=document.getElementById(\"vipx-faq-btn-\"+i),body=document.getElementById(\"vipx-faq-body-\"+i);if(!b||!body)return;var open=body.classList.toggle(\"open\");b.setAttribute(\"aria-expanded\",open?\"true\":\"false\");}" +
    "async function vipxActivate(codeArg){var inp=document.getElementById(\"vipCodeInput\");var st=document.getElementById(\"vipxStatus\");var code=(codeArg||(inp&&inp.value?inp.value:\"\")).trim().toUpperCase();function say(t,c){if(st){st.innerText=t;st.style.color=c||\"#c9c9d1\";}}if(!code){say(\"Andika code yawe ya VIP ubanza.\",\"#ff6b6b\");return;}var ownerDays=VIPX_OWNER_CODES[code];if(ownerDays){var exp=new Date(Date.now()+ownerDays*86400000);localStorage.setItem(\"camaflix_vip_ok\",exp.toISOString());localStorage.setItem(\"camaflix_vip_code\",code);say(\"Owner pass activated until \"+exp.toLocaleDateString()+\".\",\"#25D366\");vipxBanner();return;}if(typeof _supabase===\"undefined\"||!_supabase){say(\"VIP activation needs internet. Check your connection and try again.\",\"#ff6b6b\");return;}say(\"Checking your pass\\u2026\");try{var r=await fetch(\"/api/admin\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\"},body:JSON.stringify({scope:\"vip\",action:\"activate\",code:code,device:vipxDev()})});var j=await r.json();if(j.error){say(\"VIP Activation Error: \"+j.error,\"#ff6b6b\");return;}if(j.status===\"not_found\"){say(\"Wrong VIP code. Pay via MTN MoMo to \"+VIPX_MOMO+\" (Camarade) \\u2014 dial \"+VIPX_USSD_BASE+vipxAmount()+\"# \\u2014 and confirm on WhatsApp +250 798 373 539 to receive your token.\",\"#ff6b6b\");return;}if(j.status===\"bound\"){say(\"This VIP token is already active on another device. To move it here, WhatsApp Camarade (0798373539) \\u2014 this device's approval request is saved on the token. After approval, enter the token here again.\",\"#e6b23a\");return;}var expMs=j.expires_at?Date.parse(j.expires_at):0;if(!expMs||expMs<=Date.now()){say(\"This VIP token has expired. WhatsApp Camarade (0798373539) to renew.\",\"#ff6b6b\");return;}localStorage.setItem(\"camaflix_vip_ok\",new Date(expMs).toISOString());localStorage.setItem(\"camaflix_vip_code\",code);say(\"VIP activated on this device until \"+new Date(expMs).toLocaleDateString()+\". Muraho to the ad-free catalog!\",\"#25D366\");vipxBanner();}catch(err){say(\"VIP Activation Error: \"+err.message,\"#ff6b6b\");}}" +
    "async function vipxRecoverFromUrl(){try{var q=new URLSearchParams(window.location.search||\"\");var rc=q.get(\"vip\")||q.get(\"vip_recover\");if(!rc)return;var st=vipxExp();if(st!==\"none\"&&st!==\"expired\")return;await vipxActivate(rc);q.delete(\"vip\");q.delete(\"vip_recover\");var qs=q.toString();history.replaceState(null,\"\",window.location.pathname+(qs?\"?\"+qs:\"\")+window.location.hash);}catch(e){}}" +
    "function vipxCopyRecovery(btn){var code=\"\";try{code=localStorage.getItem(\"camaflix_vip_code\")||\"\";}catch(e){}var link=window.location.origin+\"/vip\"+(code?\"?vip=\"+encodeURIComponent(code):\"\");function done(){if(btn){var t=btn.innerText;btn.innerText=\"Recovery Link Copied\";setTimeout(function(){btn.innerText=t;},1800);}}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(link).then(done).catch(function(){window.prompt(\"Copy your recovery link:\",link);});}else{window.prompt(\"Copy your recovery link:\",link);}}" +
    "async function vipxPaypackCheck(){try{var r=await fetch(\"/api/vip/paypack-init\");var j=await r.json();var btn=document.getElementById(\"vipxInstantBtn\");if(j&&j.configured&&btn)btn.style.display=\"inline-flex\";}catch(e){}}" +
    "async function vipxPay(){var st=document.getElementById(\"vipxStatus\");function say(t,c){if(st){st.innerText=t;st.style.color=c||\"#c9c9d1\";}}try{var phone=(document.getElementById(\"vipxPhone\")||{value:\"\"}).value.trim();if(!phone){say(\"Andika numero yawe (07...) ubanza.\",\"#ff6b6b\");return;}say(\"Sending MoMo request to \"+phone+\"\\u2026\");var r=await fetch(\"/api/vip/paypack-init\",{method:\"POST\",headers:{\"Content-Type\":\"application/json\"},body:JSON.stringify({plan:VIPX_SEL||\"monthly\",phone:phone,device_id:vipxDev()})});var j=await r.json();if(j.error){say(\"Instant checkout: \"+j.error,\"#ff6b6b\");return;}if(j.code){var inp=document.getElementById(\"vipCodeInput\");if(inp)inp.value=j.code;say(\"Approve the payment on your phone (\"+(j.amount||\"\")+\" RWF). Your pass code is filled in \\u2014 activating\\u2026\");await vipxActivate(j.code);}else{say(\"Instant checkout is not available yet \\u2014 pay via MoMo and send proof on WhatsApp.\",\"#e6b23a\");}}catch(err){say(\"Instant checkout error: \"+err.message,\"#ff6b6b\");}}" +
    "vipxBanner();vipxWaLink();vipxUssd();vipxDash();vipxSelectPlan((VIPX_PLANS.filter(function(x){return x.key===\"monthly\";})[0]||VIPX_PLANS[0]).key,true);vipxRecoverFromUrl();vipxPaypackCheck();" +
    "window.addEventListener(\"load\",function(){if(document.getElementById(\"vipDashStatus\")&&typeof loadVipDashboard===\"function\")loadVipDashboard();});" +
    "</script>";
}

async function vipDoc() {
  let counts = { movies: 0, series: 0, dubbers: 0 };
  try {
    const cat = await ssr.catalog();
    counts = { movies: cat.movies.length, series: cat.series.length, dubbers: Object.keys(cat.dubberMap).length };
  } catch (e) { counts = { movies: 2727, series: 644, dubbers: 80 }; }

  const hero =
    '<section class="vipx-hero">' +
    '<div class="vipx-glow" aria-hidden="true"></div>' +
    '<span class="vipx-badge">' + SVG.crown + " CamaFlix VIP Membership</span>" +
    "<h1>100% Ad-Free Agasobanuye. <span class=\"vipx-grad\">Instant HD Streaming &amp; Downloads.</span></h1>" +
    '<p class="vipx-sub">Muraho — upgrade once and unlock the full Camaflix Films catalog: zero ad breaks, instant HD playback, direct downloads and priority requests from our Abasobanuzi.</p>' +
    '<div class="vipx-counts">' +
    '<span class="vipx-count"><b>' + fmt(counts.movies) + "+</b> Movies</span>" +
    '<span class="vipx-count"><b>' + fmt(counts.series) + "+</b> Series</span>" +
    '<span class="vipx-count"><b>' + fmt(counts.dubbers) + "+</b> Abasobanuzi</span>" +
    "</div>" +
    '<div class="vipx-cta">' +
    '<a class="vipx-btn primary" href="#vipPlans">' + SVG.crown + " Choose a Plan</a>" +
    '<a class="vipx-btn ghost" href="#vipActivate">' + SVG.key + " Already Have a Pass? Activate</a>" +
    '<a class="vipx-btn gold" href="#vipDash">' + SVG.key + " My VIP Dashboard</a>" +
    '<a class="vipx-btn ghost" href="#tournament">' + SVG.crown + " Referral Dashboard</a>" +
    "</div></section>";

  const activeBanner =
    '<section class="vipx-banner" id="vipxBanner" style="display:none">' +
    '<span class="vipx-banner-ic">' + SVG.check + "</span>" +
    '<div class="vipx-banner-txt"><b>VIP Active</b>' +
    '<span>Expires <i id="vipxExpDate"></i> \u2014 <b id="vipxExpCount"></b></span></div>' +
    '<button type="button" class="vipx-btn small ghost" id="vipxRecoverBtn" onclick="vipxCopyRecovery(this)">' + SVG.copy + " Copy Recovery Link</button>" +
    '<a class="vipx-btn gold" href="/movies">' + SVG.play + " Browse Ad-Free Catalog</a>" +
    "</section>";

  const plans =
    '<section class="vipx-section" id="vipPlans">' +
    '<h2>Choose Your VIP Pass</h2>' +
    '<p class="vipx-lead">Pay with MTN MoMo or Airtel Money in one tap, get your token on WhatsApp, activate in seconds. One pass, one device \u2014 locked to you.</p>' +
    '<div class="vipx-grid">' + PLANS.map(planCard).join("") + "</div>" +
    "</section>";

  const waDefault = "Muraho Camaflix Films! Nishyuye VIP Pass:\n\u2022 Plan: Monthly VIP (Most Popular)\n\u2022 Amount: 3,000 RWF\n\nNohereje payment SMS (evidence) kugira ngo mpabwe token yanjye.";
  const activate =
    '<section class="vipx-section vipx-activate" id="vipActivate">' +
    '<h2>My VIP Dashboard &amp; Pass Activation</h2>' +
    '<p class="vipx-status" id="vipxDashStatus"></p>' +
    '<div class="vipx-steps">' +
    '<div class="vipx-step">' +
    '<span class="vipx-step-n">' + SVG.bolt + " Step 1 \u2014 Choose Plan &amp; Pay (MTN MoMo or Airtel Money)</span>" +
    '<p class="vipx-step-p">1) Tap <b>Pay &amp; Get Pass</b> on any plan above. 2) Dial the USSD string below for your network \u2014 the amount updates to your selected plan automatically. 3) Send the payment SMS (text, not screenshot) on WhatsApp to get your token.</p>' +
    '<div class="vipx-dial-btns">' +
    '<a class="vipx-dial-btn mtn" id="vipxDial" href="tel:' + MOMO_USSD_BASE + "3000%23" + '">' + SVG.phone + '<span id="vipxMtnLabel">Pay 3,000 RWF with MTN MoMo</span></a>' +
    '<a class="vipx-dial-btn airtel" id="vipxDialAirtel" href="tel:' + AIRTEL_USSD_BASE + "3000%23" + '">' + SVG.phone + '<span id="vipxAirtelLabel">Pay 3,000 RWF with Airtel Money</span></a>' +
    '</div>' +
    '<button type="button" class="vipx-btn small ghost vipx-manual-toggle" id="vipxManualBtn" aria-expanded="false" onclick="vipxToggleManual()">Manual USSD / Merchant Code <span class="vipx-chev" id="vipxManualChev">' + SVG.chev + "</span></button>" +
    '<div class="vipx-manual" id="vipxManual">' +
    '<div class="vipx-momo-row"><span class="vipx-momo-num">MTN: ' + MOMO_NUMBER + '</span>' +
    '<button type="button" class="vipx-btn small ghost" id="vipxCopyBtn" onclick="vipxCopy(this)">' + SVG.copy + " Copy MTN Number</button>" +
    '<span class="vipx-momo-num">Airtel: ' + AIRTEL_NUMBER + '</span>' +
    '<button type="button" class="vipx-btn small ghost" onclick="var t=document.createElement(\'textarea\');t.value=VIPX_AIRTEL;document.body.appendChild(t);t.select();try{document.execCommand(\'copy\');this.innerText=\'Copied\';}catch(e){}document.body.removeChild(t);">' + SVG.copy + " Copy Airtel Number</button></div>" +
    '<div class="vipx-ussd">MTN MoMo: <b id="vipxUssd">' + MOMO_USSD_BASE + "3000#</b> (Camarade)</div>" +
    '<div class="vipx-ussd">Airtel Money: <b id="vipxUssdAirtel">' + AIRTEL_USSD_BASE + "3000#</b> (Camarade)</div>" +
    "</div>" +
    '<p class="vipx-note">Selected plan: <b id="vipPlanHint">Monthly VIP — 3,000 RWF</b>. After paying, send the payment SMS on WhatsApp: ' + WA_NUMBER + ".</p>" +
    '<div class="vipx-instant" id="vipxInstantBox">' +
    '<button type="button" class="vipx-btn primary" id="vipxInstantBtn" onclick="var b=document.getElementById(\'vipxInstantPhoneRow\');if(b)b.style.display=b.style.display===\'none\'?\'flex\':\'none\'" style="display:none">' + SVG.bolt + " Instant Checkout (MoMo / Airtel)</button>" +
    '<div id="vipxInstantPhoneRow" style="display:none;gap:10px;flex-wrap:wrap;margin-top:10px">' +
    '<input type="tel" id="vipxPhone" class="vipx-code" style="max-width:240px;letter-spacing:normal;font-weight:600;font-size:14px" placeholder="0788 000 000">' +
    '<button type="button" class="vipx-btn wa" id="vipxPayBtn" onclick="vipxPay()">Pay 2000 RWF Instantly</button>' +
    "</div></div>" +
    '<a class="vipx-btn wa" id="vipxWaBtn" href="' + WA_LINK + "?text=" + encodeURIComponent(waDefault) + '" target="_blank" rel="noopener">' + SVG.wa + " Send Payment Proof on WhatsApp</a>" +
    '<p class="vipx-note">WhatsApp: ' + WA_NUMBER + " \u2014 Muraho, ohereza evidence, token yawe iraza ako kanya.</p>" +
    "</div>" +
    '<div class="vipx-step">' +
    '<span class="vipx-step-n">' + SVG.key + " Step 2 \u2014 Enter VIP Pass Code</span>" +
    '<p class="vipx-step-p">Paste the token Camarade sent you. It starts counting the moment you activate it and auto-expires when the pass ends. One device per token.</p>' +
    '<input type="text" id="vipCodeInput" class="vipx-code" placeholder="CAMA-XXXX-XXXX" autocomplete="off" spellcheck="false">' +
    '<button type="button" class="vipx-btn primary" id="vipActivateBtn" onclick="vipxActivate()">' + SVG.crown + " Activate VIP Pass</button>" +
    '<p class="vipx-status" id="vipxStatus"></p>' +
    "</div></div></section>";

  const dashboard =
    '<section class="vipx-section" id="vipDash">' +
    "<h2>My VIP Dashboard</h2>" +
    '<p class="vipx-lead">Subscription status, payment history and your profile — all in one place.</p>' +
    '<div class="vipx-card" style="cursor:default">' +
    '<p class="vipx-status" id="vipDashStatus"></p>' +
    '<p class="vipx-note">Your device: <b id="vipDashDevice"></b></p>' +
    '<div class="vipx-momo-row">' +
    '<input type="tel" id="vipDashMomo" class="vipx-code" style="flex:1;min-width:180px" placeholder="Your MTN MoMo number (07...)">' +
    '<button type="button" class="vipx-btn small ghost" onclick="saveVipProfile()">Save Profile</button>' +
    "</div>" +
    '<p class="vipx-note">Your MoMo number is used for VIP payments and tournament prize payouts.</p>' +
    "</div>" +
    "<h3>Payment History</h3>" +
    '<div class="vipx-tablewrap"><table class="vipx-table"><thead><tr><th>Date</th><th>Pass</th><th>Amount</th><th>Expires</th></tr></thead><tbody id="vipDashPayments"></tbody></table></div>' +
    "</section>";

  const tournament =
    '<section class="vipx-section" id="tournament">' +
    "<h2>Refer &amp; Earn</h2>" +
    '<p class="vipx-lead">Weekend rewards (Fri&ndash;Sun). Share your link on WhatsApp &mdash; top referrers receive MoMo payouts every Monday.</p>' +
    '<div id="tournamentLive">' +
    '<div class="vipx-card" style="cursor:default">' +
    "<h3>Reward breakdown</h3>" +
    '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;text-align:center">' +
    '<div><div style="color:#9ca3af;font-size:12px">1st place</div><div style="color:#f5c518;font-weight:800;font-size:18px">10,000 RWF</div><div style="color:#6b7280;font-size:11px">MoMo</div></div>' +
    '<div><div style="color:#9ca3af;font-size:12px">2nd place</div><div style="color:#e5e7eb;font-weight:800;font-size:18px">5,000 RWF</div><div style="color:#6b7280;font-size:11px">MoMo</div></div>' +
    '<div><div style="color:#9ca3af;font-size:12px">3rd place</div><div style="color:#e5e7eb;font-weight:800;font-size:18px">3,000 RWF</div><div style="color:#6b7280;font-size:11px">MoMo</div></div>' +
    '<div><div style="color:#9ca3af;font-size:12px">4th &ndash; 10th</div><div style="color:#e5e7eb;font-weight:800;font-size:16px">7-Day VIP Pass</div><div style="color:#6b7280;font-size:11px">HD &bull; no ads</div></div>' +
    "</div></div>" +
    '<div class="vipx-card" style="cursor:default">' +
    "<h3>How it works</h3>" +
    '<p class="vipx-note">1. Register your name &amp; MoMo number to generate your referral link.<br>2. Share your link on WhatsApp Status or groups.<br>3. Track verified unique viewers in real time &mdash; rewards are sent every Monday.</p>' +
    "</div>" +
    '<div class="vipx-card" style="cursor:default">' +
    "<h3>Your referral link</h3>" +
    '<div style="display:flex;gap:10px;flex-wrap:wrap">' +
    '<input id="tourName" class="vipx-code" placeholder="Your name" style="flex:1;min-width:160px">' +
    '<input id="tourMomo" class="vipx-code" placeholder="MoMo number (07...)" style="flex:1;min-width:160px">' +
    "</div>" +
    '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:12px">' +
    '<button type="button" class="vipx-btn primary" onclick="joinTournament()">Generate link</button>' +
    '<button type="button" class="vipx-btn small ghost" onclick="copyTourLink()">Copy link</button>' +
    '<button type="button" class="vipx-btn wa" onclick="shareTournament()">Share on WhatsApp</button>' +
    "</div>" +
    '<p class="vipx-note"><span id="tourMyName"></span> &bull; Referrals: <b id="tourMyPoints" style="color:#f5c518">0</b></p>' +
    '<p class="vipx-note" style="word-break:break-all">Your link: <span id="tourLink"></span></p>' +
    "</div>" +
    '<div class="vipx-card" style="cursor:default">' +
    "<h3>Leaderboard &mdash; this weekend</h3>" +
    '<div class="vipx-tablewrap"><table class="vipx-table"><thead><tr><th>#</th><th>Player</th><th>Verified viewers</th></tr></thead><tbody id="tourLeaderboard"></tbody></table></div>' +
    "</div>" +
    "</div>" +
    "</section>";

  const compare =
    '<section class="vipx-section">' +
    "<h2>Free vs. VIP</h2>" +
    '<div class="vipx-tablewrap"><table class="vipx-table"><thead><tr><th>Feature</th><th>Free</th><th>VIP</th></tr></thead><tbody>' +
    COMPARE_ROWS.map(function (r) {
      return "<tr><td>" + esc(r[0]) + "</td><td>" + SVG.x + " " + esc(r[1]) + "</td><td class=\"vipx-yes\">" + SVG.check + " " + esc(r[2]) + "</td></tr>";
    }).join("") +
    "</tbody></table></div></section>";

  const faq =
    '<section class="vipx-section">' +
    "<h2>VIP FAQ</h2>" +
    FAQS.map(faqItem).join("") +
    "</section>";

  const body =
    '<div class="vipx">' + activeBanner + hero + plans + activate + dashboard + tournament + compare + faq + "</div>" + vipxScript();

  const jsonLd = [{
    "@context": "https://schema.org", "@type": "OfferCatalog", name: "CamaFlix VIP Passes",
    itemListElement: PLANS.map(function (p) {
      return { "@type": "Offer", name: p.name + " (VIP)", price: p.price.replace(/,/g, ""), priceCurrency: "RWF" };
    })
  }];

  return renderPage({
    title: "VIP Membership | Ad-Free HD Streaming | Camaflix Films",
    description: "Go VIP on Camaflix Films: 100% ad-free Agasobanuye, instant HD streaming, direct downloads and priority requests. Daily 500 RWF, Weekly 1,500 RWF, Monthly 3,000 RWF, Quarterly 8,000 RWF, Annual 12,000 RWF. Pay via MTN MoMo 1599372 or Airtel Money 881599372 (Camarade).",
    url: SITE + "/vip", active: "vip", body: body, jsonLd: jsonLd
  });
}

module.exports = { vipDoc };

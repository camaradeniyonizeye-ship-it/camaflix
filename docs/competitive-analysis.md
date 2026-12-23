# CamaFlix Competitive Analysis

Living document — research findings on Rwanda's Kinyarwanda-movie ("agasobanuye")
competitor platforms, what they run, where they host, and which of their strengths
have been ported into CamaFlix. Last updated: Nov 2025 (PR #53).

---

## 1. Competitor profiles & hosting (verified via DNS / RDAP / page fingerprints)

### agasobanuyenow.com — "Agasobanuye Films" (VONSUNG LLC)
| Layer | Finding |
|---|---|
| App | Custom light PHP ("Netflix-like"): SVG-sprite icon system, data-attribute cards, per-category carousels with pagers, instant modal |
| DNS / proxy | **Cloudflare** — nameservers `ivy.ns.cloudflare.com` / `kyrie.ns.cloudflare.com`; site resolves to Cloudflare proxy IPs (`172.67.x`, `104.21.x`) |
| Origin server | **Hidden behind Cloudflare's proxy** — cannot be seen from outside |
| Database | MySQL (server-rendered PHP, query-string URLs like `/watch/2090/`) |
| Media | Served from `media.agasobanuyenow.com` — **also Cloudflare-proxied**, behind a **referer lock** (403 unless the request presents an expected `Referer`) |
| Email | Yandex (MX `mx.yandex.net`, SPF `_spf.yandex.net`, `yandex-verification` TXT) |
| Extras | Cloudflare Insights beacon; "Vee" Kinyarwanda support-chat widget with ticketing; paywall (trailers free / subscribe); smart-TV UA detection; Netflix-style "Most popular" rank row with big numerals; footer © VONSUNG LLC |

### agasobanuyefilmz.com — "Agasobanuye Filmz" (author: Mujyosi)
| Layer | Finding |
|---|---|
| App | **Next.js** (App Router + Turbopack chunks, `/_next/static`), Tailwind styling |
| DNS / proxy | **Cloudflare** — nameservers `kianchau.ns.cloudflare.com` / `val.ns.cloudflare.com`, proxied Cloudflare IPs |
| Origin server | Hidden behind Cloudflare proxy (Next.js origin — Vercel or rented Node server, indistinguishable from outside) |
| Monetization | Google AdSense (`ca-pub-8835408196499184` / meta `ca-pub-5893126635963484`) + Adsterra (zone 5938848) + GA4 (`G-Y7T6FXVFDZ`) |
| SEO | Full meta set incl. `og-image.jpg` with width/height/alt, `google-site-verification`, canonical, twitter cards |
| UX | Favorites page, infinite "Load more" scroll sentinel, snap-scroll carousels, green WhatsApp-group banner mid-home, floating social FAB |
| Footer | Links to Contact / Privacy / About Us / Terms; WhatsApp channel, Instagram, YouTube, TikTok |

### oshakurfilms.com — "OSHAkur Films"
| Layer | Finding |
|---|---|
| App | **Next.js with SSR** — highest SEO setup of the three: `Movie` + `BreadcrumbList` + `SearchAction` JSON-LD |
| DNS / CDN | **Bunny.net** DNS (`kiki.bunny.net` / `coco.bunny.net`) |
| Origin server | **Fully visible:** `121.127.46.11` → Datacamp Limited (DataPacket), **AS60068, Stockholm, Sweden** — i.e. a rented VPS with Bunny CDN in front |
| Risk | Single-VPS architecture: one box failure takes the whole site down; EU→Rwanda latency unless cached |

### CamaFlix (for comparison)
| Layer | Stack |
|---|---|
| App | Single-file Next-ready SPA (`index.html`) with serverless functions (`api/*.js`) on **Vercel** |
| Database | **Supabase Postgres** (`movies`, `comments`, `likes`, `notifications`, `vip_tokens`, `vip_subscribers`, `dubbers`, `tournament_players`, `tournament_hits`) |
| Media | Google Drive + direct-file hosting, streamed/downloaded via `api/download.js` referer proxy |
| SEO | Pre-#53: SPA shell only. Post-#53: `@graph` Movie/TVEpisode + BreadcrumbList JSON-LD for bots on every `/watch/...` URL, og:locale rw_RW, robots directives, poster retry chain, fetchpriority LCP hint |

**Key takeaway:** all three competitors pay for a CDN/proxy layer (Cloudflare free tier
or Bunny.net) because Rwandan + diaspora traffic is global; none serves raw from a
single unproxied box except OSHAkur's visible VPS (the most fragile setup). CamaFlix's
Vercel + Supabase stack is the same architecture at $0 infra cost and cannot die with
one rented box.

---

## 2. Strengths already ported into CamaFlix (in this PR)

| Strength | Taken from | Where in CamaFlix |
|---|---|---|
| Netflix-style **Top-10 rank row** (big gold numerals 1–10) | VONSUNG "Most popular" | "🔥 Top 10 Iyimbere" home row (`rankCard()`, `#homeRowRank`) |
| **Favorites / My List** page | Both agasobanuye sites | Heart button on every card + search hit, `localStorage` (`camaflix_favorites_v1`), `#favorites` page with count badge, header + bottom-nav entries, MutationObserver sync, press-guard so hearts never navigate |
| **Smart-TV 10-foot mode** | VONSUNG | UA sniff (Tizen/webOS/BRAVIA/Fire TV/Chromecast/Roku/Android TV/Apple TV…) or `?tv=1` → `html.tv` (zoom 1.4×, larger posters, bottom nav hidden) |
| **Floating WhatsApp FAB** | Both | Pulsing green FAB → `wa.me/250798373539`, offset above mobile bottom nav |
| **Movie/TVEpisode + BreadcrumbList JSON-LD** (SSR-style bot meta) | OSHAkur | `api/watch.js` `@graph` injection on all `/watch/...` bot requests |
| **og:image with width/height/alt, full og set, robots directives** | agasobanuyefilmz | `api/watch.js` headExtra + canonical/`og:type` swap |
| **Poster error-retry + fetchpriority LCP** | OSHAkur/Next conventions | capture-phase `<img>` retry IIFE + `fetchpriority="high"` hero |

## 3. Strengths observed but deliberately NOT ported

| Feature | Why not (yet) |
|---|---|
| AdSense on top of Adsterra | Would double network ad weight; revisit only if Adsterra underperforms |
| Vee chat widget with ticketing | Requires staffed backend + ticket storage; WhatsApp line already covers support |
| Paywall / signup / delete-account flow | CamaFlix VIP + `vip_tokens`/`vip_subscribers` already covers this in Kinyarwanda |
| `SearchAction` JSON-LD | CamaFlix search is an overlay, no dedicated search URL yet — add when `/search?q=` exists |
| Infinite-scroll sentinel | "Load more" button already implemented on catalog; auto-scroll variant risks hurting slow connections |
| Snap-carousel pager arrows | CamaFlix rows already scroll natively; arrows are cosmetic |
| Dedicated `og-image.jpg` (1200×630) | Needs an actual image asset from the owner — recommended: create one and host at `/og-image.jpg`, then add width/height/alt metas |
| 1200×630 og-image | (owner asset) |

## 4. Recommended next moves (from hosting findings)

1. **Buy a real domain** (e.g. `camaflixfilms.com`) — unlocks Cloudflare in front of
   Vercel (free plan), custom-brand URLs, and moves Alfred/OpenGraph links off
   `*.workers.dev`.
2. **Cloudflare free tier in front of Vercel** — same protection the competitors use;
   cache posters at the edge for Rwanda latency.
3. **Whitelist `camaflixfilms.camaradeniyonizeye.workers.dev` referer on `media.agasobanuyenow.com`** —
   then switch playback/downloads to direct streaming with the `api/download.js`
   proxy as fallback (removes the 60s/300s Vercel-function cutoff on slow networks).
4. Move `ADMIN_PIN="cama2026"` out of `api/clip.js` into a Vercel environment variable.
5. Add `SearchAction` JSON-LD once a search results URL exists.
6. Publish tournament SQL (`tournament_players`, `tournament_hits` with anon RLS) in
   Supabase so the leaderboard live-updates.

## 5. SWOT summary

**CamaFlix strengths vs competitors:** real database (Postgres), VIP/MoMo monetization,
dubber pages, tournament growth loop, WhatsApp caption automation, forced downloads,
modern bots-visible SEO (post-#53), zero infra cost.
**CamaFlix gaps:** no custom domain yet, single-file SPA payload (~260 KB HTML), no
dedicated og-image asset, no search URL for structured data.
**Competitor strengths worth watching:** agasobanuyefilmz's domain authority + AdSense
revenue; VONSUNG's support widget with ticket SLAs; OSHAkur's pure-SSR SEO.

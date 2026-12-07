/* Shared page dispatcher — used by both route handlers (root + catch-all). */

const { Readable } = require("stream");

const db = require("./db");
const R = require("./render");
const admin = require("./api/admin");
const chat = require("./api/chat");


const SITE = "https://camaflixfilms.vercel.app";
const GENRES = ["Action", "Adventure", "Animation", "Comedy", "Crime", "Documentary", "Drama", "Erotic", "Family", "Fantasy", "History", "Horror", "Mystery", "Romance", "Science Fiction", "Thriller", "War"];
const YEARS = [2026, 2025, 2024, 2023, 2022, 2021, 2020, 2019, 2018];

function nodeReq(request, queryPatch, bodyText) {
  const url = new URL(request.url);
  const query = {};
  url.searchParams.forEach(function (v, k) { query[k] = v; });
  Object.assign(query, queryPatch || {});
  const req = bodyText ? Readable.from([Buffer.from(bodyText)]) : Readable.from([]);
  req.method = request.method;
  req.url = url.pathname + url.search;
  req.headers = Object.fromEntries(request.headers.entries());
  req.query = query;
  let body = {};
  if (bodyText) {
    try { body = JSON.parse(bodyText); } catch (e) { body = {}; }
    if (!body || typeof body !== "object") body = {};
  }
  req.body = body;
  return req;
}

function makeRes() {
  const headers = new Headers();
  const chunks = [];
  let code = 200;
  const res = {
    get headersSent() { return chunks.length > 0; },
    get statusCode() { return code; },
    set statusCode(v) { code = v; },
    setHeader(k, v) { try { headers.set(String(k), String(v)); } catch (e) {} return res; },
    getHeader(k) { return headers.get(String(k)) || undefined; },
    removeHeader(k) { headers.delete(String(k)); return res; },
    status(c) { code = c; return res; },
    send(text) {
      if (!headers.has("content-type")) headers.set("content-type", "text/plain; charset=utf-8");
      chunks.push(Buffer.from(String(text)));
      return res;
    },
    json(o) {
      if (!headers.has("content-type")) headers.set("content-type", "application/json; charset=utf-8");
      chunks.push(Buffer.from(JSON.stringify(o)));
      return res;
    },
    write(d) { chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(String(d))); return true; },
    end(d) { if (d != null) chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(String(d))); return res; },
    flushHeaders() {},
    on() { return res; }
  };
  return { res, headers, chunks, code: function () { return code; } };
}

function outHtml(out, built) {
  out.res.statusCode = built.status || out.res.statusCode || 200;
  if (!out.res.headersSent) R.sendHtml(out.res, built);
  out.headers.set("content-type", "text/html; charset=utf-8");
  return new Response(Buffer.concat(out.chunks), { status: out.code(), headers: out.headers });
}

function notFound(res, title, text) {
  const built = R.page(
    (title || "Page not found") + " | Camaflix Films",
    "The page you are looking for does not exist on Camaflix Films.",
    '<div class="empty"><h1>🎬 ' + R.esc(title || "Page not found") + "</h1><p>" + R.esc(text || "The page you were looking for doesn't exist or was moved.") + '</p><p><a class="btn btn-ghost" href="/">Back to Camaflix Films</a></p></div>',
    { cache: "public, s-maxage=300, stale-while-revalidate=86400" }
  );
  built.status = 404;
  return built;
}

/* ---------- Home ---------- */
async function pageHome() {
  const [hero, movies, series] = await Promise.all([
    db.heroRows().catch(function () { return []; }),
    db.latest(24, "movie"),
    db.latest(24, "series")
  ]);
  const slides = hero.map(function (m, i) {
    return '<div class="hero-slide' + (i === 0 ? " on" : "") + '">' +
      '<img class="hero-bg" src="' + R.esc(R.posterFor(m.img, 780)) + '" alt="" loading="' + (i === 0 ? "eager" : "lazy") + '" referrerpolicy="no-referrer">' +
      '<div class="hero-info"><h2>' + R.esc(m.title) + "</h2>" +
      '<div class="hero-meta">' + R.esc([m.year, m.country, m.genre].filter(Boolean).join(" • ") + (m.dubber ? " • Dubbed by " + m.dubber : "")) + "</div>" +
      '<a class="hero-btn" href="' + R.esc(R.watchHref(m)) + '">▶ Watch now</a></div></div>';
  }).join("");
  const dots = hero.map(function (m, i) {
    return '<button aria-label="Slide ' + (i + 1) + '"' + (i === 0 ? ' class="on"' : "") + "></button>";
  }).join("");
  const body =
    (slides ? '<div class="hero">' + slides + '<div class="hero-dots">' + dots + "</div></div>" : "") +
    '<div class="sec"><h2>Latest Movies</h2><a href="/movies">See all →</a></div>' + R.cardGrid(movies) +
    '<div class="sec"><h2>Series</h2><a href="/series">See all →</a></div>' + R.cardGrid(series);
  return R.page("Camaflix Films — Agasobanuye Movies & Series", "Watch and download movies and series interpreted in Kinyarwanda. New titles added daily.", body, {});
}

/* ---------- Catalog (movies / series / search / dubber) ---------- */
function pager(base, params, page, more) {
  if (page === 1 && !more) return "";
  const mk = function (p, label) {
    const q = new URLSearchParams(params);
    if (p > 1) q.set("p", String(p)); else q.delete("p");
    const qs = q.toString();
    return '<a href="' + R.esc(base + (qs ? "?" + qs : "")) + '">' + label + "</a>";
  };
  let html = '<div class="pager">';
  if (page > 1) html += mk(page - 1, "‹ Prev");
  html += '<span class="cur" style="display:none"></span>';
  if (more) html += mk(page + 1, "Next ›");
  return html + "</div>";
}

function filterBar(base, params, active, key, values, allLabel) {
  let html = '<div class="filters"><a href="' + R.esc(base + (paramsOther(params, key) ? "?" + paramsOther(params, key) : "")) + '">' + allLabel + "</a>";
  for (const v of values) {
    const q = new URLSearchParams(params);
    if (String(active) === String(v)) {
      html += '<span class="cur">' + R.esc(v) + "</span>";
    } else {
      q.set(key, String(v)); q.delete("p");
      html += '<a href="' + R.esc(base + "?" + q.toString()) + '">' + R.esc(v) + "</a>";
    }
  }
  return html + "</div>";
}

function paramsOther(params, drop) {
  const q = new URLSearchParams(params);
  q.delete(drop); q.delete("p");
  return q.toString();
}

async function pageCatalog(pathname, q) {
  const isSeries = pathname === "/series";
  const base = isSeries ? "/series" : "/movies";
  const opts = { type: isSeries ? "series" : "movie", page: q.p, genre: q.g, year: q.y };
  if (pathname === "/search") { opts.q = q.q; opts.type = null; }
  const res = await db.catalog(opts);
  const params = {};
  if (q.g) params.g = q.g;
  if (q.y) params.y = q.y;
  if (q.q) params.q = q.q;
  let title, head, body = "";
  if (pathname === "/search") {
    title = "Search: " + (q.q || "") + " | Camaflix Films";
    head = "<h1>Search</h1>";
    body = '<form class="search" style="max-width:none;margin:0 0 16px" action="/search" method="get"><input type="search" name="q" value="' + R.esc(q.q || "") + '" placeholder="Search titles…"></form>';
  } else {
    title = (isSeries ? "Series" : "Movies") + (q.g ? " — " + q.g : "") + (q.y ? " " + q.y : "") + " | Camaflix Films";
    head = "<h1>" + (isSeries ? "Series" : "Movies") + "</h1>";
  }
  body += head;
  if (pathname !== "/search") {
    body += filterBar(base, params, q.g, "g", GENRES, "All genres") + filterBar(base, params, q.y, "y", YEARS, "All years");
  }
  body += R.cardGrid(res.rows, "No titles here yet.") + pager(base, params, res.page, res.more);
  const desc = isSeries ? "Browse series interpreted in Kinyarwanda" : "Browse movies interpreted in Kinyarwanda";
  return R.page(title, desc, body, { q: pathname === "/search" ? q.q : "" });
}

/* ---------- Watch ---------- */
function epList(m, id) {
  let eps = m.episodes;
  if (typeof eps === "string") { try { eps = JSON.parse(eps); } catch (e) { eps = []; } }
  if (!Array.isArray(eps) || !eps.length) return "";
  const items = eps.map(function (ep, i) {
    const embed = R.playerSrc(ep.url);
    const mp4 = R.isDirectMedia(ep.url) ? R.absoluteUrl(ep.url) : "";
    if (!embed && !mp4) return "";
    const label = ep.title || "Episode " + (ep.num || i + 1);
    const href = "/watch/" + id + "/" + R.slugify(m.title) + "/" + (ep.num || i + 1);
    return '<button class="ep-item' + (i === 0 ? " on" : "") + '" data-ep=\'' + R.esc(JSON.stringify({ embed: embed, mp4: mp4, label: label, url: href })).replace(/'/g, "&#39;") + "'><span>" + R.esc(label) + "</span>" + (ep.dl ? '<a class="btn btn-dl" style="padding:5px 12px;font-size:12px" href="' + R.esc(R.absoluteUrl(ep.dl)) + '" download>⬇</a>' : "") + "</button>";
  }).join("");
  return '<div class="side"><h3 id="epNow">Episodes</h3><div class="ep-list">' + items + "</div></div>";
}

async function pageWatch(segs) {
  /* /watch/<id>/<slug>[/ep]  or  legacy /watch/<slug> */
  if (/^\d+$/.test(segs[1])) {
    const m = await db.byId(segs[1]);
    if (!m) return notFound(null, "Title not found", "It may have been removed from the catalog.");
    const slug = R.slugify(m.title);
    if (segs[2] && segs[2] !== slug) return { redirect: "/watch/" + m.id + "/" + slug + (segs[3] ? "/" + segs[3] : "") };
    return watchHtml(m, segs[3]);
  }
  const rows = await db.bySlugTitle(segs[1].replace(/-/g, " "));
  const candidates = rows.filter(function (r) { return R.slugify(r.title) === segs[1]; });
  const pick = candidates.find(function (r) { return !r.coming_soon && (R.playerSrc(r.watchUrl) || R.playerSrc(r.downloadUrl)); }) || candidates[0];
  if (!pick) return notFound(null, "Title not found", "It may have been removed from the catalog.");
  return { redirect: "/watch/" + pick.id + "/" + R.slugify(pick.title) };
}

function watchHtml(m, epNum) {
  const src1 = R.playerSrc(m.watchUrl);
  const src2 = R.playerSrc(m.downloadUrl);
  const dl = R.absoluteUrl(m.downloadOverride || m.downloadUrl || "");
  const telegram = R.absoluteUrl(m.telegramUrl || "");
  const isDirect1 = src1 && R.isDirectMedia(src1);

  let playerHtml = "";
  if (m.coming_soon) {
    playerHtml = '<div class="empty">Coming soon — this title is not available yet.</div>';
  } else if (src1 && isDirect1) {
    playerHtml = '<video controls playsinline preload="metadata" src="' + R.esc(src1) + '"></video>';
  } else if (src1) {
    playerHtml = '<iframe src="' + R.esc(src1) + '" allowfullscreen allow="autoplay; fullscreen; encrypted-media" referrerpolicy="no-referrer"></iframe>';
  } else if (src2 && R.isDirectMedia(src2)) {
    playerHtml = '<video controls playsinline preload="metadata" src="' + R.esc(src2) + '"></video>';
  } else if (src2) {
    playerHtml = '<iframe src="' + R.esc(src2) + '" allowfullscreen allow="autoplay; fullscreen; encrypted-media" referrerpolicy="no-referrer"></iframe>';
  } else {
    playerHtml = '<div class="empty">The watch link for this title is not available right now.' + (dl ? " Download it below." : "") + "</div>";
  }

  const serverPills = [];
  if (!m.coming_soon && (src1 || src2)) {
    if (src1) serverPills.push('<button class="pill-btn on" data-src="' + R.esc(src1) + '" data-video="' + (isDirect1 ? "1" : "0") + '">Server 1</button>');
    if (src2) serverPills.push('<button class="pill-btn" data-src="' + R.esc(src2) + '" data-video="' + (R.isDirectMedia(src2) ? "1" : "0") + '">Server 2</button>');
  }

  const dlBtns = [];
  if (dl && !m.coming_soon) dlBtns.push('<a class="btn btn-dl" href="' + R.esc(dl) + '" download>⬇ Download</a>');
  if (telegram && !m.coming_soon) dlBtns.push('<a class="btn btn-ghost" href="' + R.esc(telegram) + '" target="_blank" rel="noopener">Telegram</a>');

  const meta = [m.year, m.country, m.genre].filter(Boolean).join(" • ");
  const crumbs = R.breadcrumb([{ label: "Home", href: "/" }, { label: m.type === "series" ? "Series" : "Movies", href: m.type === "series" ? "/series" : "/movies" }, { label: m.title }]);

  const body =
    crumbs +
    '<div class="watch-wrap"><div>' +
    '<div class="player-box" id="playerBox">' + playerHtml + "</div>" +
    '<h1 class="w-title">' + R.esc(m.title) + "</h1>" +
    '<div class="w-meta">' + R.dubberPill(m.dubber, true) + (meta ? "<span>" + R.esc(meta) + "</span>" : "") + (m.rating ? "<span>⭐ " + R.esc(m.rating) + "</span>" : "") + "</div>" +
    (serverPills.length ? '<div class="pills">' + serverPills.join("") + "</div>" : "") +
    (dlBtns.length ? '<div class="w-actions">' + dlBtns.join("") + "</div>" : "") +
    (m.desc ? '<p style="color:#bbb;font-size:14px">' + R.esc(m.desc) + "</p>" : "") +
    "</div>" + epList(m, m.id) + "</div>";

  const og = '<meta property="og:title" content="' + R.esc(m.title) + '">' +
    '<meta property="og:type" content="video.movie">' +
    '<meta property="og:url" content="' + R.esc(SITE + R.watchHref(m)) + '">' +
    '<meta property="og:image" content="' + R.esc(R.posterFor(m.img, 780)) + '">' +
    (m.year ? '<meta property="og:release_date" content="' + R.esc(m.year) + '">' : "");
  const ld = JSON.stringify({
    "@context": "https://schema.org", "@type": "Movie",
    name: m.title, description: m.desc || "", image: R.posterFor(m.img, 780),
    datePublished: m.year ? String(m.year) : undefined,
    url: SITE + R.watchHref(m)
  });

  return R.page(m.title + " — Agasobanuye | Camaflix Films", m.desc ? String(m.desc).slice(0, 155) : "Watch " + m.title + " interpreted in Kinyarwanda on Camaflix Films.", body, { og: og, ld: ld });
}

/* ---------- Dubbers ---------- */
async function pageAbasobanuzi() {
  const roster = await db.dubberRoster();
  const items = roster.map(function (d) {
    return '<a class="card" href="/umusobanuzi/' + R.slugify(d.name) + '"><span class="dub-ava" style="display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:900;background:#1c1c1c;width:100%;aspect-ratio:1;border-radius:12px">' + R.esc(R.toTitleCase(d.name).charAt(0)) + "</span>" +
      '<span class="card-title">' + R.esc(R.toTitleCase(d.name)) + '</span><span class="card-meta">' + d.count + " titles</span></a>";
  }).join("");
  const body = R.breadcrumb([{ label: "Home", href: "/" }, { label: "Abasobanuzi" }]) +
    "<h1>Abasobanuzi</h1><p style='color:var(--dim)'>The interpreters behind the Kinyarwanda versions.</p>" +
    '<div class="grid">' + (items || '<div class="empty">No dubbers yet.</div>') + "</div>";
  return R.page("Abasobanuzi — The Dubbers | Camaflix Films", "Browse all interpreters (abasobanuzi) whose Kinyarwanda versions stream on Camaflix.", body, {});
}

async function pageDubber(slug) {
  const roster = await db.dubberRoster();
  const match = roster.find(function (d) { return R.slugify(d.name) === slug; });
  if (!match) return notFound(null, "Dubber not found", "Check the abasobanuzi list for the right name.");
  const works = await db.byDubber(match.name);
  const body = R.breadcrumb([{ label: "Home", href: "/" }, { label: "Abasobanuzi", href: "/abasobanuzi" }, { label: R.toTitleCase(match.name) }]) +
    '<div class="dub-head"><span class="dub-ava" style="display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:900">' + R.esc(R.toTitleCase(match.name).charAt(0)) + "</span>" +
    '<div><h1 style="margin:0">' + R.esc(R.toTitleCase(match.name)) + '</h1><p style="margin:2px 0 0;color:var(--dim)">' + works.length + ' titles interpreted</p></div></div>' +
    R.cardGrid(works, "No titles uploaded yet for this dubber.");
  return R.page(R.toTitleCase(match.name) + " — Abasobanuzi | Camaflix Films", "Movies and series interpreted by " + R.toTitleCase(match.name) + " on Camaflix Films.", body, {});
}

/* ---------- Static pages ---------- */
function staticPage(title, heading, paragraphs) {
  const body = R.breadcrumb([{ label: "Home", href: "/" }, { label: heading }]) +
    '<div class="prose"><h1>' + R.esc(heading) + "</h1>" + paragraphs.map(function (p) { return "<p>" + p + "</p>"; }).join("") + "</div>";
  return R.page(title + " | Camaflix Films", "Camaflix Films — " + heading, body, { cache: "public, s-maxage=3600, stale-while-revalidate=86400" });
}

/* ---------- Sitemap ---------- */
async function pageSitemap() {
  const urls = ["", "/movies", "/series", "/abasobanuzi", "/about", "/privacy", "/terms"];
  let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">\n';
  for (const u of urls) xml += "<url><loc>" + SITE + u + "</loc></url>\n";
  for (let off = 0; off < 4000; off += 1000) {
    const rows = await db.rest("movies", { select: "id,title,desc,img,created_at,type", order: "created_at.desc", limit: "1000", offset: String(off) });
    if (!rows || !rows.length) break;
    for (const m of rows) {
      const loc = SITE + R.watchHref(m);
      xml += "<url><loc>" + loc + "</loc>" +
        (m.created_at ? "<lastmod>" + new Date(m.created_at).toISOString() + "</lastmod>" : "") +
        (m.img ? '<video:video><video:thumbnail_loc>' + R.esc(R.posterFor(m.img, 400)) + "</video:thumbnail_loc><video:title>" + R.esc(m.title) + "</video:title>" +
          "<video:description>" + R.esc(String(m.desc || "Watch " + m.title + " in Kinyarwanda on Camaflix").slice(0, 200)) + '</video:description><video:family_friendly>yes</video:family_friendly><video:live>no</video:live></video:video>' : "") +
        "</url>\n";
    }
  }
  return { xml: xml + "</urlset>" };
}

/* ---------- Dispatch ---------- */
async function renderPage(pathname, q, segs) {
  if (pathname === "/") return pageHome();
  if (pathname === "/movies" || pathname === "/series") return pageCatalog(pathname, q);
  if (pathname === "/search") return pageCatalog("/search", q);
  if (segs[0] === "watch") return pageWatch(segs);
  if (pathname === "/abasobanuzi") return pageAbasobanuzi();
  if (segs[0] === "umusobanuzi" && segs[1]) return pageDubber(segs[1]);
  if (pathname === "/about") return staticPage("About Us", "About Us", ["<b>Camaflix Films</b> streams movies and series interpreted in Kinyarwanda (agasobanuye) for Rwandan audiences.", "We add new titles daily, each with its correct dubber, year, genre and country, so you always find what you are looking for."]);
  if (pathname === "/privacy") return staticPage("Privacy Policy", "Privacy Policy", ["Camaflix does not require an account and does not sell personal data.", "We use standard, privacy-respecting analytics and store only what is technically required to serve the site (e.g. security headers and anonymous usage counts).", "Third-party video hosts used inside our player are governed by their own privacy policies."]);
  if (pathname === "/terms") return staticPage("Terms of Use", "Terms of Use", ["Camaflix indexes and streams video content made available by third-party hosts for personal, non-commercial viewing.", "Content availability depends on those hosts; Camaflix does not host most media files.", "Rights holders may request removal of specific links via our contact channels."]);
  return notFound(null, "Page not found", "The new Camaflix is live, but this page doesn't exist. Browse the catalog instead.");
}

async function dispatch(request) {
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const segs = pathname.split("/").filter(Boolean);
  const q = {};
  url.searchParams.forEach(function (v, k) { q[k] = v; });

  /* APIs (kept from the reset build) */
  if (segs[0] === "api") {
    let handler = null, patch = null;
    if (segs[1] === "admin") handler = admin;
    else if (segs[1] === "refresh-posters") { handler = admin; patch = { action: "refresh_posters" }; }
    else if (segs[1] === "chat") handler = chat;
    if (handler) return runApi(request, handler, patch);
    const out = makeRes();
    return outHtml(out, notFound(out.res));
  }

  if (pathname === "/boot-catalog") {
    const out = makeRes();
    try {
      const rows = await db.latest(1000);
      R.jsonRes(out.res, rows, "public, s-maxage=60, stale-while-revalidate=600");
    } catch (e) {
      out.res.statusCode = 500;
      out.res.setHeader("Content-Type", "application/json");
      out.res.end("[]");
    }
    return new Response(Buffer.concat(out.chunks), { status: out.code(), headers: out.headers });
  }

  if (pathname === "/sitemap.xml") {
    try {
      const s = await pageSitemap();
      return new Response(s.xml, { status: 200, headers: { "content-type": "application/xml; charset=utf-8", "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } });
    } catch (e) {
      return new Response("sitemap error", { status: 500 });
    }
  }

  const out = makeRes();
  try {
    const built = await renderPage(pathname, q, segs);
    if (built && built.redirect) {
      return new Response(null, { status: 301, headers: { Location: built.redirect, "Cache-Control": "public, s-maxage=86400" } });
    }
    return outHtml(out, built);
  } catch (e) {
    if (!out.res.headersSent) {
      out.res.statusCode = 500;
      out.res.setHeader("Content-Type", "text/html; charset=utf-8");
      out.res.end("<h1>Server error</h1><p><a href='/'>Back to Camaflix</a></p>");
    }
    return new Response(Buffer.concat(out.chunks), { status: out.code(), headers: out.headers });
  }
}

async function runApi(request, handler, patch) {
  let bodyText = null;
  if (request.method !== "GET" && request.method !== "HEAD") {
    try { bodyText = await request.text(); } catch (e) { bodyText = null; }
  }
  const req = nodeReq(request, patch, bodyText);
  const out = makeRes();
  try {
    await handler(req, out.res);
  } catch (e) {
    if (!out.res.headersSent) {
      out.res.statusCode = 500;
      out.res.setHeader("Content-Type", "text/plain; charset=utf-8");
      out.res.end("Server error");
    }
  }
  if (!out.headers.has("content-type") && out.chunks.length) {
    out.headers.set("content-type", "text/html; charset=utf-8");
  }
  return new Response(Buffer.concat(out.chunks), { status: out.code(), headers: out.headers });
}


module.exports = { dispatch };

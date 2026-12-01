const { slugify } = require("../../lib/slug");

const SUPABASE_URL = "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_KEY = "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";
const CANONICAL_HOST = "https://camaflixfilms.vercel.app";
const SITE = CANONICAL_HOST;
const DUBBERS_Q = "/rest/v1/dubbers?select=name,img,bio,base_name&order=id.asc&limit=1000";
const MOVIES_Q = "/rest/v1/movies?select=title,img,\"desc\",dubber,year,type,created_at,coming_soon&order=created_at.desc&limit=1000";

function originFor(req) {
  const host = req.headers && (req.headers["x-forwarded-host"] || req.headers.host);
  return CANONICAL_HOST;
}

const BOT_RE = /(bot|crawl|slurp|spider|facebookexternalhit|embedly|lighthouse|headless|preview|whatsapp|twitterbot|slackbot|discordapp|google|bing|yandex|duckduck|baidu)/;

function esc(s) {
  return String(s == null ? "" : s)
    .split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;")
    .split('"').join("&quot;").split("'").join("&#39;");
}

function normName(n) {
  return String(n || "").trim().toLowerCase();
}

function dubberMatches(row, name, baseName) {
  const n = normName(name);
  if (!n) return false;
  if (normName(row && row.name) === n) return true;
  if (baseName && normName(row && row.base_name) === n) return true;
  return false;
}

function profilePage(dub, name, works, req, reqSlug) {
  const SITE = originFor(req);
  const url = SITE + "/dubber/" + reqSlug;
  const appHash = SITE + "/#dubber-" + reqSlug;
  const img = (dub && dub.img) || SITE + "/icon-512.png";
  const bio = String((dub && dub.bio) || "").trim() ||
    name + " ni umusobanuzi w'amafilime mu Kinyarwanda kuri Camaflix Films. Reba filime ze zose zidasobanuwe ukoresheje Kinyarwanda.";
  const desc = bio.slice(0, 300);
  const published = works.map(m => ({
    "@type": "ListItem",
    position: works.indexOf(m) + 1,
    url: SITE + "/m/" + slugify(m.title),
    name: m.title + (m.year ? " (" + m.year + ")" : "")
  })).slice(0, 500);

  const person = {
    "@type": "Person",
    name: name,
    jobTitle: "Umusobanuzi w'amafilime (Kinyarwanda voice-over interpreter)",
    image: img,
    description: bio,
    url: url
  };
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      dateModified: new Date().toISOString(),
      mainEntity: person
    },
    {
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: "Filime zasobanuwe na " + name,
      numberOfItems: works.length,
      itemListElement: published
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
        { "@type": "ListItem", position: 2, name: "Abasobanuzi", item: SITE + "/interpreters" },
        { "@type": "ListItem", position: 3, name: name, item: url }
      ]
    }
  ];
  const ldHtml = ld.map(o =>
    '<script type="application/ld+json">' + JSON.stringify(o).split("<").join("\\u003c") + "</script>"
  ).join("\n");

  const cards = works.slice(0, 200).map(m => {
    const ms = slugify(m.title);
    if (!ms) return "";
    const poster = m.img ? esc(m.img) : esc(SITE + "/icon-512.png");
    const soon = !!(m.comingSoon || m.coming_soon);
    return '<a class="mcard" href="/m/' + esc(ms) + '">' +
      '<img src="' + poster + '" alt="' + esc(m.title) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'">' +
      "<h3>" + esc(m.title) + (m.year ? " (" + esc(m.year) + ")" : "") + (soon ? " &#9203;" : "") + "</h3>" +
      '<span class="dub">&#127908; ' + esc(name) + "</span></a>";
  }).filter(Boolean).join("\n");

  return '<!DOCTYPE html>\n<html lang="rw">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    "<title>" + esc(name) + " | Umusobanuzi w'Amafilime mu Kinyarwanda | Camaflix Films</title>\n" +
    '<meta name="description" content="' + esc(desc) + '">\n' +
    '<meta name="robots" content="index, follow">\n' +
    '<link rel="canonical" href="' + esc(url) + '">\n' +
    '<link rel="icon" href="/icon-512.png">\n' +
    '<meta property="og:type" content="profile">\n' +
    '<meta property="og:title" content="' + esc(name) + " | Umusobanuzi w'Amafilime mu Kinyarwanda\">\n" +
    '<meta property="og:description" content="' + esc(desc) + '">\n' +
    '<meta property="og:image" content="' + esc(img) + '">\n' +
    '<meta property="og:url" content="' + esc(url) + '">\n' +
    '<meta name="twitter:card" content="summary">\n' +
    '<meta name="twitter:title" content="' + esc(name) + '">\n' +
    '<meta name="twitter:image" content="' + esc(img) + '">\n' +
    ldHtml + "\n" +
    "<style>" +
    "body{background:#0a0a0a;color:#fff;font-family:system-ui,Arial,sans-serif;margin:0;padding:0 16px 40px}" +
    "header{padding:18px 0 4px}header a.brand{color:#FACC15;font-size:22px;font-weight:900;text-decoration:none}" +
    ".topnav{display:flex;flex-wrap:wrap;gap:14px;padding:8px 0 14px;border-bottom:1px solid #222}" +
    ".topnav a{color:#eee;text-decoration:none;font-weight:700;font-size:14px}" +
    ".profile{display:flex;gap:20px;align-items:center;flex-wrap:wrap;padding:20px 0}" +
    ".profile img{width:120px;height:120px;border-radius:50%;object-fit:cover;border:3px solid #FACC15;background:#1c1c1c}" +
    "h1{font-size:26px;margin:6px 0}h2{font-size:18px;margin:22px 0 8px;color:#FACC15}" +
    "p{color:#bbb;line-height:1.6;max-width:760px}" +
    ".verified{color:#FACC15;font-weight:800;font-size:13px}" +
    "a.btn{display:inline-block;background:#FACC15;color:#000;font-weight:900;padding:12px 20px;border-radius:12px;text-decoration:none;margin:14px 0}" +
    ".grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:16px;margin-top:16px}" +
    ".mcard{color:#fff;text-decoration:none;background:#141414;border-radius:12px;overflow:hidden;display:block}" +
    ".mcard img{width:100%;aspect-ratio:2/3;object-fit:cover;display:block;background:#1c1c1c}" +
    ".mcard h3{font-size:14px;margin:8px 10px 2px}" +
    ".mcard .dub{display:block;color:#FACC15;font-size:12px;font-weight:800;margin:0 10px 10px}" +
    "footer{border-top:1px solid #222;margin-top:30px;padding-top:14px;color:#777;font-size:13px}" +
    "footer a{color:#FACC15;text-decoration:none;margin:0 6px}" +
    "</style>\n" +
    "</head>\n<body>\n" +
    '<header><a class="brand" href="/">&#127916; Camaflix Films</a>' +
    '<nav class="topnav"><a href="/">Home</a><a href="/movies">Filime</a><a href="/series">Series</a><a href="/interpreters">Abasobanuzi</a><a href="/vip">VIP</a></nav></header>\n' +
    '<div class="profile">' +
    '<img src="' + esc(img) + '" alt="' + esc(name) + '" referrerpolicy="no-referrer" onerror="this.src=\'/icon-512.png\'">' +
    "<div><div class=\"verified\">&#128293; VERIFIED INTERPRETER \u2714</div>" +
    "<h1>" + esc(name) + "</h1>" +
    "<p><b>" + works.length + "</b> filime zasobanuwe mu Kinyarwanda</p>" +
    "<p>" + esc(bio.slice(0, 400)) + "</p>" +
    '<a class="btn" href="' + esc(appHash) + '">\u25b6 REBA NONAHA kuri Camaflix app</a>' +
    "</div></div>\n" +
    "<h2>Filime ze zose</h2>\n" +
    '<div class="grid">' + cards + "</div>\n" +
    "<footer>" +
    '<p><a href="/interpreters">Abasobanuzi bose</a> &middot; <a href="/movies">Filime</a> &middot; <a href="/series">Series</a> &middot; <a href="/">Home</a></p>' +
    "<p>&copy; 2026 Camaflix Films</p>" +
    "</footer>\n" +
    "</body>\n</html>";
}

module.exports = async (req, res) => {
  const reqSlug = String((req.query && req.query.slug) || "").toLowerCase().replace(/^-+|-+$/g, "");
  const ua = String(req.headers["user-agent"] || "").toLowerCase();
  const isBot = BOT_RE.test(ua);
  res.setHeader("Vary", "User-Agent");
  const SITE = originFor(req);

  if (!reqSlug) { res.statusCode = 302; res.setHeader("Location", SITE + "/interpreters"); return res.end(); }

  try {
    const [rd, rm] = await Promise.all([
      fetch(SUPABASE_URL + DUBBERS_Q, { headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY } }),
      fetch(SUPABASE_URL + MOVIES_Q, { headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + SUPABASE_KEY } })
    ]);
    const dubRows = rd.ok ? await rd.json() : [];
    const movies = rm.ok ? await rm.json() : [];

    const dub = dubRows.find(d => slugify(d.name) === reqSlug || (d.base_name && slugify(d.base_name) === reqSlug));
    const name = (dub && dub.name) ||
      (movies.find(m => slugify(m.dubber) === reqSlug) || {}).dubber || "";

    if (!name) { res.statusCode = 302; res.setHeader("Location", SITE + "/interpreters"); return res.end(); }

    const baseName = dub && dub.base_name;
    const works = movies.filter(m => dubberMatches(dub, m.dubber, name) ||
      normName(m.dubber) === normName(name) ||
      (baseName && normName(m.dubber) === normName(baseName)));

    if (!isBot) {
      res.statusCode = 302;
      res.setHeader("Location", SITE + "/#dubber-" + reqSlug);
      return res.end();
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=600");
    res.setHeader("X-Robots-Tag", "index, follow, max-image-preview:large");
    res.end(profilePage(dub, name, works, req, reqSlug));
  } catch (e) {
    res.statusCode = 302;
    res.setHeader("Location", SITE + "/interpreters");
    res.end();
  }
};

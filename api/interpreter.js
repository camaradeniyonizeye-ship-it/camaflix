const { SITE, esc, slugify, posterFor, dubberImgFor, renderPage, sendNotFound, fetchCatalogRows, findDubberRow } = require("../lib/layout");

function dubberSlugOf(name) {
  return String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function sameDubber(a, b) {
  return String(a || "").replace(/\s+/g, "").toLowerCase() === String(b || "").replace(/\s+/g, "").toLowerCase();
}

function watchCard(m) {
  const slug = slugify(m.title);
  const poster = posterFor(m.img, 400);
  const year = m.year || "";
  const country = m.country || "Rwanda";
  const genre = m.genre || "";
  const isTv = m.type === "series" || (Array.isArray(m.episodes) && m.episodes.length > 0);
  const tag = isTv
    ? '<span class="series-tag">' + (Array.isArray(m.episodes) && m.episodes.length ? m.episodes.length + (m.episodes.length === 1 ? " Episode" : " Episodes") : "SERIES") + "</span>"
    : "";
  return `<a class="card" href="/watch/${esc(slug)}">
    ${tag}
    <span class="rating-badge">\u2B50 ${esc(m.rating || "New")}</span>
    <span class="card-poster"><img src="${esc(poster)}" alt="${esc(m.title)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'"></span>
    <h3>${esc(m.title)}</h3>
    <p>${esc(year)} \u2022 ${esc(country)}${genre ? " \u2022 " + esc(genre) : ""}</p>
  </a>`;
}

module.exports = async (req, res) => {
  const q = req.query || {};
  const url = String(req.url || "").split("?")[0];
  const seg = url.split("/").filter(Boolean);
  const pathSlug = String(seg[1] || "").toLowerCase().replace(/^-+|-+$/g, "");
  const slug = String(q.slug || "").toLowerCase().replace(/^-+|-+$/g, "") || pathSlug;

  if (!slug) return sendNotFound(res, "No interpreter was requested. Open the Interpreters page to browse all voice artists.");

  const rows = await fetchCatalogRows();
  if (!rows.length) return sendNotFound(res, "The catalog is temporarily unavailable. Please try again in a minute.");

  const names = [];
  rows.forEach(function (r) {
    const d = (r.dubber || "").trim();
    if (d && !names.some(function (n) { return sameDubber(n, d); })) names.push(d);
  });
  const name = names.find(function (n) { return dubberSlugOf(n) === slug; }) || null;

  const works = name
    ? rows.filter(function (r) { return sameDubber(r.dubber, name); })
    : rows.filter(function (r) { return parseInt(r.id, 10) === parseInt(slug, 10) && (r.dubber || "").trim(); });

  if (!name || !works.length) {
    return sendNotFound(res, "This interpreter profile is not available. Open the Interpreters page to browse all voice artists.");
  }

  const dubberRow = await findDubberRow(name);
  const photo = dubberImgFor(dubberRow, 400);
  const poster = photo;
  const photoLarge = dubberImgFor(dubberRow, 600);

  const dubberSlug = dubberSlugOf(name);
  const profileUrl = SITE + "/umusobanuzi/" + dubberSlug;
  const moviesCount = works.filter(function (w) { return w.type !== "series"; }).length;
  const seriesCount = works.length - moviesCount;
  const bio = (dubberRow && dubberRow.bio && String(dubberRow.bio).trim()) ||
    (name + " interprets movies and series into Kinyarwanda on Camaflix Films. Browse all " + works.length +
    " titles interpreted by " + name + " and watch or download them for free.");
  const pageTitle = name + " | Movies & Series | Camaflix Films";
  const metaDesc = "All movies and series interpreted in Kinyarwanda by " + name + " on Camaflix Films \u2014 " +
    moviesCount + " movies and " + seriesCount + " series. Stream or download free.";
  const ld = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: name,
    url: profileUrl,
    jobTitle: "Film Interpreter",
    image: photoLarge,
    worksFor: { "@type": "Organization", name: "Camaflix Films", url: SITE + "/" }
  };
  const headExtra = 'const ldHtmlBreadcrumb = '<script type="application/ld+json">' + JSON.stringify(interpBreadcrumb).split("<").join("\\u003c") + '</script>';
  <script type="application/ld+json">' + JSON.stringify(ld).split("<").join("\\u003c") + "</script>\n" +
    '<meta name="keywords" content="' + esc([name + " abasobanuzi", name + " umusobanuzi", name + " photo", "abasobanuzi", "umusobanuzi", "agasobanuye", "camaflix films"].join(", ")) + '">\n';

  const interpBreadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
      { "@type": "ListItem", position: 2, name: "Interpreters", item: SITE + "/abasobanuzi" },
      { "@type": "ListItem", position: 3, name: name, item: SITE + "/umusobanuzi/" + slug }
    ]
  };
  const body = `<div id="dubberProfile" class="page active">
  <div class="breadcrumb"><a href="/">Home</a> \u203A <a href="/abasobanuzi">Interpreters</a> \u203A <b style="color:#fff">${esc(name)}</b></div>

  <div class="dub-profile-head" style="text-align:center;padding:30px 20px 10px">
    <img src="${esc(poster)}" alt="${esc(name)}" style="width:110px;height:110px;border-radius:50%;object-fit:cover;border:3px solid #ff2d2d" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'">
    <h1 style="font-size:34px;margin:14px 0 6px">${esc(name)} \u2714</h1>
    <p style="color:#999;font-size:14px;max-width:560px;margin:0 auto">${esc(bio)}</p>
    <p style="margin-top:10px"><span style="display:inline-block;background:#1c1c1c;border:1px solid #333;border-radius:20px;padding:6px 14px;color:#fff;font-size:12px;font-weight:700">${moviesCount} Movies</span>
    <span style="display:inline-block;background:#1c1c1c;border:1px solid #333;border-radius:20px;padding:6px 14px;color:#fff;font-size:12px;font-weight:700">${seriesCount} Series</span></p>
  </div>

  <div class="section"><h2>Titles by ${esc(name)}</h2></div>
  <div class="grid">${works.map(watchCard).join("")}</div>
</div>`;

  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "s-maxage=60, stale-while-revalidate=600");
  res.setHeader("X-Robots-Tag", "index, follow, max-image-preview:large");
  res.end(renderPage({
    title: pageTitle,
    description: metaDesc,
    url: profileUrl,
    ogImage: photoLarge,
    ogType: "profile",
    active: "dubbers",
    headExtra: headExtra,
    body: body
  }));
};

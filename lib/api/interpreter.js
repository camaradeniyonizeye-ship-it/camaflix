const { SITE, esc, slugify, toTitleCase, posterFor, dubberImgFor, dubAvatarFor, renderPage, sendNotFound, fetchCatalogRows, findDubberRow, countPillFor, timeAgoFor, adultTagFor, verifiedBadgeFor, breadcrumbTrail, canonicalDubberName } = require("../layout");
const { genreTagFor } = require("../cards");

function dubberSlugOf(name) {
  return canonicalDubberName(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function sameDubber(a, b) {
  return canonicalDubberName(a).toLowerCase().replace(/\s+/g, "") === canonicalDubberName(b).toLowerCase().replace(/\s+/g, "");
}

function watchCard(m) {
  const slug = slugify(m.title);
  const poster = posterFor(m.img, 400);
  const year = m.year || "";
  const country = m.country || "";
  const genre = m.genre || "";
  const time = timeAgoFor(m);
  const g = String(genre || "").trim();
  const metaHtml = [String(year || "").trim(), String(country || "").trim()].filter(Boolean).map(x => esc(x)).join(" \u2022 ");
  return `<a class="card" href="/watch/${esc(slug)}">
    <span class="card-poster">${genreTagFor(m)}<img src="${esc(poster)}" alt="${esc(toTitleCase(m.title))}${m.dubber ? " - " + esc(toTitleCase(m.dubber)) : ""} poster" width="500" height="750" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'">${countPillFor(m)}</span>
    <h3>${esc(toTitleCase(m.title))}${String(m.genre || "").toLowerCase() === "erotic" ? adultTagFor() : ""}</h3>
    <p>${metaHtml}${g ? (metaHtml ? " \u2022 " : "") + '<span class="meta-genre">' + esc(g) + "</span>" : ""}</p>
    ${time ? '<p class="card-sub">' + esc(time) + "</p>" : ""}
  </a>`;
}

module.exports = async (req, res) => {
  if (require("../shield").blocked(req)) { res.statusCode = 403; res.setHeader("Content-Type", "text/plain; charset=utf-8"); res.end("Forbidden"); return; }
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
    const d = canonicalDubberName((r.dubber || "").trim());
    if (d && d.toLowerCase() !== "unknown" && !names.some(function (n) { return sameDubber(n, d); })) names.push(d);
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

  const nameDisplay = toTitleCase(canonicalDubberName(name));
  const hasPhoto = !!photo && photo.indexOf("icon-192") === -1 && photo.indexOf("icon-512") === -1;
  const avatarHtml = hasPhoto
    ? `<img src="${esc(poster)}" alt="${esc(nameDisplay)}" data-full="${esc(photoLarge)}" onclick="cfExpandAvatar(this)" style="width:110px;height:110px;border-radius:50%;object-fit:cover;border:3px solid #ff2d2d;cursor:zoom-in" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'">`
    : dubAvatarFor(nameDisplay, "", "dub-avatar-lg");

  const dubberSlug = dubberSlugOf(name);
  const profileUrl = SITE + "/umusobanuzi/" + dubberSlug;

  /* Load More pagination: page 1 SSRs the first 24 titles and mounts the
     CatalogGridLoadMore React island (data-interpreter feeds the /api/catalog
     filter); deep links to ?page=N slice server-side with a noscript next
     link so crawlers can still follow the chain. */
  const LM_PAGE_SIZE = 24;
  const pageNo = Math.max(1, parseInt((req.query && req.query.page), 10) || 1);
  const shownWorks = works.slice((pageNo - 1) * LM_PAGE_SIZE, pageNo * LM_PAGE_SIZE);
  const hasNext = pageNo * LM_PAGE_SIZE < works.length;
  const pageHref = (n) => "/umusobanuzi/" + encodeURIComponent(dubberSlug) + "?page=" + n;
  let loadMoreHtml = "";
  if (pageNo === 1 && works.length > shownWorks.length) {
    loadMoreHtml = '<div id="catalogLoadMore" data-total="' + works.length + '" data-initial="' + shownWorks.length + '" data-interpreter="' + esc(name) + '">' +
      '<noscript><div class="filters" style="justify-content:center;padding:22px 0 8px"><a class="filters-btn load-more" href="' + pageHref(2) + '">Next Page \u2192</a></div></noscript></div>';
  } else if (pageNo > 1 && hasNext) {
    loadMoreHtml = '<noscript><div class="filters" style="justify-content:center;padding:22px 0 8px"><a class="filters-btn load-more" href="' + pageHref(pageNo + 1) + '">Next Page \u2192</a></div></noscript>';
  }

  const moviesCount = works.filter(function (w) { return w.type !== "series"; }).length;
  const seriesCount = works.length - moviesCount;
  const bio = (dubberRow && dubberRow.bio && String(dubberRow.bio).trim()) ||
    (nameDisplay + " interprets movies and series into Kinyarwanda on Camaflix Films. Browse all " + works.length +
    " titles interpreted by " + nameDisplay + " and watch or download them for free.");
  /* Title + H1 target the real Google queries: "Rocky Kimomo movies",
     "Filime za Junior Giti", "[interpreter] agasobanuye". */
  const pageTitle = nameDisplay + " | Agasobanuye Movies & Series | Camaflix Films";
  const metaDesc = "All movies and series interpreted in Kinyarwanda by " + nameDisplay + " on Camaflix Films \u2014 " +
    moviesCount + " movies and " + seriesCount + " series. Stream or download free.";
  const ld = {
    "@context": "https://schema.org",
    "@type": "Person",
    name: nameDisplay,
    url: profileUrl,
    image: photoLarge,
    jobTitle: "Film Interpreter (Umusobanuzi)",
    knowsLanguage: ["rw", "en"],
    worksFor: { "@type": "Organization", name: "Camaflix Films", url: SITE + "/" }
  };
  const interpBreadcrumb = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: SITE + "/" },
      { "@type": "ListItem", position: 2, name: "Interpreters", item: SITE + "/abasobanuzi" },
      { "@type": "ListItem", position: 3, name: nameDisplay, item: SITE + "/umusobanuzi/" + slug }
    ]
  };
  const headExtra =
    '<meta name="keywords" content="' + esc([nameDisplay + " abasobanuzi", nameDisplay + " umusobanuzi", nameDisplay + " photo", "abasobanuzi", "umusobanuzi", "agasobanuye", "camaflix films"].join(", ")) + '">\n';


  const body = `<div id="dubberProfile" class="page active">
  ${breadcrumbTrail([{ label: "Home", href: "/" }, { label: "Interpreters", href: "/abasobanuzi" }, { label: nameDisplay }])}

  <div class="dub-profile-head" style="text-align:center;padding:30px 20px 10px">
    ${avatarHtml}
    <h1 style="font-size:34px;margin:14px 0 6px">Filime za ${esc(nameDisplay)} Agasobanuye${verifiedBadgeFor()}</h1>
    <p style="color:#999;font-size:14px;max-width:560px;margin:0 auto">${esc(bio)}</p>
    <p style="margin-top:10px"><span style="display:inline-block;background:#1c1c1c;border:1px solid #333;border-radius:20px;padding:6px 14px;color:#fff;font-size:12px;font-weight:700">${moviesCount} Movies</span>
    <span style="display:inline-block;background:#1c1c1c;border:1px solid #333;border-radius:20px;padding:6px 14px;color:#fff;font-size:12px;font-weight:700">${seriesCount} Series</span></p>
  </div>

  <div id="homeAds"></div>

  <div class="section"><h2>All titles by ${esc(nameDisplay)} (${works.length})</h2></div>
  <div class="grid" id="catalogGrid">${shownWorks.map(watchCard).join("")}</div>
  ${loadMoreHtml}
</div>
<div id="cfAvatarLightbox" onclick="this.style.display='none'" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.92);z-index:10001;align-items:center;justify-content:center;cursor:zoom-out;padding:16px">
  <img id="cfAvatarLarge" src="" alt="${esc(nameDisplay)} photo" style="max-width:92vw;max-height:92vh;object-fit:contain;border:3px solid #ff2d2d;border-radius:12px" referrerpolicy="no-referrer">
</div>
<script>
function cfExpandAvatar(el){
  var lb=document.getElementById("cfAvatarLightbox"),img=document.getElementById("cfAvatarLarge");
  if(!lb||!img||!el)return;
  img.src=el.getAttribute("data-full")||el.src;
  lb.style.display="flex";
}
document.addEventListener("keydown",function(e){
  if(e.key==="Escape"){var lb=document.getElementById("cfAvatarLightbox");if(lb)lb.style.display="none";}
});
</script>`;

  res.statusCode = 200;
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=600");
  res.setHeader("X-Robots-Tag", "index, follow, max-image-preview:large");
  res.end(renderPage({
    title: pageTitle,
    description: metaDesc,
    url: profileUrl,
    ogImage: photoLarge,
    ogType: "profile",
    active: "dubbers",
    jsonLd: [ld, interpBreadcrumb],
    headExtra: headExtra,
    body: body,
    bgImage: works.length && works[0].img ? posterFor(works[0].img, 400) : ""
  }));
};

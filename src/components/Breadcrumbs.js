/* Reusable clean breadcrumbs: a React component for direct mounting plus
   string helpers used by the doc-string page builders (the site renders
   full documents through src/app/doc-page.js, so breadcrumbs that must sit
   at the top of a page are injected into the document string). */

const CHEV_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0"><path d="m9 6 6 6-6 6"/></svg>';

const SITE = (String(process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "")) || "https://camaflixfilms.camaradeniyonizeye.workers.dev";

export function breadcrumbJsonLd(items) {
  const list = (items || []).map(function (it, i) {
    const entry = { "@type": "ListItem", position: i + 1, name: it.label };
    if (it.href) entry.item = SITE + it.href;
    return entry;
  });
  return { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: list };
}

export function breadcrumbHtml(items) {
  const esc = (s) => String(s == null ? "" : s)
    .split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;").split('"').join("&quot;");
  const parts = (items || []).map(function (it, i) {
    const sep = i ? '<span class="crumb-sep" aria-hidden="true">' + CHEV_SVG + "</span>" : "";
    if (it.href) return sep + '<a href="' + esc(it.href) + '">' + esc(it.label) + "</a>";
    return sep + '<span class="crumb-here" aria-current="page">' + esc(it.label) + "</span>";
  }).join("");
  const ld = '<script type="application/ld+json">' + JSON.stringify(breadcrumbJsonLd(items)).split("<").join("\\u003c") + "</script>";
  return '<nav class="breadcrumb" aria-label="Breadcrumb" style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:13px;color:#9ca3af;margin:10px 0 14px;width:100%;max-width:100%;padding:0 0 12px">' + parts + "</nav>" + ld;
}

/* Insert the breadcrumb right after the page shell's content container so it
   renders below the header and above the page heading. */
export function injectBreadcrumbs(doc, items) {
  if (!doc || !items || !items.length) return doc;
  const html = breadcrumbHtml(items);
  const marker = '<div class="page-content">';
  const at = doc.indexOf(marker);
  if (at === -1) return doc;
  return doc.slice(0, at + marker.length) + "\n" + html + "\n" + doc.slice(at + marker.length);
}

export default function Breadcrumbs({ items }) {
  const list = items || [];
  return (
    <>
      <nav aria-label="Breadcrumb" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, fontSize: 13, color: "#9ca3af", margin: "10px 0 14px", width: "100%", maxWidth: "100%" }}>
        {list.map(function (it, i) {
          return (
            <span key={i} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              {i > 0 ? <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: CHEV_SVG }} /> : null}
              {it.href
                ? <a href={it.href} style={{ color: "inherit", textDecoration: "none" }}>{it.label}</a>
                : <span aria-current="page">{it.label}</span>}
            </span>
          );
        })}
      </nav>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd(list)).split("<").join("\\u003c") }} />
    </>
  );
}

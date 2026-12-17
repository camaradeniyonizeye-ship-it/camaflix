/* Parses a full HTML document produced by lib/layout renderPage (or the
   standalone public pages) into the pieces a Next.js App Router page.js
   needs: head metadata, JSON-LD, head <style> blocks and the body markup
   with its executable <script> tags pulled out.

   Why: App Router pages render inside the root layout's <html>/<body>, so a
   page cannot emit a second full document. Instead each page builds the SAME
   html string as before via the existing builders, parses it here, and hands
   it to src/app/doc-page.js, which re-renders the head tags (React 19 hoists
   them into <head>) and the body markup (dangerouslySetInnerHTML) so the
   served page keeps the exact same design, markup and scripts. */

function unescape(s) {
  return String(s == null ? "" : s)
    .split("&#39;").join("'")
    .split("&quot;").join('"')
    .split("&lt;").join("<")
    .split("&gt;").join(">")
    .split("&nbsp;").join(" ")
    .split("&amp;").join("&");
}

/* Parses an attribute string like ' name="x" crossorigin' into a JSX props
   object. Unknown lowercase attributes pass through to the DOM untouched. */
function parseAttrs(str) {
  const props = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:="([^"]*)")?/g;
  let m;
  while ((m = re.exec(str))) {
    const k = m[1];
    const v = m[2] != null ? m[2] : "";
    if (k === "crossorigin") props.crossOrigin = v || "";
    else if (k === "class") props.className = unescape(v);
    else props[k] = unescape(v);
  }
  return props;
}

function matchAll(html, re) {
  const out = [];
  let m;
  re.lastIndex = 0;
  while ((m = re.exec(html))) out.push(m);
  return out;
}

/* Executable scripts only: JSON-LD and other typed scripts stay where they
   are (they are inert data blocks the browser must not run). */
function isExecutableScript(attrs) {
  const t = /type\s*=\s*"([^"]*)"/.exec(attrs);
  return !t || t[1] === "text/javascript" || t[1] === "module";
}

function extractScripts(html) {
  const scripts = [];
  const re = /<script([^>]*)>([\s\S]*?)<\/script>|<script([^>]*)><\/script>/g;
  const body = html.replace(re, function (whole, attrs1, inner, attrs2) {
    const attrs = attrs1 != null ? attrs1 : attrs2 || "";
    if (!isExecutableScript(attrs)) return whole;
    const p = parseAttrs(attrs);
    if (p.src) {
      scripts.push({ src: p.src, defer: p.defer != null, async: p.async != null });
    } else {
      scripts.push({ inline: inner });
    }
    return "";
  });
  return { body: body, scripts: scripts };
}

function parseDoc(html) {
  const doc = String(html || "");
  const headMatch = /<head>([\s\S]*?)<\/head>/.exec(doc);
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/.exec(doc);
  const head = headMatch ? headMatch[1] : "";
  const bodyRaw = bodyMatch ? bodyMatch[1] : doc;

  const titleMatch = /<title>([\s\S]*?)<\/title>/.exec(head);

  const metas = [];
  matchAll(head, /<meta\s+([^>]*?)\/?>/g).forEach(function (m) {
    const attrs = m[1] || "";
    if (/(^|\s)charset(\s*=|\s|$)/i.test(attrs)) return;
    if (/name\s*=\s*"viewport"/i.test(attrs)) return;
    const p = parseAttrs(attrs);
    if (p.name || p.property) metas.push(p);
  });

  const links = [];
  matchAll(head, /<link\s+([^>]*?)\/?>/g).forEach(function (m) {
    const p = parseAttrs(m[1] || "");
    if (p.rel) links.push(p);
  });

  const headStyles = matchAll(head, /<style[^>]*>([\s\S]*?)<\/style>/g).map(function (m) { return m[1]; });

  const jsonLd = [];
  matchAll(doc, /<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/g).forEach(function (m) {
    try { jsonLd.push(JSON.parse(m[1])); } catch (e) { jsonLd.push(m[1]); }
  });

  /* Head scripts MUST be extracted too: lib/api/watch.js injects
     window.__WATCH_ROW and window.CF_DL_WORKER into <head> (layout headExtra)
     — the SPA player hydrates from that row the instant a watch page opens.
     Dropping them left every watch page waiting for the full catalog
     pagination before Watch/facade taps did anything. Head scripts re-emit
     before body scripts so window globals keep their original order. */
  const headExtracted = extractScripts(head);
  const bodyExtracted = extractScripts(bodyRaw);

  return {
    title: titleMatch ? unescape(titleMatch[1]) : "Camaflix Films",
    metas: metas,
    links: links,
    headStyles: headStyles,
    jsonLd: jsonLd,
    body: bodyExtracted.body,
    scripts: headExtracted.scripts.concat(bodyExtracted.scripts)
  };
}

module.exports = { parseDoc, unescape };

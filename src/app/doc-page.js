import { parseDoc } from "../../lib/doc-parse";

/* Shared App Router page renderer. Receives the FULL html document string
   built by the existing builders (lib/layout renderPage etc.), splits it via
   lib/doc-parse and renders it inside the root layout:

   - head tags (title, meta, link, style) are rendered as React 19 hoisted
     elements, so they land in <head> exactly like before;
   - JSON-LD blocks are re-emitted as inert ld+json scripts;
   - body markup is injected via dangerouslySetInnerHTML (React does not
     touch it during hydration, so the SPA client JS owns the DOM as before);
   - executable <script> tags are re-emitted after the body markup in their
     original order, because scripts injected via innerHTML would never run.

   The visual design, markup and client JS are identical to the old pages. */
export default function DocPage({ doc, stripTitle }) {
  const p = parseDoc(doc);
  return (
    <>
      {p.title && !stripTitle ? <title>{p.title}</title> : null}
      {p.metas.map(function (m, i) {
        return <meta key={"m" + i} {...m} />;
      })}
      {p.links.map(function (l, i) {
        return <link key={"l" + i} {...l} />;
      })}
      {p.headStyles.map(function (s, i) {
        return <style key={"s" + i} dangerouslySetInnerHTML={{ __html: s }} />;
      })}
      {p.jsonLd.map(function (obj, i) {
        return (
          <script
            key={"j" + i}
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: JSON.stringify(obj).split("<").join("\\u003c") }}
          />
        );
      })}
      <div className="cf-doc-root" dangerouslySetInnerHTML={{ __html: p.body }} />
      {p.scripts.map(function (s, i) {
        if (s.src) {
          const props = { key: "t" + i, src: s.src };
          if (s.defer) props.defer = true;
          if (s.async) props.async = true;
          return <script key={"t" + i} {...props} />;
        }
        return <script key={"t" + i} dangerouslySetInnerHTML={{ __html: s.inline }} />;
      })}
    </>
  );
}

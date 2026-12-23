import DocPage from "../../doc-page";
import { notFound } from "next/navigation";
const { runHandler } = require("../../../../lib/handler-adapter");
const watch = require("../../../../lib/api/watch");

export const revalidate = 3600;

/* Serves every /watch/* depth the old catch-all dispatcher handled:
   /watch/<slug> (movies), /watch/movie/<slug>, /watch/tv/<slug>/<season>/<ep>
   (series cards) and /watch/<slug>/<season>/<ep>. lib/api/watch.js parses
   the full request URL itself, looks the slug up across BOTH movies and
   series rows (no type filter) and renders the row with its episodes. */
export default async function Page({ params, searchParams }) {
  const p = await params;
  const sp = await searchParams;
  const segs = Array.isArray(p && p.slug) ? p.slug : [];
  const qs = new URLSearchParams();
  Object.keys(sp || {}).forEach(function (k) {
    const v = sp[k];
    if (typeof v === "string" && v) qs.set(k, v);
  });
  const url = "/watch" + (segs.length ? "/" + segs.join("/") : "") + (qs.toString() ? "?" + qs.toString() : "");

  const out = await runHandler(watch, { url: url });
  /* The handler answers ?vip=1 stream resolves as JSON (SPA player API) —
     pass those through untouched instead of wrapping in the page shell. */
  if ((out.headers.get("content-type") || "").indexOf("application/json") !== -1) {
    return new Response(out.text, { status: out.status, headers: { "Content-Type": "application/json; charset=utf-8" } });
  }
  if (out.status === 404) notFound();
  return <DocPage doc={out.text} />;
}

import DocPage from "../../doc-page";
import { notFound } from "next/navigation";
const { runHandler } = require("../../../../lib/handler-adapter");
const watch = require("../../../../lib/api/watch");

export const revalidate = 300;

/* /series/<slug> watch page: delegates to the SAME series watch/episode
   player handler as /watch/tv/<slug>/... by presenting the request as
   /watch/series/<slug> (lib/api/watch.js treats kind "series" exactly like
   "tv"), so /series/<slug> links can never 404. */
export default async function Page({ params, searchParams }) {
  const p = await params;
  const sp = await searchParams;
  const slug = Array.isArray(p && p.slug) ? p.slug.join("/") : String((p && p.slug) || "");
  const qs = new URLSearchParams();
  Object.keys(sp || {}).forEach(function (k) {
    const v = sp[k];
    if (typeof v === "string" && v) qs.set(k, v);
  });
  const url = "/watch/series/" + encodeURIComponent(slug) + (qs.toString() ? "?" + qs.toString() : "");

  const out = await runHandler(watch, { url: url });
  if ((out.headers.get("content-type") || "").indexOf("application/json") !== -1) {
    return new Response(out.text, { status: out.status, headers: { "Content-Type": "application/json; charset=utf-8" } });
  }
  if (out.status === 404) notFound();
  return <DocPage doc={out.text} />;
}

import { fakeReq, makeRes } from "../../../lib/handler-adapter";
const sitemap = require("../../../lib/api/sitemap");
const pageHandler = require("../../../lib/api/page/[section]");
const genreHandler = require("../../../lib/api/genre/[slug]");
const { notFoundHtml } = require("../../../lib/layout");

/* Low-priority root catch-all: only the legacy URLs that have no App Router
   page of their own ever land here (every real page wins first):

     /sitemap.xml    -> lib/api/sitemap (XML for crawlers)
     /boot-catalog   -> lib/api/page/[section] (edge-cached JSON boot rows)
     /genre/<slug>   -> lib/api/genre/[slug] (bots get HTML, humans 302 to
                        /movies?genre=<name>)

   Anything else gets the same designed 404 page the old dispatcher served. */
export const dynamic = "force-dynamic";

function pick(segs) {
  if (segs[0] === "sitemap.xml") return { handler: sitemap, patch: null };
  if (segs[0] === "boot-catalog") return { handler: pageHandler, patch: { section: "home", format: "json" } };
  if (segs[0] === "genre" && segs[1]) return { handler: genreHandler, patch: { slug: segs[1] } };
  return null;
}

async function dispatch(request) {
  const url = new URL(request.url);
  const segs = url.pathname.split("/").filter(Boolean);
  const hit = pick(segs);

  if (!hit) {
    return new Response(notFoundHtml("This page was not found. Head back to the Camaflix home page to browse the catalog."), {
      status: 404,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "s-maxage=60, stale-while-revalidate=300" }
    });
  }

  const req = fakeReq(url.pathname + url.search, hit.patch, null, Object.fromEntries(request.headers.entries()));
  req.method = request.method;
  const out = makeRes();
  try {
    await hit.handler(req, out.res);
  } catch (e) {
    if (!out.res.headersSent) {
      out.res.statusCode = 500;
      out.res.setHeader("Content-Type", "text/plain; charset=utf-8");
      out.res.end("Server error");
    }
  }
  return new Response(Buffer.concat(out.chunks), { status: out.code(), headers: out.headers });
}

export async function GET(request) { return dispatch(request); }
export async function HEAD(request) { return dispatch(request); }
export async function POST(request) { return dispatch(request); }

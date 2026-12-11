import { Readable } from "stream";
import { revalidatePath } from "next/cache";

/* Single serverless function for every /api/* endpoint. Vercel Hobby caps
   deployments at 12 serverless functions, so the legacy api/*.js handlers
   live in lib/api/ and are dispatched from here by request path:

     /api/admin, /api/admin/passkeys, /api/chat, /api/clip, /api/download,
     /api/google-index,
     /api/interpreter, /api/sitemap, /api/tmdb, /api/watch,
     /api/genre/<slug>, /api/movie/<slug>, /api/page/<section>,
     /api/catalog-batch, /api/catalog-stats, /api/trailers-fetch,
     /api/boot-catalog, /api/refresh-posters (cron),
     /api/vip/paypack-init, /api/vip/paypack-webhook,
     /api/tournament/credit (hardened Irushanwa rya Weekend referral credit)

   The public HTML URLs the old dispatcher also served (/watch/*, /genre/*,
   /about, ...) are now true App Router pages; /sitemap.xml, /boot-catalog
   and /genre/* reach this function through next.config.js rewrites. */

const admin = require("../../../../lib/api/admin");
const adminDbHygiene = require("../../../../lib/api/db-hygiene");
const adminLookupImdb = require("../../../../lib/api/lookup-imdb");
const adminPasskeys = require("../../../../lib/api/admin-passkeys");
const chat = require("../../../../lib/api/chat");
const clip = require("../../../../lib/api/clip");
const download = require("../../../../lib/api/download");
const googleIndex = require("../../../../lib/api/google-index");
const interpreter = require("../../../../lib/api/interpreter");
const sitemap = require("../../../../lib/api/sitemap");
const tmdb = require("../../../../lib/api/tmdb");
const watch = require("../../../../lib/api/watch");
const genreHandler = require("../../../../lib/api/genre/[slug]");
const movieHandler = require("../../../../lib/api/movie/[slug]");
const pageHandler = require("../../../../lib/api/page/[section]");
const catalogBatch = require("../../../../lib/api/catalog-batch");
const catalogApi = require("../../../../lib/api/catalog");
const catalogStats = require("../../../../lib/api/catalog-stats");
const trailersFetch = require("../../../../lib/api/trailers-fetch");
const paypack = require("../../../../lib/api/paypack");
const tournament = require("../../../../lib/api/tournament");
const { sendNotFound } = require("../../../../lib/layout");

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function nodeReq(request, queryPatch, bodyText) {
  const url = new URL(request.url);
  const query = {};
  url.searchParams.forEach(function (v, k) { query[k] = v; });
  Object.assign(query, queryPatch || {});

  const req = bodyText ? Readable.from([Buffer.from(bodyText)]) : Readable.from([]);
  req.rawBody = bodyText || "";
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

async function dispatch(request) {
  const url = new URL(request.url);
  const segs = url.pathname.split("/").filter(Boolean);

  /* Admin writes (db-hygiene apply, movie/series save, bulk repair) MUST run
     with the service role key — the anon key is RLS-read-only, so without it
     every write would silently fail. Fail loudly instead of falling back. */
  if (
    segs[0] === "api" && segs[1] === "admin" &&
    request.method !== "GET" && request.method !== "HEAD" &&
    !process.env.SUPABASE_SERVICE_ROLE_KEY
  ) {
    const guard = makeRes();
    guard.res.statusCode = 500;
    guard.res.json({ ok: false, error: "Missing SUPABASE_SERVICE_ROLE_KEY on server — writes blocked by RLS" });
    return new Response(Buffer.concat(guard.chunks), { status: guard.code(), headers: guard.headers });
  }

  let handler = null;
  let patch = null;

  if (segs[0] === "api") {
    switch (segs[1]) {
      case "admin":
        if (segs[2] === "passkeys") { handler = adminPasskeys; }
        else if (segs[2] === "db-hygiene") { handler = adminDbHygiene; }
        else if (segs[2] === "lookup-imdb") { handler = adminLookupImdb; }
        else handler = admin;
        break;
      case "refresh-posters": handler = admin; patch = { action: "refresh_posters" }; break;
      case "chat": handler = chat; break;
      case "clip": handler = clip; break;
      case "download": handler = download; break;
      case "google-index": handler = googleIndex; break;
      case "interpreter": handler = interpreter; break;
      case "sitemap": handler = sitemap; break;
      case "tmdb": handler = tmdb; break;
      case "watch": handler = watch; break;
      case "genre": if (segs[2]) { handler = genreHandler; patch = { slug: segs[2] }; } break;
      case "movie": if (segs[2]) { handler = movieHandler; patch = { slug: segs[2] }; } break;
      case "page": if (segs[2]) { handler = pageHandler; patch = { section: segs[2] }; } break;
      case "catalog-batch": handler = catalogBatch; break;
      case "catalog": handler = catalogApi; break;
      case "catalog-stats": handler = catalogStats; break;
      case "trailers-fetch": handler = trailersFetch; break;
      case "boot-catalog": handler = pageHandler; patch = { section: "home", format: "json" }; break;
      case "vip":
        if (segs[2] === "paypack-init") { handler = paypack; patch = { action: "init" }; }
        else if (segs[2] === "paypack-webhook") { handler = paypack; patch = { action: "webhook" }; }
        break;
      case "tournament":
        if (segs[2] === "credit") { handler = tournament; patch = { action: "credit" }; }
        break;
    }
  }

  if (!handler) {
    const out = makeRes();
    sendNotFound(out.res, "This page was not found. Head back to the Camaflix home page to browse the catalog.");
    out.headers.set("content-type", "text/html; charset=utf-8");
    return new Response(Buffer.concat(out.chunks), { status: out.code(), headers: out.headers });
  }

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
  /* Admin mutations that touch movies/series (db-hygiene apply mode, portal
     saves, bulk repair) bust the ISR cache so live pages show the new rows
     immediately instead of up to the revalidate window later. */
  if (
    segs[0] === "api" && segs[1] === "admin" &&
    request.method !== "GET" && request.method !== "HEAD" &&
    out.code() < 400
  ) {
    try {
      revalidatePath("/");
      revalidatePath("/movies");
      revalidatePath("/series");
    } catch (e) { /* cache invalidation is best-effort */ }
  }
  if (!out.headers.has("content-type") && out.chunks.length) {
    out.headers.set("content-type", "text/html; charset=utf-8");
  }
  return new Response(Buffer.concat(out.chunks), { status: out.code(), headers: out.headers });
}

export async function GET(request) { return dispatch(request); }
export async function POST(request) { return dispatch(request); }
export async function PUT(request) { return dispatch(request); }
export async function PATCH(request) { return dispatch(request); }
export async function DELETE(request) { return dispatch(request); }
export async function OPTIONS(request) { return dispatch(request); }

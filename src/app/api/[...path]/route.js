import { Readable } from "stream";

const admin = require("../../../../lib/api/admin");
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
const catalogBatch = require("../../../../lib/api/catalog-batch");
const catalogStats = require("../../../../lib/api/catalog-stats");
const trailersFetch = require("../../../../lib/api/trailers-fetch");

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function nodeReq(request, queryPatch, bodyText) {
  const url = new URL(request.url);
  const query = {};
  url.searchParams.forEach((value, key) => { query[key] = value; });
  Object.assign(query, queryPatch || {});
  const req = bodyText ? Readable.from([Buffer.from(bodyText)]) : Readable.from([]);
  req.method = request.method;
  req.url = url.pathname + url.search;
  req.headers = Object.fromEntries(request.headers.entries());
  req.query = query;
  if (bodyText) {
    try { req.body = JSON.parse(bodyText); } catch { req.body = {}; }
  } else req.body = {};
  return req;
}

function makeRes() {
  const headers = new Headers();
  const chunks = [];
  let code = 200;
  const res = {
    get headersSent() { return chunks.length > 0; },
    get statusCode() { return code; },
    set statusCode(value) { code = value; },
    setHeader(key, value) { headers.set(String(key), String(value)); return res; },
    getHeader(key) { return headers.get(String(key)) || undefined; },
    removeHeader(key) { headers.delete(String(key)); return res; },
    status(value) { code = value; return res; },
    send(text) { chunks.push(Buffer.from(String(text))); return res; },
    json(value) { chunks.push(Buffer.from(JSON.stringify(value))); return res; },
    end(text) { if (text != null) chunks.push(Buffer.from(String(text))); return res; },
    write(text) { chunks.push(Buffer.isBuffer(text) ? text : Buffer.from(String(text))); return true; },
    flushHeaders() {},
    on() { return res; }
  };
  return { res, headers, chunks, code: () => code };
}

async function dispatch(request) {
  const url = new URL(request.url);
  const segs = url.pathname.split("/").filter(Boolean);
  let handler = null;
  let patch = null;
  switch (segs[1]) {
    case "admin": handler = admin; break;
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
    case "catalog-batch": handler = catalogBatch; break;
    case "catalog-stats": handler = catalogStats; break;
    case "trailers-fetch": handler = trailersFetch; break;
  }
  if (!handler) return Response.json({ error: "Not found" }, { status: 404 });
  let bodyText = null;
  if (!["GET", "HEAD"].includes(request.method)) {
    try { bodyText = await request.text(); } catch { bodyText = null; }
  }
  const req = nodeReq(request, patch, bodyText);
  const out = makeRes();
  try { await handler(req, out.res); }
  catch { out.res.statusCode = 500; out.res.setHeader("Content-Type", "text/plain; charset=utf-8"); out.res.end("Server error"); }
  if (!out.headers.has("content-type") && out.chunks.length) out.headers.set("content-type", "text/plain; charset=utf-8");
  return new Response(Buffer.concat(out.chunks), { status: out.code(), headers: out.headers });
}

export async function GET(request) { return dispatch(request); }
export async function POST(request) { return dispatch(request); }
export async function PUT(request) { return dispatch(request); }
export async function PATCH(request) { return dispatch(request); }
export async function DELETE(request) { return dispatch(request); }
export async function OPTIONS(request) { return dispatch(request); }

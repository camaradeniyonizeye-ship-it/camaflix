import { Readable } from "stream";

/* Slim catch-all for the reset build. The old build served every page and
   endpoint from one dispatcher (see legacy/old-build/src/app/catchall-route.js.txt);
   only the three keep-features remain reachable:

     /api/admin            owner portal API            (lib/api/admin.js)
     /api/refresh-posters  poster refresh cron         (lib/api/admin.js)
     /api/chat             AI assistant endpoint       (lib/api/chat.js)

   Everything else answers 404 until the agasobanuyenow-style rebuild lands. */

const admin = require("../../../lib/api/admin");
const chat = require("../../../lib/api/chat");

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function nodeReq(request, queryPatch, bodyText) {
  const url = new URL(request.url);
  const query = {};
  url.searchParams.forEach(function (v, k) { query[k] = v; });
  Object.assign(query, queryPatch || {});

  const req = bodyText ? Readable.from([Buffer.from(bodyText)]) : Readable.from([]);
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

  let handler = null;
  let patch = null;

  if (segs[0] === "api") {
    switch (segs[1]) {
      case "admin": handler = admin; break;
      case "refresh-posters": handler = admin; patch = { action: "refresh_posters" }; break;
      case "chat": handler = chat; break;
    }
  }

  if (!handler) {
    return new Response(
      '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Page not found | Camaflix Films</title></head>' +
      '<body style="margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;background:#0a0a0a;color:#fff;text-align:center;font-family:system-ui,sans-serif;padding:40px 20px">' +
      '<div style="font-size:56px">\uD83C\uDFAC</div>' +
      '<h1 style="font-size:26px;margin:0 0 8px">This page ran out of reels</h1>' +
      '<p style="color:#999;margin:0 0 22px;font-size:14px">The new Camaflix build is on its way. This page will return with it.</p>' +
      '<a href="/" style="background:#ff2d2d;color:#fff;font-weight:800;padding:12px 26px;border-radius:24px;text-decoration:none">Back to Camaflix Films</a>' +
      "</body></html>",
      { status: 404, headers: { "content-type": "text/html; charset=utf-8" } }
    );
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

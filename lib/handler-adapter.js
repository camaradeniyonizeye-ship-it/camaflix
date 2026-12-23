/* Adapter that runs the existing lib/api/* (req, res) handlers and string
   builders from Next.js App Router page.js files.

   The handlers were written for the old catch-all route dispatcher and talk
   Node http (req.query, req.headers, res.end). Pages need their HTML output,
   so this module builds the same fake req/res pair the dispatcher used,
   runs the handler, and returns the captured response. The handler code is
   reused EXACTLY as-is - no behavior change. */

const { Readable } = require("stream");

const SITE = (String(process.env.NEXT_PUBLIC_SITE_URL || "").trim().replace(/\/+$/, "")) || "https://camaflixfilms.camaradeniyonizeye.workers.dev";

/* A browser-like UA so lib/shield.blocked() (which rejects empty/non-browser
   user agents) never blocks an internal server-rendered page request. */
const SSR_UA = "Mozilla/5.0 (compatible; CamaflixSSR/1.0; +" + SITE + ")";

function fakeReq(url, query, bodyText, headers) {
  const u = new URL(url, SITE);
  const q = {};
  u.searchParams.forEach(function (v, k) { q[k] = v; });
  Object.assign(q, query || {});

  const req = bodyText != null ? Readable.from([Buffer.from(bodyText)]) : Readable.from([]);
  req.method = "GET";
  req.url = u.pathname + u.search;
  req.headers = Object.assign({ "user-agent": SSR_UA, "x-forwarded-host": u.host, host: u.host }, headers || {});
  req.query = q;
  req.body = {};
  /* lib/ssr-page.js catalogPage reads req.nextUrl.searchParams. */
  req.nextUrl = { searchParams: u.searchParams };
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
  return { res: res, headers: headers, chunks: chunks, code: function () { return code; } };
}

/* Runs handler(req, res) and captures the full response text. */
async function runHandler(handler, opts) {
  const o = opts || {};
  const req = fakeReq(o.url || "/", o.query, o.bodyText, o.headers);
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
  const text = Buffer.concat(out.chunks).toString("utf8");
  return { status: out.code(), headers: out.headers, text: text };
}

/* Runs an html-string builder: fn(req) -> { html } (lib/ssr-page catalogPage). */
async function runBuilder(fn, opts) {
  const o = opts || {};
  const req = fakeReq(o.url || "/", o.query, null, o.headers);
  const out = await fn(req, o.arg1, o.arg2);
  if (out && out.redirect) return { redirect: out.redirect };
  return { status: 200, text: out && out.html ? out.html : "" };
}

module.exports = { fakeReq, makeRes, runHandler, runBuilder, SSR_UA };

import { NextResponse } from "next/server";
import L from "../../../lib/layout";
import C from "../../../lib/cards";
import ssr from "../../../lib/ssr";

export const dynamic = "force-dynamic";

const { SITE, esc, toTitleCase, renderPage } = L;

const HOME_IC = '<svg class="ic" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9.5 12 3l9 6.5V21a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z"/></svg>';
const SEARCH_IC = '<svg class="ic" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>';

export async function GET(req) {
  const cat = await ssr.catalog();
  const counts = { movies: cat.movies.length, series: cat.series.length, total: cat.rows.length };
  const q = String(req.nextUrl.searchParams.get("q") || "").trim();
  const list = q ? ssr.filterSort(cat.rows, { q: q, sort: "recent" }) : cat.movies.filter(function (m) { return !m.coming_soon; }).slice(0, 24);
  const shown = list.slice(0, 120);

  const form = '<form class="filters" method="get" action="/search" role="search">' +
    '<input type="search" name="q" value="' + esc(q) + '" placeholder="Search movies, series or interpreters..." aria-label="Search" style="flex:1;min-width:220px;background:#181818;color:#fff;border:1px solid #333;padding:10px 18px;border-radius:22px;font-size:14px;outline:none" autofocus>' +
    '<button type="submit">Search</button></form>';

  const heading = q
    ? "<h1 style=\"font-size:28px;margin:5px 0\">" + SEARCH_IC + ' Results for "' + esc(q) + '" (' + list.length + ")</h1>" +
      '<p style="color:#999;font-size:13px">Searching titles, interpreters and genres \u00B7 <a href="/movies" style="color:#ff4d4d;font-weight:800">Browse the full catalog \u2192</a></p>'
    : "<h1 style=\"font-size:28px;margin:5px 0\">" + SEARCH_IC + " Search Camaflix</h1>" +
      '<p style="color:#999;font-size:13px">Find any title, interpreter or genre \u00B7 showing the newest releases below</p>';

  const grid = shown.length
    ? C.gridFor(shown, cat.dubberMap, "grid")
    : '<div style="padding:40px 30px;color:#999">Nothing found for "' + esc(q) + '". Try a shorter spelling \u2014 or <a href="/movies" style="color:#ff4d4d;font-weight:800">browse all movies</a>.</div>';

  const body = '<div style="padding:25px 30px 0">' +
    '<nav class="breadcrumb" aria-label="Breadcrumb" style="padding:0 0 12px"><a href="/">' + HOME_IC + " Home</a><span class=\"crumb-sep\">\u203A</span><span class=\"crumb-here\">Search</span></nav>" +
    heading + "</div>" + form + grid;

  const html = renderPage({
    title: (q ? "Search: " + q : "Search") + " | Camaflix Films",
    description: "Search " + counts.total + " movies and series interpreted in Kinyarwanda on Camaflix Films.",
    url: SITE + "/search" + (q ? "?q=" + encodeURIComponent(q) : ""),
    active: "movies",
    body: body, counts: counts
  });
  return new NextResponse(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, s-maxage=120, stale-while-revalidate=300" } });
}

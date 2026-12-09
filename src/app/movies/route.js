import { NextResponse } from "next/server";
const { catalogPage } = require("../../../lib/ssr-page");

export const dynamic = "force-dynamic";

export async function GET(req) {
  const out = await catalogPage(req, "movie", {
    here: "Movies",
    h1: "\uD83C\uDFAC Movies",
    tagline: "Every movie interpreted in Kinyarwanda \u2014 watch and download",
    crossLink: "/series",
    crossLabel: "Browse Series \u2192",
    title: "Watch Movies Agasobanuye in Kinyarwanda",
    desc: "Browse every movie interpreted in Kinyarwanda on Camaflix Films \u2014 filter by genre, year, country or interpreter, then watch and download free."
  });
  if (out.redirect) {
    return NextResponse.redirect(new URL(out.redirect, req.url), { status: 301 });
  }
  return new NextResponse(out.html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, s-maxage=" + out.cache + ", stale-while-revalidate=600" } });
}

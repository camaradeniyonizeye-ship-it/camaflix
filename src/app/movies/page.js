import DocPage from "../doc-page";
const { runBuilder } = require("../../../lib/handler-adapter");
const { catalogPage } = require("../../../lib/ssr-page");

export const dynamic = "force-dynamic";

const FILM_IC = '<svg class="ic" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-3px"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/></svg>';

export default async function Page({ searchParams }) {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  Object.keys(sp || {}).forEach(function (k) {
    const v = sp[k];
    if (typeof v === "string" && v) qs.set(k, v);
  });

  const out = await runBuilder(catalogPage, {
    url: "/movies" + (qs.toString() ? "?" + qs.toString() : ""),
    arg1: "movie",
    arg2: {
      here: "Movies",
      h1: FILM_IC + " Movies",
      tagline: "Every movie interpreted in Kinyarwanda \u2014 watch and download",
      crossLink: "/series",
      crossLabel: "Browse Series \u2192",
      title: "Watch Movies Agasobanuye in Kinyarwanda",
      desc: "Browse every movie interpreted in Kinyarwanda on Camaflix Films \u2014 filter by genre, year, country or interpreter, then watch and download free."
    }
  });
  return <DocPage doc={out.text} />;
}

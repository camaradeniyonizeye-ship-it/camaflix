import DocPage from "../doc-page";
import CatalogGridLoadMore from "../../components/CatalogGridLoadMore";
const { runBuilder } = require("../../../lib/handler-adapter");
const { catalogPage } = require("../../../lib/ssr-page");

export const dynamic = "force-dynamic";

const TV_IC = '<svg class="ic" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-3px"><rect x="2" y="7" width="20" height="14" rx="2"/><polyline points="17 2 12 7 7 2"/></svg>';

export default async function Page({ searchParams }) {
  const sp = await searchParams;
  const qs = new URLSearchParams();
  Object.keys(sp || {}).forEach(function (k) {
    const v = sp[k];
    if (typeof v === "string" && v) qs.set(k, v);
  });

  const out = await runBuilder(catalogPage, {
    url: "/series" + (qs.toString() ? "?" + qs.toString() : ""),
    arg1: "series",
    arg2: {
      here: "Series",
      h1: TV_IC + " Series & Episodes",
      tagline: "Every series interpreted in Kinyarwanda \u2014 episode by episode",
      crossLink: "/movies",
      crossLabel: "Browse Movies \u2192",
      title: "Watch Series Agasobanuye in Kinyarwanda",
      desc: "Browse every series interpreted in Kinyarwanda on Camaflix Films \u2014 filter by genre, year, country or interpreter, then watch and download free."
    }
  });

  const filters = {
    genre: typeof sp.genre === "string" ? sp.genre : (typeof sp.g === "string" ? sp.g : ""),
    interpreter: typeof sp.interpreter === "string" ? sp.interpreter : (typeof sp.dubber === "string" ? sp.dubber : ""),
    year: typeof sp.year === "string" ? sp.year : "",
    q: typeof sp.q === "string" ? sp.q : "",
    sort: typeof sp.sort === "string" ? sp.sort : "recent",
  };
  const page1 = new URLSearchParams();
  if (filters.genre) page1.set("genre", filters.genre);
  if (filters.interpreter) page1.set("interpreter", filters.interpreter);
  if (filters.year) page1.set("year", filters.year);
  if (filters.q) page1.set("q", filters.q);
  if (filters.sort && filters.sort !== "recent") page1.set("sort", filters.sort);
  page1.set("page", "2");
  const nextPageHref = "/series?" + page1.toString();

  return (
    <>
      <DocPage doc={out.text} />
      <CatalogGridLoadMore mountId="catalogLoadMore" type="series" filters={filters} nextPageHref={nextPageHref} />
    </>
  );
}

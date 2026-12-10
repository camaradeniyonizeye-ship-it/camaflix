import DocPage from "../doc-page";
import { permanentRedirect } from "next/navigation";
const { runBuilder } = require("../../../lib/handler-adapter");
const { catalogPage } = require("../../../lib/ssr-page");

export const revalidate = 300;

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
      h1: "\uD83D\uDCFA Series & Episodes",
      tagline: "Every series interpreted in Kinyarwanda \u2014 episode by episode",
      crossLink: "/movies",
      crossLabel: "Browse Movies \u2192",
      title: "Watch Series Agasobanuye in Kinyarwanda",
      desc: "Browse every series interpreted in Kinyarwanda on Camaflix Films \u2014 filter by genre, year, country or interpreter, then watch and download free."
    }
  });
  if (out.redirect) permanentRedirect(out.redirect);
  return <DocPage doc={out.text} />;
}

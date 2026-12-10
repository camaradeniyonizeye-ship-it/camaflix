import DocPage from "../../doc-page";
import CatalogGridLoadMore from "../../../components/CatalogGridLoadMore";
import { notFound } from "next/navigation";
const { runHandler } = require("../../../../lib/handler-adapter");
const interpreter = require("../../../../lib/api/interpreter");

export const revalidate = 300;

export default async function Page({ params, searchParams }) {
  const p = await params;
  const sp = await searchParams;
  const slug = Array.isArray(p && p.slug) ? p.slug.join("/") : String((p && p.slug) || "");
  const qs = new URLSearchParams();
  Object.keys(sp || {}).forEach(function (k) {
    const v = sp[k];
    if (typeof v === "string" && v) qs.set(k, v);
  });
  const url = "/umusobanuzi/" + encodeURIComponent(slug) + (qs.toString() ? "?" + qs.toString() : "");

  const out = await runHandler(interpreter, { url: url });
  if (out.status === 404) notFound();

  const pageNo = Math.max(1, parseInt(sp && sp.page, 10) || 1);
  const nextPageHref = pageNo > 0 ? "/umusobanuzi/" + encodeURIComponent(slug) + "?page=" + (pageNo + 1) : "";
  return (
    <>
      <DocPage doc={out.text} />
      <CatalogGridLoadMore mountId="catalogLoadMore" type="all" filters={{}} nextPageHref={nextPageHref} />
    </>
  );
}

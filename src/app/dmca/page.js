import DocPage from "../doc-page";
import { injectBreadcrumbs } from "../../components/Breadcrumbs";
import { notFound } from "next/navigation";
const { runHandler } = require("../../../lib/handler-adapter");
const sectionHandler = require("../../../lib/api/page/[section]");

export const revalidate = 300;

export const metadata = {
  title: "DMCA Policy | Camaflix Films",
  description: "Camaflix Films DMCA & Copyright Takedown Policy: we operate as a digital index for Kinyarwanda-interpreted (Agasobanuye) media and action valid takedown notices within 24 to 48 hours via legal@camaflixfilms.com or WhatsApp +250 798 373 539."
};

export default async function Page() {
  const out = await runHandler(sectionHandler, { url: "/dmca", query: { section: "dmca" } });
  if (out.status === 404) notFound();
  /* The <title> comes from Next.js metadata above, so strip the doc's own
     title tag to avoid a duplicate <title> in <head>. All other head tags
     (meta description, og, icons, JSON-LD) still come from the document. */
  const doc = out.text.replace(/<title>[\s\S]*?<\/title>/g, "");
  return <DocPage doc={injectBreadcrumbs(doc, [{ label: "Home", href: "/" }, { label: "DMCA Policy" }])} stripTitle />;
}

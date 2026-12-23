import DocPage from "../doc-page";
import { injectBreadcrumbs } from "../../components/Breadcrumbs";
import { notFound } from "next/navigation";
const { runHandler } = require("../../../lib/handler-adapter");
const sectionHandler = require("../../../lib/api/page/[section]");

export const revalidate = 3600;

export default async function Page() {
  const out = await runHandler(sectionHandler, { url: "/abasobanuzi", query: { section: "abasobanuzi" } });
  if (out.status === 404) notFound();
  return <DocPage doc={injectBreadcrumbs(out.text, [{ label: "Home", href: "/" }, { label: "Abasobanuzi" }])} />;
}

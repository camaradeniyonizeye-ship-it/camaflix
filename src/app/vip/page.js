import DocPage from "../doc-page";
import { injectBreadcrumbs } from "../../components/Breadcrumbs";
import { vipDoc } from "../../../lib/vip-page";

export const revalidate = 300;

export default async function Page() {
  const doc = injectBreadcrumbs(await vipDoc(), [{ label: "Home", href: "/" }, { label: "VIP" }]);
  return <DocPage doc={doc} />;
}

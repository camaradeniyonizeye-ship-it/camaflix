import DocPage from "../doc-page";
import { vipDoc } from "../../../lib/vip-page";

export const revalidate = 300;

export default async function Page() {
  const doc = await vipDoc();
  return <DocPage doc={doc} />;
}

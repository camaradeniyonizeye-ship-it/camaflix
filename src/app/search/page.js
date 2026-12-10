import DocPage from "../doc-page";
import { searchDoc } from "../../../lib/search-page";

export const revalidate = 300;

export default async function Page({ searchParams }) {
  const sp = await searchParams;
  const q = String((sp && sp.q) || "").trim();
  const doc = await searchDoc(q);
  return <DocPage doc={doc} />;
}

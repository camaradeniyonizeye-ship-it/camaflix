import DocPage from "./doc-page";
import { homeDoc } from "../../lib/home-page";

export const revalidate = 60;

export default async function Page() {
  const doc = await homeDoc();
  return <DocPage doc={doc} />;
}

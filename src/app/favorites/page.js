import DocPage from "../doc-page";
import STATIC_PAGES from "../../../lib/static-pages";

export const revalidate = 300;

export default function Page() {
  return <DocPage doc={STATIC_PAGES.favorites} />;
}

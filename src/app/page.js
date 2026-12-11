import DocPage from "./doc-page";
import HeroSlider from "../components/HeroSlider";
import { homeDoc } from "../../lib/home-page";

export const revalidate = 60;

export default async function Page() {
  const { doc, slides } = await homeDoc();
  return <DocPage doc={doc} hero={<HeroSlider slides={slides} />} />;
}

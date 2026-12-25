import DocPage from "./doc-page";
import HeroSlider from "../components/HeroSlider";
import NewReleaseBanner from "../components/NewReleaseBanner";
import ContinueWatching from "../components/ContinueWatching";
import { homeDoc } from "../../lib/home-page";

export const revalidate = 3600;

export default async function Page() {
  const { doc, slides, latestReleases } = await homeDoc();
  return (
    <DocPage
      doc={doc}
      hero={
        <>
          <NewReleaseBanner latestReleases={latestReleases} />
          <HeroSlider slides={slides} />
          <ContinueWatching />
        </>
      }
    />
  );
}

import C from "../../lib/cards";
import ssr from "../../lib/ssr";
import { posterFor, toTitleCase } from "../../lib/layout";

export const revalidate = 60;

export const metadata = {
  title: "Watch Movies & Series Agasobanuye | Camaflix Films",
  description: "Camaflix Films: watch and download Agasobanuye movies and series interpreted in Kinyarwanda.",
  keywords: ["Agasobanuye", "Abasobanuzi", "Kinyarwanda", "Camaflix Films"]
};

export default async function HomePage() {
  const cat = await ssr.catalog();
  const featured = cat.movies.find((m) => !m.coming_soon && m.img) || cat.movies[0];
  const rows = {
    new: cat.movies.filter((m) => !m.coming_soon).slice(0, 18),
    series: cat.series.slice(0, 18),
    rated: cat.movies.filter((m) => !m.coming_soon).slice().sort((a, b) => (b.rating || 8.9) - (a.rating || 8.9)).slice(0, 18),
    popular: cat.movies.filter((m) => !m.coming_soon).slice().sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 18)
  };
  const section = (icon, title, href, html) => (
    <section>
      <div className="section row-head">
        <h2>{icon} {title}</h2>
        <a className="view-all" href={href}>View all &#8594;</a>
      </div>
      <div dangerouslySetInnerHTML={{ __html: html }} />
    </section>
  );
  const playIcon = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="m8 5 11 7-11 7z"/></svg>;
  const micIcon = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/></svg>;
  const tvIcon = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="m17 2-5 5-5-5"/></svg>;
  const starIcon = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><polygon points="12 2 15 9 22 9.3 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9.3 9 9"/></svg>;
  const crownIcon = <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg>;

  return (
    <main className="page active">
      {featured && (
        <div className="hero">
          <img className="hero-bg" src={posterFor(featured.img, 800)} alt="" />
          <div className="hero-inner">
            <div className="hero-content">
              <small id="heroTag">{crownIcon} FEATURED VIP PREMIERE &#8226; AGASOBANUYEMu KINYARWANDA</small>
              <h1 id="heroTitle">{toTitleCase(featured.title)}</h1>
              <div className="hero-meta">{[featured.year, featured.country, featured.genre].filter(Boolean).join(" &#8226; ")}</div>
              <p id="heroDesc">{featured.desc || "Watch or download this Agasobanuye title in Kinyarwanda."}</p>
              <div className="btn-row">
                <a className="watch" href={C.watchPathFor(featured)}>{playIcon} Watch Now</a>
                <a className="vip" href="/vip">{crownIcon} Buy VIP</a>
              </div>
            </div>
            <span className="hero-poster-wrap"><img className="hero-poster" src={posterFor(featured.img, 600)} alt={`${toTitleCase(featured.title)} poster`} /></span>
          </div>
        </div>
      )}
      {section(<span>{starIcon}</span>, "New on Camaflix", "/movies", C.gridFor(rows.new, cat.dubberMap, "row"))}
      {section(<span>{micIcon}</span>, "Abasobanuzi", "/abasobanuzi", C.dubberStrip(
        Object.keys(cat.dubberMap).slice(0, 12).map((name) => ({ name })),
        cat.dubberMap,
        {}
      ))}
      {section(<span>{tvIcon}</span>, "Series & Episodes", "/series", C.gridFor(rows.series, cat.dubberMap, "row"))}
      {section(<span>{starIcon}</span>, "Top Rated", "/movies?sort=rated", C.gridFor(rows.rated, cat.dubberMap, "row"))}
      {section(<span>{starIcon}</span>, "Top Watched", "/movies?sort=popular", C.gridFor(rows.popular, cat.dubberMap, "row"))}
    </main>
  );
}

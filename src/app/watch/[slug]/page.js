import { notFound } from "next/navigation";
import ssr from "../../../../lib/ssr";
import C from "../../../../lib/cards";
import { slugify, toTitleCase, posterFor } from "../../../../lib/layout";
import { videoSource } from "../../../../lib/player";

export const revalidate = 300;

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const cat = await ssr.catalog();
  const m = cat.rows.find((row) => slugify(row.title) === String(slug).toLowerCase());
  if (!m) return { title: "Page Not Found | Camaflix Films" };
  return {
    title: `${toTitleCase(m.title)}${m.year ? ` (${m.year})` : ""} Agasobanuye | Camaflix Films`,
    description: `Watch ${toTitleCase(m.title)} \u2014 ${m.genre || "Movie"}${m.country ? ` from ${m.country}` : ""}, ${m.year || ""}, interpreted by ${m.dubber || "Camaflix Abasobanuzi"} in Kinyarwanda.`
  };
}

export default async function WatchPage({ params }) {
  const { slug } = await params;
  const cat = await ssr.catalog();
  const m = cat.rows.find((row) => slugify(row.title) === String(slug).toLowerCase());
  if (!m) notFound();
  const genre = String(m.genre || (Array.isArray(m.genres) ? m.genres.join(", ") : "")).trim();
  const country = String(m.country || (Array.isArray(m.countries) ? m.countries.join(", ") : "")).trim();
  const src = videoSource(m);
  const isSeries = String(m.type || "").toLowerCase() === "series";
  const related = cat.rows.filter((r) => r && slugify(r.title) !== slugify(m.title) && (String(r.genre || "").toLowerCase().includes(String(genre).toLowerCase()) || (isSeries ? r.type === "series" : r.type !== "series"))).slice(0, 12);

  return (
    <main id="watch" className="page active">
      <nav className="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span className="crumb-sep">&#8250;</span><a href={isSeries ? "/series" : "/movies"}>{isSeries ? "Series" : "Movies"}</a><span className="crumb-sep">&#8250;</span><span className="crumb-here">{toTitleCase(m.title)}</span></nav>
      <div className="watch-container">
        <div className="player-box">
          {src?.player ? <iframe id="drivePlayer" src={src.player} referrerPolicy="strict-origin-when-cross-origin" allow="autoplay; fullscreen; picture-in-picture" allowFullScreen /> :
            src?.content ? <video id="driveVideo" controls playsInline preload="metadata" src={src.content} /> :
              <div className="coming-soon-box" style={{ display: "flex" }}><h3>WATCH LINK SOON</h3><p>This title&apos;s watch link is not available right now.</p></div>}
        </div>
        <div className="watch-title-meta">
          <h1>{toTitleCase(m.title)}</h1>
          <div className="watch-meta-sub">
            <a className="dubber-pill large" href={`/umusobanuzi/${slugify(m.dubber || "camaflix")}`}>{toTitleCase(m.dubber || "Camaflix")}</a>
            <span>&#8226;</span><span>{m.year || "New"}</span>
            {country && <><span>&#8226;</span><span>{country}</span></>}
            {genre && <><span>&#8226;</span><span className="meta-genre">{genre}</span></>}
          </div>
        </div>
        <div className="action-buttons-row">
          {m.downloadOverride || m.downloadUrl ? <a className="action-btn download" href={m.downloadOverride || m.downloadUrl}>Download</a> : null}
          {m.trailer ? <a className="action-btn trailer-btn" href={m.trailer} target="_blank" rel="noopener">Trailer</a> : null}
        </div>
        <p className="desc" style={{ color: "#bbb", lineHeight: 1.6 }}>{m.desc || `Watch ${toTitleCase(m.title)} (${m.year || "New"}) — ${genre || "Agasobanuye"}${country ? ` from ${country}` : ""}, interpreted in Kinyarwanda by ${m.dubber || "Camaflix Abasobanuzi"}.`}</p>
      </div>
      {related.length > 0 && (
        <>
          <div className="section row-head"><h2>More Like This</h2></div>
          <div dangerouslySetInnerHTML={{ __html: C.gridFor(related, cat.dubberMap, "row") }} />
        </>
      )}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify({
        "@context": "https://schema.org",
        "@type": isSeries ? "TVSeries" : "Movie",
        name: toTitleCase(m.title),
        image: posterFor(m.img, 600),
        description: m.desc || `${toTitleCase(m.title)} Agasobanuye in Kinyarwanda`,
        genre,
        dateCreated: m.year ? String(m.year) : undefined,
        countryOfOrigin: country ? { "@type": "Country", name: country } : undefined,
        inLanguage: "rw"
      }).replace(/</g, "\\u003c") }} />
    </main>
  );
}

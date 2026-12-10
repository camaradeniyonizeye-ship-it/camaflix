import { notFound } from "next/navigation";
import ssr from "../../../../lib/ssr";
import C from "../../../../lib/cards";
import { slugify, toTitleCase, posterFor } from "../../../../lib/layout";

export const revalidate = 300;

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const cat = await ssr.catalog();
  const works = cat.rows.filter((m) => slugify(m.dubber || "") === String(slug).toLowerCase());
  const name = works[0]?.dubber;
  return name ? {
    title: `${toTitleCase(name)} Agasobanuye (${works.length}+ Titles) | Camaflix Films`,
    description: `All movies and series interpreted in Kinyarwanda by ${toTitleCase(name)}, Umusobanuzi on Camaflix Films.`
  } : { title: "Umusobanuzi | Camaflix Films" };
}

export default async function UmusobanuziPage({ params }) {
  const { slug } = await params;
  const cat = await ssr.catalog();
  const works = cat.rows.filter((m) => slugify(m.dubber || "") === String(slug).toLowerCase());
  if (!works.length) notFound();
  const name = works[0].dubber;
  const movies = works.filter((m) => String(m.type || "").toLowerCase() !== "series").length;
  const series = works.length - movies;
  return (
    <main id="dubberProfile" className="page active" style={{ padding: "25px 20px 40px" }}>
      <nav className="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span className="crumb-sep">&#8250;</span><a href="/abasobanuzi">Abasobanuzi</a><span className="crumb-sep">&#8250;</span><span className="crumb-here">{toTitleCase(name)}</span></nav>
      <div className="dub-profile-head" style={{ textAlign: "center", padding: "30px 20px 10px" }}>
        <img src={posterFor(works[0].img || cat.dubberMap[name.toLowerCase()] || "", 400)} alt={toTitleCase(name)} style={{ width: 110, height: 110, borderRadius: "50%", objectFit: "cover", border: "3px solid #ff2d2d" }} />
        <h1>Filime za {toTitleCase(name)} Agasobanuye</h1>
        <p style={{ color: "#999" }}>{toTitleCase(name)} is a Camaflix Umusobanuzi bringing movies and series to Kinyarwanda audiences.</p>
        <p><span className="cf-count-pill">{movies} Movies</span> <span className="cf-count-pill">{series} Series</span></p>
      </div>
      <h2>All titles by {toTitleCase(name)} ({works.length})</h2>
      <div dangerouslySetInnerHTML={{ __html: C.gridFor(works, cat.dubberMap, "grid") }} />
    </main>
  );
}

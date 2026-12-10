import C from "../../../lib/cards";
import ssr from "../../../lib/ssr";

export const revalidate = 300;
export const metadata = { title: "Watch Movies Agasobanuye in Kinyarwanda | Camaflix Films", description: "Browse and watch Agasobanuye movies interpreted in Kinyarwanda by Camaflix Abasobanuzi." };

export default async function MoviesPage({ searchParams }) {
  const cat = await ssr.catalog();
  const params = searchParams || {};
  const genre = String(params.genre || "");
  let list = cat.movies;
  if (genre) list = list.filter((m) => ssr.genreList(m).some((g) => g.toLowerCase() === genre.toLowerCase()));
  list = ssr.filterSort(list, { sort: "recent" }, "movie");
  const shown = list.slice(0, ssr.PAGE_SIZE);
  return (
    <main className="page active" style={{ padding: "25px 30px 40px" }}>
      <nav className="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span className="crumb-sep">&#8250;</span><span className="crumb-here">Movies</span></nav>
      <small style={{ color: "#ff2d2d", letterSpacing: 2, fontWeight: 800 }}>FULL CATALOG</small>
      <h1>Agasobanuye Movies{genre ? ` \u2022 ${genre}` : ""} ({list.length})</h1>
      <p style={{ color: "#999" }}>Every movie interpreted in Kinyarwanda by Abasobanuzi &#8226; <a href="/series" style={{ color: "#ff4d4d" }}>Browse Series &#8594;</a></p>
      {shown.length ? <div dangerouslySetInnerHTML={{ __html: C.gridFor(shown, cat.dubberMap, "grid") }} /> : <p>No titles available yet.</p>}
    </main>
  );
}

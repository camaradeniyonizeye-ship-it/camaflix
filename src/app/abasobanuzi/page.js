import ssr from "../../../lib/ssr";
import { slugify, toTitleCase, posterFor } from "../../../lib/layout";

export const revalidate = 300;
export const metadata = {
  title: "Abasobanuzi | Agasobanuye in Kinyarwanda | Camaflix Films",
  description: "Meet Camaflix Abasobanuzi and browse every Umusobanuzi profile and Agasobanuye title."
};

export default async function AbasobanuziPage() {
  const cat = await ssr.catalog();
  const groups = {};
  cat.rows.forEach((m) => {
    const name = String(m.dubber || "").trim();
    if (name) groups[name.toLowerCase()] ||= { name, rows: [] };
    if (name) groups[name.toLowerCase()].rows.push(m);
  });
  const interpreters = Object.values(groups).sort((a, b) => b.rows.length - a.rows.length);
  return (
    <main className="page active" style={{ padding: "25px 30px 40px" }}>
      <h1>Abasobanuzi &#8212; Interpreters &amp; Umusobanuzi</h1>
      <p style={{ color: "#999" }}>{interpreters.length} interpreters bring Agasobanuye movies and series to life in Kinyarwanda.</p>
      <div className="grid">
        {interpreters.map((g) => (
          <a className="card" href={`/umusobanuzi/${slugify(g.name)}`} key={g.name.toLowerCase()}>
            <span className="card-poster"><img src={posterFor(g.rows[0]?.img || cat.dubberMap[g.name.toLowerCase()] || "", 400)} alt={`${toTitleCase(g.name)} Umusobanuzi`} /></span>
            <h3>{toTitleCase(g.name)}</h3>
            <p>{g.rows.length} Agasobanuye title{g.rows.length === 1 ? "" : "s"}</p>
          </a>
        ))}
      </div>
    </main>
  );
}

export const revalidate = 300;
export const metadata = { title: "My List | Camaflix Films", description: "Save and revisit your favorite Agasobanuye movies and series." };

export default function FavoritesPage() {
  return (
    <main id="favorites" className="page active" style={{ padding: "25px 30px 40px" }}>
      <nav className="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span className="crumb-sep">&#8250;</span><span className="crumb-here">My List</span></nav>
      <small style={{ color: "#ff2d2d", letterSpacing: 2, fontWeight: 800 }}>MY LIST</small>
      <h1>My Favourites</h1>
      <p style={{ color: "#999" }}>Tap the heart on any Agasobanuye movie or series to save it here.</p>
      <div className="grid" id="favGrid" />
    </main>
  );
}

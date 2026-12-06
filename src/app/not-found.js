export const metadata = { title: "Page not found | Camaflix Films" };

export default function NotFound() {
  return (
    <div style={{ minHeight: "70vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#0a0a0a", color: "#fff", textAlign: "center", padding: "40px 20px", fontFamily: "system-ui, sans-serif" }}>
      <div style={{ fontSize: 56, marginBottom: 10 }}>🎬</div>
      <h1 style={{ fontSize: 26, margin: "0 0 8px" }}>This page ran out of reels</h1>
      <p style={{ color: "#999", margin: "0 0 22px", fontSize: 14 }}>The page you were looking for doesn&apos;t exist or was moved.</p>
      <a href="/" style={{ background: "#ff2d2d", color: "#fff", fontWeight: 800, padding: "12px 26px", borderRadius: 24, textDecoration: "none" }}>Back to Camaflix Films</a>
    </div>
  );
}

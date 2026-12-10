export const metadata = { title: "Page not found | Camaflix Films" };

export default function NotFound() {
  return (
    <div style={{ minHeight: "70vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: "#0a0a0a", color: "#fff", textAlign: "center", padding: "40px 20px", fontFamily: "system-ui, sans-serif" }}>
      <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="#ff2d2d" strokeWidth="2" aria-hidden="true" style={{ marginBottom: 10 }}><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/></svg>
      <h1 style={{ fontSize: 26, margin: "0 0 8px" }}>This page ran out of reels</h1>
      <p style={{ color: "#999", margin: "0 0 22px", fontSize: 14 }}>The page you were looking for doesn&apos;t exist or was moved.</p>
      <a href="/" style={{ background: "#ff2d2d", color: "#fff", fontWeight: 800, padding: "12px 26px", borderRadius: 24, textDecoration: "none" }}>Back to Camaflix Films</a>
    </div>
  );
}

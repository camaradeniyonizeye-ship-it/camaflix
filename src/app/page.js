export const metadata = {
  title: "Camaflix Films",
  description: "Watch and download movies and series interpreted in Kinyarwanda."
};

export default function HomePage() {
  return (
    <div style={{
      minHeight: "100vh", background: "#0a0a0a", color: "#fff",
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      textAlign: "center", padding: "40px 20px", fontFamily: "system-ui, sans-serif"
    }}>
      <div style={{ fontSize: 44, fontWeight: 900, letterSpacing: 1 }}>
        CAMA<span style={{ color: "#ff2d2d" }}>FLIX</span>
      </div>
      <p style={{ color: "#999", fontSize: 15, maxWidth: 460, lineHeight: 1.6, margin: "14px 0 26px" }}>
        The new Camaflix build is on its way: a faster, cleaner site with dubber pills,
        the AI assistant and the owner portal.
      </p>
      <span style={{ color: "#ff2d2d", fontWeight: 800, fontSize: 14, border: "2px solid #ff2d2d", borderRadius: 24, padding: "10px 24px" }}>
        Rebuilding — coming soon
      </span>
    </div>
  );
}

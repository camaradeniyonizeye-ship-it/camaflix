export const revalidate = 300;
export const metadata = {
  title: "About Camaflix Films | Licensed Agasobanuye in Kinyarwanda",
  description: "Camaflix Films is Rwanda's licensed Agasobanuye platform, featuring movies and series interpreted in Kinyarwanda by Rocky Kimomo, Junior Giti, Sankara and other Abasobanuzi."
};

function Icon({ children }) {
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">{children}</svg>;
}

export default function AboutPage() {
  return (
    <main className="page active" style={{ padding: "25px 30px 40px" }}>
      <section className="about2-hero">
        <h1>Big-Screen Cinema. <span className="grad">Your Language. Zero Limits.</span></h1>
        <p>Stream and download Agasobanuye movies and series interpreted in Kinyarwanda by trusted Camaflix Abasobanuzi.</p>
      </section>
      <section className="about2-stats">
        <div className="about2-stat"><Icon><rect x="3" y="4" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/></Icon><b>Agasobanuye</b><span>Interpreted Movies</span></div>
        <div className="about2-stat"><Icon><rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></Icon><b>Series</b><span>Complete Episodes</span></div>
        <div className="about2-stat"><Icon><path d="M12 3v12m0 0-4-4m4 4 4-4M4 21h16"/></Icon><b>Abasobanuzi</b><span>Umusobanuzi Voice Artists</span></div>
      </section>
      <section className="about2-card" style={{ marginTop: 24 }}>
        <h2><Icon><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></Icon> Licensed Rights &amp; Agasobanuye Craft</h2>
        <p>Camaflix Films acquires distribution and Kinyarwanda-dubbing or interpretation rights from film owners and rights holders before producing and publishing an Agasobanuye release.</p>
        <p>Featured Umusobanuzi include Rocky Kimomo, Junior Giti, Sankara, Savimbi and Gaheza, alongside 80+ Abasobanuzi.</p>
      </section>
      <div className="about2-cta" style={{ marginTop: 24 }}>
        <a className="about2-btn primary" href="/movies">Start Watching Free &#8594;</a>
        <a className="about2-btn ghost" href="/abasobanuzi">Meet the Abasobanuzi</a>
      </div>
    </main>
  );
}

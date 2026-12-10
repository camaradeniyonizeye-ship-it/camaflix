export const revalidate = 300;
export const metadata = { title: "Terms & Conditions | Camaflix Films", description: "Terms for licensed Agasobanuye content, official interpretation rights, personal viewing and VIP passes." };

export default function TermsPage() {
  return (
    <main className="page active" style={{ padding: "25px 30px 40px" }}>
      <div className="cf-legal-wrap">
        <section className="cf-legal-hero">
          <span className="cf-legal-badge">Licensing &amp; Platform Governance</span>
          <h1>Terms &amp; Conditions</h1>
          <p className="cf-legal-meta">Last Updated: December 2026 &#8226; Camaflix Films Rwanda</p>
          <p>By streaming or downloading from Camaflix Films, you agree to these terms.</p>
        </section>
        <div className="cf-legal-grid">
          <section className="cf-legal-card cf-vip-highlight">
            <h2><span>01</span> Licensed Content &amp; Interpretation Rights</h2>
            <ul className="cf-legal-list">
              <li><strong>Official Rights Acquisition:</strong> Camaflix Films acquires distribution and official Kinyarwanda dubbing or interpretation rights from film owners and rights holders before producing and publishing Agasobanuye releases.</li>
              <li><strong>Protected Interpretation:</strong> Kinyarwanda voice-over work by Rocky Kimomo, Junior Giti, Sankara, Savimbi, Gaheza and other Abasobanuzi is protected under applicable copyright law.</li>
              <li><strong>No Third-Party Hosting Reliance:</strong> Camaflix Films operates from rights and licensed interpretation relationships; it does not rely on unauthorized third-party hosting of copyrighted material.</li>
            </ul>
          </section>
          <section className="cf-legal-card"><h2><span>02</span> Personal Use</h2><ul className="cf-legal-list"><li>Stream and save downloaded titles for personal, non-commercial household viewing.</li><li>Do not re-upload, redistribute, resell or scrape Camaflix Films content.</li></ul></section>
          <section className="cf-legal-card"><h2><span>03</span> Free Access &amp; VIP</h2><ul className="cf-legal-list"><li>Selected Agasobanuye titles are free with advertising.</li><li>VIP passes remove ads and unlock the benefits selected at purchase until expiry.</li><li>Payments are handled through MTN MoMo or Airtel Money.</li></ul></section>
          <section className="cf-legal-card"><h2><span>04</span> Community Rules</h2><ul className="cf-legal-list"><li>Keep comments respectful and relevant.</li><li>Spam, hate speech and abusive posts may be removed.</li><li>Continued use constitutes acceptance of updated terms.</li></ul></section>
        </div>
        <section className="cf-legal-cta"><p>Licensing or support: <strong>+250 798 373 539</strong></p><a className="cf-btn-gold" href="/vip">Explore Camaflix VIP</a></section>
      </div>
    </main>
  );
}

export const revalidate = 300;
export const metadata = { title: "Privacy Policy | Camaflix Films", description: "Privacy and data protection for Camaflix Films, its Agasobanuye catalog, and VIP subscribers." };

export default function PrivacyPage() {
  return (
    <main className="page active" style={{ padding: "25px 30px 40px" }}>
      <div className="cf-legal-wrap">
        <section className="cf-legal-hero">
          <span className="cf-legal-badge">Privacy &amp; Data Protection</span>
          <h1>Privacy Policy</h1>
          <p className="cf-legal-meta">Last Updated: December 2026 &#8226; Camaflix Films Rwanda</p>
          <p>Camaflix Films respects your privacy while you stream Agasobanuye movies and series in Kinyarwanda.</p>
        </section>
        <div className="cf-legal-grid">
          <section className="cf-legal-card"><h2><span>01</span> What We Collect</h2><ul className="cf-legal-list"><li><strong>No Mandatory Sign-Up:</strong> Browse and stream without submitting a password or identity.</li><li><strong>Local Device Data:</strong> Favorites, watch progress and VIP status may remain on your device.</li><li><strong>Community Activity:</strong> Comments and ratings you publish are stored to display on titles.</li></ul></section>
          <section className="cf-legal-card cf-vip-highlight"><h2><span>02</span> Cookies &amp; VIP Privacy</h2><ul className="cf-legal-list"><li><strong>Essential Storage:</strong> First-party storage remembers preferences and VIP access.</li><li><strong>Free Tier Ads:</strong> External ad partners may use standard cookies on free content.</li><li><strong>VIP Ad-Free Privacy:</strong> Active VIP subscribers have ad networks disabled.</li></ul></section>
          <section className="cf-legal-card"><h2><span>03</span> Strict Guarantees</h2><ul className="cf-legal-list"><li><strong>No Data Selling:</strong> We do not sell or trade viewing activity.</li><li><strong>No Cross-Site Tracking:</strong> We do not profile browsing across external websites.</li><li><strong>No Financial Storage:</strong> MTN MoMo and Airtel Money payments never expose PINs or card details to Camaflix Films.</li></ul></section>
        </div>
        <section className="cf-legal-cta"><p>For privacy requests, contact <strong>+250 798 373 539</strong>.</p><a className="cf-btn-gold" href="https://wa.me/250798373539" target="_blank" rel="noopener">Contact Privacy Support</a></section>
      </div>
    </main>
  );
}

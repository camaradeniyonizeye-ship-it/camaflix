export const revalidate = 300;
export const metadata = { title: "VIP Subscription | Camaflix Films", description: "Unlock ad-free HD Agasobanuye movies and series with a Camaflix VIP pass." };

const plans = [
  { name: "Daily VIP Pass", amount: "500", duration: "24 Hours", icon: "calendar" },
  { name: "Weekly VIP Pass", amount: "1500", duration: "7 Days", icon: "calendar" },
  { name: "Monthly VIP Pass", amount: "2000", duration: "30 Days", icon: "crown" }
];

function Icon({ type }) {
  if (type === "crown") return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg>;
  return <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/></svg>;
}

export default function VipPage() {
  return (
    <main className="page active" style={{ padding: "25px 30px 40px" }}>
      <nav className="breadcrumb" aria-label="Breadcrumb"><a href="/">Home</a><span className="crumb-sep">&#8250;</span><span className="crumb-here">VIP</span></nav>
      <h1><Icon type="crown" /> Upgrade to Camaflix VIP</h1>
      <p style={{ color: "#999" }}>Stream Agasobanuye in HD, with no ads and direct downloads.</p>
      <div className="grid">
        {plans.map((plan) => (
          <article className="cf-legal-card" key={plan.name} style={{ border: "1px solid #333", borderRadius: 14, padding: 20 }}>
            <h2><Icon type={plan.icon} /> {plan.name}</h2>
            <p><strong>{plan.amount} RWF</strong> &#8226; {plan.duration}</p>
            <a className="btn" href={`tel:*182*8*1*1599372*${plan.amount}%23`}>Pay with MTN MoMo</a>
          </article>
        ))}
      </div>
      <p>Enter the VIP token Camarade sends you on WhatsApp inside the app. MTN MoMo merchant: <strong>Camarade (1599372)</strong>.</p>
      <a className="btn" href="/#vip">Activate VIP in the app</a>
    </main>
  );
}

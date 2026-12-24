const IC = {
  play: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>'
};

export default function NewReleaseBanner({ latestReleases }) {
  const list = Array.isArray(latestReleases) ? latestReleases.filter(function (r) { return r && r.title && r.href; }) : [];
  if (!list.length) return null;
  const r = list[0];
  const isEpisode = r.kind === "episode";
  const meta = [r.episode, r.interpreter, r.year].filter(Boolean).join(" • ");
  return (
    <div className="cf-new-release cf-new-release-inline" role="status">
      <a className="cf-nr-main" href={r.href}>
        {r.img ? (
          <img className="cf-nr-poster" src={r.img} alt="" width={38} height={54} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
        ) : null}
        <span className="cf-nr-info">
          <span className="cf-nr-badge">{isEpisode ? "NEW EPISODE ADDED" : "NEW ON CAMAFLIX"}</span>
          <b className="cf-nr-title">{r.title}</b>
          {meta ? <span className="cf-nr-sub">{meta}</span> : null}
        </span>
        <span className="cf-nr-watch" dangerouslySetInnerHTML={{ __html: IC.play + (isEpisode ? " Watch episode" : " Watch") }} />
      </a>
    </div>
  );
}

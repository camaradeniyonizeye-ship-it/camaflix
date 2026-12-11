"use client";

/* Floating "New on Camaflix" pill: cycles the 5 newest titles bottom-right,
   above the mobile bottom bar. Dismissible per session; crisp inline SVG only. */

import { useEffect, useState } from "react";

const IC = {
  close: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  play: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>'
};

export default function NewReleaseBanner({ latestReleases }) {
  const list = Array.isArray(latestReleases) ? latestReleases.filter(function (r) { return r && r.title; }) : [];
  const [open, setOpen] = useState(false);
  const [idx, setIdx] = useState(0);

  useEffect(function () {
    if (!list.length) return;
    let seen = false;
    try { seen = sessionStorage.getItem("cfNewReleaseDismissed") === "1"; } catch (e) {}
    if (seen) return;
    const t = setTimeout(function () { setOpen(true); }, 2500);
    return function () { clearTimeout(t); };
  }, [list.length]);

  useEffect(function () {
    if (!open || list.length < 2) return;
    const t = setInterval(function () { setIdx(function (i) { return (i + 1) % list.length; }); }, 6000);
    return function () { clearInterval(t); };
  }, [open, list.length]);

  if (!open || !list.length) return null;
  const r = list[Math.min(idx, list.length - 1)];

  function dismiss() {
    setOpen(false);
    try { sessionStorage.setItem("cfNewReleaseDismissed", "1"); } catch (e) {}
  }

  return (
    <div className="cf-new-release" role="status">
      <button
        type="button"
        className="cf-nr-close"
        onClick={dismiss}
        aria-label="Dismiss new release banner"
        dangerouslySetInnerHTML={{ __html: IC.close }}
      />
      <a className="cf-nr-main" href={r.href}>
        {r.img ? (
          <img className="cf-nr-poster" src={r.img} alt="" width={38} height={54} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
        ) : null}
        <span className="cf-nr-info">
          <span className="cf-nr-badge">NEW ON CAMAFLIX</span>
          <b className="cf-nr-title">{r.title}</b>
          <span className="cf-nr-sub">{[r.interpreter, r.year].filter(Boolean).join(" • ")}</span>
        </span>
        <span className="cf-nr-watch" dangerouslySetInnerHTML={{ __html: IC.play + " Watch" }} />
      </a>
      {list.length > 1 ? (
        <span className="cf-nr-dots" aria-hidden="true">
          {list.map(function (_, i) {
            return <i key={i} className={i === idx ? "is-active" : ""} />;
          })}
        </span>
      ) : null}
    </div>
  );
}

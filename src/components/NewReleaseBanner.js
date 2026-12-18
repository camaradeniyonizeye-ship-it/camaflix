"use client";

/* Floating "New on Camaflix" pill: pops the newest title bottom-right,
   above the mobile bottom bar, holds ~5 seconds, then tucks itself into a
   small bell chip with an unread badge — tap the chip to bring the pill
   back. Dismissible per session; crisp inline SVG only. */

import { useEffect, useRef, useState } from "react";

const IC = {
  close: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  play: '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
  bell: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>'
};

const HOLD_MS = 5000;

export default function NewReleaseBanner({ latestReleases }) {
  const list = Array.isArray(latestReleases) ? latestReleases.filter(function (r) { return r && r.title; }) : [];
  const [open, setOpen] = useState(false);
  const [tucked, setTucked] = useState(false);
  const [idx, setIdx] = useState(0);
  const dismissedRef = useRef(false);
  const holdRef = useRef(null);

  useEffect(function () {
    if (!list.length || dismissedRef.current) return;
    try { if (sessionStorage.getItem("cfNewReleaseDismissed") === "1") { dismissedRef.current = true; return; } } catch (e) {}
    const t = setTimeout(function () { setOpen(true); }, 1200);
    return function () { clearTimeout(t); };
  }, [list.length]);

  /* The pill holds ~5s, then folds into the bell chip instead of floating
     forever. Reopening from the chip re-arms the same hold. */
  useEffect(function () {
    if (!open) return;
    clearTimeout(holdRef.current);
    holdRef.current = setTimeout(function () {
      setOpen(false);
      if (!dismissedRef.current) setTucked(true);
    }, HOLD_MS);
    return function () { clearTimeout(holdRef.current); };
  }, [open, idx]);

  useEffect(function () {
    if (!open || list.length < 2) return;
    const t = setInterval(function () { setIdx(function (i) { return (i + 1) % list.length; }); }, 6000);
    return function () { clearInterval(t); };
  }, [open, list.length]);

  if (!list.length) return null;
  const r = list[Math.min(idx, list.length - 1)];

  function dismiss() {
    dismissedRef.current = true;
    setOpen(false);
    setTucked(false);
    try { sessionStorage.setItem("cfNewReleaseDismissed", "1"); } catch (e) {}
  }

  function reopen() {
    setTucked(false);
    setOpen(true);
  }

  if (!open) {
    if (!tucked) return null;
    return (
      <button
        type="button"
        className="cf-nr-bell"
        onClick={reopen}
        aria-label={"New on Camaflix: " + r.title}
        dangerouslySetInnerHTML={{ __html: IC.bell + '<span class="cf-nr-bell-badge">' + list.length + "</span>" }}
      />
    );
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

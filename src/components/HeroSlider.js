"use client";

/* oshakurfilms.com-style homepage hero: unclipped 3-poster track (clickable
   prev/next posters), 36px edge arrows, centered metadata stack with a
   side-by-side 2-column Watch Now / Trailer button grid, indicator pills,
   6-second auto-advance (paused on hover / hidden tab / open modal), and
   40px-threshold touch swipe. Trailer opens an in-page modal — the old
   server-rendered hero's openHeroTrailer() was never defined anywhere. */

import { useCallback, useEffect, useRef, useState } from "react";

const IC = {
  crown: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg>',
  play: '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>',
  film: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M7 4v16M17 4v16M2 9h5M2 15h5M17 9h5M17 15h5"/></svg>',
  mic: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/></svg>',
  close: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};

function initialsOf(name) {
  return String(name || "").trim().split(/\s+/).slice(0, 2)
    .map(function (w) { return (w[0] || "").toUpperCase(); }).join("") || "C";
}

export default function HeroSlider({ slides }) {
  const list = Array.isArray(slides) ? slides : [];
  const n = list.length;
  const [idx, setIdx] = useState(0);
  const [trailer, setTrailer] = useState(null);
  const hoverRef = useRef(false);
  const trailerRef = useRef(false);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const touchEndX = useRef(0);
  const [cycle, setCycle] = useState(0);

  const advance = useCallback(function (d) {
    setIdx(function (i) { return (i + d + n) % n; });
  }, [n]);

  useEffect(function () {
    if (n < 2) return;
    const t = setInterval(function () {
      if (!hoverRef.current && !trailerRef.current && !(typeof document !== "undefined" && document.hidden)) {
        setIdx(function (i) { return (i + 1) % n; });
      }
    }, 6000);
    return function () { clearInterval(t); };
  }, [n, cycle]);

  useEffect(function () {
    trailerRef.current = !!trailer;
    if (!trailer) return;
    const onKey = function (e) { if (e.key === "Escape") setTrailer(null); };
    document.addEventListener("keydown", onKey);
    return function () { document.removeEventListener("keydown", onKey); };
  }, [trailer]);

  /* Share the active hero poster with the global ambient backdrop
     (src/components/GlobalAmbientBackdrop.js) so every route glows with the
     same blurred artwork. */
  useEffect(function () {
    const cur = list[Math.min(idx, n - 1)];
    const p = cur && cur.poster ? String(cur.poster) : "";
    if (!p) return;
    try { window.localStorage.setItem("cf_active_hero_poster", p); } catch (e) { /* storage unavailable */ }
    try { window.dispatchEvent(new CustomEvent("cf-hero-poster-change", { detail: p })); } catch (e) { /* no-op */ }
  }, [idx, n, list]);

  if (!n) return null;
  trailerRef.current = !!trailer;
  const s = list[Math.min(idx, n - 1)];

  return (
    <section
      className="hero-section"
      aria-roledescription="carousel"
      aria-label="Featured titles"
      onMouseEnter={function () { hoverRef.current = true; }}
      onMouseLeave={function () { hoverRef.current = false; }}
      onTouchStart={function (e) {
        touchStartX.current = e.touches[0].clientX;
        touchStartY.current = e.touches[0].clientY;
        touchEndX.current = e.touches[0].clientX;
      }}
      onTouchMove={function (e) {
        touchEndX.current = e.touches[0].clientX;
      }}
      onTouchEnd={function () {
        const dx = touchStartX.current - touchEndX.current;
        if (Math.abs(dx) > 40) {
          advance(dx > 0 ? 1 : -1);
          setCycle(function (c) { return c + 1; });
        }
      }}
    >
      <div
        className="hero-backdrop"
        style={{ backgroundImage: s.poster ? 'url("' + s.poster + '")' : "none" }}
        aria-hidden="true"
      />
      <div className="hero-backdrop-fade" aria-hidden="true" />
      <div className="hero-posters">
        <button type="button" className="hero-poster-prev" onClick={function () { advance(-1); }} aria-label="Previous slide">
          <img src={list[(idx - 1 + n) % n].poster} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
        </button>
        <a className="hero-poster-center" href={s.href} aria-label={"Watch " + s.title}>
          <img key={idx} src={s.poster} alt={s.title + " poster"} decoding="async" fetchPriority="high" referrerpolicy="no-referrer" />
        </a>
        <button type="button" className="hero-poster-next" onClick={function () { advance(1); }} aria-label="Next slide">
          <img src={list[(idx + 1) % n].poster} alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" />
        </button>
        <button type="button" className="hero-arrow hero-arrow-prev" onClick={function () { advance(-1); }} aria-label="Previous slide">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg>
        </button>
        <button type="button" className="hero-arrow hero-arrow-next" onClick={function () { advance(1); }} aria-label="Next slide">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6" /></svg>
        </button>
      </div>

      <div className="hero-meta-stack">
        <div className="hero-pills">
          <span className="hero-pill hero-pill-featured" dangerouslySetInnerHTML={{ __html: IC.crown + " Featured" }} />
          {s.genre ? <span className="hero-pill hero-pill-genre">{s.genre}</span> : null}
          {s.season ? <span className="hero-pill hero-pill-season">{s.season}</span> : null}
        </div>
        <h1 className="hero-title">{s.title}</h1>
        {s.sub ? <p className="hero-sub">{s.sub}</p> : null}
        {s.dub ? (
          <a className="hero-dub" href={s.dub.href}>
            {s.dub.img
              ? <img className="dub-avatar" src={s.dub.img} alt={s.dub.name} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
              : <span className="dub-avatar dub-avatar-fb" role="img" aria-label={s.dub.name} dangerouslySetInnerHTML={{ __html: IC.mic + "<i>" + initialsOf(s.dub.name) + "</i>" }} />}
            <span>{s.dub.name}</span>
          </a>
        ) : null}
        {s.desc ? <p className="hero-desc">{s.desc}</p> : null}
        <div className="hero-btn-grid">
          <a className="watch" href={s.href} dangerouslySetInnerHTML={{ __html: IC.play + " Watch Now" }} />
          {s.trailerEmbed
            ? <button type="button" className="trailer-btn" onClick={function () { setTrailer(s); }} dangerouslySetInnerHTML={{ __html: IC.film + " Trailer" }} />
            : null}
        </div>
        {n > 1 ? (
          <div className="hero-slide-pills" role="tablist" aria-label="Featured slides">
            {list.map(function (_, i) {
              return (
                <button
                  key={i}
                  type="button"
                  className={"hero-slide-pill" + (i === idx ? " is-active" : "")}
                  aria-label={"Slide " + (i + 1)}
                  aria-current={i === idx ? "true" : "false"}
                  onClick={function () { setIdx(i); }}
                />
              );
            })}
          </div>
        ) : null}
      </div>

      {trailer ? (
        <div className="hero-trailer-modal" role="dialog" aria-modal="true" aria-label={trailer.title + " trailer"}
          onClick={function (e) { if (e.target === e.currentTarget) setTrailer(null); }}>
          <div className="hero-trailer-box">
            <button type="button" className="hero-trailer-close" onClick={function () { setTrailer(null); }} aria-label="Close trailer" dangerouslySetInnerHTML={{ __html: IC.close }} />
            <div className="hero-trailer-frame">
              <iframe src={trailer.trailerEmbed} title={trailer.title + " trailer"} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

"use client";

/* Global fixed ambient backdrop: the active homepage hero poster, blurred,
   shared behind every route. HeroSlider.js saves the active poster to
   localStorage and dispatches "cf-hero-poster-change"; this layer listens and
   updates live, so navigating to /movies, /vip, /watch/... keeps the same
   softened glow behind the whole app. Purely decorative: fixed, z-index 0,
   pointer-events none. */

import { useEffect, useState } from "react";

export default function GlobalAmbientBackdrop({ defaultPoster }) {
  const [posterUrl, setPosterUrl] = useState(defaultPoster || "");

  useEffect(function () {
    try {
      const saved = window.localStorage.getItem("cf_active_hero_poster");
      if (saved) setPosterUrl(saved);
    } catch (e) { /* private mode: just keep the server default */ }
    function onHeroChange(e) {
      const p = e && e.detail ? String(e.detail) : "";
      if (p) setPosterUrl(p);
    }
    window.addEventListener("cf-hero-poster-change", onHeroChange);
    return function () { window.removeEventListener("cf-hero-poster-change", onHeroChange); };
  }, []);

  return (
    <div className="cf-global-ambient" aria-hidden="true">
      {posterUrl ? (
        <div
          className="cf-global-ambient-img"
          style={{ backgroundImage: 'url("' + posterUrl + '")' }}
        />
      ) : null}
      <div className="cf-global-ambient-overlay" />
    </div>
  );
}

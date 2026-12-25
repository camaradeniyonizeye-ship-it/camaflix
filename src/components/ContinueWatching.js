"use client";

import { useEffect, useState } from "react";

const PROGRESS_KEY = "camaflix_progress_v1";
const CATALOG_KEY = "camaflix_movies_cache_v6";

function readStorage(key, fallback) {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) || "null");
    return value == null ? fallback : value;
  } catch (e) {
    return fallback;
  }
}

function slugify(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function titleKey(value) {
  return String(value || "").trim().toLowerCase();
}

function posterFor(row) {
  const raw = String((row && (row.img || row.poster)) || "").trim();
  if (!raw) return "/icon-192.png";
  if (typeof window.posterUrl === "function") return window.posterUrl(raw, 400);
  return raw.replace(/image\.tmdb\.org\/t\/p\/original\//i, "image.tmdb.org/t/p/w500/");
}

function watchHref(row, fallbackTitle) {
  const slug = slugify(row && row.title) || slugify(fallbackTitle) || String((row && row.id) || "");
  if (!slug) return "";
  if (String((row && row.type) || "").toLowerCase() === "series") {
    const episodes = row && Array.isArray(row.episodes) ? row.episodes : [];
    const first = episodes.slice().sort(function (a, b) {
      return (parseInt(a && (a.num || a.episode), 10) || 0) - (parseInt(b && (b.num || b.episode), 10) || 0);
    })[0];
    const season = parseInt(first && first.season, 10) || 1;
    const num = parseInt(first && (first.num || first.episode), 10) || 1;
    return "/watch/tv/" + slug + "/" + season + "/" + num;
  }
  return "/watch/" + slug;
}

function buildItems() {
  const progress = readStorage(PROGRESS_KEY, {});
  const cached = readStorage(CATALOG_KEY, []);
  const rows = Array.isArray(cached) ? cached : (cached && Array.isArray(cached.items) ? cached.items : []);
  const byTitle = new Map();
  rows.forEach(function (row) {
    if (!row || !row.title) return;
    const titles = [row.title].concat(Array.isArray(row.watchAliases) ? row.watchAliases : []);
    titles.forEach(function (title) {
      const key = titleKey(title);
      if (key && !byTitle.has(key)) byTitle.set(key, row);
    });
  });
  return Object.keys(progress || {}).map(function (title) {
    const state = progress[title] || {};
    const position = Number(state.p) || 0;
    const duration = Number(state.d) || 0;
    if (!title || position <= 0 || duration <= 0) return null;
    const row = byTitle.get(titleKey(title));
    const href = watchHref(row, title);
    if (!href) return null;
    return {
      title: (row && row.title) || title,
      href: href,
      image: posterFor(row),
      percent: Math.max(1, Math.min(100, Math.round((position / duration) * 100))),
      updated: Number(state.ts) || 0
    };
  }).filter(Boolean).sort(function (a, b) { return b.updated - a.updated; }).slice(0, 10);
}

export default function ContinueWatching() {
  const [items, setItems] = useState([]);

  useEffect(function () {
    function refresh() { setItems(buildItems()); }
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("pageshow", refresh);
    return function () {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("pageshow", refresh);
    };
  }, []);

  if (!items.length) return null;
  return (
    <section className="continue-watching" aria-label="Continue Watching">
      <div className="continue-head">
        <h2>Continue Watching</h2>
        <span>On this device</span>
      </div>
      <div className="continue-row">
        {items.map(function (item) {
          return (
            <a className="continue-card" href={item.href} key={item.href + item.title}>
              <span className="continue-poster">
                <img src={item.image} alt={item.title + " poster"} width={160} height={240} loading="lazy" decoding="async" referrerpolicy="no-referrer" />
                <span className="continue-progress" aria-hidden="true"><span style={{ width: item.percent + "%" }} /></span>
              </span>
              <b>{item.title}</b>
              <small>{item.percent}% watched</small>
            </a>
          );
        })}
      </div>
    </section>
  );
}

"use client";
/* CatalogGridLoadMore — oshakurfilms.com-style Load More for the SSR catalog
   grids on /movies, /series and /umusobanuzi/[slug].

   The first page of cards stays 100% server-rendered (fast paint, SEO). This
   client island portals into the placeholder div the SSR builder emits
   (#catalogLoadMore), shows "Showing X of Y" progress and a crimson Load More
   button that appends the next batch of cards into #catalogGrid without ever
   resetting scroll position. A <noscript> Next Page link keeps crawlers able
   to follow paginated URLs. */

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function slugify(t) {
  return String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
function watchPath(m) {
  const slug = slugify(m && m.title) || String((m && m.id) || "");
  return (m && m.type) === "series" ? "/watch/tv/" + slug + "/1/1" : "/watch/" + slug;
}
function timeAgo(m) {
  const t = Date.parse((m && (m.updated_at || m.created_at)) || "");
  if (!t || isNaN(t)) return "";
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const mins = Math.floor(s / 60);
  if (mins < 60) return mins === 1 ? "1 minute ago" : mins + " minutes ago";
  const h = Math.floor(mins / 60);
  if (h < 24) return h === 1 ? "1 hour ago" : h + " hours ago";
  const d = Math.floor(h / 24);
  if (d === 1) return "1 day ago";
  if (d < 7) return d + " days ago";
  const w = Math.floor(d / 7);
  if (d < 30) return w === 1 ? "last week" : w + " weeks ago";
  const mo = Math.floor(d / 30);
  if (mo === 1) return "last month";
  if (mo < 12) return mo + " months ago";
  const y = Math.floor(d / 365);
  return y === 1 ? "last year" : y + " years ago";
}
function genreTag(m) {
  const g = String((m && m.genre) || "").split(",")[0].trim();
  return g ? '<span class="genre-tag">' + esc(g.toUpperCase()) + "</span>" : "";
}
function countPill(m) {
  if (!m) return "";
  const eps = Array.isArray(m.episodes) ? m.episodes : [];
  const filmIco = '<svg viewBox="0 0 24 24" width="12" height="12" fill="#e50914" aria-hidden="true"><path d="M18 3v2h-2V3H8v2H6V3H4v18h2v-2h2v2h8v-2h2v2h2V3h-2zM8 17H6v-2h2v2zm0-4H6v-2h2v2zm0-4H6V7h2v2zm10 8h-2v-2h2v2zm0-4h-2v-2h2v2zm0-4h-2V7h2v2z"/></svg>';
  if ((m.type || "") === "series") {
    const n = eps.length || parseInt(m.episodes, 10) || 0;
    return n ? '<span class="cf-count-pill">' + filmIco + esc(n === 1 ? "1 Episode" : n + " Episodes") + "</span>" : "";
  }
  if (eps.length >= 2) {
    const p = String((eps[0] && eps[0].part) || "");
    if (p === "A" || p === "1" || eps[0].part === 1) {
      return '<span class="cf-count-pill">' + filmIco + esc(eps.length === 1 ? "1 Part" : eps.length + " Parts") + "</span>";
    }
  }
  return "";
}
function cardHtml(m) {
  const title = (m && m.title) || "";
  const safeTitle = String(title).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  const fresh = !!Date.parse((m && (m.created_at || m.added_at)) || "") && Date.now() - Date.parse(m.created_at || m.added_at) < 7 * 86400000;
  const rating = Math.round(((m && m.rating) || 8.9) * 10) / 10;
  const star = '<svg class="ic" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" style="vertical-align:-2px"><polygon points="12 2 15 9 22 9.3 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9.3 9 9" fill="currentColor" stroke="none"/></svg>';
  const heart = '<svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M12 21C7 16.5 2 13 2 8.5 2 5.4 4.4 3 7.5 3c1.8 0 3.4.9 4.5 2.3C13.1 3.9 14.7 3 16.5 3 19.6 3 22 5.4 22 8.5c0 4.5-5 8-10 12.5z"/></svg>';
  const meta = [m.year ? esc(String(m.year)) : "", esc(String((m && m.country) || "").trim()),
    (m && m.genre) ? '<span class="meta-genre">' + esc(String(m.genre).split(",")[0].trim()) + "</span>" : ""].filter(Boolean).join(" \u2022 ");
  const sub = [String((m && m.dubber) || "").trim(), timeAgo(m)].filter(Boolean).join(" \u2022 ");
  return '<a class="card' + (fresh ? " fresh-card" : "") + '" href="' + esc(watchPath(m)) + '">\n' +
    (fresh ? '<span class="row-tag new">NEW</span>\n    ' : "") +
    '<span class="rating-badge">' + star + " " + rating + "</span>\n" +
    '<span class="fav-btn" role="button" aria-label="Shyira kuri My List" data-fav="' + esc(title).replace(/"/g, "&quot;") + '" onclick="event.preventDefault();event.stopPropagation();toggleFav(\'' + safeTitle + '\',event)">' + heart + "</span>\n" +
    '<span class="card-poster">' + genreTag(m) + '<img src="' + esc((m && m.img) || "/icon-192.png") + '" alt="' + esc(title) + ' poster" width="500" height="750" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=\'/icon-192.png\'">' + countPill(m) + "</span>\n" +
    "<h3>" + esc(title) + "</h3>\n<p>" + meta + "</p>\n" +
    (sub ? '<p class="card-sub">' + esc(sub) + "</p>\n" : "") +
    "</a>";
}

const SPINNER = '<svg class="cf-lm-spin" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9" /></svg>';

export default function CatalogGridLoadMore({
  mountId = "catalogLoadMore",
  type = "all",
  filters = {},
  pageSize = 24,
  totalCount,
  initialCount,
  nextPageHref,
}) {
  const [mount, setMount] = useState(null);
  const [total, setTotal] = useState(0);
  const [shown, setShown] = useState(0);
  const [loading, setLoading] = useState(false);

  useEffect(function () {
    const el = document.getElementById(mountId);
    if (!el) return;
    setMount(el);
    const t = totalCount != null ? Number(totalCount) : parseInt(el.getAttribute("data-total"), 10) || 0;
    const i = initialCount != null ? Number(initialCount) : parseInt(el.getAttribute("data-initial"), 10) || 0;
    setTotal(t);
    setShown(i);
  }, [mountId, totalCount, initialCount]);

  async function loadMore() {
    if (loading || !total || shown >= total) return;
    setLoading(true);
    try {
      const el = mount || document.getElementById(mountId);
      const interp = filters.interpreter || (el && el.getAttribute("data-interpreter")) || "";
      const qs = new URLSearchParams({ type: type, offset: String(shown), limit: String(pageSize) });
      if (filters.genre) qs.set("genre", filters.genre);
      if (interp) qs.set("interpreter", interp);
      if (filters.year) qs.set("year", filters.year);
      if (filters.q) qs.set("q", filters.q);
      if (filters.sort && filters.sort !== "recent") qs.set("sort", filters.sort);
      const r = await fetch("/api/catalog?" + qs.toString(), { headers: { accept: "application/json" } });
      const j = await r.json().catch(function () { return {}; });
      const items = Array.isArray(j.items) ? j.items : [];
      if (items.length) {
        const grid = document.getElementById("catalogGrid") ||
          (el && el.previousElementSibling && el.previousElementSibling.classList.contains("grid") ? el.previousElementSibling : null);
        if (grid) grid.insertAdjacentHTML("beforeend", items.map(cardHtml).join(""));
      }
      setShown(function (s) { return s + items.length; });
      if (Number.isFinite(j.total) && j.total > 0) setTotal(j.total);
    } catch (e) {
      /* keep the button so the visitor can retry */
    } finally {
      setLoading(false);
    }
  }

  if (!mount || !total || shown === 0) return null;
  const done = shown >= total;
  return createPortal(
    <div className="cf-loadmore">
      <p className="cf-lm-progress">Showing {Math.min(shown, total)} of {total}</p>
      {!done ? (
        <button
          type="button"
          className="cf-lm-btn"
          onClick={loadMore}
          disabled={loading}
          dangerouslySetInnerHTML={{
            __html: loading
              ? SPINNER + " Loading more..."
              : '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.5v14m0 0l-6-6m6 6l6-6"/></svg> Load More',
          }}
        />
      ) : null}
      {nextPageHref ? (
        <noscript>
          <a className="cf-lm-next" href={nextPageHref}>Next Page</a>
        </noscript>
      ) : null}
    </div>,
    mount
  );
}

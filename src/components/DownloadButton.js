"use client";

import React from "react";
import { buildWorkerUrl } from "../../lib/worker-client.js";

/* Locked in-code default so downloads never depend on a platform env var being
   active during the build; NEXT_PUBLIC_DOWNLOAD_WORKER_URL still overrides
   (lib/worker-client.js reads the same env var). */
const DEFAULT_WORKER_URL = "https://mp4-proxy.camaradeniyonizeye.workers.dev";

export default function DownloadButton({
  videoUrl,
  title = "video",
  className = "",
}) {
  if (!videoUrl) return null;

  const workerBase = (
    process.env.NEXT_PUBLIC_DOWNLOAD_WORKER_URL || DEFAULT_WORKER_URL
  ).replace(/\/$/, "");

  const safeTitle =
    String(title || "video")
      .replace(/[^a-zA-Z0-9 _.-]/g, "")
      .trim() || "video";

  const downloadHref = buildWorkerUrl(videoUrl, safeTitle, workerBase);

  return (
    <a
      href={downloadHref}
      download={`${safeTitle}.mp4`}
      /* rel="noopener" ONLY — noreferrer strips the Referer, and the Worker's
         hotlink lock 403s any request without a Camaflix Referer/Origin. */
      rel="noopener"
      className={`btn-download ${className}`.trim()}
    >
      <svg
        xmlns="http://w3.org"
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
        <polyline points="7 10 12 15 17 10" />
        <line x1="12" y1="15" x2="12" y2="3" />
      </svg>
      <span>Download</span>
    </a>
  );
}

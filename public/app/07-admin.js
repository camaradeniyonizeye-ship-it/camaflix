/* OWNER PORTAL UI — moved here from 04-portal so visitors never download
   portal markup: 07-admin only loads on the standalone /admin.html page. */
/* OWNER PORTAL — moved out of index.html so it never appears in the page
   source visitors see (Ctrl+U). The markup is injected into the DOM only at
   the moment an owner path opens it: the #owner-cama hash or 5 logo taps.
   Actions stay PIN-protected (unlockAdmin). */
const OWNER_PORTAL_HTML = `
<div id="ownerPortal" class="page">
  <div id="adminLockBox" class="admin-lock">
    <div style="margin-bottom:8px">${icon("lock", 34)}</div>
    <h2>Owner Access</h2>
    <p style="color:#999;font-size:13px;margin-top:6px">Open with your fingerprint or your PIN — whichever is faster right now.</p>
    <p id="bioLockHint" style="display:none;color:#22c55e;font-size:13px;margin-top:8px;font-weight:700">${icon("shield", 13)} Fingerprint lock is ON — your passkey syncs across your devices via iCloud / Google.</p>
    ${bioWidgetPairHtml()}
    <p id="bioAuthMsg" style="display:none;color:#ef4444;font-size:12.5px;font-weight:700;margin:10px 0 0"></p>
    <button class="watch" id="bioRegisterDeviceBtn" style="display:none;width:100%;justify-content:center;margin-top:8px" onclick="bioRegisterThisDevice()">Register this device's fingerprint</button>
    <button class="watch" id="bioUnlockBtn" style="display:none;width:100%;justify-content:center;margin-top:8px" onclick="unlockBio()">${icon("shield", 14)} Unlock with fingerprint</button>
    <div id="adminPinWrap" style="margin-top:8px">
      <input type="password" id="adminPinInput" placeholder="••••" onkeydown="if(event.key==='Enter')unlockAdmin()">
      <button class="watch" style="width:100%;justify-content:center" onclick="unlockAdmin()">Unlock with PIN</button>
    </div>
    <p id="adminPinError" style="color:#ff4d4d;font-size:12px;margin-top:10px;display:none">Wrong PIN.</p>
  </div>

  <div id="adminDashboard" class="admin-wrap" style="display:none">
    <div class="admin-header">
      <div>
        <small style="color:#ff2d2d;font-weight:800;letter-spacing:1.5px">PRIVATE CONTROL PANEL</small>
        <h1 style="font-size:26px;margin-top:2px">CamaFlix Owner Portal</h1>
      </div>
      <div style="display:flex;gap:10px">
        <button class="ghost" onclick="window.location.href='studio.html'">${icon("film", 13)} Open Studio</button>
        <button class="ghost" onclick="show('home')">← View Site</button>
        <button class="btn-del" onclick="lockAdmin()">${icon("lock", 13)} Lock</button>
      </div>
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;background:#111;border:1px solid #222;border-radius:10px;padding:10px 14px;margin-bottom:14px;flex-wrap:wrap">
      <div style="font-size:13px;color:#ccc">${icon("shield", 14)} Biometric lock (fingerprint / Face ID) — opens with any enrolled print: <b id="bioLockStatus" style="color:#777">OFF</b></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="ghost" id="bioAddBtn" style="display:none" onclick="bioEnroll()">Add another fingerprint</button>
        <button class="ghost" id="bioLockBtn" onclick="toggleBioLock()">Enable biometric lock</button>
      </div>
    </div>
    <div class="bio-widgets" id="bioWidgetsDash" style="margin:0 0 14px"></div>

    <div class="admin-tabs">
      <button class="admin-tab active" onclick="switchAdminTab('tabUpload',this)">${icon("plus", 13)} Publish to Cloud</button>
      <button class="admin-tab" onclick="switchAdminTab('tabManage',this)">${icon("film", 13)} Cloud Movies (<span id="tabMovieCount">0</span>)</button>
      <button class="admin-tab" onclick="switchAdminTab('tabDubbers',this)">${icon("mic", 13)} Interpreters (<span id="tabDubberCount">0</span>)</button>
      <button class="admin-tab" onclick="switchAdminTab('tabVip',this)">${icon("gem", 13)} VIP Subscribers Tracker (<span id="vipCountBadge">0</span>)</button>
      <button class="admin-tab" onclick="switchAdminTab('tabGrants',this)">${icon("shield", 13)} Permissions & Grants</button>
      <button class="admin-tab" onclick="switchAdminTab('tabAds',this)">${icon("megaphone", 13)} Ads Manager (<span id="adCountBadge">0</span>)</button>
      <button class="admin-tab" onclick="switchAdminTab('tabComments',this)">${icon("chat", 13)} Comments Dashboard (<span id="cmDashCount">0</span>)</button>
      <button class="admin-tab" onclick="switchAdminTab('tabActivity',this)">${icon("chart", 13)} Activity Log</button>
      <button class="admin-tab" onclick="switchAdminTab('tabLinks',this)">${icon("link", 13)} Direct Links</button>
    </div>

    <!-- INSTANT SEARCH INDEXING (compact, always visible in Owner Portal) -->
    <div style="background:#141414;border:1px solid #242424;border-radius:14px;padding:14px 16px;margin:14px 0 4px">
      <b style="display:block;margin-bottom:8px">${icon("zap", 14)} Instant Search Indexing</b>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <input type="url" id="manual-index-url" placeholder="Paste full movie or interpreter URL..." style="flex:1;min-width:220px">
        <button type="button" id="manual-index-btn" class="watch" style="width:auto;min-height:42px" onclick="runManualIndex()">Index Now</button>
      </div>
      <div id="manual-index-status" style="font-size:12px;margin-top:6px;color:#888"></div>
    </div>

    <!-- AVIF POSTER PIPELINE (bulk conversion sweep) -->
    <div style="background:#141414;border:1px solid #242424;border-radius:14px;padding:14px 16px;margin:14px 0 4px">
      <b style="display:block;margin-bottom:8px">${icon("cloud", 14)} AVIF Posters (self-hosted, ~20 KB each)</b>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <button type="button" id="avif-sweep-btn" class="watch" style="width:auto;min-height:42px" onclick="runAvifSweep()">Convert next batch</button>
        <span style="font-size:12px;color:#888">Republishes every hotlinked poster as a 600\u00d7900 AVIF in Supabase Storage \u2014 originals stay backed up in backup_img. Each click converts a time-budgeted batch; repeat until it says all done.</span>
      </div>
      <div id="avif-sweep-status" style="font-size:12px;margin-top:6px;color:#888"></div>
    </div>

    <!-- DATABASE HYGIENE & AUTO-REPAIR (batched 7-point audit via /api/admin/db-hygiene) -->
    <div style="background:#141418;border:1px solid #26262e;border-radius:14px;padding:14px 16px;margin:14px 0 4px">
      <b style="display:block;margin-bottom:8px">${icon("bug", 14)} Database Hygiene &amp; Auto-Repair</b>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <select id="hygiene-table">
          <option value="movies">Movies</option>
          <option value="series">Series</option>
        </select>
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:12px;color:#ccc;cursor:pointer">
          <input type="checkbox" id="hygiene-check-links"> Verify Poster, Trailer &amp; Stream Liveness
        </label>
        <button type="button" id="btn-hygiene-preview" class="ghost" style="width:auto;min-height:42px" onclick="runDbHygiene('preview')">${icon("search", 13)} Preview Fixes (Dry Run)</button>
        <button type="button" id="btn-hygiene-apply" class="watch" style="width:auto;min-height:42px" onclick="runDbHygiene('apply')">${icon("zap", 13)} Auto-Clean &amp; Repair All</button>
      </div>
      <div id="hygiene-progress-wrap" style="font-size:12px;margin-top:8px;color:#888">Scanned 0 of 0 \u2022 Repaired: 0 \u2022 Dead Links: 0</div>
      <div style="max-height:340px;overflow-y:auto;margin-top:8px;display:none;border:1px solid #26262e;border-radius:8px" id="hygiene-results-wrap">
        <table id="hygiene-results-table" style="width:100%;border-collapse:collapse;font-size:12px;color:#ddd">
          <thead>
            <tr style="position:sticky;top:0;background:#141418;text-align:left">
              <th style="padding:6px 8px;border-bottom:1px solid #26262e">Title</th>
              <th style="padding:6px 8px;border-bottom:1px solid #26262e">Field</th>
              <th style="padding:6px 8px;border-bottom:1px solid #26262e">Before</th>
              <th style="padding:6px 8px;border-bottom:1px solid #26262e">After</th>
              <th style="padding:6px 8px;border-bottom:1px solid #26262e">Link Status</th>
            </tr>
          </thead>
          <tbody></tbody>
        </table>
      </div>
    </div>

    <!-- TRIM TITLES (bulk dubber/price-junk removal via /api/admin trim_titles) -->
    <div style="background:#141418;border:1px solid #26262e;border-radius:14px;padding:14px 16px;margin:14px 0 4px">
      <b style="display:block;margin-bottom:4px">${icon("sparkles", 14)} Trim Titles (Bulk)</b>
      <div style="font-size:12px;color:#999;margin-bottom:10px">Renames catalog rows whose titles carry an interpreter name or price tag ("Beast by Gaheza" &rarr; "Beast", "John Wick 4 Rocky 500 Frw" &rarr; "John Wick 4"). Season numbers and Part letters are kept. Renames propagate to every mirror server; watch URLs are unaffected. Scan first, review, then apply.</div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <button type="button" id="btn-trim-preview" class="ghost" style="width:auto;min-height:42px" onclick="runTrimTitles('preview')">${icon("search", 13)} Scan Titles</button>
        <button type="button" id="btn-trim-apply" class="watch" style="width:auto;min-height:42px" onclick="runTrimTitles('apply')">${icon("zap", 13)} Apply Renames</button>
      </div>
      <div id="trim-progress-wrap" style="font-size:12px;margin-top:8px;color:#888">Not scanned yet.</div>
      <div style="max-height:340px;overflow-y:auto;margin-top:8px;display:none;border:1px solid #26262e;border-radius:8px" id="trim-results-wrap">
        <table id="trim-results-table" style="width:100%;border-collapse:collapse;font-size:12px;color:#ddd">
          <thead>
            <tr style="position:sticky;top:0;background:#141418;text-align:left">
              <th style="padding:6px 8px;border-bottom:1px solid #26262e">Table</th>
              <th style="padding:6px 8px;border-bottom:1px solid #26262e">Before</th>
              <th style="padding:6px 8px;border-bottom:1px solid #26262e">After</th>
              <th style="padding:6px 8px;border-bottom:1px solid #26262e">Status</th>
            </tr>
          </thead>
          <tbody></tbody>
        </table>
      </div>
    </div>

    <!-- TAB 8: BULK DIRECT-LINK IMPORT & SOURCE AUDIT -->
    <div id="tabLinks" class="admin-panel">
      <form class="quick-form" onsubmit="importDirectLinks(event)">
        <div>
          <label>Bulk direct links — one per line: <b>Movie Title | URL</b> (also accepts <b>Title =&gt; URL</b>, <b>Title -&gt; URL</b>, or TAB). Direct .mp4/.mkv/.webm links play fast-start, fully seekable, no third-party host.</label>
          <textarea id="bulkLinksInput" rows="8" placeholder="Other Mommy | https://example.com/movie.mp4&#10;Runner | https://example.com/runner.mp4"></textarea>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="watch" type="submit">${icon("link", 13)} Import Links to Cloud</button>
          <button class="ghost" type="button" onclick="auditSources()">${icon("activity", 13)} Audit All Sources</button>
        </div>
      </form>
      <div id="bulkLinksResult" style="margin-top:14px"></div>
    </div>

    <!-- TAB 1: PUBLISH TO CLOUD WITH 2-PART MOVIE & WHATSAPP AUTO-SHARE -->
    <div id="tabUpload" class="admin-panel active">
      <form class="quick-form" id="publishForm" onsubmit="adminQuickPublish(event)">
        <!-- Hidden input for edit ID -->
        <input type="hidden" id="editMovieId" value="">
        <div>
          <label>1. Title & Interpreter (e.g. "Let's Fight Ghost - Rocky Kimomo" or any new interpreter name)</label>
          <input id="qTitle" placeholder="e.g. The Shadow - New Dubber Name" required>
          <div style="display:flex;gap:8px;align-items:center;margin-top:6px;flex-wrap:wrap">
            <button type="button" id="tmdbFetchBtn" class="ghost" onclick="fetchTmdb4K()" style="padding:7px 14px;font-size:12.5px">${icon("film", 13)} Fetch TMDB 4K</button>
            <button type="button" id="tmdbNextMatchBtn" class="ghost" onclick="fetchTmdb4K(true)" title="Wrong movie brought? Fetch the next TMDB match, or paste a themoviedb.org link / id in the title box" style="padding:7px 14px;font-size:12.5px">${icon("refresh", 13)} Next match</button>
            <button type="button" id="daddyFetchBtn" class="ghost" onclick="fetchDaddyM()" title="Paste a daddymfilms.com/watch/... link (or just the slug) in the title box, then fetch its title, dubber, poster, trailer and video links" style="padding:7px 14px;font-size:12.5px">${icon("download", 13)} Fetch from Daddy M</button>
            <span id="daddyFetchStatus" style="color:#25D366;font-size:12px"></span>
            <button type="button" id="posterRefreshBtn" class="ghost" onclick="refreshAllPosters()" style="padding:7px 14px;font-size:12.5px">${icon("refresh", 13)} Refresh All Posters (TMDB)</button>
            <span id="tmdbFetchStatus" style="color:#25D366;font-size:12px"></span>
            <span id="posterRefreshStatus" style="color:#25D366;font-size:12px"></span>
            <button type="button" id="daddyMissingBtn" class="ghost" onclick="daddyMissingCheck()" title="Compare Daddy M's full catalog (670+ titles) with CamaFlix and list everything you are missing, newest first" style="padding:7px 14px;font-size:12.5px">${icon("search", 13)} What am I missing?</button>
            <button type="button" id="daddyImportAllBtn" class="ghost" onclick="daddyImportAll()" title="Import every missing Daddy M title straight into Supabase with poster, description, trailer, dubber and video links" style="display:none;padding:7px 14px;font-size:12.5px">${icon("download", 13)} Import all missing</button>
            <span id="daddyMissingStatus" style="color:#25D366;font-size:12px"></span>
          </div>
          <div id="daddyMissingBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
          <div style="margin-top:10px;border-top:1px dashed #333;padding-top:10px">
            <b style="color:#ffcc00;font-size:13px">${icon("globe", 14)} Unified scan — all sources</b>
            <p style="color:#999;font-size:12px;margin:6px 0 10px">One staged queue over every source (priority: <b>Daddy M → Agasobanuye Now → Oshakur → KinyaFilms → Agasobanuye Live → Agasobanuye Films → NCD TV</b>), then ONE audit pass over the combined pool: news/promo drop, cross-source dedup on title + interpreter, episode parenting, dubber standardization, typo fixes, 18+ tags, part merges. The first source wins the primary link; the rest are backup mirrors. Diffed against your live library in a single missing list.</p>
            <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px">
              <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#ccc;cursor:pointer"><input type="checkbox" id="allsrc-daddym" checked onchange="allSourcesRender()"> Daddy M</label>
              <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#ccc;cursor:pointer"><input type="checkbox" id="allsrc-agasnow" checked onchange="allSourcesRender()"> Agasobanuye Now</label>
              <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#ccc;cursor:pointer"><input type="checkbox" id="allsrc-oshakur" checked onchange="allSourcesRender()"> Oshakur Films</label>
              <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#ccc;cursor:pointer"><input type="checkbox" id="allsrc-kinyafilms" checked onchange="allSourcesRender()"> KinyaFilms</label>
              <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#ccc;cursor:pointer"><input type="checkbox" id="allsrc-agaslive" checked onchange="allSourcesRender()"> Agasobanuye Live</label>
              <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#ccc;cursor:pointer"><input type="checkbox" id="allsrc-agasfilms" checked onchange="allSourcesRender()"> Agasobanuye Films</label>
              <label style="display:inline-flex;align-items:center;gap:4px;font-size:12px;color:#ccc;cursor:pointer"><input type="checkbox" id="allsrc-ncdtv" checked onchange="allSourcesRender()"> NCD TV</label>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px">
              <button type="button" id="allsrcScanBtn" class="ghost" onclick="allSourcesScan(this)" title="Staged queue over every checked source, one combined audit pass, one unified missing list with cross-source mirrors" style="padding:7px 14px;font-size:12.5px">${icon("zap", 13)} Scan & Audit All Sources</button>
              <span id="allsrcStatus" style="color:#25D366;font-size:12px"></span>
            </div>
            <div id="allsrcBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
          </div>
          <div style="margin-top:10px;border-top:1px dashed #333;padding-top:10px">
            <b style="color:#ffcc00;font-size:13px">${icon("globe", 14)} Oshakur Films import</b>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px">
              <button type="button" id="oshakurScanBtn" class="ghost" onclick="oshakurScan()" title="Scan Oshakur Films’ full catalog (2,700+ titles) against your library" style="padding:7px 14px;font-size:12.5px">${icon("globe", 13)} Scan Oshakur Films</button>
              <button type="button" class="ghost" onclick="oshakurAudit(this)" title="Full audit of the scan results: news/promo drop, episode parenting, dubber standardization, typo fixes, 18+ tagging, part merges + dead-link deletion" style="padding:7px 14px;font-size:12.5px">${icon("sparkles", 13)} Audit & Proof Links</button>
              <button type="button" id="oshakurImportAllBtn" class="ghost" onclick="oshakurImportAll()" style="display:none;padding:7px 14px;font-size:12.5px">${icon("download", 13)} Import all missing</button>
              <span id="oshakurStatus" style="color:#25D366;font-size:12px"></span>
            </div>
            <div id="oshakurBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
          </div>
          <div style="margin-top:10px;border-top:1px dashed #333;padding-top:10px">
            <b style="color:#ffcc00;font-size:13px">${icon("bug", 14)} Agasobanuye Now import</b>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px">
              <button type="button" id="agasnowScanBtn" class="ghost" onclick="agasnowScan()" title="Scan Agasobanuye Now’s full catalog (2,973 movies + 713 series) against your library" style="padding:7px 14px;font-size:12.5px">${icon("bug", 13)} Scan Agasobanuye Now</button>
              <button type="button" class="ghost" onclick="agasnowAudit(this)" title="Full audit of the scan results: news/promo drop, parenting, dubbers, typos, 18+ tags, part merges + dead-link deletion" style="padding:7px 14px;font-size:12.5px">${icon("sparkles", 13)} Audit & Proof Links</button>
              <button type="button" id="agasnowImportAllBtn" class="ghost" onclick="agasnowImportAll()" style="display:none;padding:7px 14px;font-size:12.5px">${icon("download", 13)} Import all missing</button>
              <button type="button" id="agasnowUpdatesBtn" class="ghost" onclick="agasnowCheckUpdates(this)" style="display:none;padding:7px 14px;font-size:12.5px">${icon("refresh", 13)} Check new episodes</button>
              <button type="button" id="agasnowServersBtn" class="ghost" onclick="agasnowBackfillServers(this)" style="padding:7px 14px;font-size:12.5px">${icon("gem", 13)} Backfill Server 2 + VIP</button>
              <span id="agasnowStatus" style="color:#25D366;font-size:12px"></span>
            </div>
            <div id="agasnowBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
          </div>
          <div style="margin-top:10px;border-top:1px dashed #333;padding-top:10px">
            <b style="color:#ffcc00;font-size:13px">${icon("globe", 14)} More sources import</b>
            <p style="color:#999;font-size:12px;margin:6px 0 10px">KinyaFilms \u2022 Agasobanuye Live \u2022 Agasobanuye Films \u2022 NCD TV. Scan against your library, then import \u2014 every title is TMDB-verified at import (year, genres, poster, trailer) before it reaches the DB.</p>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px">
              <button type="button" id="kinyafilmsScanBtn" class="ghost" onclick="newSrcScan('kinyafilms')" title="Scan KinyaFilms' full catalog (790+ titles, Bunny embed streams)" style="padding:7px 14px;font-size:12.5px">${icon("film", 13)} Scan KinyaFilms</button>
              <button type="button" class="ghost" onclick="newSrcAudit('kinyafilms', this)" title="Full audit of the scan results + dead-link deletion" style="padding:7px 14px;font-size:12.5px">${icon("sparkles", 13)} Audit & Proof Links</button>
              <button type="button" id="kinyafilmsImportAllBtn" class="ghost" onclick="newSrcImportAll('kinyafilms')" style="display:none;padding:7px 14px;font-size:12.5px">${icon("download", 13)} Import all missing</button>
              <span id="kinyafilmsStatus" style="color:#25D366;font-size:12px"></span>
            </div>
            <div id="kinyafilmsBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px">
              <button type="button" id="agasliveScanBtn" class="ghost" onclick="newSrcScan('agaslive')" title="Scan Agasobanuye Live's WordPress catalog (1,400+ posts)" style="padding:7px 14px;font-size:12.5px">${icon("tv", 13)} Scan Agasobanuye Live</button>
              <button type="button" class="ghost" onclick="newSrcAudit('agaslive', this)" title="Full audit of the scan results + dead-link deletion" style="padding:7px 14px;font-size:12.5px">${icon("sparkles", 13)} Audit & Proof Links</button>
              <button type="button" id="agasliveImportAllBtn" class="ghost" onclick="newSrcImportAll('agaslive')" style="display:none;padding:7px 14px;font-size:12.5px">${icon("download", 13)} Import all missing</button>
              <span id="agasliveStatus" style="color:#25D366;font-size:12px"></span>
            </div>
            <div id="agasliveBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px">
              <button type="button" id="agasfilmsScanBtn" class="ghost" onclick="newSrcScan('agasfilms')" title="Scan Agasobanuye Films' catalog (2,100+ watch pages)" style="padding:7px 14px;font-size:12.5px">${icon("play", 13)} Scan Agasobanuye Films</button>
              <button type="button" class="ghost" onclick="newSrcAudit('agasfilms', this)" title="Full audit of the scan results + dead-link deletion" style="padding:7px 14px;font-size:12.5px">${icon("sparkles", 13)} Audit & Proof Links</button>
              <button type="button" id="agasfilmsImportAllBtn" class="ghost" onclick="newSrcImportAll('agasfilms')" style="display:none;padding:7px 14px;font-size:12.5px">${icon("download", 13)} Import all missing</button>
              <span id="agasfilmsStatus" style="color:#25D366;font-size:12px"></span>
            </div>
            <div id="agasfilmsBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px">
              <button type="button" id="ncdtvScanBtn" class="ghost" onclick="newSrcScan('ncdtv')" title="Scan NCD TV's catalog (890+ titles)" style="padding:7px 14px;font-size:12.5px">${icon("zap", 13)} Scan NCD TV</button>
              <button type="button" class="ghost" onclick="newSrcAudit('ncdtv', this)" title="Full audit of the scan results + dead-link deletion" style="padding:7px 14px;font-size:12.5px">${icon("sparkles", 13)} Audit & Proof Links</button>
              <button type="button" id="ncdtvImportAllBtn" class="ghost" onclick="newSrcImportAll('ncdtv')" style="display:none;padding:7px 14px;font-size:12.5px">${icon("download", 13)} Import all missing</button>
              <span id="ncdtvStatus" style="color:#25D366;font-size:12px"></span>
            </div>
            <div id="ncdtvBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
          </div>
        </div>
        <div style="margin-top:14px;border-top:1px dashed #333;padding-top:12px">
          <b style="color:#ffcc00;font-size:13px">${icon("sparkles", 14)} Library Cleanup</b>
          <p style="color:#999;font-size:12px;margin:6px 0 10px">Run in this order: <b>1)</b> Clean titles → <b>2)</b> Fix types (TMDB) → <b>3)</b> Merge standalone episodes → <b>4)</b> Fix years &amp; genres (TMDB, ~6-10 min for the first run) → <b>5)</b> Refresh All Posters → <b>6)</b> Delete exact duplicates → <b>7)</b> Remove near-duplicate titles (same film spelled differently, e.g. "Don't Move" / "Dont Move"). Safe to re-run any time — already-fixed rows are skipped.</p>
          <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center">
            <button type="button" class="ghost" onclick="libraryCleanTitles()" style="padding:7px 14px;font-size:12.5px">${icon("sparkles", 13)} Clean titles (strip dubber names)</button>
            <button type="button" class="ghost" onclick="libraryFixTypes()" style="padding:7px 14px;font-size:12.5px">${icon("dna", 13)} Fix types (TMDB live check)</button>
            <button type="button" class="ghost" onclick="libraryAiCheck()" style="padding:7px 14px;font-size:12.5px">${icon("globe", 13)} AI fact-check (Gemini)</button>
            <button type="button" class="ghost" onclick="libraryMergeEpisodes()" style="padding:7px 14px;font-size:12.5px">${icon("play", 13)} Merge standalone episodes</button>
            <button type="button" class="ghost" onclick="libraryFixMeta()" style="padding:7px 14px;font-size:12.5px">${icon("dna", 13)} Fix years &amp; genres (TMDB)</button>
            <button type="button" class="ghost" onclick="libraryDeleteDupes()" style="padding:7px 14px;font-size:12.5px">${icon("trash", 13)} Delete exact duplicates</button>
            <button type="button" class="ghost" onclick="libraryDedup()" style="padding:7px 14px;font-size:12.5px">${icon("dna", 13)} Remove near-duplicate titles</button>
            <button type="button" class="ghost" onclick="libraryLinkReset()" style="padding:7px 14px;font-size:12.5px">${icon("download", 13)} Content check &amp; reset broken links</button>
            <span id="libCleanStatus" style="color:#25D366;font-size:12px"></span>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">
          <div>
            <label>2. Content Category</label>
            <select id="qType" onchange="toggleEpisodeInputs()">
              <option value="movie" selected>Movie</option>
              <option value="series">Series (Multiple Episodes)</option>
            </select>
          </div>
          <div id="moviePartsToggleWrap">
            <label>2B. Does this movie have multiple parts?</label>
            <select id="qHasTwoParts" onchange="toggleMoviePartsInputs();generatePartInputs()">
              <option value="no" selected>No — Single Full Movie</option>
              <option value="yes">Yes — 2, 3, 4... parts (Part A, B, C...)</option>
            </select>
          </div>
        </div>
        <div class="admin-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px">
          <div>
            <label>3. Release Year</label>
            <input type="number" id="qYear" value="2026" required>
          </div>
          <div>
            <label>4. Country</label>
            <select id="qCountry" onchange="toggleNewCountryInput()"></select>
            <div id="newCountryWrap" style="display:none;margin-top:10px">
              <label>4B. New Country Name</label>
              <input id="qNewCountryInput" placeholder="Type the new country name...">
            </div>
            <div style="margin-top:10px">
              <label>4C. Additional Countries (dropdown)</label>
              <div id="qExtraCountries" class="multi-dd">
                <button type="button" class="multi-dd-btn" onclick="toggleMultiDd(event,'qExtraCountries')"><span class="multi-dd-label">Select…</span><span class="multi-dd-caret">▾</span></button>
                <div class="multi-dd-panel"></div>
              </div>
            </div>
          </div>
          <div>
            <label>5. Genre</label>
            <select id="qGenre" onchange="toggleNewGenreInput()"></select>
            <div id="newGenreWrap" style="display:none;margin-top:10px">
              <label>5B. New Genre Name</label>
              <input id="qNewGenreInput" placeholder="Type the new genre name...">
            </div>
            <div style="margin-top:10px">
              <label>5C. Additional Genres (dropdown)</label>
              <div id="qExtraGenres" class="multi-dd">
                <button type="button" class="multi-dd-btn" onclick="toggleMultiDd(event,'qExtraGenres')"><span class="multi-dd-label">Select…</span><span class="multi-dd-caret">▾</span></button>
                <div class="multi-dd-panel"></div>
              </div>
            </div>
          </div>
        </div>

        <!-- SINGLE MOVIE LINKS -->
        <div id="movieSingleLinkFields">
          <div style="margin-bottom:12px">
            <label>6. Server 1 Link (Google Drive, Mega, MediaFire, or universal link)</label>
            <input id="qDrive" placeholder="https://...">
          </div>
          <div style="margin-bottom:12px">
            <label>6B. Server 2 Link / Backup (Optional)</label>
            <input id="qTelegram" placeholder="https://...">
          </div>
          <div>
            <label>6C. Optional Download Link (Overrides auto-generated link)</label>
            <input id="qDownloadOverride" placeholder="https://...">
          </div>
        </div>

        <!-- 2-PART MOVIE LINKS (PART A & PART B) -->
        <div id="movieTwoPartsFields" style="display:none;background:#181818;padding:16px;border-radius:10px;border:1px solid #ffcc00">
          <label style="color:#ffcc00;font-size:14px;margin-bottom:10px">${icon("film", 14)} Multi-Part Movie Links (Part A, B, C...)</label>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
            <input type="number" id="qPartCount" placeholder="Number of parts" min="2" max="26" value="2" oninput="generatePartInputs()" style="width:160px;background:#0c0c0c;border:1px solid #333;color:#fff;padding:8px;border-radius:6px;font-size:13px">
            <small style="color:#aaa;font-size:12px">2 = the old Part A &amp; Part B. Part boxes appear automatically — up to 26 parts.</small>
          </div>
          <div id="dynamicPartInputs" style="display:flex;flex-direction:column;gap:10px;max-height:340px;overflow-y:auto"></div>
        </div>
        
        <!-- SERIES EPISODES GENERATOR -->
        <div id="seriesEpisodesSection" style="display:none;background:#181818;padding:14px;border-radius:10px;border:1px solid #333">
          <label style="color:#ffcc00;font-size:14px">${icon("tv", 14)} Series Episode Generator</label>
          <p style="color:#aaa;font-size:12px;margin-bottom:8px">Enter number of episodes. Input boxes will appear automatically!</p>
          <div style="display:flex;gap:10px;margin-bottom:10px">
            <input type="number" id="qEpCount" placeholder="Number of episodes" min="1" max="100" value="1" oninput="generateEpisodeInputs()">
          </div>
          <div id="dynamicEpisodeInputs" style="display:flex;flex-direction:column;gap:8px;max-height:220px;overflow-y:auto"></div>
        </div>

        <div style="background:#2a2410;border:1px solid #ffcc00;padding:14px;border-radius:10px">
          <label style="color:#ffcc00;display:flex;align-items:center;gap:10px;cursor:pointer;font-size:14px">
            <input type="checkbox" id="qComingSoon" style="width:18px;height:18px" onchange="toggleTrailerInput()">
            Coming Soon — translation not out yet (hides links, shows a Coming Soon page)
          </label>
          <div id="qTrailerWrap" style="display:block;margin-top:10px">
            <label>${icon("film", 13)} Trailer Link — REQUIRED for every title (plays the ▶ Trailer button; also feeds the CamaFlix Trailers site)</label>
            <input id="qTrailerUrl" placeholder="https://youtube.com/watch?v=... — paste a YouTube trailer link for EVERY movie">
          </div>
        </div>

        <div>
          <label>7. Poster Image</label>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
            <input type="file" id="qPosterFile" accept="image/*" onchange="uploadPosterFile(this.files[0])">
            <span id="qPosterUploadStatus" style="color:#25D366;font-size:12px"></span>
          </div>
          <p style="color:#aaa;font-size:12px;margin:4px 0 8px">Pick an image file (or paste an image with Ctrl+V into the link box) — it compresses and uploads to your cloud automatically. You can still paste an image link instead.</p>
          <input id="qPoster" placeholder="https://..." required onpaste="handlePosterPaste(event)" oninput="onPosterInput()">
          <img id="qPosterPreview" alt="Poster preview" style="display:none;width:92px;border-radius:8px;border:1px solid #333;margin-top:8px" referrerpolicy="no-referrer">
        </div>
        <div>
          <label>8. VIP HD Links (optional — VIP devices only; enter one link per line: a 2-part movie needs 2 links, a series needs one link per episode)</label>
          <textarea id="qVipLink" rows="3" placeholder="https://... (Part 1 / Episode 1)\\nhttps://... (Part 2 / Episode 2)"></textarea>
        </div>
        <div>
          <label>9. Description</label>
          <textarea id="qDesc" rows="3" placeholder="Enter movie or series storyline..." required></textarea>
        </div>
        
        <div style="background:#142218;border:1px solid #25D366;padding:14px;border-radius:10px">
          <label style="color:#25D366;display:flex;align-items:center;gap:8px;cursor:pointer">
            <input type="checkbox" id="shareToWhatsApp" checked style="width:18px;height:18px">
            <img src="/whatsapp-icon.png" alt="WhatsApp" class="wa-icon"> Automatically share the movie link (poster shows as the WhatsApp preview card) & caption to WhatsApp Channel on publish
          </label>
        </div>

        <div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap">
          <button type="submit" class="watch" id="publishSubmitBtn">${icon("cloud", 14)} Publish Live to Cloud</button>
          <button type="button" class="ghost" id="cancelEditBtn" style="display:none" onclick="resetPublishForm()">Cancel Edit</button>
          <span id="uploadSuccessMsg" style="color:#25D366;font-size:13px;font-weight:600;display:none">${icon("check", 13)} Published live to Cloud!</span>
        </div>
      </form>
    </div>

    <!-- TAB 2: MANAGE CLOUD CATALOG -->
    <div id="tabManage" class="admin-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
        <b>All Movies & Series in Database</b>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="watch" style="padding:8px 16px;font-size:13px" onclick="syncLocalMoviesToCloud(this)">${icon("upload", 13)} Sync Local Movies to Cloud</button>
          <button class="ghost" onclick="loadMoviesFromCloud()">${icon("refresh", 13)} Refresh Database</button>
        </div>
      </div>
      <input id="adminMoviesSearch" placeholder="Search a movie to update — title, interpreter, year, country, genre..." oninput="renderAdminMoviesList()" style="width:100%;box-sizing:border-box;margin-bottom:10px">
      <div id="adminMovieFilters" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
        <select id="adminFilterType" onchange="renderAdminMoviesList()" style="flex:1;min-width:110px">
          <option value="">Type: All</option>
          <option value="movie">Movies</option>
          <option value="series">Series</option>
        </select>
        <select id="adminFilterDubber" onchange="renderAdminMoviesList()" style="flex:1;min-width:140px">
          <option value="">Interpreter: All</option>
        </select>
        <select id="adminFilterGenre" onchange="renderAdminMoviesList()" style="flex:1;min-width:120px">
          <option value="">Genre: All</option>
        </select>
        <select id="adminFilterStatus" onchange="renderAdminMoviesList()" style="flex:1;min-width:130px">
          <option value="">Status: All</option>
          <option value="available">Available</option>
          <option value="soon">Coming Soon</option>
          <option value="parts">Has Parts (A/B)</option>
        </select>
        <select id="adminSort" onchange="renderAdminMoviesList()" style="flex:1;min-width:120px">
          <option value="new">Sort: Newest</option>
          <option value="old">Sort: Oldest</option>
          <option value="az">Sort: A → Z</option>
        </select>
        <button class="ghost" onclick="resetAdminMovieFilters()" style="font-size:12.5px">${icon("x", 12)} Clear</button>
      </div>
      <div id="adminMoviesCount" style="color:#888;font-size:12px;margin:-6px 0 10px"></div>
      <div class="admin-list" id="adminMoviesList"></div>
    </div>

    <!-- TAB 3: MANAGE & ADD NEW INTERPRETERS (DUBBERS) -->
    <div id="tabDubbers" class="admin-panel">
      <form class="quick-form" onsubmit="adminAddDubber(event)" style="margin-bottom:20px">
        <b style="color:#ffcc00;font-size:15px">${icon("mic", 14)} Add &amp; Save New Interpreter (Dubber) &amp; Updatable Profile</b>
        <p style="color:#999;font-size:12px">Any new interpreter saved here is stored permanently on your site, added to the catalog filters, and gets their own updatable profile page.</p>
        <div class="admin-grid" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px">
          <div>
            <label>Interpreter Name (e.g. "B The Great" or "Dylan Kabaka")</label>
            <input id="newDubberName" placeholder="Enter interpreter name..." required>
          </div>
          <div>
            <label>Profile Photo URL (Optional)</label>
            <input id="newDubberImg" placeholder="https://...">
          </div>
        </div>
        <div>
          <label>Short Bio / Description</label>
          <input id="newDubberBio" placeholder="e.g. Rwandan Kinyarwanda movie interpreter on CamaFlix.">
        </div>
        <div style="display:flex;gap:12px;align-items:center">
          <button type="submit" id="dubberSubmitBtn" class="watch" style="padding:10px 18px;font-size:13px">+ Save / Update Interpreter</button>
          <span id="dubberSavedMsg" style="color:#25D366;font-size:13px;font-weight:600;display:none">${icon("check", 13)} Interpreter saved to site!</span>
        </div>
      </form>

      <div style="margin-bottom:20px;border:1px dashed #333;border-radius:12px;padding:14px">
        <b style="color:#ffcc00;font-size:14px">${icon("link", 14)} Merge Duplicate Interpreters</b>
        <p style="color:#999;font-size:12px;margin:6px 0 10px">If the same person appears twice under different spellings, merge them: every movie moves to the surviving interpreter (nothing is lost) and the duplicate profile is removed from the roster.</p>
        <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center">
          <select id="dubMergeFrom" style="max-width:220px"></select>
          <span style="color:#999;font-size:13px">${icon("arrow-right", 13)}</span>
          <select id="dubMergeTo" style="max-width:220px"></select>
          <button type="button" class="ghost" onclick="mergeDubbers()" style="padding:7px 14px;font-size:12.5px">${icon("link", 13)} Merge</button>
          <span id="dubMergeStatus" style="color:#25D366;font-size:12px"></span>
        </div>
      </div>

      <input id="adminDubbersSearch" placeholder="Search an interpreter to edit — name or bio..." oninput="renderAdminDubbersList()" style="width:100%;box-sizing:border-box;margin-bottom:10px">
      <div id="adminDubbersCount" style="color:#888;font-size:12px;margin:-6px 0 10px"></div>
      <div class="admin-list" id="adminDubbersList"></div>
    </div>

    <!-- TAB 4: VIP TRACKER -->
    <div id="tabVip" class="admin-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
        <b>${icon("gem", 14)} Active VIP Subscribers Tracker</b>
        <button class="watch" style="padding:8px 16px;font-size:13px" onclick="openAddVipModal()">+ Add VIP Subscriber</button>
      </div>
      <div class="table-box">
        <table>
          <thead>
            <tr>
              <th>Subscriber Name / Phone</th>
              <th>Pass Type</th>
              <th>Amount Paid</th>
              <th>Expiry Date</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="vipTableBody"></tbody>
        </table>
      </div>
      <div style="background:#181818;border:1px solid #333;border-radius:10px;padding:14px;margin:18px 0 14px">
        <b style="color:#ffcc00;font-size:14px">${icon("card", 14)} VIP Pass Tokens</b>
        <p style="color:#999;font-size:12px;margin:6px 0 10px">Generate a token for a paying customer and send it on WhatsApp. The pass starts counting the moment the customer activates it, then auto-expires and leaves the Active list.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <select id="vipTokenPlan" style="min-height:42px">
            <option value="1">Daily Pass — 500 RWF (1 Day)</option>
            <option value="7">Weekly Pass — 1,500 RWF (7 Days)</option>
            <option value="30" selected>Monthly VIP — 3,000 RWF (30 Days)</option>
            <option value="90">Quarterly Pro — 8,000 RWF (90 Days)</option>
            <option value="365">Annual Ultra — 12,000 RWF (1 Year)</option>
          </select>
          <input id="vipTokenCustomer" placeholder="Customer name / phone (optional)" style="flex:1;min-width:180px;min-height:42px">
          <button class="watch" style="padding:10px 16px;font-size:13px" onclick="generateVipToken()">${icon("card", 13)} Generate Token</button>
        </div>
      </div>
      <div class="table-box">
        <table>
          <thead>
            <tr>
              <th>Token Code</th>
              <th>Customer</th>
              <th>Pass</th>
              <th>Status</th>
              <th>Device</th>
              <th>Send</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="vipTokenTableBody"></tbody>
        </table>
      </div>
    </div>

    <!-- TAB 5: PERMISSIONS & GRANTS -->
    <div id="tabGrants" class="admin-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
        <b>Database Access Grants & Roles</b>
        <button class="watch" style="padding:8px 16px;font-size:13px" onclick="openGrantModal()">+ Grant Access</button>
      </div>
      <div class="table-box">
        <table>
          <thead>
            <tr>
              <th>Grantee / User</th>
              <th>Role / Permission</th>
              <th>Assigned Date</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody id="grantTableBody"></tbody>
        </table>
      </div>
    </div>

    <!-- TAB 6: ADS MANAGER -->
    <div id="tabAds" class="admin-panel">
      <b style="display:block;margin-bottom:14px">${icon("megaphone", 14)} Manage Home Page Ads</b>
      <div class="quick-form" style="margin-bottom:20px">
        <form id="adForm" onsubmit="saveAd(event)">
          <input id="adTitle" placeholder="Ad title (e.g. MTN Rwanda — Bundle Deals)" required maxlength="80">
          <textarea id="adText" rows="2" placeholder="Ad text shown under the title (optional)" maxlength="200"></textarea>
          <input id="adImg" placeholder="Ad image URL (optional)" maxlength="500">
          <div class="admin-grid" style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <input id="adBtnLabel" placeholder="Button label (e.g. Shop Now)" maxlength="40">
            <input id="adBtnUrl" placeholder="Button link URL (https://...)" maxlength="500">
          </div>
          <label style="font-size:13px;color:#aaa;display:flex;align-items:center;gap:8px;cursor:pointer">
            <input type="checkbox" id="adActive" checked style="width:auto"> Active (visible on home page)
          </label>
          <div style="display:flex;gap:10px;align-items:center">
            <button type="submit" class="watch" id="adSaveBtn" style="padding:10px 20px;font-size:13px">+ Save Ad</button>
            <button type="button" class="ghost" id="adCancelBtn" onclick="cancelAdEdit()" style="display:none;padding:10px 16px;font-size:13px">${icon("x", 12)} Cancel Edit</button>
          </div>
        </form>
      </div>
      <div class="admin-list" id="adsList"></div>
    </div>

    <!-- TAB: ADMIN COMMENTS -->
    <div id="tabComments" class="admin-panel">
      <b style="display:block;margin-bottom:6px">\U0001F4CC Global Pinned Comment</b>
      <p style="font-size:12px;color:#999;margin-bottom:14px">Shows at the very top of the comments on EVERY movie and series page \u2014 including titles uploaded later. Saving deletes the previous pinned comment(s) first so there is always exactly one. The phone number in the text becomes a clickable red link automatically.</p>
      <div class="quick-form">
        <textarea id="globalPinnedText" rows="2" maxlength="400" placeholder="Abantu bashaka kudushyigikira (Agafanta) MoMo yacu ni 1599372 (Camarade)"></textarea>
        <button type="button" class="watch" onclick="saveGlobalPinnedComment()" style="padding:10px 20px;font-size:13px">\U0001F4CC Save Pinned Comment</button>
        <button type="button" class="admin-tab" onclick="syncLocalCommentsToCloud()" style="padding:10px 20px;font-size:13px">\u2b06\ufe0f Sync local comments to cloud</button>
      </div>
      <b style="display:block;margin:22px 0 8px">${icon("chat", 14)} All visitor comments — read &amp; delete</b>
      <p style="font-size:12px;color:#999;margin-bottom:10px">Every comment posted on the site, newest first, grouped by movie. Tap a movie to open its comments, delete anything you don’t like.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <input id="cmDashSearch" placeholder="Search comment, name or movie..." onkeydown="if(event.key==='Enter'){event.preventDefault();renderCommentsDashboard();}" style="flex:1;min-width:220px">
        <button type="button" class="watch" onclick="renderCommentsDashboard()" style="padding:10px 20px;font-size:13px">${icon("refresh", 13)} Refresh</button>
      </div>
      <p id="cmDashSummary" style="font-size:12px;color:#999;margin-bottom:10px"></p>
      <div class="admin-list" id="cmDashList"></div>
    </div>

    <!-- TAB 7: ACTIVITY LOG -->
    <div id="tabActivity" class="admin-panel">
      <div class="admin-list" id="adminLogsList"></div>
    </div>
  </div>
</div>`;
function ensureOwnerPortal(){
if(document.getElementById("ownerPortal"))return;
try{
var t=document.createElement("template");
t.innerHTML=OWNER_PORTAL_HTML.trim();
var portalEl=t.content.firstElementChild;
/* Standalone /admin.html has no show() page switcher: styles.css hides every
   .page until it carries .active, so the injected portal must start visible. */
portalEl.classList.add("active");
var footerEl=document.querySelector("footer");
if (footerEl && footerEl.parentNode) footerEl.parentNode.insertBefore(portalEl, footerEl);
else document.body.appendChild(portalEl);
try{syncGenreDropdowns();}catch(e){}
try{syncCountryDropdowns();}catch(e){}
try{populateDubberDropdown();}catch(e){}
try{toggleNewGenreInput();}catch(e){}
try{var gp=document.getElementById("globalPinnedText");if(gp&&!gp.value.trim())gp.value=((typeof GLOBAL_PIN_ROW!=="undefined"&&GLOBAL_PIN_ROW&&GLOBAL_PIN_ROW.text)||(typeof DEFAULT_PINNED_TEXT==="string"?DEFAULT_PINNED_TEXT:""))||"";}catch(e){}
try{if(typeof restoreIndexState==="function")restoreIndexState();}catch(e){}
try{toggleNewCountryInput();}catch(e){}
}catch(e){}
}

// ADMIN PORTAL & CLOUD SYNC

/* ===== Owner Portal biometric lock (WebAuthn platform authenticator) =====
   Additional device-local security ON TOP of the Owner PIN: once enabled,
   unlocking the portal needs the PIN AND a successful fingerprint / Face ID /
   Windows Hello verification (userVerification: "required") on the enrolled
   device. Devices without biometrics or without a secure context simply keep
   the PIN-only flow. The credential never leaves the device. */
const BIO_KEY = "camaflix_owner_bio";

function b64uToBuf(s) {
  const b64 = (s + "===".slice((s.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(b64);
  const buf = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) buf[i] = raw.charCodeAt(i);
  return buf;
}

function bufToB64u(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function bioRandBytes(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

function bioSupported() {
  try { return !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext); } catch (eBioSup) { return false; }
}

/* ===== Cross-device passkey sync + biometric status widget =====
   The passkeys_enabled flag and every registered WebAuthn credential live in
   Supabase (admin_passkeys / admin_settings) behind /api/admin/passkeys, so
   enabling the lock on the PC is instantly visible on the phone. The rings
   below are pure presentation: idle pulse, scan line, verified glow, and a
   red shake on failure with haptic feedback. */
const BIO_SERVER_CACHE = "camaflix_owner_bio_server";
let _bioServerState = null;
let _bioPlatformOk = false;
let _bioWidgetBusy = false;

function bioDeviceName() {
  try {
    const ua = navigator.userAgentData || null;
    const p = (ua && ua.platform) || navigator.platform || "";
    const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
    const label = String(p || (isPhone ? "Phone" : "Desktop")).trim() || "Device";
    return (isPhone ? label + " (mobile)" : label).slice(0, 120);
  } catch (eBioDev) { return "Device"; }
}

async function bioSyncFromServer() {
  if (typeof adminPasskeysGet !== "function") return null;
  const st = await adminPasskeysGet();
  if (st && !st.error) {
    _bioServerState = { enabled: !!st.enabled, passkeys: Array.isArray(st.passkeys) ? st.passkeys : [] };
    try { localStorage.setItem(BIO_SERVER_CACHE, JSON.stringify({ enabled: _bioServerState.enabled, passkeys: _bioServerState.passkeys, at: Date.now() })); } catch (eBioCache) {}
  } else {
    try {
      const c = JSON.parse(localStorage.getItem(BIO_SERVER_CACHE) || "null");
      if (c) _bioServerState = { enabled: !!c.enabled, passkeys: Array.isArray(c.passkeys) ? c.passkeys : [] };
    } catch (eBioCache2) {}
  }
  /* The lock just turned ON remotely (e.g. enabled on the PC): drop any
     session unlock this device still holds. */
  if (bioLockEnabled() && typeof isAdminUnlocked !== "undefined" && isAdminUnlocked) {
    isAdminUnlocked = false;
    try { sessionStorage.removeItem("camaflix_admin_auth"); } catch (eBioRe) {}
  }
  refreshBioUI();
  return _bioServerState;
}

function bioServerEnabled() { return !!(_bioServerState && _bioServerState.enabled); }

async function bioDetectPlatform() {
  try { _bioPlatformOk = !!(window.PublicKeyCredential && await window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch (eBioPlat) { _bioPlatformOk = false; }
  if (!_bioWidgetBusy) bioWidgetsIdle();
}

function bioWidgetPairHtml() {
  return '<div class="bio-widgets">' +
    '<div class="bio-widget"><span class="bio-ring bio-idle" data-ring="finger">' + icon("fingerprint", 22) + '</span>' +
    '<span class="bio-label"><b>Fingerprint</b><span data-bio-state="finger">Checking\u2026</span></span></div>' +
    '<div class="bio-widget"><span class="bio-ring bio-face bio-idle" data-ring="face">' + icon("scanface", 22) + '</span>' +
    '<span class="bio-label"><b>Face Lock</b><span data-bio-state="face">Checking\u2026</span></span></div>' +
    "</div>";
}

function bioWidgetSet(which, state, text) {
  const key = which === "Finger" ? "finger" : "face";
  document.querySelectorAll('[data-ring="' + key + '"]').forEach(function (ring) {
    ring.classList.remove("bio-idle", "bio-scan", "bio-ok", "bio-err");
    ring.classList.add("bio-" + state);
    const widget = ring.closest ? ring.closest(".bio-widget") : null;
    if (widget) widget.classList.toggle("bio-err", state === "err");
  });
  if (text) document.querySelectorAll('[data-bio-state="' + key + '"]').forEach(function (el) { el.textContent = text; });
}

function bioWidgetsIdle() {
  _bioWidgetBusy = false;
  if (!bioSupported() || !_bioPlatformOk) {
    bioWidgetSet("Finger", "off", "Not available");
    bioWidgetSet("Face", "off", "Not available");
    return;
  }
  bioWidgetSet("Finger", "idle", "Fingerprint Ready");
  bioWidgetSet("Face", "idle", "Face Lock Ready");
}

function bioWidgetsScan() {
  _bioWidgetBusy = true;
  bioWidgetSet("Finger", "scan", "Scanning\u2026");
  bioWidgetSet("Face", "scan", "Scanning\u2026");
  const m = document.getElementById("bioAuthMsg");
  if (m) m.style.display = "none";
}

function bioWidgetsSuccess() {
  bioWidgetSet("Finger", "ok", "Verified");
  bioWidgetSet("Face", "ok", "Verified");
  try { if (navigator.vibrate) navigator.vibrate([40, 30, 80]); } catch (eBioVib) {}
  setTimeout(bioWidgetsIdle, 2500);
}

function bioWidgetsError(msg) {
  bioWidgetSet("Finger", "err", "Failed");
  bioWidgetSet("Face", "err", "Failed");
  const m = document.getElementById("bioAuthMsg");
  if (m) { m.textContent = msg || "Authentication failed \u2014 try again"; m.style.display = "block"; }
  try { if (navigator.vibrate) navigator.vibrate([120, 60, 120, 60, 180]); } catch (eBioVib2) {}
  setTimeout(bioWidgetsIdle, 2600);
}

async function bioRegisterThisDevice() {
  if (!bioSupported()) { alert("This device has no fingerprint / Face ID sensor or needs a secure (https) connection."); return; }
  const pin = prompt("Type your Owner PIN to register this device's fingerprint:");
  if (!pin) return;
  if (!(await verifyAdminPin(pin))) {
    bioWidgetsError("Authentication failed \u2014 try again");
    alert("Wrong PIN.");
    return;
  }
  try { sessionStorage.setItem("cama_admin_pin", pin); } catch (eBioPin) {}
  await bioEnroll();
}

function bioLockEnabled() {
  try {
    if (bioSupported() && !!(JSON.parse(localStorage.getItem(BIO_KEY) || "null") || {}).credId) return true;
    return bioSupported() && bioServerEnabled();
  } catch (eBioEn) { return false; }
}

/* Multiple fingerprints are supported: every enrollment registers its own
   passkey and any of them can verify (discoverable credentials), so extra
   fingers, other people's devices and synced accounts all work side by side. */
const BIO_MAX_PASSES = 10;

function bioPassList() {
  try {
    const st = JSON.parse(localStorage.getItem(BIO_KEY) || "null");
    if (!st) return [];
    const ids = Array.isArray(st.credIds) ? st.credIds.slice() : [];
    if (st.credId && !ids.includes(st.credId)) ids.push(st.credId);
    return ids.filter(Boolean);
  } catch (eBioList) { return []; }
}

/* Assertion uses DISCOVERABLE credentials (no allowCredentials): any passkey
   registered for this site can verify - the ones synced through iCloud
   Keychain / Google Password Manager / Samsung Pass / Windows Hello, on every
   device signed into the owner's account, plus the "use a phone" QR flow. */
async function bioAssert() {
  if (!bioSupported()) return false;
  try {
    const cred = await navigator.credentials.get({ publicKey: {
      challenge: bioRandBytes(32),
      rpId: location.hostname,
      userVerification: "required",
      timeout: 60000
    }});
    return !!cred;
  } catch (eBioGet) { return false; }
}

async function bioEnroll() {
  if (!bioSupported()) {
    alert("Biometric lock needs a device with fingerprint / Face ID / Windows Hello and a secure (https) connection. This device stays PIN-only.");
    return;
  }
  if (bioPassList().length >= BIO_MAX_PASSES) {
    alert("Maximum " + BIO_MAX_PASSES + " fingerprints reached. Disable the biometric lock and enable it again to start fresh.");
    return;
  }
  try {
    const cred = await navigator.credentials.create({ publicKey: {
      challenge: bioRandBytes(32),
      rp: { name: "CamaFlix Owner Portal", id: location.hostname },
      user: { id: bioRandBytes(16), name: "camaradeniyonizeye@gmail.com", displayName: "CamaFlix Owner (camaradeniyonizeye@gmail.com)" },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
      timeout: 60000,
      attestation: "none"
    }});
    if (!cred) return;
    const ids = bioPassList();
    const newId = bufToB64u(cred.rawId);
    if (!ids.includes(newId)) ids.push(newId);
    localStorage.setItem(BIO_KEY, JSON.stringify({ credId: newId, credIds: ids, enabled: true, date: new Date().toISOString() }));
    /* Persist the credential to Supabase so every device sees it. */
    let syncNote = "";
    if (typeof adminPasskeysPost === "function") {
      const r = await adminPasskeysPost({ action: "register", credential_id: newId, public_key: "", device_name: bioDeviceName() });
      if (r && !r.error) {
        _bioServerState = { enabled: r.enabled !== false, passkeys: Array.isArray(r.passkeys) ? r.passkeys : [] };
      } else {
        syncNote = " (Supabase sync failed: " + ((r && r.error) || "unknown") + " - this device still works via localStorage.)";
        logActivity("Passkey sync to Supabase failed: " + ((r && r.error) || "unknown"));
      }
    }
    logActivity(ids.length > 1 ? ("Fingerprint passkey added (" + ids.length + " enrolled).") : "Biometric lock enabled for the Owner Portal.");
    refreshBioUI();
    alert(ids.length > 1
      ? "Fingerprint passkey added (" + ids.length + " enrolled). Any of them opens the portal - they sync through the Google Password Manager / iCloud Keychain of camaradeniyonizeye@gmail.com." + syncNote
      : "Fingerprint lock ON. The passkey is saved as camaradeniyonizeye@gmail.com - keep it in the Google Password Manager / iCloud Keychain of that same account and it syncs to all your devices. Unlock with one touch, or the PIN if the sensor fails." + syncNote);
  } catch (eBioCreate) {
    alert("Biometric setup was cancelled or is not available on this device. The lock is unchanged.");
  }
}

async function toggleBioLock() {
  if (bioLockEnabled()) {
    if (!confirm("Turn OFF the biometric lock? ALL enrolled fingerprints (" + bioPassList().length + ") will be forgotten and the portal will unlock with the PIN only on this device.")) return;
    localStorage.removeItem(BIO_KEY);
    try { localStorage.removeItem(BIO_SERVER_CACHE); } catch (eBioOff) {}
    if (typeof adminPasskeysPost === "function") {
      const r = await adminPasskeysPost({ action: "set_enabled", enabled: false });
      if (r && !r.error) _bioServerState = { enabled: false, passkeys: Array.isArray(r.passkeys) ? r.passkeys : [] };
      else logActivity("Passkey disable sync to Supabase failed: " + ((r && r.error) || "unknown"));
    }
    logActivity("Biometric lock disabled.");
    refreshBioUI();
    return;
  }
  await bioEnroll();
}

async function disableBioWithPin() {
  const pin = prompt("Type your Owner PIN to disable the biometric lock on this device:");
  if (!pin) return;
  if (!(await verifyAdminPin(pin))) { bioWidgetsError("Authentication failed \u2014 try again"); alert("Wrong PIN."); return; }
  localStorage.removeItem(BIO_KEY);
  try { localStorage.removeItem(BIO_SERVER_CACHE); } catch (eBioOff2) {}
  if (typeof adminPasskeysPost === "function") {
    const r = await adminPasskeysPost({ action: "set_enabled", enabled: false });
    if (r && !r.error) _bioServerState = { enabled: false, passkeys: Array.isArray(r.passkeys) ? r.passkeys : [] };
  }
  logActivity("Biometric lock disabled with Owner PIN.");
  refreshBioUI();
  refreshAdminUI();
  alert("Biometric lock disabled. Unlock the portal with your PIN now.");
}

function refreshBioUI() {
  const on = bioLockEnabled();
  const n = Math.max(bioPassList().length, (_bioServerState && _bioServerState.passkeys || []).length);
  const badge = document.getElementById("bioLockStatus");
  if (badge) { badge.textContent = on ? ("ON \u00b7 " + n + (n === 1 ? " print" : " prints")) : "OFF"; badge.style.color = on ? "#22c55e" : "#777"; }
  const btn = document.getElementById("bioLockBtn");
  if (btn) btn.textContent = on ? "Disable biometric lock" : "Enable biometric lock";
  const addBtn = document.getElementById("bioAddBtn");
  if (addBtn) addBtn.style.display = on ? "inline-block" : "none";
  const hint = document.getElementById("bioLockHint");
  if (hint) hint.style.display = on ? "block" : "none";
  const unlockBtn = document.getElementById("bioUnlockBtn");
  if (unlockBtn) unlockBtn.style.display = on ? "flex" : "none";
  /* Register-this-device shortcut: the lock is ON in Supabase but this
     browser has no credential of its own yet (e.g. first open on a phone). */
  const regBtn = document.getElementById("bioRegisterDeviceBtn");
  if (regBtn) {
    const need = bioSupported() && _bioPlatformOk && bioServerEnabled() && !bioPassList().length;
    regBtn.style.display = need ? "flex" : "none";
  }
  const dash = document.getElementById("bioWidgetsDash");
  if (dash && !dash.childElementCount) dash.innerHTML = bioWidgetPairHtml();
  if (!_bioWidgetBusy) bioWidgetsIdle();
}

let isAdminUnlocked = sessionStorage.getItem("camaflix_admin_auth") === "true" && !bioLockEnabled();

async function unlockAdmin() {
  const entered = document.getElementById("adminPinInput").value.trim();
  if (await verifyAdminPin(entered)) {
    isAdminUnlocked = true;
    sessionStorage.setItem("camaflix_admin_auth", "true");
    try { sessionStorage.setItem("cama_admin_pin", entered); } catch (e) {}
    try { localStorage.setItem("camaflix_owner_device", "1"); } catch (e) {}
    const errEl2 = document.getElementById("adminPinError");
    errEl2.textContent = "Wrong PIN.";
    errEl2.style.display = "none";
    document.getElementById("adminPinInput").value = "";
    logActivity("Admin portal unlocked.");
    refreshAdminUI();
  } else {
    bioWidgetsError("Authentication failed \u2014 try again");
    document.getElementById("adminPinError").style.display = "block";
  }
}

/* Fingerprint-only unlock: one touch opens the portal, like a second screen
   lock. The PIN below stays as a silent backup for sensor failures. */
async function unlockBio() {
  bioWidgetsScan();
  const okBio = await bioAssert();
  if (!okBio) {
    bioWidgetsError("Authentication failed \u2014 try again");
    const errEl = document.getElementById("adminPinError");
    errEl.textContent = "Fingerprint did not pass. Try again or use the PIN below.";
    errEl.style.display = "block";
    return;
  }
  bioWidgetsSuccess();
  isAdminUnlocked = true;
  sessionStorage.setItem("camaflix_admin_auth", "true");
  try { localStorage.setItem("camaflix_owner_device", "1"); } catch (e) {}
  document.getElementById("adminPinError").style.display = "none";
  logActivity("Admin portal unlocked with biometric.");
  refreshAdminUI();
}

function lockAdmin() {
  isAdminUnlocked = false;
  sessionStorage.removeItem("camaflix_admin_auth");
  try { sessionStorage.removeItem("cama_admin_pin"); } catch (e) {}
  logActivity("Admin portal locked.");
  refreshAdminUI();
  show("home");
}

async function notifySearchEngines(movieUrl) {
  if (!movieUrl || !/^https?:\/\//i.test(movieUrl)) return;
  try {
    const pGoogle = fetch("/api/google-index", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: movieUrl })
    }).then(r => r.json()).catch(() => null);
    const pIndexNow = fetch("https://api.indexnow.org/indexnow?url=" + encodeURIComponent(movieUrl) + "&key=camaflix2026key").catch(() => null);
    const [gRes] = await Promise.all([pGoogle, pIndexNow]);
    if (gRes && gRes.ok) logActivity("\u26a1 Search indexing ping sent for " + movieUrl + " (Google accepted).");
    else logActivity("\u26a1 Indexing ping sent for " + movieUrl + " \u2014 Google: " + (gRes && gRes.error ? gRes.error : "no response") + ". IndexNow pinged in parallel.");
  } catch (e) { console.warn("notifySearchEngines failed:", e); }
}

function rememberIndexState(url, text, color) {
  try { sessionStorage.setItem("camaflix_last_index", JSON.stringify({ url: url || "", text: text || "", color: color || "#888", at: Date.now() })); } catch (e) {}
}

function restoreIndexState() {
  const input = document.getElementById("manual-index-url");
  const status = document.getElementById("manual-index-status");
  if (!input && !status) return;
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem("camaflix_last_index") || "null"); } catch (e) {}
  if (!saved) return;
  if (input && !input.value && saved.url) input.value = saved.url;
  if (status) { status.innerText = saved.text || ""; status.style.color = saved.color || "#888"; }
}

async function runManualIndex() {
  const input = document.getElementById("manual-index-url");
  const btn = document.getElementById("manual-index-btn");
  const status = document.getElementById("manual-index-status");
  let raw = (input && input.value.trim()) || "";
  try { raw = absoluteUrl(raw) || raw; } catch (e) {}
  const url = raw || window.location.origin;
  if (input && raw && input.value !== raw) input.value = raw;
  if (btn) btn.disabled = true;
  if (status) { status.innerText = "Submitting to Google & IndexNow..."; status.style.color = "#ccc"; }
  try {
    const pGoogle = fetch("/api/google-index", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url })
    }).then(r => r.json()).catch(err => ({ ok: false, error: err.message }));
    const pIndexNow = fetch("https://api.indexnow.org/indexnow?url=" + encodeURIComponent(url) + "&key=camaflix2026key").catch(() => null);
    const [gRes] = await Promise.all([pGoogle, pIndexNow]);
    if (gRes && gRes.ok) {
      const msg = "Indexed request sent successfully! \u2014 " + url;
      if (status) { status.innerText = msg; status.style.color = "#4ade80"; }
      rememberIndexState(url, msg, "#4ade80");
      logActivity("\u26a1 Manual index request sent: " + url);
    } else {
      const msg = "Error: " + ((gRes && gRes.error) || "Google indexing request failed");
      if (status) { status.innerText = msg; status.style.color = "#f87171"; }
      rememberIndexState(url, msg, "#f87171");
    }
  } catch (err) {
    const msg = "Error: " + err.message;
    if (status) { status.innerText = msg; status.style.color = "#f87171"; }
    rememberIndexState(url, msg, "#f87171");
  }
  if (btn) btn.disabled = false;
}

/* ===== Database Hygiene & Auto-Repair (batched /api/admin/db-hygiene loop) =====
   Walks the whole table in small batches so no function times out,
   updating the progress line and appending every diff row live. mode
   "preview" only reports; "apply" writes the repairs back to Supabase. */
let _hygieneBusy = false;

async function runDbHygiene(mode) {
  if (_hygieneBusy) return;
  const tableSel = document.getElementById("hygiene-table");
  const checkLinks = !!(document.getElementById("hygiene-check-links") || {}).checked;
  const progress = document.getElementById("hygiene-progress-wrap");
  const wrap = document.getElementById("hygiene-results-wrap");
  const tbody = document.querySelector("#hygiene-results-table tbody");
  const btnPreview = document.getElementById("btn-hygiene-preview");
  const btnApply = document.getElementById("btn-hygiene-apply");
  const apply = mode === "apply";

  if (apply && !confirm("Auto-Clean & Repair will write fixed titles, slugs, years, genres, countries, dubbers, posters and trailers back to Supabase. Continue?")) return;

  _hygieneBusy = true;
  if (btnPreview) btnPreview.disabled = true;
  if (btnApply) btnApply.disabled = true;
  if (tbody) tbody.innerHTML = "";
  if (wrap) wrap.style.display = "none";
  if (progress) { progress.style.color = "#ccc"; progress.textContent = "Starting " + (apply ? "repair" : "dry run") + " on " + ((tableSel && tableSel.value) || "movies") + "..."; }

  const totals = { scanned: 0, repaired: 0, dead: 0, saved: 0, dbErrors: 0 };
  let offset = 0;
  let total = null;

  try {
    for (;;) {
      const res = await fetch("/api/admin/db-hygiene", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-pin": _adminPin() },
        body: JSON.stringify({ table: (tableSel && tableSel.value) || "movies", mode: mode, checkLinks: checkLinks, offset: offset, limit: 40 })
      });
      const d = await res.json().catch(function () { return {}; });
      if (!res.ok || d.error) throw new Error(d.error || ("HTTP " + res.status));

      total = Number.isFinite(d.total) ? d.total : total;
      totals.scanned += d.scanned || 0;
      totals.repaired += d.repairedCount || 0;
      totals.saved += d.savedCount || 0;
      totals.dbErrors += d.dbErrors || 0;
      if (progress) progress.textContent = "Scanned " + totals.scanned + " of " + (total == null ? "?" : total) +
        " \u2022 Repaired: " + totals.repaired +
        (apply ? " \u2022 Saved to DB: " + totals.saved + " \u2022 DB Errors: " + totals.dbErrors : "") +
        " \u2022 Dead Links: " + totals.dead;

      if (tbody && Array.isArray(d.changes) && d.changes.length) {
        if (wrap) wrap.style.display = "block";
        d.changes.forEach(function (c) {
          const tr = document.createElement("tr");
          const linkCell = c.field === "error"
            ? "<span style=\"color:#f87171\">write failed</span>"
            : (checkLinks ? "<span style=\"color:#9ca3af\">see row</span>" : "-");
          tr.innerHTML =
            "<td style=\"padding:5px 8px;border-bottom:1px solid #1f1f26\">" + escAdminHtml(c.title) + "</td>" +
            "<td style=\"padding:5px 8px;border-bottom:1px solid #1f1f26\">" + escAdminHtml(c.field) + "</td>" +
            "<td style=\"padding:5px 8px;border-bottom:1px solid #1f1f26;color:#f87171;max-width:180px;word-break:break-all\">" + escAdminHtml(c.before) + "</td>" +
            "<td style=\"padding:5px 8px;border-bottom:1px solid #1f1f26;color:#4ade80;max-width:180px;word-break:break-all\">" + escAdminHtml(c.after) + "</td>" +
            "<td style=\"padding:5px 8px;border-bottom:1px solid #1f1f26\">" + linkCell + "</td>";
          tbody.appendChild(tr);
        });
      }

      if (d.done || !d.scanned) break;
      offset = d.nextOffset;
    }
    if (progress) {
      progress.textContent = "Done \u2014 Scanned " + totals.scanned + " of " + (total == null ? totals.scanned : total) +
        " \u2022 Repaired: " + totals.repaired +
        (apply ? " \u2022 Saved to DB: " + totals.saved + " \u2022 DB Errors: " + totals.dbErrors : "") +
        " \u2022 Dead Links: " + totals.dead + (apply ? "" : " (dry run, nothing written)");
      progress.style.color = totals.dbErrors > 0 ? "#fbbf24" : "#4ade80";
    }
    logActivity("DB hygiene " + (apply ? "apply" : "preview") + ": scanned " + totals.scanned +
      ", repaired " + totals.repaired +
      (apply ? ", saved to DB " + totals.saved + ", db errors " + totals.dbErrors : "") +
      ", dead links " + totals.dead + ".");
  } catch (err) {
    if (progress) { progress.textContent = "Error: " + err.message; progress.style.color = "#f87171"; }
  } finally {
    _hygieneBusy = false;
    if (btnPreview) btnPreview.disabled = false;
    if (btnApply) btnApply.disabled = false;
  }
}

/* ===== Trim Titles (bulk dubber/price-junk removal via /api/admin trim_titles)
   Scan previews every catalog row whose title would change; Apply loops
   bounded rename batches (server re-scans per call, guards duplicates, and
   mirrors each rename to the mirror servers by the old title + year). ===== */
let _trimBusy = false;

async function runTrimTitles(mode) {
  if (_trimBusy) return;
  const progress = document.getElementById("trim-progress-wrap");
  const wrap = document.getElementById("trim-results-wrap");
  const tbody = document.querySelector("#trim-results-table tbody");
  const btnPreview = document.getElementById("btn-trim-preview");
  const btnApply = document.getElementById("btn-trim-apply");
  const apply = mode === "apply";

  if (apply && !confirm("Trim Titles will RENAME catalog rows in Supabase (all mirror servers) to strip interpreter names and price tags from titles. Season numbers and Part letters are kept. Continue?")) return;

  _trimBusy = true;
  btnPreview.disabled = true;
  btnApply.disabled = true;
  if (tbody) tbody.innerHTML = "";
  if (wrap) wrap.style.display = "none";
  if (progress) { progress.style.color = "#ccc"; progress.textContent = apply ? "Applying renames..." : "Scanning movies + series tables..."; }

  const addRow = function (table, before, after, status, color) {
    if (!tbody) return;
    if (wrap) wrap.style.display = "block";
    const tr = document.createElement("tr");
    tr.innerHTML =
      "<td style=\"padding:5px 8px;border-bottom:1px solid #1f1f26;color:#9ca3af\">" + escAdminHtml(table) + "</td>" +
      "<td style=\"padding:5px 8px;border-bottom:1px solid #1f1f26;color:#f87171;max-width:260px;word-break:break-all\">" + escAdminHtml(before) + "</td>" +
      "<td style=\"padding:5px 8px;border-bottom:1px solid #1f1f26;color:#4ade80;max-width:260px;word-break:break-all\">" + escAdminHtml(after) + "</td>" +
      "<td style=\"padding:5px 8px;border-bottom:1px solid #1f1f26;color:" + (color || "#ddd") + "\">" + escAdminHtml(status) + "</td>";
    tbody.appendChild(tr);
  };

  try {
    if (!apply) {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-pin": _adminPin() },
        body: JSON.stringify({ action: "trim_titles", mode: "preview" })
      });
      const d = await res.json().catch(function () { return {}; });
      if (!res.ok || d.error) throw new Error(d.error || ("HTTP " + res.status));
      const data = d.data || {};
      (data.sample || []).forEach(function (c) { addRow(c.table, c.before, c.after, c.type || "", "#9ca3af"); });
      if (progress) {
        progress.textContent = data.total
          ? "Found " + data.total + " title" + (data.total === 1 ? "" : "s") + " to trim" + (data.sample && data.sample.length < data.total ? " (showing first " + data.sample.length + ")" : "") + ". Review the list, then Apply Renames."
          : "All clean — no titles carry dubber names or price tags.";
        progress.style.color = data.total ? "#fbbf24" : "#4ade80";
      }
      logActivity("Trim titles scan: " + (data.total || 0) + " rows need trimming.");
      return;
    }

    let offset = 0;
    let total = null;
    const totals = { applied: 0, conflicts: 0, errors: 0 };
    for (;;) {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-pin": _adminPin() },
        body: JSON.stringify({ action: "trim_titles", mode: "apply", offset: offset, perCall: 100 })
      });
      const d = await res.json().catch(function () { return {}; });
      if (!res.ok || d.error) throw new Error(d.error || ("HTTP " + res.status));
      const data = d.data || {};
      total = Number.isFinite(data.total) ? data.total : total;
      totals.applied += data.applied || 0;
      totals.conflicts += data.conflictCount || 0;
      totals.errors += data.errorCount || 0;
      (data.conflicts || []).forEach(function (c) { addRow(c.table, c.before, c.after, "skipped — " + c.reason, "#fbbf24"); });
      (data.errors || []).forEach(function (c) { addRow(c.table, c.before, c.after, "failed — " + c.reason, "#f87171"); });
      if (progress) {
        progress.textContent = "Renamed " + totals.applied + " of " + (total == null ? totals.applied : total) +
          " \u2022 Skipped: " + totals.conflicts + " \u2022 Failed: " + totals.errors;
      }
      if (data.done || (!data.applied && !data.conflictCount && !data.errorCount)) break;
      offset = data.nextOffset;
    }
    if (progress) {
      progress.textContent = "Done — Renamed " + totals.applied + " title" + (totals.applied === 1 ? "" : "s") +
        " \u2022 Skipped (duplicate titles): " + totals.conflicts + " \u2022 Failed: " + totals.errors;
      progress.style.color = totals.errors > 0 ? "#fbbf24" : "#4ade80";
    }
    logActivity("Trim titles apply: renamed " + totals.applied + ", skipped " + totals.conflicts + ", failed " + totals.errors + ".");
    try { if (typeof refreshAdminUI === "function") refreshAdminUI(); } catch (e) {}
  } catch (err) {
    if (progress) { progress.textContent = "Error: " + err.message; progress.style.color = "#f87171"; }
  } finally {
    _trimBusy = false;
    btnPreview.disabled = false;
    btnApply.disabled = false;
  }
}

async function runAvifSweep() {
  const btn = document.getElementById("avif-sweep-btn");
  const status = document.getElementById("avif-sweep-status");
  if (btn) btn.disabled = true;
  if (status) { status.innerText = "Converting batch (download \u2192 AVIF \u2192 upload)..."; status.style.color = "#ccc"; }
  try {
    const res = await fetch("/api/admin?action=convert_posters", { headers: { "x-admin-pin": _adminPin() } });
    const d = await res.json();
    if (!res.ok || d.error) throw new Error(d.error || ("HTTP " + res.status));
    const failed = (d.errors || []).length;
    const msg = (d.done ? "\u2705 " + d.message : (d.message || "Batch done."))
      + " Converted this run: " + (d.converted || []).length + "."
      + (failed ? " " + failed + " failed \u2014 they retry on the next click." : "");
    if (status) { status.innerText = msg; status.style.color = failed ? "#facc15" : "#4ade80"; }
    logActivity("\ud83d\uddbc AVIF poster sweep: " + (d.converted || []).length + " converted, " + (d.remaining == null ? "?" : d.remaining) + " left.");
  } catch (err) {
    if (status) { status.innerText = "Error: " + err.message; status.style.color = "#f87171"; }
  } finally {
    if (btn) btn.disabled = false;
  }
}

function switchAdminTab(tabId, btn) {
  document.querySelectorAll(".admin-tab").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  document.querySelectorAll(".admin-panel").forEach(p => p.classList.remove("active"));
  document.getElementById(tabId).classList.add("active");
  if (tabId === "tabComments") renderCommentsDashboard();
}

function escAdminHtml(s) {
  return String(s || "").replace(/[&<>"]/g, function(c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
  });
}

function parseBulkLinksLine(line) {
  const parts = String(line || "").split(/\s*\|\s*|\s+=>\s*|\s+->\s*|\t+/);
  if (parts.length < 2) return null;
  const title = parts[0].trim();
  const url = parts.slice(1).join(" ").trim();
  if (!title || !url || !/^https?:\/\//i.test(url)) return null;
  return { title: title, url: url };
}

async function importDirectLinks(ev) {
  if (ev) ev.preventDefault();
  const box = document.getElementById("bulkLinksInput");
  const out = document.getElementById("bulkLinksResult");
  if (!box || !out) return;
  const lines = String(box.value || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length) {
    out.innerHTML = '<p style="color:#f87171">Paste at least one line: <b>Title | https://...mp4</b></p>';
    return;
  }
  let updated = 0, missing = 0, invalid = 0, failed = 0;
  let rows = "";
  for (const line of lines) {
    const item = parseBulkLinksLine(line);
    if (!item) {
      invalid++;
      rows += '<div style="color:#fbbf24">\u26a0 Could not read line: <b>' + escAdminHtml(line.slice(0, 80)) + '</b> \u2014 use <b>Title | https://...</b></div>';
      continue;
    }
    const m = MOVIES.find(x => sameName(x.title, item.title));
    if (!m) {
      missing++;
      rows += '<div style="color:#fbbf24">\u26a0 Movie not found: <b>' + escAdminHtml(item.title) + '</b> \u2014 the title must match the published title exactly.</div>';
      continue;
    }
    if (_supabase) {
      try {
        await adminWrite({ action: "update", table: "movies", payload: { watchUrl: item.url }, match: { id: refIdOf(m) } });
      } catch (errW) {
        failed++;
        rows += '<div style="color:#f87171">\u2716 Cloud error for <b>' + escAdminHtml(item.title) + '</b>: ' + escAdminHtml(errW.message || "unknown") + '</div>';
        continue;
      }
    }
    m.watchUrl = item.url;
    updated++;
    const kind = isDirectFileUrl(playerSrc(item.url)) ? "\u26a1 direct \u2014 fast-start, seekable" : "\u25b6 embed player";
    rows += '<div style="color:#25D366">\u2714 Updated <b>' + escAdminHtml(item.title) + '</b> \u2014 ' + kind + '</div>';
  }
  const summary = '<p style="font-weight:800;margin:10px 0 6px">Done: ' + updated + ' updated \u00b7 ' + missing + ' not found \u00b7 ' + invalid + ' invalid \u00b7 ' + failed + ' failed</p>';
  out.innerHTML = summary + rows;
  try { renderMovies(); } catch (e) {}
  if (updated > 0) logActivity("Bulk-imported " + updated + " direct link(s) in Owner Portal.");
}

function auditSources() {
  const out = document.getElementById("bulkLinksResult");
  if (!out) return;
  if (!MOVIES.length) {
    out.innerHTML = '<p style="color:#fbbf24">Catalog is empty \u2014 open the site home first so MOVIES loads.</p>';
    return;
  }
  const direct = [], embed = [], none = [];
  MOVIES.forEach(m => {
    const src = watchSrcFor(m);
    const final = src ? playerSrc(src) : "";
    if (!final) none.push(m.title || "(untitled)");
    else if (isDirectFileUrl(final)) direct.push(m.title || "(untitled)");
    else embed.push(m.title || "(untitled)");
  });
  const list = arr => arr.length
    ? arr.slice(0, 25).map(t => "\u2022 " + escAdminHtml(t)).join("<br>") + (arr.length > 25 ? "<br>\u2026and " + (arr.length - 25) + " more" : "")
    : "\u2014";
  out.innerHTML =
    '<p style="font-weight:800">Source health: ' + MOVIES.length + ' titles \u2014 <span style="color:#25D366">' + direct.length + ' direct \u26a1</span> \u00b7 <span style="color:#60a5fa">' + embed.length + ' embed \u25b6</span> \u00b7 <span style="color:#f87171">' + none.length + ' no source \u2716</span></p>' +
    '<p style="font-weight:700;margin:8px 0 2px">Direct (fast-start, seekable)</p><div>' + list(direct) + '</div>' +
    '<p style="font-weight:700;margin:8px 0 2px">Third-party embeds</p><div>' + list(embed) + '</div>' +
    '<p style="font-weight:700;margin:8px 0 2px">Missing source</p><div>' + list(none) + '</div>';
}

function toggleEpisodeInputs() {
  const qType = document.getElementById("qType");
  if (!qType) return;
  const type = qType.value;
  const isSeries = type === "series";
  document.getElementById("seriesEpisodesSection").style.display = isSeries ? "block" : "none";
  document.getElementById("moviePartsToggleWrap").style.display = isSeries ? "none" : "block";
  if (isSeries) {
    document.getElementById("movieSingleLinkFields").style.display = "none";
    document.getElementById("movieTwoPartsFields").style.display = "none";
    generateEpisodeInputs();
  } else {
    toggleMoviePartsInputs();
  }
}

function toggleMoviePartsInputs() {
  const qHasTwoParts = document.getElementById("qHasTwoParts");
  if (!qHasTwoParts) return;
  const hasTwoParts = qHasTwoParts.value === "yes";
  document.getElementById("movieSingleLinkFields").style.display = hasTwoParts ? "none" : "block";
  document.getElementById("movieTwoPartsFields").style.display = hasTwoParts ? "block" : "none";
}

function generatePartInputs() {
  const container = document.getElementById("dynamicPartInputs");
  if (!container) return;
  const count = Math.min(Math.max(parseInt(document.getElementById("qPartCount").value) || 2, 2), 26);
  const previous = {};
  container.querySelectorAll("input").forEach(i => { previous[i.id] = i.value; });
  let html = "";
  for (let i = 1; i <= count; i++) {
    const L = partLetter(i - 1);
    const val = k => escapeHtml(previous[`qPart${k}_${i}`] || "");
    html += `<div style="border:1px solid #333;border-radius:8px;padding:10px">
      <label style="color:#ffcc00;font-size:12px;margin-bottom:6px">Part ${L}</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:6px">
        <input id="qPartLink1_${i}" placeholder="Paste universal link for Part ${L} (Server 1)..." value="${val("Link1")}" style="flex:1;min-width:180px;background:#0c0c0c;border:1px solid #333;color:#fff;padding:8px;border-radius:6px;font-size:12px">
        <input id="qPartLink2_${i}" placeholder="Server 2 — optional backup (Part ${L})" value="${val("Link2")}" style="flex:1;min-width:180px;background:#0c0c0c;border:1px solid #333;color:#fff;padding:8px;border-radius:6px;font-size:12px">
      </div>
      <input id="qPartDl_${i}" placeholder="Optional direct DOWNLOAD link (Part ${L})" value="${val("Dl")}" style="width:100%;box-sizing:border-box;background:#0c0c0c;border:1px solid #333;color:#fff;padding:8px;border-radius:6px;font-size:12px">
    </div>`;
  }
  container.innerHTML = html;
}

function generateEpisodeInputs() {
  const qEpCount = document.getElementById("qEpCount");
  const container = document.getElementById("dynamicEpisodeInputs");
  if (!qEpCount || !container) return;
  const count = parseInt(qEpCount.value) || 1;
  const previous = {};
  container.querySelectorAll("input").forEach(i => { previous[i.id] = i.value; });
  container.innerHTML = "";
  for (let i = 1; i <= count; i++) {
    container.innerHTML += `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span style="font-size:12px;color:#ffcc00;min-width:70px">Ep ${i}:</span><input id="qEpLink_${i}" placeholder="Paste universal link for Episode ${i}..." style="flex:1;min-width:180px;background:#0c0c0c;border:1px solid #333;color:#fff;padding:8px;border-radius:6px;font-size:12px"><input id="qEpDl_${i}" placeholder="Optional direct DOWNLOAD link (Ep ${i})" style="flex:1;min-width:180px;background:#0c0c0c;border:1px solid #333;color:#fff;padding:8px;border-radius:6px;font-size:12px"></div>`;
  }
  for (let i = 1; i <= count; i++) {
    const el = document.getElementById(`qEpLink_${i}`);
    if (el && previous[`qEpLink_${i}`]) el.value = previous[`qEpLink_${i}`];
    const elDl = document.getElementById(`qEpDl_${i}`);
    if (elDl && previous[`qEpDl_${i}`]) elDl.value = previous[`qEpDl_${i}`];
  }
}

async function addEpisodeToSeries() {
  if (!currentMovie || currentMovie.type !== "series") return;
  const eps = (currentMovie.episodes || []).slice();
  const nextNum = eps.length + 1;
  const link = prompt(`Paste the universal link for the NEW Episode ${nextNum} of "${currentMovie.title}":`);
  if (!link || !link.trim()) return;
  const parsed = parseUniversalLink(link.trim());
  if (!parsed || !parsed.watchUrl) {
    alert("Could not read that link. Paste a Google Drive, Telegram or stream-host (hgcloud/hanerix/hqcloud) link.");
    return;
  }
  eps.push({ num: nextNum, title: `Episode ${nextNum}`, url: parsed.watchUrl, added_at: new Date().toISOString() });
  currentMovie.episodes = eps;

  if (_supabase) {
    try {
      await adminWrite({ action: "update", table: "movies", payload: { episodes: eps }, match: { id: refIdOf(currentMovie) } });
      logActivity(`Added Episode ${nextNum} to "${currentMovie.title}" in the cloud.`);
    } catch (errE) {
      if (/Could not find the|column .* does not exist|schema cache/i.test(errE.message || "")) {
        console.warn("'episodes' column not in schema yet — episode saved on this device only. Run supabase_schema.sql to save episodes in the cloud.");
        logActivity(`Episode ${nextNum} added locally (cloud column missing): "${currentMovie.title}".`);
      } else {
        alert("Supabase Save Error: " + errE.message);
        logActivity(`Failed to add Episode ${nextNum} to "${currentMovie.title}": ${errE.message}`);
      }
    }
  } else {
    logActivity(`Added Episode ${nextNum} to "${currentMovie.title}" locally.`);
  }

  const targetId = currentMovie.id;
  const localExtras = JSON.parse(localStorage.getItem("camaflix_local_movies_v1")) || [];
  const match = localExtras.find(m => m.id === targetId);
  if (match) {
    match.episodes = eps;
  } else {
    localExtras.push({ ...currentMovie, episodes: eps });
  }
  localStorage.setItem("camaflix_local_movies_v1", JSON.stringify(localExtras));

  document.getElementById("episodesList").innerHTML = eps.map(epRowHtml).join("");
  pushNotification(`New episode: ${currentMovie.title} — ${eps[eps.length - 1].title} is ready to watch!`, currentMovie.title);
  document.getElementById("epCountBadge").innerText = eps.length + (eps.length === 1 ? " Ep" : " Eps");
}

function autoDetectMetadata(rawTitle, desc) {
  let title = rawTitle.trim();
  let dubber = "CamaFlix";
  const text = (title + " " + desc).toLowerCase();

  if (title.includes(" - ")) {
    const parts = title.split(" - ");
    title = parts[0].trim();
    const hint = parts.slice(1).join(" - ").trim();
    const matchedSaved = DUBBERS.find(d => d.name.toLowerCase() === hint.toLowerCase());
    if (matchedSaved) {
      dubber = matchedSaved.name;
    } else if (/rocky/i.test(hint)) {
      dubber = "Rocky Kimomo";
    } else if (/junior/i.test(hint)) {
      dubber = "Junior Giti";
    } else if (/sankara/i.test(hint)) {
      dubber = "Sankara";
    } else if (/gaheza/i.test(hint)) {
      dubber = "Gaheza";
    } else if (/savimbi/i.test(hint)) {
      dubber = "Savimbi";
    } else if (hint) {
      dubber = toTitleCase(hint);
    }
  } else {
    const matchedInText = DUBBERS.find(d => text.includes(d.name.toLowerCase()));
    if (matchedInText) dubber = matchedInText.name;
    else if (/rocky/i.test(text)) dubber = "Rocky Kimomo";
    else if (/junior/i.test(text)) dubber = "Junior Giti";
    else if (/sankara/i.test(text)) dubber = "Sankara";
    else if (/gaheza/i.test(text)) dubber = "Gaheza";
    else if (/savimbi/i.test(text)) dubber = "Savimbi";
  }

  let genre = "Action";
  if (/horror|scary|killer|haunted|ghost|blood|jigsaw|ready or not/.test(text)) genre = "Horror";
  else if (/comedy|funny|laugh|hilarious|pk/.test(text)) genre = "Comedy";
  else if (/alien|space|sci-fi|jurassic|dinosaur/.test(text)) genre = "Sci-Fi";
  else if (/love|family|drama|society/.test(text)) genre = "Drama";
  else if (/fantasy|ghost|magic|fight|bong pal/.test(text)) genre = "Fantasy";

  return { title: toTitleCase(title), dubber, genre };
}

function editDubber(name) {
  const d = findDubber(name);
  if (!d) return;
  editingDubberKey = dubKey(d._baseName || d.name);
  document.getElementById("newDubberName").value = d.name;
  document.getElementById("newDubberImg").value = d.img === "/icon-192.png" ? "" : (d.img || "");
  document.getElementById("newDubberBio").value = d.bio === `Kinyarwanda movie interpreter on CamaFlix.` ? "" : (d.bio || "");
  const btn = document.getElementById("dubberSubmitBtn");
  if (btn) btn.innerText = "\u2714 Update Interpreter";
  document.getElementById("newDubberName").focus();
}

async function adminAddDubber(e) {
  e.preventDefault();
  const name = document.getElementById("newDubberName").value.trim();
  const img = document.getElementById("newDubberImg").value.trim();
  const bio = document.getElementById("newDubberBio").value.trim();
  if (!name) return;
  const submitBtn = document.getElementById("dubberSubmitBtn");

  if (editingDubberKey) {
    const key = editingDubberKey;
    const original = DUBBERS.find(d => dubKey(d._baseName || d.name) === key) || {};
    const oldName = original._baseName || original.name || "";
    const isCore = DEFAULT_DUBBERS.some(d => dubKey(d.name) === key);
    if (isCore) {
      DUBBER_OVERRIDES[key] = { name, img: img || original.img || "", bio: bio || original.bio || "" };
      localStorage.setItem("camaflix_dubber_overrides_v1", JSON.stringify(DUBBER_OVERRIDES));
    } else {
      const idx = CUSTOM_DUBBERS.findIndex(d => dubKey(d.name) === key);
      if (idx !== -1) {
        CUSTOM_DUBBERS[idx].name = name;
        if (img) CUSTOM_DUBBERS[idx].img = img;
        if (bio) CUSTOM_DUBBERS[idx].bio = bio;
        localStorage.setItem("camaflix_custom_dubbers_v1", JSON.stringify(CUSTOM_DUBBERS));
      }
      const cIdx = CLOUD_DUBBERS.findIndex(d => dubKey(d.name) === key);
      if (cIdx !== -1) {
        CLOUD_DUBBERS[cIdx] = { ...CLOUD_DUBBERS[cIdx], name, img: img || CLOUD_DUBBERS[cIdx].img, bio: bio || CLOUD_DUBBERS[cIdx].bio };
      }
    }
    let renamedIds = [];
    if (oldName && !sameName(oldName, name)) {
      const matched = MOVIES.filter(m => sameName(m.dubber, oldName));
      renamedIds = matched.map(m => m.id).filter(Boolean);
      matched.forEach(m => { m.dubber = name; });
    }
    if (_supabase) {
      try {
        for (const id of renamedIds) {
          const mrow = MOVIES.find(x => String(x.id) === String(id));
          await adminWrite({ action: "update", table: "movies", payload: { dubber: name }, match: { id: mrow ? refIdOf(mrow) : "M" + id } });
        }
        const cloudRows = await adminRead('dubbers', { select: "id,name,img,bio,base_name" });
        const rows = (cloudRows || []).filter(r => dubKey(r.name) === key || dubKey(r.name) === dubKey(name) || dubKey(r.base_name || "") === key || dubKey(r.base_name || "") === dubKey(name));
        if (rows.length) {
          await adminWrite({ action: "update", table: "dubbers", payload: { name: name, img: img || (rows[0].img || ""), bio: bio || (rows[0].bio || ""), base_name: oldName }, match: { id: rows.map(r => r.id) } });
        } else if (isCore) {
          await adminWrite({ action: "insert", table: "dubbers", payload: [{ name: name, img: img || original.img || "", bio: bio || original.bio || "Kinyarwanda movie interpreter on CamaFlix.", rank: 999, base_name: oldName }] });
        }
      } catch (err) {}
      await loadDubbersFromCloud();
    }
    editingDubberKey = null;
    if (submitBtn) submitBtn.innerText = "+ Save / Update Interpreter";
  } else {
    const added = ensureDubberSaved(name, img, bio);
    if (!added) {
      const idx = CUSTOM_DUBBERS.findIndex(d => dubKey(d.name) === dubKey(name));
      if (idx !== -1) {
        if (img) CUSTOM_DUBBERS[idx].img = img;
        if (bio) CUSTOM_DUBBERS[idx].bio = bio;
        localStorage.setItem("camaflix_custom_dubbers_v1", JSON.stringify(CUSTOM_DUBBERS));
        syncDubbersList();
        if (_supabase) {
          try {
            const rows = await adminRead('dubbers', { select: "id,name,base_name", limit: 1000 });
            const hit = (rows || []).filter(r => dubKey(r.name) === dubKey(name) || dubKey(r.base_name || "") === dubKey(name));
            if (hit.length) await adminWrite({ action: "update", table: "dubbers", payload: { img: img, bio: bio, base_name: hit[0].base_name || name }, match: { id: hit.map(r => r.id) } });
            else await adminWrite({ action: "insert", table: "dubbers", payload: [{ name: name, img: img, bio: bio, rank: 999 }] });
          } catch (err) {}
        }
      }
    }
  }
  logActivity(`Saved/Updated interpreter "${name}" profile.`);
  syncDubbersList();
  renderAllCatalogs();
  refreshAdminUI();
  e.target.reset();
  const msg = document.getElementById("dubberSavedMsg");
  msg.style.display = "inline";
  setTimeout(() => { msg.style.display = "none"; }, 3500);
}

function adminDeleteDubber(name) {
  if (!confirm(`Remove custom interpreter "${name}"?`)) return;
  CUSTOM_DUBBERS = CUSTOM_DUBBERS.filter(d => dubKey(d.name) !== dubKey(name));
  CLOUD_DUBBERS = CLOUD_DUBBERS.filter(d => dubKey(d.name) !== dubKey(name));
  delete DUBBER_OVERRIDES[dubKey(name)];
  localStorage.setItem("camaflix_dubber_overrides_v1", JSON.stringify(DUBBER_OVERRIDES));
  localStorage.setItem("camaflix_custom_dubbers_v1", JSON.stringify(CUSTOM_DUBBERS));
  if (_supabase) {
    (async () => {
      try {
        const rows = await adminRead('dubbers', { select: "id,name,base_name" });
        const ids = (rows || []).filter(r => dubKey(r.name) === dubKey(name) || dubKey(r.base_name || "") === dubKey(name)).map(r => r.id);
        if (ids.length) await adminWrite({ action: "delete", table: "dubbers", match: { id: ids } });
        loadDubbersFromCloud();
      } catch (err) {}
    })();
  }
  syncDubbersList();
  renderAllCatalogs();
  refreshAdminUI();
  logActivity(`Removed interpreter "${name}".`);
}

function editMovie(id) {
  const m = MOVIES.find(x => x.id === id);
  if (!m) return;
  
  // Switch to upload tab
  switchAdminTab('tabUpload', document.querySelectorAll('.admin-tab')[0]);
  
  document.getElementById("editMovieId").value = refIdOf(m);
  document.getElementById("qTitle").value = m.dubber && m.dubber !== "CamaFlix" ? `${m.title} - ${m.dubber}` : m.title;
  document.getElementById("qType").value = m.type || "movie";
  document.getElementById("qComingSoon").checked = !!(m.comingSoon || m.coming_soon);
  document.getElementById("qVipLink").value = m.vipUrl || m.vip_url || "";
  const qwTrailer = document.getElementById("qTrailerUrl");
  if (qwTrailer) qwTrailer.value = m.trailer || m.trailerUrl || "";
  toggleTrailerInput();
  toggleEpisodeInputs();
  
  document.getElementById("qYear").value = m.year || 2026;
  const matchedGenre = allGenres().find(g => g.toLowerCase() === (m.genre || "").toLowerCase());
  if (matchedGenre) {
    document.getElementById("qGenre").value = matchedGenre;
    document.getElementById("qNewGenreInput").value = "";
  } else if (m.genre) {
    addCustomGenre(m.genre);
    document.getElementById("qGenre").value = m.genre;
    document.getElementById("qNewGenreInput").value = "";
  }
  toggleNewGenreInput();
  const matchedCountry = allCountries().find(c => c.v.toLowerCase() === (m.country || "").toLowerCase());
  if (matchedCountry) {
    document.getElementById("qCountry").value = matchedCountry.v;
    document.getElementById("qNewCountryInput").value = "";
  } else {
    document.getElementById("qCountry").value = "__NEW__";
    document.getElementById("qNewCountryInput").value = m.country || "";
  }
  toggleNewCountryInput();
  multiDdSetSelected("qExtraGenres", m.genres || []);
  multiDdSetSelected("qExtraCountries", m.countries || []);
  document.getElementById("qPoster").value = m.img || "";
  updatePosterPreview();
  document.getElementById("qDesc").value = m.desc || "";
  document.getElementById("qDownloadOverride").value = m.downloadOverride || "";

  const parts = getMovieParts(m);
  if (parts) {
    const pList = parts.list || [parts.partA, parts.partB];
    document.getElementById("qHasTwoParts").value = "yes";
    toggleMoviePartsInputs();
    document.getElementById("qPartCount").value = Math.max(pList.length, 2);
    generatePartInputs();
    pList.forEach((p, idx) => {
      const i = idx + 1;
      const l1 = document.getElementById(`qPartLink1_${i}`);
      const l2 = document.getElementById(`qPartLink2_${i}`);
      const dlI = document.getElementById(`qPartDl_${i}`);
      if (l1) l1.value = p.watchUrl || p.url || p.downloadUrl || "";
      if (l2) l2.value = p.server2Url || "";
      if (dlI) dlI.value = p.dl || "";
    });
  } else if (m.type === "series" && m.episodes) {
    document.getElementById("qEpCount").value = m.episodes.length;
    generateEpisodeInputs();
    m.episodes.forEach((ep, idx) => {
      const input = document.getElementById(`qEpLink_${idx + 1}`);
      if (input) input.value = ep.url || "";
      const inputDl = document.getElementById(`qEpDl_${idx + 1}`);
      if (inputDl) inputDl.value = ep.dl || "";
    });
  } else {
    document.getElementById("qHasTwoParts").value = "no";
    toggleMoviePartsInputs();
    document.getElementById("qDrive").value = m.watchUrl || "";
    document.getElementById("qTelegram").value = m.telegramUrl || "";
  }

  document.getElementById("publishSubmitBtn").innerText = "Update Movie in Cloud";
  document.getElementById("cancelEditBtn").style.display = "inline-block";
  window.scrollTo({top: 0, behavior: "smooth"});
}

/* TMDB 4K helpers: upgrade pasted /t/p/w###/ URLs to /original/ and auto-fill
   the publish form from the top TMDB match for the entered title. */
function upgradeTmdbUrl(u) {
  return String(u || "").replace(/(image\.tmdb\.org\/t\/p\/)w\d+\//i, "$1original/");
}
function updatePosterPreview() {
  const img = document.getElementById("qPosterPreview");
  if (!img) return;
  const v = upgradeTmdbUrl((document.getElementById("qPoster").value || "").trim());
  if (v) { img.src = v; img.style.display = "block"; }
  else { img.removeAttribute("src"); img.style.display = "none"; }
}
function onPosterInput() {
  const el = document.getElementById("qPoster");
  if (!el) return;
  const upgraded = upgradeTmdbUrl(el.value);
  if (upgraded !== el.value) el.value = upgraded;
  updatePosterPreview();
}
/* Manual trigger for the weekly auto-rotating TMDB poster refresh
   (api/refresh-posters.js). Uses the sessionStorage PIN, same as /api/admin. */
async function refreshAllPosters() {
  const btn = document.getElementById("posterRefreshBtn");
  const status = document.getElementById("posterRefreshStatus");
  const oldLabel = btn ? btn.innerText : "";
  if (btn) { btn.disabled = true; btn.innerText = "\u23f3 Refreshing..."; }
  if (status) { status.textContent = ""; status.style.color = "#25D366"; }
  try {
    const res = await fetch("/api/refresh-posters?all=1", { headers: { "x-admin-pin": _adminPin(), "x-refresh-all": "1" } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    const bits = [
      (data.updated || []).length + " updated",
      (data.unchanged || []).length + " unchanged",
      (data.skipped || []).length + " skipped",
      (data.errors || []).length + " errors"
    ];
    if (data.yearsFixed) bits.push(data.yearsFixed + " years fixed");
    let msg = "\u2705 Poster refresh (full catalog): " + bits.join(" \u2022 ");
    if (data.total) msg += " \u2014 " + (data.checked || 0) + "/" + data.total + " titles";
    if (data.partial && data.nextHint) msg += " \u2014 " + data.nextHint;
    const firstError = (data.errors || [])[0];
    if (firstError) msg += " \u2014 first error: " + (firstError.title || firstError.id) + ": " + firstError.error;
    if (status) status.textContent = msg;
    logActivity("TMDB poster refresh (full catalog): " + bits.join(", ") + ".");
    try { if (typeof loadMoviesFromCloud === "function") loadMoviesFromCloud(); } catch (eRP0) {}
  } catch (err) {
    const msg = (err && err.name === "TypeError")
      ? "Connection dropped before the refresh finished \u2014 please try again (it now runs much faster)."
      : err.message;
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + msg; }
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = oldLabel; }
  }
}

let tmdbMatchIndex = 0;
async function fetchTmdb4K(next) {
  const titleInput = document.getElementById("qTitle");
  const btn = document.getElementById("tmdbFetchBtn");
  const status = document.getElementById("tmdbFetchStatus");
  const rawTitle = (titleInput.value || "").split(" - ")[0].trim();
  if (!rawTitle) { if (status) status.textContent = "Enter a title first, then fetch from TMDB."; return; }
  const type = document.getElementById("qType").value === "series" ? "series" : "movie";
  if (!next) tmdbMatchIndex = 0; else tmdbMatchIndex += 1;
  const oldLabel = btn.innerText;
  btn.disabled = true;
  btn.innerText = "Fetching...";
  if (status) { status.textContent = ""; status.style.color = "#25D366"; }
  try {
    const res = await fetch(`/api/tmdb?query=${encodeURIComponent(rawTitle)}&type=${type}&match=${tmdbMatchIndex}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    if (data.poster_url) {
      document.getElementById("qPoster").value = data.poster_url;
      updatePosterPreview();
    }
    if (data.year) document.getElementById("qYear").value = data.year;
    if (data.genre) {
      const matchedGenre = allGenres().find(g => g.toLowerCase() === data.genre.toLowerCase());
      if (matchedGenre) {
        document.getElementById("qGenre").value = matchedGenre;
        document.getElementById("qNewGenreInput").value = "";
      } else {
        addCustomGenre(data.genre);
        document.getElementById("qGenre").value = data.genre;
        document.getElementById("qNewGenreInput").value = "";
      }
      toggleNewGenreInput();
    }
    if (data.country) {
      const canonCountry = canonicalCountry(data.country);
      const matchedCountry = allCountries().find(c => countryKey(c.v) === countryKey(canonCountry));
      if (matchedCountry) {
        document.getElementById("qCountry").value = matchedCountry.v;
        document.getElementById("qNewCountryInput").value = "";
      } else {
        document.getElementById("qCountry").value = "__NEW__";
        document.getElementById("qNewCountryInput").value = canonCountry;
      }
      toggleNewCountryInput();
    }
    if (data.description) document.getElementById("qDesc").value = data.description;
    const trailerInput = document.getElementById("qTrailerUrl");
    if (data.trailer_url && trailerInput && !trailerInput.value.trim()) trailerInput.value = data.trailer_url;
    if (data.season_episodes) {
      const ec = document.getElementById("qEpCount");
      if (ec && (ec.value === "" || parseInt(ec.value, 10) === 1)) {
        ec.value = data.season_episodes;
        generateEpisodeInputs();
      }
    }
    if (typeof data.match === "number") tmdbMatchIndex = data.match;
    let msg = toTitleCase(data.title || rawTitle) + " filled from TMDB (4K poster)";
    if (data.season && data.season_episodes) msg += " — Season " + data.season + ": " + data.season_episodes + " episodes";
    if (typeof data.match === "number" && data.matches > 1) {
      msg += " — match " + (data.match + 1) + " of " + data.matches;
      if (data.match + 1 < data.matches) msg += " • wrong movie? Click Next match";
    }
    if (status) status.textContent = msg;
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = err.message; }
  } finally {
    btn.disabled = false;
    btn.innerText = oldLabel;
  }
}

const DADDYM_SANITY = "https://69cl5341.apicdn.sanity.io/v1/data/query/production?query=";

/* Daddy M's Sanity API only sends CORS headers to allow-listed origins
   (daddymfilms.com, localhost) — a browser fetch from this app dies with a
   403 / "Failed to fetch". Route every query through /api/admin
   (action "daddym"), which fetches it server-side instead. */
async function daddyQuery(groq) {
  const rows = await adminWrite({ action: "daddym", payload: { query: groq } });
  if (Array.isArray(rows)) return rows;
  return rows ? [rows] : []; /* single-doc GROQ ([0]{...}) returns an object */
}

async function fetchDaddyM() {
  const status = document.getElementById("daddyFetchStatus");
  const titleEl = document.getElementById("qTitle");
  const raw = (titleEl.value || "").trim();
  const sm = raw.match(/daddymfilms\.com\/watch\/([a-z0-9-]+)/i) || raw.match(/^([a-z0-9][a-z0-9-]{1,80})$/i);
  if (!sm) { if (status) status.textContent = "Paste a daddymfilms.com/watch/... link (or just the slug) in the title box first."; return; }
  const slug = sm[1].toLowerCase();
  if (status) status.textContent = "Fetching " + slug + " ...";
  const q = '*[_type=="movie" && slug.current=="' + slug + '"][0]{title, description, category, type, trailer, "poster": image.asset->url, "dubber": translator->name, "parts": movieLinks[]{streamingLink, downloadLink}}';
  let doc = null;
  try { doc = (await daddyQuery(q))[0] || null; } catch (e) {}
  if (!doc) { if (status) status.textContent = "Not found (or network error) \u2014 check the slug."; return; }
  const dubber = (doc.dubber || "").trim();
  const title = (doc.title || "").trim();
  titleEl.value = dubber ? (title + " - " + dubber) : title;
  const desc = document.getElementById("qDesc"); if (desc && doc.description) desc.value = doc.description;
  const poster = document.getElementById("qPoster"); if (poster && doc.poster) { poster.value = doc.poster; if (typeof updatePosterPreview === "function") updatePosterPreview(); }
  const trailer = document.getElementById("qTrailerUrl"); if (trailer && doc.trailer) trailer.value = doc.trailer;
  const gsel = document.getElementById("qGenre");
  if (gsel && doc.category) {
    const label = doc.category.charAt(0) + doc.category.slice(1).toLowerCase();
    const opt = Array.from(gsel.options).find(o => o.value.toLowerCase() === label.toLowerCase());
    if (opt) { gsel.value = opt.value; gsel.dispatchEvent(new Event("change")); }
  }
  const parts = (doc.parts || []).filter(p => p && (p.streamingLink || p.downloadLink));
  if (parts.length) {
    const isSeries = /^s/i.test(String(doc.type || ""));
    if (isSeries) {
      const tsel = document.getElementById("qType");
      if (tsel) { tsel.value = "series"; if (typeof toggleEpisodeInputs === "function") toggleEpisodeInputs(); }
      const ec = document.getElementById("qEpCount");
      if (ec) { ec.value = parts.length; if (typeof generateEpisodeInputs === "function") generateEpisodeInputs(); }
      parts.forEach((p, i) => {
        const linkEl = document.getElementById("qEpLink_" + (i + 1));
        const dlEl = document.getElementById("qEpDl_" + (i + 1));
        if (linkEl) linkEl.value = p.streamingLink || "";
        if (dlEl) dlEl.value = p.downloadLink || "";
      });
    } else if (parts.length === 1) {
      const drive = document.getElementById("qDrive"); if (drive && parts[0].streamingLink) drive.value = parts[0].streamingLink;
      const dl = document.getElementById("qDownloadOverride"); if (dl && parts[0].downloadLink) dl.value = parts[0].downloadLink;
    } else {
      const hasParts = document.getElementById("qHasTwoParts");
      if (hasParts) {
        hasParts.value = "yes";
        if (typeof toggleMoviePartsInputs === "function") toggleMoviePartsInputs();
        const pc = document.getElementById("qPartCount");
        if (pc) { pc.value = parts.length; if (typeof generatePartInputs === "function") generatePartInputs(); }
        parts.forEach((p, i) => {
          const l1 = document.getElementById("qPartLink1_" + (i + 1));
          const dEl = document.getElementById("qPartDl_" + (i + 1));
          if (l1) l1.value = p.streamingLink || "";
          if (dEl) dEl.value = p.downloadLink || "";
        });
      }
    }
  }
  if (status) status.textContent = "Loaded \"" + title + "\"" + (dubber ? " \u2014 dubber: " + dubber : "") + ". Review and publish.";
}

/* ===== DADDY M: full-catalog missing check + one-tap import to Supabase ===== */

function daddyCleanTitle(t) {
  let s = String(t || "");
  s = s.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "");
  s = s.replace(/`/g, "'");
  s = s.replace(/\(\s*download\s*links\s*\)/gi, " ");
  s = s.replace(/\(\s*18\s*\+\s*\)/gi, " ");
  /* FULL SOURCE AUDIT (owner rule): release/quality tags arrive glued to
     source titles ("Movie 1080p", "Film HDRip", "Series WEB-DL x264") and
     would defeat every duplicate check. BOTH sides of every comparison (my
     library keys AND scanned source titles) run through here, so stripping
     the tags BEFORE matching is what prevents the duplicates. */
  s = s.replace(/\b(2160p|1080p|1080i|720p|480p|360p|4k|uhd|hdrip|web[\s-]?rip|web[\s-]?dl|blu[\s-]?ray|dvd[\s-]?rip|hdcam|hdts|x26[45]|h\.?26[45]|hevc|10bit|dual[\s-]?audio|hd|hq)\b/gi, " ");
  s = s.replace(/\s+/g, " ");
  s = daddyStripDubberSuffix(s);
  return s.replace(/^[\s\-_]+|[\s\-_]+$/g, "").trim();
}

/* Source titles arrive as "Inception - Gaheza" or "Inception (Gaheza)" — the
   dubber must live in the dubber pill, never inside the title. Strip the
   suffix ONLY when the tail matches a known dubber name, so real subtitles
   ("Movie - Part II") survive untouched. */
function daddyStripDubberSuffix(s) {
  let out = String(s || "").trim();
  const names = [];
  const lists = [
    (typeof DUBBERS !== "undefined" ? DUBBERS : []),
    (typeof CLOUD_DUBBERS !== "undefined" ? CLOUD_DUBBERS : []),
    (typeof CUSTOM_DUBBERS !== "undefined" ? CUSTOM_DUBBERS : []),
    (typeof DEFAULT_DUBBERS !== "undefined" ? DEFAULT_DUBBERS : [])
  ];
  lists.forEach(list => (list || []).forEach(d => { if (d && d.name) names.push(String(d.name).toLowerCase()); }));
  if (!names.length || !out) return out;
  for (let guard = 0; guard < 3; guard++) {
    let stripped = false;
    const paren = out.match(/\s*\(([^()]{2,60})\)\s*$/);
    if (paren && daddyDubberMatch(paren[1].trim().toLowerCase(), names)) {
      out = out.slice(0, paren.index).trim();
      stripped = true;
    }
    const sep = out.match(/\s*[-\u2013\u2014|]\s*([^\-\u2013\u2014|]{2,60})$/);
    if (sep && daddyDubberMatch(sep[1].trim().toLowerCase(), names)) {
      out = out.slice(0, sep.index).trim();
      stripped = true;
    }
    if (!stripped) break;
  }
  return out;
}

/* Loose normalization so "THE MONGOOSE_GAHEZA" style mess still matches a
   clean CamaFlix title when comparing catalogs. */
function daddyNormTitle(t) {
  let s = String(t || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
  s = daddyCleanTitle(s).toLowerCase();
  s = s.replace(/[^a-z0-9]+/g, " ").replace(/\b(the|a|an)\b/g, " ");
  return s.replace(/\s+/g, " ").trim();
}

async function daddyFetchCatalog() {
  const q = '*[_type=="movie"]{title,"slug":slug.current,"dubber":translator->name,category,type,"nparts":count(movieLinks),"created":_createdAt} | order(_createdAt desc)';
  const out = [];
  for (let off = 0; off < 1600; off += 400) {
    const rows = await daddyQuery(q + "[" + off + "..." + (off + 400) + "]");
    out.push.apply(out, rows);
    if (rows.length < 400) break;
  }
  return out;
}

/* Dubber names don't always match across sites: Camaflix stores short
   names ("gaheza", "sankara", "skov") while Daddy M uses full ones
   ("Gaheza Simba", "Sankara Da Premier", "Sikov"). Compare
   case-insensitively, allow first/last-token overlap and a 1-letter
   typo on single-word names, so we only import a title again when it is
   a GENUINELY different dubber's version. */
function daddyLev1(a, b) {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length] <= 1;
}

/* Typo-tolerant duplicate guard (owner rule: trim + typo-fix + audit BEFORE
   comparing with my DB). A source key that misses exactly still counts as
   "have" when it is within 1-2 edits of a library key, so a misspelled
   source title ("Jhon Wick", "Fast & Furios") can never create a duplicate
   row. Buckets keyed by first char + length band keep full-catalog scans
   fast; the bucket scan also tries neighbouring first chars because the
   typo is often the very first letter. */
function daddyLevMax(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  /* Damerau-Levenshtein (transpositions count as ONE edit): "jhon" -> "john"
     is the most common source typo and plain Levenshtein scores it 2. */
  let prev2 = null;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let best = i;
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[b.length];
}

function fuzzyHave(byTitle, k) {
  if (!k) return false;
  if (byTitle.has(k)) return true;
  if (k.length < 6) return false;
  if (!byTitle.__fuzzy) {
    const buckets = new Map();
    byTitle.forEach((v, key) => {
      if (!key || key.length < 6) return;
      const b = key[0] + Math.floor(key.length / 3);
      (buckets.get(b) || buckets.set(b, []).get(b)).push(key);
    });
    byTitle.__fuzzy = buckets;
  }
  const buckets = byTitle.__fuzzy;
  const max = k.length >= 10 ? 2 : 1;
  const firsts = [k[0], String.fromCharCode(k.charCodeAt(0) - 1), String.fromCharCode(k.charCodeAt(0) + 1)];
  const band = Math.floor(k.length / 3);
  for (const f of firsts) {
    for (let b = band - 1; b <= band + 1; b++) {
      const list = buckets.get(f + b);
      if (!list) continue;
      for (const c of list) {
        if (Math.abs(c.length - k.length) > max) continue;
        if (daddyLevMax(k, c, max) <= max) return true;
      }
    }
  }
  return false;
}

function daddyDubberMatch(dd, dubbers) {
  if (!dd) return true;
  const ddTokens = String(dd).split(/\s+/);
  for (const d of dubbers) {
    const tokens = String(d || "").split(/\s+/).filter(Boolean);
    if (!tokens.length) continue;
    if (d === dd) return true;
    if (tokens[0] === ddTokens[0] || tokens[0] === ddTokens[ddTokens.length - 1] || tokens[tokens.length - 1] === ddTokens[0]) return true;
    if (tokens.length === 1 && ddTokens.length === 1 && daddyLev1(tokens[0], ddTokens[0])) return true;
  }
  return false;
}

async function daddyMissingCheck() {
  const btn = document.getElementById("daddyMissingBtn");
  const status = document.getElementById("daddyMissingStatus");
  const box = document.getElementById("daddyMissingBox");
  const oldLabel = btn ? btn.innerText : "";
  if (btn) { btn.disabled = true; btn.innerText = "\u23f3 Checking..."; }
  try {
    if (status) { status.style.color = "#25D366"; status.textContent = "Fetching Daddy M full catalog ..."; }
    if (box) box.style.display = "none";
    const catalog = await daddyFetchCatalog();
    if (status) status.textContent = "Loading your CamaFlix library ...";
    let mine = [];
    try { mine = await adminRead("movies", { select: "title,dubber,type,episodes", limit: 20000 }); } catch (eRead) {}
    if (!mine || !mine.length) mine = (typeof MOVIES !== "undefined" ? MOVIES : []).map(m => ({ title: m.title, dubber: m.dubber, type: m.type, episodes: m.episodes }));
    /* Same title with a DIFFERENT dubber is a separate version, not a
       duplicate — index your library by title -> dubbers so those still
       show up as importable extras for visitors. */
    const byTitle = new Map();
    (mine || []).forEach(m => {
      const raw = String(m.title || "");
      let base = raw;
      let d = String(m.dubber || "").trim();
      /* Titles used to be stored as "Title - Dubber" — compare on the base
         title and mine the dubber from the suffix so those rows still match. */
      if (raw.includes(" - ")) {
        base = raw.split(" - ")[0].trim();
        if (!d || /^camaflix$/i.test(d)) d = raw.split(" - ").slice(1).join(" - ").trim();
      }
      const k = daddyNormTitle(base);
      if (!k) return;
      if (!byTitle.has(k)) byTitle.set(k, { dubbers: new Set(), unknown: false, epsMax: 0, isSeries: false });
      const entry = byTitle.get(k);
      if (d && !/^camaflix$/i.test(d)) entry.dubbers.add(d.toLowerCase());
      else entry.unknown = true;
      entry.epsMax = Math.max(entry.epsMax || 0, Array.isArray(m.episodes) ? m.episodes.length : 0);
      if (String(m.type || "").toLowerCase() === "series") entry.isSeries = true;
    });
    const missing = [];
    const updates = [];
    const updatesSeen = new Set();
    const seen = new Set();
    (catalog || []).forEach(d => {
      if (!d || !d.slug) return;
      const k = daddyNormTitle(d.title);
      const dd = String(d.dubber || "").trim().toLowerCase();
      const seenKey = k + "::" + dd;
      if (!k || seen.has(seenKey)) return;
      seen.add(seenKey);
      const titleRaw = String(d.title || "");
      /* Standalone episode docs ("TITLE EPISODE 5" uploaded alone, without a
         mother-series link): if the mother series is already in the library
         with the same dubber, offer to APPEND the episode instead of listing
         a bogus new title. */
      const epM = titleRaw.match(/\b(?:episode|ep\.?)\s*\d{1,3}\s*$/i);
      if (epM) {
        const motherKey = daddyNormTitle(titleRaw.slice(0, epM.index));
        const mother = motherKey ? byTitle.get(motherKey) : null;
        if (mother && (!dd || mother.unknown || daddyDubberMatch(dd, mother.dubbers))) {
          if (!updatesSeen.has(d.slug)) {
            updatesSeen.add(d.slug);
            updates.push({ title: titleRaw, slug: d.slug, dubber: d.dubber || "", mine: mother.epsMax || 0, theirs: Math.max(Number(d.nparts) || 0, 1), single: true });
          }
          return;
        }
        if (motherKey) d._mother = motherKey; /* group standalone episodes of the same (missing) series together */
      }
      let diffDubber = false;
      const have = byTitle.get(k);
      if (have) {
        if (!dd || daddyDubberMatch(dd, have.dubbers) || have.unknown) {
          /* Already have this dubber's version — but if Daddy M uploaded MORE
             episodes/parts than we store, offer to fetch the new ones. */
          const nparts = Number(d.nparts) || 0;
          if ((nparts > 1 || have.isSeries) && nparts > (have.epsMax || 0) && !updatesSeen.has(d.slug)) {
            updatesSeen.add(d.slug);
            updates.push({ title: titleRaw, slug: d.slug, dubber: d.dubber || "", mine: have.epsMax || 0, theirs: nparts });
          }
          return;
        }
        diffDubber = true; /* same title, genuinely different dubber -> add it as a separate version */
      }
      missing.push({ ...d, diffDubber, haveDubbers: have ? Array.from(have.dubbers) : [] });
    });
    window._daddyMissing = missing;
    window._daddyUpdates = updates;
    if (!box) return;
    if (!missing.length && !updates.length) {
      box.innerHTML = '<div style="color:#25D366;padding:8px">\u2705 Nothing missing \u2014 CamaFlix already has every Daddy M title.</div>';
      box.style.display = "block";
      const ia = document.getElementById("daddyImportAllBtn");
      if (ia) ia.style.display = "none";
      if (status) status.textContent = "\u2705 Nothing missing \u2014 catalogs are in sync.";
      return;
    }
    if (!missing.length) {
      /* Nothing missing, but some titles gained episodes/parts on Daddy M. */
      let uHtml = '<div style="color:#25D366;padding:6px 2px;font-weight:700">\u2705 Nothing missing \u2014 but ' + updates.length + ' title' + (updates.length > 1 ? "s" : "") + ' gained new episodes/parts on Daddy M:</div>';
      updates.forEach(u => {
        uHtml += '<div style="display:flex;align-items:center;gap:8px;padding:5px 2px;border-bottom:1px solid rgba(255,255,255,.07)">'
          + '<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">' + escAdminHtml(daddyCleanTitle(u.title)) + '</div>'
          + '<div style="font-size:11px;color:#9ca3af">you have ' + u.mine + ' \u2022 Daddy M has ' + u.theirs + (u.single ? ' (episode uploaded alone)' : '') + ' \u2022 ' + escAdminHtml(u.dubber || "no dubber") + '</div></div>'
          + '<button type="button" class="ghost" style="padding:4px 10px;font-size:11.5px" onclick="daddyAddEpisodes(\'' + u.slug + '\', this)">\u2795 Add episodes</button></div>';
      });
      uHtml += '<div style="padding:8px 2px"><button type="button" class="ghost" style="padding:5px 12px;font-size:12px" onclick="daddyAddAllEpisodes(this)">\u2b07\ufe0f Add all new episodes</button></div>';
      box.innerHTML = uHtml;
      box.style.display = "block";
      const ia2 = document.getElementById("daddyImportAllBtn");
      if (ia2) ia2.style.display = "none";
      if (status) status.textContent = "\u2705 " + updates.length + " title(s) with new episodes on Daddy M.";
      return;
    }
    const diffCount = missing.filter(d => d.diffDubber).length;
    const groups = daddyMissingGroups(missing);
    let html = '<div style="color:#fbbf24;padding:6px 2px;font-weight:700">\ud83e\udde9 ' + groups.length + ' missing of ' + (catalog || []).length + ' Daddy M titles (newest first)'
      + (diffCount ? ' \u2014 ' + diffCount + ' are other-dubber versions of titles you already have' : '') + ':</div>';
    groups.forEach(g => {
      const d = g[0];
      const kind = /^s/i.test(String(d.type || "")) ? "Series" : "Movie";
      const verNote = d.diffDubber
        ? ' \u2022 <span style="color:#fbbf24">\u26a1 different-dubber version' + (d.haveDubbers && d.haveDubbers.length ? ' (you have: ' + escAdminHtml(d.haveDubbers.join(", ")) + ')' : '') + '</span>'
        : "";
      const grpNote = g.length > 1 ? ' \u2022 <span style="color:#25D366">\ud83c\udfac ' + g.length + ' episode docs \u2192 imported as ONE series</span>' : "";
      const slugs = g.map(x => x.slug);
      const onClick = g.length > 1
        ? "daddyImportGroup([" + slugs.map(s => "'" + s + "'").join(",") + "], this)"
        : "daddyImportOne('" + d.slug + "', this)";
      html += '<div style="display:flex;align-items:center;gap:8px;padding:5px 2px;border-bottom:1px solid rgba(255,255,255,.07)">'
        + '<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">' + escAdminHtml(daddyCleanTitle(d.title)) + verNote + grpNote + '</div>'
        + '<div style="font-size:11px;color:#9ca3af">' + escAdminHtml((d.category || "?").toLowerCase()) + ' \u2022 ' + kind + ' \u2022 ' + escAdminHtml(d.dubber || "no dubber") + '</div></div>'
        + '<button type="button" class="ghost" style="padding:4px 10px;font-size:11.5px" onclick="' + onClick + '">\u2b07\ufe0f Import</button></div>';
    });
    if (updates.length) {
      html += '<div style="color:#25D366;padding:10px 2px 4px;font-weight:700">\ud83c\udfac ' + updates.length + ' title' + (updates.length > 1 ? "s" : "") + ' with NEW episodes/parts on Daddy M:</div>';
      updates.forEach(u => {
        html += '<div style="display:flex;align-items:center;gap:8px;padding:5px 2px;border-bottom:1px solid rgba(255,255,255,.07)">'
          + '<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">' + escAdminHtml(daddyCleanTitle(u.title)) + '</div>'
          + '<div style="font-size:11px;color:#9ca3af">you have ' + u.mine + ' \u2022 Daddy M has ' + u.theirs + (u.single ? ' (episode uploaded alone)' : '') + ' \u2022 ' + escAdminHtml(u.dubber || "no dubber") + '</div></div>'
          + '<button type="button" class="ghost" style="padding:4px 10px;font-size:11.5px" onclick="daddyAddEpisodes(\'' + u.slug + '\', this)">\u2795 Add episodes</button></div>';
      });
      html += '<div style="padding:8px 2px"><button type="button" class="ghost" style="padding:5px 12px;font-size:12px" onclick="daddyAddAllEpisodes(this)">\u2b07\ufe0f Add all new episodes</button></div>';
    }
    box.innerHTML = html;
    box.style.display = "block";
    const ia = document.getElementById("daddyImportAllBtn");
    if (ia) { ia.style.display = "inline-block"; ia.innerText = "\u2b07\ufe0f Import all " + groups.length + " missing"; }
    if (status) status.textContent = "\u2705 " + groups.length + " missing title(s) found" + (updates.length ? ", plus " + updates.length + " with new episodes on Daddy M." : ".");
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Check failed"); }
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = oldLabel; }
  }
}

const DADDYM_DOC_QUERY = '*[_type=="movie" && slug.current=="';

/* Build the same DB payload adminQuickPublish would have built, straight from
   a Daddy M Sanity doc \u2014 no form round-trip needed. Returns null when the
   doc has no usable video links. */
/* Resolve a Daddy M dubber name to a dubber you ALREADY have (fuzzy: case-
   insensitive, first/last-token overlap, 1-letter typo on single names) so
   one dubber never ends up twice in the abasobanuzi roster. */
function daddyResolveDubber(dubberRaw) {
  const raw = String(dubberRaw || "").trim();
  if (!raw) return "CamaFlix";
  const lists = [DUBBERS, typeof CLOUD_DUBBERS !== "undefined" ? CLOUD_DUBBERS : [], typeof CUSTOM_DUBBERS !== "undefined" ? CUSTOM_DUBBERS : [], typeof DEFAULT_DUBBERS !== "undefined" ? DEFAULT_DUBBERS : []];
  for (const list of lists) {
    const hit = (list || []).find(d => d && d.name && daddyDubberMatch(d.name.toLowerCase(), [raw.toLowerCase()]));
    if (hit) return hit.name;
  }
  return toTitleCase(raw);
}

/* Weekly-digest / recap posts from the source sites ("Films Zasohotse",
   "Za Weekend", "Yabaye Iki"...) are catalog noise, never real titles. Every
   importer funnels through daddyBuildPayload, so one gate here keeps them out
   of the DB for good. */
const SOURCE_JUNK_TITLE = /zasohotse|za week(?:nd|end)|weekly|zo kureba|yabaye iki|ukunda agasobanuye|nizindi\b|films za muri|icyumweru cya|urukurikirane rw\s*'|iyi paji/i;

async function daddyBuildPayload(doc) {
  if (!doc) return null;
  const parts = (doc.parts || []).filter(p => p && (p.streamingLink || p.downloadLink));
  /* Agasobanuye Now movies carry their VIP ref on the doc (one part). */
  if (doc.vipRef && parts[0] && !parts[0].vipRef) parts[0].vipRef = doc.vipRef;
  const clean = daddyCleanTitle(doc.title) || String(doc.title || "").trim();
  if (SOURCE_JUNK_TITLE.test(clean) || SOURCE_JUNK_TITLE.test(String(doc.dubber || ""))) return null;
  /* Type safety net: a doc typed "Movie" whose parts carry real "Episode N"
     labels (Oshakur/AgasNow season pages) is a season, not a movie. */
  const episodeLabeled = parts.length >= 2 && parts.every(p => p.label && /episode/i.test(String(p.label)));
  const isSeries = /^s/i.test(String(doc.type || "")) || episodeLabeled;
  if (!clean) return null;
  /* Live TMDB enrichment: real release year, precise genre, country, official
     trailer and rating land on the row at import time (no more 2026 defaults). */
  const hintYear = parseInt(doc.year, 10) || 0;
  let meta = null;
  try { meta = await tmdbLookup(clean, isSeries ? "series" : "movie", hintYear, doc.description); } catch (eMeta) { meta = null; }
  const metaYear = meta && meta.year ? (parseInt(meta.year, 10) || 0) : 0;
  const metaGenre = meta && meta.genre ? String(meta.genre).trim() : "";
  const metaRating = meta && meta.rating ? (parseFloat(meta.rating) || 0) : 0;
  const metaTrailer = meta && meta.trailer_url ? String(meta.trailer_url) : "";
  const dubberRaw = (doc.dubber || "").trim();
  const dub = dubberRaw ? daddyResolveDubber(dubberRaw) : "CamaFlix";
  ensureDubberSaved(dub);
  let episodes = [];
  let watchUrl = "";
  let downloadUrl = "";
  if (isSeries && parts.length) {
    const usedEps = new Set();
    parts.forEach((p, i) => {
      const parsed = parseUniversalLink(p.streamingLink || p.downloadLink || "");
      const dl = parseUniversalLink(p.downloadLink || p.streamingLink || "").downloadUrl;
      /* Some Daddy M episodes only have a MediaFire page + Drive file — fall
         back to the direct download URL so the episode still plays. Oshakur
         season pages and Agasobanuye Now episode pages carry real "Episode N"
         labels — keep those numbers (p.ep wins for multi-season series where
         labels alone would collide; duplicates bump to the next free slot). */
      const lbl = p && p.label ? String(p.label) : "";
      const lblNum = lbl ? (parseInt((lbl.match(/(\d{1,3})/) || [])[1], 10) || 0) : 0;
      let epNum = (p && parseInt(p.ep, 10)) || lblNum || i + 1;
      while (usedEps.has(epNum)) epNum += 1;
      usedEps.add(epNum);
      episodes.push({ num: epNum, title: lbl || "Episode " + epNum, url: parsed.watchUrl || dl || "", dl: dl || "", added_at: new Date().toISOString() });
    });
    watchUrl = episodes[0].url;
    downloadUrl = episodes[0].dl || watchUrl;
  } else if (parts.length === 1) {
    const parsed = parseUniversalLink(parts[0].streamingLink || parts[0].downloadLink || "");
    const dl = parseUniversalLink(parts[0].downloadLink || parts[0].streamingLink || "").downloadUrl;
    watchUrl = parsed.watchUrl;
    downloadUrl = dl || parsed.downloadUrl || "";
  } else if (parts.length > 1) {
    parts.forEach((p, i) => {
      const L = partLetter(i);
      const parsed = parseUniversalLink(p.streamingLink || p.downloadLink || "");
      const dl = parseUniversalLink(p.downloadLink || p.streamingLink || "").downloadUrl;
      episodes.push({ part: L, title: "Part " + L, watchUrl: parsed.watchUrl || dl || "", dl: dl || "", downloadUrl: dl || parsed.downloadUrl || "", server2Url: p.server2 || "" });
    });
    watchUrl = episodes[0].watchUrl;
    downloadUrl = episodes[0].downloadUrl;
  }
  if (!watchUrl && downloadUrl) watchUrl = downloadUrl;
  if (!watchUrl) return null;
  /* Multi-server: Server 2 (direct mp4) and the VIP HD refs. VIP urls are
     stored only with FULL per-part/episode coverage — the player maps them
     by position, so a partial list would play the wrong part's stream. */
  const vipRefs = parts.map(p => (p && p.vipRef) ? ("/api/watch?vip=1&ref=" + p.vipRef) : "");
  const vipAll = parts.length > 0 && vipRefs.every(Boolean);
  const telegram2 = parts.length === 1 && parts[0].server2 ? parts[0].server2 : "";
  const cat = String(doc.category || "").trim();
  const genreLabel = cat ? cat.charAt(0) + cat.slice(1).toLowerCase() : "Action";
  const fallbackCountry = cat === "INDIAN" ? "India" : (cat === "CHINESE" ? "China" : "");
  const country = normalizeCountryName((meta && meta.country) || fallbackCountry) || "";
  const finalGenre = metaGenre || genreLabel;
  return {
    title: toTitleCase(clean), /* dubber lives in the dubber pill, not the title */
    type: isSeries ? "series" : "movie",
    year: metaYear || hintYear || 2026,
    country,
    genre: finalGenre,
    genres: [...new Set(finalGenre.split(/\s*,\s*/).concat("Kinyarwanda"))].filter(Boolean),
    countries: [country].filter(Boolean),
    dubber: dub,
    rating: metaRating || 8.9,
    views: 0,
    watchUrl,
    downloadUrl,
    downloadOverride: "",
    telegramUrl: telegram2,
    episodes,
    img: doc.poster || (meta && meta.poster_url) || "",
    desc: String(doc.description || (meta && meta.description) || "").replace(/\r?\n/g, " ").slice(0, 900),
    coming_soon: false,
    trailer: doc.trailer || metaTrailer,
    vip_url: vipAll ? vipRefs.join("|") : ""
  };
}

async function daddyInsertMovie(payload) {
  const OPTIONAL_COLUMNS = ["vip_url", "coming_soon", "trailer", "genres", "countries", "downloadOverride", "telegramUrl", "episodes"];
  /* PROOFCHECK BEFORE THE DB WRITE (owner rule, applies to EVERY source):
     the links we are about to store are fetched server-side and their real
     content compared with the title. A definitive "the source plays a
     different film" (mismatch) or a dead link refuses the import; a blocked
     verification (bot wall) never does - the linkscan re-checks it later. */
  try {
    const items = [{ title: payload.title, url: payload.watchUrl }]
      .concat((payload.episodes || []).slice(0, 2).map(e => ({ title: payload.title, url: (e && (e.url || e.watchUrl)) || "" })))
      .filter(x => x.url)
      .slice(0, 4);
    const out = items.length ? await adminWrite({ action: "proof_links", payload: { items: items } }) : null;
    const bad = ((out && out.results) || []).find(r => r && (r.verdict === "mismatch" || r.verdict === "dead"));
    if (bad) {
      throw new Error(bad.verdict === "mismatch"
        ? "Proofcheck refused: the source video is \"" + (bad.file || "different content") + "\", not \"" + payload.title + "\""
        : "Proofcheck refused: the streaming link is dead (" + (bad.status || "404") + ")");
    }
  } catch (eProof) {
    if (/Proofcheck refused/.test(eProof.message || "")) throw eProof;
    /* verifier itself unreachable -> proceed (never block on our own outage) */
  }
  let attempt = { ...payload };
  for (;;) {
    try {
      const saved = await adminWrite({ action: "insert", table: "movies", payload: attempt });
      /* Never report an import as done when Supabase actually stored nothing. */
      if (!Array.isArray(saved) || !saved.length) {
        throw new Error("Supabase accepted the insert but saved 0 rows — check SUPABASE_SERVICE_ROLE_KEY in the deployment env and that the movies/series tables exist");
      }
      return saved;
    } catch (errIns) {
      if (/Could not find the|column .* does not exist|schema cache/i.test(errIns.message || "")) {
        const opt = OPTIONAL_COLUMNS.find(k => k in attempt);
        if (!opt) throw errIns;
        const { [opt]: dropped, ...rest } = attempt;
        attempt = rest;
        continue;
      }
      throw errIns;
    }
  }
}

async function daddyImportOne(slug, btnEl) {
  const status = document.getElementById("daddyMissingStatus");
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 ..."; }
  try {
    const doc = (await daddyQuery(DADDYM_DOC_QUERY + slug + '"][0]{title, description, category, type, trailer, "poster": image.asset->url, "dubber": translator->name, "parts": movieLinks[]{streamingLink, downloadLink}}'))[0];
    if (!doc) throw new Error("Not found on Daddy M");
    const payload = await daddyBuildPayload(doc);
    if (!payload) throw new Error("No video links on Daddy M for this title");
    const saved = await daddyInsertMovie(payload);
    if (window._daddyMissing) window._daddyMissing = window._daddyMissing.filter(d => d.slug !== slug);
    if (btnEl) btnEl.innerText = "\u2705 Imported";
    if (status) { status.style.color = "#25D366"; status.textContent = (saved && saved.duplicates)
      ? "\u2139\ufe0f \"" + payload.title + "\" is already in the library \u2014 no duplicate created."
      : "\u2705 Imported \"" + payload.title + "\""; }
    try { logActivity("Imported from Daddy M: \"" + payload.title + "\"."); } catch (eLog) {}
  } catch (err) {
    if (btnEl) { btnEl.disabled = false; btnEl.innerText = "\u26a0\ufe0f Retry"; }
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Import failed"); }
  }
}

/* Group standalone-episode docs of the same (missing) mother series so they
   import as ONE series row. Everything else stays one row per doc. */
function daddyMissingGroups(list) {
  const groups = new Map();
  (list || []).forEach(d => {
    const gk = d._mother
      ? d._mother + "::" + String(d.dubber || "").trim().toLowerCase()
      : "slug::" + d.slug;
    if (!groups.has(gk)) groups.set(gk, []);
    groups.get(gk).push(d);
  });
  return Array.from(groups.values());
}

/* Fetch every doc of a standalone-episode group and publish them as ONE
   series row (episodes combined in order) — works for multi-part movies too. */
async function daddyImportGroup(slugs, btnEl) {
  const status = document.getElementById("daddyMissingStatus");
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 ..."; }
  try {
    const docs = [];
    for (const s of (slugs || [])) {
      const d = (await daddyQuery(DADDYM_DOC_QUERY + s + '"][0]{title, description, category, type, trailer, "poster": image.asset->url, "dubber": translator->name, "parts": movieLinks[]{streamingLink, downloadLink}}'))[0];
      if (d) docs.push(d);
      await new Promise(res => setTimeout(res, 200));
    }
    if (!docs.length) throw new Error("Nothing found on Daddy M");
    const parts = [];
    docs.forEach(d => parts.push.apply(parts, (d.parts || []).filter(p => p && (p.streamingLink || p.downloadLink))));
    const first = docs[0];
    const asSeries = docs.some(d => /^s/i.test(String(d.type || "")));
    const payload = await daddyBuildPayload({ ...first, type: asSeries ? "Season" : first.type, parts });
    if (!payload) throw new Error("No video links on Daddy M for this title");
    await daddyInsertMovie(payload);
    if (window._daddyMissing) window._daddyMissing = window._daddyMissing.filter(d => (slugs || []).indexOf(d.slug) === -1);
    if (btnEl) btnEl.innerText = "\u2705 Imported";
    if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 Imported as one title: \"" + payload.title + "\" (" + parts.length + " part/episodes)."; }
    try { logActivity("Imported from Daddy M (grouped): \"" + payload.title + "\" with " + parts.length + " part/episodes."); } catch (eLog) {}
  } catch (err) {
    if (btnEl) { btnEl.disabled = false; btnEl.innerText = "\u26a0\ufe0f Retry"; }
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Group import failed"); }
  }
}

/* Append episodes/parts a Daddy M doc has that our row is missing. Matches
   the row by clean title OR mother-series title, same dubber. URL-deduped,
   numbering continues after the episodes already stored. */
async function daddyAppendEpisodes(doc) {
  if (!doc) throw new Error("Nothing to add");
  const newParts = (doc.parts || []).filter(p => p && (p.streamingLink || p.downloadLink));
  if (!newParts.length) throw new Error("No video links on Daddy M for this title");
  const rows = await adminRead("movies", { select: "id,title,dubber,type,episodes", limit: 20000 });
  const wanted = [daddyNormTitle(doc.title)];
  const epM = String(doc.title || "").match(/\b(?:episode|ep\.?)\s*\d{1,3}\s*$/i);
  if (epM && daddyNormTitle(doc.title.slice(0, epM.index))) wanted.push(daddyNormTitle(doc.title.slice(0, epM.index)));
  const dd = String(doc.dubber || "").trim().toLowerCase();
  const row = (rows || []).find(r => {
    const raw = String(r.title || "");
    let base = raw;
    let d = String(r.dubber || "").trim().toLowerCase();
    if (raw.includes(" - ")) {
      base = raw.split(" - ")[0].trim();
      if (!d || /^camaflix$/i.test(d)) d = String(raw.split(" - ").slice(1).join(" - ")).trim().toLowerCase();
    }
    if (wanted.indexOf(daddyNormTitle(base)) === -1) return false;
    return !dd || daddyDubberMatch(dd, d ? [d] : []);
  });
  if (!row) throw new Error("No matching CamaFlix row \u2014 import the title first");
  const eps = Array.isArray(row.episodes) ? row.episodes.slice() : [];
  const haveUrls = new Set();
  eps.forEach(e => { [e && e.url, e && e.dl, e && e.watchUrl, e && e.downloadUrl].forEach(u => { if (u) haveUrls.add(String(u).split(/[?#]/)[0]); }); });
  const isSeriesRow = String(row.type || "").toLowerCase() === "series";
  let appended = 0;
  newParts.forEach(p => {
    const parsed = parseUniversalLink(p.streamingLink || p.downloadLink || "");
    const dl = parseUniversalLink(p.downloadLink || p.streamingLink || "").downloadUrl;
    const url = parsed.watchUrl || dl || "";
    if (!url) return;
    const key = String(url).split(/[?#]/)[0];
    if (haveUrls.has(key)) return;
    haveUrls.add(key);
    if (isSeriesRow) {
      eps.push({ num: eps.length + 1, title: "Episode " + (eps.length + 1), url, dl: dl || "", added_at: new Date().toISOString() });
    } else {
      const L = partLetter(eps.length);
      eps.push({ part: L, title: "Part " + L, watchUrl: url, dl: dl || "", downloadUrl: dl || parsed.downloadUrl || "", server2Url: "" });
    }
    appended++;
  });
  if (!appended) return "Already up to date \u2014 no new episodes on Daddy M.";
  await adminWrite({ action: "update", table: "movies", match: { id: refIdOf(row) }, payload: { episodes: eps } });
  try { logActivity("Daddy M episodes: added " + appended + " new episode(s) to \"" + daddyCleanTitle(doc.title) + "\"."); } catch (eLog) {}
  try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eR) {}
  return "Added " + appended + " new episode(s) \u2014 total " + eps.length + ".";
}

async function daddyAddEpisodes(slug, btnEl) {
  const status = document.getElementById("daddyMissingStatus");
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 ..."; }
  try {
    const doc = (await daddyQuery(DADDYM_DOC_QUERY + slug + '"][0]{title, description, category, type, trailer, "poster": image.asset->url, "dubber": translator->name, "parts": movieLinks[]{streamingLink, downloadLink}}'))[0];
    if (!doc) throw new Error("Not found on Daddy M");
    const msg = await daddyAppendEpisodes(doc);
    if (btnEl) btnEl.innerText = "\u2705 Added";
    if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 " + msg; }
    if (window._daddyUpdates) window._daddyUpdates = window._daddyUpdates.filter(u => u.slug !== slug);
  } catch (err) {
    if (btnEl) { btnEl.disabled = false; btnEl.innerText = "\u26a0\ufe0f Retry"; }
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Add failed"); }
  }
}

async function daddyAddAllEpisodes(btnEl) {
  const status = document.getElementById("daddyMissingStatus");
  const list = (window._daddyUpdates || []).slice();
  if (!list.length) { if (status) status.textContent = "\u2705 Nothing to add."; return; }
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 Adding..."; }
  let ok = 0, failed = 0, fresh = 0;
  for (let i = 0; i < list.length; i++) {
    const u = list[i];
    if (status) status.textContent = "\ud83c\udfac Adding episodes " + (i + 1) + "/" + list.length + ": " + daddyCleanTitle(u.title) + " ...";
    try {
      const doc = (await daddyQuery(DADDYM_DOC_QUERY + u.slug + '"][0]{title, description, category, type, trailer, "poster": image.asset->url, "dubber": translator->name, "parts": movieLinks[]{streamingLink, downloadLink}}'))[0];
      if (!doc) { failed++; continue; }
      const msg = await daddyAppendEpisodes(doc);
      if (/^Added \d+/.test(msg)) { ok++; const mN = msg.match(/Added (\d+)/); fresh += mN ? parseInt(mN[1], 10) : 0; }
    } catch (eAdd) { failed++; }
    await new Promise(res => setTimeout(res, 300));
  }
  window._daddyUpdates = [];
  if (btnEl) { btnEl.disabled = false; btnEl.style.display = "none"; }
  if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 Episodes update finished \u2014 " + ok + " title(s) updated (" + fresh + " new episodes)" + (failed ? ", " + failed + " failed" : "") + "."; }
  try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eLoad) {}
}

async function daddyImportAll() {
  const list = window._daddyMissing || [];
  if (!list.length) return;
  const groups = daddyMissingGroups(list);
  if (!confirm("Import all " + groups.length + " missing titles from Daddy M straight into Supabase?\n\nStandalone episode docs of the same series are combined into ONE row. Each title is fetched with its poster, description, trailer, dubber and video links, then published live. This runs one by one and can take several minutes.")) return;
  const btn = document.getElementById("daddyImportAllBtn");
  const status = document.getElementById("daddyMissingStatus");
  const box = document.getElementById("daddyMissingBox");
  if (btn) btn.disabled = true;
  let ok = 0, failed = 0, noLinks = 0, lastErr = "";
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (status) { status.style.color = "#25D366"; status.textContent = "\u2b07\ufe0f Importing " + (i + 1) + "/" + groups.length + ": " + daddyCleanTitle(g[0].title) + (g.length > 1 ? " (" + g.length + " episode docs \u2192 one series)" : "") + " ..."; }
    try {
      const docs = [];
      for (const gd of g) {
        const doc = (await daddyQuery(DADDYM_DOC_QUERY + gd.slug + '"][0]{title, description, category, type, trailer, "poster": image.asset->url, "dubber": translator->name, "parts": movieLinks[]{streamingLink, downloadLink}}'))[0];
        if (doc) docs.push(doc);
        await new Promise(res => setTimeout(res, 200));
      }
      if (!docs.length) { failed++; continue; }
      const parts = [];
      docs.forEach(d => parts.push.apply(parts, (d.parts || []).filter(p => p && (p.streamingLink || p.downloadLink))));
      const first = docs[0];
      const asSeries = docs.some(d => /^s/i.test(String(d.type || "")));
      const payload = await daddyBuildPayload(g.length > 1 || parts.length > 1 ? { ...first, type: asSeries ? "Season" : first.type, parts } : first);
      if (!payload) { noLinks++; continue; }
      await daddyInsertMovie(payload);
      ok++;
      try { logActivity("Imported from Daddy M: \"" + payload.title + "\"."); } catch (eLog) {}
    } catch (eImp) { failed++; lastErr = (eImp && eImp.message) || lastErr || "unknown error"; }
    await new Promise(res => setTimeout(res, 250));
  }
  if (btn) { btn.disabled = false; btn.style.display = "none"; }
  window._daddyMissing = [];
  if (box) {
    box.innerHTML = failed
      ? '<div style="color:#ff6b6b;border:1px solid #7f1d1d;background:rgba(127,29,29,.25);padding:10px;border-radius:8px;margin-bottom:6px"><b>' + failed + " title" + (failed === 1 ? "" : "s") + " failed to save.</b> Last error: " + escAdminHtml(lastErr || "unknown") + (ok ? " \u2014 the other titles saved fine." : " Nothing was written to Supabase.") + "</div>"
        + '<div style="color:#25D366;padding:8px">\u2705 Bulk import finished \u2014 Saved to Supabase: ' + ok
        + (noLinks ? ", " + noLinks + " skipped (no video links on Daddy M)" : "") + ".</div>"
      : '<div style="color:#25D366;padding:8px">\u2705 Bulk import finished \u2014 Saved to Supabase: ' + ok
        + (noLinks ? ", " + noLinks + " skipped (no video links on Daddy M)" : "") + ".</div>";
  }
  if (status) {
    if (failed) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f Saved to Supabase: " + ok + " \u2022 Failed: " + failed + (lastErr ? " \u2014 " + lastErr : ""); }
    else { status.style.color = "#25D366"; status.textContent = "\u2705 Saved to Supabase: " + ok + " title" + (ok === 1 ? "" : "s") + "."; }
  }
  try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eLoad) {}
}

/* ===== OSHAKUR FILMS: full-catalog scan + import (via /api/admin "oshakur"
   proxy). Their site has no public JSON API and blocks cross-origin browser
   fetches, so slugs come from their sitemap and each /watch/<slug> page is
   parsed server-side into a Daddy-M-shaped doc, then fed through the SAME
   pipeline as the Daddy M importer (daddyBuildPayload -> daddyInsertMovie,
   daddyAppendEpisodes for new episodes). ===== */

function oshakurProxy(payload) {
  return adminWrite({ action: "oshakur", payload: payload });
}
/* One transient-failure retry for source-site batch fetches: a single dropped
   batch used to mark every title in it as failed. */
async function proxyWithRetry(fn) {
  let lastErr;
  for (let i = 0; i < 2; i++) {
    try { return await fn(); } catch (e) { lastErr = e; await new Promise(r => setTimeout(r, 800)); }
  }
  throw lastErr;
}

/* ===== CATALOG AUDIT ENGINE — client bridge (owner rule: nothing from ANY
   source reaches the DB, or even the missing-list comparison, without the
   mandatory proofcheck pass). Server side: /api/admin action=audit runs
   lib/catalog-auditor.js (news/promo drop, movie/series reclassification +
   episode parenting, dubber standardization, typo fixes, Erotic 18+ tagging,
   a/b/c/d part merging). A second pass with proof_links verdicts applies the
   liveness FALLBACK: dead/mismatch links delete the row; "unknown" (bot
   walls) NEVER deletes — the weekly linkscan re-checks it after import. ==== */

function srcAudit(payload) {
  return adminWrite({ action: "audit", payload: payload });
}

/* proof_links verifies up to 8 links per call — batch. */
async function proofLinksBatch(items) {
  const out = await adminWrite({ action: "proof_links", payload: { items: items } });
  return (out && out.data && out.data.results) || [];
}

/* Light pre-compare pass: rows built straight from a scan's entries/slugs.
   Returns the set of slugs the auditor dropped (news/promo/roundups) so the
   missing-list comparison never even sees them. Never blocks a scan — if the
   audit endpoint is unreachable the scan behaves exactly as before. */
async function srcPreCompareAudit(source, rows) {
  const dropped = new Set();
  let report = null;
  try {
    report = await srcAudit({ source: source, rows: rows });
    (report.dropped || []).forEach(d => { if (d.row && d.row.slug) dropped.add(String(d.row.slug).toLowerCase()); });
  } catch (eAu) { /* audit is an enhancement, not a gate */ }
  return { dropped: dropped, report: report };
}

/* Full audit + liveness for already-fetched docs: pass 1 audits, the report's
   proofItems go through proof_links in batches of 8, pass 2 re-audits with
   the verdicts so dead/mismatch rows fall back to deletion. */
async function srcAuditWithLiveness(source, docs, statusEl, baseMsg) {
  const rep1 = await srcAudit({ source: source, docs: docs });
  const items = (rep1 && rep1.proofItems) || [];
  let results = [];
  for (let i = 0; i < items.length; i += 8) {
    try { results.push.apply(results, await proofLinksBatch(items.slice(i, i + 8))); } catch (ePl) { /* unverifiable this round */ }
    if (statusEl && baseMsg) statusEl.textContent = baseMsg + " \u2014 proof links " + Math.min(i + 8, items.length) + "/" + items.length;
  }
  if (!results.length) return rep1;
  return srcAudit({ source: source, docs: docs, livenessResults: results, proofLimit: 200 });
}

/* Breakdown renderer shared by every source's "Audit & Proof Links" button. */
function renderAuditReport(box, label, report) {
  if (!box || !report || !report.summary) return;
  const s = report.summary;
  let html = '<div style="color:#fbbf24;padding:6px 2px;font-weight:700">\ud83d\udd0d ' + label + ' audit \u2014 '
    + s.movies + ' clean movies (' + s.movieParts + ' parts) \u2022 ' + s.series + ' parent series (' + s.episodes + ' episodes) \u2022 '
    + '<span style="color:#ff6b6b">' + s.dropped + ' dropped</span>'
    + (s.deadLinkDrops ? ' \u2022 <span style="color:#ff6b6b">' + s.deadLinkDrops + ' dead links</span>' : ' \u2022 <span style="color:#25D366">0 dead links</span>')
    + (s.reclassifiedToSeries ? ' \u2022 ' + s.reclassifiedToSeries + ' reclassified to series' : '') + '</div>';
  if ((report.dropped || []).length) {
    html += '<div style="color:#ff6b6b;padding:4px 2px;font-weight:700">\ud83d\udeab Dropped by the audit engine:</div>';
    report.dropped.slice(0, 80).forEach(d => {
      html += '<div style="padding:3px 2px;border-bottom:1px solid rgba(255,255,255,.07);font-size:12px">' + escAdminHtml(d.row.rawTitle || d.row.title || d.row.slug)
        + ' <span style="color:#9ca3af">\u2014 ' + escAdminHtml(String(d.reason || "").replace("news/promo: ", "")) + '</span></div>';
    });
    if (report.dropped.length > 80) html += '<div style="color:#9ca3af;padding:4px 2px;font-size:11.5px">... and ' + (report.dropped.length - 80) + ' more</div>';
  }
  const dead = report.deadLinks || [];
  if (dead.length) {
    html += '<div style="color:#ff6b6b;padding:8px 2px 4px;font-weight:700">\ud83d\udd17 Dead / mismatched links (deleted from the import set):</div>';
    dead.slice(0, 40).forEach(d => {
      html += '<div style="padding:3px 2px;border-bottom:1px solid rgba(255,255,255,.07);font-size:12px">' + escAdminHtml(d.describe)
        + ' <span style="color:#9ca3af">\u2014 ' + escAdminHtml(d.verdict) + (d.file ? ' (plays: ' + escAdminHtml(d.file) + ')' : '') + '</span></div>';
    });
  }
  if ((report.series || []).length) {
    const multi = report.series.filter(x => x.episodes.length > 1).sort((a, b) => b.episodes.length - a.episodes.length);
    if (multi.length) {
      html += '<div style="color:#25D366;padding:8px 2px 4px;font-weight:700">\ud83c\udfac Parented series (episodes grouped under one row):</div>';
      multi.slice(0, 40).forEach(x => {
        html += '<div style="padding:3px 2px;border-bottom:1px solid rgba(255,255,255,.07);font-size:12px">' + escAdminHtml(x.parentTitle)
          + ' \u2022 <span style="color:#9ca3af">' + escAdminHtml(x.dubber || "unknown") + ' \u2014 ' + x.episodes.length + ' eps</span></div>';
      });
    }
  }
  html += '<div style="color:#9ca3af;padding:6px 2px;font-size:11.5px">Import All runs this same audit + TMDB + link proofcheck before every insert; "unknown" link verdicts never block \u2014 the weekly linkscan re-checks them.</div>';
  box.innerHTML = html;
  box.style.display = "block";
}

/* "Audit & Proof Links" — one button per source screen. Takes the last scan's
   missing list, fetches the real pages in batches, runs the FULL audit
   (cleaned titles, episode parenting, dubber standardization, typo fixes,
   Erotic 18+ tagging, a/b/c/d part merges) AND the proof_links liveness
   fallback (dead/mismatch -> deleted from the import set; unknown -> kept).
   Run Scan first. */
const SRC_AUDIT_CAP = 120; /* keep one click bounded on serverless */

function srcAuditGuard(key, btnEl, statusSel) {
  const status = statusSel ? document.getElementById(statusSel) : null;
  if (btnEl) { btnEl.disabled = true; btnEl.dataset.label = btnEl.innerText; btnEl.innerText = "\u23f3 Auditing..."; }
  return {
    done: async (report, label, boxSel) => {
      if (btnEl) { btnEl.disabled = false; btnEl.innerText = "\u2705 Audited"; setTimeout(() => { btnEl.innerText = btnEl.dataset.label; }, 2500); }
      renderAuditReport(document.getElementById(boxSel), label, report);
      if (status) { status.style.color = "#fbbf24"; status.textContent = "\ud83d\udd0d Audit done \u2014 " + report.summary.dropped + " dropped, " + (report.summary.deadLinkDrops || 0) + " dead links."; }
      window["_audit_" + key] = report;
    },
    fail: (err) => {
      if (btnEl) { btnEl.disabled = false; btnEl.innerText = btnEl.dataset.label || "Audit"; }
      if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Audit failed"); }
    },
    status: status
  };
}

async function oshakurAudit(btnEl) {
  const list = (window._oshakurMissing || []).slice(0, SRC_AUDIT_CAP);
  if (!list.length) { alert("Run \u201cScan Oshakur Films\u201d first \u2014 the audit works on the scan results."); return; }
  const g = srcAuditGuard("oshakur", btnEl, "oshakurStatus");
  try {
    if (g.status) g.status.textContent = "\ud83d\udd0d Auditing Oshakur: fetching pages 0/" + list.length + " ...";
    const docs = await oshakurFetchDocs(list.map(d => d.slug), g.status, "\ud83d\udd0d Auditing Oshakur: fetching pages");
    const clean = docs.filter(d => d && !d.error);
    if (!clean.length) throw new Error("Could not fetch any Oshakur pages to audit");
    if (g.status) g.status.textContent = "\ud83d\udd0d Auditing " + clean.length + " Oshakur pages + proof links ...";
    const report = await srcAuditWithLiveness("oshakur", clean, g.status, "\ud83d\udd0d Oshakur audit");
    await g.done(report, "Oshakur", "oshakurBox");
  } catch (err) { g.fail(err); }
}

async function agasnowAudit(btnEl) {
  const list = (window._agasnowMissing || []).slice(0, SRC_AUDIT_CAP);
  if (!list.length) { alert("Run \u201cScan Agasobanuye Now\u201d first \u2014 the audit works on the scan results."); return; }
  const g = srcAuditGuard("agasnow", btnEl, "agasnowStatus");
  try {
    if (g.status) g.status.textContent = "\ud83d\udd0d Auditing Agasobanuye Now: fetching pages 0/" + list.length + " ...";
    const docs = [];
    for (let i = 0; i < list.length; i += 5) {
      const batch = list.slice(i, i + 5);
      try { docs.push.apply(docs, (await agasnowFetchDocs(batch, g.status, "\ud83d\udd0d Auditing Agasobanuye Now: fetching pages")) || []); } catch (eB) { /* skip batch */ }
      if (g.status) g.status.textContent = "\ud83d\udd0d Auditing Agasobanuye Now: fetching pages " + Math.min(i + 5, list.length) + "/" + list.length + " ...";
    }
    const clean = docs.filter(d => d && !d.error);
    if (!clean.length) throw new Error("Could not fetch any Agasobanuye Now pages to audit");
    if (g.status) g.status.textContent = "\ud83d\udd0d Auditing " + clean.length + " pages + proof links ...";
    const report = await srcAuditWithLiveness("agasnow", clean, g.status, "\ud83d\udd0d Agasobanuye Now audit");
    await g.done(report, "Agasobanuye Now", "agasnowBox");
  } catch (err) { g.fail(err); }
}

async function newSrcAudit(key, btnEl) {
  const cfg = NEW_SRC_CFG[key];
  if (!cfg) return;
  const els = newSrcEls(key);
  const list = (window["_newSrc_" + key] || []).slice(0, SRC_AUDIT_CAP);
  if (!list.length) { alert("Run \u201cScan " + cfg.label + "\u201d first \u2014 the audit works on the scan results."); return; }
  if (els.btn) { els.btn.disabled = true; els.btn.dataset.label = els.btn.innerText; els.btn.innerText = "\u23f3 Auditing..."; }
  try {
    if (els.status) { els.status.style.color = "#fbbf24"; els.status.textContent = "\ud83d\udd0d Auditing " + cfg.label + ": fetching pages 0/" + list.length + " ..."; }
    const docs = [];
    for (let i = 0; i < list.length; i += 6) {
      const batch = list.slice(i, i + 6);
      try { docs.push.apply(docs, (await proxyWithRetry(() => newSrcDocsFor(key, batch, els.status))) || []); } catch (eB) { /* skip batch */ }
      if (els.status) els.status.textContent = "\ud83d\udd0d Auditing " + cfg.label + ": fetching pages " + Math.min(i + 6, list.length) + "/" + list.length + " ...";
    }
    const clean = docs.filter(d => d && !d.error);
    if (!clean.length) throw new Error("Could not fetch any " + cfg.label + " pages to audit");
    if (els.status) els.status.textContent = "\ud83d\udd0d Auditing " + clean.length + " pages + proof links ...";
    const report = await srcAuditWithLiveness(key, clean, els.status, "\ud83d\udd0d " + cfg.label + " audit");
    if (els.btn) { els.btn.disabled = false; els.btn.innerText = "\u2705 Audited"; setTimeout(() => { els.btn.innerText = els.btn.dataset.label; }, 2500); }
    renderAuditReport(els.box, cfg.label, report);
    if (els.status) { els.status.style.color = "#fbbf24"; els.status.textContent = "\ud83d\udd0d Audit done \u2014 " + report.summary.dropped + " dropped, " + (report.summary.deadLinkDrops || 0) + " dead links."; }
    window["_audit_" + key] = report;
  } catch (err) {
    if (els.btn) { els.btn.disabled = false; els.btn.innerText = els.btn.dataset.label || "Audit"; }
    if (els.status) { els.status.style.color = "#ff6b6b"; els.status.textContent = "\u26a0\ufe0f " + (err.message || "Audit failed"); }
  }
}

/* ===== UNIFIED ALL-SOURCES SCAN — one staged queue over every fetcher, one
   audit pass over the COMBINED pool, one missing-catalog diff. Staged, not
   synchronous: each source is its own cheap catalog-list call (sitemaps /
   list APIs, no page crawling), so no single serverless request ever exceeds
   the timeout. Cross-source dedup happens inside auditCatalogRows on the
   canonical title::dubber key: rows are fed in priority order, so sources[0]
   owns the PRIMARY link and later same-key sources become backup mirrors.
   Priority (owner-set): Daddy M -> Agasobanuye Now -> Oshakur -> KinyaFilms
   -> Agasobanuye Live -> Agasobanuye Films -> NCD TV. ==== */

const ALL_SOURCES_CFG = [
  { key: "daddym", label: "Daddy M", checkbox: true, collect: async () => {
      const catalog = await daddyFetchCatalog();
      return (catalog || []).filter(d => d && d.slug).map(d => ({ source: "daddym", rawTitle: d.title || "", slug: d.slug, section: String(d.type || "").toLowerCase() === "series" ? "series" : "movie", dubber: d.dubber || "" }));
    } },
  { key: "agasnow", label: "Agasobanuye Now", checkbox: true, collect: async () => {
      const out = await agasnowProxy({ op: "sitemap" });
      return ((out && out.entries) || []).map(e => ({ source: "agasnow", rawTitle: (e.title || e.slug || "").replace(/-+/g, " "), slug: e.slug, section: e.type === "tv" ? "series" : "movie", dubber: "" }));
    } },
  { key: "oshakur", label: "Oshakur Films", checkbox: true, collect: async () => {
      const out = await oshakurProxy({ op: "sitemap" });
      return ((out && out.slugs) || []).map(slug => ({ source: "oshakur", rawTitle: slug.replace(/-+/g, " "), slug: slug, section: "movie", dubber: "" }));
    } },
  { key: "kinyafilms", label: "KinyaFilms", checkbox: true, collect: async () => {
      const entries = await kinyaScanEntries();
      return entries.map(e => ({ source: "kinyafilms", rawTitle: e.title || e.guess || "", slug: e.slug || e.k, section: e.type === "tv" ? "series" : "movie", dubber: e.dubber || "" }));
    } },
  { key: "agaslive", label: "Agasobanuye Live", checkbox: true, collect: async (statusEl) => {
      const entries = await agasliveScanEntries(statusEl);
      return entries.map(e => ({ source: "agaslive", rawTitle: e.title || e.guess || "", slug: e.slug || e.k, section: e.type === "tv" ? "series" : "movie", dubber: "" }));
    } },
  { key: "agasfilms", label: "Agasobanuye Films", checkbox: true, collect: async () => {
      const entries = await agasfilmsScanEntries();
      return entries.map(e => ({ source: "agasfilms", rawTitle: e.title || e.guess || "", slug: e.slug || e.k, section: e.type === "tv" ? "series" : "movie", dubber: "" }));
    } },
  { key: "ncdtv", label: "NCD TV", checkbox: true, collect: async () => {
      const entries = await ncdtvScanEntries();
      return entries.map(e => ({ source: "ncdtv", rawTitle: e.title || e.guess || "", slug: e.slug || e.k, section: e.type === "tv" ? "series" : "movie", dubber: "" }));
    } }
];

/* Pick the per-source import ref (slug / entry key) for one audited group.
   The FIRST source in the group's sources[] is the priority primary; its
   part/episode sourceSlug is the slug that source's own importer expects. */
function allSourcesImportRef(group) {
  const holders = (group.parts && group.parts.length ? group.parts : (group.episodes || []));
  for (const src of (group.sources || []).concat([null])) {
    const hit = holders.find(p => (p.source || null) === (src || null) || (!src && !p.source));
    if (hit) return { src: src || (hit.source || "oshakur"), slug: hit.sourceSlug };
  }
  return null;
}

function allSourcesRender() {
  const state = window._allScan;
  const box = document.getElementById("allsrcBox");
  if (!state || !box) return;
  const active = ALL_SOURCES_CFG.filter(s => { const cb = document.getElementById("allsrc-" + s.key); return !cb || cb.checked; }).map(s => s.key);
  const missing = state.missing.filter(m => m.sources.some(s => active.indexOf(s) !== -1));
  const s = state.report.summary;
  let html = '<div style="color:#fbbf24;padding:6px 2px;font-weight:700">\ud83c\udf10 ' + missing.length + ' missing of ' + (s.movies + s.series) + ' audited titles (pool: ' + s.input + ' rows from ' + state.perSource.length + ' sources \u2022 '
    + s.movies + ' clean movies \u2022 ' + s.series + ' parent series \u2022 '
    + '<span style="color:#ff6b6b">' + s.dropped + ' dropped</span>'
    + (s.crossSourceTitles ? ' \u2022 ' + s.crossSourceTitles + ' cross-source mirrors' : '') + ')</div>';
  if (state.errors.length) {
    html += '<div style="color:#9ca3af;padding:4px 2px;font-size:11.5px">\u26a0\ufe0f ' + escAdminHtml(state.errors.join(" \u2022 ")) + '</div>';
  }
  const importable = missing.filter(m => m.ref && m.ref.slug).length;
  if (importable) {
    html += '<div style="padding:6px 2px"><button type="button" id="allsrcImportAllBtn" class="ghost" onclick="allSourcesImportAll(this)" title="Import every missing title from this unified audit \u2014 each one from its priority source" style="padding:7px 14px;font-size:12.5px">\u2b07\ufe0f Import all ' + importable + ' missing</button></div>';
  }
  missing.slice(0, 400).forEach(m => {
    const ref = m.ref;
    const srcLabel = escAdminHtml(m.sources.join(" + "));
    let btn = "";
    if (ref && ref.src === "daddym") btn = '<button type="button" class="ghost" style="padding:4px 10px;font-size:11.5px" onclick="daddyImportOne(\'' + escAdminHtml(ref.slug) + '\', this)">\u2b07\ufe0f Import via Daddy M</button>';
    else if (ref && ref.src === "agasnow") btn = '<button type="button" class="ghost" style="padding:4px 10px;font-size:11.5px" onclick="agasnowImportOne(\'' + String(ref.slug).replace(/'/g, "\\'") + '\', \'' + (m.type === "series" ? "tv" : "movie") + '\', this)">\u2b07\ufe0f Import via Agasobanuye Now</button>';
    else if (ref && ref.src === "oshakur") btn = '<button type="button" class="ghost" style="padding:4px 10px;font-size:11.5px" onclick="oshakurImportOne(\'' + String(ref.slug).replace(/'/g, "\\'") + '\', this)">\u2b07\ufe0f Import via Oshakur</button>';
    else if (ref && NEW_SRC_CFG[ref.src]) btn = '<button type="button" class="ghost" style="padding:4px 10px;font-size:11.5px" onclick="newSrcImportOne(\'' + ref.src + '\', \'' + String(ref.slug).replace(/'/g, "\\'") + '\', this)">\u2b07\ufe0f Import via ' + escAdminHtml(NEW_SRC_CFG[ref.src].label) + '</button>';
    html += '<div style="display:flex;align-items:center;gap:8px;padding:5px 2px;border-bottom:1px solid rgba(255,255,255,.07)">'
      + '<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">' + escAdminHtml(m.title)
      + (m.dubber ? ' \u2022 <span style="color:#9ca3af">' + escAdminHtml(m.dubber) + '</span>' : '')
      + (m.type === "series" ? ' \u2022 <span style="color:#25D366">\ud83c\udfac series (' + m.eps + ' eps)</span>' : '')
      + (m.mirror ? ' \u2022 <span style="color:#60a5fa">\ud83d\uddc4 mirror: ' + escAdminHtml(m.mirror) + '</span>' : '')
      + (m.genre ? ' \u2022 <span style="color:#9ca3af">' + escAdminHtml(m.genre) + '</span>' : '') + '</div>'
      + '<div style="font-size:11px;color:#9ca3af">on: ' + srcLabel + '</div></div>'
      + btn + '</div>';
  });
  if (missing.length > 400) html += '<div style="color:#9ca3af;padding:6px 2px;font-size:12px">... and ' + (missing.length - 400) + ' more \u2014 narrow the source filter above.</div>';
  box.innerHTML = html;
  box.style.display = "block";
}

/* Import every missing title from the unified audit, one at a time, through
   each entry's priority-source importer (same pipeline as the per-item
   buttons: proofcheck + TMDB verify + insert). */
async function allSourcesImportAll(btnEl) {
  const state = window._allScan;
  const status = document.getElementById("allsrcStatus");
  if (!state || !Array.isArray(state.missing) || !state.missing.length) return;
  const items = state.missing.filter(m => m.ref && m.ref.slug);
  if (!items.length) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f No importable entries \u2014 the missing list has no source slugs"; }
    return;
  }
  if (!confirm("Import all " + items.length + " missing titles from the unified audit into Supabase?\n\nEach title is fetched from its priority source, proofchecked and TMDB-verified, then inserted. This runs one by one and can take several minutes. Keep this tab open and online.")) return;
  if (btnEl) btnEl.disabled = true;
  let ok = 0, failed = 0, lastErr = "";
  for (let i = 0; i < items.length; i++) {
    const m = items[i];
    if (status) { status.style.color = "#25D366"; status.textContent = "\u2b07\ufe0f Importing " + (i + 1) + "/" + items.length + ": " + (m.title || m.ref.slug) + " ..."; }
    try {
      if (m.ref.src === "daddym") await daddyImportOne(m.ref.slug, null);
      else if (m.ref.src === "agasnow") await agasnowImportOne(m.ref.slug, m.type === "series" ? "tv" : "movie", null);
      else if (m.ref.src === "oshakur") await oshakurImportOne(m.ref.slug, null);
      else if (NEW_SRC_CFG[m.ref.src]) await newSrcImportOne(m.ref.src, m.ref.slug, null);
      else throw new Error("No importer for source " + m.ref.src);
      ok++;
      state.missing = state.missing.filter(x => x !== m);
    } catch (eImp) { failed++; lastErr = (eImp && eImp.message) || lastErr || "unknown error"; }
    await new Promise(r => setTimeout(r, 250));
  }
  if (btnEl) btnEl.disabled = false;
  allSourcesRender();
  if (status) {
    if (failed) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f Saved to Supabase: " + ok + " \u2022 Failed: " + failed + (lastErr ? " \u2014 " + lastErr : ""); }
    else { status.style.color = "#25D366"; status.textContent = "\u2705 Saved to Supabase: " + ok + " title" + (ok === 1 ? "" : "s") + " from the unified audit."; }
  }
  try { logActivity("Unified import: saved to Supabase " + ok + ", failed " + failed + "."); } catch (eLog) {}
  try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eLoad) {}
}

async function allSourcesScan(btnEl) {
  const status = document.getElementById("allsrcStatus");
  const box = document.getElementById("allsrcBox");
  const oldLabel = btnEl ? btnEl.innerText : "";
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 Scanning..."; }
  try {
    if (box) box.style.display = "none";
    const stages = ALL_SOURCES_CFG.filter(s => { const cb = document.getElementById("allsrc-" + s.key); return !cb || cb.checked; });
    if (!stages.length) throw new Error("Select at least one source");
    const pool = [];
    const errors = [];
    for (let i = 0; i < stages.length; i++) {
      const st = stages[i];
      if (status) { status.style.color = "#25D366"; status.textContent = "Stage " + (i + 1) + "/" + stages.length + ": " + st.label + " \u2014 fetching catalog ..."; }
      try {
        const rows = await proxyWithRetry(() => st.collect(status));
        pool.push.apply(pool, rows);
        if (status) status.textContent = "Stage " + (i + 1) + "/" + stages.length + ": " + st.label + " \u2014 " + rows.length + " rows \u2713";
      } catch (eSrc) {
        errors.push(st.label + " failed (" + (eSrc.message || "unreachable") + ")");
      }
      await new Promise(r => setTimeout(r, 250)); /* staged queue, never one giant request */
    }
    if (!pool.length) throw new Error("No source returned catalog rows" + (errors.length ? " \u2014 " + errors.join("; ") : ""));
    if (status) status.textContent = "Auditing the combined pool (" + pool.length + " rows) ...";
    const report = await srcAudit({ source: "unified", rows: pool, proofLimit: 0 });
    if (!report || !report.summary) throw new Error("Audit pass failed");
    if (status) status.textContent = "Loading your CamaFlix library ...";
    const byTitle = await oshakurLibraryIndex();
    const missing = [];
    const pushMissing = (group, isSeries) => {
      const title = isSeries ? group.parentTitle : group.title;
      const k = daddyNormTitle(title);
      if (!k) return;
      const dd = String(group.dubber || "").trim().toLowerCase();
      const have = fuzzyHave(byTitle, k);
      const haveExact = byTitle.get(k);
      /* Same title + same dubber = have it. Same title + DIFFERENT dubber = a
         separate version worth importing (visitor-facing extra). */
      if (haveExact && (!dd || haveExact.unknown || daddyDubberMatch(dd, haveExact.dubbers))) return;
      if (have && !haveExact) return; /* typo-level match already covered */
      const ref = allSourcesImportRef(group);
      const sources = (group.sources && group.sources.length) ? group.sources.slice() : [ref ? ref.src : "oshakur"];
      missing.push({
        title: title, dubber: group.dubber || "", type: isSeries ? "series" : "movie",
        genre: group.genre || "", eps: isSeries ? (group.episodes || []).length : (group.parts || []).length,
        sources: sources, mirror: sources.length > 1 ? sources.slice(1).join(" + ") : "",
        ref: ref
      });
    };
    (report.movies || []).forEach(m => pushMissing(m, false));
    (report.series || []).forEach(sr => pushMissing(sr, true));
    window._allScan = { report: report, missing: missing, errors: errors, perSource: stages.map(s => s.key) };
    allSourcesRender();
    if (status) { status.style.color = "#fbbf24"; status.textContent = "\ud83c\udf10 " + missing.length + " missing \u2022 " + report.summary.dropped + " dropped \u2022 " + report.summary.crossSourceTitles + " cross-source mirrors."; }
    try { logActivity("Unified scan: " + pool.length + " rows from " + stages.length + " sources \u2014 " + missing.length + " missing after audit."); } catch (eLog) {}
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Unified scan failed"); }
  } finally {
    if (btnEl) { btnEl.disabled = false; btnEl.innerText = oldLabel; }
  }
}

/* Slug -> comparable title + mother series + episode number.
   "shaka-ilembe-ep8-senior"        -> mother "shaka ilembe", ep 8
   "la-casa-de-papel-s01-ep10-rocky" -> mother "la casa de papel", ep 10
   "homeland-s1ep3-rocky"           -> mother "homeland", ep 3
   "vis-a-vis-season-1"             -> SEASON ROOT, title "vis a vis season 1"
   "lupin-season-3"                 -> SEASON ROOT, title "lupin season 3"
   "robin-hood"                     -> no mother, no ep */
function oshakurSlugInfo(slug) {
  const s = String(slug || "").toLowerCase();
  /* Season-root slugs: Oshakur's /seasons catalog puts a WHOLE season on one
     page ("<base>-season-N"), so it imports as its own series titled
     "<Base> Season N" (Lupin Season 2/3/4 stay separate rows). */
  let m = s.match(/^(.*?)-seasons?-?(\d{1,2})$/);
  if (m && m[1]) return { title: (m[1].replace(/-+/g, " ").trim() + " Season " + (parseInt(m[2], 10) || 1)).trim(), mother: "", ep: 0, season: parseInt(m[2], 10) || 1, isSeason: true };
  /* Combined season+episode slugs ("homeland-s1ep3-rocky"). */
  m = s.match(/^(.*?)-s\d{1,2}ep\.?(\d{1,3})[ab]?(?:-.+)?$/);
  if (m && m[1]) return { title: s.replace(/-/g, " ").trim(), mother: m[1].replace(/-+/g, " ").trim(), ep: parseInt(m[2], 10) || 0, season: 0 };
  m = s.match(/^(.*?)(?:-s\d{1,2})?-(?:ep|e)\.?-?(\d{1,3})[ab]?(?:-.+)?$/);
  if (m && m[1]) return { title: s.replace(/-/g, " ").trim(), mother: m[1].replace(/-+/g, " ").trim(), ep: parseInt(m[2], 10) || 0, season: 0 };
  return { title: s.replace(/-/g, " ").trim(), mother: "", ep: 0, season: 0 };
}

/* Index the CamaFlix library the same way daddyMissingCheck does: by
   normalized base title -> dubbers / epsMax / isSeries. */
async function oshakurLibraryIndex() {
  let mine = [];
  try { mine = await adminRead("movies", { select: "title,dubber,type,episodes", limit: 20000 }); } catch (eRead) {}
  if (!mine || !mine.length) mine = (typeof MOVIES !== "undefined" ? MOVIES : []).map(m => ({ title: m.title, dubber: m.dubber, type: m.type, episodes: m.episodes }));
  const byTitle = new Map();
  (mine || []).forEach(m => {
    const raw = String(m.title || "");
    let base = raw;
    let d = String(m.dubber || "").trim();
    if (raw.includes(" - ")) {
      base = raw.split(" - ")[0].trim();
      if (!d || /^camaflix$/i.test(d)) d = raw.split(" - ").slice(1).join(" - ").trim();
    }
    const k = daddyNormTitle(base);
    if (!k) return;
    if (!byTitle.has(k)) byTitle.set(k, { dubbers: new Set(), unknown: false, epsMax: 0, isSeries: false });
    const entry = byTitle.get(k);
    if (d && !/^camaflix$/i.test(d)) entry.dubbers.add(d.toLowerCase());
    else entry.unknown = true;
    entry.epsMax = Math.max(entry.epsMax || 0, Array.isArray(m.episodes) ? m.episodes.length : 0);
    if (String(m.type || "").toLowerCase() === "series") entry.isSeries = true;
  });
  return byTitle;
}

async function oshakurScan() {
  const btn = document.getElementById("oshakurScanBtn");
  const status = document.getElementById("oshakurStatus");
  const box = document.getElementById("oshakurBox");
  const oldLabel = btn ? btn.innerText : "";
  if (btn) { btn.disabled = true; btn.innerText = "\u23f3 Scanning..."; }
  try {
    if (status) { status.style.color = "#25D366"; status.textContent = "Fetching Oshakur sitemap ..."; }
    if (box) box.style.display = "none";
    const out = await oshakurProxy({ op: "sitemap" });
    let slugs = (out && out.slugs) || [];
    if (!slugs.length) throw new Error("Oshakur sitemap returned no /watch/ links");
    /* Automatic pre-compare audit: news/promo/roundup slugs are dropped HERE so
       they never reach the missing list (owner rule — audit before comparing). */
    if (status) status.textContent = "Auditing Oshakur catalog (news/promo filter) ...";
    const pre = await srcPreCompareAudit("oshakur", slugs.map(slug => ({
      rawTitle: slug.replace(/-+/g, " "), slug: slug, section: "movie", dubber: ""
    })));
    const nDropped = pre.dropped.size;
    if (nDropped) slugs = slugs.filter(slug => !pre.dropped.has(String(slug).toLowerCase()));
    if (status) status.textContent = "Loading your CamaFlix library ...";
    const byTitle = await oshakurLibraryIndex();
    const missing = [];
    const updates = [];
    const seenMother = new Set();
    slugs.forEach(slug => {
      const info = oshakurSlugInfo(slug);
      if (info.mother && info.ep) {
        const mother = byTitle.get(daddyNormTitle(info.mother));
        if (mother && (mother.isSeries || mother.epsMax > 0) && info.ep > mother.epsMax) {
          if (!seenMother.has(info.mother)) {
            seenMother.add(info.mother);
            updates.push({ slug: slug, mother: info.mother, title: info.mother, ep: info.ep, mine: mother.epsMax, dubber: "" });
          }
          return;
        }
        if (mother) return; /* episode of a series we already have, up to date */
        if (!missing.some(x => x.mother === info.mother)) missing.push({ slug: slug, mother: info.mother, title: info.title, guess: info.mother.replace(/-/g, " ") });
        return;
      }
      const k = daddyNormTitle(info.title);
      if (fuzzyHave(byTitle, k)) return; /* already have, even with a source typo (dubber confirmed at import time) */
      missing.push({ slug: slug, mother: "", title: info.title, guess: info.title, isSeason: !!info.isSeason });
    });
    window._oshakurMissing = missing;
    window._oshakurUpdates = updates;
    if (!box) return;
    if (!missing.length && !updates.length) {
      box.innerHTML = '<div style="color:#25D366;padding:8px">\u2705 Nothing missing \u2014 CamaFlix already covers the Oshakur catalog (' + slugs.length + ' links scanned).</div>';
      box.style.display = "block";
      const ia = document.getElementById("oshakurImportAllBtn");
      if (ia) ia.style.display = "none";
      if (status) status.textContent = "\u2705 Nothing missing from Oshakur.";
      return;
    }
    let html = '<div style="color:#fbbf24;padding:6px 2px;font-weight:700">\ud83c\udf0d ' + missing.length + ' likely-missing of ' + slugs.length + ' Oshakur links (titles + dubbers confirmed from their pages during import)'
      + (nDropped ? ' \u2022 <span style="color:#ff6b6b">' + nDropped + ' news/promo links auto-dropped by the audit engine</span>' : '') + ':</div>';
    missing.slice(0, 400).forEach(d => {
      html += '<div style="display:flex;align-items:center;gap:8px;padding:5px 2px;border-bottom:1px solid rgba(255,255,255,.07)">'
        + '<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">' + escAdminHtml(d.guess) + (d.mother ? ' \u2022 <span style="color:#25D366">\ud83c\udfac episodes \u2192 one series</span>' : (d.isSeason ? ' \u2022 <span style="color:#25D366">\ud83d\udcfa season \u2192 one series</span>' : '')) + '</div>'
        + '<div style="font-size:11px;color:#9ca3af">' + escAdminHtml(d.slug) + '</div></div>'
        + '<button type="button" class="ghost" style="padding:4px 10px;font-size:11.5px" onclick="oshakurImportOne(\'' + d.slug + '\', this)">\u2b07\ufe0f Import</button></div>';
    });
    if (missing.length > 400) html += '<div style="color:#9ca3af;padding:6px 2px;font-size:12px">... and ' + (missing.length - 400) + ' more (use Import all)</div>';
    if (updates.length) {
      html += '<div style="color:#25D366;padding:10px 2px 4px;font-weight:700">\ud83c\udfac ' + updates.length + ' series with NEW episodes on Oshakur:</div>';
      updates.forEach(u => {
        html += '<div style="display:flex;align-items:center;gap:8px;padding:5px 2px;border-bottom:1px solid rgba(255,255,255,.07)">'
          + '<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">' + escAdminHtml(u.title) + '</div>'
          + '<div style="font-size:11px;color:#9ca3af">you have ' + u.mine + ' episodes \u2022 Oshakur has EP' + u.ep + '</div></div>'
          + '<button type="button" class="ghost" style="padding:4px 10px;font-size:11.5px" onclick="oshakurAddEpisodes(\'' + u.slug + '\', this)">\u2795 Add episodes</button></div>';
      });
      html += '<div style="padding:8px 2px"><button type="button" class="ghost" style="padding:5px 12px;font-size:12px" onclick="oshakurAddAllEpisodes(this)">\u2b07\ufe0f Add all new episodes</button></div>';
    }
    box.innerHTML = html;
    box.style.display = "block";
    const ia2 = document.getElementById("oshakurImportAllBtn");
    if (ia2 && missing.length) { ia2.style.display = "inline-block"; ia2.innerText = "\u2b07\ufe0f Import all " + missing.length + " missing"; }
    if (status) { status.style.color = "#fbbf24"; status.textContent = "\ud83c\udf0d " + missing.length + " likely missing, " + updates.length + " series with new episodes."; }
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Scan failed"); }
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = oldLabel; }
  }
}

/* Fetch Oshakur pages in small batches (serverless-friendly), tolerating
   per-page failures. */
async function oshakurFetchDocs(slugs, statusEl, baseMsg) {
  const docs = [];
  for (let i = 0; i < slugs.length; i += 6) {
    const batch = slugs.slice(i, i + 6);
    try {
      const out = await oshakurProxy({ op: "pages", slugs: batch });
      if (out && Array.isArray(out.docs)) docs.push.apply(docs, out.docs);
    } catch (eBatch) { /* skip failed batch */ }
    if (statusEl && baseMsg) statusEl.textContent = baseMsg + " (" + Math.min(i + 6, slugs.length) + "/" + slugs.length + ")";
    await new Promise(r => setTimeout(r, 150));
  }
  return docs;
}

async function oshakurImportOne(slug, btnEl) {
  const status = document.getElementById("oshakurStatus");
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 ..."; }
  try {
    const docs = await oshakurFetchDocs([slug], status, "Fetching");
    const doc = docs.find(d => d && d.slug === slug && !d.error);
    if (!doc) throw new Error("Could not load the Oshakur page");
    const payload = await daddyBuildPayload(doc);
    if (!payload) throw new Error("No video links on the Oshakur page");
    await daddyInsertMovie(payload);
    if (window._oshakurMissing) window._oshakurMissing = window._oshakurMissing.filter(d => d.slug !== slug);
    if (btnEl) btnEl.innerText = "\u2705 Imported";
    if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 Imported \"" + payload.title + "\""; }
    try { logActivity("Imported from Oshakur: \"" + payload.title + "\"."); } catch (eLog) {}
  } catch (err) {
    if (btnEl) { btnEl.disabled = false; btnEl.innerText = "\u26a0\ufe0f Retry"; }
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Import failed"); }
  }
}

async function oshakurImportAll() {
  const list = (window._oshakurMissing || []).slice();
  if (!list.length) return;
  if (!confirm("Import all " + list.length + " likely-missing titles from Oshakur Films into Supabase?\n\nEach title's real title, dubber, poster, description and video links are read from their pages (batches of 6). Titles you already have with the same dubber are skipped automatically. This runs one by one and can take a long while \u2014 keep this tab open.")) return;
  const btn = document.getElementById("oshakurImportAllBtn");
  const status = document.getElementById("oshakurStatus");
  const box = document.getElementById("oshakurBox");
  if (btn) btn.disabled = true;
  const byTitle = await oshakurLibraryIndex();
  let ok = 0, skipped = 0, failed = 0, noLinks = 0;
  for (let i = 0; i < list.length; i += 6) {
    const batch = list.slice(i, i + 6);
    if (status) { status.style.color = "#25D366"; status.textContent = "\u2b07\ufe0f Importing from Oshakur " + Math.min(i + 6, list.length) + "/" + list.length + " ..."; }
    const docs = [];
    try {
      const out = await proxyWithRetry(() => oshakurProxy({ op: "pages", slugs: batch.map(d => d.slug) }));
      if (out && Array.isArray(out.docs)) docs.push.apply(docs, out.docs);
    } catch (eBatch) { failed += batch.length; continue; }
    for (const d of batch) {
      const doc = docs.find(x => x && x.slug === d.slug && !x.error);
      if (!doc) { failed++; continue; }
      try {
        const title = daddyCleanTitle(doc.title) || (d.mother ? d.mother.replace(/-/g, " ") : d.title);
        const dd = String(doc.dubber || "").trim().toLowerCase();
        const k = daddyNormTitle(title);
        const have = byTitle.get(k);
        if (have && (!dd || daddyDubberMatch(dd, have.dubbers) || have.unknown)) { skipped++; continue; }
        /* Episode slugs of a series we do NOT have yet: import as one series. */
        const info = oshakurSlugInfo(d.slug);
        if (info.mother && info.ep) {
          const sibs = list.filter(x => oshakurSlugInfo(x.slug).mother === info.mother);
          if (sibs.length > 1 && sibs[0].slug !== d.slug) { skipped++; continue; } /* imported with the first sibling */
          const motherTitle = info.mother.replace(/-/g, " ");
          const payload = await daddyBuildPayload({ title: motherTitle, dubber: doc.dubber, category: doc.category, type: "Season", poster: doc.poster, description: doc.description, parts: docs.filter(x => x && !x.error && oshakurSlugInfo(x.slug).mother === info.mother).reduce((acc, x) => acc.concat(x.parts || []), []) });
          if (!payload) { noLinks++; continue; }
          await daddyInsertMovie(payload);
          ok++;
          try { logActivity("Imported from Oshakur (series): \"" + payload.title + "\" with " + payload.episodes.length + " episodes."); } catch (eLog2) {}
        } else {
          const payload = await daddyBuildPayload(doc);
          if (!payload) { noLinks++; continue; }
          await daddyInsertMovie(payload);
          ok++;
          try { logActivity("Imported from Oshakur: \"" + payload.title + "\"."); } catch (eLog3) {}
        }
        if (have) have.dubbers.add(dd || "unknown");
      } catch (eImp) { failed++; }
      await new Promise(r => setTimeout(r, 200));
    }
  }
  if (btn) { btn.disabled = false; btn.style.display = "none"; }
  window._oshakurMissing = [];
  if (box) {
    box.innerHTML = '<div style="color:#25D366;padding:8px">\u2705 Oshakur import finished \u2014 ' + ok + " imported"
      + (skipped ? ", " + skipped + " skipped (already have that dubber's version)" : "")
      + (noLinks ? ", " + noLinks + " skipped (no video links)" : "")
      + (failed ? ", " + failed + " failed" : "") + ".</div>";
  }
  if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 Imported " + ok + " titles from Oshakur."; }
  try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eLoad) {}
}

async function oshakurAddEpisodes(slug, btnEl) {
  const status = document.getElementById("oshakurStatus");
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 ..."; }
  try {
    const docs = await oshakurFetchDocs([slug], status, "Fetching");
    const doc = docs.find(d => d && d.slug === slug && !d.error);
    if (!doc) throw new Error("Could not load the Oshakur page");
    /* Rewrite the episode title so daddyAppendEpisodes matches the mother row
       ("shaka-ilembe-ep8-senior" -> "Shaka Ilembe Episode 8"). */
    const info = oshakurSlugInfo(slug);
    const motherTitle = (info.mother || doc.title).replace(/-+/g, " ");
    const msg = await daddyAppendEpisodes({ title: daddyCleanTitle(motherTitle) + " Episode " + info.ep, dubber: doc.dubber, parts: doc.parts });
    if (btnEl) btnEl.innerText = "\u2705 Added";
    if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 " + msg; }
    if (window._oshakurUpdates) window._oshakurUpdates = window._oshakurUpdates.filter(u => u.slug !== slug);
  } catch (err) {
    if (btnEl) { btnEl.disabled = false; btnEl.innerText = "\u26a0\ufe0f Retry"; }
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Add failed"); }
  }
}

async function oshakurAddAllEpisodes(btnEl) {
  const status = document.getElementById("oshakurStatus");
  const list = (window._oshakurUpdates || []).slice();
  if (!list.length) { if (status) status.textContent = "\u2705 Nothing to add."; return; }
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 Adding..."; }
  let ok = 0, failed = 0, fresh = 0;
  for (let i = 0; i < list.length; i++) {
    const u = list[i];
    if (status) status.textContent = "\ud83c\udfac Adding episodes " + (i + 1) + "/" + list.length + ": " + escAdminHtml(u.title) + " ...";
    try {
      const docs = await oshakurFetchDocs([u.slug], status, "Fetching");
      const doc = docs.find(d => d && d.slug === u.slug && !d.error);
      if (!doc) { failed++; continue; }
      const info = oshakurSlugInfo(u.slug);
      const motherTitle = (info.mother || doc.title).replace(/-+/g, " ");
      const msg = await daddyAppendEpisodes({ title: daddyCleanTitle(motherTitle) + " Episode " + info.ep, dubber: doc.dubber, parts: doc.parts });
      if (/^Added \d+/.test(msg)) { ok++; const mN = msg.match(/Added (\d+)/); fresh += mN ? parseInt(mN[1], 10) : 0; }
    } catch (eAdd) { failed++; }
    await new Promise(r => setTimeout(r, 300));
  }
  window._oshakurUpdates = [];
  if (btnEl) { btnEl.disabled = false; btnEl.style.display = "none"; }
  if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 Oshakur episodes update finished \u2014 " + ok + " series updated (" + fresh + " new episodes)" + (failed ? ", " + failed + " failed" : "") + "."; }
  try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eLoad) {}
}

/* ===== AGASOBANUYE NOW: full-catalog scan + import (via /api/admin
   "agasnow" proxy). Sitemaps give ~2,973 movies + ~713 series with the type
   in the path and the dubber in the slug. Movies carry a direct mp4 stream
   (from their ArtPlayer /embed/movie/<slug> page) + a /download/ mp4 from
   the watch page. Each series page lists every episode as a
   /watch/tv/<slug>/<season>/<ep> link whose page holds that episode's
   stream + download. Everything feeds through the SAME Daddy-M pipeline
   (daddyBuildPayload -> daddyInsertMovie / daddyAppendEpisodes). ===== */

function agasnowProxy(payload) {
  return adminWrite({ action: "agasnow", payload: payload });
}

/* Does the real media filename an embed page plays agree with the title we
   are about to store? Compares normalized words, ignoring the episode
   prefix ("S01 - EP01 -") and the dubber tail (" - Perfect"). When the
   source itself mislabeled its video, the import refuses it instead of
   putting the wrong movie under the wrong title again. */
function streamFileMatches(title, file) {
  if (!file) return true;
  const norm = (s) => String(s || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "").trim();
  const a = norm(String(title || "").replace(/\s*by\s+[^-]*$/i, ""));
  const f = norm(String(file).replace(/^S\d+\s*-\s*EP\d+\s*-\s*/i, "").split(/\s+-\s+/)[0]);
  const ff = norm(file);
  if (!a || !f) return true;
  if (ff.includes(a) || a.includes(ff) || f.includes(a) || a.includes(f)) return true;
  return a.length > 5 && f.length > 5 && a.slice(0, 12) === f.slice(0, 12);
}

/* Slug -> { title, dubber } guesses (mirrors the server-side helper; used for
   scan-time display + matching \u2014 real values are confirmed at import). */
function agasnowSlugParts(slug) {
  const s = String(slug || "").toLowerCase().replace(/^agasobanuye-/, "").replace(/^movie-/, "");
  const i = s.lastIndexOf("-by-");
  if (i > 0) return { title: s.slice(0, i).replace(/-+/g, " ").trim(), dubber: s.slice(i + 4).replace(/-+/g, " ").trim() };
  return { title: s.replace(/-+/g, " ").trim(), dubber: "" };
}

async function agasnowScan() {
  const btn = document.getElementById("agasnowScanBtn");
  const status = document.getElementById("agasnowStatus");
  const box = document.getElementById("agasnowBox");
  const oldLabel = btn ? btn.innerText : "";
  if (btn) { btn.disabled = true; btn.innerText = "\u23f3 Scanning..."; }
  try {
    if (status) { status.style.color = "#25D366"; status.textContent = "Fetching Agasobanuye Now sitemaps ..."; }
    if (box) box.style.display = "none";
    const out = await agasnowProxy({ op: "sitemap" });
    let entries = (out && out.entries) || [];
    if (!entries.length) throw new Error("Agasobanuye Now sitemaps returned no titles");
    /* Automatic pre-compare audit (news/promo filter) before the library comparison. */
    if (status) status.textContent = "Auditing Agasobanuye Now catalog (news/promo filter) ...";
    const preAg = await srcPreCompareAudit("agasnow", entries.map(e => ({
      rawTitle: (e.title || e.slug || "").replace(/-+/g, " "), slug: e.slug,
      section: e.type === "tv" ? "series" : "movie", dubber: ""
    })));
    const agDropped = preAg.dropped.size;
    if (agDropped) entries = entries.filter(e => !preAg.dropped.has(String(e.slug).toLowerCase()));
    if (status) status.textContent = "Loading your CamaFlix library ...";
    const byTitle = await oshakurLibraryIndex();
    const missing = [];
    const tvHave = [];
    entries.forEach(e => {
      const gi = agasnowSlugParts(e.slug);
      const k = daddyNormTitle(gi.title);
      if (!k) return;
      if (fuzzyHave(byTitle, k)) { if (e.type === "tv") tvHave.push(e); return; }
      missing.push({ slug: e.slug, type: e.type, title: gi.title, guess: gi.title, dubber: gi.dubber });
    });
    window._agasnowMissing = missing;
    window._agasnowTvHave = tvHave;
    if (!box) return;
    if (!missing.length) {
      box.innerHTML = '<div style="color:#25D366;padding:8px">\u2705 Nothing missing \u2014 CamaFlix already covers all ' + entries.length + ' Agasobanuye Now titles.</div>';
      box.style.display = "block";
      const ia = document.getElementById("agasnowImportAllBtn");
      if (ia) ia.style.display = "none";
    } else {
      const nMovies = missing.filter(d => d.type === "movie").length;
      let html = '<div style="color:#fbbf24;padding:6px 2px;font-weight:700">\ud83d\udc1d ' + missing.length + ' likely-missing of ' + entries.length + ' Agasobanuye Now titles (' + nMovies + ' movies, ' + (missing.length - nMovies) + ' series \u2014 titles + dubbers confirmed from their pages during import)'
        + (agDropped ? ' \u2022 <span style="color:#ff6b6b">' + agDropped + ' news/promo auto-dropped</span>' : '') + ':</div>';
      missing.slice(0, 400).forEach(d => {
        html += '<div style="display:flex;align-items:center;gap:8px;padding:5px 2px;border-bottom:1px solid rgba(255,255,255,.07)">'
          + '<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">' + escAdminHtml(d.guess) + (d.dubber ? ' \u2022 <span style="color:#9ca3af">' + escAdminHtml(d.dubber) + '</span>' : '') + (d.type === "tv" ? ' \u2022 <span style="color:#25D366">\ud83c\udfac series</span>' : '') + '</div>'
          + '<div style="font-size:11px;color:#9ca3af">' + escAdminHtml(d.slug) + '</div></div>'
          + '<button type="button" class="ghost" style="padding:4px 10px;font-size:11.5px" onclick="agasnowImportOne(\'' + d.slug.replace(/'/g, "\\'") + '\', \'' + d.type + '\', this)">\u2b07\ufe0f Import</button></div>';
      });
      if (missing.length > 400) html += '<div style="color:#9ca3af;padding:6px 2px;font-size:12px">... and ' + (missing.length - 400) + ' more (use Import all)</div>';
      box.innerHTML = html;
      box.style.display = "block";
      const ia2 = document.getElementById("agasnowImportAllBtn");
      if (ia2) { ia2.style.display = "inline-block"; ia2.innerText = "\u2b07\ufe0f Import all " + missing.length + " missing"; }
    }
    const ub = document.getElementById("agasnowUpdatesBtn");
    if (ub) { ub.style.display = tvHave.length ? "inline-block" : "none"; ub.innerText = "\ud83d\udd04 Check new episodes (" + tvHave.length + " series)"; }
    if (status) { status.style.color = "#fbbf24"; status.textContent = "\ud83d\udc1d " + missing.length + " likely missing of " + entries.length + "."; }
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Scan failed"); }
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = oldLabel; }
  }
}

/* Fetch detail (+ movie watch/embed) pages in serverless-friendly batches. */
async function agasnowFetchDocs(items, statusEl, baseMsg) {
  const docs = [];
  for (let i = 0; i < items.length; i += 3) {
    const batch = items.slice(i, i + 3);
    try {
      const out = await agasnowProxy({ op: "pages", slugs: batch });
      if (out && Array.isArray(out.docs)) docs.push.apply(docs, out.docs);
    } catch (eBatch) { /* skip failed batch */ }
    if (statusEl && baseMsg) statusEl.textContent = baseMsg + " (" + Math.min(i + 3, items.length) + "/" + items.length + ")";
    await new Promise(r => setTimeout(r, 150));
  }
  return docs;
}

/* Fetch every episode's stream + download for one TV series, batches of 5. */
async function agasnowFetchEps(slug, eps, statusEl, baseMsg) {
  const parts = [];
  for (let i = 0; i < eps.length; i += 5) {
    const batch = eps.slice(i, i + 5);
    try {
      const out = await agasnowProxy({ op: "eps", slug: slug, eps: batch });
      if (out && Array.isArray(out.parts)) parts.push.apply(parts, out.parts);
    } catch (eBatch) { /* skip failed batch */ }
    if (statusEl && baseMsg) statusEl.textContent = baseMsg + " \u2014 EP " + Math.min(i + 5, eps.length) + "/" + eps.length;
    await new Promise(r => setTimeout(r, 150));
  }
  return parts;
}

async function agasnowBuildAndInsert(doc, statusEl) {
  let parts = doc.parts || [];
  if (doc.type === "Season") {
    if (!doc.episodes || !doc.episodes.length) throw new Error("No episodes listed on the Agasobanuye Now page");
    parts = await agasnowFetchEps(doc.slug, doc.episodes, statusEl, "Fetching episodes");
    if (!parts.length) throw new Error("No episode video links found");
  }
  if (!streamFileMatches(doc.title, doc.streamFile)) throw new Error("Refused: their video file is \"" + doc.streamFile + "\", not \"" + doc.title + "\" - re-check on the source site");
  const payload = await daddyBuildPayload({ title: doc.title, dubber: doc.dubber, category: "", type: doc.type, poster: doc.poster, description: doc.description, parts: parts });
  if (!payload) throw new Error("No video links on the Agasobanuye Now page");
  const saved = await daddyInsertMovie(payload);
  if (saved && saved.duplicates) { try { Object.defineProperty(payload, "duplicates", { value: saved.duplicates, enumerable: false }); } catch (eDup) {} }
  return payload;
}

async function agasnowImportOne(slug, type, btnEl) {
  const status = document.getElementById("agasnowStatus");
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 ..."; }
  try {
    const docs = await agasnowFetchDocs([{ slug: slug, type: type }], status, "Fetching");
    const doc = docs.find(d => d && d.slug === slug && !d.error);
    if (!doc) throw new Error("Could not load the Agasobanuye Now page");
    const payload = await agasnowBuildAndInsert(doc, status);
    if (window._agasnowMissing) window._agasnowMissing = window._agasnowMissing.filter(d => d.slug !== slug);
    if (btnEl) btnEl.innerText = "\u2705 Imported";
    if (status) { status.style.color = "#25D366"; status.textContent = (payload && payload.duplicates)
      ? "\u2139\ufe0f \"" + payload.title + "\" is already in the library \u2014 no duplicate created."
      : "\u2705 Imported \"" + payload.title + "\"" + (payload.episodes && payload.episodes.length ? " (" + payload.episodes.length + " episodes)" : ""); }
    try { logActivity("Imported from Agasobanuye Now: \"" + payload.title + "\"."); } catch (eLog) {}
  } catch (err) {
    if (btnEl) { btnEl.disabled = false; btnEl.innerText = "\u26a0\ufe0f Retry"; }
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Import failed"); }
  }
}

async function agasnowImportAll() {
  const list = (window._agasnowMissing || []).slice();
  if (!list.length) return;
  const nSeries = list.filter(d => d.type === "tv").length;
  if (!confirm("Import all " + list.length + " likely-missing titles from Agasobanuye Now into Supabase?\n\n" + (list.length - nSeries) + " movies + " + nSeries + " series. Each title's real title, dubber, poster, description and video links are read from their pages. Series import EVERY episode (batches of 5), so titles with 300+ episodes take a long while \u2014 keep this tab open and online.")) return;
  const btn = document.getElementById("agasnowImportAllBtn");
  const status = document.getElementById("agasnowStatus");
  const box = document.getElementById("agasnowBox");
  if (btn) btn.disabled = true;
  const byTitle = await oshakurLibraryIndex();
  let ok = 0, skipped = 0, failed = 0, noLinks = 0, mismatched = 0;
  /* Movies first (fast, 3-page batches), then series one by one. */
  const movies = list.filter(d => d.type !== "tv");
  const series = list.filter(d => d.type === "tv");
  for (let i = 0; i < movies.length; i += 3) {
    const batch = movies.slice(i, i + 3);
    if (status) { status.style.color = "#25D366"; status.textContent = "\u2b07\ufe0f Importing movies from Agasobanuye Now " + Math.min(i + 3, movies.length) + "/" + movies.length + " ..."; }
    const docs = [];
    try {
      const out = await proxyWithRetry(() => agasnowProxy({ op: "pages", slugs: batch.map(d => ({ slug: d.slug, type: d.type })) }));
      if (out && Array.isArray(out.docs)) docs.push.apply(docs, out.docs);
    } catch (eBatch) { failed += batch.length; continue; }
    for (const d of batch) {
      const doc = docs.find(x => x && x.slug === d.slug && !x.error);
      if (!doc) { failed++; continue; }
      try {
        const title = daddyCleanTitle(doc.title) || d.title;
        const dd = String(doc.dubber || "").trim().toLowerCase();
        const have = byTitle.get(daddyNormTitle(title));
        if (have && (!dd || daddyDubberMatch(dd, have.dubbers) || have.unknown)) { skipped++; continue; }
        if (!have && fuzzyHave(byTitle, daddyNormTitle(title))) { skipped++; continue; } /* typo duplicate */
        if (!streamFileMatches(title, doc.streamFile)) { mismatched++; continue; }
        const payload = await daddyBuildPayload(doc);
        if (!payload) { noLinks++; continue; }
        await daddyInsertMovie(payload);
        ok++;
        try { logActivity("Imported from Agasobanuye Now: \"" + payload.title + "\"."); } catch (eLog) {}
        if (have) have.dubbers.add(dd || "unknown");
      } catch (eImp) { failed++; }
      await new Promise(r => setTimeout(r, 200));
    }
  }
  for (let i = 0; i < series.length; i++) {
    const d = series[i];
    if (status) { status.style.color = "#25D366"; status.textContent = "\ud83c\udfac Importing series " + (i + 1) + "/" + series.length + ": " + d.title + " ..."; }
    try {
      const docs = await agasnowFetchDocs([{ slug: d.slug, type: "tv" }], status, "Fetching");
      const doc = docs.find(x => x && x.slug === d.slug && !x.error);
      if (!doc) { failed++; continue; }
      const dd = String(doc.dubber || "").trim().toLowerCase();
      const have = byTitle.get(daddyNormTitle(daddyCleanTitle(doc.title) || d.title));
      if (have && (!dd || daddyDubberMatch(dd, have.dubbers) || have.unknown)) { skipped++; continue; }
      if (!have && fuzzyHave(byTitle, daddyNormTitle(daddyCleanTitle(doc.title) || d.title))) { skipped++; continue; } /* typo duplicate */
      const payload = await agasnowBuildAndInsert(doc, status);
      ok++;
      try { logActivity("Imported from Agasobanuye Now (series): \"" + payload.title + "\" with " + payload.episodes.length + " episodes."); } catch (eLog2) {}
      if (have) have.dubbers.add(dd || "unknown");
    } catch (eSer) { failed++; }
    await new Promise(r => setTimeout(r, 200));
  }
  if (btn) { btn.disabled = false; btn.style.display = "none"; }
  window._agasnowMissing = [];
  if (box) {
    box.innerHTML = '<div style="color:#25D366;padding:8px">\u2705 Agasobanuye Now import finished \u2014 ' + ok + " imported"
      + (skipped ? ", " + skipped + " skipped (already have that dubber's version)" : "")
      + (noLinks ? ", " + noLinks + " skipped (no video links)" : "")
      + (mismatched ? ", " + mismatched + " REFUSED (source video does not match the title)" : "")
      + (failed ? ", " + failed + " failed" : "") + ".</div>";
  }
  if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 Imported " + ok + " titles from Agasobanuye Now."; }
  try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eLoad) {}
}

/* Series we already have: fetch their episode lists and report series where
   Agasobanuye Now has MORE episodes than our rows. */
async function agasnowCheckUpdates(btnEl) {
  const status = document.getElementById("agasnowStatus");
  const box = document.getElementById("agasnowBox");
  const list = (window._agasnowTvHave || []).slice();
  if (!list.length) { if (status) status.textContent = "\u2705 No series to check."; return; }
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 Checking..."; }
  try {
    if (status) status.textContent = "Loading your CamaFlix library ...";
    const byTitle = await oshakurLibraryIndex();
    const updates = [];
    const docs = await agasnowFetchDocs(list.map(e => ({ slug: e.slug, type: "tv" })), status, "Checking series");
    list.forEach(e => {
      const doc = docs.find(x => x && x.slug === e.slug && !x.error);
      if (!doc || !doc.episodes) return;
      const gi = agasnowSlugParts(e.slug);
      const have = byTitle.get(daddyNormTitle(daddyCleanTitle(doc.title) || gi.title));
      const mine = have ? (have.epsMax || 0) : 0;
      if (doc.episodes.length > mine) updates.push({ slug: e.slug, title: doc.title || gi.title, theirs: doc.episodes.length, mine: mine });
    });
    window._agasnowUpdates = updates;
    if (box) {
      if (!updates.length) {
        box.innerHTML = '<div style="color:#25D366;padding:8px">\u2705 All ' + list.length + ' series you share with Agasobanuye Now are up to date.</div>';
      } else {
        let html = '<div style="color:#25D366;padding:10px 2px 4px;font-weight:700">\ud83c\udfac ' + updates.length + ' series with NEW episodes on Agasobanuye Now:</div>';
        updates.forEach(u => {
          html += '<div style="display:flex;align-items:center;gap:8px;padding:5px 2px;border-bottom:1px solid rgba(255,255,255,.07)">'
            + '<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">' + escAdminHtml(u.title) + '</div>'
            + '<div style="font-size:11px;color:#9ca3af">you have ' + u.mine + ' episodes \u2022 they have ' + u.theirs + '</div></div>'
            + '<button type="button" class="ghost" style="padding:4px 10px;font-size:11.5px" onclick="agasnowAddEpisodes(\'' + u.slug.replace(/'/g, "\\'") + '\', ' + u.mine + ', this)">\u2795 Add episodes</button></div>';
        });
        html += '<div style="padding:8px 2px"><button type="button" class="ghost" style="padding:5px 12px;font-size:12px" onclick="agasnowAddAllEpisodes(this)">\u2b07\ufe0f Add all new episodes</button></div>';
        box.innerHTML = html;
      }
      box.style.display = "block";
    }
    if (status) { status.style.color = updates.length ? "#fbbf24" : "#25D366"; status.textContent = updates.length ? "\ud83c\udfac " + updates.length + " series with new episodes." : "\u2705 Everything up to date."; }
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Check failed"); }
  } finally {
    if (btnEl) { btnEl.disabled = false; btnEl.innerText = "\ud83d\udd04 Check new episodes"; }
  }
}

/* Backfill Server 2 (direct mp4) + VIP HD refs onto every row we imported
   from Agasobanuye Now. Movies: one batched pages call each. Series: reuse
   the episode fetcher for per-episode vipRefs. Only fills — an existing
   value is never overwritten with empty. */
async function agasnowBackfillServers(btnEl) {
  const status = document.getElementById("agasnowStatus");
  const box = document.getElementById("agasnowBox");
  const oldLabel = btnEl ? btnEl.innerText : "";
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 Scanning..."; }
  const agaRe = /agasobanuyenow\.com\/(?:embed\/(?:movie|tv)\/|movies\/|tv\/)([A-Za-z0-9._~%-]+)/i;
  try {
    if (status) { status.style.color = "#25D366"; status.textContent = "Loading your CamaFlix library ..."; }
    const out = await adminWrite({ action: "select", table: "movies", select: "id,title,type,watchUrl,telegramUrl,vip_url,episodes", limit: 20000 });
    const rows = (out && out.data) || [];
    const targets = rows.filter(r => {
      if (agaRe.test(String(r.watchUrl || ""))) return true;
      return Array.isArray(r.episodes) && r.episodes.some(e => e && agaRe.test(String(e.url || "")));
    });
    const movies = targets.filter(r => r.type !== "series");
    const series = targets.filter(r => r.type === "series");
    if (!targets.length) {
      if (status) { status.style.color = "#fbbf24"; status.textContent = "No Agasobanuye Now rows found to backfill."; }
      if (btnEl) { btnEl.disabled = false; btnEl.innerText = oldLabel; }
      return;
    }
    let ok = 0, noServer2 = 0, failed = 0;
    for (let i = 0; i < movies.length; i += 3) {
      const batch = movies.slice(i, i + 3);
      if (status) { status.style.color = "#25D366"; status.textContent = "\ud83d\udc1d Server 2 + VIP backfill " + Math.min(i + 3, movies.length) + "/" + movies.length + " movies ..."; }
      const docs = await agasnowFetchDocs(batch.map(r => {
        const m = String(r.watchUrl || "").match(agaRe);
        return { slug: m ? m[1] : "", type: "movie" };
      }).filter(d => d.slug), status, "");
      for (const r of batch) {
        const m = String(r.watchUrl || "").match(agaRe);
        const doc = m && docs.find(x => x && x.slug === m[1] && !x.error);
        const part = doc && doc.parts && doc.parts[0];
        const s2 = part && part.server2;
        const vip = doc && doc.vipRef ? ("/api/watch?vip=1&ref=" + doc.vipRef) : "";
        if (!s2 && !vip) { noServer2++; continue; }
        try {
          const patch = {};
          if (s2) patch.telegramUrl = s2;
          if (vip) patch.vip_url = vip;
          await adminWrite({ action: "update", table: "movies", match: { id: refIdOf(r) }, payload: patch });
          ok++;
        } catch (eUp) { failed++; }
        await new Promise(rs => setTimeout(rs, 150));
      }
    }
    let sOk = 0, sNoVip = 0;
    for (let i = 0; i < series.length; i++) {
      const r = series[i];
      if (status) { status.style.color = "#25D366"; status.textContent = "\ud83c\udfac VIP backfill series " + (i + 1) + "/" + series.length + ": " + (r.title || "") + " ..."; }
      const ep0 = (r.episodes || []).find(e => e && agaRe.test(String(e.url || "")));
      const m = ep0 ? String(ep0.url || "").match(/agasobanuyenow\.com\/embed\/tv\/([A-Za-z0-9._~%-]+)\/(\d{1,2})\/(\d{1,3})/i) : null;
      if (!m || !Array.isArray(r.episodes) || !r.episodes.length) { sNoVip++; continue; }
      const slug = m[1];
      const eps = r.episodes.map(e => [1, parseInt(e.num, 10) || 0]).filter(p => p[1]);
      const parts = await agasnowFetchEps(slug, eps, status, "");
      const byNum = {};
      (parts || []).forEach(p => { if (p && p.vipRef) byNum[p.ep] = p.vipRef; });
      const refs = r.episodes.map(e => byNum[parseInt(e.num, 10) || 0] ? ("/api/watch?vip=1&ref=" + byNum[parseInt(e.num, 10) || 0]) : "");
      if (!refs.length || !refs.every(Boolean)) { sNoVip++; continue; }
      try {
        await adminWrite({ action: "update", table: "movies", match: { id: refIdOf(r) }, payload: { vip_url: refs.join("|") } });
        sOk++;
      } catch (eUp2) { failed++; }
      await new Promise(rs => setTimeout(rs, 200));
    }
    if (box) {
      box.innerHTML = '<div style="color:#25D366;padding:8px">\u2705 Server 2 + VIP backfill finished \u2014 ' + ok + " movies updated"
        + (noServer2 ? ", " + noServer2 + " movies without an extra server" : "")
        + (sOk ? ", " + sOk + " series VIP-filled" : "")
        + (sNoVip ? ", " + sNoVip + " series without per-episode VIP" : "")
        + (failed ? ", " + failed + " failed" : "") + ".</div>";
      box.style.display = "block";
    }
    if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 Backfilled " + (ok + sOk) + " Agasobanuye Now rows with Server 2 / VIP."; }
    try { logActivity("Backfilled Agasobanuye Now servers: " + ok + " movies, " + sOk + " series."); } catch (eLog) {}
    try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eLoad) {}
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Backfill failed"); }
  } finally {
    if (btnEl) { btnEl.disabled = false; btnEl.innerText = oldLabel; }
  }
}

async function agasnowAddEpisodes(slug, mineCount, btnEl) {
  const status = document.getElementById("agasnowStatus");
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 ..."; }
  try {
    const docs = await agasnowFetchDocs([{ slug: slug, type: "tv" }], status, "Fetching");
    const doc = docs.find(d => d && d.slug === slug && !d.error);
    if (!doc) throw new Error("Could not load the Agasobanuye Now page");
    const all = (doc.episodes || []).slice();
    /* Our episodes are numbered 1..mineCount \u2014 only fetch theirs beyond that. */
    const fresh = typeof mineCount === "number" && mineCount > 0 ? all.slice(mineCount) : all;
    if (!fresh.length) throw new Error("No new episodes found");
    const parts = await agasnowFetchEps(slug, fresh, status, "Fetching new episodes");
    if (!parts.length) throw new Error("No video links on the new episodes");
    const msg = await daddyAppendEpisodes({ title: daddyCleanTitle(doc.title) || slug, dubber: doc.dubber, parts: parts });
    if (btnEl) btnEl.innerText = "\u2705 Added";
    if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 " + msg; }
    if (window._agasnowUpdates) window._agasnowUpdates = window._agasnowUpdates.filter(u => u.slug !== slug);
  } catch (err) {
    if (btnEl) { btnEl.disabled = false; btnEl.innerText = "\u26a0\ufe0f Retry"; }
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Add failed"); }
  }
}

async function agasnowAddAllEpisodes(btnEl) {
  const status = document.getElementById("agasnowStatus");
  const list = (window._agasnowUpdates || []).slice();
  if (!list.length) { if (status) status.textContent = "\u2705 Nothing to add."; return; }
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 Adding..."; }
  let ok = 0, failed = 0, fresh = 0;
  for (let i = 0; i < list.length; i++) {
    const u = list[i];
    if (status) status.textContent = "\ud83c\udfac Adding episodes " + (i + 1) + "/" + list.length + ": " + escAdminHtml(u.title) + " ...";
    try {
      const docs = await agasnowFetchDocs([{ slug: u.slug, type: "tv" }], status, "Fetching");
      const doc = docs.find(d => d && d.slug === u.slug && !d.error);
      if (!doc) { failed++; continue; }
      const all = (doc.episodes || []).slice();
      const freshEps = u.mine > 0 ? all.slice(u.mine) : all;
      if (!freshEps.length) continue;
      const parts = await agasnowFetchEps(u.slug, freshEps, status, "Fetching new episodes");
      if (!parts.length) { failed++; continue; }
      const msg = await daddyAppendEpisodes({ title: daddyCleanTitle(doc.title) || u.title, dubber: doc.dubber, parts: parts });
      if (/^Added \d+/.test(msg)) { ok++; const mN = msg.match(/Added (\d+)/); fresh += mN ? parseInt(mN[1], 10) : 0; }
    } catch (eAdd) { failed++; }
    await new Promise(r => setTimeout(r, 300));
  }
  window._agasnowUpdates = [];
  if (btnEl) { btnEl.disabled = false; btnEl.style.display = "none"; }
  if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 Agasobanuye Now episodes update finished \u2014 " + ok + " series updated (" + fresh + " new episodes)" + (failed ? ", " + failed + " failed" : "") + "."; }
  try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eLoad) {}
}

/* ===== More sources: KinyaFilms, Agasobanuye Live, Agasobanuye Films and
   NCD TV — one shared scan/compare/import pipeline. Every doc goes through
   daddyBuildPayload (live TMDB enrichment = the proof check) then
   daddyInsertMovie, exactly like the Daddy M / Oshakur / Agasobanuye Now
   importers. ===== */

const NEW_SRC_CFG = {
  kinyafilms: { action: "kinyafilms", label: "KinyaFilms" },
  agaslive: { action: "agaslive", label: "Agasobanuye Live" },
  agasfilms: { action: "agasfilms", label: "Agasobanuye Films" },
  ncdtv: { action: "ncdtv", label: "NCD TV" }
};

function newSrcProxy(key, payload) {
  return adminWrite({ action: NEW_SRC_CFG[key].action, payload: payload });
}

function newSrcEls(key) {
  return {
    btn: document.getElementById(key + "ScanBtn"),
    ia: document.getElementById(key + "ImportAllBtn"),
    status: document.getElementById(key + "Status"),
    box: document.getElementById(key + "Box")
  };
}

/* Per-source candidate lists. Each entry: { k (unique id), title, guess,
   dubber, type (movie/tv), doc? (KinyaFilms rows arrive fully parsed). */
async function kinyaScanEntries() {
  const entries = [];
  for (let off = 0; off < 6000; off += 300) {
    const out = await newSrcProxy("kinyafilms", { op: "rows", offset: off, limit: 300 });
    const page = (out && out.docs) || [];
    page.forEach(d => {
      if (!d || !d.title) return;
      entries.push({ k: d.slug, title: d.title, guess: d.title, dubber: d.dubber, type: d.type === "Season" ? "tv" : "movie", doc: d });
    });
    if (page.length < 300) break;
  }
  return entries;
}

async function agasliveScanEntries(statusEl) {
  const entries = [];
  for (let page = 1; page <= 40; page++) {
    const out = await newSrcProxy("agaslive", { op: "titles", page: page });
    const list = (out && out.titles) || [];
    list.forEach(t => entries.push({ k: "agaslive-" + t.id, title: t.title, guess: t.title, type: /\bS\d{1,2}\b/i.test(t.title) || /season/i.test(t.title) ? "tv" : "movie" }));
    if (statusEl) statusEl.textContent = "Scanning Agasobanuye Live (page " + page + ") ...";
    if (!out || !out.hasMore) break;
  }
  return entries;
}

async function agasfilmsScanEntries() {
  const out = await newSrcProxy("agasfilms", { op: "sitemap" });
  return ((out && out.ids) || []).map(id => ({ k: String(id), slug: String(id), title: "", guess: "Film #" + id, type: "movie" }));
}

async function ncdtvScanEntries() {
  const out = await newSrcProxy("ncdtv", { op: "sitemap" });
  return ((out && out.slugs) || []).map(slug => ({ k: slug, slug: slug, title: "", guess: slug.replace(/-+/g, " "), type: /-s\d{1,2}(-|$)/.test(slug) ? "tv" : "movie" }));
}

const NEW_SRC_SCAN = {
  kinyafilms: () => kinyaScanEntries(),
  agaslive: (statusEl) => agasliveScanEntries(statusEl),
  agasfilms: () => agasfilmsScanEntries(),
  ncdtv: () => ncdtvScanEntries()
};

async function newSrcScan(key) {
  const cfg = NEW_SRC_CFG[key];
  if (!cfg) return;
  const els = newSrcEls(key);
  const oldLabel = els.btn ? els.btn.innerText : "";
  if (els.btn) { els.btn.disabled = true; els.btn.innerText = "\u23f3 Scanning..."; }
  try {
    if (els.status) { els.status.style.color = "#25D366"; els.status.textContent = "Scanning " + cfg.label + " ..."; }
    if (els.box) els.box.style.display = "none";
    const entriesAll = await NEW_SRC_SCAN[key](els.status);
    if (!entriesAll.length) throw new Error(cfg.label + " returned no titles");
    /* Automatic pre-compare audit (news/promo filter) before the library comparison. */
    if (els.status) els.status.textContent = "Auditing " + cfg.label + " catalog (news/promo filter) ...";
    const preNs = await srcPreCompareAudit(key, entriesAll.map(e => ({
      rawTitle: (e.title || e.guess || String(e.k)).replace(/-+/g, " "), slug: e.slug || e.k,
      section: e.type === "tv" ? "series" : "movie", dubber: e.dubber || ""
    })));
    const nsDropped = preNs.dropped.size;
    const entries = nsDropped ? entriesAll.filter(e => !preNs.dropped.has(String(e.slug || e.k).toLowerCase())) : entriesAll;
    if (els.status) els.status.textContent = "Loading your CamaFlix library ...";
    const byTitle = await oshakurLibraryIndex();
    const missing = entries.filter(e => {
      const k = daddyNormTitle(e.title || e.guess || "");
      return !k || !fuzzyHave(byTitle, k);
    });
    window["_newSrc_" + key] = missing;
    if (!els.box) return;
    if (!missing.length) {
      els.box.innerHTML = '<div style="color:#25D366;padding:8px">\u2705 Nothing missing \u2014 CamaFlix already covers all ' + entries.length + ' ' + cfg.label + ' titles.</div>';
      els.box.style.display = "block";
      if (els.ia) els.ia.style.display = "none";
    } else {
      const nTv = missing.filter(d => d.type === "tv").length;
      let html = '<div style="color:#fbbf24;padding:6px 2px;font-weight:700">\ud83d\udcdd ' + missing.length + ' likely-missing of ' + entries.length + ' ' + cfg.label + ' titles (' + (missing.length - nTv) + ' movies, ' + nTv + ' series)'
        + (nsDropped ? ' \u2022 <span style="color:#ff6b6b">' + nsDropped + ' news/promo auto-dropped</span>' : '') + ':</div>';
      missing.slice(0, 400).forEach(d => {
        html += '<div style="display:flex;align-items:center;gap:8px;padding:5px 2px;border-bottom:1px solid rgba(255,255,255,.07)">'
          + '<div style="flex:1;min-width:0"><div style="font-size:13px;font-weight:600">' + escAdminHtml(d.title || d.guess) + (d.dubber ? ' \u2022 <span style="color:#9ca3af">' + escAdminHtml(d.dubber) + '</span>' : '') + (d.type === "tv" ? ' \u2022 <span style="color:#25D366">\ud83c\udfac series</span>' : '') + '</div>'
          + '<div style="font-size:11px;color:#9ca3af">' + escAdminHtml(d.k) + '</div></div>'
          + '<button type="button" class="ghost" style="padding:4px 10px;font-size:11.5px" onclick="newSrcImportOne(\'' + key + '\', \'' + String(d.k).replace(/'/g, "\\'") + '\', this)">\u2b07\ufe0f Import</button></div>';
      });
      if (missing.length > 400) html += '<div style="color:#9ca3af;padding:6px 2px;font-size:12px">... and ' + (missing.length - 400) + ' more (use Import all)</div>';
      els.box.innerHTML = html;
      els.box.style.display = "block";
      if (els.ia) { els.ia.style.display = "inline-block"; els.ia.innerText = "\u2b07\ufe0f Import all " + missing.length + " missing"; }
    }
    if (els.status) { els.status.style.color = "#fbbf24"; els.status.textContent = "\ud83d\udcdd " + missing.length + " likely missing of " + entries.length + "."; }
  } catch (err) {
    if (els.status) { els.status.style.color = "#ff6b6b"; els.status.textContent = "\u26a0\ufe0f " + (err.message || "Scan failed"); }
  } finally {
    if (els.btn) { els.btn.disabled = false; els.btn.innerText = oldLabel; }
  }
}

/* Fetch parsed docs for a batch of entries (already-complete docs for
   KinyaFilms; server-side page/post parsing for the other three). */
async function newSrcDocsFor(key, items, statusEl) {
  if (key === "kinyafilms") return items.map(e => e.doc).filter(Boolean);
  if (key === "agaslive") {
    const out = await newSrcProxy("agaslive", { op: "posts", ids: items.map(e => parseInt(String(e.k).replace("agaslive-", ""), 10) || 0) });
    return (out && out.docs) || [];
  }
  const out = await newSrcProxy(key, { op: "pages", slugs: items.map(e => e.slug || e.k) });
  return (out && out.docs) || [];
}

/* KinyaFilms series episodes live in their separate episodes table. */
async function kinyaAttachEps(doc) {
  if (!doc || doc.type !== "Season" || !doc._kinyaId) return;
  const out = await newSrcProxy("kinyafilms", { op: "eps", ids: [doc._kinyaId] });
  const parts = out && out.byId && out.byId[doc._kinyaId];
  if (parts && parts.length) doc.parts = parts;
}

async function newSrcImportOne(key, k, btnEl) {
  const cfg = NEW_SRC_CFG[key];
  const els = newSrcEls(key);
  if (btnEl) { btnEl.disabled = true; btnEl.innerText = "\u23f3 ..."; }
  try {
    const list = window["_newSrc_" + key] || [];
    let entry = list.find(e => String(e.k) === String(k));
    if (!entry) {
      /* Unified-audit path: the per-source scan was never run, so there is no
         scan-state entry. Import straight from the source slug/id so the
         auditor's per-item import buttons always work. */
      entry = { k: String(k), slug: String(k), title: "", guess: String(k), type: /(-s\d{1,2}(-|$)|season)/i.test(String(k)) ? "tv" : "movie" };
      if (key === "kinyafilms") {
        const id = parseInt(String(k).replace(/^kinyafilms-/, ""), 10);
        if (!id) throw new Error("Entry not found \u2014 run the KinyaFilms scan first");
        const out = await newSrcProxy("kinyafilms", { op: "rows", ids: [id] });
        const doc = (out && out.docs && out.docs[0]) || null;
        if (!doc || !doc.title) throw new Error("Entry not found \u2014 run the KinyaFilms scan first");
        entry.doc = doc;
        entry.type = doc.type === "Season" ? "tv" : "movie";
      }
    }
    if (!entry) throw new Error("Entry not found \u2014 scan again");
    const docs = await proxyWithRetry(() => newSrcDocsFor(key, [entry], els.status));
    const doc = (docs || []).find(d => d && !d.error && String(d.slug) === String(k));
    if (!doc) throw new Error("Could not load the " + cfg.label + " page");
    await kinyaAttachEps(doc);
    const payload = await daddyBuildPayload(doc);
    if (!payload) throw new Error("No video links on the " + cfg.label + " page");
    await daddyInsertMovie(payload);
    window["_newSrc_" + key] = list.filter(e => String(e.k) !== String(k));
    if (btnEl) btnEl.innerText = "\u2705 Imported";
    if (els.status) { els.status.style.color = "#25D366"; els.status.textContent = "\u2705 Imported \"" + payload.title + "\""; }
    try { logActivity("Imported from " + cfg.label + ": \"" + payload.title + "\"."); } catch (eLog) {}
  } catch (err) {
    if (btnEl) { btnEl.disabled = false; btnEl.innerText = "\u26a0\ufe0f Retry"; }
    if (els.status) { els.status.style.color = "#ff6b6b"; els.status.textContent = "\u26a0\ufe0f " + (err.message || "Import failed"); }
  }
}

async function newSrcImportAll(key) {
  const cfg = NEW_SRC_CFG[key];
  if (!cfg) return;
  const els = newSrcEls(key);
  const list = (window["_newSrc_" + key] || []).slice();
  if (!list.length) return;
  const nTv = list.filter(d => d.type === "tv").length;
  if (!confirm("Import all " + list.length + " likely-missing titles from " + cfg.label + " into Supabase?\n\n" + (list.length - nTv) + " movies + " + nTv + " series. Every title is verified against TMDB at import; titles CamaFlix already has are skipped. Keep this tab open and online.")) return;
  if (els.ia) els.ia.disabled = true;
  const byTitle = await oshakurLibraryIndex();
  let ok = 0, skipped = 0, failed = 0, noLinks = 0, lastErr = "";
  const BATCH = key === "kinyafilms" ? 6 : 4;
  for (let i = 0; i < list.length; i += BATCH) {
    const batch = list.slice(i, i + BATCH);
    if (els.status) { els.status.style.color = "#25D366"; els.status.textContent = "\u2b07\ufe0f Importing from " + cfg.label + " " + Math.min(i + BATCH, list.length) + "/" + list.length + " ..."; }
    let docs = [];
    try {
      docs = await proxyWithRetry(() => newSrcDocsFor(key, batch, els.status));
    } catch (eBatch) { failed += batch.length; lastErr = (eBatch && eBatch.message) || lastErr || "source fetch failed"; continue; }
    for (const e of batch) {
      const doc = (docs || []).find(x => x && !x.error && String(x.slug) === String(e.k));
      if (!doc) { failed++; continue; }
      try {
        await kinyaAttachEps(doc);
        const title = daddyCleanTitle(doc.title) || e.title || e.guess || "";
        const dd = String(doc.dubber || "").trim().toLowerCase();
        const have = byTitle.get(daddyNormTitle(title));
        if (have && (!dd || daddyDubberMatch(dd, have.dubbers) || have.unknown)) { skipped++; continue; }
        if (!have && fuzzyHave(byTitle, daddyNormTitle(title))) { skipped++; continue; } /* typo duplicate */
        const payload = await daddyBuildPayload(doc);
        if (!payload) { noLinks++; continue; }
        await daddyInsertMovie(payload);
        ok++;
        try { logActivity("Imported from " + cfg.label + ": \"" + payload.title + "\"."); } catch (eLog) {}
        if (have) have.dubbers.add(dd || "unknown");
      } catch (eImp) { failed++; lastErr = (eImp && eImp.message) || lastErr || "unknown error"; }
      await new Promise(r => setTimeout(r, 200));
    }
  }
  if (els.ia) { els.ia.disabled = false; els.ia.style.display = "none"; }
  window["_newSrc_" + key] = [];
  if (els.box) {
    els.box.innerHTML = failed
      ? '<div style="color:#ff6b6b;border:1px solid #7f1d1d;background:rgba(127,29,29,.25);padding:10px;border-radius:8px;margin-bottom:6px"><b>' + failed + " title" + (failed === 1 ? "" : "s") + " failed to save.</b> Last error: " + escAdminHtml(lastErr || "unknown") + (ok ? " — the other titles saved fine." : " Nothing was written to Supabase.") + "</div>"
        + '<div style="color:#25D366;padding:8px">' + cfg.label + " import finished \u2014 Saved to Supabase: " + ok
        + (skipped ? ", " + skipped + " skipped (already have)" : "")
        + (noLinks ? ", " + noLinks + " skipped (no video links)" : "") + ".</div>"
      : '<div style="color:#25D366;padding:8px">\u2705 ' + cfg.label + " import finished \u2014 Saved to Supabase: " + ok
        + (skipped ? ", " + skipped + " skipped (already have)" : "")
        + (noLinks ? ", " + noLinks + " skipped (no video links)" : "") + ".</div>";
    els.box.style.display = "block";
  }
  if (els.status) {
    if (failed) { els.status.style.color = "#ff6b6b"; els.status.textContent = "\u26a0\ufe0f Saved to Supabase: " + ok + " \u2022 Failed: " + failed + (lastErr ? " \u2014 " + lastErr : ""); }
    else { els.status.style.color = "#25D366"; els.status.textContent = "\u2705 Saved to Supabase: " + ok + " title" + (ok === 1 ? "" : "s") + " from " + cfg.label + "."; }
  }
  try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eLoad) {}
}

function resetPublishForm() {
  document.getElementById("editMovieId").value = "";
  document.getElementById("qComingSoon").checked = false;
  const qwTrailerReset = document.getElementById("qTrailerUrl");
  if (qwTrailerReset) qwTrailerReset.value = "";
  const upStatus = document.getElementById("qPosterUploadStatus");
  if (upStatus) upStatus.innerText = "";
  const pf = document.getElementById("publishForm");
  if (pf) pf.reset();
  const htp = document.getElementById("qHasTwoParts");
  if (htp) htp.value = "no";
  const pc = document.getElementById("qPartCount");
  if (pc) pc.value = 2;
  const ec = document.getElementById("qEpCount");
  if (ec) ec.value = 1;
  const dpi = document.getElementById("dynamicPartInputs");
  if (dpi) dpi.innerHTML = "";
  generatePartInputs();
  toggleMoviePartsInputs();
  syncGenreDropdowns();
  syncCountryDropdowns();
  document.getElementById("qGenre").value = "Action";
  document.getElementById("qNewGenreInput").value = "";
  /* No country preselect: a forced default silently stamped "Rwanda" onto
     foreign titles (Gladiator II, Furiosa...). The publisher picks the real
     origin, TMDB fetch fills it, or it stays empty — never a wrong guess. */
  document.getElementById("qCountry").value = "";
  document.getElementById("qNewCountryInput").value = "";
  toggleNewGenreInput();
  toggleNewCountryInput();
  toggleTrailerInput();
  multiDdClear("qExtraGenres");
  multiDdClear("qExtraCountries");
  toggleEpisodeInputs();
  updatePosterPreview();
  const tmdbStatus = document.getElementById("tmdbFetchStatus");
  if (tmdbStatus) tmdbStatus.textContent = "";
  document.getElementById("publishSubmitBtn").innerText = "Publish Live to Cloud";
  document.getElementById("cancelEditBtn").style.display = "none";
}

async function adminQuickPublish(e) {
  e.preventDefault();
  const editId = document.getElementById("editMovieId").value;
  const rawTitle = document.getElementById("qTitle").value.trim();
  const type = document.getElementById("qType").value;
  const hasTwoParts = type === "movie" && document.getElementById("qHasTwoParts").value === "yes";
  const year = parseInt(document.getElementById("qYear").value) || 2026;
  let country = document.getElementById("qCountry").value;
  if (!country) {
    alert("Select the country of origin first (or choose New and type it). The TMDB fetch button also fills it automatically.");
    document.getElementById("qCountry").focus();
    return;
  }
  const driveRaw = document.getElementById("qDrive").value.trim();
  const telegramRaw = document.getElementById("qTelegram").value.trim();
  const downloadOverride = document.getElementById("qDownloadOverride").value.trim();
  const img = document.getElementById("qPoster").value.trim();
  const desc = document.getElementById("qDesc").value.trim().replace(/\r?\n/g, " ");
  const shareWa = document.getElementById("shareToWhatsApp").checked;
  const comingSoonFlag = document.getElementById("qComingSoon").checked;
  const trailerUrl = document.getElementById("qTrailerUrl").value.trim();
  const vipUrl = document.getElementById("qVipLink").value.trim();

  let genre = document.getElementById("qGenre").value;
  if (genre === "__NEW__") {
    const newGenre = document.getElementById("qNewGenreInput").value.trim();
    if (!newGenre) {
      alert("Please type the new genre name first.");
      return;
    }
    addCustomGenre(newGenre);
    genre = newGenre;
  }

  if (country === "__NEW__") {
    const newCountry = document.getElementById("qNewCountryInput").value.trim();
    if (!newCountry) {
      alert("Please type the new country name first.");
      return;
    }
    country = addCustomCountry(newCountry) || newCountry;
  }

  const meta = autoDetectMetadata(rawTitle, desc);

  /* Direct-file links (agasobanuyestore safelink, raw mp4) carry the dubber
     name in the filename ("Title - Dubber.mp4") — mine it so for these links
     the user only has to type the movie title. A typed "Title - Dubber" wins. */
  const firstEpEl = document.getElementById("qEpLink_1");
  const firstPartEl = document.getElementById("qPartLink1_1");
  const firstDlEl = document.getElementById("qEpDl_1");
  const linkHintRaw = linkFileHint(driveRaw) || linkFileHint(telegramRaw) || linkFileHint(downloadOverride) ||
    linkFileHint(firstEpEl && firstEpEl.value) || linkFileHint(firstPartEl && firstPartEl.value) ||
    linkFileHint(firstDlEl && firstDlEl.value);
  if (linkHintRaw && linkHintRaw.includes(" - ")) {
    const hintParts = linkHintRaw.split(" - ");
    const hintDubber = hintParts.slice(1).join(" - ").trim();
    const hintTitle = hintParts[0].trim();
    if (meta.dubber === "CamaFlix" && hintDubber) {
      const matchedSaved = DUBBERS.find(d => d.name.toLowerCase() === hintDubber.toLowerCase());
      meta.dubber = matchedSaved ? matchedSaved.name : toTitleCase(hintDubber);
    }
    if (!meta.title && hintTitle) meta.title = toTitleCase(hintTitle);
  }

  ensureDubberSaved(meta.dubber);

  const parsedTelegram = parseUniversalLink(telegramRaw);
  const telegramUrl = parsedTelegram.watchUrl;
  
  let episodes = [];
  let watchUrl = "";
  let downloadUrl = "";
  let partObjs = null;
  
  if (type === "series") {
    const count = parseInt(document.getElementById("qEpCount").value) || 1;
    const prevMovie = editId ? MOVIES.find(x => refIdOf(x) === String(editId)) : null;
    const prevEps = (prevMovie && Array.isArray(prevMovie.episodes)) ? prevMovie.episodes : [];
    for (let i = 1; i <= count; i++) {
      const linkVal = document.getElementById(`qEpLink_${i}`) ? document.getElementById(`qEpLink_${i}`).value.trim() : "";
      const dlVal = document.getElementById(`qEpDl_${i}`) ? document.getElementById(`qEpDl_${i}`).value.trim() : "";
      const prevEp = prevEps[i - 1];
      if (!linkVal) {
        if (prevEp) episodes.push({ ...prevEp, num: i });
        continue;
      }
      const parsed = parseUniversalLink(linkVal || telegramRaw);
      if (prevEp && (prevEp.url || "") === parsed.watchUrl) {
        episodes.push({ ...prevEp, num: i, dl: dlVal || prevEp.dl || "" });
      } else {
        episodes.push({ num: i, title: `Episode ${i}`, url: parsed.watchUrl, dl: dlVal, added_at: new Date().toISOString() });
      }
    }
    watchUrl = episodes.length > 0 ? episodes[0].url : "";
    const firstEpVal = document.getElementById(`qEpLink_1`) ? document.getElementById(`qEpLink_1`).value.trim() : "";
    const firstDlVal = document.getElementById(`qEpDl_1`) ? document.getElementById(`qEpDl_1`).value.trim() : "";
    downloadUrl = firstDlVal ? parseUniversalLink(firstDlVal).downloadUrl : (firstEpVal ? parseUniversalLink(firstEpVal).downloadUrl : (telegramRaw || watchUrl));
  } else if (hasTwoParts) {
    const pCount = Math.min(Math.max(parseInt(document.getElementById("qPartCount").value) || 2, 2), 26);
    partObjs = [];
    for (let i = 1; i <= pCount; i++) {
      const L = partLetter(i - 1);
      const l1Raw = document.getElementById(`qPartLink1_${i}`) ? document.getElementById(`qPartLink1_${i}`).value.trim() : "";
      const l2Raw = document.getElementById(`qPartLink2_${i}`) ? document.getElementById(`qPartLink2_${i}`).value.trim() : "";
      const dlRaw = document.getElementById(`qPartDl_${i}`) ? document.getElementById(`qPartDl_${i}`).value.trim() : "";
      const l1 = parseUniversalLink(l1Raw);
      const l2 = parseUniversalLink(l2Raw);
      const pDl = parseUniversalLink(dlRaw).downloadUrl;
      partObjs.push({
        part: L,
        title: `Part ${L}`,
        watchUrl: l1.watchUrl || l2.watchUrl,
        dl: pDl,
        downloadUrl: pDl || l1.downloadUrl || l2.downloadUrl,
        server2Url: l2.watchUrl || ""
      });
    }
    watchUrl = partObjs[0].watchUrl;
    downloadUrl = partObjs[0].downloadUrl;
    episodes = partObjs;
  } else {
    const links = parseUniversalLink(driveRaw || telegramRaw);
    watchUrl = links.watchUrl;
    downloadUrl = links.downloadUrl;
  }

  if (!watchUrl && (downloadOverride || downloadUrl)) {
    watchUrl = parseUniversalLink(downloadOverride || downloadUrl).watchUrl || "";
    if (partObjs) partObjs.forEach(p => { if (p && !p.watchUrl) p.watchUrl = watchUrl; });
  }
  
  const extraGenres = selectedExtraGenres();
  const extraCountries = selectedExtraCountries();
  const dbMoviePayload = {
    title: meta.title,
    type,
    year,
    country,
    genre,
    genres: [...new Set([genre, ...extraGenres, "Kinyarwanda"])],
    countries: [...new Set([country, ...extraCountries])],
    dubber: meta.dubber,
    rating: 8.9,
    views: 0,
    watchUrl,
    downloadUrl: downloadOverride || downloadUrl,
    downloadOverride,
    telegramUrl,
    episodes,
    img,
    desc,
    coming_soon: comingSoonFlag,
    trailer: trailerUrl,
    vip_url: vipUrl
  };

  const editRef = parseRefId(editId);
  const targetId = editRef ? editRef.id : Date.now();
  const fullLocalMovie = {
    id: targetId,
    ...dbMoviePayload,
    ...(hasTwoParts && partObjs ? { partA: partObjs[0], partB: partObjs[1], partList: partObjs } : {})
  };

  if (_supabase) {
    const OPTIONAL_COLUMNS = ["vip_url", "coming_soon", "trailer", "genres", "countries", "downloadOverride", "telegramUrl", "episodes"];
    let attempt = { ...dbMoviePayload };
    let saveError = null;
    for (;;) {
      try {
        await adminWrite({ action: editId ? "update" : "insert", table: "movies", payload: attempt, match: editId ? { id: editId } : undefined });
        break;
      } catch (errPub) {
        if (/Could not find the|column .* does not exist|schema cache/i.test(errPub.message || "")) {
          const opt = OPTIONAL_COLUMNS.find(k => k in attempt);
          if (!opt) { saveError = errPub; break; }
          console.warn("Optional column '" + opt + "' not in schema yet — saving without it. Run the latest supabase_schema.sql sections to enable it.");
          const { [opt]: dropped, ...rest } = attempt;
          attempt = rest;
          continue;
        }
        saveError = errPub;
        break;
      }
    }
    if (saveError) {
      let localExtras = JSON.parse(localStorage.getItem("camaflix_local_movies_v1")) || [];
      localExtras = localExtras.filter(m => m.id !== targetId);
      localExtras.unshift(fullLocalMovie);
      localStorage.setItem("camaflix_local_movies_v1", JSON.stringify(localExtras));
      alert("Supabase Save Error: " + saveError.message + "\n\u2139 Movie kept on THIS device only \u2014 press \u2b06\ufe0f Sync local movies to cloud when the connection is back.");
      logActivity(`Supabase save failed for "${meta.title}" \u2014 saved on this device only.`);
      return;
    }
  }


  logActivity(`${editId ? "Updated" : "Published"} movie: "${meta.title}" (${meta.dubber}).`);
  try {
    const idxKind = type === "series" ? "tv" : "movie";
    const idxSlug = meta.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    let idxUrl = window.location.origin + "/watch/" + idxKind + "/" + idxSlug;
    try { idxUrl = window.location.origin + watchPathFor(fullLocalMovie, 1); } catch (eIdx0) {}
    notifySearchEngines(idxUrl);
  } catch (eIdx) {}
  if (!editId) pushNotification(`New movie: ${meta.title} (${meta.dubber}) — watch now on Camaflix Films!`, meta.title);
  await loadMoviesFromCloud();
  resetPublishForm();
  
  const msg = document.getElementById("uploadSuccessMsg");
  msg.innerText = editId ? "Updated live in Cloud!" : "Published live to Cloud!";
  msg.style.display = "inline";
  setTimeout(() => { msg.style.display = "none"; }, 4500);

  if (shareWa && !editId) {
    const siteUrl = window.location.origin;
    const slugName = meta.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const watchKind = type === "series" ? "tv" : "movie";
    let moviePageUrl = "";
    try { moviePageUrl = siteUrl + watchPathFor(fullLocalMovie, 1); } catch (eWa0) { moviePageUrl = `${siteUrl}/watch/${watchKind}/${slugName}`; }
    const partNote = hasTwoParts ? (partObjs && partObjs.length > 2 ? ` (${partObjs.length} Parts)` : " (Part A & Part B)") : "";

        let waCaption = waHookCaption({ title: meta.title + (partNote || ""), dubber: meta.dubber, genre: (genre || meta.genre), country: (typeof country !== "undefined" ? country : ""), type: type }, moviePageUrl);
    if (comingSoonFlag) waCaption = "COMING SOON — not yet translated\n\n" + waCaption;

    /* Mobile fix: navigator.share must run inside a fresh user tap — calling it
       here (after several awaits) gets rejected with NotAllowedError. Show a
       tap-to-share prompt instead so the share sheet opens reliably. */
    showWhatsAppSharePrompt(waCaption);
  }
}

async function adminDeleteMovie(movieId) {
  if (!confirm(`Delete this movie?`)) return;
  let localExtras = JSON.parse(localStorage.getItem("camaflix_local_movies_v1")) || [];
  localExtras = localExtras.filter(m => m.id !== movieId);
  localStorage.setItem("camaflix_local_movies_v1", JSON.stringify(localExtras));

  if (_supabase) {
    try {
      const drow = MOVIES.find(x => String(x.id) === String(movieId));
      await adminWrite({ action: "delete", table: "movies", match: { id: drow ? refIdOf(drow) : "M" + movieId } });
    }
    catch (errDel) { alert("Supabase Delete Error: " + errDel.message); }
  }
  logActivity(`Deleted movie ID ${movieId}.`);
  await loadMoviesFromCloud();
}

/* Heavy hidden modals build their inner HTML only on first open so they never
   slow the initial DOM render. */
function ensureAddVipModal() {
  const el = document.getElementById("addVipModal");
  if (!el || el.firstElementChild) return;
  el.innerHTML = `
  <div class="modal" style="text-align:left">
    <h3><svg class="ic" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-1.5 11h-15z"/></svg> Add VIP Subscriber</h3>
    <form onsubmit="saveVipSubscriber(event)" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
      <label style="font-size:12px;color:#aaa">Subscriber Name / Phone Number</label>
      <input id="newVipName" placeholder="e.g. 0781234567 or Jean Paul" required style="background:#0a0a0a;border:1px solid #333;color:#fff;padding:10px;border-radius:8px;font-size:13px">
      <label style="font-size:12px;color:#aaa">Pass Type</label>
      <select id="newVipPass" style="background:#0a0a0a;border:1px solid #333;color:#fff;padding:10px;border-radius:8px;font-size:13px">
        <option value="Daily Pass (500 RWF)">Daily VIP Pass (500 RWF)</option>
        <option value="Weekly Pass (1,500 RWF)" selected>Weekly VIP Pass (1,500 RWF)</option>
        <option value="Monthly Pass (3,000 RWF)">Monthly VIP Pass (3,000 RWF)</option>
        <option value="Quarterly Pass (8,000 RWF)">Quarterly Pro Pass (8,000 RWF)</option>
        <option value="Annual Pass (12,000 RWF)">Annual Ultra Pass (12,000 RWF)</option>
      </select>
      <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:10px">
        <button type="button" class="ghost" onclick="closeAddVipModal()">Cancel</button>
        <button type="submit" class="watch" style="padding:8px 16px">Save VIP</button>
      </div>
    </form>
  </div>`;
}
function openAddVipModal() { ensureAddVipModal(); document.getElementById("addVipModal").classList.add("open"); }
function closeAddVipModal() { document.getElementById("addVipModal").classList.remove("open"); }

function saveTokensLocal() {
  try { localStorage.setItem("camaflix_tokens_v1", JSON.stringify(TOKENS)); } catch (e) {}
}

function activeVipSubscribers() {
  return VIP_SUBSCRIBERS.filter(v => { const e = v.expires ? Date.parse(v.expires + "T23:59:59") : null; return !e || isNaN(e) || e > Date.now(); });
}

function tokenStatus(t) {
  if (t.expires_at) {
    const exp = Date.parse(t.expires_at);
    if (exp && exp > Date.now()) return { key: "active", badge: `<span style="background:#142218;color:#25D366;font-size:11px;font-weight:700;padding:3px 8px;border-radius:6px">Active until ${new Date(exp).toLocaleDateString()}</span>` };
    return { key: "expired", badge: `<span style="background:#2a2020;color:#ff8c8c;font-size:11px;font-weight:700;padding:3px 8px;border-radius:6px">Expired</span>` };
  }
  return { key: "unused", badge: `<span style="background:#20222a;color:#ffcc00;font-size:11px;font-weight:700;padding:3px 8px;border-radius:6px">Not activated yet</span>` };
}

function randomVipCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = "";
  for (let i = 0; i < 6; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return "CAMA-" + c;
}

async function generateVipToken() {
  const planEl = document.getElementById("vipTokenPlan");
  const days = parseInt(planEl.value) || 1;
  const customerEl = document.getElementById("vipTokenCustomer");
  const customer = customerEl.value.trim();
  const plan = TOKEN_PLANS[days] || { label: days + " Days", amount: "" };
  const tok = { code: randomVipCode(), days, plan: plan.label, customer };
  if (_supabase) {
    try {
      const data = await adminWrite({ action: "insert", table: "vip_tokens", payload: [tok] });
      if (data && data[0]) {
        TOKENS.unshift(data[0]);
      }
    } catch (err) {
      alert("Supabase Save Error: " + err.message + " — token saved on this device only. Run the latest supabase_schema.sql section 16.");
      TOKENS.unshift({ id: Date.now(), ...tok });
      saveTokensLocal();
    }
  } else {
    TOKENS.unshift({ id: Date.now(), ...tok });
    saveTokensLocal();
  }
  logActivity(`Generated ${plan.label} VIP token ${tok.code}${customer ? " for " + customer : ""}.`);
  customerEl.value = "";
  renderVipTables();
}

function sendVipToken(code) {
  const tok = TOKENS.find(t => t.code === code) || { customer: "", days: 1 };
  const plan = TOKEN_PLANS[tok.days] || { label: (tok.days || 1) + " Days" };
  const digits = (tok.customer || "").replace(/\D/g, "");
  const phone = digits.length >= 9 ? digits.replace(/^0+/, "250") : "";
  const msg = `Hi${tok.customer ? " " + tok.customer : ""}! Your CamaFlix VIP token is ready.\n\n${code} — ${plan.label}\nIt activates the moment you enter it on the CamaFlix VIP page and auto-expires when the pass ends.\n1 token = 1 device. To use it on another device, WhatsApp Camarade for approval.\nWatch Agasobanuye movies in HD: ${window.CF_SITE_URL || "https://watch.camaflixfilms.workers.dev"}\n\nEnjoy! — Camarade`;
  window.open("https://wa.me/" + phone + "?text=" + encodeURIComponent(msg), "_blank");
}

async function approveVipTokenDevice(id) {
  const tok = TOKENS.find(t => t.id === id);
  if (!tok || !tok.pending_device) { alert("No pending device request on this token."); return; }
  const dev = tok.pending_device;
  const extras = String(tok.extra_devices || "").split(",").map(x => x.trim()).filter(Boolean);
  if (!extras.includes(dev)) extras.push(dev);
  if (_supabase) {
    try {
      await adminWrite({ action: "update", table: "vip_tokens", payload: { extra_devices: extras.join(","), pending_device: null }, match: { id: id } });
    } catch (err) { alert("Supabase Save Error: " + err.message); return; }
  }
  tok.extra_devices = extras.join(",");
  tok.pending_device = null;
  saveTokensLocal();
  logActivity(`VIP token ${tok.code}: approved device \u2026${dev.slice(-8)}.`);
  renderVipTables();
  alert("\u2705 Device approved. Tell the customer to enter the token on that device again.");
}

async function resetVipTokenDevice(id) {
  const tok = TOKENS.find(t => t.id === id);
  if (!tok) return;
  if (!confirm("Unbind all devices from token " + tok.code + "?\n\nThe current device loses VIP access and the token can be activated fresh on one device.")) return;
  if (_supabase) {
    try {
      await adminWrite({ action: "update", table: "vip_tokens", payload: { device_id: null, pending_device: null, extra_devices: "" }, match: { id: id } });
    } catch (err) { alert("Supabase Save Error: " + err.message); return; }
  }
  tok.device_id = null;
  tok.pending_device = null;
  tok.extra_devices = "";
  saveTokensLocal();
  logActivity(`VIP token ${tok.code}: devices unbound.`);
  renderVipTables();
}

async function deleteVipToken(id) {
  if (!confirm("Delete this VIP token? Devices using it lose access when their pass ends.")) return;
  if (_supabase) {
    try {
      await adminWrite({ action: "delete", table: "vip_tokens", match: { id: id } });
    } catch (err) { alert("Supabase Save Error: " + err.message); }
  }
  TOKENS = TOKENS.filter(t => t.id !== id);
  saveTokensLocal();
  logActivity(`Deleted VIP token ID ${id}.`);
  renderVipTables();
}

async function saveVipSubscriber(e) {
  e.preventDefault();
  const name = document.getElementById("newVipName").value.trim();
  const pass = document.getElementById("newVipPass").value;
  const amount = pass.includes("12,000") ? "12,000 RWF" : pass.includes("8,000") ? "8,000 RWF" : pass.includes("3,000") ? "3,000 RWF" : pass.includes("1,500") ? "1,500 RWF" : "500 RWF";

  const days = pass.includes("Daily") ? 1 : pass.includes("Weekly") ? 7 : pass.includes("Quarterly") ? 90 : pass.includes("Annual") ? 365 : 30;
  const expDate = new Date();
  expDate.setDate(expDate.getDate() + days);
  const expires = expDate.toISOString().split("T")[0];
  
  if (_supabase) {
    try {
      const data = await adminWrite({ action: "insert", table: "vip_subscribers", payload: [{ name: name, pass: pass, amount: amount, expires: expires }] });
      if (data && data[0]) {
        VIP_SUBSCRIBERS.unshift(data[0]);
      }
    } catch (err) {
      alert("Supabase Save Error: " + err.message + " — subscriber saved on this device only.");
      VIP_SUBSCRIBERS.push({ id: Date.now(), name, pass, amount, expires });
      localStorage.setItem("camaflix_vip_subs_v4", JSON.stringify(VIP_SUBSCRIBERS));
    }
  } else {
    VIP_SUBSCRIBERS.push({ id: Date.now(), name, pass, amount, expires });
    localStorage.setItem("camaflix_vip_subs_v4", JSON.stringify(VIP_SUBSCRIBERS));
  }
  logActivity(`Added VIP subscriber: ${name} (${pass})`);
  closeAddVipModal();
  refreshAdminUI();
  e.target.reset();
}

async function deleteVip(id) {
  if (_supabase) {
    try {
      await adminWrite({ action: "delete", table: "vip_subscribers", match: { id: id } });
    } catch (err) { alert("Supabase Save Error: " + err.message); }
  }
  VIP_SUBSCRIBERS = VIP_SUBSCRIBERS.filter(v => v.id !== id);
  localStorage.setItem("camaflix_vip_subs_v4", JSON.stringify(VIP_SUBSCRIBERS));
  logActivity(`Removed VIP subscriber ID ${id}`);
  refreshAdminUI();
}

function ensureGrantModal() {
  const el = document.getElementById("addGrantModal");
  if (!el || el.firstElementChild) return;
  el.innerHTML = `
  <div class="modal" style="text-align:left">
    <h3>Grant Permissions</h3>
    <form onsubmit="saveGrant(event)" style="display:flex;flex-direction:column;gap:10px;margin-top:12px">
      <label style="font-size:12px;color:#aaa">User Identifier (Email or Phone)</label>
      <input id="grantUser" placeholder="e.g. editor@camaflix.com" required style="background:#0a0a0a;border:1px solid #333;color:#fff;padding:10px;border-radius:8px;font-size:13px">
      <label style="font-size:12px;color:#aaa">Access Role</label>
      <select id="grantRole" style="background:#0a0a0a;border:1px solid #333;color:#fff;padding:10px;border-radius:8px;font-size:13px">
        <option value="Full Admin Publisher">Full Admin Publisher</option>
        <option value="Content Editor">Content Editor</option>
        <option value="VIP Validator">VIP Validator</option>
      </select>
      <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:10px">
        <button type="button" class="ghost" onclick="closeGrantModal()">Cancel</button>
        <button type="submit" class="watch" style="padding:8px 16px">Grant Access</button>
      </div>
    </form>
  </div>`;
}
function openGrantModal() { ensureGrantModal(); document.getElementById("addGrantModal").classList.add("open"); }
function closeGrantModal() { document.getElementById("addGrantModal").classList.remove("open"); }

async function saveGrant(e) {
  e.preventDefault();
  const user = document.getElementById("grantUser").value.trim();
  const role = document.getElementById("grantRole").value;
  const date = new Date().toISOString().split("T")[0];
  
  if (_supabase) {
    try {
      const data = await adminWrite({ action: "insert", table: "vip_grants", payload: [{ user: user, role: role, date: date, status: "Active" }] });
      if (data && data[0]) {
        GRANTS.unshift(data[0]);
      }
    } catch (err) {
      alert("Supabase Save Error: " + err.message + " — grant saved on this device only.");
      GRANTS.push({ id: Date.now(), user, role, date, status: "Active" });
      localStorage.setItem("camaflix_grants_v4", JSON.stringify(GRANTS));
    }
  } else {
    GRANTS.push({ id: Date.now(), user, role, date, status: "Active" });
    localStorage.setItem("camaflix_grants_v4", JSON.stringify(GRANTS));
  }
  logActivity(`Granted role "${role}" to ${user}`);
  closeGrantModal();
  refreshAdminUI();
  e.target.reset();
}

async function revokeGrant(id) {
  if (_supabase) {
    try {
      await adminWrite({ action: "delete", table: "vip_grants", match: { id: id } });
    } catch (err) { alert("Supabase Save Error: " + err.message); }
  }
  GRANTS = GRANTS.filter(g => g.id !== id);
  localStorage.setItem("camaflix_grants_v4", JSON.stringify(GRANTS));
  logActivity(`Revoked access grant ID ${id}`);
  refreshAdminUI();
}

// --- ADS MANAGER (Owner Portal -> ad boxes on home, watch and interpreter pages) ---
async function loadAdsFromCloud() {
  if (!_supabase) { renderHomeAds(); return; }
  try {
    /* Ads are public content: every visitor reads them with the publishable
       key. The old PIN-protected admin read meant visitors without the Owner
       PIN got a 401 and never saw the owner's ads at all — only the
       "Your Ad Here" placeholder. The PIN path stays as a portal fallback. */
    let data = null;
    try {
      const res = await _supabase.from('ads').select('id,title,text,img,active,created_at').order('id', { ascending: false }).limit(100);
      if (!res.error && Array.isArray(res.data)) data = res.data;
    } catch (ePub) {}
    if (!data && isAdminUnlocked) {
      try { data = await adminRead('ads', { order: "id.desc", limit: 100 }); } catch (ePin) {}
    }
    if (Array.isArray(data)) {
      const localOnly = ADS.filter(a => !data.some(c => (c.title || "").trim().toLowerCase() === (a.title || "").trim().toLowerCase()));
      ADS = [...localOnly, ...data];
      localStorage.setItem("camaflix_ads_v1", JSON.stringify(ADS));
    }
  } catch (err) {}
  renderHomeAds();
}

async function saveAd(e) {
  e.preventDefault();
  const title = document.getElementById("adTitle").value.trim();
  const text = document.getElementById("adText").value.trim();
  const img = document.getElementById("adImg").value.trim();
  const btn_label = document.getElementById("adBtnLabel").value.trim();
  const btn_url = document.getElementById("adBtnUrl").value.trim();
  const active = document.getElementById("adActive").checked;
  if (!title) return;
  const payload = { title, text, img, btn_label, btn_url, active };

  if (editingAdId) {
    if (_supabase) {
      try {
        await adminWrite({ action: "update", table: "ads", payload: payload, match: { id: editingAdId } });
      } catch (err) { alert("Supabase Save Error: " + err.message); }
    }
    const idx = ADS.findIndex(a => a.id === editingAdId);
    if (idx !== -1) ADS[idx] = { ...ADS[idx], ...payload };
    logActivity(`Updated ad "${title}".`);
  } else {
    let added = false;
    if (_supabase) {
      try {
        const data = await adminWrite({ action: "insert", table: "ads", payload: [payload] });
        if (data && data[0]) { ADS.unshift(data[0]); added = true; }
      } catch (err) { alert("Supabase Save Error: " + err.message); }
    }
    if (!added) ADS.unshift({ id: Date.now(), ...payload });
    logActivity(`Created ad "${title}".`);
  }
  localStorage.setItem("camaflix_ads_v1", JSON.stringify(ADS));
  cancelAdEdit();
  renderAdminAds();
  renderHomeAds();
}

function editAd(id) {
  const a = ADS.find(x => x.id === id);
  if (!a) return;
  editingAdId = id;
  document.getElementById("adTitle").value = a.title || "";
  document.getElementById("adText").value = a.text || "";
  document.getElementById("adImg").value = a.img || "";
  document.getElementById("adBtnLabel").value = a.btn_label || "";
  document.getElementById("adBtnUrl").value = a.btn_url || "";
  document.getElementById("adActive").checked = a.active !== false;
  document.getElementById("adSaveBtn").innerText = "Update Ad";
  document.getElementById("adCancelBtn").style.display = "inline-block";
  const adsTabBtn = document.querySelector('.admin-tab[onclick*="tabAds"]');
  if (adsTabBtn) switchAdminTab('tabAds', adsTabBtn);
}

function cancelAdEdit() {
  editingAdId = null;
  document.getElementById("adTitle").value = "";
  document.getElementById("adText").value = "";
  document.getElementById("adImg").value = "";
  document.getElementById("adBtnLabel").value = "";
  document.getElementById("adBtnUrl").value = "";
  document.getElementById("adActive").checked = true;
  document.getElementById("adSaveBtn").innerText = "+ Save Ad";
  document.getElementById("adCancelBtn").style.display = "none";
}

async function toggleAd(id) {
  const a = ADS.find(x => x.id === id);
  if (!a) return;
  a.active = a.active === false;
  if (_supabase) {
    try {
      await adminWrite({ action: "update", table: "ads", payload: { active: a.active }, match: { id: id } });
    } catch (err) { alert("Supabase Save Error: " + err.message); }
  }
  localStorage.setItem("camaflix_ads_v1", JSON.stringify(ADS));
  logActivity(`${a.active ? "Activated" : "Paused"} ad "${a.title}".`);
  renderAdminAds();
  renderHomeAds();
}

async function deleteAd(id) {
  const a = ADS.find(x => x.id === id);
  if (!a || !confirm(`Delete ad "${a.title}"?`)) return;
  if (_supabase) {
    try {
      await adminWrite({ action: "delete", table: "ads", match: { id: id } });
    } catch (err) { alert("Supabase Save Error: " + err.message); }
  }
  ADS = ADS.filter(x => x.id !== id);
  localStorage.setItem("camaflix_ads_v1", JSON.stringify(ADS));
  logActivity(`Deleted ad "${a.title}".`);
  renderAdminAds();
  renderHomeAds();
}

function renderAdminAds() {
  const badge = document.getElementById("adCountBadge");
  if (badge) badge.innerText = ADS.length;
  const list = document.getElementById("adsList");
  if (!list) return;
  list.innerHTML = ADS.length ? ADS.map(a => `
    <div class="admin-row">
      <div class="admin-row-info">
        ${a.img ? `<img src="${a.img}" alt="" style="width:52px;height:36px;object-fit:cover;border-radius:6px" referrerpolicy="no-referrer" onerror="this.style.display='none'">` : ""}
        <div><b>${escapeHtml(a.title)}</b> ${a.active === false ? `<span style="background:#2a2020;color:#ff8c8c;font-size:10px;font-weight:800;padding:2px 8px;border-radius:6px">PAUSED</span>` : `<span style="background:#142218;color:#25D366;font-size:10px;font-weight:800;padding:2px 8px;border-radius:6px">LIVE</span>`}<div style="font-size:12px;color:#999">${escapeHtml(a.text || "")}</div></div>
      </div>
      <div style="display:flex;gap:8px">
        <button class="ghost" style="padding:6px 12px;font-size:12px" onclick="toggleAd(${a.id})">${a.active === false ? "▶ Activate" : "⏸ Pause"}</button>
        <button class="ghost" style="padding:6px 12px;font-size:12px" onclick="editAd(${a.id})">${icon("edit", 12)} Edit</button>
        <button class="btn-del" onclick="deleteAd(${a.id})">Delete</button>
      </div>
    </div>`).join("") : `<div class="empty-state">No ads yet. Create one above — it appears on the home page.</div>`;
}

async function loadVipFromCloud() {
  if (!_supabase) return;
  try {
    try {
      const subs = await adminRead('vip_subscribers', { order: "id.desc" });
      if (Array.isArray(subs)) {
        const localOnly = VIP_SUBSCRIBERS.filter(v => !subs.some(s => (s.name || "").toLowerCase() === (v.name || "").toLowerCase() && s.pass === v.pass));
        VIP_SUBSCRIBERS = [...localOnly, ...subs];
      }
    } catch (e1) {}
    try {
      const grants = await adminRead('vip_grants', { order: "id.desc" });
      if (Array.isArray(grants)) {
        const localOnlyG = GRANTS.filter(g => !grants.some(s => (s.user || "").toLowerCase() === (g.user || "").toLowerCase() && s.role === g.role));
        GRANTS = [...localOnlyG, ...grants];
      }
    } catch (e2) {}
    try {
      const toks = await adminRead('vip_tokens', { order: "id.desc" });
      if (Array.isArray(toks)) {
        const localOnlyT = TOKENS.filter(t => !toks.some(s => s.code === t.code));
        TOKENS = [...localOnlyT, ...toks];
      }
    } catch (e3) {}
    saveTokensLocal();
  } catch (err) {}
}

function refreshAdminUI() {
  const lockBox = document.getElementById("adminLockBox");
  if (!lockBox) return;
  lockBox.style.display = isAdminUnlocked ? "none" : "block";
  document.getElementById("adminDashboard").style.display = isAdminUnlocked ? "block" : "none";
  refreshBioUI();
  if (!isAdminUnlocked) return;
  
  document.getElementById("tabMovieCount").innerText = MOVIES.length;
  document.getElementById("tabDubberCount").innerText = DUBBERS.length;
  document.getElementById("vipCountBadge").innerText = activeVipSubscribers().length;

  document.getElementById("adminLogsList").innerHTML = ADMIN_LOGS.map(l => `<div class="admin-row" style="background:#111"><div style="font-size:13px;color:#ccc">${icon("zap", 12)} ${escapeHtml(l.text)}</div><div style="font-size:11px;color:#777">${l.date}</div></div>`).join("");
  
  renderAdminMoviesList();

  renderAdminDubbersList();

  renderVipTables();
  renderAdminAds();
  loadVipFromCloud().then(() => renderVipTables());
}

/* Canonical interpreters roster: one row per dubber (already deduped by
   syncDubbersList via dubKey), title counts matched against the dubber's
   name AND its base name (movies may reference either spelling), sorted by
   activity then A-Z, with a live search box for finding one to edit. */
function dubberTitleCount(d) {
  return MOVIES.filter(m =>
    sameName(m.dubber, d.name) || sameName(m.dubber, d._baseName) ||
    (Array.isArray(m.dubbers) ? m.dubbers : []).some(x => sameName(x, d.name) || sameName(x, d._baseName))
  ).length;
}

function renderAdminDubbersList() {
  const listEl = document.getElementById("adminDubbersList");
  if (!listEl) return;
  const q = (document.getElementById("adminDubbersSearch") || {}).value || "";
  const needle = String(q).trim().toLowerCase();
  const roster = (DUBBERS || [])
    .map(d => ({ ...d, count: dubberTitleCount(d) }))
    .filter(d => !needle || String(d.name).toLowerCase().includes(needle) || String(d._baseName || "").toLowerCase().includes(needle) || String(d.bio || "").toLowerCase().includes(needle))
    .sort((a, b) => (b.count - a.count) || String(a.name).localeCompare(String(b.name)));

  const countEl = document.getElementById("adminDubbersCount");
  if (countEl) countEl.innerText = needle ? `Showing ${roster.length} of ${DUBBERS.length} interpreters for "${q}"` : `${DUBBERS.length} interpreters on the site`;

  listEl.innerHTML = roster.length ? roster.map(d => {
    const editBtn = `<button class="ghost" style="padding:6px 12px;font-size:12px" onclick="editDubber('${escapeHtml(d.name).replace(/'/g, "\\'")}')">${icon("edit", 12)} Edit</button>`;
    const delBtn = d.isDefault
      ? `<span style="font-size:11px;color:#777">Core Interpreter</span>`
      : `<button class="btn-del" onclick="adminDeleteDubber('${escapeHtml(d.name).replace(/'/g, "\\'")}')">Remove</button>`;
    const photo = d.img && !isPlaceholderImg(d.img) ? d.img : "/icon-192.png";
    return `<div class="admin-row"><div class="admin-row-info"><img src="${escapeHtml(dubPhotoUrl(photo, 96))}" alt="" style="width:44px;height:44px;border-radius:50%" referrerpolicy="no-referrer"><div><b>${escapeHtml(toTitleCase(d.name))} ${icon("check", 13)}</b><div style="font-size:12px;color:#999">${d.count} title${d.count === 1 ? "" : "s"} • ${escapeHtml(d.bio || "Kinyarwanda movie interpreter on CamaFlix.")}</div></div></div><div style="display:flex;gap:8px">${editBtn}${delBtn}</div></div>`;
  }).join("") : `<div style="color:#888;font-size:13px">No interpreter matches "${escapeHtml(q)}".</div>`;
}

function updateAdminMovieFilters() {
  const dubberSel = document.getElementById("adminFilterDubber");
  if (dubberSel) {
    const prev = dubberSel.value;
    const names = [...new Set([
      ...DUBBERS.map(d => d.name),
      ...MOVIES.map(m => m.dubber).filter(Boolean).map(canonicalDubberName)
    ])].sort((a, b) => String(a).localeCompare(String(b)));
    dubberSel.innerHTML = '<option value="">Interpreter: All</option>' +
      names.map(n => `<option value="${escapeHtml(dubKey(n))}"${dubKey(n) === prev ? " selected" : ""}>${escapeHtml(toTitleCase(n))}</option>`).join("");
  }
  const genreSel = document.getElementById("adminFilterGenre");
  if (genreSel) {
    const prev = genreSel.value;
    const genres = [...new Set(MOVIES.flatMap(m => movieGenreList(m)).map(g => String(g).trim()))].filter(Boolean)
      .sort((a, b) => a.localeCompare(b));
    genreSel.innerHTML = '<option value="">Genre: All</option>' +
      genres.map(g => `<option value="${escapeHtml(g)}"${g === prev ? " selected" : ""}>${escapeHtml(g)}</option>`).join("");
  }
}

function resetAdminMovieFilters() {
  ["adminMoviesSearch", "adminFilterType", "adminFilterDubber", "adminFilterGenre", "adminFilterStatus"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const sortSel = document.getElementById("adminSort");
  if (sortSel) sortSel.value = "new";
  renderAdminMoviesList();
}

function renderAdminMoviesList() {
  const listEl = document.getElementById("adminMoviesList");
  if (!listEl) return;
  updateAdminMovieFilters();
  const adminSearch = ((document.getElementById("adminMoviesSearch") || {}).value || "").trim().toLowerCase();
  const fType = ((document.getElementById("adminFilterType") || {}).value || "");
  const fDubber = ((document.getElementById("adminFilterDubber") || {}).value || "");
  const fGenre = ((document.getElementById("adminFilterGenre") || {}).value || "").toLowerCase();
  const fStatus = ((document.getElementById("adminFilterStatus") || {}).value || "");
  const fSort = ((document.getElementById("adminSort") || {}).value || "new");
  const adminMatches = MOVIES.filter(m => {
    if (adminSearch && ![m.title, m.dubber, m.year, m.country, m.genre, m.type].some(v => String(v || "").toLowerCase().includes(adminSearch))) return false;
    if (fType === "movie" && m.type === "series") return false;
    if (fType === "series" && m.type !== "series") return false;
    if (fDubber && dubKey(m.dubber) !== fDubber) return false;
    if (fGenre && !movieGenreList(m).some(g => String(g).toLowerCase() === fGenre)) return false;
    if (fStatus === "soon" && !m.coming_soon) return false;
    if (fStatus === "available" && m.coming_soon) return false;
    if (fStatus === "parts" && !getMovieParts(m)) return false;
    return true;
  });
  const createdTs = m => { const t = Date.parse(m.created_at || ""); return isNaN(t) ? 0 : t; };
  adminMatches.sort((a, b) => {
    if (fSort === "az") return String(a.title || "").localeCompare(String(b.title || ""));
    if (fSort === "old") return (createdTs(a) || (a.id || 0)) - (createdTs(b) || (b.id || 0));
    return (createdTs(b) || (b.id || 0)) - (createdTs(a) || (a.id || 0));
  });
  const countEl = document.getElementById("adminMoviesCount");
  if (countEl) countEl.textContent = `Showing ${adminMatches.length} of ${MOVIES.length} titles`;
  listEl.innerHTML = adminMatches.length ? adminMatches.map(m => {
    const parts = getMovieParts(m);
    const badge = parts ? ` <span style="background:#ffcc00;color:#000;font-size:10px;font-weight:800;padding:2px 6px;border-radius:4px">${parts.list.length > 2 ? parts.list.length + " PARTS" : "PART A & B"}</span>` : "";
    return `<div class="admin-row"><div class="admin-row-info"><img src="${m.img}" alt="" referrerpolicy="no-referrer" onerror="this.src=fallbackPoster('${(m.title||'').replace(/'/g,"\\'")}')"><div><b>${escapeHtml(m.title)} (${m.year})</b>${badge}<div style="font-size:12px;color:#999">${m.country||'Rwanda'} • ${escapeHtml(toTitleCase(m.dubber))}</div>${vipSplitHtml(m)}</div></div><div style="display:flex;gap:8px"><button class="ghost" style="padding:6px 12px;font-size:12px" onclick="editMovie(${m.id})">${icon("edit", 12)} Edit</button><button class="ghost" style="padding:6px 12px;font-size:12px" onclick="openMovie('${(m.title||'').replace(/'/g,"\\'")}')">Watch</button><button class="btn-del" onclick="adminDeleteMovie(${m.id})">Delete</button></div></div>`;
  }).join("") : `<p style="color:#888;font-size:13px">No movie matches the current search & filters in the cloud database.</p>`;
}

function renderVipTables() {
  document.getElementById("vipCountBadge").innerText = activeVipSubscribers().length;
  document.getElementById("vipTableBody").innerHTML = activeVipSubscribers().map(v => `
    <tr>
      <td><b>${icon("crown", 13)} ${escapeHtml(v.name)}</b></td>
      <td>${escapeHtml(v.pass)}</td>
      <td style="color:#ffcc00;font-weight:700">${v.amount}</td>
      <td>${v.expires}</td>
      <td><button class="btn-del" onclick="deleteVip(${v.id})">Remove</button></td>
    </tr>`).join("");

  document.getElementById("vipTokenTableBody").innerHTML = TOKENS.slice().sort((a, b) => (b.id || 0) - (a.id || 0)).map(t => {
    const plan = TOKEN_PLANS[t.days] || { label: t.plan || (t.days || 1) + " Days", amount: "" };
    const st = tokenStatus(t);
    return `<tr${st.key === "expired" ? ' style="opacity:.55"' : ""}>
      <td><b style="color:#ffcc00;letter-spacing:1px">${escapeHtml(t.code)}</b></td>
      <td>${escapeHtml(t.customer || "—")}</td>
      <td>${escapeHtml(plan.label)}</td>
      <td>${st.badge}</td>
      <td>${(() => {
        const last8 = s => s ? "\ud83d\udcf1 \u2026" + String(s).slice(-8) : "\u2014";
        const extras = String(t.extra_devices || "").split(",").map(x => x.trim()).filter(Boolean);
        let cell = escapeHtml(last8(t.device_id));
        if (extras.length) cell += " \u00b7 \u2705" + extras.length;
        if (t.pending_device) cell += `<br>\u23f3 \u2026${String(t.pending_device).slice(-8)} <button class="ghost" style="padding:3px 8px;font-size:11px" onclick="approveVipTokenDevice(${t.id})">\u2705 Approve</button>`;
        if (t.device_id || t.pending_device) cell += ` <button class="ghost" style="padding:3px 8px;font-size:11px" title="Unbind all devices" onclick="resetVipTokenDevice(${t.id})">\u267b\ufe0f</button>`;
        return cell;
      })()}</td>
      <td><button class="ghost" style="padding:6px 12px;font-size:12px" onclick="sendVipToken('${t.code}')">${icon("phone", 12)} WhatsApp</button></td>
      <td><button class="btn-del" onclick="deleteVipToken(${t.id})">Delete</button></td>
    </tr>`;
  }).join("") || `<tr><td colspan="7" style="color:#777;font-size:12px;padding:10px">No tokens yet. Generate one above and send it on WhatsApp.</td></tr>`;

  document.getElementById("grantTableBody").innerHTML = GRANTS.map(g => `
    <tr>
      <td><b>${escapeHtml(g.user)}</b></td>
      <td style="color:#ffcc00">${escapeHtml(g.role)}</td>
      <td>${g.date}</td>
      <td><span style="background:#142218;color:#25D366;padding:3px 8px;border-radius:6px;font-size:11px;font-weight:700">${g.status}</span></td>
      <td><button class="btn-del" onclick="revokeGrant(${g.id})">Revoke</button></td>
    </tr>`).join("");
}

function renderAllCatalogs() {
  const promo = document.getElementById("trailersPromo");
  if (promo && localStorage.getItem("camaflix_promo_hidden_v1") !== "1") promo.style.display = "";
  /* Count badges + About stats show the FULL catalog size even while the
     catalog is still loading: until the load is final, the known totals
     (cache / exact-count probe) win over the partially-loaded rows. */
  const KC = window.KNOWN_COUNTS || null;
  let moviesOnlyCount = MOVIES.filter(m => m.type !== "series").length;
  let seriesOnlyCount = MOVIES.filter(m => m.type === "series").length;
  if (KC && window.CATALOG_FINAL) {
    KC.movies = moviesOnlyCount; KC.series = seriesOnlyCount; KC.total = MOVIES.length; KC.dubbers = DUBBERS.length;
    if (typeof countsSave === "function") { try { countsSave(); } catch (eKC) {} }
  } else if (KC && KC.total > MOVIES.length) {
    moviesOnlyCount = Math.max(moviesOnlyCount, KC.movies);
    seriesOnlyCount = Math.max(seriesOnlyCount, KC.series);
  }
  /* Visitors never see a waiting "(0)": unknown totals show "..." until the
     exact-count probe or the catalog load answers. */
  const countsUnknown = !(window.CATALOG_FINAL || (KC && KC.total > 0));
  document.querySelectorAll(".movieCountBadge").forEach(el => el.innerText = moviesOnlyCount || (countsUnknown ? "..." : "0"));
  document.querySelectorAll(".seriesCountBadge").forEach(el => el.innerText = seriesOnlyCount || (countsUnknown ? "..." : "0"));
  loadNotificationsFromCloud();
  const dubCountEl = document.getElementById("dubbersCountBadge");
  const dubbersTotal = Math.max(DUBBERS.length, (KC && KC.total > MOVIES.length ? KC.dubbers : 0));
  if (dubCountEl) dubCountEl.innerText = dubbersTotal;

  /* WATCH PAGES: keep the header count badges above, then stop — the home
     grids do not exist there, and sorting + rendering the full 3,399-row
     catalog on every paint blocked the main thread and delayed every button
     on the watch page. */
  if (typeof isWatchPath === "function" && isWatchPath()) { paintFavBadge(); return; }

  const aboutStatMovies = document.getElementById("aboutStatMovies");
  if (aboutStatMovies && (MOVIES.length > 0 || (KC && KC.total > 0))) aboutStatMovies.innerText = moviesOnlyCount + " movies";
  const aboutStatSeries = document.getElementById("aboutStatSeries");
  if (aboutStatSeries && (MOVIES.length > 0 || (KC && KC.total > 0))) aboutStatSeries.innerText = seriesOnlyCount + " series";
  const aboutStatInterpreters = document.getElementById("aboutStatInterpreters");
  if (aboutStatInterpreters) aboutStatInterpreters.innerText = dubbersTotal + " interpreters";

  /* "New on Camaflix" = newest release year first, upload time breaks ties. */
  const homeNew = [...MOVIES].sort((a, b) => {
    const ya = parseInt(a.year, 10) || 0;
    const yb = parseInt(b.year, 10) || 0;
    if (yb !== ya) return yb - ya;
    const ta = Date.parse(a.created_at || a.added_at || "") || 0;
    const tb = Date.parse(b.created_at || b.added_at || "") || 0;
    return tb - ta;
  }).slice(0, 24);
  const homeSeries = MOVIES.filter(m => m.type === "series").slice(0, 12);
  const homeTop = [...MOVIES].sort((a, b) => displayRating(b).avg - displayRating(a).avg).slice(0, 12);
  renderResumeRow();
  const homeRank = MOVIES.filter(m => !(m.comingSoon || m.coming_soon)).sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 10);
  if (typeof renderHomeSections === "function") renderHomeSections({
    new: homeNew,
    series: homeSeries,
    top: homeTop,
    rank: homeRank,
    dubbers: DUBBERS.map(d => ({ name: d.name, img: d.img, count: MOVIES.filter(m => sameName(m.dubber, d.name)).length }))
  });
  paintFavBadge();
  syncYearDropdown();
  renderMovies();
  paintGenreChips();
  const dubbersGridEl = document.getElementById("dubbersGrid");
  if (dubbersGridEl) dubbersGridEl.innerHTML = DUBBERS.map(d => {
    const count = MOVIES.filter(m => sameName(m.dubber, d.name)).length;
    return `<a class="dub-card" href="/umusobanuzi/${dubberSlugFor(d.name)}"><span class="rank">#${d.rank}</span><span class="card-poster"><img src="${dubPhotoUrl(d.img, 400)}" alt="${escapeHtml(toTitleCase(d.name))}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'"></span><h3>${escapeHtml(toTitleCase(d.name))}${verifiedBadge()}</h3><div class="dub-meta"><button class="follow" onclick="event.preventDefault();event.stopPropagation();toggleFollow(this)">+ Follow</button><span class="dub-count">${count} titles</span></div></a>`;
  }).join("");
}


/* ===== LIBRARY CLEANUP: titles, TMDB year/genre/trailer, dupes, dubber merge ===== */

/* Public TMDB lookup (same endpoint the "Fetch TMDB 4K" button uses). Returns
   { year, genre, country, trailer_url, rating, overview_score } or null when
   nothing matches. Title + year + source synopsis together pick the right
   title among same-name movies; overview_score (0-100) says how well the
   TMDB plot matches the source description \u2014 patch only when it is high
   or the row has no description to compare. */
async function tmdbLookup(title, type, yearHint, overview) {
  const q = String(title || "").trim();
  if (!q) return null;
  try {
    let url = "/api/tmdb?query=" + encodeURIComponent(q) + "&type=" + (type === "series" ? "series" : "movie");
    const yHint = parseInt(yearHint, 10);
    if (yHint >= 1900 && yHint <= 2105) url += "&year=" + yHint;
    const ov = String(overview || "").trim();
    if (ov) url += "&overview=" + encodeURIComponent(ov.slice(0, 900));
    const res = await fetch(url);
    if (!res.ok) return null;
    const j = await res.json();
    return j && !j.error ? j : null;
  } catch (eTmdb) { return null; }
}

/* Tidy country spellings that crept in from imports. */
function normalizeCountryName(c) {
  const s = String(c || "").trim();
  if (!s) return "";
  const map = {
    "united states": "USA", "united states of america": "USA", "usa": "USA",
    "uk": "UK", "united kingdom": "UK",
    "australlia": "Australia", "australia": "Australia",
    "cambodia": "Cambodia", "south korea": "South Korea", "hong kong": "Hong Kong"
  };
  const key = s.toLowerCase();
  if (map[key]) return map[key];
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const REGION_GENRES = new Set(["indian", "chinese", "asian", "others"]);

/* 1) Strip the " - Dubber" suffix from stored titles. The dubber pill already
   shows the name, so titles stay clean on every page. Rows where the dubber
   column is empty get it filled from the suffix, so nothing is lost. */
async function libraryCleanTitles() {
  const status = document.getElementById("libCleanStatus");
  try {
    if (status) { status.style.color = "#25D366"; status.textContent = "Loading library ..."; }
    const rows = await adminRead("movies", { select: "id,title,dubber", limit: 20000 });
    const known = (typeof DUBBERS !== "undefined" ? DUBBERS : []).map(d => String(d.name || "").toLowerCase());
    let fixed = 0;
    for (const r of rows) {
      const raw = String(r.title || "");
      if (!raw.includes(" - ")) continue;
      const base = raw.split(" - ")[0].trim();
      const suffix = raw.split(" - ").slice(1).join(" - ").trim();
      if (!base) continue;
      const looksLikeDubber = suffix && (daddyDubberMatch(suffix.toLowerCase(), known) ||
        (r.dubber && daddyDubberMatch(suffix.toLowerCase(), [String(r.dubber).toLowerCase()])));
      if (!looksLikeDubber) continue; /* real subtitle-style " - " titles are kept */
      const patch = { title: base };
      if (!String(r.dubber || "").trim() || /^camaflix$/i.test(String(r.dubber))) patch.dubber = toTitleCase(suffix);
      await adminWrite({ action: "update", table: "movies", match: { id: refIdOf(r) }, payload: patch });
      fixed++;
      if (status) status.textContent = "\ud83e\uddfd Cleaning titles ... " + fixed;
      await new Promise(res => setTimeout(res, 120));
    }
    if (status) status.textContent = "\u2705 Cleaned " + fixed + " titles \u2014 dubber now lives only in the pill.";
    try { logActivity("Library cleanup: stripped dubber names from " + fixed + " titles."); } catch (eLog) {}
    try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eR) {}
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Cleanup failed"); }
  }
}

/* 2) Fix years + genres + countries + trailers from live TMDB search.
   Targets: rows stuck at the import-default year 2026, rows whose genre is a
   region label (Indian/Chinese/Asian...), or rows without a trailer. */
async function libraryFixMeta() {
  const status = document.getElementById("libCleanStatus");
  try {
    const rows = await adminRead("movies", { select: "id,title,type,year,genre,country,trailer,\"desc\"", limit: 20000 });
    const targets = rows.filter(r => String(r.year) === "2026" || !String(r.year || "").trim() ||
      REGION_GENRES.has(String(r.genre || "").trim().toLowerCase()) || !String(r.trailer || "").trim() ||
      String(r.country || "").trim().toLowerCase() === "rwanda");
    if (!targets.length) {
      if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 Nothing to fix \u2014 all years, genres and trailers look right."; }
      return;
    }
    if (!confirm("Fix " + targets.length + " titles from live TMDB search?\n\nReal release year replaces 2026, region genres (Indian/Chinese/Asian) become the precise TMDB genre, wrongly-Rwanda countries are corrected to the TMDB country, and missing trailers get the official YouTube link. Safe to re-run any time \u2014 fixed rows are skipped.")) return;
    let ok = 0, noMatch = 0, fail = 0;
    for (let i = 0; i < targets.length; i++) {
      const r = targets[i];
      if (status) status.textContent = "\ud83c\udfac TMDB fix " + (i + 1) + "/" + targets.length + ": " + r.title + " ...";
      const meta = await tmdbLookup(r.title, r.type, r.year, r.desc);
      if (!meta || !meta.year) { noMatch++; continue; }
      /* Same-title protection: when the row carries a synopsis and TMDB's plot
         barely matches it, this is a different movie with the same name \u2014
         do not write its year/genre/country onto the row. */
      const plotOk = !String(r.desc || "").trim() || meta.overview_score == null || meta.overview_score >= 15;
      const patch = {};
      if (plotOk && (String(r.year) === "2026" || !String(r.year || "").trim())) patch.year = parseInt(meta.year, 10) || r.year;
      if (plotOk && meta.genre && REGION_GENRES.has(String(r.genre || "").trim().toLowerCase())) patch.genre = meta.genre;
      if (plotOk && meta.country) {
        const c = normalizeCountryName(meta.country);
        if (c && c !== String(r.country || "").trim()) patch.country = c;
      }
      if (!String(r.trailer || "").trim() && meta.trailer_url) patch.trailer = meta.trailer_url;
      if (Object.keys(patch).length) {
        try {
          await adminWrite({ action: "update", table: "movies", match: { id: refIdOf(r) }, payload: patch });
          ok++;
        } catch (eUp) { fail++; }
      } else ok++; /* looked up, nothing needed changing */
      await new Promise(res => setTimeout(res, 350));
    }
    if (status) status.textContent = "\u2705 TMDB fix done \u2014 " + ok + " updated, " + noMatch + " no TMDB match, " + fail + " failed. Run Refresh All Posters now \u2014 matches work with real years.";
    try { logActivity("Library cleanup: TMDB metadata fix \u2014 " + ok + " updated, " + noMatch + " unmatched."); } catch (eLog) {}
    try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eR) {}
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "TMDB fix failed"); }
  }
}

/* 3) Delete exact duplicates: same title + same dubber + same type.
   Different-dubber versions are NEVER touched. Keeps the oldest row. */
async function libraryDeleteDupes() {
  const status = document.getElementById("libCleanStatus");
  try {
    const rows = await adminRead("movies", { select: "id,title,dubber,type,watchUrl", limit: 20000 });
    const groups = new Map();
    rows.forEach(r => {
      const k = String(r.title || "").trim().toLowerCase() + "::" + String(r.dubber || "").trim().toLowerCase() + "::" + String(r.type || "movie").trim().toLowerCase();
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    });
    const dupes = [];
    groups.forEach(list => {
      if (list.length < 2) return;
      list.sort((a, b) => a.id - b.id);
      list.slice(1).forEach(x => dupes.push(x));
    });
    if (!dupes.length) {
      if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 No exact duplicates found."; }
      return;
    }
    if (!confirm("Delete " + dupes.length + " exact duplicate rows?\n\nOnly rows matching an earlier row on title + dubber + type are deleted (different-dubber versions are kept). Sample: " + dupes.slice(0, 3).map(d => '"' + d.title + '"').join(", ") + "...")) return;
    let del = 0, fail = 0;
    for (let i = 0; i < dupes.length; i++) {
      const d = dupes[i];
      if (status) status.textContent = "\ud83d\uddd1\ufe0f Deleting duplicates " + (i + 1) + "/" + dupes.length + ": " + d.title + " ...";
      try { await adminWrite({ action: "delete", table: "movies", match: { id: d.id } }); del++; }
      catch (eDel) { fail++; }
      await new Promise(res => setTimeout(res, 120));
    }
    if (status) status.textContent = "\u2705 Deleted " + del + " duplicate rows" + (fail ? ", " + fail + " failed" : "") + ".";
    try { logActivity("Library cleanup: deleted " + del + " exact duplicate rows."); } catch (eLog) {}
    try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eR) {}
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Dedupe failed"); }
  }
}

/* "Money Heist Episode 5" / "... S02E03" / "... Season 2 Episode 3" -> base
   title + season + episode number. Returns null for normal titles. */
function libraryEpisodeMarker(t) {
  const s = String(t || "");
  let m = s.match(/[\s\-\u2013\u2014_|]s(\d{1,2})[\s._\-]?e(\d{1,3})\s*$/i);
  if (m) return { base: s.slice(0, m.index).replace(/[\s\-\u2013\u2014_|]+$/, ""), season: parseInt(m[1], 10) || 1, num: parseInt(m[2], 10) || 0 };
  m = s.match(/[\s\-\u2013\u2014_|]season\s*\.?\s*(\d{1,2})[\s\-\u2013\u2014_|]*(?:episode|ep)?\s*\.?\s*(\d{1,3})\s*$/i);
  if (m) return { base: s.slice(0, m.index).replace(/[\s\-\u2013\u2014_|]+$/, ""), season: parseInt(m[1], 10) || 1, num: parseInt(m[2], 10) || 0 };
  m = s.match(/[\s\-\u2013\u2014_|](?:episode|ep|epizode)\s*\.?\s*(\d{1,3})\s*$/i);
  if (m) return { base: s.slice(0, m.index).replace(/[\s\-\u2013\u2014_|]+$/, ""), season: 1, num: parseInt(m[1], 10) || 0 };
  return null;
}

/* 3b) Fold standalone episode rows back into their mother series. A row
   imported as "Series Name Episode 5" gets its link appended to the series
   row's episodes array and the standalone row is deleted. When the mother
   was wrongly typed "movie" it is flipped to "series" on the way. */
async function libraryMergeEpisodes() {
  const status = document.getElementById("libCleanStatus");
  try {
    if (status) { status.style.color = "#25D366"; status.textContent = "Loading library ..."; }
    const rows = await adminRead("movies", { select: "id,title,type,dubber,watchUrl,downloadUrl,episodes", limit: 20000 });
    const epRows = [];
    rows.forEach(r => {
      const marker = libraryEpisodeMarker(r.title);
      if (marker && marker.base.trim()) epRows.push({ row: r, marker });
    });
    if (!epRows.length) {
      if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 No standalone episode rows found \u2014 every episode already lives inside its series."; }
      return;
    }
    if (!confirm("Merge " + epRows.length + " standalone episode rows into their series?\n\nEach episode link moves into the mother series' episode list and the standalone row is deleted. Sample: " + epRows.slice(0, 3).map(e => '"' + e.row.title + '"').join(", ") + "...")) return;
    const byNorm = new Map();
    rows.forEach(r => {
      const k = daddyNormTitle(r.title);
      if (k && !byNorm.has(k)) byNorm.set(k, r);
    });
    let merged = 0, flipped = 0, unmatched = 0, fail = 0;
    for (let i = 0; i < epRows.length; i++) {
      const e = epRows[i];
      if (status) status.textContent = "\ud83e\uddf5 Merging episodes " + (i + 1) + "/" + epRows.length + ": " + e.row.title + " ...";
      const baseNorm = daddyNormTitle(e.marker.base);
      let mother = baseNorm ? byNorm.get(baseNorm) : null;
      if (mother && mother.id === e.row.id) mother = null;
      if (!mother) { unmatched++; continue; }
      const url = String(e.row.watchUrl || e.row.downloadUrl || "").trim();
      const eps = Array.isArray(mother.episodes) ? mother.episodes.slice() : [];
      if (url && !eps.some(x => x && String(x.url || x.watchUrl || "") === url)) {
        eps.push({ num: e.marker.num || eps.length + 1, title: "Episode " + (e.marker.num || eps.length + 1), url: url, dl: String(e.row.downloadUrl || "").trim(), added_at: new Date().toISOString() });
        eps.sort((a, b) => (parseInt(a.num, 10) || 0) - (parseInt(b.num, 10) || 0));
      }
      const patch = { episodes: eps };
      if (String(mother.type || "").toLowerCase() !== "series") { patch.type = "series"; flipped++; }
      try {
        await adminWrite({ action: "update", table: "movies", match: { id: mother.id }, payload: patch });
        await adminWrite({ action: "delete", table: "movies", match: { id: e.row.id } });
        merged++;
      } catch (eMerge) { fail++; }
      await new Promise(res => setTimeout(res, 120));
    }
    if (status) status.textContent = "\u2705 Merged " + merged + " episode rows" + (flipped ? ", " + flipped + " mothers flipped movie\u2192series" : "") + (unmatched ? ", " + unmatched + " had no matching series (left as-is)" : "") + (fail ? ", " + fail + " failed" : "") + ".";
    try { logActivity("Library cleanup: merged " + merged + " standalone episode rows into their series."); } catch (eLog) {}
    try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eR) {}
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Episode merge failed"); }
  }
}

/* 4) Live content check + reset of broken Agasobanuye Now links. The server
   opens every embed page and compares the REAL media filename it plays with
   the row title, and checks BOTH download fields (Server 1 = downloadUrl,
   Server 2 = downloadOverride) for title match and liveness. Wrong-content
   rows are DELETED (their metadata is wrong too), dead-stream rows keep
   their title but lose the dead watchUrl (download-only), and broken
   downloads lose only the offending field. A full backup of every touched
   row comes back in the response and is saved to a downloadable file before
   anything is written. */
async function libraryLinkReset() {
  const status = document.getElementById("libCleanStatus");
  try {
    const wrong = [], dead = [], deadDl = [], wrongDl = [], unverified = [];
    const backup = [];
    let total = 0, offset = 0, okCount = 0;
    for (;;) {
      if (status) status.textContent = "\ud83d\udd0d Content check " + offset + "/" + (total || "?") + " Agasobanuye Now titles (streams + downloads) ...";
      const out = await adminWrite({ action: "linkscan", payload: { offset: offset, limit: 120 } });
      total = out.total || total;
      okCount += out.ok || 0;
      (out.wrong || []).forEach(x => wrong.push(x));
      (out.dead || []).forEach(x => dead.push(x));
      (out.dead_dl || []).forEach(x => { if (!deadDl.some(d => d.id === x.id && d.server === x.server)) deadDl.push(x); });
      (out.wrong_dl || []).forEach(x => { if (!wrongDl.some(d => d.id === x.id && d.server === x.server)) wrongDl.push(x); });
      (out.unverified || []).forEach(x => unverified.push(x));
      (out.backup || []).forEach(x => backup.push(x));
      offset += out.scanned || 120;
      if (!out.scanned || offset >= total) break;
    }
    if (status) status.textContent = "\u2705 Checked " + total + " titles \u2014 " + okCount + " verified, " + wrong.length + " wrong video, " + dead.length + " dead stream, " + wrongDl.length + " mismatched download, " + deadDl.length + " dead download, " + unverified.length + " unverifiable.";
    if (!wrong.length && !dead.length && !deadDl.length && !wrongDl.length) return;
    const wrongList = wrong.slice(0, 12).map(x => "\u2022 " + x.title + " \u2192 actually plays \"" + x.file + "\"").join("\n");
    const wrongDlList = wrongDl.slice(0, 8).map(x => "\u2022 " + x.title + " (Server " + x.server + ") \u2192 downloads \"" + x.file + "\"").join("\n");
    const msg = "Content check finished.\n\n"
      + okCount + " titles verified correct.\n"
      + wrong.length + " play the WRONG video under their title:\n" + wrongList + (wrong.length > 12 ? "\n\u2026 and " + (wrong.length - 12) + " more" : "")
      + "\n\n" + dead.length + " dead streams (removed from the source site).\n"
      + wrongDl.length + " download links carry the WRONG movie (Server 1 = main download, Server 2 = backup):\n" + wrongDlList + (wrongDl.length > 8 ? "\n\u2026 and " + (wrongDl.length - 8) + " more" : "")
      + "\n\n" + deadDl.length + " dead download links.\n"
      + unverified.length + " use wrapper players that cannot be checked automatically (left untouched).\n\n"
      + "RESET: the " + wrong.length + " wrong titles will be DELETED, the " + dead.length + " dead watch links cleared (titles stay, download-only) and the " + (wrongDl.length + deadDl.length) + " broken download links cleared (only the broken Server 1/Server 2 field, streams kept).\n"
      + "A full backup file of every touched row will download first. Continue?";
    if (!confirm(msg)) { if (status) status.textContent = "\u2139\ufe0f Reset cancelled \u2014 nothing was changed."; return; }
    const blob = new Blob([JSON.stringify({ generated: new Date().toISOString(), wrong: wrong, dead: dead, wrong_dl: wrongDl, dead_dl: deadDl, unverified: unverified, backup: backup }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "camaflix-reset-backup-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    if (status) status.textContent = "\u2699\ufe0f Resetting " + wrong.length + " titles + " + dead.length + " dead links ...";
    const out = await adminWrite({ action: "reset_broken", payload: { wrong_ids: wrong.map(x => x.id), dead_ids: dead.map(x => x.id), wrong_dl_ids: wrongDl.map(x => ({ id: x.id, server: x.server || 1 })), dead_dl_ids: deadDl.map(x => ({ id: x.id, server: x.server || 1 })) } });
    if (status) status.style.color = "#25D366";
    if (status) status.textContent = "\u2705 Reset done \u2014 " + (out.deleted || 0) + " wrong titles deleted, " + (out.nulled || 0) + " dead watch links cleared, " + (out.dl_cleared || 0) + " broken downloads cleared (" + (out.dl1_cleared || 0) + " Server 1, " + (out.dl2_cleared || 0) + " Server 2). Backup downloaded.";
    try { logActivity("Library reset: " + (out.deleted || 0) + " wrong-content titles deleted, " + (out.nulled || 0) + " dead watch links cleared, " + (out.dl_cleared || 0) + " broken downloads cleared (content-verified scan)."); } catch (eLog) {}
    try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eR) {}
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Content check failed"); }
  }
}

/* 3b-bis) Remove NEAR-duplicate titles: the same film imported twice under
   different spellings ("Don't Move" / "Dont Move", "Big Foot Family" /
   "Bigfoot Family", "10 000 Bc" / "10000 BC"). Titles are normalized
   (lowercase, quality/release tags stripped, punctuation removed) and grouped
   with their type; rows whose years agree within 1 are merged into the most
   complete row (trailer > poster > longer synopsis) and the losers deleted.
   Same name but years 2+ apart (e.g. two different "Robin Hood" films) is a
   different movie and is never touched. A full backup downloads first. */
async function libraryDedup() {
  const status = document.getElementById("libCleanStatus");
  try {
    if (status) status.textContent = "\ud83d\udd0d Scanning the catalog for near-duplicate titles ...";
    const scan = await adminWrite({ action: "dedup_scan", payload: {} });
    const groups = scan.groups || [];
    if (!groups.length) {
      if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 No near-duplicates found \u2014 every title is unique."; }
      return;
    }
    const lines = groups.slice(0, 14).map(g =>
      "\u2022 KEEP \"" + g.keep.title + "" + (g.keep.year ? " (" + g.keep.year + ")" : "") + "\"  \u2192  DELETE "
      + g.remove.map(m => "\"" + m.title + "" + (m.year ? " (" + m.year + ")" : "") + "\"").join(", ")
      + (g.needs_review ? "  [check]" : "")
    ).join("\n");
    const msg = "Near-duplicate cleanup found " + groups.length + " groups (" + (scan.to_remove || 0) + " rows to delete):\n\n"
      + lines + (groups.length > 14 ? "\n\u2026 and " + (groups.length - 14) + " more groups" : "")
      + "\n\nEach duplicate's poster/trailer/synopsis is merged into the kept row first, a full backup file downloads, then the duplicates are deleted. Continue?";
    if (!confirm(msg)) { if (status) status.textContent = "\u2139\ufe0f Dedup cancelled \u2014 nothing was changed."; return; }
    if (status) status.textContent = "\u2699\ufe0f Merging + deleting duplicates ...";
    const out = await adminWrite({ action: "dedup_clean", payload: {} });
    const backup = out.backup || [];
    if (backup.length) {
      const blob = new Blob([JSON.stringify({ generated: new Date().toISOString(), action: "dedup_clean", backup: backup }, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "camaflix-dedup-backup-" + new Date().toISOString().slice(0, 10) + ".json";
      document.body.appendChild(a); a.click(); a.remove();
    }
    if (status) status.style.color = "#25D366";
    if (status) status.textContent = "\u2705 Dedup done \u2014 " + (out.deleted || 0) + " duplicate rows deleted, " + (out.merged || 0) + " kept rows enriched (" + (out.kept || 0) + " groups). Backup downloaded.";
    try { logActivity("Near-duplicate cleanup: " + (out.deleted || 0) + " rows deleted across " + (out.kept || 0) + " groups, " + (out.merged || 0) + " rows enriched."); } catch (eLog) {}
    try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eR) {}
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Dedup failed"); }
  }
}

/* 3c) Fix wrong types with live TMDB verification:
   - "series" rows with NO episodes that TMDB confirms as a film -> "movie"
     (movies mistakenly marked series at import)
   - "movie" rows carrying episode-part data -> "series"
   Year/genre/country/trailer are corrected in the same patch using the row's
   existing year as a disambiguation hint for same-name titles. */
async function libraryFixTypes() {
  const status = document.getElementById("libCleanStatus");
  try {
    const rows = await adminRead("movies", { select: "id,title,type,year,genre,country,trailer,episodes,\"desc\"", limit: 20000 });
    const suspects = [];
    rows.forEach(r => {
      const type = String(r.type || "movie").toLowerCase();
      const eps = Array.isArray(r.episodes) ? r.episodes : [];
      if (type === "series" && !eps.length) suspects.push({ row: r, dir: "to-movie" });
      else if (type === "movie" && eps.length && eps.some(e => e && (e.num || /^episode/i.test(String(e.title || ""))))) suspects.push({ row: r, dir: "to-series" });
    });
    if (!suspects.length) {
      if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 No wrong types found \u2014 series and movie rows all check out."; }
      return;
    }
    if (!confirm("Verify " + suspects.length + " suspect type(s) against live TMDB search?\n\nSeries rows with no episodes are checked on TMDB: confirmed films flip to movie. Movie rows carrying episode data flip to series. Year/genre/country/trailer are fixed in the same pass. Safe to re-run any time.")) return;
    let ok = 0, kept = 0, fail = 0;
    for (let i = 0; i < suspects.length; i++) {
      const s = suspects[i];
      const r = s.row;
      if (status) status.textContent = "\ud83c\udfac Type check " + (i + 1) + "/" + suspects.length + ": " + r.title + " ...";
      const patch = {};
      if (s.dir === "to-series") {
        patch.type = "series";
        patch.episodes = r.episodes;
      } else {
        /* TV search first: a hit means it really is a series with episodes
           pending import \u2014 keep it. No TV hit + strong movie match = flip. */
        const tv = await tmdbLookup(r.title, "series", r.year, r.desc);
        const tvHit = tv && (String(tv.media_type || "tv") === "tv" || String(tv.media_type || "") === "");
        if (tvHit) { kept++; await new Promise(res => setTimeout(res, 350)); continue; }
        const mv = await tmdbLookup(r.title, "movie", r.year, r.desc);
        const plotOk = !String(r.desc || "").trim() || mv.overview_score == null || mv.overview_score >= 15;
        const strong = mv && plotOk && daddyNormTitle(mv.title || r.title) === daddyNormTitle(r.title);
        if (mv && strong) {
          patch.type = "movie";
          patch.episodes = [];
          if (mv.year) patch.year = parseInt(mv.year, 10) || r.year;
          if (mv.genre) patch.genre = mv.genre;
          if (mv.country) patch.country = normalizeCountryName(mv.country) || r.country;
          if (mv.trailer_url) patch.trailer = mv.trailer_url;
        } else { kept++; await new Promise(res => setTimeout(res, 350)); continue; }
      }
      try {
        await adminWrite({ action: "update", table: "movies", match: { id: refIdOf(r) }, payload: patch });
        ok++;
      } catch (eUp) { fail++; }
      await new Promise(res => setTimeout(res, 350));
    }
    if (status) status.textContent = "\u2705 Type fix done \u2014 " + ok + " corrected, " + kept + " confirmed as-is, " + fail + " failed. Run Merge Standalone Episodes next if episodes were involved.";
    try { logActivity("Library cleanup: TMDB type fix \u2014 " + ok + " rows corrected."); } catch (eLog) {}
    try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eR) {}
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Type fix failed"); }
  }
}

/* 3d) Live Google fact-check (Gemini + Search grounding) before any change.
   Asks Gemini what the REAL title/type/year is for every suspect row (same
   criteria as the TMDB type check, plus the 2026/missing-year rows), using
   the row's synopsis to separate same-name films. Only high-confidence
   verdicts are written: >=85 renames a mistitled row, >=70 fixes type/year. */
async function libraryAiCheck() {
  const status = document.getElementById("libCleanStatus");
  try {
    if (status) { status.style.color = "#25D366"; status.textContent = "Loading library ..."; }
    const rows = await adminRead("movies", { select: "id,title,type,year,episodes,\"desc\"", limit: 20000 });
    const suspects = rows.filter(r => {
      const type = String(r.type || "movie").toLowerCase();
      const eps = Array.isArray(r.episodes) ? r.episodes : [];
      const badType = (type === "series" && !eps.length) || (type === "movie" && eps.length && eps.some(e => e && (e.num || /^episode/i.test(String(e.title || "")))));
      const badYear = String(r.year) === "2026" || !String(r.year || "").trim();
      return badType || badYear;
    });
    if (!suspects.length) {
      if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 Nothing to fact-check \u2014 years and types all look right."; }
      return;
    }
    if (!confirm("Fact-check " + suspects.length + " row(s) with live Google search (Gemini)?\n\nGemini verifies each title against the real film and high-confidence verdicts fix the title, type and year. Requires GEMINI_API_KEY in the deployment environment.")) return;
    let ok = 0, renamed = 0, skipped = 0, fail = 0;
    for (let i = 0; i < suspects.length; i++) {
      const r = suspects[i];
      if (status) status.textContent = "\ud83d\udd0d AI fact-check " + (i + 1) + "/" + suspects.length + ": " + r.title + " ...";
      let verdict = null;
      try {
        const out = await adminWrite({ action: "ai_check", payload: { title: r.title, year: r.year, type: r.type, description: r.desc || "" } });
        verdict = out && out.verdict;
      } catch (eAi) {
        if (/GEMINI_API_KEY/i.test(eAi.message || "")) {
          if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (eAi.message || "Gemini key missing"); }
          return;
        }
        fail++; continue;
      }
      const conf = parseInt(verdict && verdict.confidence, 10) || 0;
      if (!verdict || conf < 60) { skipped++; continue; }
      const patch = {};
      const newTitle = String(verdict.real_title || "").trim();
      if (newTitle && conf >= 85 && daddyNormTitle(newTitle) !== daddyNormTitle(r.title)) { patch.title = newTitle; renamed++; }
      const vy = parseInt(verdict.year, 10);
      if (vy >= 1900 && vy <= 2105 && (String(r.year) === "2026" || !String(r.year || "").trim()) && conf >= 70) patch.year = vy;
      const vt = String(verdict.type || "").toLowerCase();
      const eps = Array.isArray(r.episodes) ? r.episodes : [];
      if (conf >= 70 && vt && vt !== String(r.type || "").toLowerCase()) {
        if (vt === "movie" && !eps.length) patch.type = "movie";
        else if (vt === "series") patch.type = "series";
      }
      if (Object.keys(patch).length) {
        try { await adminWrite({ action: "update", table: "movies", match: { id: refIdOf(r) }, payload: patch }); ok++; }
        catch (eUp) { fail++; }
      } else skipped++;
      await new Promise(res => setTimeout(res, 500));
    }
    if (status) status.textContent = "\u2705 AI fact-check done \u2014 " + ok + " rows fixed (" + renamed + " retitled), " + skipped + " confirmed/skipped, " + fail + " failed. Run Fix years & genres to finish metadata.";
    try { logActivity("Library cleanup: Gemini fact-check \u2014 " + ok + " rows fixed."); } catch (eLog) {}
    try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eR) {}
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "AI fact-check failed"); }
  }
}

/* 4) Merge two dubbers: every movie moves to the surviving dubber, then the
   duplicate dubber profile is removed. No titles are lost. */
async function syncDubberMergeSelects() {
  const from = document.getElementById("dubMergeFrom");
  const to = document.getElementById("dubMergeTo");
  if (!from || !to) return;
  const names = (typeof DUBBERS !== "undefined" ? DUBBERS : []).map(d => d.name);
  const curFrom = from.value, curTo = to.value;
  from.innerHTML = names.map(n => '<option value="' + escAdminHtml(n) + '">' + escAdminHtml(toTitleCase(n)) + "</option>").join("");
  to.innerHTML = from.innerHTML;
  if (curFrom && names.includes(curFrom)) from.value = curFrom;
  if (curTo && names.includes(curTo)) to.value = curTo;
}

async function mergeDubbers() {
  const status = document.getElementById("dubMergeStatus");
  const fromSel = document.getElementById("dubMergeFrom");
  const toSel = document.getElementById("dubMergeTo");
  const from = fromSel ? fromSel.value.trim() : "";
  const to = toSel ? toSel.value.trim() : "";
  if (status) status.textContent = "";
  if (!from || !to) { if (status) status.textContent = "Pick both dubbers first."; return; }
  if (dubKey(from) === dubKey(to)) { if (status) status.textContent = "Pick two DIFFERENT dubbers."; return; }
  if (!confirm('Merge "' + from + '" into "' + to + '"?\n\nAll movies tagged "' + from + '" are re-tagged "' + to + '" (no titles are lost), and the duplicate "' + from + '" profile is removed from the roster.')) return;
  try {
    const mine = await adminRead("movies", { select: "id", match: { dubber: from }, limit: 20000 });
    const n = (mine || []).length;
    if (n) await adminWrite({ action: "update", table: "movies", match: { dubber: from }, payload: { dubber: to } });
    /* Remove the duplicate profile from the cloud dubbers table */
    const cloud = (typeof CLOUD_DUBBERS !== "undefined" ? CLOUD_DUBBERS : []).find(d => dubKey(d.name) === dubKey(from) || dubKey(d._baseName || "") === dubKey(from));
    if (cloud && cloud.id) {
      try { await adminWrite({ action: "delete", table: "dubbers", match: { id: cloud.id } }); } catch (eD) {}
    }
    /* And from the local roster */
    if (typeof CUSTOM_DUBBERS !== "undefined") {
      const idx = CUSTOM_DUBBERS.findIndex(d => dubKey(d.name) === dubKey(from));
      if (idx !== -1) {
        CUSTOM_DUBBERS.splice(idx, 1);
        localStorage.setItem("camaflix_custom_dubbers_v1", JSON.stringify(CUSTOM_DUBBERS));
      }
    }
    try { if (typeof loadDubbersFromCloud === "function") await loadDubbersFromCloud(); } catch (eL) {}
    try { if (typeof loadMoviesFromCloud === "function") await loadMoviesFromCloud(); } catch (eL2) {}
    if (status) { status.style.color = "#25D366"; status.textContent = "\u2705 Merged \u2014 " + n + ' titles now belong to "' + to + '".'; }
    try { logActivity('Dubber merge: "' + from + '" merged into "' + to + '" (' + n + " titles)."); } catch (eLog) {}
  } catch (err) {
    if (status) { status.style.color = "#ff6b6b"; status.textContent = "\u26a0\ufe0f " + (err.message || "Merge failed"); }
  }
}

/* Self-init: 07-admin loads after the page goes interactive, so it runs the
   boot calls that used to live at the top of 08-boot. admin.html never loads
   08-boot.js, so the cloud loaders that fill MOVIES/DUBBERS must run here —
   ensureSupabaseJs() only calls them when the supabase-js CDN FAILED, which
   left the portal with 0 movies / 0 interpreters while the server-side DB
   check showed the real numbers. */
try { toggleEpisodeInputs(); } catch (eInit1) {}
try { generateEpisodeInputs(); } catch (eInit2) {}
try {
  if (!window.__portalCloudBooted) {
    window.__portalCloudBooted = true;
    if (typeof loadDubbersFromCloud === "function") loadDubbersFromCloud().then(() => { try { refreshAdminUI(); } catch (eRF0) {} }).catch(() => {});
    if (typeof loadMoviesFromCloud === "function") loadMoviesFromCloud();
  }
} catch (eInit3) {}

/* ===== Supersonic Owner Portal: parallel live metrics + Realtime DB sync =====
   Dashboard metrics load in one Promise.all with slim column selects, and a
   live postgres_changes channel flips the green "Live DB Connected" badge and
   refreshes counts + lists the instant any movie, series or VIP pass changes. */
let _portalLiveChannel = null;
let _portalMetricsTimer = null;
let _portalPollTimer = null;
let _portalLiveTries = 0;
/* Green badge honesty gate: only a Promise.all that actually returned real
   rows flips the badge to "Live"; errors and 0-row results show red. */
let _portalDataVerified = false;

function _portalSbClient() {
  try { if (typeof _supabase !== "undefined" && _supabase && typeof _supabase.channel === "function") return _supabase; } catch (e) {}
  return null;
}

function ensurePortalLiveBar() {
  const portal = document.getElementById("ownerPortal");
  if (!portal || document.getElementById("portalLiveBar")) return;
  const bar = document.createElement("div");
  bar.id = "portalLiveBar";
  bar.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 14px;padding:10px 14px;background:#101014;border:1px solid #232329;border-radius:12px;font-size:12.5px";
  bar.innerHTML = '<span id="portalLiveDot" style="width:9px;height:9px;border-radius:50%;background:#8a8a93;flex-shrink:0"></span>' +
    '<b id="portalLiveText" style="color:#9a9aa3;font-size:12.5px">Connecting to live DB\u2026</b>' +
    '<span id="portalLiveCounts" style="display:flex;flex-wrap:wrap;gap:8px;margin-left:auto;color:#c9c9d1"></span>' +
    '<span id="portalLiveUpdated" style="color:#6f6f78;font-size:11px"></span>';
  portal.insertBefore(bar, portal.firstChild);
}

function _portalSetLive(state, text) {
  const dot = document.getElementById("portalLiveDot");
  const label = document.getElementById("portalLiveText");
  if (!dot || !label) return;
  dot.style.background = state === "live" ? "#25D366" : (state === "off" ? "#ff6b6b" : "#e6b23a");
  dot.style.boxShadow = state === "live" ? "0 0 8px rgba(37,211,102,.8)" : "none";
  label.style.color = state === "live" ? "#25D366" : "#9a9aa3";
  label.textContent = text;
}

function _portalChip(n, label, color) {
  return '<span style="background:#17171c;border:1px solid #26262e;border-radius:999px;padding:3px 11px;font-size:11.5px;color:#c9c9d1"><b style="color:' + (color || "#fff") + '">' + n + "</b> " + escAdminHtml(label) + "</span>";
}

async function loadPortalMetrics() {
  ensurePortalLiveBar();
  const upd = document.getElementById("portalLiveUpdated");
  if (upd) upd.textContent = "Updated " + new Date().toLocaleTimeString();
  /* One small request answers the whole bar: exact counts + latest titles.
     The old 20,000-row paginated read timed out on a cold Supabase and left
     the live bar empty. */
  if (typeof _adminPin !== "function" || !_adminPin()) {
    _portalDataVerified = false;
    _portalSetLive("wait", "Unlock the portal for live counts");
    return;
  }
  let m = null;
  try { m = await adminWrite({ action: "metrics", payload: {} }); } catch (eM) { m = null; }
  const countsEl = document.getElementById("portalLiveCounts");
  const ok = m && typeof m.movies === "number" && typeof m.series === "number" && m.movies >= 0 && m.series >= 0;
  if (!ok) {
    _portalDataVerified = false;
    _portalSetLive("off", "Live counts failed: " + ((m && m.error) ? m.error : "the metrics request did not answer"));
    return;
  }
  const latest = (Array.isArray(m.recent) ? m.recent : []).slice(0, 3).map(r => toTitleCase(r.title || "")).filter(Boolean).join(", ");
  if (countsEl) {
    countsEl.innerHTML = _portalChip(m.movies, "Movies") + _portalChip(m.series, "Series") +
      (typeof m.dubbers === "number" && m.dubbers >= 0 ? _portalChip(m.dubbers, "Abasobanuzi") : "") +
      (typeof m.vip_tokens === "number" && m.vip_tokens >= 0 ? _portalChip(m.vip_tokens, "VIP passes") : "") +
      (latest ? '<span style="font-size:11px;color:#8a8a93;align-self:center">Latest: ' + escAdminHtml(latest) + "</span>" : "");
  }
  if (m.movies <= 0 && m.series <= 0) {
    _portalDataVerified = false;
    _portalSetLive("off", "DB returned 0 rows — check the Supabase movies / series tables");
    return;
  }
  _portalDataVerified = true;
  const fmt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  _portalSetLive("live", "DB Live \u2022 " + fmt(m.movies) + " Movies \u2022 " + fmt(m.series) + " Series");
}

function schedulePortalMetricsRefresh() {
  if (_portalMetricsTimer) clearTimeout(_portalMetricsTimer);
  _portalMetricsTimer = setTimeout(async function () {
    _portalMetricsTimer = null;
    try { await loadPortalMetrics(); } catch (eM) {}
    if (typeof isAdminUnlocked !== "undefined" && isAdminUnlocked) {
      try { refreshAdminUI(); } catch (eR) {}
    }
  }, 1500);
}

function startPortalPolling() {
  if (_portalPollTimer) return;
  _portalPollTimer = setInterval(function () { try { loadPortalMetrics(); } catch (e) {} }, 30000);
}

function stopPortalPolling() {
  if (_portalPollTimer) { clearInterval(_portalPollTimer); _portalPollTimer = null; }
}

function startPortalRealtime() {
  if (_portalLiveChannel) return;
  const client = _portalSbClient();
  if (!client) {
    _portalSetLive("wait", "Live sync unavailable \u2014 polling every 30s");
    startPortalPolling();
    return;
  }
  _portalSetLive("wait", "Connecting to live DB\u2026");
  try {
    _portalLiveChannel = client.channel("owner-portal-live")
      .on("postgres_changes", { event: "*", schema: "public" }, function () { schedulePortalMetricsRefresh(); })
      .subscribe(function (status) {
        if (status === "SUBSCRIBED") {
          /* Channel up is not proof of data: the badge turns green only once
             loadPortalMetrics has actually rendered real rows. */
          if (_portalDataVerified) { _portalSetLive("live", "Live DB Connected"); stopPortalPolling(); }
          else { _portalSetLive("wait", "Realtime channel up \u2014 waiting for first data\u2026"); startPortalPolling(); }
        }
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          _portalSetLive("wait", "Live sync unavailable \u2014 polling every 30s");
          startPortalPolling();
        }
      });
  } catch (e) {
    _portalSetLive("wait", "Live sync unavailable \u2014 polling every 30s");
    startPortalPolling();
  }
}

function startPortalLive() {
  ensurePortalLiveBar();
  try { loadPortalMetrics(); } catch (e) {}
  try { startPortalRealtime(); } catch (e2) {}
}

/* Self-init: /admin.html boots us from its DOMContentLoaded handler (after
   ensureOwnerPortal injects the markup); on the in-site portal page we retry
   until the portal root exists. */
/* Passkey cross-device sync: pull the Supabase state immediately on boot so a
   phone opening /admin.html sees the lock enabled on the PC, then detect the
   platform authenticator for the fingerprint / face lock widget. */
try { bioDetectPlatform(); } catch (eBioBoot1) {}
try { bioSyncFromServer(); } catch (eBioBoot2) {}
if (typeof startPortalLive === "function") {}
(function _portalLiveBoot() {
  const go = function () {
    if (!document.getElementById("ownerPortal")) {
      if (_portalLiveTries++ < 25) setTimeout(go, 200);
      return;
    }
    try { startPortalLive(); } catch (e) {}
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go);
  else go();
})();

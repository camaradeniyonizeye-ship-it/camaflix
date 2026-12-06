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
        <input type="url" id="manual-index-url" placeholder="Paste full movie or interpreter URL..." style="flex:1;min-width:220px;padding:10px;border-radius:8px;border:1px solid #333;background:#0a0a0a;color:#fff">
        <button type="button" id="manual-index-btn" class="watch" style="width:auto;min-height:42px" onclick="runManualIndex()">Index Now</button>
      </div>
      <div id="manual-index-status" style="font-size:12px;margin-top:6px;color:#888"></div>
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
            <b style="color:#ffcc00;font-size:13px">${icon("globe", 14)} Oshakur Films import</b>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px">
              <button type="button" id="oshakurScanBtn" class="ghost" onclick="oshakurScan()" title="Scan Oshakur Films’ full catalog (2,700+ titles) against your library" style="padding:7px 14px;font-size:12.5px">${icon("globe", 13)} Scan Oshakur Films</button>
              <button type="button" id="oshakurImportAllBtn" class="ghost" onclick="oshakurImportAll()" style="display:none;padding:7px 14px;font-size:12.5px">${icon("download", 13)} Import all missing</button>
              <span id="oshakurStatus" style="color:#25D366;font-size:12px"></span>
            </div>
            <div id="oshakurBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
          </div>
          <div style="margin-top:10px;border-top:1px dashed #333;padding-top:10px">
            <b style="color:#ffcc00;font-size:13px">${icon("bug", 14)} Agasobanuye Now import</b>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px">
              <button type="button" id="agasnowScanBtn" class="ghost" onclick="agasnowScan()" title="Scan Agasobanuye Now’s full catalog (2,973 movies + 713 series) against your library" style="padding:7px 14px;font-size:12.5px">${icon("bug", 13)} Scan Agasobanuye Now</button>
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
              <button type="button" id="kinyafilmsImportAllBtn" class="ghost" onclick="newSrcImportAll('kinyafilms')" style="display:none;padding:7px 14px;font-size:12.5px">${icon("download", 13)} Import all missing</button>
              <span id="kinyafilmsStatus" style="color:#25D366;font-size:12px"></span>
            </div>
            <div id="kinyafilmsBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px">
              <button type="button" id="agasliveScanBtn" class="ghost" onclick="newSrcScan('agaslive')" title="Scan Agasobanuye Live's WordPress catalog (1,400+ posts)" style="padding:7px 14px;font-size:12.5px">${icon("tv", 13)} Scan Agasobanuye Live</button>
              <button type="button" id="agasliveImportAllBtn" class="ghost" onclick="newSrcImportAll('agaslive')" style="display:none;padding:7px 14px;font-size:12.5px">${icon("download", 13)} Import all missing</button>
              <span id="agasliveStatus" style="color:#25D366;font-size:12px"></span>
            </div>
            <div id="agasliveBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px">
              <button type="button" id="agasfilmsScanBtn" class="ghost" onclick="newSrcScan('agasfilms')" title="Scan Agasobanuye Films' catalog (2,100+ watch pages)" style="padding:7px 14px;font-size:12.5px">${icon("play", 13)} Scan Agasobanuye Films</button>
              <button type="button" id="agasfilmsImportAllBtn" class="ghost" onclick="newSrcImportAll('agasfilms')" style="display:none;padding:7px 14px;font-size:12.5px">${icon("download", 13)} Import all missing</button>
              <span id="agasfilmsStatus" style="color:#25D366;font-size:12px"></span>
            </div>
            <div id="agasfilmsBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
            <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:8px">
              <button type="button" id="ncdtvScanBtn" class="ghost" onclick="newSrcScan('ncdtv')" title="Scan NCD TV's catalog (890+ titles)" style="padding:7px 14px;font-size:12.5px">${icon("zap", 13)} Scan NCD TV</button>
              <button type="button" id="ncdtvImportAllBtn" class="ghost" onclick="newSrcImportAll('ncdtv')" style="display:none;padding:7px 14px;font-size:12.5px">${icon("download", 13)} Import all missing</button>
              <span id="ncdtvStatus" style="color:#25D366;font-size:12px"></span>
            </div>
            <div id="ncdtvBox" style="margin-top:10px;max-height:340px;overflow-y:auto;display:none"></div>
          </div>
        </div>
        <div style="margin-top:14px;border-top:1px dashed #333;padding-top:12px">
          <b style="color:#ffcc00;font-size:13px">${icon("sparkles", 14)} Library Cleanup</b>
          <p style="color:#999;font-size:12px;margin:6px 0 10px">Run in this order: <b>1)</b> Clean titles → <b>2)</b> Fix types (TMDB) → <b>3)</b> Merge standalone episodes → <b>4)</b> Fix years &amp; genres (TMDB, ~6-10 min for the first run) → <b>5)</b> Refresh All Posters → <b>6)</b> Delete exact duplicates. Safe to re-run any time — already-fixed rows are skipped.</p>
          <div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center">
            <button type="button" class="ghost" onclick="libraryCleanTitles()" style="padding:7px 14px;font-size:12.5px">${icon("sparkles", 13)} Clean titles (strip dubber names)</button>
            <button type="button" class="ghost" onclick="libraryFixTypes()" style="padding:7px 14px;font-size:12.5px">${icon("dna", 13)} Fix types (TMDB live check)</button>
            <button type="button" class="ghost" onclick="libraryAiCheck()" style="padding:7px 14px;font-size:12.5px">${icon("globe", 13)} AI fact-check (Gemini)</button>
            <button type="button" class="ghost" onclick="libraryMergeEpisodes()" style="padding:7px 14px;font-size:12.5px">${icon("play", 13)} Merge standalone episodes</button>
            <button type="button" class="ghost" onclick="libraryFixMeta()" style="padding:7px 14px;font-size:12.5px">${icon("dna", 13)} Fix years &amp; genres (TMDB)</button>
            <button type="button" class="ghost" onclick="libraryDeleteDupes()" style="padding:7px 14px;font-size:12.5px">${icon("trash", 13)} Delete exact duplicates</button>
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
      <input id="adminMoviesSearch" placeholder="Search a movie to update — title, interpreter, year, country, genre..." oninput="renderAdminMoviesList()" style="width:100%;box-sizing:border-box;background:#0a0a0a;border:1px solid #333;color:#fff;padding:10px 14px;border-radius:10px;font-size:13px;outline:none;margin-bottom:10px">
      <div id="adminMovieFilters" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
        <select id="adminFilterType" onchange="renderAdminMoviesList()" style="background:#0a0a0a;border:1px solid #333;color:#fff;padding:9px 10px;border-radius:10px;font-size:12.5px;outline:none;flex:1;min-width:110px">
          <option value="">Type: All</option>
          <option value="movie">Movies</option>
          <option value="series">Series</option>
        </select>
        <select id="adminFilterDubber" onchange="renderAdminMoviesList()" style="background:#0a0a0a;border:1px solid #333;color:#fff;padding:9px 10px;border-radius:10px;font-size:12.5px;outline:none;flex:1;min-width:140px">
          <option value="">Interpreter: All</option>
        </select>
        <select id="adminFilterGenre" onchange="renderAdminMoviesList()" style="background:#0a0a0a;border:1px solid #333;color:#fff;padding:9px 10px;border-radius:10px;font-size:12.5px;outline:none;flex:1;min-width:120px">
          <option value="">Genre: All</option>
        </select>
        <select id="adminFilterStatus" onchange="renderAdminMoviesList()" style="background:#0a0a0a;border:1px solid #333;color:#fff;padding:9px 10px;border-radius:10px;font-size:12.5px;outline:none;flex:1;min-width:130px">
          <option value="">Status: All</option>
          <option value="available">Available</option>
          <option value="soon">Coming Soon</option>
          <option value="parts">Has Parts (A/B)</option>
        </select>
        <select id="adminSort" onchange="renderAdminMoviesList()" style="background:#0a0a0a;border:1px solid #333;color:#fff;padding:9px 10px;border-radius:10px;font-size:12.5px;outline:none;flex:1;min-width:120px">
          <option value="new">Sort: Newest</option>
          <option value="old">Sort: Oldest</option>
          <option value="az">Sort: A → Z</option>
        </select>
        <button onclick="resetAdminMovieFilters()" style="background:#1a1a1a;border:1px solid #333;color:#ccc;padding:9px 14px;border-radius:10px;font-size:12.5px;cursor:pointer">${icon("x", 12)} Clear</button>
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
          <select id="vipTokenPlan" style="background:#0c0c0c;border:1px solid #333;color:#fff;padding:10px;border-radius:8px;min-height:42px">
            <option value="1">Daily Pass — 500 RWF (1 Day)</option>
            <option value="7">Weekly Pass — 1,500 RWF (7 Days)</option>
            <option value="30" selected>Monthly Pass — 2,000 RWF (30 Days)</option>
            <option value="365">Annual Pass — 10,000 RWF (1 Year)</option>
          </select>
          <input id="vipTokenCustomer" placeholder="Customer name / phone (optional)" style="flex:1;min-width:180px;background:#0c0c0c;border:1px solid #333;color:#fff;padding:10px;border-radius:8px;min-height:42px">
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
        <input id="cmDashSearch" placeholder="Search comment, name or movie..." onkeydown="if(event.key==='Enter'){event.preventDefault();renderCommentsDashboard();}" style="flex:1;min-width:220px;background:#0a0a0a;border:1px solid #333;color:#fff;padding:10px 14px;border-radius:10px;font-size:13px;outline:none">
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

const SPA_ROUTES = { home: "/", movies: "/movies", series: "/series", dubbers: "/abasobanuzi", about: "/about", privacy: "/privacy", terms: "/terms", vip: "/vip", vipDash: "/vip#dashboard", tournament: "/vip#tournament", favorites: "/favorites" };
function show(id, push = true) {
  if (id === "ownerPortal") ensureOwnerPortal();
  if (!document.getElementById(id)) { window.location.href = SPA_ROUTES[id] || ("/#" + id); return; }
  const prevId = activePageId();
  const CATALOG_PAGES = ["movies", "series", "genrePage"];
  if (CATALOG_PAGES.includes(prevId) && !CATALOG_PAGES.includes(id) && id !== "watch") {
    currentGenrePageName = "";
    suspendedGenre = null;
    try { clearAllFilters(); } catch (e) {}
  }
  document.querySelectorAll(".page").forEach(p => p.classList.remove("active"));
  const target = document.getElementById(id) || document.getElementById("home");
  target.classList.add("active");
  
  document.querySelectorAll("nav a, .mobile-bottom-nav a").forEach(a => a.classList.remove("active"));
  const n = document.getElementById("nav-" + id);
  const mn = document.getElementById("mnav-" + id);
  if (n) n.classList.add("active");
  if (mn) mn.classList.add("active");
  
  if (id !== "watch") {
    const iframe = document.getElementById("drivePlayer");
    if (iframe) iframe.src = "";
    stopDirectVideo();
  }
  if (id === "ownerPortal") refreshAdminUI();
  if (id === "tournament") updateTournamentGate();
  if (id === "vipDash") loadVipDashboard();
  if (id === "movies") { mountCatalog("moviesCatalogMount", "movies"); renderMovies(); }
  if (id === "series") { mountCatalog("seriesCatalogMount", "series"); renderMovies(); }
  if (id === "genrePage") mountCatalog("genreCatalogMount", "genre");
  if (id === "favorites") renderFavorites();
  if (id !== "watch" && currentMovie) {
    currentMovie = null;
    document.title = DEFAULT_TITLE;
  }
  window.scrollTo({top: 0, behavior: "smooth"});
  if (push === false) return;
  try {
    if (id === "dubberProfile") { updateDubberUrl(); return; }
    if (id === "genrePage") { updateGenreUrl(); return; }
    if (document.getElementById(id)) {
      const h = "/#" + id;
      if (window.location.pathname + window.location.hash !== h) history.pushState(null, "", h);
    }
    if (id !== "watch") {
      document.title = PAGE_TITLES[id] || document.title;
      if (id === "movies") syncMoviesUrl();
    }
  } catch (e) {}
}

let heroIndex = 0;
let heroTimer = null;
let heroHoverPause = false;
const HERO_AUTOPLAY_MS = 6000;
function heroTagText(m) {
  const parts = getMovieParts(m);
  if (String(m.type) === "series") return "FEATURED VIP SERIES \u2022 KINYARWANDA";
  if (parts) return parts.list.length === 2 ? "FEATURED VIP PREMIERE \u2022 PART A & B" : `FEATURED VIP PREMIERE \u2022 ${parts.list.length} PARTS`;
  return "FEATURED VIP PREMIERE";
}
function heroSlideEls() {
  const w = document.getElementById("heroSlides");
  return w ? Array.prototype.slice.call(w.querySelectorAll(".hero-slide")) : [];
}
function heroImagesReady(slide) {
  const img = slide.querySelector(".hero-poster");
  const bg = slide.querySelector(".hero-bg");
  return !!(img && img.complete && img.naturalWidth > 0 && bg && bg.complete && bg.naturalWidth > 0);
}
/* While a slide's poster is still downloading, show a dark shimmer placeholder
   in the poster area instead of leaving another movie's poster visible. */
function armHeroLoadGate(slide) {
  const img = slide.querySelector(".hero-poster");
  const bg = slide.querySelector(".hero-bg");
  if (!img) return;
  if (heroImagesReady(slide)) { slide.classList.remove("is-loading"); return; }
  slide.classList.add("is-loading");
  if (slide.dataset.gateArmed) return;
  slide.dataset.gateArmed = "1";
  const done = () => { if (heroImagesReady(slide)) slide.classList.remove("is-loading"); };
  [img, bg].forEach(el => {
    if (!el || el.complete) return;
    el.addEventListener("load", done, { once: true });
    el.addEventListener("error", done, { once: true });
  });
}
function heroSyncDots() {
  document.querySelectorAll("#heroDots .hero-dot").forEach((d, k) => d.classList.toggle("active", k === heroIndex));
}
function heroShow(i) {
  const slides = heroSlideEls();
  if (!slides.length) return;
  heroIndex = ((i % slides.length) + slides.length) % slides.length;
  slides.forEach((s, k) => s.classList.toggle("active", k === heroIndex));
  armHeroLoadGate(slides[heroIndex]);
  heroSyncDots();
}
function heroNav(dir) { heroGoTo(heroIndex + dir); }
function heroGoTo(i) { heroShow(i); heroStartTimer(); }
function heroStopTimer() { if (heroTimer) { clearInterval(heroTimer); heroTimer = null; } }
function heroStartTimer() {
  heroStopTimer();
  if (heroHoverPause || document.hidden || heroSlideEls().length < 2) return;
  heroTimer = setInterval(() => {
    const slides = heroSlideEls();
    if (slides.length < 2) return;
    const next = (heroIndex + 1) % slides.length;
    /* auto-advance only into a fully loaded slide; otherwise wait for the next tick */
    if (heroImagesReady(slides[next])) heroShow(next);
  }, HERO_AUTOPLAY_MS);
}
function heroSlideHtml(m, i) {
  const first = i === 0;
  const cleanDesc = (m.desc || "").replace(/\r?\n/g, " ");
  const meta = [m.year, m.country, m.genre || (Array.isArray(m.genres) ? m.genres.join(", ") : "")].map(x => String(x || "").trim()).filter(Boolean).join(" \u2022 ");
  const hasTrailer = !!(m.trailer || m.trailerUrl || "").trim();
  const eager = first ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
  const safeTitle = (m.title || "").replace(/'/g, "\\'");
  return `<div class="hero-slide${first ? " active" : ""}">
    <img class="hero-bg" src="${posterUrl(m.img, 800)}" alt="" ${eager} decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.style.opacity='0'">
    <div class="hero-inner">
      <div class="hero-content">
        <small class="hero-tag">— ${icon("gem", 13)} ${heroTagText(m)}</small>
        <h1 class="hero-title">${escapeHtml(toTitleCase(m.title))}</h1>
        <div class="hero-meta"><span class="hero-genre-meta">${escapeHtml(meta)}</span></div>
        <p class="hero-desc">${renderDubberBadge(m.dubber, true)} ${escapeHtml(cleanDesc)}</p>
        <div class="btn-row">
          <button class="watch" type="button">▶ Watch Now</button>
          <button class="trailer-btn" type="button"${hasTrailer ? "" : ' style="display:none"'}>▶ Trailer</button>
          <a class="ghost" data-hero-dl href="#" target="_blank">${icon("download", 13)} Download</a>
          <a class="vip" href="/vip">${icon("gem", 14)} Buy VIP</a>
        </div>
      </div>
      <span class="hero-poster-wrap">
        <span class="hero-poster-skel skeleton"></span>
        <img class="hero-poster" src="${posterUrl(m.img, 600)}" alt="${escapeHtml(m.title)}" ${eager} decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')">
      </span>
    </div>
  </div>`;
}
function heroBindControls() {
  const hero = document.getElementById("heroBanner");
  if (!hero || hero.dataset.heroBound) return;
  hero.dataset.heroBound = "1";
  hero.addEventListener("mouseenter", () => { heroHoverPause = true; heroStopTimer(); });
  hero.addEventListener("mouseleave", () => { heroHoverPause = false; heroStartTimer(); });
  document.addEventListener("visibilitychange", () => { if (document.hidden) heroStopTimer(); else heroStartTimer(); });
  let tx = 0, ty = 0, tt = 0;
  hero.addEventListener("touchstart", (e) => { const t = e.changedTouches && e.changedTouches[0]; if (!t) return; tx = t.clientX; ty = t.clientY; tt = Date.now(); }, { passive: true });
  hero.addEventListener("touchend", (e) => {
    const t = e.changedTouches && e.changedTouches[0]; if (!t) return;
    const dx = t.clientX - tx, dy = t.clientY - ty;
    if (Date.now() - tt < 900 && Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.4) heroGoTo(heroIndex + (dx < 0 ? 1 : -1));
  }, { passive: true });
}
function initHeroSlideshow() {
  const wrap = document.getElementById("heroSlides");
  if (!wrap) return;
  if (!MOVIES.length) {
    heroStopTimer();
    wrap.innerHTML = `<div class="hero-slide active"><div class="hero-inner"><div class="hero-content"><small class="hero-tag">— ${icon("gem", 13)} FEATURED VIP PREMIERE</small><h1 class="hero-title">Camaflix Films</h1><p class="hero-desc">New movies drop every day \u2014 reconnect or check back in a moment.</p></div></div></div>`;
    const dots0 = document.getElementById("heroDots");
    if (dots0) dots0.innerHTML = "";
    return;
  }
  const heroMovies = MOVIES.slice(0, 5);
  const sig = heroMovies.map(m => (m.id || m.title) + ":" + (m.img || "")).join("|");
  /* Slides are self-contained, so an unchanged featured list never rebuilds —
     the visitor keeps reading the slide they are on and the timer never stacks. */
  if (wrap.dataset.sig === sig) return;
  wrap.dataset.sig = sig;
  heroStopTimer();
  /* Preload every hero poster + backdrop in memory the moment slides are built */
  heroMovies.forEach(m => { preloadPoster(m.img, 800); preloadPoster(m.img, 600); });
  wrap.innerHTML = heroMovies.map((m, i) => heroSlideHtml(m, i)).join("");
  heroMovies.forEach((m, i) => {
    const slide = wrap.children[i];
    const watchBtn = slide.querySelector(".btn-row .watch");
    if (watchBtn) watchBtn.onclick = function () { try { pressCardExit(watchPathFor(m)); } catch (eHero0) { openMovie(m.title, true); } };
    const trailerBtn = slide.querySelector(".btn-row .trailer-btn");
    if (trailerBtn) trailerBtn.onclick = () => openHeroTrailer(m.title);
    const poster = slide.querySelector(".hero-poster");
    if (poster) poster.onclick = () => openMovie(m.title, true);
    const dlBtn = slide.querySelector("[data-hero-dl]");
    if (dlBtn) {
      const parts = getMovieParts(m);
      const heroPart = parts ? parts.partA : null;
      const heroDlBase = heroPart
        ? (heroPart.downloadUrl || parseUniversalLink(heroPart.dl || partWatchableUrl(heroPart)).downloadUrl || "")
        : (m.downloadUrl || parseUniversalLink(watchSrcFor(m) || parseUniversalLink((m.episodes && m.episodes[0] && (m.episodes[0].dl || m.episodes[0].url)) || "").watchUrl || "").downloadUrl || "");
      const heroDlRaw = m.downloadOverride || heroDlBase;
      markDl(dlBtn, heroDlRaw || "#", `${m.title}-Camaflix.mp4`);
      dlBtn.style.display = heroDlRaw ? "" : "none";
    }
    armHeroLoadGate(slide);
  });
  const dots = document.getElementById("heroDots");
  if (dots) dots.innerHTML = heroMovies.length > 1 ? heroMovies.map((_, i) => `<button class="hero-dot${i === 0 ? " active" : ""}" type="button" aria-label="Slide ${i + 1}" onclick="heroGoTo(${i})"></button>`).join("") : "";
  heroIndex = 0;
  heroShow(0);
  heroBindControls();
  heroStartTimer();
}
function playTrailerHere() {
  if (!currentMovie) return;
  const t = (currentMovie.trailer || currentMovie.trailerUrl || "").trim();
  if (!t) { alert(`No trailer added yet for "${currentMovie.title}". Ask Camarade on WhatsApp for the trailer link.`); return; }
  setPlayerSrc(t);
}

function openHeroTrailer(title) {
  const m = MOVIES.find(x => x.title === title);
  if (!m) return;
  const t = (m.trailer || m.trailerUrl || "").trim();
  openMovie(title, false);
  if (t) {
    const tag = document.getElementById("soonTrailerTag");
    if (tag) tag.style.display = "inline-block";
    setPlayerSrc(t);
  } else {
    alert(`No trailer added yet for "${m.title}". Ask Camarade on WhatsApp for the trailer link.`);
  }
}
let currentMovie = null;
let activeServer = 1;
let activePart = "A";

async function openMovie(title, autoPlay = false, opts = null) {
  const m = MOVIES.find(x => x.title === title) || MOVIES[0];
  if (!m) return;
  currentMovie = m;
  activeServer = 1;
  activePart = "A";
  /* Episodes no longer ride inside the big catalog download (5G-fast boot).
     A watch page hydrates just the row it needs - one indexed query - before
     rendering, so the episode sidebar, /watch/.../ep-N deep links and part
     tabs behave exactly as before. */
  if (!Array.isArray(m.episodes) && !m.__epTried && _supabase && m.id) {
    m.__epTried = true;
    try {
      const hy = await Promise.race([
        _supabase.from("movies").select("id,episodes").eq("id", m.id).single(),
        new Promise(r => setTimeout(() => r({ data: null }), 4000))
      ]);
      if (hy && hy.data && Array.isArray(hy.data.episodes) && hy.data.episodes.length) m.episodes = hy.data.episodes;
    } catch (eHy) {}
  }
  try {
    const path = window.location.pathname || "";
    if (!path.startsWith("/watch/")) {
      const wUrl = (opts && opts.epNum > 1) ? watchEpPathFor(m, opts.epNum) : watchPathFor(m);
      if (wUrl && path !== wUrl) { window.location.href = wUrl; return; }
    }
    setWatchTitle(m, "");
  } catch (e) {}
  
  const parts = getMovieParts(m);
  document.getElementById("wTitle").innerText = parts ? `${toTitleCase(m.title)} (Part A)` : `${toTitleCase(m.title)}`;
  document.getElementById("wTitle2").innerText = toTitleCase(m.title);
  
  document.getElementById("wDubberPill").innerHTML = renderDubberBadge(m.dubber, true);
  
  const dr = displayRating(m);
  /* Meta tag pattern: YEAR • COUNTRY • GENRE (+ rating) — empty segments skipped, dots rebuilt; dubber pill preserved */
  const metaSub = document.getElementById("watchMetaSub");
  if (metaSub) {
    const pill = document.getElementById("wDubberPill");
    const mCountry = String(m.country || "").trim();
    const mGenre = String(m.genre || (Array.isArray(m.genres) ? m.genres.join(", ") : "")).trim();
    const segs = ['<span id="wYear">' + escapeHtml(String(m.year || "").trim() || "New") + "</span>"];
    if (mCountry) segs.push('<span id="wCountryBadge">' + escapeHtml(mCountry) + "</span>");
    if (mGenre) segs.push("<span>" + escapeHtml(mGenre) + "</span>");
    segs.push('<span id="wRating">' + icon("star", 12) + ' New</span>');
    metaSub.innerHTML = (pill ? pill.outerHTML + '<span>•</span>' : "") + segs.join('<span>•</span>');
  } else {
    document.getElementById("wYear").innerText = m.year;
    document.getElementById("wCountryBadge").innerText = m.country || "";
  }
  document.getElementById("wRating").innerText = `${dr.avg}${dr.count ? ` (${dr.count})` : ""}`;
  document.getElementById("wDesc").innerText = m.desc;
  renderRelated();

  const hasSeasonEps = m.type === "series" && Array.isArray(m.episodes) && m.episodes.length > 0;
  const soon = !!(m.comingSoon || m.coming_soon) || (!watchSrcFor(m) && !parts && !hasSeasonEps);
  document.getElementById("comingSoonBox").style.display = soon ? "flex" : "none";
  document.getElementById("wDownloadBtn").style.display = "none";
  const trailerLink0 = (m.trailer || m.trailerUrl || "").trim();
  const wTB = document.getElementById("wTrailerBtn");
  if (wTB) wTB.style.display = (!soon && trailerLink0) ? "" : "none";
  document.getElementById("wSoonBtn").style.display = soon ? "inline-flex" : "none";
  document.getElementById("serverBar").style.display = soon ? "none" : "";
  const soonPoster = document.getElementById("soonPoster");
  if (soonPoster) {
    if (soon) { soonPoster.src = posterUrl(m.img, 800); soonPoster.style.display = "block"; }
    else { soonPoster.removeAttribute("src"); soonPoster.style.display = "none"; }
  }

  m.views = (m.views || 0) + 1;
  if (_supabase) {
    Promise.resolve(_supabase.rpc('record_view', { p_id: m.id || null, p_title: m.title })).catch(() => {});
  }
  loadLikeState(m.title);
  renderRateWidget();

  const partBar = document.getElementById("moviePartBar");
  if (soon) {
    partBar.style.display = "none";
  } else if (parts) {
    partBar.style.display = "flex";
    const badge = document.getElementById("partBarBadge");
    if (badge) badge.innerText = `${parts.list.length} PARTS`;
    renderPartTabs(parts.list);
  } else {
    partBar.style.display = "none";
  }
  
  const sidebar = document.getElementById("episodesSidebar");
  if (m.type === "series" && m.episodes && m.episodes.length > 0 && !parts && !soon) {
    sidebar.style.display = "block";
    document.getElementById("epCountBadge").innerText = m.episodes.length + (m.episodes.length === 1 ? " Ep" : " Eps");
    currentEpIndex = 0;
    document.getElementById("episodesList").innerHTML = m.episodes.map(epRowHtml).join("");
    const epAddBtn = document.getElementById("epAddBtn");
    if (epAddBtn) epAddBtn.style.display = isAdminUnlocked ? "inline-block" : "none";
    playEpisode(0, document.querySelector(".ep-item"));
  } else {
    sidebar.style.display = "none";
    switchServer(1);
  }
  
  if (soon) {
    const trailerLink = (m.trailer || m.trailerUrl || "").trim();
    const soonTag = document.getElementById("soonTrailerTag");
    const player = document.getElementById("drivePlayer");
    if (trailerLink) {
      document.getElementById("comingSoonBox").style.display = "none";
      if (soonTag) soonTag.style.display = "inline-block";
      if (soonPoster) { soonPoster.removeAttribute("src"); soonPoster.style.display = "none"; }
      if (player) setPlayerSrc(trailerLink);
    } else {
      if (soonTag) soonTag.style.display = "none";
      if (player) player.removeAttribute("src");
    }
  } else {
    const soonTag0 = document.getElementById("soonTrailerTag");
    if (soonTag0) soonTag0.style.display = "none";
  }

  document.getElementById("relatedGrid").innerHTML = MOVIES.filter(x => x.title !== m.title).slice(0, 12).map(card).join("");
  renderMovieComments();
  show("watch", false);
  if (opts && opts.epNum && m.type === "series" && Array.isArray(m.episodes) && m.episodes.length) {
    const eIdx = m.episodes.findIndex(e => (e.num || 0) === opts.epNum);
    const ePos = eIdx >= 0 ? eIdx : (opts.epNum - 1 >= 0 && opts.epNum - 1 < m.episodes.length ? opts.epNum - 1 : -1);
    if (ePos > 0) playEpisode(ePos, document.querySelectorAll(".ep-item")[ePos]);
  }
  awardReferral();
}

function renderPartTabs(list) {
  const wrap = document.getElementById("partTabs");
  if (!wrap) return;
  wrap.innerHTML = (list || []).map((_, i) => {
    const L = partLetter(i);
    return `<button class="part-tab${i === 0 ? " active" : ""}" id="partBtn_${i}" onclick="switchMoviePart('${L}')">Part ${L}</button>`;
  }).join("");
}
function switchMoviePart(part) {
  if (!currentMovie) return;
  const parts = getMovieParts(currentMovie);
  if (!parts) return;
  activePart = part;
  const pIdx = Math.max(partIndex(part), 0);
  (parts.list || []).forEach((_, i) => {
    const btn = document.getElementById("partBtn_" + i);
    if (btn) btn.classList.toggle("active", i === pIdx);
  });
  document.getElementById("wTitle").innerText = `${toTitleCase(currentMovie.title)} (Part ${part})`;
  try { history.replaceState(null, "", watchPathFor(currentMovie, 0)); } catch (e) {}
  setWatchTitle(currentMovie, " (Part " + part + ")");
  switchServer(activeServer);
}

let currentEpIndex = 0;
function playEpisode(index, el) {
  if (!currentMovie || (currentMovie.comingSoon || currentMovie.coming_soon)) return;
  if (!currentMovie.episodes || !currentMovie.episodes[index]) return;
  currentEpIndex = index;
  const ep = currentMovie.episodes[index];
  document.querySelectorAll(".ep-item").forEach(item => item.classList.remove("active"));
  if (el) el.classList.add("active");
  const iframe = document.getElementById("drivePlayer");
  let src = (activeServer === 2 && currentMovie.telegramUrl && !ep.url) ? currentMovie.telegramUrl : ep.url;
  if (!src) src = parseUniversalLink(ep.dl || ep.downloadUrl || "").watchUrl || "";
  if (activeServer === "vip") {
    const vips = getVipUrls(currentMovie);
    if (vips.length) src = vips[Math.min(index, vips.length - 1)];
  }
  const wdlBtn = document.getElementById("wDownloadBtn");
  if (wdlBtn) {
    const dlSrc = epDlRaw(ep);
    const epLabel = ep.title || `Episode ${index + 1}`;
    markDl(wdlBtn, dlSrc, `${currentMovie.title}-${epLabel}-Camaflix.mp4`);
    wdlBtn.style.display = (dlSrc && dlSrc !== "#") ? "" : "none";
    wdlBtn.innerText = `Download ${epLabel} (Camaflix films)`;
  }
  if (src) { hideNoWatchPlaceholder(); if (activeServer === "vip" && String(src).indexOf("/api/watch?vip=1") !== -1) playVipSrc(src); else setPlayerSrc(src); }
  else {
    const tf = trailerFallbackUrl(currentMovie);
    if (tf) { hideNoWatchPlaceholder(); setPlayerSrc(tf); }
    else { showNoWatchPlaceholder(`Episode ${ep.num || index + 1} watch link not added yet — Download it below.`); }
  }
  try { history.replaceState(null, "", watchPathFor(currentMovie, ep.num || index + 1)); } catch (e) {}
  setWatchTitle(currentMovie, " Episode " + (ep.num || index + 1));
}


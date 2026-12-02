// --- SUPABASE CONFIGURATION WITH RESILIENT FALLBACK ---
const SUPABASE_URL = "https://tawnugozqkjukpchjehd.supabase.co";
const SUPABASE_KEY = "sb_publishable_yVYvE080G-suCy5cmjFPkw_iWxaKrGD";

let _supabase = null;
try {
  if (typeof supabase !== "undefined") {
    _supabase = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  }
} catch (e) {
  console.warn("Supabase init failed, using default catalog.");
}

const ADMIN_PIN = "cama2026";
let MOVIES = [];
let COMMENTS = JSON.parse(localStorage.getItem("camaflix_comments_v17")) || [];
let CLOUD_COMMENTS = [];
let CLOUD_RATINGS = [];
let LIKE_COUNTS = {};
let LIKED_SET = new Set();

function deviceId() {
  let d = localStorage.getItem("camaflix_device_id");
  if (!d) {
    d = "dev_" + Date.now() + "_" + Math.random().toString(36).slice(2, 10);
    localStorage.setItem("camaflix_device_id", d);
  }
  return d;
}

function displayRating(m) {
  const list = CLOUD_RATINGS.filter(r => r.movie === (m.title || ""));
  if (!list.length) return { avg: Math.round((m.rating || 8.9) * 10) / 10, count: 0 };
  const avg = list.reduce((s, r) => s + (r.value || 0), 0) / list.length;
  return { avg: Math.round(avg * 10) / 10, count: list.length };
}
let VIP_SUBSCRIBERS = JSON.parse(localStorage.getItem("camaflix_vip_subs_v4")) || [
  {id: 1, name: "Jean Bosco (0781234567)", pass: "👑 Weekly Pass (1,500 RWF)", amount: "1,500 RWF", expires: "2026-11-21"},
  {id: 2, name: "Aline Uwase (0798765432)", pass: "👑 Monthly Pass (2,000 RWF)", amount: "2,000 RWF", expires: "2026-12-14"}
];
let GRANTS = JSON.parse(localStorage.getItem("camaflix_grants_v4")) || [
  {id: 1, user: "Camarade (Owner)", role: "Full Admin Publisher", date: "2026-02-01", status: "Active"}
];
let TOKENS = JSON.parse(localStorage.getItem("camaflix_tokens_v1")) || [];
const TOKEN_PLANS = { 1: {label: "Daily Pass", amount: "500 RWF"}, 7: {label: "Weekly Pass", amount: "1,500 RWF"}, 30: {label: "Monthly Pass", amount: "2,000 RWF"}, 365: {label: "Annual Pass", amount: "10,000 RWF"} };
/* Owner secret for vip_tokens. Supabase RLS only lets updates that carry this
   key move a token's device binding or approved-device list — so a customer on
   another device can NEVER rebind a token or add themselves, even with the
   REST API. Only Owner Portal actions (generate / approve / reset) send it. */
const VIP_OWNER_KEY = "CAMA-OWNER-v1-7Kx92mQz";
let ADS = JSON.parse(localStorage.getItem("camaflix_ads_v1")) || [];
let editingAdId = null;
let ADMIN_LOGS = [{text: "System initialized with Edit/Download, Universal Links, & Updatable Interpreters.", date: new Date().toLocaleString()}];

const DEFAULT_DUBBERS = [
  {name: "Rocky Kimomo", rank: 1, bio: "Rwanda's celebrated movie interpreter.", img: "https://lh3.googleusercontent.com/d/1FaE8qdxkbUSJi7-1v6PQi3JT8diYbE5N=s800", isDefault: true},
  {name: "Junior Giti", rank: 2, bio: "Legendary voice interpreter.", img: "https://lh3.googleusercontent.com/d/1VeWnvHWG8fjwPeRv91hrRRKVCIYmfQkU=s800", isDefault: true},
  {name: "Sankara", rank: 3, bio: "Premier interpreter since 2012.", img: "https://lh3.googleusercontent.com/d/1dekvBZdEcAkJqJ6wKZ4J2KXBtw3kYnjk=s800", isDefault: true},
  {name: "Gaheza", rank: 4, bio: "Renowned voice interpreter.", img: "https://lh3.googleusercontent.com/d/1-wQQmWdqUqxyqiBEIfeRvh3SG4xl1e28=s800", isDefault: true},
  {name: "Savimbi", rank: 5, bio: "Iconic comedy and drama interpreter.", img: "https://lh3.googleusercontent.com/d/1AoBXF7MOGM7FjAx8N-AInzFGfDNJsIxL=s800", isDefault: true}
];

let CUSTOM_DUBBERS = JSON.parse(localStorage.getItem("camaflix_custom_dubbers_v1")) || [];
let DUBBERS = [...DEFAULT_DUBBERS, ...CUSTOM_DUBBERS];
let CLOUD_DUBBERS = [];
let DUBBER_OVERRIDES = JSON.parse(localStorage.getItem("camaflix_dubber_overrides_v1")) || {};
let editingDubberKey = null;

function dubKey(n) {
  return String(n || "").replace(/[^a-z0-9]/gi, "").toLowerCase();
}

function findDubber(name) {
  const k = dubKey(name);
  if (!k) return null;
  return DUBBERS.find(d => dubKey(d.name) === k || dubKey(d._baseName || "") === k) || null;
}

function dedupeCustomDubbers() {
  const seen = new Set();
  CUSTOM_DUBBERS = CUSTOM_DUBBERS.filter(d => {
    const k = dubKey(d.name);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  CUSTOM_DUBBERS = CUSTOM_DUBBERS.filter(d => {
    const k = dubKey(d.name);
    return ![...DEFAULT_DUBBERS, ...CLOUD_DUBBERS].some(x => dubKey(x.name) === k);
  });
  localStorage.setItem("camaflix_custom_dubbers_v1", JSON.stringify(CUSTOM_DUBBERS));
}

function syncDubbersList() {
  const seen = new Set();
  const combined = [];
  const cloudFor = k => CLOUD_DUBBERS.find(x => dubKey(x.name) === k || dubKey(x._baseName || "") === k) || null;
  const push = (entry, baseName) => {
    if (!entry || !entry.name) return;
    const key = dubKey(baseName || entry.name);
    if (!key || seen.has(key) || seen.has(dubKey(entry.name))) return;
    const ov = DUBBER_OVERRIDES[key];
    if (ov) {
      if (ov.name) entry.name = ov.name;
      if (ov.img) entry.img = ov.img;
      if (ov.bio) entry.bio = ov.bio;
    }
    seen.add(key);
    seen.add(dubKey(entry.name));
    entry._baseName = baseName || entry.name;
    entry.rank = combined.length + 1;
    combined.push(entry);
  };
  DEFAULT_DUBBERS.forEach(d => {
    const c = cloudFor(dubKey(d.name));
    if (c && c.name) push({ ...c }, c._baseName || d.name);
    else push({ ...d }, d.name);
  });
  [...CLOUD_DUBBERS, ...CUSTOM_DUBBERS].forEach(d => push({ ...d }, d._baseName || d.name));
  MOVIES.forEach(m => {
    if (m.dubber && m.dubber !== "CamaFlix") {
      const key = dubKey(m.dubber);
      if (!seen.has(key)) {
        seen.add(key);
        const autoDubber = {
          _baseName: cleanCatalogName(m.dubber),
          name: cleanCatalogName(m.dubber),
          rank: combined.length + 1,
          bio: `Kinyarwanda movie interpreter on CamaFlix.`,
          img: "/icon-192.png",
          isDefault: false
        };
        CUSTOM_DUBBERS.push(autoDubber);
        combined.push(autoDubber);
      }
    }
  });
  localStorage.setItem("camaflix_custom_dubbers_v1", JSON.stringify(CUSTOM_DUBBERS));
  DUBBERS = combined;
  populateDubberDropdown();
}

async function loadDubbersFromCloud() {
  if (!_supabase) return;
  try {
    const { data, error } = await _supabase.from('dubbers').select('*').order('id', { ascending: false });
    if (error || !Array.isArray(data)) return;
    CLOUD_DUBBERS = data
      .map(r => ({ name: cleanCatalogName(r.name), img: r.img || "", bio: r.bio || "", rank: (typeof r.rank === "number" ? r.rank : 999), _baseName: r.base_name || "", isDefault: false }))
      .filter(d => d.name || d._baseName);
    dedupeCustomDubbers();
    syncDubbersList();
  } catch (err) {}
}

function populateDubberDropdown() {
  const sel = document.getElementById("mDubber");
  if (!sel) return;
  const currentVal = sel.value;
  sel.innerHTML = `<option value="">All Interpreters</option>` +
    DUBBERS.slice().sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" })).map(d => `<option value="${escapeHtml(d.name)}">${escapeHtml(d.name)}</option>`).join("");
  if (currentVal) sel.value = currentVal;
}

// --- CUSTOM GENRES & COUNTRIES (Owner Portal + Public Catalog Filters) ---
const BASE_GENRES = ["Action", "Horror", "Sci-Fi", "Comedy", "Drama", "Fantasy", "Romance", "Thriller", "Animation", "Documentary"];
let CUSTOM_GENRES = JSON.parse(localStorage.getItem("camaflix_custom_genres_v1")) || [];
const BASE_COUNTRIES = [
  {v: "Afghanistan", l: "Afghanistan"}, {v: "Albania", l: "Albania"}, {v: "Algeria", l: "Algeria"}, {v: "Andorra", l: "Andorra"}, {v: "Angola", l: "Angola"}, {v: "Antigua and Barbuda", l: "Antigua and Barbuda"}, {v: "Argentina", l: "Argentina"}, {v: "Armenia", l: "Armenia"}, {v: "Australia", l: "Australia"}, {v: "Austria", l: "Austria"}, {v: "Azerbaijan", l: "Azerbaijan"}, {v: "Bahamas", l: "Bahamas"}, {v: "Bahrain", l: "Bahrain"}, {v: "Bangladesh", l: "Bangladesh"}, {v: "Barbados", l: "Barbados"}, {v: "Belarus", l: "Belarus"}, {v: "Belgium", l: "Belgium"}, {v: "Belize", l: "Belize"}, {v: "Benin", l: "Benin"}, {v: "Bhutan", l: "Bhutan"}, {v: "Bolivia", l: "Bolivia"}, {v: "Bosnia and Herzegovina", l: "Bosnia and Herzegovina"}, {v: "Botswana", l: "Botswana"}, {v: "Brazil", l: "Brazil"}, {v: "Brunei", l: "Brunei"}, {v: "Bulgaria", l: "Bulgaria"}, {v: "Burkina Faso", l: "Burkina Faso"}, {v: "Burundi", l: "Burundi"}, {v: "Cabo Verde", l: "Cabo Verde"}, {v: "Cambodia", l: "Cambodia"}, {v: "Cameroon", l: "Cameroon"}, {v: "Canada", l: "Canada"}, {v: "Central African Republic", l: "Central African Republic"}, {v: "Chad", l: "Chad"}, {v: "Chile", l: "Chile"}, {v: "China", l: "China"}, {v: "Colombia", l: "Colombia"}, {v: "Comoros", l: "Comoros"}, {v: "Congo (Brazzaville)", l: "Congo (Brazzaville)"}, {v: "Congo (Democratic Republic)", l: "Congo (Democratic Republic)"}, {v: "Costa Rica", l: "Costa Rica"}, {v: "Cote d'Ivoire (Ivory Coast)", l: "Cote d'Ivoire (Ivory Coast)"}, {v: "Croatia", l: "Croatia"}, {v: "Cuba", l: "Cuba"}, {v: "Cyprus", l: "Cyprus"}, {v: "Czech Republic (Czechia)", l: "Czech Republic (Czechia)"}, {v: "Denmark", l: "Denmark"}, {v: "Djibouti", l: "Djibouti"}, {v: "Dominica", l: "Dominica"}, {v: "Dominican Republic", l: "Dominican Republic"}, {v: "Ecuador", l: "Ecuador"}, {v: "Egypt", l: "Egypt"}, {v: "El Salvador", l: "El Salvador"}, {v: "Equatorial Guinea", l: "Equatorial Guinea"}, {v: "Eritrea", l: "Eritrea"}, {v: "Estonia", l: "Estonia"}, {v: "Eswatini", l: "Eswatini"}, {v: "Ethiopia", l: "Ethiopia"}, {v: "Fiji", l: "Fiji"}, {v: "Finland", l: "Finland"}, {v: "France", l: "France"}, {v: "Gabon", l: "Gabon"}, {v: "Gambia", l: "Gambia"}, {v: "Georgia", l: "Georgia"}, {v: "Germany", l: "Germany"}, {v: "Ghana", l: "Ghana"}, {v: "Greece", l: "Greece"}, {v: "Grenada", l: "Grenada"}, {v: "Guatemala", l: "Guatemala"}, {v: "Guinea", l: "Guinea"}, {v: "Guinea-Bissau", l: "Guinea-Bissau"}, {v: "Guyana", l: "Guyana"}, {v: "Haiti", l: "Haiti"}, {v: "Honduras", l: "Honduras"}, {v: "Hungary", l: "Hungary"}, {v: "Iceland", l: "Iceland"}, {v: "India", l: "India"}, {v: "Indonesia", l: "Indonesia"}, {v: "Iran", l: "Iran"}, {v: "Iraq", l: "Iraq"}, {v: "Ireland", l: "Ireland"}, {v: "Israel", l: "Israel"}, {v: "Italy", l: "Italy"}, {v: "Jamaica", l: "Jamaica"}, {v: "Japan", l: "Japan"}, {v: "Jordan", l: "Jordan"}, {v: "Kazakhstan", l: "Kazakhstan"}, {v: "Kenya", l: "Kenya"}, {v: "Kiribati", l: "Kiribati"}, {v: "Kuwait", l: "Kuwait"}, {v: "Kyrgyzstan", l: "Kyrgyzstan"}, {v: "Laos", l: "Laos"}, {v: "Latvia", l: "Latvia"}, {v: "Lebanon", l: "Lebanon"}, {v: "Lesotho", l: "Lesotho"}, {v: "Liberia", l: "Liberia"}, {v: "Libya", l: "Libya"}, {v: "Liechtenstein", l: "Liechtenstein"}, {v: "Lithuania", l: "Lithuania"}, {v: "Luxembourg", l: "Luxembourg"}, {v: "Madagascar", l: "Madagascar"}, {v: "Malawi", l: "Malawi"}, {v: "Malaysia", l: "Malaysia"}, {v: "Maldives", l: "Maldives"}, {v: "Mali", l: "Mali"}, {v: "Malta", l: "Malta"}, {v: "Marshall Islands", l: "Marshall Islands"}, {v: "Mauritania", l: "Mauritania"}, {v: "Mauritius", l: "Mauritius"}, {v: "Mexico", l: "Mexico"}, {v: "Micronesia", l: "Micronesia"}, {v: "Moldova", l: "Moldova"}, {v: "Monaco", l: "Monaco"}, {v: "Mongolia", l: "Mongolia"}, {v: "Montenegro", l: "Montenegro"}, {v: "Morocco", l: "Morocco"}, {v: "Mozambique", l: "Mozambique"}, {v: "Myanmar (Burma)", l: "Myanmar (Burma)"}, {v: "Namibia", l: "Namibia"}, {v: "Nauru", l: "Nauru"}, {v: "Nepal", l: "Nepal"}, {v: "Netherlands", l: "Netherlands"}, {v: "New Zealand", l: "New Zealand"}, {v: "Nicaragua", l: "Nicaragua"}, {v: "Niger", l: "Niger"}, {v: "Nigeria", l: "Nigeria"}, {v: "North Korea", l: "North Korea"}, {v: "North Macedonia", l: "North Macedonia"}, {v: "Norway", l: "Norway"}, {v: "Oman", l: "Oman"}, {v: "Pakistan", l: "Pakistan"}, {v: "Palau", l: "Palau"}, {v: "Palestine", l: "Palestine"}, {v: "Panama", l: "Panama"}, {v: "Papua New Guinea", l: "Papua New Guinea"}, {v: "Paraguay", l: "Paraguay"}, {v: "Peru", l: "Peru"}, {v: "Philippines", l: "Philippines"}, {v: "Poland", l: "Poland"}, {v: "Portugal", l: "Portugal"}, {v: "Qatar", l: "Qatar"}, {v: "Romania", l: "Romania"}, {v: "Russia", l: "Russia"}, {v: "Rwanda", l: "Rwanda"}, {v: "Saint Kitts and Nevis", l: "Saint Kitts and Nevis"}, {v: "Saint Lucia", l: "Saint Lucia"}, {v: "Saint Vincent and the Grenadines", l: "Saint Vincent and the Grenadines"}, {v: "Samoa", l: "Samoa"}, {v: "San Marino", l: "San Marino"}, {v: "Sao Tome and Principe", l: "Sao Tome and Principe"}, {v: "Saudi Arabia", l: "Saudi Arabia"}, {v: "Senegal", l: "Senegal"}, {v: "Serbia", l: "Serbia"}, {v: "Seychelles", l: "Seychelles"}, {v: "Sierra Leone", l: "Sierra Leone"}, {v: "Singapore", l: "Singapore"}, {v: "Slovakia", l: "Slovakia"}, {v: "Slovenia", l: "Slovenia"}, {v: "Solomon Islands", l: "Solomon Islands"}, {v: "Somalia", l: "Somalia"}, {v: "South Africa", l: "South Africa"}, {v: "South Korea", l: "South Korea"}, {v: "South Sudan", l: "South Sudan"}, {v: "Spain", l: "Spain"}, {v: "Sri Lanka", l: "Sri Lanka"}, {v: "Sudan", l: "Sudan"}, {v: "Suriname", l: "Suriname"}, {v: "Sweden", l: "Sweden"}, {v: "Switzerland", l: "Switzerland"}, {v: "Syria", l: "Syria"}, {v: "Taiwan", l: "Taiwan"}, {v: "Tajikistan", l: "Tajikistan"}, {v: "Tanzania", l: "Tanzania"}, {v: "Thailand", l: "Thailand"}, {v: "Timor-Leste", l: "Timor-Leste"}, {v: "Togo", l: "Togo"}, {v: "Tonga", l: "Tonga"}, {v: "Trinidad and Tobago", l: "Trinidad and Tobago"}, {v: "Tunisia", l: "Tunisia"}, {v: "Turkey", l: "Turkey"}, {v: "Turkmenistan", l: "Turkmenistan"}, {v: "Tuvalu", l: "Tuvalu"}, {v: "Uganda", l: "Uganda"}, {v: "Ukraine", l: "Ukraine"}, {v: "United Arab Emirates", l: "United Arab Emirates"}, {v: "UK", l: "United Kingdom (UK)"}, {v: "USA", l: "United States (USA)"}, {v: "Uruguay", l: "Uruguay"}, {v: "Uzbekistan", l: "Uzbekistan"}, {v: "Vanuatu", l: "Vanuatu"}, {v: "Vatican City", l: "Vatican City"}, {v: "Venezuela", l: "Venezuela"}, {v: "Vietnam", l: "Vietnam"}, {v: "Yemen", l: "Yemen"}, {v: "Zambia", l: "Zambia"}, {v: "Zimbabwe", l: "Zimbabwe"}, {v: "Kosovo", l: "Kosovo"}
];
let CUSTOM_COUNTRIES = JSON.parse(localStorage.getItem("camaflix_custom_countries_v1")) || [];

function cleanCatalogName(v) {
  return String(v || "").replace(/\s+/g, " ").trim();
}

function sameName(a, b) {
  return String(a || "").replace(/\s+/g, "").toLowerCase() === String(b || "").replace(/\s+/g, "").toLowerCase();
}

function movieGenreList(m) {
  const raw = [...(Array.isArray(m.genres) ? m.genres : []), m.genre];
  const out = [];
  raw.forEach(v => String(v || "").split(",").forEach(p => {
    const g = p.trim();
    if (g && g.toLowerCase() !== "kinyarwanda" && !out.some(x => x.toLowerCase() === g.toLowerCase())) out.push(g);
  }));
  return out;
}

function movieCountryList(m) {
  const raw = [...(Array.isArray(m.countries) ? m.countries : []), m.country];
  const out = [];
  raw.forEach(v => {
    const c = cleanCatalogName(v);
    if (c && !out.some(x => x.toLowerCase() === c.toLowerCase())) out.push(c);
  });
  return out;
}

function allGenres() {
  const list = [...CUSTOM_GENRES];
  MOVIES.forEach(m => movieGenreList(m).forEach(g => {
    if (g && !list.some(x => x.toLowerCase() === g.toLowerCase())) list.push(g);
  }));
  return list;
}
function allCountries() {
  const list = [...BASE_COUNTRIES];
  CUSTOM_COUNTRIES.forEach(c => {
    const clean = (c || "").trim();
    if (clean && !list.some(x => x.v.toLowerCase() === clean.toLowerCase())) list.push({v: clean, l: clean});
  });
  MOVIES.forEach(m => movieCountryList(m).forEach(c => {
    if (!list.some(x => x.v.toLowerCase() === c.toLowerCase())) list.push({v: c, l: c});
  }));
  return list.sort((a, b) => String(a.l).localeCompare(String(b.l), undefined, { sensitivity: "base" }));
}

function syncGenreDropdowns() {
  const genres = allGenres();
  const qSel = document.getElementById("qGenre");
  if (qSel) {
    const cur = qSel.value;
    qSel.innerHTML = genres.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join("") +
      `<option value="__NEW__">+ Add New Genre...</option>`;
    if (cur && cur !== "__NEW__" && genres.some(g => g === cur)) qSel.value = cur;
  }
  const mSel = document.getElementById("mGenre");
  if (mSel) {
    const cur = mSel.value;
    mSel.innerHTML = `<option value="">All Genres</option>` +
      genres.map(g => `<option value="${escapeHtml(g)}">${escapeHtml(g)}</option>`).join("");
    if (cur && genres.some(g => g === cur)) mSel.value = cur;
  }
  syncExtraGenreChips();
  paintGenreChips();
}

function syncYearDropdown() {
  const sel = document.getElementById("mYear");
  if (!sel) return;
  const cur = sel.value;
  const nowYear = new Date().getFullYear();
  const years = [];
  for (let y = nowYear; y >= 1874; y--) years.push(String(y));
  sel.innerHTML = `<option value="">All Years</option>` + years.map(y => `<option value="${y}">${y}</option>`).join("");
  if (cur && years.includes(cur)) sel.value = cur;
}

function syncCountryDropdowns() {
  const countries = allCountries();
  const qSel = document.getElementById("qCountry");
  if (qSel) {
    const cur = qSel.value;
    qSel.innerHTML = countries.map(c => `<option value="${escapeHtml(c.v)}">${escapeHtml(c.l)}</option>`).join("") +
      `<option value="__NEW__">New</option>`;
    if (cur && cur !== "__NEW__" && countries.some(c => c.v === cur)) qSel.value = cur;
  }
  const mSel = document.getElementById("mCountry");
  if (mSel) {
    const cur = mSel.value;
    mSel.innerHTML = `<option value="">All Countries</option>` +
      countries.map(c => `<option value="${escapeHtml(c.v)}">${escapeHtml(c.l)}</option>`).join("");
    if (cur && countries.some(c => c.v === cur)) mSel.value = cur;
  }
  syncExtraCountryChips();
}

function addCustomGenre(name) {
  const clean = (name || "").trim();
  if (!clean) return false;
  if (allGenres().some(g => g.toLowerCase() === clean.toLowerCase())) return false;
  CUSTOM_GENRES.push(clean);
  localStorage.setItem("camaflix_custom_genres_v1", JSON.stringify(CUSTOM_GENRES));
  syncGenreDropdowns();
  return true;
}

function addCustomCountry(name) {
  const clean = (name || "").trim();
  if (!clean) return false;
  if (allCountries().some(c => c.v.toLowerCase() === clean.toLowerCase())) return false;
  CUSTOM_COUNTRIES.push(clean);
  localStorage.setItem("camaflix_custom_countries_v1", JSON.stringify(CUSTOM_COUNTRIES));
  syncCountryDropdowns();
  return true;
}

function toggleTrailerInput() {
  const wrap = document.getElementById("qTrailerWrap");
  if (wrap) wrap.style.display = "block";
}

function toggleNewGenreInput() {
  const wrap = document.getElementById("newGenreWrap");
  const sel = document.getElementById("qGenre");
  if (wrap && sel) wrap.style.display = sel.value === "__NEW__" ? "block" : "none";
  syncExtraGenreChips();
}

function syncExtraGenreChips() {
  const wrap = document.getElementById("qExtraGenres");
  if (!wrap) return;
  const primary = document.getElementById("qGenre").value;
  const checked = [...wrap.querySelectorAll("input:checked")].map(i => i.value);
  wrap.innerHTML = allGenres().filter(g => g !== primary).map(g =>
    `<label class="chip"><input type="checkbox" value="${escapeHtml(g)}"${checked.includes(g) ? " checked" : ""}> ${escapeHtml(g)}</label>`).join("");
}

function selectedExtraGenres() {
  const wrap = document.getElementById("qExtraGenres");
  return wrap ? [...wrap.querySelectorAll("input:checked")].map(i => i.value) : [];
}

function syncExtraCountryChips() {
  const wrap = document.getElementById("qExtraCountries");
  if (!wrap) return;
  const primary = document.getElementById("qCountry").value;
  const checked = [...wrap.querySelectorAll("input:checked")].map(i => i.value);
  wrap.innerHTML = allCountries().filter(c => c.v !== primary).map(c =>
    `<label class="chip"><input type="checkbox" value="${escapeHtml(c.v)}"${checked.includes(c.v) ? " checked" : ""}> ${escapeHtml(c.l)}</label>`).join("");
}

function selectedExtraCountries() {
  const wrap = document.getElementById("qExtraCountries");
  return wrap ? [...wrap.querySelectorAll("input:checked")].map(i => i.value) : [];
}

function toggleNewCountryInput() {
  const wrap = document.getElementById("newCountryWrap");
  const sel = document.getElementById("qCountry");
  if (wrap && sel) wrap.style.display = sel.value === "__NEW__" ? "block" : "none";
  syncExtraCountryChips();
}

function ensureDubberSaved(name, img = "", bio = "") {
  const cleanName = (name || "").trim();
  if (!cleanName || cleanName.toLowerCase() === "camaflix") return false;
  const existingIndex = CUSTOM_DUBBERS.findIndex(d => dubKey(d.name) === dubKey(cleanName));
  if (existingIndex !== -1) {
    if (img) CUSTOM_DUBBERS[existingIndex].img = img;
    if (bio) CUSTOM_DUBBERS[existingIndex].bio = bio;
    localStorage.setItem("camaflix_custom_dubbers_v1", JSON.stringify(CUSTOM_DUBBERS));
    syncDubbersList();
    return true;
  }
  const existsCore = DEFAULT_DUBBERS.some(d => dubKey(d.name) === dubKey(cleanName)) ||
    DUBBER_OVERRIDES[dubKey(cleanName)] ||
    CLOUD_DUBBERS.some(d => dubKey(d.name) === dubKey(cleanName) || dubKey(d._baseName || "") === dubKey(cleanName));
  if (!existsCore) {
    CUSTOM_DUBBERS.push({
      name: cleanName,
      bio: bio.trim() || `Kinyarwanda movie interpreter on CamaFlix.`,
      img: img.trim() || "/icon-192.png",
      isDefault: false
    });
    localStorage.setItem("camaflix_custom_dubbers_v1", JSON.stringify(CUSTOM_DUBBERS));
    if (_supabase) {
      _supabase.from('dubbers').insert([{ name: cleanName, img: img.trim() || "/icon-192.png", bio: bio.trim() || "Kinyarwanda movie interpreter on CamaFlix.", rank: 999 }])
        .then(() => loadDubbersFromCloud()).catch(() => {});
    }
    syncDubbersList();
    return true;
  }
  return false;
}

const DEFAULT_MOVIES = [
  {
    id: 1001,
    title: "Let's Fight Ghost",
    type: "series",
    year: 2021,
    genre: "Fantasy",
    genres: ["Fantasy", "Horror", "Comedy", "Kinyarwanda"],
    country: "South Korea",
    dubber: "Rocky Kimomo",
    rating: 9.3,
    views: 45000,
    desc: "Bong Pal can see ghosts. He makes money by fighting them and sending them away. One day he meets Hyun Ji — a beautiful ghost girl who died at 19 and lost all her memories.",
    img: "https://www.themoviedb.org/t/p/w600_and_h900_face/wopA6Vy6cxsgj3Pvnxh6jZ7NZXS.jpg",
    telegramUrl: "https://t.me/camaflixmovie/3?embed=1&dark=1",
    episodes: [{num: 1, title: "Episode 1", url: "https://t.me/camaflixmovie/3?embed=1&dark=1"}],
    watchUrl: "https://t.me/camaflixmovie/3?embed=1&dark=1",
    downloadUrl: "https://t.me/camaflixmovie/3"
  },
  {
    id: 1002,
    title: "Back on Society",
    type: "movie",
    year: 2025,
    genre: "Action",
    genres: ["Action", "Crime", "Drama"],
    country: "Rwanda",
    dubber: "Junior Giti",
    rating: 8.5,
    views: 14200,
    watchUrl: "https://drive.google.com/file/d/1Z-jhIqly_a_Q2zJi0rkRW04TqLizi5As/preview",
    downloadUrl: "https://drive.google.com/uc?export=download&id=1Z-jhIqly_a_Q2zJi0rkRW04TqLizi5As",
    img: "https://www.themoviedb.org/t/p/w600_and_h900_face/wNWiCtt6ELBz9y1W0xTwCEavBrX.jpg",
    desc: "Back on Society — Full movie in Kinyarwanda. 🎤 Junior Giti"
  }
];

async function loadMoviesFromCloud() {
  const localExtras = JSON.parse(localStorage.getItem("camaflix_local_movies_v1")) || [];
  const cachedCloud = JSON.parse(localStorage.getItem("camaflix_movies_cache_v1")) || [];
  if (!_supabase) {
    MOVIES = [...localExtras, ...DEFAULT_MOVIES];
    syncDubbersList();
    syncGenreDropdowns();
    syncCountryDropdowns();
    syncYearDropdown();
    applyFiltersFromUrl();
    renderAllCatalogs();
    initHeroSlideshow();
    refreshAdminUI();
    return;
  }
  if (cachedCloud.length) {
    MOVIES = [...localExtras, ...cachedCloud].map(m => ({...m, dubber: cleanCatalogName(m.dubber)}));
    syncDubbersList();
    renderAllCatalogs();
    initHeroSlideshow();
    refreshAdminUI();
  }
  try {
    const { data, error } = await _supabase.from('movies').select('*').order('id', { ascending: false });
    if (error || !data || data.length === 0) {
      if (!cachedCloud.length) MOVIES = [...localExtras, ...DEFAULT_MOVIES];
    } else {
      MOVIES = [...localExtras, ...data].map(m => ({...m, dubber: cleanCatalogName(m.dubber)}));
      localStorage.setItem("camaflix_movies_cache_v1", JSON.stringify(data));
    }
  } catch (err) {
    if (!cachedCloud.length) MOVIES = [...localExtras, ...DEFAULT_MOVIES];
  }
  syncDubbersList();
  syncGenreDropdowns();
  syncCountryDropdowns();
  syncYearDropdown();
  applyFiltersFromUrl();
  renderAllCatalogs();
  initHeroSlideshow();
  refreshAdminUI();
  loadEngagementFromCloud();
}

// One-time rescue tool: movies published before the Supabase schema fix were
// only saved in this browser's localStorage (camaflix_local_movies_v1) and
// never reached the cloud. This pushes them up, dedupes by title against the
// cloud rows, and clears the local cache on success so nothing duplicates.
async function syncLocalMoviesToCloud(btn) {
  if (!_supabase) {
    alert("Supabase is not connected — cannot sync.");
    return;
  }
  const localExtras = JSON.parse(localStorage.getItem("camaflix_local_movies_v1")) || [];
  if (!localExtras.length) {
    alert("No local-only movies found on this device. Everything is already in the cloud.");
    return;
  }
  const originalText = btn ? btn.innerText : "";
  if (btn) { btn.disabled = true; btn.innerText = "⏳ Syncing..."; }
  try {
    const { data: cloudRows, error: selErr } = await _supabase.from('movies').select('id, title');
    if (selErr) {
      alert("Supabase Save Error: " + selErr.message);
      return;
    }
    const cloudTitles = new Set((cloudRows || []).map(r => (r.title || "").trim().toLowerCase()));
    const missing = localExtras.filter(m => !cloudTitles.has((m.title || "").trim().toLowerCase()));
    if (!missing.length) {
      localStorage.setItem("camaflix_local_movies_v1", "[]");
      alert("All local movies already exist in the cloud. Local cache cleared.");
      await loadMoviesFromCloud();
      return;
    }
    const rows = missing.map(m => ({
      title: m.title || "Untitled",
      type: m.type || "movie",
      year: m.year || 2026,
      country: m.country || "Rwanda",
      genre: m.genre || "Action",
      genres: m.genres || [m.genre || "Action", "Kinyarwanda"],
      dubber: m.dubber || "CamaFlix",
      rating: m.rating || 8.9,
      views: m.views || 1000,
      watchUrl: m.watchUrl || "",
      downloadUrl: m.downloadUrl || "",
      downloadOverride: m.downloadOverride || "",
      telegramUrl: m.telegramUrl || "",
      episodes: m.episodes || [],
      img: m.img || "",
      desc: m.desc || ""
    }));
    const { error } = await _supabase.from('movies').insert(rows);
    if (error) {
      alert("Supabase Save Error: " + error.message);
      return;
    }
    localStorage.setItem("camaflix_local_movies_v1", "[]");
    logActivity(`Synced ${rows.length} local movie(s) to the cloud.`);
    await loadMoviesFromCloud();
    alert(`✔ Synced ${rows.length} movie(s) to the cloud. They are now visible on every device.`);
  } finally {
    if (btn) { btn.disabled = false; btn.innerText = originalText; }
  }
}

let logoTapCount = 0;
let logoTapTimer = null;
function handleLogoTap() {
  logoTapCount++;
  clearTimeout(logoTapTimer);
  if (logoTapCount >= 5) {
    logoTapCount = 0;
    logActivity("Unlocked admin portal via logo tap.");
    show("ownerPortal");
    return;
  }
  logoTapTimer = setTimeout(() => { logoTapCount = 0; show("home"); }, 450);
}

// Posters pasted as Google Drive links are multi-MB full-size images;
// rendering them through Drive's thumbnail endpoint serves the exact width
// the UI shows at a fraction of the weight. Other URLs pass through untouched.
function posterUrl(url, size = 400) {
  const u = (url || "").trim();
  if (!u) return u;
  if (u.includes("drive.google.com") || u.includes("googleusercontent.com")) {
    const idMatch = u.match(/[-\w]{20,}/);
    if (idMatch) return `https://drive.google.com/thumbnail?id=${idMatch[0]}&sz=w${size}`;
  }
  return u;
}

function preloadPoster(url, size = 400) {
  if (typeof Image === "undefined") return;
  const img = new Image();
  img.src = posterUrl(url, size);
}

function fallbackPoster(title) {
  const safe = (title || "Movie").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600" viewBox="0 0 400 600"><rect width="400" height="600" fill="#181818"/><text x="200" y="290" fill="#fff" font-family="Arial" font-size="26" font-weight="900" text-anchor="middle">${safe}</text><text x="200" y="330" fill="#ff2d2d" font-family="Arial" font-size="14" font-weight="bold" text-anchor="middle">CAMAFLIX</text></svg>`);
}

// POSTER RESILIENCE (agasobanuyenow-style): global capture-phase <img> error
// retry. Slow Rwandan networks drop poster requests mid-flight; give every
// foreign-host poster ONE cache-busted second chance before the per-image
// onerror handler stamps the SVG placeholder. Runs before inline onerror, so
// all existing fallbacks stay intact.
(function () {
  if (window.__cfImgRetry) return;
  window.__cfImgRetry = true;
  var SKIP = /^(data:|blob:|about:|javascript:)/;
  document.addEventListener("error", function (ev) {
    var el = ev.target;
    if (!el || el.tagName !== "IMG" || !el.isConnected || el.dataset.cfImgTried) return;
    var orig = el.getAttribute("src") || "";
    if (!orig || SKIP.test(orig) || orig.indexOf("/favicon") === 0 || orig.indexOf("/icon-") === 0) return;
    el.dataset.cfImgTried = "1";
    setTimeout(function () {
      if (!el.isConnected || (el.complete && el.naturalWidth > 0)) return;
      var fallbackNow = el.getAttribute("src") || "";
      var retry = orig + (orig.indexOf("?") > -1 ? "&" : "?") + "cftry=1";
      el.addEventListener("error", function () {
        if (fallbackNow) el.src = fallbackNow;
      }, { once: true });
      el.src = retry;
      if (window.CF_DEBUG_IMG_RETRY) console.log("[cf-img-retry] retrying", orig);
    }, 1500);
  }, true);
})();

// BACKEND WATERMARK HOOK (optional): point WATERMARK_WORKER_URL at your FFmpeg
// worker endpoint (e.g. "https://your-backend.example.com/burn-watermark").
// When set, every Download button (wDownloadBtn and the Hero download) routes
// through: <WATERMARK_WORKER_URL>?url=<encoded source>&filename=<encoded name>
// so the backend can re-encode the MP4 and burn the "Camaflix films" watermark
// server-side. When empty (default), the original direct link from Google
// Drive / Mega / Telegram / MediaFire is returned untouched.
const WATERMARK_WORKER_URL = "";

function buildDownloadUrl(rawUrl, filename) {
  const url = (rawUrl || "").trim();
  if (!url || url === "#") return "#";
  if (!WATERMARK_WORKER_URL) return url;
  const sep = WATERMARK_WORKER_URL.includes("?") ? "&" : "?";
  return `${WATERMARK_WORKER_URL}${sep}url=${encodeURIComponent(url)}&filename=${encodeURIComponent(filename || "Camaflix-Film.mp4")}`;
}

// Reusable clickable interpreter profile badge (avatar + name only).
// Looks up the interpreter's photo in DUBBERS; falls back to /icon-192.png.
// Pass large=true on the Watch page and Hero slideshow (26px avatar).
function renderDubberBadge(dubberName, large = false) {
  const name = ((dubberName || "").trim() || "CamaFlix");
  const profile = findDubber(name);
  const img = profile ? profile.img : "/icon-192.png";
  const safeName = name.replace(/'/g, "\\'");
  return `<span class="dubber-pill${large ? " large" : ""}" onclick="event.stopPropagation();openDubber('${safeName}')"><img class="dubber-pill-avatar" src="${img}" alt="${escapeHtml(name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'"><span class="dubber-pill-name">${escapeHtml(name)}</span></span>`;
}

function absoluteUrl(u) {
  let str = (u || "").trim();
  /* URLs pasted from chat/docs often get a newline right after "https" — repair the scheme
     (browsers strip CR/LF/TAB from URLs, so only the colon break matters here) */
  str = str.replace(/^(https?|ftp)\s*:/i, "$1:");
  if (!str || /^(https?|ftp):/i.test(str) || str.startsWith("//")) return str;
  return "https://" + str.replace(/^\/+/, "");
}

const STREAM_HOST_EMBED = /(?:hgcloud\.to|hqcloud\.to|hanerix\.com|vibuxer\.com|audinifer\.com|niramirus\.com|ghbrisk\.com|hglink\.to|iplayerhls\.com)\/(?!f\/)(?:e\/)?([a-zA-Z0-9]+)/i;
const STREAM_HOST_HELP = /(?:hgcloud|hanerix|hqcloud|vibuxer|audinifer|niramirus|ghbrisk|iplayerhls)\.(?:to|com)|hglink\.to|vsembed\.com/i;

function playerSrc(u) {
  const str = absoluteUrl(u);
  const hg = str.match(STREAM_HOST_EMBED);
  if (hg) return `https://hgcloud.to/e/${hg[1]}`;
  const yt = str.match(/(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{6,})/);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt[1]}`;
  const driveId = str.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/) || str.match(/drive\.google\.com\/open\?id=([a-zA-Z0-9_-]+)/);
  if (driveId) return `https://drive.google.com/file/d/${driveId[1]}/preview`;
  const dm = str.match(/dailymotion\.com\/video\/([a-zA-Z0-9]+)/i) || str.match(/dai\.ly\/([a-zA-Z0-9]+)/i);
  if (dm) return `https://www.dailymotion.com/embed/video/${dm[1]}`;
  const okr = str.match(/ok\.ru\/video\/([a-zA-Z0-9_-]+)/i);
  if (okr) return `https://ok.ru/videoembed/${okr[1]}`;
  const vs2 = str.match(/vsembed\.com\/(?!e\/|watch\/|embed\/|download\/)\??([a-zA-Z0-9_-]+)/i);
  if (vs2) return `https://vsembed.com/e/${vs2[1]}`;
  // Vimeo
  const vm = str.match(/vimeo\.com\/(?:video\/)?(\d{6,})/i);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  // Streamable
  const stb = str.match(/streamable\.com\/(?:[es]\/)?([a-z0-9]+)/i);
  if (stb) return `https://streamable.com/e/${stb[1]}`;
  // Facebook video
  if (/facebook\.com|fb\.watch/i.test(str)) return `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(str)}&show_text=false`;
  // TikTok video
  const tt = str.match(/tiktok\.com\/.*\/video\/(\d+)/i);
  if (tt) return `https://www.tiktok.com/embed/v2/${tt[1]}`;
  // Twitter / X post
  const tw = str.match(/(?:twitter\.com|x\.com)\/\w+\/status\/(\d+)/i);
  if (tw) return `https://platform.twitter.com/embed/Tweet.html?id=${tw[1]}`;
  // Instagram post/reel
  const ig = str.match(/instagram\.com\/(?:p|reel)\/([a-zA-Z0-9_-]+)/i);
  if (ig) return `https://www.instagram.com/p/${ig[1]}/embed`;
  // Google Photos share links -> embedded player form
  const gp = str.match(/photos\.app\.goo\.gl\/([a-zA-Z0-9]+)/i) || str.match(/photos\.google\.com\/share\/([a-zA-Z0-9_-]+)/i);
  if (gp) return `https://photos.google.com/share/${gp[1]}/embed`;
  // OneDrive / 1drv (page link -> embed player)
  if (/(?:1drv\.ms|onedrive\.live\.com)\//i.test(str)) return str.replace(/\/redir/i, "/embed").replace(/\/view/i, "/embed");
  // Mega.nz file links -> embed player (same transform the publisher applies)
  if (/mega\.nz\//i.test(str) && !/mega\.nz\/embed\//i.test(str)) {
    let megaEmbed = str;
    if (str.includes("mega.nz/file/")) megaEmbed = str.replace("mega.nz/file/", "mega.nz/embed/");
    else if (str.includes("mega.nz/#!")) megaEmbed = str.replace("mega.nz/#!", "mega.nz/embed/#!");
    return megaEmbed;
  }
  // Dropbox share link -> direct-playable file link (stays in the page player)
  if (/dropbox\.com/i.test(str)) return str.replace(/([?&])dl=0/, "$1dl=1").replace(/([?&])raw=0/, "$1raw=1").replace("www.dropbox.com", "dl.dropboxusercontent.com");
  // Agasobanuyenow page URL -> embedded player form (never iframe the full site page)
  const aga = str.match(/agasobanuyenow\.com\/(movie|movies|series)\/([^/?#]+)/i);
  if (aga) return `https://agasobanuyenow.com/embed/${/^s/i.test(aga[1]) ? "series" : "movie"}/${aga[2]}`;
  // Agasobanuyestore safelink -> base64 payload is the direct MP4 (plays in the page player)
  const sl = str.match(/agasobanuyestore\.com\/safelink\?url=([A-Za-z0-9_-]+)/i);
  if (sl) {
    try {
      let b64 = sl[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const dec = atob(b64);
      if (/^https?:/i.test(dec)) return dec;
    } catch (e) {}
  }
  // MediaFire is a download host, not a player — never iframe its landing page
  if (/mediafire\.com/i.test(str)) return "";
  return str;
}

function watchSrcFor(m) {
  if (!m) return "";
  if ((m.watchUrl || "").trim()) return m.watchUrl;
  const dl = parseUniversalLink(m.downloadOverride || m.downloadUrl || "");
  return dl.watchUrl || "";
}

function setPlayerBoxAspect(ratio) {
  const wrap = document.querySelector(".player-frame-wrap");
  if (!wrap) return;
  if (ratio && ratio > 0 && isFinite(ratio)) {
    wrap.style.paddingTop = "0";
    wrap.style.aspectRatio = String(Math.min(6, Math.max(0.25, ratio)));
  } else {
    wrap.style.removeProperty("aspect-ratio");
    wrap.style.removeProperty("padding-top");
  }
}
/* --- CONTINUE WATCHING + PLAYER UX + FUZZY SEARCH HELPERS --- */
function normTxt(s) { return String(s || "").toLowerCase().replace(/\s+/g, " ").trim(); }
function lev1(a, b) {
  if (a === b) return true;
  if (a.length < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0, j = 0, diff = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    diff++; if (diff > 1) return false;
    if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; }
  }
  if (i < a.length || j < b.length) diff++;
  return diff <= 1;
}
const PROGRESS_KEY = "camaflix_progress_v1";
let __lastSave = 0;
function loadProgressMap() { try { return JSON.parse(localStorage.getItem(PROGRESS_KEY)) || {}; } catch (e) { return {}; } }
function saveProgress(title, pos, dur) {
  if (!title || !pos || !dur || dur < 60) return;
  const ratio = pos / dur;
  if (ratio < 0.02 || ratio > 0.95) return;
  const now = Date.now();
  if (now - __lastSave < 5000) return;
  __lastSave = now;
  try {
    const map = loadProgressMap();
    map[title] = { p: Math.floor(pos), d: Math.floor(dur), ts: now };
    const keys = Object.keys(map);
    if (keys.length > 40) keys.sort((a, b) => (map[a].ts || 0) - (map[b].ts || 0)).slice(0, keys.length - 40).forEach(k => delete map[k]);
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(map));
  } catch (e) {}
}
function getProgress(title) { if (!title) return null; const e = loadProgressMap()[title]; return e || null; }
function clearProgress(title) { try { const map = loadProgressMap(); delete map[title]; localStorage.setItem(PROGRESS_KEY, JSON.stringify(map)); } catch (e) {} }
function armPlayerExtras(video) {
  if (!video || video.__extrasArmed) return;
  video.__extrasArmed = true;
  video.addEventListener("loadedmetadata", () => {
    try {
      const t = currentMovie && currentMovie.title;
      const e = getProgress(t);
      if (e && e.d && e.p > 15 && e.p / e.d < 0.95 && video.duration && Math.abs(video.duration - e.d) / e.d < 0.2) video.currentTime = Math.max(0, e.p - 5);
    } catch (err) {}
  });
  video.addEventListener("timeupdate", () => { try { saveProgress(currentMovie && currentMovie.title, video.currentTime, video.duration); } catch (err) {} });
  video.addEventListener("ended", () => { try { clearProgress(currentMovie && currentMovie.title); } catch (err) {} });
  let lastTap = 0, lastX = 0, pulse = null;
  const seekBy = (s) => {
    if (!isFinite(video.duration)) return;
    video.currentTime = Math.min(Math.max(0, video.currentTime + s), video.duration || 0);
    if (pulse) pulse.remove();
    pulse = document.createElement("span");
    pulse.className = "seek-pulse";
    pulse.style[s < 0 ? "left" : "right"] = "12%";
    pulse.textContent = s > 0 ? "+10s" : "-10s";
    if (video.parentElement) video.parentElement.appendChild(pulse);
    setTimeout(() => { if (pulse) { pulse.remove(); pulse = null; } }, 600);
  };
  video.addEventListener("touchend", (ev) => {
    const now = Date.now();
    const x = (ev.changedTouches && ev.changedTouches[0] && ev.changedTouches[0].clientX) || 0;
    const rect = video.getBoundingClientRect();
    if (now - lastTap < 350 && Math.abs(x - lastX) < 80) {
      const third = rect.width / 3;
      if (x - rect.left < third) seekBy(-10);
      else if (x - rect.left > third * 2) seekBy(10);
      lastTap = 0;
    } else { lastTap = now; lastX = x; }
  }, { passive: true });
  video.addEventListener("dblclick", (ev) => {
    const rect = video.getBoundingClientRect();
    const third = rect.width / 3;
    if (ev.clientX - rect.left < third) seekBy(-10);
    else if (ev.clientX - rect.left > third * 2) seekBy(10);
  });
  let stallTimer = null, stallPos = -1;
  const clearStall = () => { clearTimeout(stallTimer); stallTimer = null; };
  video.addEventListener("waiting", () => {
    clearStall();
    stallPos = video.currentTime;
    stallTimer = setTimeout(() => {
      if (video.paused || video.ended || video.seeking) return;
      if (Math.abs(video.currentTime - stallPos) > 0.5) return;
      if ((video.__stallFixes || 0) >= 2) return;
      video.__stallFixes = (video.__stallFixes || 0) + 1;
      const base = String(video.currentSrc || "").split("#")[0];
      if (!base || !isDirectFileUrl(base)) return;
      const t = Math.max(0, Math.floor(video.currentTime));
      video.src = base + "#t=" + t;
      try { video.play(); } catch (e) {}
    }, 9000);
  });
  ["playing", "pause", "ended", "seeking"].forEach(evName => video.addEventListener(evName, clearStall));
  video.addEventListener("playing", () => { video.__stallFixes = 0; });
}
function renderResumeRow() {
  const head = document.getElementById("resumeHead");
  const row = document.getElementById("homeRowResume");
  if (!head || !row) return;
  const map = loadProgressMap();
  const entries = Object.keys(map)
    .map(t => ({ t, e: map[t], m: MOVIES.find(x => x.title === t) }))
    .filter(x => x.m && x.e && x.e.d && x.e.p > 15 && x.e.p / x.e.d < 0.95)
    .sort((a, b) => (b.e.ts || 0) - (a.e.ts || 0))
    .slice(0, 12);
  if (!entries.length) { head.style.display = "none"; row.style.display = "none"; row.innerHTML = ""; return; }
  head.style.display = ""; row.style.display = "";
  row.innerHTML = entries.map(x => {
    const pct = Math.min(100, Math.round((x.e.p / x.e.d) * 100));
    const mins = Math.max(1, Math.round((x.e.d - x.e.p) / 60));
    return `<div class="resume-wrap">${rowCard(x.m)}<div class="resume-bar"><i style="width:${pct}%"></i></div><small style="color:#888;font-size:11px">${pct}% • ${mins} min left</small></div>`;
  }).join("");
}
function renderRelated() {
  const head = document.getElementById("relatedHead");
  const row = document.getElementById("relatedRow");
  if (!head || !row || !currentMovie) return;
  const cur = currentMovie;
  const genres = movieGenreList(cur).map(g => String(g).toLowerCase());
  const score = m => {
    if (m.title === cur.title) return -1;
    let s = 0;
    movieGenreList(m).forEach(g => { if (genres.includes(String(g).toLowerCase())) s += 2; });
    if (sameName(m.dubber, cur.dubber)) s += 1;
    if (normTxt(m.country) && normTxt(m.country) === normTxt(cur.country)) s += 1;
    return s;
  };
  const rel = MOVIES.map(m => ({ m, s: score(m) })).filter(x => x.s >= 2).sort((a, b) => b.s - a.s).slice(0, 12).map(x => x.m);
  const side = document.getElementById("relatedSideList");
  const sideCol = document.getElementById("watchSideCol");
  if (!rel.length) {
    head.style.display = "none"; row.style.display = "none"; row.innerHTML = "";
    if (side) side.innerHTML = "";
    if (sideCol) sideCol.style.display = "none";
    return;
  }
  head.style.display = ""; row.style.display = "";
  row.innerHTML = rel.map(m => rowCard(m)).join("");
  if (side) side.innerHTML = rel.map(m => sideItem(m)).join("");
  if (sideCol) sideCol.style.display = "";
}
function sideItem(m) {
  const safeTitle = (m.title || "").replace(/'/g, "\\'");
  let redInfo = "";
  if (m.comingSoon || m.coming_soon) redInfo = "Coming Soon";
  else if (m.type === "series") redInfo = m.genre || "Series";
  else if (getMovieParts(m)) redInfo = partCountFor(m) === 2 ? "Part A & B" : partCountFor(m) + " Parts";
  else redInfo = m.genre || "";
  const badgeCls = (m.comingSoon || m.coming_soon) ? "side-badge soon" : "side-badge";
  const ago = m.created_at ? timeAgo(m.created_at) : "";
  const sub = (m.dubber ? "<b>" + escapeHtml(m.dubber) + "</b>" : "") + (ago ? (m.dubber ? " • " : "") + ago : "");
  return '<a class="side-card" href="' + watchPathFor(m, 1) + '">' +
    '<span class="side-poster"><img src="' + posterUrl(m.img, 400) + '" alt="' + escapeHtml(m.title) + '" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster(\'' + safeTitle + '\')">' +
    (redInfo ? '<span class="' + badgeCls + '">' + escapeHtml(redInfo) + "</span>" : "") + "</span>" +
    '<b class="side-title">' + escapeHtml(m.title) + "</b>" +
    (sub ? '<small class="side-sub">' + sub + "</small>" : "") +
  "</a>";
}
const SEARCH_HIST_KEY = "camaflix_search_history_v1";
function searchHistory() { try { return JSON.parse(localStorage.getItem(SEARCH_HIST_KEY)) || []; } catch (e) { return []; } }
function rememberSearch() {
  try {
    const el = document.getElementById("globalSearch");
    const q = normTxt(el ? el.value : "");
    if (!q || q.length < 2) return;
    let h = searchHistory();
    h = [q].concat(h.filter(x => x !== q)).slice(0, 8);
    localStorage.setItem(SEARCH_HIST_KEY, JSON.stringify(h));
  } catch (e) {}
}
function useHistoryChip(q) {
  const inp = document.getElementById("globalSearch");
  if (inp) { inp.value = q; globalFilter(); try { inp.focus(); } catch (e) {} }
}
function searchScore(m, q) {
  const t = normTxt(m.title), qq = normTxt(q);
  if (t === qq) return 0;
  if (t.startsWith(qq)) return 1;
  if (t.includes(qq)) return 2;
  return 3;
}
function armSeekRecovery(video, srcBase) {
  const base = String(srcBase || "").split("#")[0];
  video.onseeking = function() {
    clearTimeout(video.__seekTimer);
    video.__seekTarget = video.currentTime;
    video.__seekTimer = setTimeout(function() {
      if (!video || !video.seeking) return;
      const t = video.__seekTarget || 0;
      if ((video.__seekFixes || 0) >= 2) {
        clearTimeout(video.__seekTimer);
        try { video.pause(); } catch (e) {}
        return;
      }
      video.__seekFixes = (video.__seekFixes || 0) + 1;
      video.src = base + "#t=" + Math.max(0, Math.floor(t));
      try { video.play(); } catch (e) {}
    }, 4000);
  };
  video.onseeked = function() { clearTimeout(video.__seekTimer); };
  /* Mid-playback buffer watchdog: if waiting too long without progress, reload at same position (max 2 fixes) */
  video.__stallSince = 0;
  video.addEventListener("playing", function() { video.__stallSince = 0; });
  video.addEventListener("timeupdate", function() { video.__stallSince = 0; });
  video.addEventListener("waiting", function() {
    if (video.__stallSince) return;
    video.__stallSince = Date.now();
    setTimeout(function() {
      if (!video || video.seeking || !video.__stallSince) return;
      if (Date.now() - video.__stallSince < 12000) return;
      if ((video.__stallFixes || 0) >= 2) return;
      video.__stallFixes = (video.__stallFixes || 0) + 1;
      video.__stallSince = 0;
      const t = video.currentTime;
      video.src = base + "#t=" + Math.max(0, Math.floor(t));
      try { video.play(); } catch (e) {}
    }, 12500);
  });
}
function stopDirectVideo() {
  const v = document.getElementById("driveVideo");
  if (v) { v.onloadedmetadata = null; v.onerror = null; v.onseeking = null; v.onseeked = null; clearTimeout(v.__seekTimer); v.__seekFixes = 0; try { v.pause(); } catch (e) {} v.removeAttribute("src"); try { v.load(); } catch (e) {} v.style.display = "none"; }
  setPlayerBoxAspect(0);
}
function setPlayerSrc(u) {
  const final = playerSrc(u);
  const iframe = document.getElementById("drivePlayer");
  const video = document.getElementById("driveVideo");
  const bar = document.getElementById("playerHelpBar");
  if (bar) bar.style.display = STREAM_HOST_HELP.test(final) ? "flex" : "none";
  if (!iframe) return;
  if (final && video && isDirectFileUrl(final)) {
    video.style.display = "block";
    video.onloadedmetadata = function() {
      const w = video.videoWidth || 0, h = video.videoHeight || 0;
      setPlayerBoxAspect(w && h ? w / h : 0);
      video.__seekFixes = 0;
    };
    video.onerror = function() {
      video.onloadedmetadata = null; video.onerror = null;
      video.removeAttribute("src"); video.style.display = "none";
      setPlayerBoxAspect(0);
      iframe.src = final;
    };
    setPlayerBoxAspect(0);
    armSeekRecovery(video, final);
    armPlayerExtras(video);
    video.src = final;
    iframe.removeAttribute("src");
  } else if (final && /^https?:/i.test(final)) {
    /* UNIVERSAL LINK RESPONDER: EVERY link is transformed into its embedded form
       and played right here in the page player — no "open in new tab" fallback. */
    stopDirectVideo();
    iframe.src = final;
  } else {
    stopDirectVideo();
    iframe.removeAttribute("src");
  }
}

function parseUniversalLink(rawInput) {
  const input = absoluteUrl((rawInput || "").trim());
  if (!input) return { watchUrl: "", downloadUrl: "" };
  
  // Google Drive
  const driveMatch = input.match(/\/d\/([a-zA-Z0-9_-]+)/) || input.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (driveMatch) {
    const fileId = driveMatch[1];
    return { 
      watchUrl: `https://drive.google.com/file/d/${fileId}/preview`, 
      downloadUrl: `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t` 
    };
  }

  // Mega.nz
  if (input.includes("mega.nz")) {
    let embedUrl = input;
    if (input.includes("/file/")) {
      embedUrl = input.replace("mega.nz/file/", "mega.nz/embed/");
    } else if (input.includes("mega.nz/#!")) {
      embedUrl = input.replace("mega.nz/#!", "mega.nz/embed/#!");
    }
    return { watchUrl: embedUrl, downloadUrl: input };
  }

  // MediaFire — download host only; a landing page must never go into the player
  if (input.includes("mediafire.com")) {
    return { watchUrl: "", downloadUrl: input };
  }

  // Telegram
  if (input.includes("t.me/") || input.includes("telegram.org")) {
    const clean = input.split("?")[0];
    return { watchUrl: `${clean}?embed=1&userpic=false&dark=1`, downloadUrl: input };
  }

  // hgcloud.to / hanerix.com / hqcloud.to (same host; page URL -> /e/ embed for the player)
  const hg = input.match(STREAM_HOST_EMBED);
  if (hg) {
    return { watchUrl: `https://hgcloud.to/e/${hg[1]}`, downloadUrl: "" };
  }

  // VSEmbed — watch: /e/{id} or /watch/{id}; download: /download/{id}
  const vs = input.match(/vsembed\.com\/(?:e|watch|embed|download)\/([a-zA-Z0-9_-]+)/i);
  if (vs) {
    return {
      watchUrl: `https://vsembed.com/e/${vs[1]}`,
      downloadUrl: `https://vsembed.com/download/${vs[1]}`
    };
  }

  // Any other direct video URL (mp4, m3u8, embed iframe) — only direct video
  // files count as downloadable; watch-only embeds get no Download button
  return { watchUrl: input, downloadUrl: isDirectFileUrl(input) ? input : "" };
}

function partWatchableUrl(p) {
  if (!p) return "";
  const direct = (p.watchUrl || p.url || "").trim();
  if (direct) return direct;
  return parseUniversalLink((p.downloadUrl || p.dl || "")).watchUrl || "";
}
function showNoWatchPlaceholder(context) {
  stopDirectVideo();
  const iframe = document.getElementById("drivePlayer");
  if (iframe) iframe.removeAttribute("src");
  const msg = document.getElementById("noWatchMsg");
  if (msg) msg.innerText = context || "Watch link not added yet — use the Download button below.";
  const box = document.getElementById("noWatchBox");
  if (box) box.style.display = "flex";
  const s2 = document.getElementById("serverBtn2");
  if (s2) s2.style.display = "none";
  const s1 = document.getElementById("serverBtn1");
  if (s1) s1.style.display = "none";
}
function hideNoWatchPlaceholder() {
  const box = document.getElementById("noWatchBox");
  if (box) box.style.display = "none";
}
function trailerFallbackUrl(m) {
  return ((m && (m.trailer || m.trailerUrl)) || "").trim();
}

/* --- SERIES EPISODE LAYOUT + NEW TAGS + HOME NOTIFICATION BANNER --- */
function movieIsFresh(m) {
  const t = Date.parse(m && (m.created_at || m.added_at) || "");
  return !!t && Date.now() - t < 7 * 86400000;
}
function epIsNew(ep) {
  const t = ep && ep.added_at ? Date.parse(ep.added_at) : 0;
  return !!t && Date.now() - t < 7 * 86400000;
}
function epDlRaw(ep) {
  return (ep.dl ? parseUniversalLink(ep.dl).downloadUrl : "") || ep.downloadUrl || parseUniversalLink(ep.url || "").downloadUrl || "";
}
function epDownloadUrl(idx) {
  const ep = currentMovie && Array.isArray(currentMovie.episodes) ? currentMovie.episodes[idx] : null;
  if (!ep) return "#";
  return buildDownloadUrl(epDlRaw(ep), `${currentMovie.title}-Ep${ep.num || idx + 1}-Camaflix.mp4`);
}
function epRowHtml(ep, idx) {
  const isNew = epIsNew(ep);
  const hasDl = !!epDlRaw(ep);
  return `<div class="ep-item ${idx === currentEpIndex ? 'active' : ''}" onclick="playEpisode(${idx}, this)">
    <span class="ep-name">${escapeHtml(ep.title || ("Episode " + (idx + 1)))}${isNew ? ' <span class="ep-new">NEW</span>' : ""}</span>
    <span class="ep-actions">
      <button class="ep-watch" type="button" onclick="event.stopPropagation();playEpisode(${idx}, this.closest('.ep-item'))">▶ Watch</button>
      ${hasDl ? `<button class="ep-dl" type="button" onclick="event.stopPropagation();downloadEpisode(${idx})">⬇ Download</button>` : ""}
    </span>
  </div>`;
}
let NOTIFS = [];
async function loadNotificationsFromCloud() {
  let rows = [];
  if (_supabase) {
    try {
      const { data, error } = await _supabase.from('notifications').select('*').order('id', { ascending: false }).limit(6);
      if (!error && Array.isArray(data)) rows = data;
    } catch (e) {}
  }
  if (!rows.length) {
    try { rows = JSON.parse(localStorage.getItem("camaflix_notifs_v1")) || []; } catch (e) {}
  }
  const weekAgo = Date.now() - 7 * 86400000;
  NOTIFS = rows.filter(n => { const t = n.created_at ? Date.parse(n.created_at) : 0; return !!t && t > weekAgo; });
  renderHomeNotifs();
}
function renderHomeNotifs() {
  const wrap = document.getElementById("homeNotifs");
  if (!wrap) return;
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem("camaflix_notifs_seen_v1")) || []; } catch (e) {}
  const items = NOTIFS.filter(n => !seen.includes(n.id));
  if (!items.length) { wrap.innerHTML = ""; return; }
  wrap.innerHTML = items.slice(0, 2).map(n => {
    const mov = MOVIES.find(x => x.title === n.movie);
    const pic = (mov && mov.img)
      ? `<div class="notif-poster-wrap"><img class="notif-poster" src="${posterUrl(mov.img, 300)}" alt="${escapeHtml(n.movie || "New movie")}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'"></div>`
      : ``;
    return `
    <div class="notif-banner">
      ${pic}
      <div class="notif-content">
        <div class="notif-header">
          <svg class="notif-bell" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22c1.1 0 2-.9 2-2h-4c0 1.1.9 2 2 2zm6-6v-5c0-3.07-1.63-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.64 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z"/></svg>
          <div class="notif-title">New <span>${/new episode|📺/i.test(n.text || "") ? "Episode Added!" : "Movie Added!"}</span></div>
        </div>
        <div class="notif-desc"><strong>${escapeHtml(n.movie || "New on Camaflix")}</strong> — ${escapeHtml(n.text || "")}</div>
        ${n.movie ? `<button class="notif-watch" onclick="openMovie('${(n.movie || "").replace(/'/g, "\\'")}')">▶ Watch Now</button>` : ""}
      </div>
      <button class="notif-close" title="Dismiss" aria-label="Close notification" onclick="dismissNotification(${n.id})">✕</button>
    </div>`;
  }).join("");
}

function dismissNotification(id) {
  let seen = [];
  try { seen = JSON.parse(localStorage.getItem("camaflix_notifs_seen_v1")) || []; } catch (e) {}
  seen.push(id);
  try { localStorage.setItem("camaflix_notifs_seen_v1", JSON.stringify(seen)); } catch (e) {}
  NOTIFS = NOTIFS.filter(n => n.id !== id);
  renderHomeNotifs();
}
const TRAILERS_SITE_URL = "https://camaflixtraillers.vercel.app";
function visitTrailersPromo() {
  window.open(TRAILERS_SITE_URL, "_blank");
}
function dismissTrailersPromo(e) {
  e.stopPropagation();
  try { localStorage.setItem("camaflix_promo_hidden_v1", "1"); } catch (e) {}
  const p = document.getElementById("trailersPromo");
  if (p) p.style.display = "none";
}
async function pushNotification(text, movieTitle) {
  const note = { text, movie: movieTitle || "", created_at: new Date().toISOString() };
  try {
    const loc = JSON.parse(localStorage.getItem("camaflix_notifs_v1")) || [];
    loc.unshift({ id: Date.now(), ...note });
    localStorage.setItem("camaflix_notifs_v1", JSON.stringify(loc.slice(0, 10)));
  } catch (e) {}
  if (_supabase) {
    try {
      const { error } = await _supabase.from('notifications').insert([note]);
      if (error) console.warn("Notification save skipped:", error.message);
    } catch (e) {}
  }
  loadNotificationsFromCloud();
}

function partLetter(i) {
  return "ABCDEFGHIJKLMNOPQRSTUVWXYZ"[i] || String(i + 1);
}
function partIndex(letter) {
  return "ABCDEFGHIJKLMNOPQRSTUVWXYZ".indexOf(String(letter || "").toUpperCase());
}
function partCountFor(m) {
  const l = getMoviePartsList(m);
  return l ? l.length : 0;
}
function getMoviePartsList(m) {
  if (!m || m.type !== "movie") return null;
  if (Array.isArray(m.partList) && m.partList.length >= 2) return m.partList;
  if (Array.isArray(m.episodes) && m.episodes.length >= 2 && (String(m.episodes[0].part || "") === "A" || String(m.episodes[0].part || "") === "1" || m.episodes[0].part === 1)) {
    return m.episodes;
  }
  if (m.partA && m.partB) {
    return [m.partA, m.partB];
  }
  return null;
}
function getMovieParts(m) {
  const list = getMoviePartsList(m);
  return list ? { partA: list[0], partB: list[1], list } : null;
}

function getVipUrls(m) {
  if (!m) return [];
  const raw = String(m.vipUrl || m.vip_url || "");
  return raw.split(/\n+|\s*\|\s*/).map(s => s.trim()).filter(Boolean);
}

function vipSplitHtml(m) {
  const vips = getVipUrls(m);
  if (!vips.length) return "";
  let labels = [];
  const parts = getMovieParts(m);
  if (parts) {
    labels = parts.list.map((_, i) => `Part ${partLetter(i)}`);
  } else if (m.type === "series" && Array.isArray(m.episodes) && m.episodes.length) {
    labels = m.episodes.map((_, i) => `Ep ${i + 1}`);
  } else {
    labels = ["Full"];
  }
  const shown = labels.map((lb, i) => {
    const ok = i < vips.length;
    return ok
      ? `<span style="white-space:nowrap"><a href="${escapeHtml(absoluteUrl(vips[i]))}" target="_blank" style="color:#25D366;text-decoration:none">${lb} ✔</a></span>`
      : `<span style="white-space:nowrap;color:#ff5555">${lb} ✖</span>`;
  }).join(" · ");
  const missing = labels.length - vips.length;
  const warn = missing > 0 ? ` <b style="color:#ff5555">${missing} missing</b>` : ` <span style="color:#25D366">✔ complete</span>`;
  return `<div style="font-size:11px;color:#999;margin-top:2px">👑 VIP ${vips.length}/${labels.length}${warn}: ${shown}</div>`;
}

function logActivity(text) {
  ADMIN_LOGS.unshift({text, date: new Date().toLocaleString()});
  if(ADMIN_LOGS.length > 50) ADMIN_LOGS.pop();
}

async function uploadPosterFile(file) {
  if (!file) return;
  if (!file.type || file.type.indexOf("image/") !== 0) { alert("Please choose an image file (jpg, png, webp...)."); return; }
  const status = document.getElementById("qPosterUploadStatus");
  try {
    if (status) status.innerText = "⏳ Processing image...";
    const blob = await compressPoster(file);
    if (!_supabase) { alert("Cloud is not connected. Please paste a poster image link instead."); if (status) status.innerText = ""; return; }
    if (status) status.innerText = "↑ Uploading...";
    const ext = ((file.name || "").split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "") || "jpg";
    const path = "poster-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8) + "." + ext;
    const { error } = await _supabase.storage.from("posters").upload(path, blob, { contentType: "image/jpeg", upsert: true });
    if (error) { alert("Poster Upload Error: " + error.message); if (status) status.innerText = ""; return; }
    const { data } = _supabase.storage.from("posters").getPublicUrl(path);
    if (!data || !data.publicUrl) { alert("Poster uploaded but the public URL could not be generated. Paste a link instead."); if (status) status.innerText = ""; return; }
    document.getElementById("qPoster").value = data.publicUrl;
    if (status) status.innerText = "✅ Poster uploaded!";
  } catch (e) {
    alert("Poster Upload Error: " + ((e && e.message) || "Could not process the image."));
    if (status) status.innerText = "";
  }
}

function compressPoster(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const maxW = 480;
      const scale = Math.min(1, maxW / img.width);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      canvas.toBlob(b => b ? resolve(b) : reject(new Error("Could not process image.")), "image/jpeg", 0.82);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read that image.")); };
    img.src = url;
  });
}

function handlePosterPaste(e) {
  const items = ((e.clipboardData || window.clipboardData) && (e.clipboardData || window.clipboardData).items) || [];
  for (const it of items) {
    if (it.type && it.type.indexOf("image/") === 0) {
      e.preventDefault();
      uploadPosterFile(it.getAsFile());
      return;
    }
  }
}

/* CARD PRESS TRANSITION + REAL WATCH LINKS (shows in Chrome history) */
function movieSlugFor(t){return String(t||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");}
function watchPathFor(m, epNum){
  const slug = movieSlugFor(m && m.title);
  const hasParts = !!getMovieParts(m);
  const isTv = !hasParts && ((m && m.type === "series") || (Array.isArray(m && m.episodes) && m.episodes.length > 0));
  if (isTv) {
    const n = (epNum && epNum > 0) ? epNum : (m.episodes && m.episodes[0] ? (m.episodes[0].num || 1) : 1);
    return "/watch/tv/" + slug + "/1/" + n;
  }
  return "/watch/movie/" + slug;
}
function pressCardExit(href){
  try{
    if(!href)return;
    if(window.__cfNavPending)return;
    window.__cfNavPending=true;
    document.body.classList.add("fx-leaving");
    try{window.location.href=href;}catch(e){}
    setTimeout(function(){ window.__cfNavPending=false; },400);
  }catch(e){try{window.location.href=href;}catch(e2){}}
}

document.addEventListener("click",function(e){
  if(e.target&&e.target.closest&&e.target.closest("[data-fav]"))return;
  const card=e.target&&e.target.closest?e.target.closest("a.card,a.row-card,a.search-hit"):null;
  if(!card)return;
  const href=card.getAttribute("href")||"";
  if(!href||href.charAt(0)==="#")return;
  card.classList.add("is-pressed");
  pressCardExit(card.href);
},true);
window.addEventListener("pageshow",function(){
  try{
    document.body.classList.remove("fx-leaving");
    document.querySelectorAll(".is-pressed").forEach(function(el){el.classList.remove("is-pressed");});
    window.__cfNavPending=false;
  }catch(e){}
});
/* STRONG DOWNLOAD BUTTON: direct MP4 links download automatically (no new tab) */
function markDl(btn,rawUrl,fname){
  if(!btn)return;
  const u=buildDownloadUrl(absoluteUrl(rawUrl||""),fname);
  btn.setAttribute("href",u||"#");
  btn.setAttribute("data-dl","1");
  btn.setAttribute("data-url",u||"#");
  btn.setAttribute("data-filename",fname||"Camaflix-Download.mp4");
}
function isDirectFileUrl(u){
  const s=String(u||"").toLowerCase();
  if(/\.(mp4|mkv|webm|mov|avi|m4v|mp3|m4a|aac|ogg|wav|3gp|ts)(\?|#|$)/.test(s))return true;
  return s.indexOf("drive.usercontent.google.com/download")!==-1;
}
function downloadAnchor(href,filename){
  const a=document.createElement("a");
  a.href=href;
  if(filename)a.setAttribute("download",filename);
  a.rel="noopener";a.style.display="none";
  document.body.appendChild(a);a.click();
  setTimeout(function(){try{a.remove();}catch(e){}},20000);
}
function proxyDownload(u,fname){
  try{
    const fr=document.createElement("iframe");
    fr.style.display="none";
    fr.src="/api/download?u="+encodeURIComponent(u)+"&f="+encodeURIComponent(fname||"Camaflix-Download.mp4");
    document.body.appendChild(fr);
    setTimeout(function(){try{fr.remove();}catch(e){}},600000);
  }catch(e){try{window.open(u,"_blank");}catch(e2){}}
}
function downloadFile(url,fname){
  const u=absoluteUrl(String(url||"").trim());
  if(!u||u==="#")return;
  if(!isDirectFileUrl(u)){window.open(u,"_blank");return;}
  let so=false;
  try{so=new URL(u,window.location.href).origin===window.location.origin;}catch(e){}
  if(so)downloadAnchor(u,fname||"Camaflix-Download.mp4");
  else proxyDownload(u,fname||"Camaflix-Download.mp4");
}
function downloadEpisode(idx){
  const ep=currentMovie&&Array.isArray(currentMovie.episodes)?currentMovie.episodes[idx]:null;
  if(!currentMovie||!ep)return;
  downloadFile(epDownloadUrl(idx),currentMovie.title+"-Ep"+(ep.num||idx+1)+"-Camaflix.mp4");
}
document.addEventListener("click",function(e){
  const el=e.target&&e.target.closest?e.target.closest("[data-dl]"):null;
  if(!el)return;
  e.preventDefault();e.stopImmediatePropagation();
  downloadFile(el.getAttribute("data-url")||el.getAttribute("href")||"",el.getAttribute("data-filename")||"");
},true);

/* ---------------- MY LIST (FAVORITES) ---------------- */
const FAV_KEY = "camaflix_favorites_v1";
let favSet = (function(){try{const raw=JSON.parse(localStorage.getItem(FAV_KEY)||"[]");return new Set(Array.isArray(raw)?raw.map(String):[]);}catch(e){return new Set();}})();
function saveFavs(){try{localStorage.setItem(FAV_KEY,JSON.stringify([...favSet]));}catch(e){}}
function toggleFav(title,ev){
  if(ev){try{ev.preventDefault();ev.stopPropagation();}catch(e0){}}
  const t=String(title||"");if(!t)return false;
  if(favSet.has(t))favSet.delete(t);else favSet.add(t);
  saveFavs();syncFavMarks();paintFavBadge();
  const el=ev&&ev.currentTarget;
  if(el&&el.classList){el.classList.add("pop");setTimeout(function(){el.classList.remove("pop");},340);}
  return favSet.has(t);
}
function syncFavMarks(){
  try{
    document.querySelectorAll("[data-fav]").forEach(function(el){
      const on=favSet.has(el.getAttribute("data-fav"));
      el.classList.toggle("on",on);
      el.textContent=on?"\u2665":"\u2661";
      el.setAttribute("aria-pressed",on?"true":"false");
    });
  }catch(e){}
}
function paintFavBadge(){
  document.querySelectorAll(".favCountBadge").forEach(function(el){el.innerText=favSet.size;});
}
function renderFavorites(){
  const grid=document.getElementById("favGrid");if(!grid)return;
  const list=MOVIES.filter(m=>favSet.has(m.title));
  grid.innerHTML=list.length?list.map(card).join(""):`<div class="empty-state" style="grid-column:1/-1">♥ No favourites yet. Tap the ♡ heart on a movie you love to add it here.</div>`;
  paintFavBadge();syncFavMarks();
}
/* keep hearts in sync across every re-render (mutation-safe, debounced) */
(function(){
  if(window.__cfFavSync)return;window.__cfFavSync=true;
  let favT=null;
  try{new MutationObserver(function(){clearTimeout(favT);favT=setTimeout(syncFavMarks,50);}).observe(document.body,{childList:true,subtree:true});}catch(e){}
  document.addEventListener("DOMContentLoaded",syncFavMarks);
})();
/* ---------------- NETFLIX-STYLE TOP 10 RANK ROW ---------------- */
function rankCard(m,n){
  try{
    return rowCard(m).replace('class="row-card"','class="row-card rank-card"',1).replace('<span class="card-poster">',`<span class="rank-num">${n}</span>`+'<span class="card-poster">',1);
  }catch(e){return "";}
}

function rowCard(m) {
  const safeTitle = (m.title || "").replace(/'/g, "\\'");
  const fresh = movieIsFresh(m);
  let meta = "";
  if (m.comingSoon || m.coming_soon) {
    meta = `${m.year} • ${m.country || "Rwanda"}${m.genre ? " • " + m.genre : ""} • <span class="meta-red">Coming Soon</span>`;
  } else if (m.type === "series") {
    meta = `${m.year} • ${m.country || "Rwanda"}${m.genre ? " • <span class=\"meta-red\">" + m.genre + "</span>" : ""}`;
  } else if (getMovieParts(m)) {
    meta = `${m.year} • ${m.country || "Rwanda"}${m.genre ? " • " + m.genre : ""} • <span class="meta-red">${partCountFor(m) === 2 ? "Part A & B" : partCountFor(m) + " Parts"}</span>`;
  } else if (m.genre) {
    meta = `${m.year} • ${m.country || "Rwanda"} • <span class="meta-red">${m.genre}</span>`;
  } else {
    meta = `${m.year} • ${m.country || "Rwanda"}`;
  }
  if (m.comingSoon || m.coming_soon) {
    return `<a class="row-card" href="${watchPathFor(m, 1)}">
    <span class="row-tag soon">⏳ COMING SOON</span>
    <span class="rating-badge">★ ${displayRating(m).avg}</span>
<span class="fav-btn" role="button" aria-label="Shyira kuri My List" data-fav="${escapeHtml(m.title).replace(/"/g, "&quot;")}" onclick="event.preventDefault();event.stopPropagation();toggleFav('${safeTitle}',event)">♡</span>
        <span class="card-poster"><img src="${posterUrl(m.img, 400)}" alt="${escapeHtml(m.title)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')"></span>
    <h4>${escapeHtml(m.title)}</h4>
    <p>${meta}</p>
    ${renderDubberBadge(m.dubber)}
  </a>`;
  }
  let tag = "";
  if (m.type === "series") {
    const n = Array.isArray(m.episodes) ? m.episodes.length : 0;
    tag = `<span class="row-tag series">${n ? n + (n === 1 ? " EPISODE" : " EPISODES") : "SERIES"}</span>`;
  } else if (getMovieParts(m)) {
    tag = `<span class="row-tag">${partCountFor(m) === 2 ? "PART A &amp; B" : partCountFor(m) + " PARTS"}</span>`;
  }
  return `<a class="row-card${fresh ? " fresh-card" : ""}" href="${watchPathFor(m, 1)}">
    ${fresh ? '<span class="row-tag new">NEW</span>' : ""}${tag}
    <span class="rating-badge">★ ${displayRating(m).avg}</span>
<span class="fav-btn" role="button" aria-label="Shyira kuri My List" data-fav="${escapeHtml(m.title).replace(/"/g, "&quot;")}" onclick="event.preventDefault();event.stopPropagation();toggleFav('${safeTitle}',event)">♡</span>
        <span class="card-poster"><img src="${posterUrl(m.img, 400)}" alt="${escapeHtml(m.title)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')"></span>
    <h4>${escapeHtml(m.title)}</h4>
    <p>${meta}</p>
    ${renderDubberBadge(m.dubber)}
  </a>`;
}

function card(m) {
  const safeTitle = (m.title || "").replace(/'/g, "\\'");
  const fresh = movieIsFresh(m);
  const parts = getMovieParts(m);
  if (m.comingSoon || m.coming_soon) {
    return `<a class="card" href="${watchPathFor(m, 1)}">
    <span class="${m.type === "series" ? "series-tag" : "part-tag"} soon">⏳ COMING SOON</span>
    <span class="rating-badge">★ ${displayRating(m).avg}</span>
<span class="fav-btn" role="button" aria-label="Shyira kuri My List" data-fav="${escapeHtml(m.title).replace(/"/g, "&quot;")}" onclick="event.preventDefault();event.stopPropagation();toggleFav('${safeTitle}',event)">♡</span>
        <span class="card-poster"><img src="${posterUrl(m.img, 400)}" alt="${m.title}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')"></span>
    <h3>${m.title}</h3>
    <p>${m.year} • ${m.country || "Rwanda"}${m.genre ? " • " + m.genre : ""} • <span class="meta-red">Coming Soon</span></p>
    ${renderDubberBadge(m.dubber)}
  </a>`;
  }
  let tag = "";
  if (m.type === "series") {
    const n = Array.isArray(m.episodes) ? m.episodes.length : 0;
    tag = `<span class="series-tag">${n ? n + (n === 1 ? " Episode" : " Episodes") : "SERIES"}</span>`;
  } else if (parts) {
    tag = `<span class="part-tag">${parts.list.length === 2 ? "PART A & B" : parts.list.length + " PARTS"}</span>`;
  }
  let redInfo = "";
  if (m.type === "series") {
    redInfo = m.genre || "";
  } else if (parts) {
    redInfo = parts.list.length === 2 ? "Part A & B" : parts.list.length + " Parts";
  } else if (m.genre) {
    redInfo = m.genre;
  }
  return `<a class="card${fresh ? " fresh-card" : ""}" href="${watchPathFor(m, 1)}">
    ${fresh ? '<span class="row-tag new">NEW</span>' : ""}${tag}
    <span class="rating-badge">★ ${displayRating(m).avg}</span>
<span class="fav-btn" role="button" aria-label="Shyira kuri My List" data-fav="${escapeHtml(m.title).replace(/"/g, "&quot;")}" onclick="event.preventDefault();event.stopPropagation();toggleFav('${safeTitle}',event)">♡</span>
        <span class="card-poster"><img src="${posterUrl(m.img, 400)}" alt="${m.title}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safeTitle}')"></span>
    <h3>${m.title}</h3>
    <p>${m.year} • ${m.country || "Rwanda"}${m.genre && redInfo !== m.genre ? " • " + m.genre : ""}${redInfo ? " • <span class=\"meta-red\">" + redInfo + "</span>" : ""}</p>
    ${renderDubberBadge(m.dubber)}
  </a>`;
}

let currentMovieSort = "recent";
function renderMovies() {
  const g = document.getElementById("mGenre").value;
  const y = document.getElementById("mYear").value;
  const c = document.getElementById("mCountry").value;
  const d = document.getElementById("mDubber").value;
  
  let list = MOVIES.filter(m => 
    (!g || movieGenreList(m).some(x => x.toLowerCase() === g.toLowerCase())) && 
    (!y || String(m.year) === y) && 
    (!c || movieCountryList(m).some(x => x.toLowerCase() === c.toLowerCase())) && 
    (!d || (m.dubber && sameName(m.dubber, d)))
  );
  if (activePageId() === "genrePage" && currentGenrePageName) {
    const gName = currentGenrePageName.toLowerCase();
    list = list.filter(m => movieGenreList(m).some(x => x.toLowerCase() === gName));
  }
  
  const pageId = activePageId();
  if (pageId === "series") list = list.filter(m => m.type === "series");
  else if (pageId === "movies") list = list.filter(m => m.type !== "series");
  if (currentMovieSort === "popular") list.sort((a, b) => (b.views || 0) - (a.views || 0));
  if (currentMovieSort === "rated") list.sort((a, b) => displayRating(b).avg - displayRating(a).avg);
  
  moviesFiltered = list;
  moviesShown = MOVIES_PAGE_SIZE;
  paintMovies();
  syncMoviesUrl();
}

const MOVIES_PAGE_SIZE = 24;
let moviesFiltered = [];
let moviesShown = MOVIES_PAGE_SIZE;

function paintMovies() {
  const shown = moviesFiltered.slice(0, moviesShown);
  document.getElementById("moviesGrid").innerHTML = moviesFiltered.length
    ? shown.map(card).join("") + (moviesFiltered.length > moviesShown ? `<button class="load-more" onclick="loadMoreMovies()">Load more ↓</button>` : "")
    : `<div class="empty-state">No movies found for this filter combination.<br><small style="color:#999">The catalog has ${MOVIES.length} titles — some filters don't match together (e.g. Series + a country that has no series yet).</small><br><button class="load-more" style="margin-top:14px" onclick="clearAllFilters()">✕ Clear all filters</button></div>`;
}

function loadMoreMovies() {
  moviesShown += MOVIES_PAGE_SIZE;
  paintMovies();
}

function viewAllMovies(sort) {
  if (sort === "series") { show("series"); return; }
  show("movies");
  const buttons = document.querySelectorAll("#moviesFilters button");
  let target = null;
  buttons.forEach(b => { const oc = (b.getAttribute && b.getAttribute("onclick")) || ""; if (oc.indexOf("sortMovies('" + sort + "'") !== -1) target = b; });
  sortMovies(sort, target);
}

function clearAllFilters() {
  ["mGenre","mYear","mCountry","mDubber"].forEach(id => {
    const sel = document.getElementById(id);
    if (sel) sel.value = "";
  });
  document.querySelectorAll("#moviesFilters button").forEach((b, i) => {
    b.classList.toggle("active", i === 0);
  });
  currentMovieSort = "recent";
  renderMovies();
}

function sortMovies(type, btn) {
  document.querySelectorAll("#moviesFilters button").forEach(b => b.classList.remove("active"));
  if(btn) btn.classList.add("active");
  currentMovieSort = type;
  renderMovies();
}

function filterSeriesTab() {
  show("series");
}

let currentGenrePageName = "";
let suspendedGenre = null;
function mountCatalog(mountId, mode) {
  const bar = document.getElementById("moviesFilters");
  const grid = document.getElementById("moviesGrid");
  const mount = document.getElementById(mountId);
  if (!mount || !bar || !grid) return;
  mount.appendChild(bar);
  mount.appendChild(grid);
  const gSel = document.getElementById("mGenre");
  const gWrap = document.getElementById("mGenreWrap");
  if (gSel && gWrap) {
    if (mode === "genre") {
      if (suspendedGenre === null) suspendedGenre = gSel.value;
      if (currentGenrePageName) {
        const opt = [...gSel.options].find(o => o.value.toLowerCase() === currentGenrePageName.toLowerCase());
        if (opt) gSel.value = opt.value;
      }
      gWrap.style.display = "none";
    } else {
      gWrap.style.display = "";
      if (suspendedGenre !== null) {
        const opt = [...gSel.options].find(o => o.value.toLowerCase() === String(suspendedGenre).toLowerCase());
        gSel.value = opt ? opt.value : "";
        suspendedGenre = null;
      }
    }
  }
  paintGenreChips();
}
function paintGenreChips() {
  const cur = activePageId() === "genrePage" ? String(currentGenrePageName || "").toLowerCase() : "";
  document.querySelectorAll(".gchipStrip").forEach(el => {
    el.innerHTML = allGenres().map(g => {
      const n = MOVIES.filter(m => movieGenreList(m).some(x => x.toLowerCase() === g.toLowerCase())).length;
      const safe = String(g).replace(/'/g, "\'");
      return `<button class="gchip${String(g).toLowerCase() === cur ? " active" : ""}" onclick="openGenrePage('${safe}')">${escapeHtml(g)}<span>${n}</span></button>`;
    }).join("");
  });
}
function closeGenreMenu() {
  const menu = document.getElementById("genreMenu");
  if (menu) menu.classList.remove("open");
  const btn = document.getElementById("genreMenuBtn");
  if (btn) btn.classList.remove("active");
}
function toggleGenreMenu(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById("genreMenu");
  if (!menu) return;
  const open = menu.classList.toggle("open");
  const btn = document.getElementById("genreMenuBtn");
  if (btn) btn.classList.toggle("active", open);
  if (open) paintGenreChips();
}
document.addEventListener("click", e => {
  const menu = document.getElementById("genreMenu");
  if (!menu || !menu.classList.contains("open")) return;
  if (menu.contains(e.target)) return;
  if (e.target && e.target.closest && e.target.closest("#genreMenuBtn")) return;
  closeGenreMenu();
});
document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    const menu = document.getElementById("genreMenu");
    closeGenreMenu();
  }
});
function openGenrePage(name) {
  const menu = document.getElementById("genreMenu");
  closeGenreMenu();
  const clean = String(name || "").trim();
  if (!clean) return;
  currentGenrePageName = clean;
  show("genrePage");
  const head = document.getElementById("genrePageHead");
  const sub = document.getElementById("genrePageSub");
  const n = MOVIES.filter(m => movieGenreList(m).some(x => x.toLowerCase() === clean.toLowerCase())).length;
  if (head) head.innerText = "🎭 " + clean;
  if (sub) sub.innerHTML = n + " title" + (n === 1 ? "" : "s") + " \u2022 <a onclick=\"show('movies')\" style=\"color:#ff4d4d;cursor:pointer;font-weight:800\">🎬 All Movies \u2192</a> \u2022 <a onclick=\"show('series')\" style=\"color:#ff4d4d;cursor:pointer;font-weight:800\">📺 Series \u2192</a>";
  renderMovies();
  paintGenreChips();
}
function updateGenreUrl() {
  const u = moviesUrlForFilters();
  if (window.location.pathname + window.location.search + (window.location.hash || "") !== u) history.pushState(null, "", u);
  document.title = moviesPageTitle();
}
function openGenreFromSlug(slug) {
  const clean = String(slug || "").replace(/^-+|-+$/g, "").toLowerCase();
  if (!clean) return false;
  const g = allGenres().find(x => movieSlugFor(x) === clean);
  if (!g) {
    let tries = 0;
    const iv = setInterval(() => {
      const gg = allGenres().find(x => movieSlugFor(x) === clean);
      if (gg || ++tries >= 5) { clearInterval(iv); if (gg) openGenrePage(gg); }
    }, 700);
    return false;
  }
  openGenrePage(g);
  return true;
}
const PAGE_TITLES={home:"Camaflix Films | Agasobanuye mu Kinyarwanda",movies:"All Movies Agasobanuye | Camaflix Films",series:"Series Agasobanuye | Camaflix Films",dubbers:"Abasobanuzi | Kinyarwanda Interpreters | Camaflix Films",about:"About Us | Camaflix Films",privacy:"Privacy Policy | Camaflix Films",terms:"Terms & Conditions | Camaflix Films",vip:"VIP Subscription | Camaflix Films",vipDash:"My VIP Dashboard | Camaflix Films",tournament:"\ud83c\udfc6 Weekend Tournament | Camaflix Films",watch:"Camaflix Films",favorites:"My List | Ibikundwe | Camaflix Films"};
function activePageId() { const el = document.querySelector(".page.active"); return el ? el.id : "home"; }
function moviesPageTitle() {
  const val = id => { const el = document.getElementById(id); return el ? (el.value || "").trim() : ""; };
  const g = val("mGenre"), y = val("mYear"), c = val("mCountry"), d = val("mDubber");
  const mid = activePageId();
  const onGenre = mid === "genrePage" && currentGenrePageName;
  const kind = mid === "series" ? "Series" : "Movies";
  const base = mid === "series" ? (PAGE_TITLES.series || "Series Agasobanuye | Camaflix Films") : PAGE_TITLES.movies;
  const sortLabel = currentMovieSort === "popular" ? "Most Popular " : currentMovieSort === "rated" ? "Top Rated " : "";
  const bits = [];
  if (onGenre) bits.push(currentGenrePageName + " Movies");
  else if (g) bits.push(g + " " + kind);
  if (y) bits.push(y);
  if (c) bits.push(c);
  if (d) bits.push(d);
  if (!bits.length) return sortLabel ? sortLabel + kind + " Agasobanuye | Camaflix Films" : base;
  return sortLabel + bits.join(" | ") + " Agasobanuye | Camaflix Films";
}
function moviesUrlForFilters() {
  const val = id => { const el = document.getElementById(id); return el ? (el.value || "").trim() : ""; };
  const p = new URLSearchParams();
  if (val("mGenre") && activePageId() !== "genrePage") p.set("genre", val("mGenre"));
  if (val("mYear")) p.set("year", val("mYear"));
  if (val("mCountry")) p.set("country", val("mCountry"));
  if (val("mDubber")) p.set("dubber", val("mDubber"));
  if (currentMovieSort && currentMovieSort !== "recent") p.set("sort", currentMovieSort);
  const qs = p.toString();
  const mid = activePageId();
  const hash = mid === "series" ? "#series" : mid === "genrePage" ? "#genre-" + (movieSlugFor(currentGenrePageName) || "page") : "#movies";
  return "/" + (qs ? "?" + qs : "") + hash;
}
function syncMoviesUrl() {
  try {
    const midNow = activePageId();
    if (midNow !== "movies" && midNow !== "series" && midNow !== "genrePage") return;
    const h = moviesUrlForFilters();
    if (window.location.pathname + window.location.search + (window.location.hash || "") !== h) history.replaceState(null, "", h);
    document.title = moviesPageTitle();
  } catch (e) {}
}
function applyFiltersFromUrl() {
  const p = new URLSearchParams(window.location.search || "");
  const map = { genre: "mGenre", year: "mYear", country: "mCountry", dubber: "mDubber" };
  let touched = false;
  Object.keys(map).forEach(k => {
    const v = (p.get(k) || "").trim();
    if (!v) return;
    const el = document.getElementById(map[k]);
    if (el) {
      const opt = [...el.options].find(o => (o.value || "").toLowerCase() === v.toLowerCase() || (o.text || "").toLowerCase() === v.toLowerCase());
      if (opt) { el.value = opt.value; touched = true; }
    }
  });
  const sort = (p.get("sort") || "").trim();
  if (["popular", "rated"].includes(sort)) {
    currentMovieSort = sort;
    const idx = { popular: 1, rated: 2 }[sort];
    document.querySelectorAll("#moviesFilters button").forEach((b, i) => b.classList.toggle("active", i === idx));
    touched = true;
  }
  if (touched) { renderMovies(); return true; }
  const q = (p.get("q") || "").trim();
  if (q) {
    const inp = document.getElementById("globalSearch");
    if (inp) { inp.value = q; toggleSearchBar(); }
    return true;
  }
  return false;
}
function updateDubberUrl() {
  const el = document.getElementById("dpName");
  const name = el ? el.innerText : "";
  const h = "/#dubber-" + (movieSlugFor(name) || "profile");
  if (window.location.pathname + window.location.hash !== h) history.pushState(null, "", h);
  document.title = name ? name + " | Abasobanuzi | Camaflix Films" : "Interpreter | Camaflix Films";
  try {
    const md = document.querySelector('meta[name="description"]');
    if (md && name) md.setAttribute("content", name + " \u2014 umusobanuzi w'amafilime mu Kinyarwanda kuri Camaflix Films. Reba filime ze zose kubuntu.");
    let canonical = document.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.rel = "canonical";
      document.head.appendChild(canonical);
    }
    canonical.href = "https://camaflix.vercel.app/dubber/" + (movieSlugFor(name) || "profile");
  } catch (eSeoDub) {}
}
function openDubberFromSlug(slug) {
  const clean = String(slug || "").replace(/^-+|-+$/g, "").toLowerCase();
  const d = DUBBERS.find(x => movieSlugFor(x.name) === clean);
  if (!d) {
    let t = 0;
    const iv = setInterval(() => {
      const dd = DUBBERS.find(x => movieSlugFor(x.name) === clean);
      if (dd || ++t >= 5) { clearInterval(iv); if (dd) openDubber(dd.name); }
    }, 700);
    return false;
  }
  openDubber(d.name);
  return true;
}
/* OWNER PORTAL — moved out of index.html so it never appears in the page
   source visitors see (Ctrl+U). The markup is injected into the DOM only at
   the moment an owner path opens it: the #owner-cama hash or 5 logo taps.
   Actions stay PIN-protected (unlockAdmin). */
const OWNER_PORTAL_HTML = `
<div id="ownerPortal" class="page">
  <div id="adminLockBox" class="admin-lock">
    <div style="font-size:34px;margin-bottom:8px">🔐</div>
    <h2>Owner Access</h2>
    <p style="color:#999;font-size:13px;margin-top:6px">Enter your private PIN to continue.</p>
    <input type="password" id="adminPinInput" placeholder="••••" onkeydown="if(event.key==='Enter')unlockAdmin()">
    <button class="watch" style="width:100%;justify-content:center" onclick="unlockAdmin()">Unlock</button>
    <p id="adminPinError" style="color:#ff4d4d;font-size:12px;margin-top:10px;display:none">Wrong PIN.</p>
  </div>

  <div id="adminDashboard" class="admin-wrap" style="display:none">
    <div class="admin-header">
      <div>
        <small style="color:#ff2d2d;font-weight:800;letter-spacing:1.5px">PRIVATE CONTROL PANEL</small>
        <h1 style="font-size:26px;margin-top:2px">CamaFlix Owner Portal</h1>
      </div>
      <div style="display:flex;gap:10px">
        <button class="ghost" onclick="window.location.href='studio.html'">🎬 Open Studio</button>
        <button class="ghost" onclick="show('home')">← View Site</button>
        <button class="btn-del" onclick="lockAdmin()">Lock 🔒</button>
      </div>
    </div>

    <div class="admin-tabs">
      <button class="admin-tab active" onclick="switchAdminTab('tabUpload',this)">➕ Publish to Cloud</button>
      <button class="admin-tab" onclick="switchAdminTab('tabManage',this)">🎬 Cloud Movies (<span id="tabMovieCount">0</span>)</button>
      <button class="admin-tab" onclick="switchAdminTab('tabDubbers',this)">🎙️ Interpreters (<span id="tabDubberCount">0</span>)</button>
      <button class="admin-tab" onclick="switchAdminTab('tabVip',this)">👑 VIP Subscribers Tracker (<span id="vipCountBadge">0</span>)</button>
      <button class="admin-tab" onclick="switchAdminTab('tabGrants',this)">🛡️ Permissions & Grants</button>
      <button class="admin-tab" onclick="switchAdminTab('tabAds',this)">📣 Ads Manager (<span id="adCountBadge">0</span>)</button>
      <button class="admin-tab" onclick="switchAdminTab('tabComments',this)">💬 Comments Dashboard (<span id="cmDashCount">0</span>)</button>
      <button class="admin-tab" onclick="switchAdminTab('tabActivity',this)">📊 Activity Log</button>
      <button class="admin-tab" onclick="switchAdminTab('tabLinks',this)">🔗 Direct Links</button>
      <button class="admin-tab" onclick="switchAdminTab('tabChristmas',this)">🎄 Christmas Theme</button>
    </div>

    <!-- INSTANT SEARCH INDEXING (compact, always visible in Owner Portal) -->
    <div style="background:#141414;border:1px solid #242424;border-radius:14px;padding:14px 16px;margin:14px 0 4px">
      <b style="display:block;margin-bottom:8px">⚡ Instant Search Indexing</b>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">
        <input type="url" id="manual-index-url" placeholder="Paste full movie or interpreter URL..." style="flex:1;min-width:220px;padding:10px;border-radius:8px;border:1px solid #333;background:#0a0a0a;color:#fff">
        <button type="button" id="manual-index-btn" class="watch" style="width:auto;min-height:42px">Index Now</button>
      </div>
      <div id="manual-index-status" style="font-size:12px;margin-top:6px;color:#888"></div>
    </div>

    <!-- TAB 9: CHRISTMAS THEME SWITCH -->
    <div id="tabChristmas" class="admin-panel">
      <b style="display:block;margin-bottom:14px">🎄 Christmas Theme Switch</b>
      <p style="color:#bbb;font-size:13px;line-height:1.6;margin-bottom:14px">
        AUTO runs Dec 15 – Jan 7 for every visitor. ON forces the theme site-wide (once the settings table is created in Supabase; until then it applies on this device).
        Current: <b id="xmasStatus">checking…</b>
      </p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="watch" style="width:auto" onclick="setXmasTheme('auto')">AUTO (Seasonal)</button>
        <button class="watch" style="width:auto" onclick="setXmasTheme('on')">🎄 ON NOW</button>
        <button class="watch" style="width:auto" onclick="setXmasTheme('off')">OFF</button>
      </div>
      <p style="color:#888;font-size:12px;margin-top:14px">Includes: festive header, 🎅 logo badge, holiday banner, canvas snowfall (visitor can toggle ❄️), gold-red buttons and card glows.</p>
    </div>

    <!-- TAB 8: BULK DIRECT-LINK IMPORT & SOURCE AUDIT -->
    <div id="tabLinks" class="admin-panel">
      <form class="quick-form" onsubmit="importDirectLinks(event)">
        <div>
          <label>Bulk direct links — one per line: <b>Movie Title | URL</b> (also accepts <b>Title =&gt; URL</b>, <b>Title -&gt; URL</b>, or TAB). Direct .mp4/.mkv/.webm links play fast-start, fully seekable, no third-party host.</label>
          <textarea id="bulkLinksInput" rows="8" placeholder="Other Mommy | https://example.com/movie.mp4&#10;Runner | https://example.com/runner.mp4"></textarea>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <button class="watch" type="submit">🔗 Import Links to Cloud</button>
          <button class="ghost" type="button" onclick="auditSources()">🩺 Audit All Sources</button>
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
          </div>
          <div>
            <label>5. Genre</label>
            <select id="qGenre" onchange="toggleNewGenreInput()"></select>
          </div>
        </div>
        <div id="newCountryWrap" style="display:none">
          <label>4B. New Country Name</label>
          <input id="qNewCountryInput" placeholder="Type the new country name...">
        </div>
        <div>
          <label>4C. Additional Countries (multi-select)</label>
          <div class="chip-row" id="qExtraCountries"></div>
        </div>
        <div id="newGenreWrap" style="display:none">
          <label>5B. New Genre Name</label>
          <input id="qNewGenreInput" placeholder="Type the new genre name...">
        </div>
        <div>
          <label>5C. Additional Genres (multi-select)</label>
          <div class="chip-row" id="qExtraGenres"></div>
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
          <label style="color:#ffcc00;font-size:14px;margin-bottom:10px">🎬 Multi-Part Movie Links (Part A, B, C...)</label>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px">
            <input type="number" id="qPartCount" placeholder="Number of parts" min="2" max="26" value="2" oninput="generatePartInputs()" style="width:160px;background:#0c0c0c;border:1px solid #333;color:#fff;padding:8px;border-radius:6px;font-size:13px">
            <small style="color:#aaa;font-size:12px">2 = the old Part A &amp; Part B. Part boxes appear automatically — up to 26 parts.</small>
          </div>
          <div id="dynamicPartInputs" style="display:flex;flex-direction:column;gap:10px;max-height:340px;overflow-y:auto"></div>
        </div>
        
        <!-- SERIES EPISODES GENERATOR -->
        <div id="seriesEpisodesSection" style="display:none;background:#181818;padding:14px;border-radius:10px;border:1px solid #333">
          <label style="color:#ffcc00;font-size:14px">📺 Series Episode Generator</label>
          <p style="color:#aaa;font-size:12px;margin-bottom:8px">Enter number of episodes. Input boxes will appear automatically!</p>
          <div style="display:flex;gap:10px;margin-bottom:10px">
            <input type="number" id="qEpCount" placeholder="Number of episodes" min="1" max="100" value="1" oninput="generateEpisodeInputs()">
          </div>
          <div id="dynamicEpisodeInputs" style="display:flex;flex-direction:column;gap:8px;max-height:220px;overflow-y:auto"></div>
        </div>

        <div style="background:#2a2410;border:1px solid #ffcc00;padding:14px;border-radius:10px">
          <label style="color:#ffcc00;display:flex;align-items:center;gap:10px;cursor:pointer;font-size:14px">
            <input type="checkbox" id="qComingSoon" style="width:18px;height:18px" onchange="toggleTrailerInput()">
            ⏳ Coming Soon — translation not out yet (hides links, shows a Coming Soon page)
          </label>
          <div id="qTrailerWrap" style="display:block;margin-top:10px">
            <label>🎬 Trailer Link — REQUIRED for every title (plays the ▶ Trailer button; also feeds the CamaFlix Trailers site)</label>
            <input id="qTrailerUrl" placeholder="https://youtube.com/watch?v=... — paste a YouTube trailer link for EVERY movie">
          </div>
        </div>

        <div>
          <label>7. Poster Image</label>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
            <input type="file" id="qPosterFile" accept="image/*" onchange="uploadPosterFile(this.files[0])">
            <span id="qPosterUploadStatus" style="color:#25D366;font-size:12px"></span>
          </div>
          <p style="color:#aaa;font-size:12px;margin:4px 0 8px">Pick an image file 📁 (or paste an image with Ctrl+V into the link box) — it compresses and uploads to your cloud automatically. You can still paste an image link instead.</p>
          <input id="qPoster" placeholder="https://..." required onpaste="handlePosterPaste(event)">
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
          <button type="submit" class="watch" id="publishSubmitBtn">Publish Live to Cloud ☁️</button>
          <button type="button" class="ghost" id="cancelEditBtn" style="display:none" onclick="resetPublishForm()">Cancel Edit</button>
          <span id="uploadSuccessMsg" style="color:#25D366;font-size:13px;font-weight:600;display:none">✔ Published live to Cloud!</span>
        </div>
      </form>
    </div>

    <!-- TAB 2: MANAGE CLOUD CATALOG -->
    <div id="tabManage" class="admin-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
        <b>All Movies & Series in Database</b>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="watch" style="padding:8px 16px;font-size:13px" onclick="syncLocalMoviesToCloud(this)">⬆️ Sync Local Movies to Cloud</button>
          <button class="ghost" onclick="loadMoviesFromCloud()">🔄 Refresh Database</button>
        </div>
      </div>
      <input id="adminMoviesSearch" placeholder="🔍 Search a movie to update — title, interpreter, year, country, genre..." oninput="renderAdminMoviesList()" style="width:100%;box-sizing:border-box;background:#0a0a0a;border:1px solid #333;color:#fff;padding:10px 14px;border-radius:10px;font-size:13px;outline:none;margin-bottom:14px">
      <div class="admin-list" id="adminMoviesList"></div>
    </div>

    <!-- TAB 3: MANAGE & ADD NEW INTERPRETERS (DUBBERS) -->
    <div id="tabDubbers" class="admin-panel">
      <form class="quick-form" onsubmit="adminAddDubber(event)" style="margin-bottom:20px">
        <b style="color:#ffcc00;font-size:15px">🎙️ Add & Save New Interpreter (Dubber) & Updatable Profile</b>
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
          <span id="dubberSavedMsg" style="color:#25D366;font-size:13px;font-weight:600;display:none">✔ Interpreter saved to site!</span>
        </div>
      </form>

      <div class="admin-list" id="adminDubbersList"></div>
    </div>

    <!-- TAB 4: VIP TRACKER -->
    <div id="tabVip" class="admin-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
        <b>👑 Active VIP Subscribers Tracker</b>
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
        <b style="color:#ffcc00;font-size:14px">🎟 VIP Pass Tokens</b>
        <p style="color:#999;font-size:12px;margin:6px 0 10px">Generate a token for a paying customer and send it on WhatsApp. The pass starts counting the moment the customer activates it, then auto-expires and leaves the Active list.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <select id="vipTokenPlan" style="background:#0c0c0c;border:1px solid #333;color:#fff;padding:10px;border-radius:8px;min-height:42px">
            <option value="1">Daily Pass — 500 RWF (1 Day)</option>
            <option value="7">Weekly Pass — 1,500 RWF (7 Days)</option>
            <option value="30" selected>Monthly Pass — 2,000 RWF (30 Days)</option>
            <option value="365">Annual Pass — 10,000 RWF (1 Year)</option>
          </select>
          <input id="vipTokenCustomer" placeholder="Customer name / phone (optional)" style="flex:1;min-width:180px;background:#0c0c0c;border:1px solid #333;color:#fff;padding:10px;border-radius:8px;min-height:42px">
          <button class="watch" style="padding:10px 16px;font-size:13px" onclick="generateVipToken()">Generate Token 🎟</button>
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
      <b style="display:block;margin-bottom:14px">📣 Manage Home Page Ads</b>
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
            <button type="button" class="ghost" id="adCancelBtn" onclick="cancelAdEdit()" style="display:none;padding:10px 16px;font-size:13px">✕ Cancel Edit</button>
          </div>
        </form>
      </div>
      <div class="admin-list" id="adsList"></div>
    </div>

    <!-- TAB: ADMIN COMMENTS -->
    <div id="tabComments" class="admin-panel">
      <b style="display:block;margin-bottom:6px">📌 Post a pinned comment as Admin</b>
      <p style="font-size:12px;color:#999;margin-bottom:14px">Posted at once on EVERY movie, pinned at the top with a gold 📌 ADMIN badge. Each movie's post carries its own details: use <b style="color:#FACC15">{title}</b> and <b style="color:#FACC15">{dubber}</b> in your text and they auto-fill with that movie's name and interpreter.</p>
      <div class="quick-form">
        <textarea id="adminCommentText" rows="2" placeholder="e.g. {title} igeze kuri CamaFlix 🎬 yasobanuwe na {dubber} 🔥 — yirebe ubu!" maxlength="400"></textarea>
        <button type="button" class="watch" onclick="postAdminComment()" style="padding:10px 20px;font-size:13px">📌 Pin to ALL movies</button>
        <button type="button" class="admin-tab" onclick="syncLocalCommentsToCloud()" style="padding:10px 20px;font-size:13px">⬆️ Sync local comments to cloud</button>
      </div>
      <b style="display:block;margin:22px 0 8px">💬 All visitor comments — read & delete</b>
      <p style="font-size:12px;color:#999;margin-bottom:10px">Every comment posted on the site, newest first, grouped by movie. Tap a movie to open its comments, delete anything you don’t like.</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
        <input id="cmDashSearch" placeholder="🔍 Search comment, name or movie..." onkeydown="if(event.key==='Enter'){event.preventDefault();renderCommentsDashboard();}" style="flex:1;min-width:220px;background:#0a0a0a;border:1px solid #333;color:#fff;padding:10px 14px;border-radius:10px;font-size:13px;outline:none">
        <button type="button" class="watch" onclick="renderCommentsDashboard()" style="padding:10px 20px;font-size:13px">🔄 Refresh</button>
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
document.body.appendChild(t.content.firstElementChild);
}catch(e){}
}

function show(id, push = true) {
  if (id === "ownerPortal") ensureOwnerPortal();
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
function initHeroSlideshow() {
  if (!MOVIES.length) return;
  const heroMovies = MOVIES.slice(0, 5);
  function updateHero() {
    const m = heroMovies[heroIndex];
    const parts = getMovieParts(m);
    document.getElementById("heroBg").src = posterUrl(m.img, 800);
    document.getElementById("heroPoster").src = posterUrl(m.img, 600);
    document.getElementById("heroPoster").fetchPriority = "high";
    preloadPoster(heroMovies[(heroIndex + 1) % heroMovies.length].img, 800);
    document.getElementById("heroPoster").onclick = () => openMovie(m.title, true);
    document.getElementById("heroTitle").innerText = m.title;
    document.getElementById("heroTypeMeta").innerText = (m.type === "series" ? "Series" : "Movie") + (m.dubber ? " • " + m.dubber : "");
    document.getElementById("heroGenreMeta").innerText = m.genre || "";
    const cleanDesc = (m.desc || "").replace(/\r?\n/g, " ");
    document.getElementById("heroDesc").innerHTML = `${renderDubberBadge(m.dubber, true)} ${escapeHtml(cleanDesc)}`;
    document.getElementById("heroTag").innerText = m.type === "series"
      ? "— 👑 FEATURED VIP SERIES • KINYARWANDA"
      : parts
        ? (parts.list.length === 2 ? "— 👑 FEATURED VIP PREMIERE • PART A & B" : `— 👑 FEATURED VIP PREMIERE • ${parts.list.length} PARTS`)
        : "— 👑 FEATURED VIP PREMIERE";
    document.getElementById("heroWatchBtn").onclick = function(){ try { pressCardExit(watchPathFor(m, 1)); } catch (eHero0) { openMovie(m.title, true); } };
    const heroPart = parts ? parts.partA : null;
    const heroDlBase = heroPart
      ? (heroPart.downloadUrl || parseUniversalLink(heroPart.dl || partWatchableUrl(heroPart)).downloadUrl || "")
      : (m.downloadUrl || parseUniversalLink(watchSrcFor(m) || parseUniversalLink((m.episodes && m.episodes[0] && (m.episodes[0].dl || m.episodes[0].url)) || "").watchUrl || "").downloadUrl || "");
    const heroDlRaw = m.downloadOverride || heroDlBase;
    const hdBtn = document.getElementById("heroDownloadBtn");
    markDl(hdBtn, heroDlRaw || "#", `${m.title}-Camaflix.mp4`);
    if (hdBtn) hdBtn.style.display = heroDlRaw ? "" : "none";
    const htBtn = document.getElementById("heroTrailerBtn");
    if (htBtn) htBtn.style.display = (m.trailer || m.trailerUrl || "").trim() ? "" : "none";
    document.getElementById("heroTrailerBtn").onclick = () => openHeroTrailer(m.title);
    heroIndex = (heroIndex + 1) % heroMovies.length;
  }
  updateHero();
  if (heroTimer) clearInterval(heroTimer);
  heroTimer = setInterval(updateHero, 5000);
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

function openMovie(title, autoPlay = false, opts = null) {
  const m = MOVIES.find(x => x.title === title) || MOVIES[0];
  if (!m) return;
  currentMovie = m;
  activeServer = 1;
  activePart = "A";
  try {
    setWatchTitle(m, "");
    const wUrl = watchPathFor(m, 1);
    if (opts && opts.push === false) history.replaceState(null, "", wUrl);
    else if (wUrl && window.location.pathname !== wUrl) history.pushState(null, "", wUrl);
  } catch (e) {}
  
  const parts = getMovieParts(m);
  document.getElementById("wTitle").innerText = parts ? `${m.title} (Part A)` : `${m.title}`;
  document.getElementById("wTitle2").innerText = m.title;
  
  document.getElementById("wDubberPill").innerHTML = renderDubberBadge(m.dubber, true);
  
  const dr = displayRating(m);
  document.getElementById("wRating").innerText = `⭐ ${dr.avg}${dr.count ? ` (${dr.count})` : ""}`;
  document.getElementById("wYear").innerText = m.year;
  document.getElementById("wCountryBadge").innerText = m.country || "Rwanda";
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
    Promise.resolve(_supabase.from('movies').update({ views: m.views }).eq('title', m.title)).catch(() => {});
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
  document.getElementById("wTitle").innerText = `${currentMovie.title} (Part ${part})`;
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
    wdlBtn.innerText = `⬇ Download ${epLabel} (Camaflix films)`;
  }
  if (src) { hideNoWatchPlaceholder(); setPlayerSrc(src); }
  else {
    const tf = trailerFallbackUrl(currentMovie);
    if (tf) { hideNoWatchPlaceholder(); setPlayerSrc(tf); }
    else { showNoWatchPlaceholder(`⬇ Episode ${ep.num || index + 1} watch link not added yet — Download it below.`); }
  }
  try { history.replaceState(null, "", watchPathFor(currentMovie, ep.num || index + 1)); } catch (e) {}
  setWatchTitle(currentMovie, " Episode " + (ep.num || index + 1));
}

/* --- VIP DASHBOARD --- */
function vipStatusInfo() {
  const st = vipExpiry();
  if (st === null) return { emoji: "\u2b50", color: "#ffcc00", label: "VIP Active \u2014 Forever", note: "VIP yawe ntiyapfa \u2014 urakoze CamaFlix!" };
  if (st === "none") return { emoji: "\u26a0\ufe0f", color: "#ff9999", label: "Not active yet", note: "Buy a VIP pass to unlock HD, zero ads and direct downloads." };
  if (st === "expired") return { emoji: "\u23f3", color: "#ff9999", label: "Expired", note: "Renew your pass to bring VIP HD back." };
  const d = new Date(st);
  const days = Math.max(1, Math.ceil((d - Date.now()) / 86400000));
  return { emoji: "\u2705", color: "#7CFC9A", label: "VIP Active", note: "Until " + d.toLocaleDateString() + " (" + days + " day" + (days > 1 ? "s" : "") + " left)" };
}
async function loadVipDashboard() {
  const box = document.getElementById("vipDashStatus");
  if (box) {
    const i = vipStatusInfo();
    box.innerHTML = '<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">' +
      '<div style="font-size:30px">' + i.emoji + '</div>' +
      '<div style="flex:1;min-width:200px">' +
      '<div style="font-weight:800;font-size:16px;color:' + i.color + '">' + i.label + '</div>' +
      '<div style="color:#999;font-size:13px;margin-top:3px">' + i.note + '</div></div>' +
      '<button class="watch" style="padding:10px 16px" onclick="show(\u0027vip\u0027)">Upgrade \ud83d\udc8e</button></div>';
  }
  const dev = document.getElementById("vipDashDevice");
  if (dev) dev.innerText = deviceId();
  const momo = document.getElementById("vipDashMomo");
  if (momo && !momo.value) momo.value = localStorage.getItem("camaflix_vip_momo") || "";
  const tBody = document.getElementById("vipDashPayments");
  if (tBody && _supabase) {
    try {
      const { data, error } = await _supabase.from('vip_subscribers').select('*').order('id', { ascending: false }).limit(100);
      const mine = (data || []).filter(r => r.name && String(r.name).indexOf("Device " + String(deviceId()).slice(0, 10)) === 0);
      if (!error && tBody) {
        tBody.innerHTML = mine.length ? mine.map(s =>
          '<tr><td>' + escapeHtml(s.created_at ? String(s.created_at).slice(0, 10) : "\u2014") + '</td>' +
          '<td>' + escapeHtml(s.pass || "\u2014") + '</td>' +
          '<td>' + escapeHtml(s.amount || "\u2014") + '</td>' +
          '<td>' + escapeHtml(s.expires || "\u2014") + '</td></tr>').join("")
          : '<tr><td colspan="4" style="color:#777">No payments found on this device yet. Buy a pass and activate your token \u2014 it shows here.</td></tr>';
      }
    } catch (e) {}
  }
}
function saveVipProfile() {
  const inp = document.getElementById("vipDashMomo");
  if (!inp) return;
  localStorage.setItem("camaflix_vip_momo", inp.value.trim());
  alert("Profile saved \u2705");
}

/* --- WEEKEND TOURNAMENT --- */
function tournamentActive() {
  try {
    if (new URLSearchParams(window.location.search || "").get("tour") === "force") return true;
    const now = new Date(Date.now() + (new Date().getTimezoneOffset() + 120) * 60000);
    const d = now.getDay();
    return d === 5 || d === 6 || d === 0;
  } catch (e) { return true; }
}
function updateTournamentGate() {
  const on = tournamentActive();
  const b = document.getElementById("tourHomeBanner");
  if (b) b.style.display = on ? "flex" : "none";
  const n = document.getElementById("navTournament");
  if (n) n.style.display = on ? "" : "none";
  const live = document.getElementById("tournamentLive");
  const locked = document.getElementById("tournamentLocked");
  if (live) live.style.display = on ? "" : "none";
  if (locked) locked.style.display = on ? "none" : "block";
  if (on) loadTournament();
}
function myRefCode() {
  let c = localStorage.getItem("camaflix_ref_code");
  if (!c) {
    c = "CF" + String(deviceId()).replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase();
    localStorage.setItem("camaflix_ref_code", c);
  }
  return c;
}
function myReferralLink() { return window.location.origin + "/?ref=" + myRefCode(); }
function handleRefParam() {
  try {
    const r = new URLSearchParams(window.location.search || "").get("ref");
    if (r && r !== myRefCode()) localStorage.setItem("camaflix_ref_by", r);
  } catch (e) {}
}
async function awardReferral() {
  try {
    const by = localStorage.getItem("camaflix_ref_by");
    if (!by || localStorage.getItem("camaflix_ref_awarded") === "1" || !_supabase) return;
    const { error } = await _supabase.from('tournament_hits').insert([{ ref: by, device: deviceId() }]);
    if (!error) localStorage.setItem("camaflix_ref_awarded", "1");
  } catch (e) {}
}
async function joinTournament() {
  if (!_supabase) { alert("Tournament needs internet \u2014 check your connection."); return; }
  const nameEl = document.getElementById("tourName");
  const momoEl = document.getElementById("tourMomo");
  const name = ((nameEl && nameEl.value) || "").trim();
  const momo = ((momoEl && momoEl.value) || "").trim();
  if (!name || !momo) { alert("Andika izina ryawe na numero ya MoMo ubanza \ud83d\udcb8"); return; }
  localStorage.setItem("camaflix_vip_momo", momo);
  try {
    const { error } = await _supabase.from('tournament_players').upsert([{ code: myRefCode(), name: name, momo: momo }], { onConflict: "code" });
    if (error) { alert("Tournament join error: " + error.message); return; }
    alert("\ud83c\udfc6 Wariyandikishije! Sangiza link yawe kuri WhatsApp \u2014 buri muntu areba filme ibara ku izina ryawe!");
    loadTournament();
  } catch (e) { alert("Tournament join error: " + e.message); }
}
async function loadTournament() {
  if (!tournamentActive()) return;
  const code = myRefCode();
  const linkBox = document.getElementById("tourLink");
  if (linkBox) linkBox.innerText = myReferralLink();
  if (!_supabase) return;
  const nameBox = document.getElementById("tourMyName");
  const ptsBox = document.getElementById("tourMyPoints");
  const lbBox = document.getElementById("tourLeaderboard");
  try {
    const { data: meRows } = await _supabase.from('tournament_players').select('*').eq('code', code);
    const me = Array.isArray(meRows) && meRows[0];
    if (me) {
      const mEl = document.getElementById("tourMomo");
      if (mEl && !mEl.value) mEl.value = me.momo || "";
    }
    if (nameBox) nameBox.innerText = me ? ("Izina: " + me.name) : "Ntabwo wariyandikishije \u2014 andika hano hejuru \ud83d\udc46";
    const { data: hitsAll, error: e2 } = await _supabase.from('tournament_hits').select('ref, device').order('id', { ascending: false }).limit(1000);
    if (e2) {
      if (lbBox) lbBox.innerHTML = '<tr><td colspan="3" style="color:#777">Owner: run the tournament SQL from supabase_schema.sql in Supabase to activate the leaderboard.</td></tr>';
      if (ptsBox) ptsBox.innerText = "0";
      return;
    }
    const counts = {};
    (hitsAll || []).forEach(h => { counts[h.ref] = (counts[h.ref] || 0) + 1; });
    if (ptsBox) ptsBox.innerText = String(counts[code] || 0);
    const { data: players } = await _supabase.from('tournament_players').select('*').limit(500);
    const nameOf = {};
    (players || []).forEach(p => { nameOf[p.code] = p.name; });
    const medals = ["\ud83e\udd47", "\ud83e\udd48", "\ud83e\udd49"];
    const board = Object.keys(counts).map(c => ({ code: c, n: counts[c], name: nameOf[c] || ("Player " + c.slice(-4)) }))
      .sort((a, b) => b.n - a.n).slice(0, 10);
    if (lbBox) lbBox.innerHTML = board.length ? board.map((r, i) =>
      '<tr><td>' + (medals[i] || ("#" + (i + 1))) + '</td><td>' + escapeHtml(r.name) + '</td>' +
      '<td><b style="color:#ffcc00">' + r.n + '</b></td></tr>').join("")
      : '<tr><td colspan="3" style="color:#777">Nta nyarwanda yariyandikishije akiriya \u2014 aha ibara igihe abantu bafungura link zawe.</td></tr>';
  } catch (e) {}
}
function shareTournament() {
  const text = "\ud83c\udfc6 IRUSHANWA RYA WEEKEND kuri CamaFlix Films!\nSangiza link yawe, abantu barebe filme \u2014 ubaha amafaranga kuri MoMo \ud83d\udcb8\n" + myReferralLink();
  window.open("https://api.whatsapp.com/send?text=" + encodeURIComponent(text), "_blank");
}
function copyTourLink() {
  const l = myReferralLink();
  if (navigator.clipboard) navigator.clipboard.writeText(l).then(() => alert("Link copied \u2705")).catch(() => {});
  else alert("Link yawe: " + l);
}

const VIP_CODES = { "CAMA-VIP": 365 };

function vipExpiry() {
  try {
    const v = localStorage.getItem("camaflix_vip_ok");
    if (v === "1") return null;
    if (!v) return "none";
    const exp = Date.parse(v);
    if (isNaN(exp) || exp <= Date.now()) { localStorage.removeItem("camaflix_vip_ok"); return "expired"; }
    return exp;
  } catch (e) { return "none"; }
}

function deviceVip() {
  const st = vipExpiry();
  return st === null || typeof st === "number";
}

async function activateVipDevice() {
  const code = (document.getElementById("vipCodeInput") || {value: ""}).value.trim().toUpperCase();
  if (!code) return;
  const ownerDays = VIP_CODES[code];
  if (ownerDays) {
    const exp = new Date(Date.now() + ownerDays * 86400000);
    localStorage.setItem("camaflix_vip_ok", exp.toISOString());
    alert(`👑 VIP activated on this device until ${exp.toLocaleDateString()} (${ownerDays} days). When the pass ends, VIP HD locks automatically.`);
    if (currentMovie) switchServer("vip"); else show("home");
    return;
  }
  if (!_supabase) { alert("VIP activation needs internet. Check your connection and try again."); return; }
  try {
    const { data, error } = await _supabase.from('vip_tokens').select('*').eq('code', code);
    if (error) { alert("VIP Activation Error: " + error.message); return; }
    const tok = Array.isArray(data) && data[0];
    if (!tok) { alert("Wrong VIP code. Pay via MTN MoMo (0798373539) and confirm on WhatsApp to receive your token from Camarade."); return; }
    let expMs = tok.expires_at ? Date.parse(tok.expires_at) : 0;
    const myDev = deviceId();
    /* One device per token: the binding check runs whenever the token was EVER
       activated — even if expires_at is missing — so a second device can never
       grab it by exploiting a missing expiry. Only the bound device itself or a
       device Camarade approved (extra_devices) gets in. */
    if (tok.activated_at) {
      const bound = tok.device_id || "";
      const approved = String(tok.extra_devices || "").split(",").map(x => x.trim()).filter(Boolean);
      if (bound && bound !== myDev && !approved.includes(myDev)) {
        try { if (tok.pending_device !== myDev) await _supabase.from('vip_tokens').update({ pending_device: myDev }).eq('id', tok.id); } catch (e) {}
        alert("\ud83d\udd12 This VIP token is already active on another device.\n\nTo use it here too (or move it here), WhatsApp Camarade (0798373539) \u2014 this device's approval request is saved on the token.\n\nAfter Camarade approves it, enter the token here again.");
        return;
      }
    }
    if (!tok.activated_at || !expMs) {
      expMs = Date.now() + (tok.days || 1) * 86400000;
      const plan = TOKEN_PLANS[tok.days] || { label: (tok.days || 1) + " Days", amount: "" };
      await _supabase.from('vip_tokens').update({ activated_at: new Date().toISOString(), expires_at: new Date(expMs).toISOString(), device_id: myDev }).eq('id', tok.id);
      await _supabase.from('vip_subscribers').insert([{
        name: tok.customer || ("Device " + String(deviceId()).slice(0, 10)),
        pass: "👑 " + plan.label + " (Token " + tok.code + ")",
        amount: plan.amount,
        expires: new Date(expMs).toISOString().split("T")[0]
      }]);
      logActivity(`VIP token ${code} activated — ${plan.label} until ${new Date(expMs).toLocaleDateString()}.`);
    }
    if (!expMs || expMs <= Date.now()) { alert("⏳ This VIP token has expired. WhatsApp Camarade (0798373539) to renew."); return; }
    localStorage.setItem("camaflix_vip_ok", new Date(expMs).toISOString());
    alert(`👑 VIP activated on this device until ${new Date(expMs).toLocaleDateString()}. When the pass ends, VIP HD locks automatically.`);
    if (currentMovie) switchServer("vip"); else show("home");
  } catch (err) { alert("VIP Activation Error: " + err.message); }
}

function switchServer(serverNum) {
  if (currentMovie && (currentMovie.comingSoon || currentMovie.coming_soon)) return;
  if (serverNum === "vip") {
    if (!deviceVip()) { show("vip"); return; }
    const vips = currentMovie ? getVipUrls(currentMovie) : [];
    if (!currentMovie || !vips.length) {
      alert("👑 VIP HD is not available for this title yet. Server 1 keeps playing — enjoy!");
      return;
    }
    activeServer = "vip";
    hideNoWatchPlaceholder();
    const badge = document.getElementById("serverBadgeVip");
    if (badge) badge.classList.add("vip-active");
    document.getElementById("serverBtn1").classList.remove("active");
    document.getElementById("serverBtn2").classList.remove("active");
    if (currentMovie.type === "series" && currentMovie.episodes && currentMovie.episodes.length > 0) {
      playEpisode(currentEpIndex, document.querySelectorAll(".ep-item")[currentEpIndex]);
      return;
    }
    const parts = getMovieParts(currentMovie);
    const vIdx = parts ? Math.max(partIndex(activePart), 0) : 0;
    setPlayerSrc(vips[Math.min(vIdx, vips.length - 1)]);
    return;
  }
  activeServer = serverNum;
  const badge0 = document.getElementById("serverBadgeVip");
  if (badge0) badge0.classList.remove("vip-active");
  document.getElementById("serverBtn1").classList.toggle("active", serverNum === 1);
  document.getElementById("serverBtn2").classList.toggle("active", serverNum === 2);
  const iframe = document.getElementById("drivePlayer");
  const dlBtn = document.getElementById("wDownloadBtn");
  const parts = getMovieParts(currentMovie);

  // DOWNLOAD WATERMARK HOOK: downloads stream directly from the third-party
  // host (Google Drive / Mega / Telegram), so the browser cannot re-encode
  // the MP4 to burn the "Camaflix films" watermark. buildDownloadUrl() keeps
  // the direct links working as-is; if you later deploy an FFmpeg proxy,
  // just set WATERMARK_WORKER_URL (top of this script) and every
  // wDownloadBtn.href below is automatically routed through
  // <WATERMARK_WORKER_URL>?url=<source>&filename=<name> for server-side
  // watermark burning. No other change needed.

  if (parts) {
    const selectedPart = parts.list[Math.max(partIndex(activePart), 0)] || parts.partA;
    const pw = partWatchableUrl(selectedPart);
    const dlRaw = currentMovie.downloadOverride || selectedPart.downloadUrl || parseUniversalLink(selectedPart.dl || pw || "").downloadUrl || "";
    markDl(dlBtn, dlRaw || "#", `${currentMovie.title}-Part-${activePart}-Camaflix.mp4`);
    dlBtn.style.display = dlRaw ? "" : "none";
    dlBtn.innerText = `⬇ Download Part ${activePart} (Camaflix films)`;
    const s1 = document.getElementById("serverBtn1");
    const s2 = document.getElementById("serverBtn2");
    if (s1) s1.style.display = pw ? "" : "none";
    if (s2) s2.style.display = selectedPart.server2Url ? "" : "none";
    if (serverNum === 2) {
      if (!selectedPart.server2Url) { switchServer(1); return; }
      hideNoWatchPlaceholder();
      setPlayerSrc(selectedPart.server2Url);
      return;
    }
    if (pw) { hideNoWatchPlaceholder(); setPlayerSrc(pw); }
    else {
      const tf = trailerFallbackUrl(currentMovie);
      if (tf) { hideNoWatchPlaceholder(); setPlayerSrc(tf); }
      else { showNoWatchPlaceholder(dlRaw ? `Watch link not added for Part ${activePart} yet — Download Part ${activePart} below.` : `Part ${activePart} links not added yet — coming soon.`); }
    }
    return;
  }

  const dlRaw2 = currentMovie.downloadOverride || currentMovie.downloadUrl || parseUniversalLink(watchSrcFor(currentMovie) || "").downloadUrl || "";
  markDl(dlBtn, dlRaw2 || "#", `${currentMovie.title}-Camaflix.mp4`);
  dlBtn.style.display = dlRaw2 ? "" : "none";
  dlBtn.innerText = "⬇ Download (Camaflix films)";

  const s1b = document.getElementById("serverBtn1");
  const s2b = document.getElementById("serverBtn2");
  const hasEpisodes = currentMovie.type === "series" && currentMovie.episodes && currentMovie.episodes.length > 0;
  if (s1b) s1b.style.display = (hasEpisodes || watchSrcFor(currentMovie)) ? "" : "none";
  if (s2b) s2b.style.display = currentMovie.telegramUrl ? "" : "none";
  if (serverNum === 2) {
    if (!currentMovie.telegramUrl) { switchServer(1); return; }
    hideNoWatchPlaceholder();
    setPlayerSrc(currentMovie.telegramUrl);
    return;
  }
  if (currentMovie.type === "series" && currentMovie.episodes && currentMovie.episodes.length > 0) {
    playEpisode(currentEpIndex, document.querySelectorAll(".ep-item")[currentEpIndex]);
    return;
  }
  const wSrc = watchSrcFor(currentMovie);
  if (wSrc) { hideNoWatchPlaceholder(); setPlayerSrc(wSrc); }
  else {
    const tf = trailerFallbackUrl(currentMovie);
    if (tf) { hideNoWatchPlaceholder(); setPlayerSrc(tf); }
    else { showNoWatchPlaceholder(dlRaw2 ? "⬇ Watch link not added yet — Download is available below." : "Links not added yet — coming soon."); }
  }
}

function expandPic(src, name) {
  const v = document.getElementById("picViewer");
  if (!v || !src) return;
  const img = v.querySelector("img");
  img.style.display = "";
  img.src = src;
  img.alt = name || "Photo";
  v.style.display = "flex";
}

function openDubber(name) {
  const d = findDubber(name) || {name, bio: `Titles interpreted by ${name} on CamaFlix.`, img: "/icon-192.png"};
  document.getElementById("dpName").innerText = d.name;
  document.getElementById("dpName2").innerText = d.name;
  document.getElementById("dpBio").innerText = d.bio;
  document.getElementById("dpImg").src = d.img;
  document.getElementById("dpTitle").innerText = `Titles by ${d.name}`;
  const works = MOVIES.filter(m => sameName(m.dubber, d.name));
  document.getElementById("dpCount").innerText = works.length;
  document.getElementById("dpGrid").innerHTML = works.length ? works.map(card).join("") : `<div class="empty-state">No titles uploaded yet for ${escapeHtml(d.name)}.</div>`;
  document.getElementById("dpLatestBtn").onclick = () => openMovie((works[0] || MOVIES[0]).title, true);
  show("dubberProfile");
}

function toggleFollow(btn) {
  btn.classList.toggle("following");
  btn.innerText = btn.classList.contains("following") ? "Following ✔" : "+ Follow";
}

function watchShareText() {
  const title = document.getElementById("wTitle") ? document.getElementById("wTitle").innerText : (currentMovie ? currentMovie.title : "");
  const dub = currentMovie ? currentMovie.dubber : "";
  return `🎤 ${dub} • Watch ${title} on Camaflix Films 🔥 ${window.location.href}`;
}

function shareOnWhatsApp() {
  window.open("https://api.whatsapp.com/send?text=" + encodeURIComponent(watchShareText()), "_blank");
}

function copyWatchLink() {
  const text = watchShareText();
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).then(() => alert("Link copied to clipboard!")).catch(() => {
      if (navigator.share) navigator.share({title: "Camaflix Films", text}).catch(() => {});
    });
  } else {
    alert("Link copied to clipboard!\n" + text);
  }
}

/* WhatsApp auto-share prompt (Owner Portal): the native share sheet only opens
   inside a real user tap, so after publishing we show this prompt — tapping the
   green button gives the fresh gesture mobile browsers require. */
function showWhatsAppSharePrompt(waCaption) {
  const prev = document.getElementById("waSharePromptOverlay");
  if (prev) prev.remove();
  const ov = document.createElement("div");
  ov.id = "waSharePromptOverlay";
  ov.style.cssText = "position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:18px";
  const box = document.createElement("div");
  box.style.cssText = "background:#101410;border:1px solid #25D366;border-radius:16px;max-width:430px;width:100%;padding:20px 18px;text-align:center;font-family:inherit;box-shadow:0 18px 60px rgba(0,0,0,.7);position:relative";
  const h = document.createElement("div");
  h.textContent = "📢 Movie is live! Share it now";
  h.style.cssText = "color:#25D366;font-weight:800;font-size:17px;margin-bottom:10px";
  const p = document.createElement("div");
  p.textContent = waCaption;
  p.style.cssText = "background:#0a0d0a;border:1px solid #2c3a2c;border-radius:10px;color:#ddd;font-size:12.5px;line-height:1.5;text-align:left;max-height:130px;overflow:auto;padding:10px 12px;white-space:pre-wrap;word-break:break-word;margin-bottom:14px";
  const btnRow = document.createElement("div");
  btnRow.style.cssText = "display:flex;gap:8px;justify-content:center;flex-wrap:wrap";
  const shareBtn = document.createElement("button");
  shareBtn.textContent = "Share on WhatsApp 📣";
  shareBtn.style.cssText = "background:#25D366;color:#000;border:none;border-radius:22px;padding:12px 22px;font-weight:800;font-size:15px;cursor:pointer;min-height:44px";
  const copyBtn = document.createElement("button");
  copyBtn.textContent = "Copy caption";
  copyBtn.style.cssText = "background:#1c1f1c;color:#eee;border:1px solid #3a4a3a;border-radius:22px;padding:12px 18px;font-weight:700;font-size:14px;cursor:pointer;min-height:44px";
  const closeBtn = document.createElement("button");
  closeBtn.textContent = "✕";
  closeBtn.setAttribute("aria-label", "Close");
  closeBtn.style.cssText = "background:transparent;color:#888;border:none;font-size:18px;cursor:pointer;padding:6px 10px;position:absolute;top:8px;right:12px";
  const openWa = function () {
    const u = "https://api.whatsapp.com/send?text=" + encodeURIComponent(waCaption);
    try { window.open(u, "_blank"); } catch (e) { location.href = u; }
  };
  shareBtn.onclick = async function () {
    try {
      if (navigator.share) {
        await navigator.share({ title: "Camaflix Films", text: waCaption });
      } else {
        openWa();
      }
    } catch (err) {
      if (!err || err.name !== "AbortError") {
        if (navigator.clipboard && navigator.clipboard.writeText) { try { navigator.clipboard.writeText(waCaption); } catch (e2) {} }
        openWa();
      }
    }
    ov.remove();
  };
  copyBtn.onclick = function () {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(waCaption).then(function () { copyBtn.textContent = "✔ Copied!"; setTimeout(function () { copyBtn.textContent = "Copy caption"; }, 1800); }).catch(function () { openWa(); });
    } else { openWa(); }
  };
  closeBtn.onclick = function () { ov.remove(); };
  ov.onclick = function (e) { if (e.target === ov) ov.remove(); };
  box.appendChild(closeBtn);
  box.appendChild(h);
  box.appendChild(p);
  btnRow.appendChild(shareBtn);
  btnRow.appendChild(copyBtn);
  box.appendChild(btnRow);
  ov.appendChild(box);
  document.body.appendChild(ov);
}

function shareMovie() {
  const text = watchShareText();
  if (navigator.share) navigator.share({title: "Camaflix Films", text}).catch(() => {});
  else if (navigator.clipboard) {
    navigator.clipboard.writeText(text);
    alert("Link copied to clipboard!");
  }
}

function reportIssue() {
  window.open("https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b", "_blank");
}

function openVipModal(plan) {
  document.getElementById("modalPlanTitle").innerText = `👑 ${plan}`;
  document.getElementById("modalWaBtn").onclick = () => {
    window.open("https://wa.me/250798373539?text=" + encodeURIComponent("Hi, I paid for VIP: " + plan + ". Here is my MoMo confirmation to 0798373539:"), "_blank");
  };
  document.getElementById("vipModal").classList.add("open");
}

function closeVipModal() { document.getElementById("vipModal").classList.remove("open"); }

// --- CLOUD LIKES & RATINGS (one per device per movie) ---
async function loadLikeState(title) {
  const btn = document.getElementById("wLikeBtn");
  if (!_supabase) { if (btn) btn.style.display = "none"; return; }
  if (btn) { btn.style.display = ""; btn.disabled = true; btn.innerText = "🤍 Like"; }
  try {
    const { count, error } = await _supabase.from('likes').select('*', { count: 'exact', head: true }).eq('movie', title);
    if (!error) LIKE_COUNTS[title] = count || 0;
    const { data: mine, error: e2 } = await _supabase.from('likes').select('id').eq('movie', title).eq('device', deviceId());
    if (!e2 && Array.isArray(mine)) {
      if (mine.length) LIKED_SET.add(title); else LIKED_SET.delete(title);
    }
  } catch (err) {}
  if (btn) { btn.disabled = false; updateLikeBtn(title); }
}

function updateLikeBtn(title) {
  const btn = document.getElementById("wLikeBtn");
  if (!btn) return;
  const liked = LIKED_SET.has(title);
  const n = LIKE_COUNTS[title] || 0;
  btn.innerText = (liked ? "❤️ " : "🤍 ") + "Like" + (n ? ` • ${n}` : "");
  btn.classList.toggle("liked", liked);
}

async function toggleLike() {
  if (!currentMovie) return;
  if (!_supabase) { alert("Likes need the cloud connection — check your internet."); return; }
  const title = currentMovie.title;
  try {
    if (LIKED_SET.has(title)) {
      const { error } = await _supabase.from('likes').delete().eq('movie', title).eq('device', deviceId());
      if (error) { alert("Supabase Save Error: " + error.message); return; }
      LIKED_SET.delete(title);
      LIKE_COUNTS[title] = Math.max(0, (LIKE_COUNTS[title] || 1) - 1);
    } else {
      const { error } = await _supabase.from('likes').insert([{ movie: title, device: deviceId() }]);
      if (error) { alert("Supabase Save Error: " + error.message); return; }
      LIKED_SET.add(title);
      LIKE_COUNTS[title] = (LIKE_COUNTS[title] || 0) + 1;
    }
  } catch (err) { alert("Supabase Save Error: " + err.message); return; }
  updateLikeBtn(title);
}

async function loadEngagementFromCloud() {
  if (!_supabase) return;
  try {
    const { data, error } = await _supabase.from('ratings').select('movie,value,device').limit(2000);
    if (!error && Array.isArray(data) && data.length) {
      CLOUD_RATINGS = data;
      renderAllCatalogs();
      updateRatingDisplay();
    }
  } catch (err) {}
  loadCommentsFromCloud();
  loadAdsFromCloud();
}

function myRatingFor(title) {
  const mine = CLOUD_RATINGS.find(r => r.movie === title && r.device === deviceId());
  return mine ? mine.value : 0;
}

function renderRateWidget() {
  const box = document.getElementById("rateBox");
  if (!box || !currentMovie) return;
  const mine = myRatingFor(currentMovie.title);
  const { avg, count } = displayRating(currentMovie);
  const stars = [1, 2, 3, 4, 5].map(s => `<button class="rate-star${mine && s <= Math.round(mine / 2) ? " on" : ""}" onclick="rateMovie(${s})" title="${s * 2}/10">★</button>`).join("");
  box.innerHTML = `<span>Rate this:</span> ${stars} <span class="rate-info">${avg}★ from ${count} vote${count === 1 ? "" : "s"}${mine ? ` • you rated ${mine}/10` : ""}</span>`;
}

async function rateMovie(stars) {
  if (!currentMovie) return;
  if (!_supabase) { alert("Ratings need the cloud connection — check your internet."); return; }
  const title = currentMovie.title;
  const value = stars * 2;
  try {
    await _supabase.from('ratings').delete().eq('movie', title).eq('device', deviceId());
    const { error } = await _supabase.from('ratings').insert([{ movie: title, device: deviceId(), value }]);
    if (error) { alert("Supabase Save Error: " + error.message); return; }
  } catch (err) { alert("Supabase Save Error: " + err.message); return; }
  CLOUD_RATINGS = CLOUD_RATINGS.filter(r => !(r.movie === title && r.device === deviceId()));
  CLOUD_RATINGS.push({ movie: title, device: deviceId(), value });
  renderRateWidget();
  updateRatingDisplay();
}

function updateRatingDisplay() {
  if (!currentMovie) return;
  const { avg, count } = displayRating(currentMovie);
  const el = document.getElementById("wRating");
  if (el) el.innerText = `⭐ ${avg}${count ? ` (${count})` : ""}`;
  renderRateWidget();
}

function searchMatchMovie(m, q) {
  const hay = [
    m.title, m.dubber, m.genre,
    ...(Array.isArray(m.genres) ? m.genres : []),
    ...(Array.isArray(m.countries) ? m.countries : []),
    m.country, m.year || "", m.desc
  ].join(" ").toLowerCase().replace(/\s+/g, "");
  const qq = q.replace(/\s+/g, "");
  if (hay.includes(qq)) return true;
  const words = hay.split(/[^a-z0-9]+/).filter(Boolean);
  const tokens = normTxt(q).split(" ").filter(t => t.length >= 2);
  if (!tokens.length) return false;
  return tokens.every(t => words.some(w => w.startsWith(t) || (t.length >= 4 && lev1(t, w))));
}

function globalFilter() {
  const q = document.getElementById("globalSearch").value.trim().toLowerCase();
  const box = document.getElementById("searchResults");
  if (searchUrlSnapshot !== null) {
    try {
      if (q) history.replaceState(null, "", "/?q=" + encodeURIComponent(q));
      else history.replaceState(null, "", searchUrlSnapshot.split("?")[0]);
      if (q) document.title = "Search: " + q + " | Camaflix Films";
    } catch (e) {}
  }
  if (!q) {
    const hist = searchHistory();
    box.innerHTML = hist.length
      ? `<div class="search-history"><span class="search-group-h">Recent searches</span>${hist.map(h => `<button data-q="${escapeHtml(h)}" onclick="useHistoryChip(this.dataset.q)">${escapeHtml(h)}</button>`).join("")}</div>`
      : `<div class="empty-state" style="grid-column:1/-1">Start typing a movie title, interpreter or genre...</div>`;
    return;
  }
  let matches;
  if (q.includes("agasobanuye")) matches = MOVIES.slice();
  else matches = MOVIES.filter(m => searchMatchMovie(m, q));
  matches.sort((a, b) => searchScore(a, q) - searchScore(b, q));
  const dubHits = DUBBERS.filter(d => {
    const n = normTxt(d.name).replace(/\s+/g, "");
    const nq = normTxt(q).replace(/\s+/g, "");
    return n.includes(nq) || (nq.length >= 4 && lev1(nq, n));
  }).slice(0, 4);
  if (!matches.length && !dubHits.length) { box.innerHTML = `<div class="empty-state" style="grid-column:1/-1">No content found for "<b>${escapeHtml(q)}</b>".</div>`; return; }
  box.innerHTML = (matches.length
    ? matches.map(m => {
        const safe = escapeHtml(m.title).replace(/'/g, "\\'");
        const uploadedAgo = timeAgo(m.created_at || m.added_at || null) || "";
        return `<a class="search-hit" href="${watchPathFor(m, 1)}" onclick="event.stopPropagation();rememberSearch();closeSearchBar()">
        <span class="hit-poster">
          <img src="${posterUrl(m.img, 300)}" alt="${m.title}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=fallbackPoster('${safe}')">
          <span class="hit-badge">${escapeHtml(String(m.genre || (Array.isArray(m.genres) ? m.genres[0] : "") || (m.type === "series" ? "Series" : "Movie")).toUpperCase())}</span>
        </span>
        <span class="fav-btn fav-btn-sm" role="button" aria-label="Shyira kuri My List" data-fav="${escapeHtml(m.title).replace(/"/g, "&quot;")}" onclick="event.preventDefault();event.stopPropagation();toggleFav('${safe}',event)">♡</span>
        <span class="hit-info">
          <b>${m.title}</b>
          <small>${partCountFor(m) ? `🎬 ${partCountFor(m)} Parts` : (m.type === "series" ? "📺 Series" : "🎬 Movie")}${m.year ? " • " + m.year : ""}</small>
          <small>${m.dubber ? `<b style="color:#ffcc00">${m.dubber}</b>` : ""}${m.dubber && uploadedAgo ? " • " : ""}${uploadedAgo}</small>
        </span>
      </a>`;
      }).join("") : "")
    + (dubHits.length ? `<div class="search-group-h">🎤 Interpreters</div>` + dubHits.map(d => {
        const safeD = escapeHtml(d.name).replace(/'/g, "\\'");
        return `<a class="search-hit" href="#" onclick="event.preventDefault();event.stopPropagation();rememberSearch();closeSearchBar();openDubber('${safeD}')">
        <span class="hit-poster"><img src="${d.img}" alt="${escapeHtml(d.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'"></span>
        <span class="hit-info"><b>${escapeHtml(d.name)}</b><small>🎤 Interpreter</small></span>
      </a>`;
      }).join("") : "");
}

let searchUrlSnapshot = null;
function toggleSearchBar() {
  const ov = document.getElementById("searchOverlay");
  if (!ov) return;
  const opening = ov.style.display === "none" || !ov.style.display;
  ov.style.display = opening ? "flex" : "none";
  if (opening) {
    document.body.style.overflow = "hidden";
    if (activePageId() !== "watch") searchUrlSnapshot = window.location.pathname + window.location.search + (window.location.hash || "");
    setTimeout(() => document.getElementById("globalSearch").focus(), 50);
    globalFilter();
  } else {
    document.body.style.overflow = "";
    restoreAfterSearch();
  }
}

function closeSearchBar() {
  const ov = document.getElementById("searchOverlay");
  if (ov) ov.style.display = "none";
  document.body.style.overflow = "";
  restoreAfterSearch();
}
function restoreAfterSearch() {
  if (searchUrlSnapshot === null) return;
  try { history.replaceState(null, "", searchUrlSnapshot); } catch (e) {}
  const id = activePageId();
  if (id === "dubberProfile") updateDubberUrl();
  else if (id === "movies") document.title = moviesPageTitle();
  else document.title = PAGE_TITLES[id] || DEFAULT_TITLE;
  searchUrlSnapshot = null;
}

function escapeHtml(str) {
  return (str || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}

let replyToId = null;

function nameHue(name) {
  let h = 0;
  const s = name || "";
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

function avatarHtml(name) {
  const n = ((name || "").trim() || "Guest");
  if (n.toLowerCase() === ADMIN_COMMENT_NAME.toLowerCase()) {
    return `<span class="comment-avatar cf-avatar is-admin wm-avatar" title="${escapeHtml(n)}"><img src="/camaflix-watermark.png" alt="${escapeHtml(n)}" loading="lazy"></span>`;
  }
  const initial = n.charAt(0).toUpperCase();
  return `<span class="comment-avatar cf-avatar" style="background:#27272a;font-size:15px" title="${escapeHtml(n)}">${escapeHtml(initial)}</span>`;
}

async function syncLocalCommentsToCloud() {
  if (!_supabase) { alert("Cloud not connected on this device — comments will sync once it connects."); return; }
  if (!COMMENTS.length) { alert("No local comments waiting — everything is already in the cloud."); return; }
  const before = COMMENTS.length;
  await migrateLocalCommentsToCloud();
  const remaining = COMMENTS.length;
  if (before - remaining > 0) {
    alert(`✅ Synced ${before - remaining} local comment(s) to the cloud.`);
    logActivity(`Synced ${before - remaining} local comments to cloud.`);
  } else {
    alert(`Cloud did not accept the comments — check your connection and try again.`);
  }
  renderMovieComments();
}

function updateMeAvatar() {
  const el = document.getElementById("meAvatar");
  if (!el) return;
  const n = document.getElementById("cName").value.trim() || "Me";
  if (n.toLowerCase() === ADMIN_COMMENT_NAME.toLowerCase()) {
    el.innerHTML = `<img src="/camaflix-watermark.png" alt="${escapeHtml(n)}">`;
    el.style.background = "#000";
    return;
  }
  el.innerText = n.charAt(0).toUpperCase();
  el.style.background = `hsl(${nameHue(n)},45%,32%)`;
}

function timeAgo(ts) {
  const t = typeof ts === "number" ? ts : Date.parse(ts);
  if (!t || isNaN(t)) return "";
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return m + "m ago";
  const h = Math.floor(m / 60);
  if (h < 24) return h + "h ago";
  const d = Math.floor(h / 24);
  if (d < 7) return d + "d ago";
  return new Date(t).toLocaleDateString();
}

function startReply(id, name) {
  replyToId = id;
  document.getElementById("replyBar").style.display = "flex";
  document.getElementById("replyBarName").innerText = name;
  document.getElementById("cText").focus();
}

function cancelReply() {
  replyToId = null;
  document.getElementById("replyBar").style.display = "none";
}

async function submitComment(e) {
  e.preventDefault();
  const name = document.getElementById("cName").value.trim();
  const text = document.getElementById("cText").value.trim();
  if (!name || !text || !currentMovie) return;
  const localComment = { id: Date.now(), movie: currentMovie.title, name, text, ts: Date.now(), date: new Date().toLocaleString(), parent: replyToId };
  if (_supabase) {
    try {
      const { data, error } = await _supabase.from('comments').insert([{ movie: currentMovie.title, name, text, parent: replyToId }]).select();
      if (error) {
        alert("Supabase Save Error: " + error.message + " — comment saved on this device only.");
        COMMENTS.unshift(localComment);
        localStorage.setItem("camaflix_comments_v17", JSON.stringify(COMMENTS));
      } else if (data && data[0]) {
        const c = data[0];
        CLOUD_COMMENTS.unshift({ id: c.id, movie: c.movie, name: c.name, text: c.text, parent: c.parent || null, is_pinned: !!c.is_pinned, ts: Date.parse(c.created_at) || Date.now(), date: c.created_at ? new Date(c.created_at).toLocaleString() : localComment.date });
      }
    } catch (err) {
      alert("Supabase Save Error: " + err.message + " — comment saved on this device only.");
      COMMENTS.unshift(localComment);
      localStorage.setItem("camaflix_comments_v17", JSON.stringify(COMMENTS));
    }
  } else {
    COMMENTS.unshift(localComment);
    localStorage.setItem("camaflix_comments_v17", JSON.stringify(COMMENTS));
  }
  document.getElementById("cText").value = "";
  cancelReply();
  renderMovieComments();
}

function commentKey(c) {
  return `${(c.movie || "").trim().toLowerCase()}|${(c.name || "").trim().toLowerCase()}|${(c.text || "").trim()}`;
}

async function loadCommentsFromCloud() {
  if (!_supabase) return;
  try {
    const { data, error } = await _supabase.from('comments').select('*').order('id', { ascending: false }).limit(500);
    if (error || !Array.isArray(data)) return;
    CLOUD_COMMENTS = data.map(c => ({ id: c.id, movie: c.movie, name: c.name, text: c.text, parent: c.parent || null, is_pinned: !!c.is_pinned, ts: Date.parse(c.created_at) || 0, date: c.created_at ? new Date(c.created_at).toLocaleString() : "" }));
    await migrateLocalCommentsToCloud();
    renderMovieComments();
  } catch (err) {}
}

async function migrateLocalCommentsToCloud() {
  if (!COMMENTS.length || !_supabase) return;
  const cloudKeys = new Set(CLOUD_COMMENTS.map(commentKey));
  const missing = COMMENTS.filter(c => !cloudKeys.has(commentKey(c)));
  if (!missing.length) {
    COMMENTS = [];
    localStorage.setItem("camaflix_comments_v17", "[]");
    return;
  }
  const rows = missing.map(c => ({ movie: c.movie, name: c.name, text: c.text, parent: c.parent || null }));
  try {
    const { data, error } = await _supabase.from('comments').insert(rows).select();
    if (error || !Array.isArray(data)) return;
    const savedKeys = new Set(data.map(commentKey));
    COMMENTS = COMMENTS.filter(c => !savedKeys.has(commentKey(c)) && !cloudKeys.has(commentKey(c)));
    localStorage.setItem("camaflix_comments_v17", JSON.stringify(COMMENTS));
    data.forEach(c => CLOUD_COMMENTS.unshift({ id: c.id, movie: c.movie, name: c.name, text: c.text, parent: c.parent || null, is_pinned: !!c.is_pinned, ts: Date.parse(c.created_at) || 0, date: c.created_at ? new Date(c.created_at).toLocaleString() : "" }));
  } catch (err) {}
}

const ADMIN_COMMENT_NAME = "CamaFlix Admin";
function isPinnedAdminComment(c) {
  return (c.name || "").trim().toLowerCase() === ADMIN_COMMENT_NAME.toLowerCase();
}
function adminPinTextFor(raw, m) {
  const dub = (m.dubber || "CamaFlix").trim();
  const out = String(raw)
    .split("{title}").join(m.title || "")
    .split("{dubber}").join(dub);
  if (out === raw) {
    return `🎬 ${m.title} • yasobanuwe na ${dub} 🎬\n${raw}`;
  }
  return out;
}
async function postAdminComment() {
  const box = document.getElementById("adminCommentText");
  const text = box ? box.value.trim() : "";
  if (!MOVIES.length) { alert("No movies to pin a comment on yet."); return; }
  if (!text) { alert("Write the pinned comment first."); return; }
  if (_supabase) {
    try {
      const rows = MOVIES.map(m => ({ movie: m.title, name: ADMIN_COMMENT_NAME, text: adminPinTextFor(text, m), parent: null }));
      const { data, error } = await _supabase.from('comments').insert(rows).select();
      if (error) { alert("Save problem: " + error.message); return; }
      (data || []).forEach(c => CLOUD_COMMENTS.unshift({ id: c.id, movie: c.movie, name: c.name, text: c.text, parent: c.parent || null, is_pinned: !!c.is_pinned, ts: Date.parse(c.created_at) || Date.now(), date: c.created_at ? new Date(c.created_at).toLocaleString() : "" }));
    } catch (err) { alert("Save failed: " + err.message); return; }
  }
  if (box) box.value = "";
  logActivity(`Pinned admin comment posted on ALL ${MOVIES.length} movies.`);
  renderMovieComments();
}
async function renderCommentsDashboard() {
  if (_supabase) {
    try {
      const { data, error } = await _supabase.from('comments').select('*').order('id', { ascending: false }).limit(1000);
      if (!error && Array.isArray(data)) {
        CLOUD_COMMENTS = data.map(c => ({ id: c.id, movie: c.movie, name: c.name, text: c.text, parent: c.parent || null, is_pinned: !!c.is_pinned, ts: Date.parse(c.created_at) || 0, date: c.created_at ? new Date(c.created_at).toLocaleString() : "" }));
      }
    } catch (err) {}
  }
  const listEl = document.getElementById("cmDashList");
  if (!listEl) return;
  const searchEl = document.getElementById("cmDashSearch");
  const search = ((searchEl && searchEl.value) || "").trim().toLowerCase();
  const byMovie = {};
  CLOUD_COMMENTS.forEach(c => { const k = c.movie || "(no movie)"; (byMovie[k] = byMovie[k] || []).push(c); });
  const movies = Object.keys(byMovie).sort((a, b) => byMovie[b].length - byMovie[a].length);
  const badge = document.getElementById("cmDashCount");
  if (badge) badge.innerText = CLOUD_COMMENTS.length;
  const sumEl = document.getElementById("cmDashSummary");
  if (sumEl) sumEl.innerHTML = `\U0001f4ac <b>${CLOUD_COMMENTS.length}</b> comment(s) across <b>${movies.length}</b> movie(s) \u2014 newest first.`;
  const filtered = movies.filter(m => !search || m.toLowerCase().includes(search) || byMovie[m].some(c => (c.name || "").toLowerCase().includes(search) || (c.text || "").toLowerCase().includes(search)));
  if (!filtered.length) { listEl.innerHTML = '<p style="color:#888;font-size:13px">No comments found.</p>'; return; }
  listEl.innerHTML = filtered.map(m => `
    <div class="cm-dash-movie">
      <div class="cm-dash-movhead" onclick="this.classList.toggle('closed')">🎬 ${escapeHtml(m)} <span class="cm-chip">${byMovie[m].length}</span></div>
      <div class="cm-dash-rows">${byMovie[m].map(cmRowHtml).join("")}</div>
    </div>`).join("");
}
let cmDashReplyTo = null;
function cmRowHtml(c) {
  const replying = cmDashReplyTo === c.id;
  return `<div class="admin-row" style="align-items:flex-start">
    <div style="min-width:0;flex:1">
      <div style="font-size:12px;font-weight:700;color:#FACC15">${escapeHtml(c.name || "Visitor")} <span style="color:#777;font-weight:400">• ${escapeHtml(c.date || timeAgo(c.ts))}${c.parent ? " • ↩ reply" : ""}</span></div>
      <div class="cm-dash-text">${escapeHtml(c.text || "")}</div>
      ${replying ? `<div class="quick-form" style="margin-top:10px;padding:12px">
        <textarea id="dashReplyText_${c.id}" rows="2" placeholder="Reply as CamaFlix Admin..." maxlength="400" style="width:100%;box-sizing:border-box;background:#0a0a0a;border:1px solid #333;color:#fff;padding:8px 10px;border-radius:8px;font-size:12px;outline:none"></textarea>
        <div style="display:flex;gap:8px">
          <button type="button" class="watch" onclick="cmDashSubmitReply(${c.id})" style="padding:8px 16px;font-size:12px">↩ Post reply</button>
          <button type="button" class="ghost" onclick="cmDashToggleReply(${c.id})" style="padding:8px 16px;font-size:12px">Cancel</button>
        </div>
      </div>` : ""}
    </div>
    <div style="display:flex;flex-direction:column;gap:8px;align-items:flex-end">
      <button class="watch" style="padding:6px 12px;font-size:12px" onclick="cmDashToggleReply(${c.id})">↩ Reply</button>
      <button class="btn-del" onclick="adminDeleteComment(${c.id})">🗑️ Delete</button>
    </div>
  </div>`;
}
function cmDashToggleReply(id) {
  cmDashReplyTo = cmDashReplyTo === id ? null : id;
  renderCommentsDashboard().then(() => {
    if (cmDashReplyTo !== null) {
      const box = document.getElementById("dashReplyText_" + cmDashReplyTo);
      if (box) box.focus();
    }
  });
}
async function cmDashSubmitReply(id) {
  const c = CLOUD_COMMENTS.find(x => x.id === id);
  if (!c) { alert("This comment is no longer in the list — refresh the dashboard."); return; }
  const box = document.getElementById("dashReplyText_" + id);
  const text = box ? box.value.trim() : "";
  if (!text) { alert("Write the reply first."); return; }
  if (!_supabase) { alert("Cloud not connected on this device — the reply cannot be saved."); return; }
  try {
    const reply = { movie: c.movie, name: ADMIN_COMMENT_NAME, text, parent: id };
    const { data, error } = await _supabase.from('comments').insert([reply]).select();
    if (error) { alert("Supabase blocked the reply: " + error.message + "\nAn insert policy for the comments table is needed in supabase_schema.sql."); return; }
    (data || []).forEach(r => CLOUD_COMMENTS.unshift({ id: r.id, movie: r.movie, name: r.name, text: r.text, parent: r.parent || null, ts: Date.parse(r.created_at) || Date.now(), date: r.created_at ? new Date(r.created_at).toLocaleString() : "" }));
  } catch (err) { alert("Reply failed: " + err.message); return; }
  cmDashReplyTo = null;
  logActivity(`Replied to comment ID ${id} on "${c.movie}" via Comments Dashboard.`);
  renderCommentsDashboard();
  if (currentMovie) renderMovieComments();
}
async function adminDeleteComment(id) {
  if (!confirm("Delete this comment permanently from the cloud?")) return;
  if (_supabase) {
    try {
      const { error } = await _supabase.from('comments').delete().eq('id', id);
      if (error) { alert("Supabase blocked the delete: " + error.message + "\nA delete policy for the comments table is needed in supabase_schema.sql."); return; }
    } catch (err) { alert("Delete failed: " + err.message); return; }
  }
  CLOUD_COMMENTS = CLOUD_COMMENTS.filter(c => c.id !== id);
  logActivity(`Deleted comment ID ${id} via Comments Dashboard.`);
  renderCommentsDashboard();
  if (currentMovie) renderMovieComments();
}
function renderMovieComments() {
  if (!currentMovie) return;
  const list = [...CLOUD_COMMENTS, ...COMMENTS]
    .filter(c => c.movie === currentMovie.title)
    .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  document.getElementById("movieCommentCount").innerText = list.length;
  const top = list.filter(c => !c.parent || !list.some(p => p.id === c.parent));
  top.sort((a, b) => ((b.is_pinned ? 1 : 0) - (a.is_pinned ? 1 : 0)) || (isPinnedAdminComment(b) ? 1 : 0) - (isPinnedAdminComment(a) ? 1 : 0) || (b.ts || 0) - (a.ts || 0));
  const repliesOf = id => list.filter(c => c.parent === id);
  const renderOne = c => {
    const pinned = isPinnedAdminComment(c) || !!c.is_pinned;
    const pinBtn = isAdminUnlocked ? `<button type="button" class="cf-pin-btn${c.is_pinned ? " is-pinned" : ""}" onclick="toggleCommentPin(${c.id})">${c.is_pinned ? "📌 Unpin" : "📌 Pin"}</button>` : "";
    return `
    ${c.is_pinned ? '<div class="cf-pinned-label">📌 Pinned</div>' : ""}
    <div class="comment-item cf-comment-row">
      ${avatarHtml(c.name)}
      <div class="comment-body">
        <div class="comment-head"><b class="cf-author">${escapeHtml(c.name)}</b>${pinned ? '<span class="admin-badge cf-admin-badge">PINNED • ADMIN</span>' : ""}<span class="cf-time">${timeAgo(c.ts) || escapeHtml(c.date || "")}</span></div>
        <div class="comment-text cf-text">${escapeHtml(c.text)}</div>
        <div class="cf-actions-row"><button class="comment-reply-btn cf-reply-btn" onclick="startReply(${c.id}, '${escapeHtml(c.name).replace(/'/g, "\\'")}')">↳ Reply</button>${pinBtn}</div>
        ${repliesOf(c.id).length ? `<div class="comment-replies cf-replies">${repliesOf(c.id).map(renderOne).join("")}</div>` : ""}
      </div>
    </div>`;
  };
  document.getElementById("movieCommentsList").innerHTML = top.length ? top.map(renderOne).join("") : `<p style="color:#777;font-size:13px">No comments yet. Be the first to comment!</p>`;
  updateMeAvatar();
}

async function toggleCommentPin(id) {
  if (!isAdminUnlocked) { alert("Only the Owner/Admin can pin comments."); return; }
  const c = CLOUD_COMMENTS.find(x => x.id === id);
  if (!c) return;
  if (!_supabase) { alert("Pin/Unpin needs the cloud connection."); return; }
  const next = !c.is_pinned;
  try {
    if (next) {
      await _supabase.from('comments').update({ is_pinned: false }).eq('movie', c.movie).eq('is_pinned', true);
    }
    const { error } = await _supabase.from('comments').update({ is_pinned: next }).eq('id', id);
    if (error) { alert("Pin problem: " + error.message + "\nRun the updated supabase_schema.sql (adds comments.is_pinned)."); return; }
    CLOUD_COMMENTS.forEach(x => { if (x.movie === c.movie) x.is_pinned = (x.id === id) && next; });
    logActivity(next ? "Pinned a comment on " + c.movie : "Unpinned a comment on " + c.movie);
    renderMovieComments();
  } catch (err) { alert("Pin failed: " + err.message); }
}

// ADMIN PORTAL & CLOUD SYNC
let isAdminUnlocked = sessionStorage.getItem("camaflix_admin_auth") === "true";

function unlockAdmin() {
  const entered = document.getElementById("adminPinInput").value.trim();
  if (entered === ADMIN_PIN) {
    isAdminUnlocked = true;
    sessionStorage.setItem("camaflix_admin_auth", "true");
    try { localStorage.setItem("camaflix_owner_device", "1"); } catch (e) {}
    document.getElementById("adminPinError").style.display = "none";
    document.getElementById("adminPinInput").value = "";
    logActivity("Admin portal unlocked.");
    refreshAdminUI();
  } else {
    document.getElementById("adminPinError").style.display = "block";
  }
}

function lockAdmin() {
  isAdminUnlocked = false;
  sessionStorage.removeItem("camaflix_admin_auth");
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

async function runManualIndex() {
  const input = document.getElementById("manual-index-url");
  const btn = document.getElementById("manual-index-btn");
  const status = document.getElementById("manual-index-status");
  const url = (input && input.value.trim()) || window.location.origin;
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
      if (status) { status.innerText = "Indexed request sent successfully!"; status.style.color = "#4ade80"; }
      logActivity("\u26a1 Manual index request sent: " + url);
    } else {
      if (status) { status.innerText = "Error: " + ((gRes && gRes.error) || "Google indexing request failed"); status.style.color = "#f87171"; }
    }
  } catch (err) {
    if (status) { status.innerText = "Error: " + err.message; status.style.color = "#f87171"; }
  }
  if (btn) btn.disabled = false;
}
const manualIndexBtn = document.getElementById("manual-index-btn");
if (manualIndexBtn) manualIndexBtn.addEventListener("click", runManualIndex);

function switchAdminTab(tabId, btn) {
  document.querySelectorAll(".admin-tab").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  document.querySelectorAll(".admin-panel").forEach(p => p.classList.remove("active"));
  document.getElementById(tabId).classList.add("active");
  if (tabId === "tabComments") renderCommentsDashboard();
  if (tabId === "tabChristmas") updateXmasStatus();
}

function xmasLocalState() {
  try { return localStorage.getItem("camaflix_xmas_force") || "auto"; } catch (e) { return "auto"; }
}
function updateXmasStatus(savedCloud) {
  const el = document.getElementById("xmasStatus");
  if (!el) return;
  const local = xmasLocalState();
  const label = local === "1" ? "Forced ON" : local === "0" ? "Forced OFF" : "Auto (Dec 15 – Jan 7)";
  const cloud = savedCloud ? " • saved site-wide ✔" : (window._supabase ? " • synced from cloud" : " • this device only");
  el.innerText = label + cloud;
}
function setXmasTheme(mode) {
  try {
    if (mode === "auto") localStorage.removeItem("camaflix_xmas_force");
    else localStorage.setItem("camaflix_xmas_force", mode === "on" ? "1" : "0");
  } catch (e) {}
  if (window._supabase) {
    try { _supabase.from("settings").upsert({ key: "xmas_theme", value: mode }).then(function() { updateXmasStatus(true); }); } catch (e) {}
  }
  location.reload();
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
      const res = await _supabase.from('movies').update({ watchUrl: item.url }).eq('id', m.id);
      if (res && res.error) {
        failed++;
        rows += '<div style="color:#f87171">\u2716 Cloud error for <b>' + escAdminHtml(item.title) + '</b>: ' + escAdminHtml(res.error.message || "unknown") + '</div>';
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
  const type = document.getElementById("qType").value;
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
  const hasTwoParts = document.getElementById("qHasTwoParts").value === "yes";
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
  const count = parseInt(document.getElementById("qEpCount").value) || 1;
  const container = document.getElementById("dynamicEpisodeInputs");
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
    let res = await _supabase.from('movies').update({ episodes: eps }).eq('id', currentMovie.id);
    if (res && res.error) {
      if (/Could not find the|column .* does not exist|schema cache/i.test(res.error.message || "")) {
        console.warn("'episodes' column not in schema yet — episode saved on this device only. Run supabase_schema.sql to save episodes in the cloud.");
        logActivity(`Episode ${nextNum} added locally (cloud column missing): "${currentMovie.title}".`);
      } else {
        alert("Supabase Save Error: " + res.error.message);
        logActivity(`Failed to add Episode ${nextNum} to "${currentMovie.title}": ${res.error.message}`);
      }
    } else {
      logActivity(`Added Episode ${nextNum} to "${currentMovie.title}" in the cloud.`);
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
  pushNotification(`📺 New episode: ${currentMovie.title} — ${eps[eps.length - 1].title} is ready to watch!`, currentMovie.title);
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
      dubber = hint;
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

  return { title, dubber, genre };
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
          await _supabase.from('movies').update({ dubber: name }).eq('id', id);
        }
        const { data: cloudRows } = await _supabase.from('dubbers').select('id,name,img,bio,base_name');
        const rows = (cloudRows || []).filter(r => dubKey(r.name) === key || dubKey(r.name) === dubKey(name) || dubKey(r.base_name || "") === key || dubKey(r.base_name || "") === dubKey(name));
        if (rows.length) {
          await _supabase.from('dubbers').update({ name, img: img || (rows[0].img || ""), bio: bio || (rows[0].bio || ""), base_name: oldName }).in('id', rows.map(r => r.id));
        } else if (isCore) {
          await _supabase.from('dubbers').insert([{ name, img: img || original.img || "", bio: bio || original.bio || "Kinyarwanda movie interpreter on CamaFlix.", rank: 999, base_name: oldName }]);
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
            const { data: rows } = await _supabase.from('dubbers').select('id,name,base_name').limit(1000);
            const hit = (rows || []).filter(r => dubKey(r.name) === dubKey(name) || dubKey(r.base_name || "") === dubKey(name));
            if (hit.length) await _supabase.from('dubbers').update({ img, bio, base_name: hit[0].base_name || name }).in('id', hit.map(r => r.id));
            else await _supabase.from('dubbers').insert([{ name, img, bio, rank: 999 }]);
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
        const { data: rows } = await _supabase.from('dubbers').select('id,name,base_name');
        const ids = (rows || []).filter(r => dubKey(r.name) === dubKey(name) || dubKey(r.base_name || "") === dubKey(name)).map(r => r.id);
        if (ids.length) await _supabase.from('dubbers').delete().in('id', ids);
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
  
  document.getElementById("editMovieId").value = m.id;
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
  document.querySelectorAll("#qExtraGenres input").forEach(i => { i.checked = (m.genres || []).some(g => g === i.value); });
  document.querySelectorAll("#qExtraCountries input").forEach(i => { i.checked = (m.countries || []).some(c => c === i.value); });
  document.getElementById("qPoster").value = m.img || "";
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

  document.getElementById("publishSubmitBtn").innerText = "Update Movie in Cloud ☁️";
  document.getElementById("cancelEditBtn").style.display = "inline-block";
  window.scrollTo({top: 0, behavior: "smooth"});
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
  document.getElementById("qCountry").value = "Rwanda";
  document.getElementById("qNewCountryInput").value = "";
  toggleNewGenreInput();
  toggleNewCountryInput();
  toggleTrailerInput();
  document.querySelectorAll("#qExtraGenres input").forEach(i => { i.checked = false; });
  document.querySelectorAll("#qExtraCountries input").forEach(i => { i.checked = false; });
  toggleEpisodeInputs();
  document.getElementById("publishSubmitBtn").innerText = "Publish Live to Cloud ☁️";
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
    addCustomCountry(newCountry);
    country = newCountry;
  }

  const meta = autoDetectMetadata(rawTitle, desc);
  ensureDubberSaved(meta.dubber);

  const parsedTelegram = parseUniversalLink(telegramRaw);
  const telegramUrl = parsedTelegram.watchUrl;
  
  let episodes = [];
  let watchUrl = "";
  let downloadUrl = "";
  let partObjs = null;
  
  if (type === "series") {
    const count = parseInt(document.getElementById("qEpCount").value) || 1;
    const prevMovie = editId ? MOVIES.find(x => String(x.id) === String(editId)) : null;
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
    views: 1000,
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

  const targetId = editId ? parseInt(editId) : Date.now();
  const fullLocalMovie = {
    id: targetId,
    ...dbMoviePayload,
    ...(hasTwoParts && partObjs ? { partA: partObjs[0], partB: partObjs[1], partList: partObjs } : {})
  };

  if (_supabase) {
    const OPTIONAL_COLUMNS = ["vip_url", "coming_soon", "trailer", "genres", "countries", "downloadOverride", "telegramUrl", "episodes"];
    let attempt = { ...dbMoviePayload };
    let res = editId
      ? await _supabase.from('movies').update(attempt).eq('id', targetId)
      : await _supabase.from('movies').insert([attempt]);
    while (res.error && /Could not find the|column .* does not exist|schema cache/i.test(res.error.message || "")) {
      const opt = OPTIONAL_COLUMNS.find(k => k in attempt);
      if (!opt) break;
      console.warn("Optional column '" + opt + "' not in schema yet — saving without it. Run the latest supabase_schema.sql sections to enable it.");
      const { [opt]: dropped, ...rest } = attempt;
      attempt = rest;
      res = editId
        ? await _supabase.from('movies').update(attempt).eq('id', targetId)
        : await _supabase.from('movies').insert([attempt]);
    }
    const saveError = res.error;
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
  if (!editId) pushNotification(`🎬 New movie: ${meta.title} (${meta.dubber}) — watch now on Camaflix Films!`, meta.title);
  await loadMoviesFromCloud();
  resetPublishForm();
  
  const msg = document.getElementById("uploadSuccessMsg");
  msg.innerText = editId ? "✔ Updated live in Cloud!" : "✔ Published live to Cloud!";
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
    if (comingSoonFlag) waCaption = "⏳ COMING SOON — not yet translated\n\n" + waCaption;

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
    await _supabase.from('movies').delete().eq('id', movieId);
  }
  logActivity(`Deleted movie ID ${movieId}.`);
  await loadMoviesFromCloud();
}

function openAddVipModal() { document.getElementById("addVipModal").classList.add("open"); }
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
  const tok = { code: randomVipCode(), days, plan: plan.label, customer, owner_key: VIP_OWNER_KEY };
  if (_supabase) {
    try {
      const { data, error } = await _supabase.from('vip_tokens').insert([tok]).select();
      if (error) {
        alert("Supabase Save Error: " + error.message + " — token saved on this device only. Run the latest supabase_schema.sql section 16.");
        TOKENS.unshift({ id: Date.now(), ...tok });
        saveTokensLocal();
      } else if (data && data[0]) {
        TOKENS.unshift(data[0]);
      }
    } catch (err) {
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
  const msg = `Hi${tok.customer ? " " + tok.customer : ""}! 🎥 Your CamaFlix VIP token is ready:\n\n👑 ${code} — ${plan.label}\n⏳ It activates the moment you enter it on the CamaFlix VIP page and auto-expires when the pass ends.\n\U0001f4f1 1 token = 1 device. To use it on another device, WhatsApp Camarade for approval.\n▶️ Watch Agasobanuye movies in HD: https://camaflix-films.vercel.app\n\nEnjoy! — Camarade`;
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
      const { error } = await _supabase.from('vip_tokens').update({ extra_devices: extras.join(","), pending_device: null, owner_key: VIP_OWNER_KEY }).eq('id', id);
      if (error) { alert("Supabase Save Error: " + error.message); return; }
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
      const { error } = await _supabase.from('vip_tokens').update({ device_id: null, pending_device: null, extra_devices: "", owner_key: VIP_OWNER_KEY }).eq('id', id);
      if (error) { alert("Supabase Save Error: " + error.message); return; }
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
      const { error } = await _supabase.from('vip_tokens').delete().eq('id', id);
      if (error) alert("Supabase Save Error: " + error.message);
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
  const amount = pass.includes("500") ? "500 RWF" : pass.includes("1,500") ? "1,500 RWF" : "2,000 RWF";
  
  const days = pass.includes("Daily") ? 1 : pass.includes("Weekly") ? 7 : 30;
  const expDate = new Date();
  expDate.setDate(expDate.getDate() + days);
  const expires = expDate.toISOString().split("T")[0];
  
  if (_supabase) {
    try {
      const { data, error } = await _supabase.from('vip_subscribers').insert([{ name, pass, amount, expires }]).select();
      if (error) {
        alert("Supabase Save Error: " + error.message + " — subscriber saved on this device only.");
        VIP_SUBSCRIBERS.push({ id: Date.now(), name, pass, amount, expires });
        localStorage.setItem("camaflix_vip_subs_v4", JSON.stringify(VIP_SUBSCRIBERS));
      } else if (data && data[0]) {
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
      const { error } = await _supabase.from('vip_subscribers').delete().eq('id', id);
      if (error) alert("Supabase Save Error: " + error.message);
    } catch (err) { alert("Supabase Save Error: " + err.message); }
  }
  VIP_SUBSCRIBERS = VIP_SUBSCRIBERS.filter(v => v.id !== id);
  localStorage.setItem("camaflix_vip_subs_v4", JSON.stringify(VIP_SUBSCRIBERS));
  logActivity(`Removed VIP subscriber ID ${id}`);
  refreshAdminUI();
}

function openGrantModal() { document.getElementById("addGrantModal").classList.add("open"); }
function closeGrantModal() { document.getElementById("addGrantModal").classList.remove("open"); }

async function saveGrant(e) {
  e.preventDefault();
  const user = document.getElementById("grantUser").value.trim();
  const role = document.getElementById("grantRole").value;
  const date = new Date().toISOString().split("T")[0];
  
  if (_supabase) {
    try {
      const { data, error } = await _supabase.from('vip_grants').insert([{ user, role, date, status: "Active" }]).select();
      if (error) {
        alert("Supabase Save Error: " + error.message + " — grant saved on this device only.");
        GRANTS.push({ id: Date.now(), user, role, date, status: "Active" });
        localStorage.setItem("camaflix_grants_v4", JSON.stringify(GRANTS));
      } else if (data && data[0]) {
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
      const { error } = await _supabase.from('vip_grants').delete().eq('id', id);
      if (error) alert("Supabase Save Error: " + error.message);
    } catch (err) { alert("Supabase Save Error: " + err.message); }
  }
  GRANTS = GRANTS.filter(g => g.id !== id);
  localStorage.setItem("camaflix_grants_v4", JSON.stringify(GRANTS));
  logActivity(`Revoked access grant ID ${id}`);
  refreshAdminUI();
}

// --- ADS MANAGER (Owner Portal -> home page ad boxes) ---
async function loadAdsFromCloud() {
  if (!_supabase) { renderHomeAds(); return; }
  try {
    const { data, error } = await _supabase.from('ads').select('*').order('id', { ascending: false });
    if (!error && Array.isArray(data)) {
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
        const { error } = await _supabase.from('ads').update(payload).eq('id', editingAdId);
        if (error) alert("Supabase Save Error: " + error.message);
      } catch (err) { alert("Supabase Save Error: " + err.message); }
    }
    const idx = ADS.findIndex(a => a.id === editingAdId);
    if (idx !== -1) ADS[idx] = { ...ADS[idx], ...payload };
    logActivity(`Updated ad "${title}".`);
  } else {
    let added = false;
    if (_supabase) {
      try {
        const { data, error } = await _supabase.from('ads').insert([payload]).select();
        if (error) alert("Supabase Save Error: " + error.message);
        else if (data && data[0]) { ADS.unshift(data[0]); added = true; }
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
  document.getElementById("adSaveBtn").innerText = "💾 Update Ad";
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
      const { error } = await _supabase.from('ads').update({ active: a.active }).eq('id', id);
      if (error) alert("Supabase Save Error: " + error.message);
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
      const { error } = await _supabase.from('ads').delete().eq('id', id);
      if (error) alert("Supabase Save Error: " + error.message);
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
        <button class="ghost" style="padding:6px 12px;font-size:12px" onclick="editAd(${a.id})">✏️ Edit</button>
        <button class="btn-del" onclick="deleteAd(${a.id})">Delete</button>
      </div>
    </div>`).join("") : `<div class="empty-state">No ads yet. Create one above — it appears on the home page.</div>`;
}

function triggerAd(url) {
  try { if (window.camaflixAdFree && window.camaflixAdFree()) return; } catch (eAd0) {}
  const clean = String(url || "").trim();
  if (!clean) return;
  let w = null;
  try { w = window.open(window.location.href, "_blank"); } catch (e) {}
  if (!w) return;
  try { window.location.href = absoluteUrl(clean); } catch (e2) {}
}

function renderHomeAds() {
  const wrap = document.getElementById("homeAds");
  if (!wrap) return;
  try { if (window.camaflixAdFree && window.camaflixAdFree()) { wrap.style.display = "none"; return; } } catch (eAd1) {}
  const activeAds = ADS.filter(a => a.active !== false);
  if (!activeAds.length) {
    wrap.innerHTML = `<div class="ad">
      <div>
        <small style="font-weight:800;letter-spacing:1px">ADVERTISEMENT</small><br>
        <b style="font-size:16px">Your Ad Here — 10,000 RWF / Week</b><br>
        <span style="font-size:12px;opacity:.9">Reach Rwandan movie viewers daily on CamaFlix</span>
      </div>
      <button onclick="window.open('https://whatsapp.com/channel/0029Vb9BtmLHQbS4UHSUlu0b','_blank')"><img src="/whatsapp-icon.png" alt="WhatsApp" class="wa-icon"> Join WhatsApp Channel →</button>
    </div>`;
    return;
  }
  wrap.innerHTML = activeAds.map(a => `<div class="ad">
    <div>
      <small style="font-weight:800;letter-spacing:1px">ADVERTISEMENT</small><br>
      <b style="font-size:16px">${escapeHtml(a.title)}</b><br>
      ${a.text ? `<span style="font-size:12px;opacity:.9">${escapeHtml(a.text)}</span><br>` : ""}
    </div>
    ${a.btn_url ? `<button onclick="triggerAd('${(a.btn_url || "").replace(/'/g, "\\'")}')">${a.img ? `<img src="${a.img}" alt="" class="wa-icon" referrerpolicy="no-referrer" onerror="this.style.display='none'">` : ""}${escapeHtml(a.btn_label || "Learn more")} →</button>` : ""}
  </div>`).join("");
}

async function loadVipFromCloud() {
  if (!_supabase) return;
  try {
    const { data: subs, error: e1 } = await _supabase.from('vip_subscribers').select('*').order('id', { ascending: false });
    if (!e1 && Array.isArray(subs)) {
      const localOnly = VIP_SUBSCRIBERS.filter(v => !subs.some(s => (s.name || "").toLowerCase() === (v.name || "").toLowerCase() && s.pass === v.pass));
      VIP_SUBSCRIBERS = [...localOnly, ...subs];
    }
    const { data: grants, error: e2 } = await _supabase.from('vip_grants').select('*').order('id', { ascending: false });
    if (!e2 && Array.isArray(grants)) {
      const localOnlyG = GRANTS.filter(g => !grants.some(s => (s.user || "").toLowerCase() === (g.user || "").toLowerCase() && s.role === g.role));
      GRANTS = [...localOnlyG, ...grants];
    }
    const { data: toks, error: e3 } = await _supabase.from('vip_tokens').select('*').order('id', { ascending: false });
    if (!e3 && Array.isArray(toks)) {
      const localOnlyT = TOKENS.filter(t => !toks.some(s => s.code === t.code));
      TOKENS = [...localOnlyT, ...toks];
    }
    saveTokensLocal();
  } catch (err) {}
}

function refreshAdminUI() {
  document.getElementById("adminLockBox").style.display = isAdminUnlocked ? "none" : "block";
  document.getElementById("adminDashboard").style.display = isAdminUnlocked ? "block" : "none";
  if (!isAdminUnlocked) return;
  
  document.getElementById("tabMovieCount").innerText = MOVIES.length;
  document.getElementById("tabDubberCount").innerText = DUBBERS.length;
  document.getElementById("vipCountBadge").innerText = activeVipSubscribers().length;

  document.getElementById("adminLogsList").innerHTML = ADMIN_LOGS.map(l => `<div class="admin-row" style="background:#111"><div style="font-size:13px;color:#ccc">⚡ ${escapeHtml(l.text)}</div><div style="font-size:11px;color:#777">${l.date}</div></div>`).join("");
  
  renderAdminMoviesList();

  document.getElementById("adminDubbersList").innerHTML = DUBBERS.map(d => {
    const count = MOVIES.filter(m => sameName(m.dubber, d.name)).length;
    const editBtn = `<button class="ghost" style="padding:6px 12px;font-size:12px" onclick="editDubber('${escapeHtml(d.name).replace(/'/g, "\\'")}')">✎ Edit</button>`;
    const delBtn = d.isDefault
      ? `<span style="font-size:11px;color:#777">Core Interpreter</span>`
      : `<button class="btn-del" onclick="adminDeleteDubber('${escapeHtml(d.name).replace(/'/g, "\\'")}')">Remove</button>`;
    return `<div class="admin-row"><div class="admin-row-info"><img src="${d.img}" alt="" style="width:44px;height:44px;border-radius:50%" referrerpolicy="no-referrer"><div><b>${escapeHtml(d.name)} ✔</b><div style="font-size:12px;color:#999">${count} titles • ${escapeHtml(d.bio)}</div></div></div><div style="display:flex;gap:8px">${editBtn}${delBtn}</div></div>`;
  }).join("");

  renderVipTables();
  renderAdminAds();
  loadVipFromCloud().then(() => renderVipTables());
}

function renderAdminMoviesList() {
  const listEl = document.getElementById("adminMoviesList");
  if (!listEl) return;
  const adminSearch = ((document.getElementById("adminMoviesSearch") || {}).value || "").trim().toLowerCase();
  const adminMatches = MOVIES.filter(m => !adminSearch || [m.title, m.dubber, m.year, m.country, m.genre, m.type].some(v => String(v || "").toLowerCase().includes(adminSearch)));
  listEl.innerHTML = adminMatches.length ? adminMatches.map(m => {
    const parts = getMovieParts(m);
    const badge = parts ? ` <span style="background:#ffcc00;color:#000;font-size:10px;font-weight:800;padding:2px 6px;border-radius:4px">${parts.list.length > 2 ? parts.list.length + " PARTS" : "PART A & B"}</span>` : "";
    return `<div class="admin-row"><div class="admin-row-info"><img src="${m.img}" alt="" referrerpolicy="no-referrer" onerror="this.src=fallbackPoster('${(m.title||'').replace(/'/g,"\\'")}')"><div><b>${escapeHtml(m.title)} (${m.year})</b>${badge}<div style="font-size:12px;color:#999">${m.country||'Rwanda'} • ${escapeHtml(m.dubber)}</div>${vipSplitHtml(m)}</div></div><div style="display:flex;gap:8px"><button class="ghost" style="padding:6px 12px;font-size:12px" onclick="editMovie(${m.id})">✏️ Edit</button><button class="ghost" style="padding:6px 12px;font-size:12px" onclick="openMovie('${(m.title||'').replace(/'/g,"\\'")}')">Watch</button><button class="btn-del" onclick="adminDeleteMovie(${m.id})">Delete</button></div></div>`;
  }).join("") : `<p style="color:#888;font-size:13px">No movie matches "${escapeHtml(adminSearch)}" in the cloud database.</p>`;
}

function renderVipTables() {
  document.getElementById("vipCountBadge").innerText = activeVipSubscribers().length;
  document.getElementById("vipTableBody").innerHTML = activeVipSubscribers().map(v => `
    <tr>
      <td><b>👑 ${escapeHtml(v.name)}</b></td>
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
      <td><button class="ghost" style="padding:6px 12px;font-size:12px" onclick="sendVipToken('${t.code}')">📲 WhatsApp</button></td>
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
  const moviesOnlyCount = MOVIES.filter(m => m.type !== "series").length;
  const seriesOnlyCount = MOVIES.filter(m => m.type === "series").length;
  document.querySelectorAll(".movieCountBadge").forEach(el => el.innerText = moviesOnlyCount);
  document.querySelectorAll(".seriesCountBadge").forEach(el => el.innerText = seriesOnlyCount);
  loadNotificationsFromCloud();
  const dubCountEl = document.getElementById("dubbersCountBadge");
  if (dubCountEl) dubCountEl.innerText = DUBBERS.length;

  const homeNew = MOVIES.slice(0, 12);
  const homeSeries = MOVIES.filter(m => m.type === "series").slice(0, 12);
  const homeTop = [...MOVIES].sort((a, b) => displayRating(b).avg - displayRating(a).avg).slice(0, 12);
  renderResumeRow();
  document.getElementById("homeRowNew").innerHTML = homeNew.length ? homeNew.map(rowCard).join("") : `<p class="row-empty">Nothing here yet.</p>`;
  document.getElementById("homeRowSeries").innerHTML = homeSeries.length ? homeSeries.map(rowCard).join("") : `<p class="row-empty">No series yet.</p>`;
  document.getElementById("homeRowTop").innerHTML = homeTop.length ? homeTop.map(rowCard).join("") : `<p class="row-empty">Nothing here yet.</p>`;
  const homeRank = homeTop.slice(0, 10);
  const rankEl = document.getElementById("homeRowRank");
  if (rankEl) rankEl.innerHTML = homeRank.length ? homeRank.map((m, i) => rankCard(m, i + 1)).join("") : `<p class="row-empty">Nothing here yet.</p>`;
  paintFavBadge();
  const dubStrip = document.getElementById("homeDubStrip");
  if (dubStrip) {
    dubStrip.innerHTML = DUBBERS.map(d => {
      const stripCount = MOVIES.filter(m => sameName(m.dubber, d.name)).length;
      const stripName = d.name.replace(/'/g, "\'");
      return `<div class="dub-strip-item" onclick="openDubber('${stripName}')"><img class="expandable-pic" src="${d.img}" alt="${escapeHtml(d.name)}" loading="lazy" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src='/icon-192.png'" onclick="event.stopPropagation();expandPic(this.src,this.alt)"><b>${escapeHtml(d.name)}</b><small>${stripCount} movies</small></div>`;
    }).join("");
  }
  syncYearDropdown();
  renderMovies();
  paintGenreChips();
  document.getElementById("dubbersGrid").innerHTML = DUBBERS.map(d => {
    const count = MOVIES.filter(m => sameName(m.dubber, d.name)).length;
    const safeName = d.name.replace(/'/g, "\\'");
    return `<div class="dub-card" onclick="openDubber('${safeName}')"><span class="rank">#${d.rank}</span><img class="expandable-pic" src="${d.img}" alt="${escapeHtml(d.name)}" referrerpolicy="no-referrer" onclick="event.stopPropagation();expandPic(this.src,this.alt)"><h3>${escapeHtml(d.name)} ✔</h3><p>${count} titles</p><small>${escapeHtml(d.bio)}</small><button class="follow" onclick="event.stopPropagation();toggleFollow(this)">+ Follow</button></div>`;
  }).join("");
}

dedupeCustomDubbers();
syncDubbersList();
loadDubbersFromCloud();
syncGenreDropdowns();
syncCountryDropdowns();
toggleNewGenreInput();
toggleNewCountryInput();
renderHomeAds();
loadMoviesFromCloud();
toggleEpisodeInputs();
generateEpisodeInputs();

if (window.location.hash === "#owner-cama") show("ownerPortal");
applyFiltersFromUrl();

/* SEO deep links: /#movie-<slug> (WhatsApp, Google /m/<slug> redirects) + /watch/... real watch URLs */
function movieSlugFor(t){return String(t||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");}
const DEFAULT_TITLE = document.title;
function watchPathFor(m, epNum){
  const slug = movieSlugFor(m && m.title);
  const hasParts = !!getMovieParts(m);
  const isTv = !hasParts && ((m && m.type === "series") || (Array.isArray(m && m.episodes) && m.episodes.length > 0));
  if (isTv) {
    const n = (epNum && epNum > 0) ? epNum : (m.episodes && m.episodes[0] ? (m.episodes[0].num || 1) : 1);
    return "/watch/tv/" + slug + "/1/" + n;
  }
  return "/watch/movie/" + slug;
}
function setWatchTitle(m, extra){
  try { document.title = (m && m.title ? m.title : "CamaFlix") + (extra || "") + " | Agasobanuwe mu Kinyarwanda | Camaflix Films"; } catch (e) {}
}
function tryOpenFromHash(){
  const h=(window.location.hash||"").replace(/^#/,"");
  if(h.startsWith("dubber-"))return openDubberFromSlug(h.slice(7));
  if(h.startsWith("genre-"))return openGenreFromSlug(h.slice(6));
  if(!h.startsWith("movie-"))return true;
  const slug=h.slice(6).replace(/^-+|-+$/g,"").toLowerCase();
  if(!slug)return true;
  const m=MOVIES.find(x=>movieSlugFor(x.title)===slug);
  if(!m)return false;
  openMovie(m.title);
  return true;
}
function tryOpenFromWatchPath(pushIt){
  const path=window.location.pathname||"";
  if(!path.startsWith("/watch/"))return false;
  const seg=path.split("/").filter(Boolean);
  const slug=String(seg[2]||"").toLowerCase().replace(/^-+|-+$/g,"");
  if(!slug)return true;
  const m=MOVIES.find(x=>movieSlugFor(x.title)===slug);
  if(!m)return false;
  const epA=parseInt(seg[3],10)||0;
  const epNum=parseInt(seg[4],10)||epA;
  openMovie(m.title,false,{push:!!pushIt,epNum:epNum});
  return true;
}
window.addEventListener("hashchange",tryOpenFromHash);
(function hashOpenLoop(){
  const isWatch=(window.location.pathname||"").startsWith("/watch/");
  if(isWatch?tryOpenFromWatchPath(true):tryOpenFromHash())return;
  let tries=0;const t=setInterval(()=>{
    if((isWatch?tryOpenFromWatchPath(true):tryOpenFromHash())||++tries>=10)clearInterval(t);
  },700);
})();
handleRefParam();
updateTournamentGate();

/* Nav URL routing: top-bar pages update the URL (#movies, #vip, #about, ...) and back/forward navigates */
function applyHashPage(){
  const path=window.location.pathname||"/";
  if(path.startsWith("/watch/")){ tryOpenFromWatchPath(false); return; }
  const h=(window.location.hash||"").replace(/^#/,"");
  if(!h){
    if(document.title!==DEFAULT_TITLE){ currentMovie=null; document.title=DEFAULT_TITLE; show("home",false); }
    return;
  }
  if(h.startsWith("dubber-")){ openDubberFromSlug(h.slice(7)); return; }
  if(h.startsWith("genre-")){ openGenreFromSlug(h.slice(6)); return; }
  if(h.startsWith("movie-")||h==="owner-cama")return;
  const el=document.getElementById(h);
  if(el&&el.classList.contains("page")&&!el.classList.contains("active"))show(h,false);
}
window.addEventListener("popstate",applyHashPage);
if((window.location.hash||"").replace(/^#/,""))applyHashPage();

/* PWA: service worker + install prompt */
if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));

let deferredInstall = null;
const installBtnEl = document.getElementById("installBtn");

try { const v = (parseInt(localStorage.getItem("camaflix_visits_v1") || "0", 10) || 0) + 1; localStorage.setItem("camaflix_visits_v1", String(v)); } catch (e) {}
window.addEventListener("offline", () => { const t = document.getElementById("offlineToast"); if (t) t.style.display = "block"; });
window.addEventListener("online", () => { const t = document.getElementById("offlineToast"); if (t) t.style.display = "none"; });
if (!navigator.onLine) { const t = document.getElementById("offlineToast"); if (t) t.style.display = "block"; }
function installBannerRecentlyDismissed() {
  try {
    const off = +(localStorage.getItem("camaflix_install_banner_off") || 0);
    return off && (Date.now() - off < 3 * 864e5);
  } catch (e) { return false; }
}

function maybeShowInstallBanner() {
  if (installBannerRecentlyDismissed()) return;
  let visits = 0;
  try { visits = parseInt(localStorage.getItem("camaflix_visits_v1") || "0", 10) || 0; } catch (e) {}
  if (visits < 2) return;
  const el = document.getElementById("installBanner");
  if (el) el.style.display = "flex";
}

function dismissInstallBanner() {
  try { localStorage.setItem("camaflix_install_banner_off", String(Date.now())); } catch (e) {}
  const el = document.getElementById("installBanner");
  if (el) el.style.display = "none";
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstall = e;
  if (installBtnEl) installBtnEl.style.display = "";
  maybeShowInstallBanner();
});
window.addEventListener("appinstalled", () => {
  deferredInstall = null;
  if (installBtnEl) installBtnEl.style.display = "none";
  try { localStorage.setItem("camaflix_install_banner_off", String(Date.now())); } catch (e) {}
  const el = document.getElementById("installBanner");
  if (el) el.style.display = "none";
});
function promptInstall() {
  if (!deferredInstall) {
    alert("To install the Camaflix Films app, open your browser menu (\u22ee on Chrome PC, or Share on iPhone) and choose \"Install app\" / \"Add to Home Screen\".");
    return;
  }
  deferredInstall.prompt();
  deferredInstall.userChoice.then(() => {
    deferredInstall = null;
    if (installBtnEl) installBtnEl.style.display = "none";
    const el = document.getElementById("installBanner");
    if (el) el.style.display = "none";
  }).catch(() => {});
}

const IS_IOS = /iphone|ipad|ipod/i.test(navigator.userAgent || "");
if (IS_IOS && !window.navigator.standalone && !installBannerRecentlyDismissed()) {
  const hint = document.getElementById("ibIosHint");
  const btn = document.getElementById("ibInstall");
  if (hint) hint.style.display = "";
  if (btn) btn.style.display = "none";
  maybeShowInstallBanner();
}

(function(){
function adFree(){
if(/smart-tv|smarttv|googletv|appletv|hbbtv|netcast|web0s|webos|tizen|bravia|vizio|roku|firetv|aft[bsmkt]|crkey|android tv|viera/i.test(navigator.userAgent))return true;
try{
if(localStorage.getItem("camaflix_owner_device")==="1")return true;
var exp=Date.parse(localStorage.getItem("camaflix_vip_ok")||"");
if(exp&&Date.now()<exp)return true;
}catch(e){}
return false;
}
window.camaflixAdFree=adFree;
if(adFree())return;
var mk=function(src){var s=document.createElement("script");s.dataset.cfasync="false";s.async=true;try{s.fetchPriority="high";}catch(e){}s.src=src;document.body.appendChild(s);};
window.camaflixAds=function(fn){setTimeout(function(){try{fn();}catch(e){}},0);};
/* SAME PATTERN AS AGASOBANUYENOW: every pop does exactly this —
   1) window.open(destination, "_blank")  2) win.focus()  3) window.location.href = ad.
   HARD RULE: the old tab is only ever sent to the ad AFTER the destination tab
   really exists (window.open returned a window). If the popup blocker killed
   window.open (some fresh devices do), the roles flip — the ad is opened in a
   new tab and the CURRENT tab goes to the destination — so a click can NEVER
   swallow the site: the visitor always lands on what they tapped. */
window.camaflixSwapTabs=function(dest,ad){
try{sessionStorage.setItem("camaflix_popped_ever","1");}catch(eS1){}
try{sessionStorage.setItem("camaflix_swapped","1");}catch(eS2){}
try{sessionStorage.setItem("camaflix_last_pop",String(Date.now()));}catch(eS3){}
var w=null;
try{w=window.open(dest,"_blank");}catch(eO){}
if(w){
try{w.focus();}catch(eF){}
/* destination tab exists — now the old tab goes to the ad, exactly like agasobanuyenow */
window.location.href=ad;
return;
}
/* popup blocked: open the AD in a new tab instead and keep the destination
   in the current tab. If even that is blocked, the visitor simply navigates
   to the destination here — never stranded on the ad. */
try{
var a=document.createElement("a");
a.href=ad;a.target="_blank";a.rel="noopener";
document.body.appendChild(a);a.click();a.remove();
}catch(eA){}
window.location.href=dest;
};
/* Zone scripts load exactly like agasobaAds: first scroll/tap/key OR 3s after load.
   No raw fallback: the zones are only ever allowed to load on a session where the
   click-pop already ran, so they never hijack the tab by themselves. */
(function(){
var q=[function(){mk("https://bauval.org/21/979eb1c2d61355553e965ed45782e0c4");},function(){mk("https://bauval.org/14/3e2adca22f651ddef72c1e7caa8fb82b");},function(){mk("https://abscloud.org/1/362e6d8cf18bfbc9e85d3e5393345f18");}];
var ready=false;
var evs=["pointerdown","touchstart","keydown","scroll"];
function start(){
if(ready)return;ready=true;
evs.forEach(function(ev){window.removeEventListener(ev,start,true);});
q.forEach(function(fn,i){setTimeout(function(){try{fn();}catch(e){}},i*120);});
}
evs.forEach(function(ev){window.addEventListener(ev,start,{capture:true,passive:true});});
window.addEventListener("load",function(){setTimeout(start,3000);});
})();
})();

(function(){var L="https://araplhn.org/4/7eb381303d8949517ae8d2deb4e174a2";
if(window.camaflixAdFree&&window.camaflixAdFree())return;
var taps=0;
function fire(){
window.camaflixSwapTabs(window.location.href,L);
}
document.addEventListener("click",function(e){
var t=e.target;
if(!t||!t.closest)return;
if(t.closest('#ownerPortal, .admin-row, .logo'))return;
if(t.closest('button,input,select,textarea,label,video,iframe,[role="button"],.notif-close,a,[onclick*="openMovie"]'))return;
taps++;
if(taps%5===0)fire();
},true);})();

(function(){
var POP_URL="https://araplhn.org/4/7eb381303d8949517ae8d2deb4e174a2";
if(window.camaflixAdFree&&window.camaflixAdFree())return;
var ENABLE_AFTER=1000,REPEAT_DELAY=1000,armed=false;
setTimeout(function(){armed=true;},ENABLE_AFTER);
function slugFor(t){return String(t||"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");}
document.addEventListener("click",function(e){
if(!armed)return;
var t=e.target;
if(!t||!t.closest)return;
if(t.closest('#ownerPortal, .admin-row, .logo'))return;
if(t.closest('button,input,select,textarea,label,video,iframe,[role="button"],.notif-close'))return;
if(t.closest('a[href^="mailto:"],a[href^="tel:"],a[href*="wa.me"],a[href*="whatsapp.com"],a[href*="youtube.com"],a[href*="tiktok.com"],a[href*="facebook.com"],a[href*="twitter.com"],a[href*="instagram.com"],a[href="#"],a[data-dl]'))return;
var now=Date.now();
var last=0;
try{last=parseInt(sessionStorage.getItem("camaflix_last_pop"),10)||0;}catch(err){}
if(now-last<REPEAT_DELAY)return;
var href="";
var el=t;
while(el&&el.nodeName!=="A"){el=el.parentElement;}
if(el&&el.href){var raw=el.getAttribute("href")||"";if(raw&&raw.charAt(0)!=="#")href=el.href;}
if(!href){
var card=t.closest('[onclick*="openMovie"]');
if(card){var mt=(card.getAttribute("onclick")||"").match(/openMovie\('((?:\\.|[^'])*)'/);
if(mt){var slug=slugFor(mt[1].replace(/\\(.)/g,"$1"));if(slug)href=window.location.origin+"/m/"+slug;}}
}
if(!href)return;
if(el)e.preventDefault();
e.stopPropagation();
try{window.__cfNavPending=false;}catch(err){}
window.camaflixSwapTabs(href,POP_URL);
},true);
})();

(function(){
var v = document.getElementById("driveVideo");
if (!v) return;
function seekRel(d){ try { if (!v.seekable || !v.seekable.length) return; var dur = v.duration || 1e9; v.currentTime = Math.max(0, Math.min(dur, v.currentTime + d)); } catch(e){} }
var lastTap = 0, lastX = 0;
v.addEventListener("touchend", function(e){
  var now = Date.now();
  var x = (e.changedTouches && e.changedTouches[0]) ? e.changedTouches[0].clientX : 0;
  if (now - lastTap < 350 && Math.abs(x - lastX) < 90) {
    var r = v.getBoundingClientRect();
    seekRel(x - r.left < r.width / 2 ? -10 : 10);
    lastTap = 0;
  } else { lastTap = now; lastX = x; }
}, true);
v.addEventListener("dblclick", function(e){
  var r = v.getBoundingClientRect();
  seekRel(e.clientX - r.left < r.width / 2 ? -10 : 10);
});
})();

(function(){
var SEASONAL = false;
try { var d = new Date(), m = d.getMonth(), dd = d.getDate(); SEASONAL = (m === 11 && dd >= 15) || (m === 0 && dd <= 7); } catch (e) {}
function xmasOff() { try { return localStorage.getItem("camaflix_xmas_off") === "1"; } catch (e) { return false; } }
function applyHook() {
  var on = document.body.classList.contains("christmas-theme") && !xmasOff();
  document.body.classList.toggle("xmas", on);
  document.documentElement.classList.toggle("xmas", on);
}
function enableTheme() {
  /* Swap app icon (launcher/splash manifest) and favicons to the Santa-hat edition */
  try {
    var man = document.querySelector('link[rel="manifest"]');
    if (man) man.setAttribute("href", "/manifest-xmas.json");
    var apple = document.querySelector('link[rel="apple-touch-icon"]');
    if (apple) apple.setAttribute("href", "/assets/xmas-logo.jpg");
    var favSvg = document.querySelector('link[rel="icon"][type="image/svg+xml"]');
    if (favSvg) favSvg.setAttribute("href", "/assets/xmas-logo.jpg");
  } catch (e) {}
  document.body.classList.add("christmas-theme");
  applyHook();
}
function disableTheme() {
  document.body.classList.remove("christmas-theme");
  applyHook();
}
var force = null;
try { force = localStorage.getItem("camaflix_xmas_force"); } catch (e) {}
if (force === "1" || (force !== "0" && SEASONAL)) enableTheme();
else applyHook();
window.addEventListener("load", function() {
  if (!window._supabase) return;
  try {
    _supabase.from("settings").select("value").eq("key", "xmas_theme").limit(1).then(function(res) {
      var v = res && res.data && res.data[0] && res.data[0].value;
      if (v === "on") enableTheme();
      else if (v === "off") disableTheme();
    });
  } catch (e) {}
});
window.toggleXmas = function () {
  try { localStorage.setItem("camaflix_xmas_off", xmasOff() ? "0" : "1"); } catch (e) {}
  applyHook();
};
})();

(()=>{
  const box=document.getElementById("cf-rot-intro");if(!box)return;
  if(sessionStorage.getItem("camaflix_intro_seen")){box.remove();return}
  sessionStorage.setItem("camaflix_intro_seen","1");
  const idx=parseInt(localStorage.getItem("camaflix_intro_idx")||"0",10)%5;
  localStorage.setItem("camaflix_intro_idx",String((idx+1)%5));

  let stars='<svg class="cf-para-stars" viewBox="0 0 350 350">';
  for(let s=0;s<22;s++){const a=(-205+s*10.5)*Math.PI/180,x=(175+142*Math.cos(a)).toFixed(1),y=(190+142*Math.sin(a)).toFixed(1);stars+=`<circle cx="${x}" cy="${y}" r="3.4" fill="#fde047"/>`}
  stars+='</svg>';

  const views=[
    '<div class="cf-nf-ribbons"></div><div class="cf-nf-letter">C</div><div class="cf-tag">CAMAFLIX ORIGINAL</div>',
    '<div class="cf-wt-mist"></div><div class="cf-wt-title">CAMAFLIX</div><div class="cf-tag">FILMS • PRESENT</div>',
    '<div class="cf-univ-stars"></div><div class="cf-univ-flare"></div><div class="cf-univ-globe"></div><div class="cf-univ-ring"></div><div class="cf-title">CAMAFLIX</div><div class="cf-tag">UNIVERSAL STREAMING</div>',
    '<div class="cf-para-sky"></div>'+stars+'<div class="cf-para-back"></div><div class="cf-para-peak"></div><div class="cf-title">CAMAFLIX</div><div class="cf-tag">PARAMOUNT COLLECTION</div>',
    '<div class="cf-col-rays"></div><div class="cf-col-torch"></div><div class="cf-col-ped"></div><div class="cf-title">CAMAFLIX</div><div class="cf-tag">COLUMBIA CINEMA EDITION</div>'
  ];
  box.innerHTML=views[idx]+'<button type="button" id="cf-skip-intro">Skip Intro ▸</button>';
  document.getElementById("cf-skip-intro").onclick=()=>box.remove();

  const play=()=>{try{const C=window.AudioContext||window.webkitAudioContext;if(!C)return;const c=new C();if(c.state==="suspended")c.resume();const t=c.currentTime,e=c.createDelay(),f=c.createGain();e.delayTime.value=.24;f.gain.value=.35;e.connect(f);f.connect(e);e.connect(c.destination);const v=(d,tp,f1,f2,dur,vol)=>{const o=c.createOscillator(),g=c.createGain();o.type=tp;o.frequency.setValueAtTime(f1,t+d);o.frequency.exponentialRampToValueAtTime(f2,t+d+dur);g.gain.setValueAtTime(.001,t+d);g.gain.exponentialRampToValueAtTime(vol,t+d+.08);g.gain.exponentialRampToValueAtTime(.0001,t+d+dur);o.connect(g);g.connect(c.destination);g.connect(e);o.start(t+d);o.stop(t+d+dur)};if(idx===0){v(.2,"triangle",118,46,.42,.65);v(.58,"triangle",98,35,3,.85)}else if(idx===1){[523.25,659.25,783.99,1046.5].forEach((hz,i)=>v(i*.3,"sine",hz,hz,3.2,.22))}else if(idx===2){v(.15,"sine",65.4,65.4,3.6,.5);v(.5,"sawtooth",196,196,3.3,.18);v(.95,"triangle",261.6,261.6,3,.3)}else if(idx===3){[261.6,329.6,392,493.9,659.3,784].forEach((hz,i)=>v(i*.26,"sine",hz,hz,2.8,.22))}else{v(.15,"sine",73.4,73.4,3.6,.5);v(.45,"triangle",146.8,146.8,3.4,.28);v(.85,"sine",293.7,293.7,3.1,.25)}}catch(err){}};
  play();document.addEventListener("pointerdown",play,{once:true});
  setTimeout(()=>{if(document.body.contains(box))box.remove()},6050);
})();

(function () {
  function linkifyComments() {
    document.querySelectorAll(".comment-text").forEach(function (el) {
      if (el.dataset.linkified) return;
      if (el.innerHTML.indexOf("http") === -1) { el.dataset.linkified = "1"; return; }
      el.dataset.linkified = "1";
      el.innerHTML = el.innerHTML.replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>');
    });
  }
  function init() {
    var list = document.getElementById("movieCommentsList");
    if (list && window.MutationObserver) {
      new MutationObserver(function () { linkifyComments(); }).observe(list, { childList: true, subtree: true });
    }
    linkifyComments();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();

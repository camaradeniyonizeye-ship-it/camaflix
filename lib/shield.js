/* Anti-scraping shield for CamaFlix API functions.
   Real browsers, search-engine crawlers (Google indexing stays on), social
   link previews and Cloudflare cron pass; scripted fetchers (curl, python,
   node, proxies, headless bots) get 403 like on the source sites. Admin calls
   that carry the PIN header pass through to /api/admin where the PIN is
   checked. */

const BLOCKED = /curl\/|wget|python|urllib|scrapy|aiohttp|httpx|axios|node-fetch|undici|got\/|go-http-client|java\/|apache-httpclient|okhttp|libwww-perl|postman|insomnia|dalvik|zgrab|masscan|nmap|puppeteer|playwright|phantomjs|headlesschrome|bytespider|ccbot|claudebot|gptbot|amazonbot|semrushbot|ahrefsbot|mj12bot|dotbot|petalbot|dataforseo|serpstatbot|blexbot|megadroidbot|papersbot|withrome|omgilibot|omgili/i;

const SEARCH_BOTS = /googlebot|google-inspectiontool|bingbot|bingpreview|applebot|duckduckbot|yandexbot|yandeximages|bravebot|mojeekbot|europeana/i;

const SOCIAL_BOTS = /facebookexternalhit|whatsapp|telegrambot|twitterbot|linkedinbot|slackbot|discordbot|skypeuripreview|viber|pinterestbot|embedly|redditbot|tumblr|snapchat|imessage/i;

const BROWSER = /mozilla\/|msie\s|trident\/|opera/i;

function blocked(req) {
  const h = (req && req.headers) || {};
  const ua = String(h["user-agent"] || h["User-Agent"] || "");
  if (SEARCH_BOTS.test(ua) || SOCIAL_BOTS.test(ua)) return false;
  /* Cloudflare cron bridge (scripts/patch-worker-cron.mjs) calls the cron
     routes with Authorization: Bearer <CRON_SECRET>. */
  const cronSecret = String(process.env.CRON_SECRET || "");
  if (cronSecret && h["authorization"] === "Bearer " + cronSecret) return false;
  if (h["x-admin-pin"]) return false;
  if (!ua) return true;
  if (BLOCKED.test(ua)) return true;
  if (!BROWSER.test(ua)) return true;
  return false;
}

module.exports = { blocked };

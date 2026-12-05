/* Ad network support. The FOUR zone snippets (bauval 21 native banner,
   bauval 14, araplhn 4, abscloud 1) load exactly ONCE per page - lazily,
   via the agasobanuyenow-style loader in app/08-boot.js (pop-first, and
   only for visitors who are not ad-free). This module only provides the
   shared CSS and the native banner mount point used by every page.
   Ad-free rules (TV mode, VIP members, owner devices) live in
   window.camaflixAdFree (app/08-boot.js) and in the mount's inline guard. */
const ADNET_BANNER_ID = "container-979eb1c2d61355553e965ed45782e0c4";

const ADNET_STYLE = "<style>" +
  ".adnet-native{width:100%;min-height:280px;margin:10px auto;display:flex;flex-direction:column;align-items:center;justify-content:center}" +
  "@media(min-width:769px){.adnet-native{min-height:180px}}" +
  "</style>";

const ADNET_HEAD = ADNET_STYLE;

/* Native banner mount: one wrap per page, reserved height (zero layout
   shift), removed entirely for TV mode, VIP members and owner devices. */
const ADNET_BANNER = '<div class="adnet-native"><div id="' + ADNET_BANNER_ID + '"></div><script>' +
  "(function(){try{" +
  'var tv=document.documentElement.classList.contains("tv");' +
  'var v=null;try{v=localStorage.getItem("camaflix_vip_ok");}catch(e){}' +
  'var vip=v==="1"||(v&&!isNaN(Date.parse(v))&&Date.parse(v)>Date.now());' +
  'var ow=false;try{ow=localStorage.getItem("camaflix_owner_device")==="1";}catch(e){}' +
  'if(tv||vip||ow){var el=document.getElementById("' + ADNET_BANNER_ID + '");if(el&&el.parentNode)el.parentNode.removeChild(el);}' +
  "}catch(e){}})();" +
  "</script></div>";

module.exports = { ADNET_HEAD, ADNET_BANNER, ADNET_BANNER_ID };

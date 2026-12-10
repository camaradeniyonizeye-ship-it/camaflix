import DocPage from "../doc-page";
import STATIC_PAGES from "../../../lib/static-pages";

export const revalidate = 300;

/* Cross-browser VIP recovery: opening the site with /favorites?vip=<code>
   (the "Copy Recovery Link" target) validates the pass against the live
   Supabase activation endpoint and restores it into this browser's
   localStorage — the same one-device rules as manual activation apply. */
const RECOVERY_SCRIPT = `<script>
(function(){
  try{
    var q=new URLSearchParams(window.location.search||"");
    var code=q.get("vip")||q.get("vip_recover");
    if(!code)return;
    var v=localStorage.getItem("camaflix_vip_ok");
    var active=v==="1"||(v&&Date.parse(v)>Date.now());
    if(active){q.delete("vip");q.delete("vip_recover");var qs=q.toString();history.replaceState(null,"",window.location.pathname+(qs?"?"+qs:"")+window.location.hash);return;}
    var dev=localStorage.getItem("camaflix_device_id");
    if(!dev){dev="dev_"+Date.now()+"_"+Math.random().toString(36).slice(2,10);localStorage.setItem("camaflix_device_id",dev);}
    fetch("/api/admin",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({scope:"vip",action:"activate",code:code,device:dev})})
      .then(function(r){return r.json();})
      .then(function(j){
        if(j&&j.expires_at){var ms=Date.parse(j.expires_at);if(ms&&ms>Date.now()){localStorage.setItem("camaflix_vip_ok",new Date(ms).toISOString());localStorage.setItem("camaflix_vip_code",code);}}
        q.delete("vip");q.delete("vip_recover");var qs2=q.toString();history.replaceState(null,"",window.location.pathname+(qs2?"?"+qs2:"")+window.location.hash);
      }).catch(function(){});
  }catch(e){}
})();
</script>`;

export default function Page() {
  const doc = STATIC_PAGES.favorites.includes("</body>")
    ? STATIC_PAGES.favorites.replace("</body>", RECOVERY_SCRIPT + "</body>")
    : STATIC_PAGES.favorites + RECOVERY_SCRIPT;
  return <DocPage doc={doc} />;
}

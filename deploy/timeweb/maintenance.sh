#!/usr/bin/env bash
set -euo pipefail
slot=$(cat /opt/juicer/active-slot)
[[ "$slot" = blue || "$slot" = green ]]
docker exec -i "juicer-web-$slot" node - <<'JS'
(async()=>{let failed=false;for(const task of ['publish','ops']){try{const r=await fetch(`http://127.0.0.1:3000/api/cron/${task}`,{method:'POST',headers:{Authorization:`Bearer ${process.env.CRON_SECRET}`},signal:AbortSignal.timeout(task==='publish'?240000:40000)});if(!r.ok)throw Error(`HTTP ${r.status}`);console.log(task,JSON.stringify(await r.json()))}catch(e){failed=true;console.error(task,e.name)}}if(failed)process.exitCode=1})()
JS

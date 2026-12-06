#!/usr/bin/env bash
# No schema migration here. A changed migration set requires a reviewed release-specific recovery procedure.
set -euo pipefail
BASE=/opt/brokeriq
PIN="${1:?full candidate commit required}"
BACKUP="${2:?verified scoped backup directory required}"
[[ "$PIN" =~ ^[a-f0-9]{40}$ ]] && [[ "$BACKUP" =~ ^/opt/brokeriq/backups/production-[0-9]{8}T[0-9]{6}Z$ ]] || exit 2
export PATH="$BASE/runtime/node/bin:$PATH" COREPACK_HOME="$BASE/runtime/corepack"
# systemd can omit HOME. Require the existing staging daemon instead of letting
# PM2 spawn another daemon with a different registry and competing listeners.
export HOME=/root PM2_HOME=/root/.pm2
[ -S "$PM2_HOME/rpc.sock" ] && [ -S "$PM2_HOME/pub.sock" ] || { echo 'Existing staging PM2 sockets are required' >&2; exit 1; }
PM2_PID="$(cat "$PM2_HOME/pm2.pid")"
[[ "$PM2_PID" =~ ^[0-9]+$ ]] && kill -0 "$PM2_PID" || { echo 'Existing staging PM2 daemon is required' >&2; exit 1; }
exec 9>"$BASE/activation.lock"; flock -n 9 || exit 1
CANDIDATE="$BASE/releases/rc-${PIN:0:12}"
OLD="$(readlink -f "$BASE/current")"
[ "$OLD" != "$CANDIDATE" ] && [ "$(cat "$CANDIDATE/.candidate-build-complete")" = "$PIN" ]
node - "$CANDIDATE" "$OLD" "$BACKUP" <<'JS'
const fs=require('fs'),path=require('path'),crypto=require('crypto');const [candidate,old,backup]=process.argv.slice(2);
if(!/^\/opt\/brokeriq\/releases\/rc-[a-f0-9]{12}$/.test(old))throw Error('Unreviewed current release path');
const proof=JSON.parse(fs.readFileSync(backup+'/offhost-restore-proof.json'));if(proof.result!=='VERIFIED_SCRATCH_RESTORE_NO_APPLICATION_STARTED')throw Error('Actual restore proof required');
const digest=root=>fs.readdirSync(root+'/apps/api/prisma/migrations').filter(n=>n!=='migration_lock.toml').sort().map(n=>n+':'+crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'apps/api/prisma/migrations',n,'migration.sql'))).digest('hex')).join('\n');
if(digest(candidate)!==digest(old))throw Error('Migration set differs: release-specific rehearsed recovery is required');
const previous=JSON.parse(fs.readFileSync(old+'/release-manifest.json'));
const file='/opt/brokeriq/ops/rollback-ecosystem-'+path.basename(candidate)+'.cjs';if(fs.existsSync(file))throw Error('Rollback file exists; inspect previous attempt before retrying');
const pm2=require('/usr/lib/node_modules/pm2');
async function captureRollback() {
  await new Promise((resolve,reject)=>pm2.connect(error=>error?reject(error):resolve()));
  let apps;
  try { apps=await new Promise((resolve,reject)=>pm2.list((error,value)=>error?reject(error):resolve(value))); }
  finally { pm2.disconnect(); }
  const pinned={};
  for(const [name,kind,entry] of [['brokeriq-api','api','dist/src/main.js'],['brokeriq-web','web','node_modules/next/dist/bin/next']]) {
    const matches=apps.filter(app=>app.name===name);
    if(matches.length!==1||matches[0].pm2_env.status!=='online')throw Error(`Expected one online ${name} process`);
    const cwd=matches[0].pm2_env.pm_cwd, script=matches[0].pm2_env.pm_exec_path;
    const rootPattern=/^\/opt\/brokeriq\/releases\/rc-[a-f0-9]{12}$/;
    const root=typeof cwd==='string'&&cwd.endsWith(`/apps/${kind}`)?cwd.slice(0,-(`/apps/${kind}`).length):'';
    if(!rootPattern.test(root)||fs.realpathSync(root)!==root||
       fs.realpathSync(cwd)!==cwd||script!==`${cwd}/${entry}`||
       !fs.realpathSync(script).startsWith(root+'/'))
      throw Error(`Unreviewed ${name} release path`);
    const manifest=JSON.parse(fs.readFileSync(root+'/release-manifest.json','utf8'));
    const manifestCommit=kind==='api'?manifest.android?.commit:manifest.portals?.commit;
    if(typeof manifestCommit!=='string'||!manifestCommit.startsWith(path.basename(root).slice(3)))
      throw Error(`${name} release manifest does not match its process path`);
    if(kind==='api'&&root!==old)throw Error('Current API release and live API process differ');
    if(kind==='web'&&root!==old&&!fs.existsSync(root+'/.web-build-complete'))
      throw Error('Separate Web release lacks its completed build marker');
    pinned[name]={cwd,script};
  }
  const rollback=`const base=require('/opt/brokeriq/ecosystem.config.js');const pinned=${JSON.stringify(pinned)};const apps=base.apps.filter(a=>Object.hasOwn(pinned,a.name)).map(a=>({...a,...pinned[a.name]}));if(apps.length!==2)throw Error('Both BrokerIQ rollback processes are required');module.exports={apps};\n`;
  fs.writeFileSync(file,rollback,{mode:0o600});
  fs.writeFileSync(candidate+'/.processes-before.json',JSON.stringify(apps.map(a=>({name:a.name,pid:a.pid,status:a.pm2_env.status,cwd:a.pm2_env.pm_cwd,script:a.pm2_env.pm_exec_path,restarts:a.pm2_env.restart_time}))));
  fs.writeFileSync(candidate+'/.previous-release.json',JSON.stringify({root:old,manifest:previous,rollbackProcesses:pinned,rollbackConfig:file}),{mode:0o600});
}
captureRollback().catch(error=>{console.error(error);process.exitCode=1});
JS
HASH="$(node -e 'console.log(require(process.argv[1]).android.sha256)' "$CANDIDATE/release-manifest.json")"
CODE="$(node -e 'console.log(require(process.argv[1]).android.versionCode)' "$CANDIDATE/release-manifest.json")"
if ! node "$BASE/ops/prepublish-staging-apk.cjs" "$PIN" "$HASH"; then
 env PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin pm2 reload brokeriq-web --update-env
 prepublished=false
 for i in $(seq 1 20); do
  if node "$BASE/ops/prepublish-staging-apk.cjs" "$PIN" "$HASH"; then prepublished=true; break; fi
  sleep 2
 done
 [ "$prepublished" = true ] || { echo 'APK remained unavailable after the existing web process refreshed; current release retained' >&2; exit 1; }
fi
for name in api web; do
 PID=$(cat "$CANDIDATE/.$name-smoke.pid")
 [ "$(readlink -f /proc/$PID/cwd)" = "$CANDIDATE/apps/$name" ]
 kill -TERM "$PID"
done
rollback() {
 local config="$BASE/ops/rollback-ecosystem-$(basename "$CANDIDATE").cjs"
 ln -s "$OLD" "$BASE/current-recover-${PIN:0:12}"; mv -Tf "$BASE/current-recover-${PIN:0:12}" "$BASE/current"
 node "$BASE/ops/start-pinned-processes.cjs" "$config"
 echo 'Candidate activation rejected; preceding release restored. Runtime-link update was not attempted.' >&2
}
node - "$CANDIDATE/release-manifest.json" <<'JS'
const fs=require('fs');const p=process.argv[2];const m=JSON.parse(fs.readFileSync(p));const now=new Date().toISOString();m.portals.publishedAt=now;m.android.publishedAt=now;fs.writeFileSync(p,JSON.stringify(m,null,2)+'\n');
JS
ln -s "$CANDIDATE" "$BASE/current-next-${PIN:0:12}";mv -Tf "$BASE/current-next-${PIN:0:12}" "$BASE/current"
if ! node "$BASE/ops/start-pinned-processes.cjs" "$BASE/ecosystem.config.js"; then rollback;exit 1;fi
accepted=false
for i in $(seq 1 20); do
 if node "$BASE/ops/verify-active-staging-release.cjs" "$PIN" "$CODE" "$HASH" > "$CANDIDATE/.strict-release-verification.json" 2> "$CANDIDATE/.strict-release-verification-error.json";then accepted=true;break;fi
 sleep 2
done
if [ "$accepted" != true ];then rollback;exit 1;fi
# Crucially sequential: no update is possible before accepted exact API/web/public bytes.
node "$BASE/ops/update-active-release.cjs" "$PIN" > "$CANDIDATE/.runtime-release-verification.json"
cat "$CANDIDATE/.strict-release-verification.json"
cat "$CANDIDATE/.runtime-release-verification.json"

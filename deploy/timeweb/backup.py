#!/usr/bin/env python3
"""Encrypted kz_* backup, complete restore into an isolated disposable PostgreSQL, optional S3 copy.
Never outputs credentials. Root-owned configuration/key/data stay outside the repository.
"""
import subprocess,os,json,pathlib,tempfile,time,datetime,shutil
ROOT=pathlib.Path('/opt/juicer');DEST=ROOT/'backups';KEY=ROOT/'backup.agekey';CA=ROOT/'timeweb-ca.crt'
def run(args,**kw):
 return subprocess.run(args,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,**kw)
def node(code):
 slot=(ROOT/'active-slot').read_text().strip()
 if slot not in ('blue','green'):raise RuntimeError('Invalid active slot')
 return run(['docker','exec','-i','juicer-web-'+slot,'node','-'],input=code.encode()).stdout
os.umask(0o077);DEST.mkdir(mode=0o700,exist_ok=True)
try:
 if not KEY.exists():run(['age-keygen','-o',str(KEY)])
 recipient=run(['age-keygen','-y',str(KEY)]).stdout.decode().strip()
 # Only connection settings for our PostgreSQL client; no other runtime secrets are exported.
 info=json.loads(node('''const u=new URL(process.env.DATABASE_URL||process.env.TIMEWEB_DATABASE_URL);console.log(JSON.stringify({host:u.hostname,port:u.port||'5432',db:decodeURIComponent(u.pathname.slice(1)),user:decodeURIComponent(u.username),password:decodeURIComponent(u.password),server:process.env.DATABASE_SSL_SERVERNAME||u.hostname}));'''))
 with tempfile.TemporaryDirectory(prefix='backup-',dir=DEST) as work:
  w=pathlib.Path(work);env=w/'database.env'
  fields={'PGHOST':info['server'],'PGPORT':info['port'],'PGDATABASE':info['db'],'PGUSER':info['user'],'PGPASSWORD':info['password'],'PGSSLMODE':'verify-full','PGSSLROOTCERT':'/ca.crt'}
  import ipaddress
  try:ipaddress.ip_address(info['host']);fields['PGHOSTADDR']=info['host']
  except ValueError:pass
  if any('\n' in v or '\r' in v for v in fields.values()):raise RuntimeError('Invalid connection setting')
  env.write_text('\n'.join(k+'='+v for k,v in fields.items())+'\n')
  # PostgreSQL version is supplied at install time after reading server_version_num.
  major=(ROOT/'backup-pg-major').read_text().strip()
  if not major.isdigit() or not 14<=int(major)<=18:raise RuntimeError('Invalid PostgreSQL major')
  image='postgres:'+major+'-bookworm'
  common=['docker','run','--rm','--network','host','--env-file',str(env),'-v',str(CA)+':/ca.crt:ro','-v',work+':/backup']
  run(common+[image,'pg_dump','--format=custom','--no-owner','--no-acl','--table=public.kz_*','--file=/backup/database.dump'])
  dump=w/'database.dump'
  if dump.stat().st_size<1024:raise RuntimeError('Empty archive')
  name='juicer-backup-verify-'+str(os.getpid())
  try:
   run(['docker','run','-d','--name',name,'--network','none','--memory','512m','--cpus','1','-e','POSTGRES_HOST_AUTH_METHOD=trust','-e','PGDATA=/var/lib/postgresql/data/pgdata',image])
   for _ in range(60):
    if subprocess.run(['docker','exec',name,'pg_isready','-U','postgres'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode==0:break
    time.sleep(1)
   else:raise RuntimeError('Restore database did not start')
   # Restore schema, constraints and ALL data, not just an archive listing.
   run(['docker','cp',str(dump),name+':/tmp/database.dump'])
   run(['docker','exec',name,'pg_restore','-U','postgres','-d','postgres','--no-owner','--no-acl','--exit-on-error','/tmp/database.dump'])
   run(['docker','exec',name,'psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1','-c','select count(*) from kz_users; select count(*) from kz_content_items; select count(*) from kz_assets;'])
  finally:subprocess.run(['docker','rm','-fv',name],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
  stamp=datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ');output=DEST/('juicer-'+stamp+'.dump.age')
  run(['age','-r',recipient,'-o',str(output),str(dump)])
  # Confirm the encrypted copy decodes to the verified archive.
  import hashlib
  decoded=w/'decoded.dump';run(['age','-d','-i',str(KEY),'-o',str(decoded),str(output)])
  def digest(p):
   h=hashlib.sha256()
   with p.open('rb') as f:
    for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
   return h.hexdigest()
  if digest(decoded)!=digest(dump):raise RuntimeError('Encrypted archive verification failed')
  offsite=False
  config=ROOT/'backup-s3-uri'
  if config.exists() and config.read_text().strip():
   uri=config.read_text().strip()
   if not uri.startswith('s3://'):raise RuntimeError('Invalid backup S3 URI')
   run(['aws','s3','cp',str(output),uri.rstrip('/')+'/'+output.name]);offsite=True
  state={'at':datetime.datetime.now(datetime.timezone.utc).isoformat(),'restored':True,'size':output.stat().st_size,'offsite':offsite,'archive':output.name}
  ca=json.dumps(CA.read_text());payload=json.dumps(json.dumps(state))
  node('''const pg=require('pg');(async()=>{const u=new URL(process.env.DATABASE_URL||process.env.TIMEWEB_DATABASE_URL);for(const k of ['sslmode','sslrootcert','sslcert','sslkey'])u.searchParams.delete(k);const c=new pg.Client({connectionString:u.href,ssl:{rejectUnauthorized:true,ca:CA,servername:process.env.DATABASE_SSL_SERVERNAME||u.hostname}});await c.connect();await c.query("insert into kz_kv(key,value) values('last_backup',$1::jsonb) on conflict(key) do update set value=excluded.value,updated_at=now()",[PAYLOAD]);await c.end()})().catch(()=>process.exit(1));'''.replace('CA',ca).replace('PAYLOAD',payload))
  print(json.dumps(state))
  # Rotate only our encrypted archives, retaining at least the latest verified one.
  for old in DEST.glob('juicer-*.dump.age'):
   if old!=output and time.time()-old.stat().st_mtime>30*86400:old.unlink()
except Exception as e:
 print('Backup failed:',type(e).__name__)
 raise SystemExit(1)

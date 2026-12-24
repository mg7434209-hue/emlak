const fs=require('fs'), path=require('path'), http=require('http'), crypto=require('crypto');
const ROOT=__dirname, DATA_DIR=process.env.DATA_DIR||path.join(ROOT,'data'), STORE=path.join(DATA_DIR,'site-stats.json');
// GÜN = Türkiye günü (UTC+3, yaz saati yok): eskiden UTC kullanıldığı için "Bugün" sayacı gece 03.00'te sıfırlanıyordu.
const trDay=()=>new Date(Date.now()+3*3600*1000).toISOString().slice(0,10);
function load(){try{return JSON.parse(fs.readFileSync(STORE,'utf8'))}catch(e){return {total:0,today:0,date:trDay(),seen:{},base0:true}}}
let S=load();
function save(){fs.mkdirSync(DATA_DIR,{recursive:true});fs.writeFileSync(STORE+'.tmp',JSON.stringify(S));fs.renameSync(STORE+'.tmp',STORE)}
// KVKK: ham IP SAKLANMAZ. Günlük tekilleştirme için tuzlu özet tutulur; eski kayıttaki ham IP anahtarları açılışta silinir.
if(!S.salt)S.salt=crypto.randomBytes(16).toString('hex');
if(S.seen&&Object.keys(S.seen).some(k=>/[.:]/.test(k)))S.seen={};
// UYDURMA RAKAM YOK: sayaç eskiden 1000'den başlatılıyordu. Tek seferlik düzeltme: o 1000 düşülür, bundan sonra yalnız gerçek sayı gösterilir.
if(!Number.isFinite(S.total)||S.total<0)S.total=0;
if(!S.base0){S.total=Math.max(0,S.total-1000);S.base0=true;try{save()}catch(e){/* bir sonraki ziyarette yazılır */}}
function touch(ip){const d=trDay();if(S.date!==d){S.date=d;S.today=0;S.seen={}};const k=crypto.createHash('sha256').update(S.salt+d+String(ip||'?')).digest('hex').slice(0,20);if(!S.seen[k]){S.seen[k]=Date.now();S.total++;S.today++;save()}}
const original=http.createServer;
http.createServer=function(handler){return original.call(http,function(req,res){
  const url=new URL(req.url,'http://localhost'),accept=String(req.headers.accept||'');
  if(url.pathname==='/api/site-stats'&&req.method==='GET'){const body=JSON.stringify({total:S.total||0,today:S.today||0});res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});return res.end(body)}
  const isPage=req.method==='GET'&&accept.includes('text/html')&&!url.pathname.startsWith('/api/');
  if(isPage){try{touch(global.EMLAK_clientIp?global.EMLAK_clientIp(req):req.socket.remoteAddress)}catch(e){/* sayaç yazılamadı: sayfa yine açılır */}}
  return handler(req,res);
})};
require('./server.js');

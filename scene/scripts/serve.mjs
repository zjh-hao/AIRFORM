import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {createReadStream,existsSync,statSync} from 'node:fs';
import {extname,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const args=process.argv.slice(2);
const dev=args.includes('--dev');
const root=fileURLToPath(new URL(dev?'../':'../dist/',import.meta.url));
if(!dev&&!existsSync(resolve(root,'.airform-build'))){
  console.error('找不到生产构建，请先运行 node scripts/build.mjs。');
  process.exit(1);
}
const types={'.json':'application/json; charset=utf-8','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8',
  '.woff2':'font/woff2','.txt':'text/plain; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.wasm':'application/wasm','.glb':'model/gltf-binary'};
const port=Number(process.env.AIRFORM_PORT??(dev?5174:4173)),host='127.0.0.1',url='http://'+host+':'+port;
const index=resolve(root,'index.html');
const pages=new Set([index,resolve(root,'lake.html')]);
const folders=['src','vendor','assets'].map(name=>resolve(root,name)+sep);
const openBrowser=()=>{
  if(args.includes('--open')&&process.platform==='win32'&&!process.env.AIRFORM_NO_OPEN)
    spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true}).on('error',()=>{});
};

const server=createServer((req,res)=>{
  let name;
  try{name=decodeURIComponent(new URL(req.url,url).pathname);}catch{res.writeHead(400).end();return;}
  const path=resolve(root,'.'+(name==='/'?'/index.html':name));
  const allowed=pages.has(path)||folders.some(folder=>path.startsWith(folder));
  if(!allowed||!existsSync(path)||!statSync(path).isFile()){
    res.writeHead(404).end('Not found');return;
  }
  res.setHeader('Cache-Control',dev?'no-store':'no-cache');
  res.setHeader('X-Airform-Project','sakuramachi');
  res.setHeader('Content-Type',types[extname(path)]??'application/octet-stream');
  createReadStream(path).pipe(res);
});

server.once('error',async error=>{
  if(error.code==='EADDRINUSE'&&args.includes('--open')){
    const existing=await fetch(url,{signal:AbortSignal.timeout(1500)}).catch(()=>null);
    if(existing?.ok&&(existing.headers.get('X-Airform-Project')==='sakuramachi'||
        (await existing.text()).includes('<title>AIRFORM · 樱町绘境</title>'))){
      console.log('AIRFORM 已在 '+url+' 运行');
      openBrowser();
      return;
    }
  }
  console.error('无法监听 '+url+'。可通过 AIRFORM_PORT 选择空闲端口。',error.code??error.message);
  process.exitCode=1;
});
server.listen(port,host,()=>{
  console.log('AIRFORM · '+url);
  openBrowser();
});


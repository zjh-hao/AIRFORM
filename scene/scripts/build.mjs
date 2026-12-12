import {cp,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';

const dir=new URL('../dist/',import.meta.url);
await mkdir(dir,{recursive:true});
for(const name of ['index.html','lake.html','src','vendor','assets']){
  await cp(new URL('../'+name,import.meta.url),new URL(name,dir),{recursive:true});
}
await writeFile(new URL('.airform-build',dir),'AIRFORM production\n');
console.log('生产构建 '+fileURLToPath(dir));


import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdtempSync,writeFileSync,rmSync,mkdirSync,symlinkSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as wait} from 'node:timers/promises';

const root=mkdtempSync(join(tmpdir(),'bridge-test-'));
const project=join(root,'test project'), fake=join(root,'cli.mjs');
mkdirSync(project);
writeFileSync(fake,`
import fs from 'node:fs';
const a=process.argv.slice(2);
if(a[0]==='exec'){
  if(!a.includes('read-only'))process.exit(2);
  fs.writeFileSync(a[a.indexOf('-o')+1],fs.readFileSync(0,'utf8'));
} else {
  if(!a.includes('plan')||!a.includes('--sandbox'))process.exit(2);
  if(a[0]==='-p=wait')setTimeout(()=>{},10000);
  else if(a[0]==='-p=bad')console.log('invalid');
  else console.log(JSON.stringify({response:a[0].slice(3)}));
}
`);
const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,BRIDGE_ROOT:project,CODEX_BIN:fake,AGY_BIN:fake},stdio:['pipe','pipe','inherit']});
test.after(async()=>{
  child.stdin.end();
  if(child.exitCode===null)await new Promise(resolve=>child.once('close',resolve));
  rmSync(root,{recursive:true,force:true});
});
const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]();
let id=0;
async function rpc(method,params={}){
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n');
  const msg=JSON.parse((await lines.next()).value);
  assert.equal(msg.id,id);
  return msg.result;
}
async function call(name,args){
  const r=await rpc('tools/call',{name,arguments:args});
  return r.isError?'error':JSON.parse(r.content[0].text);
}
const start=(agent,prompt)=>call(agent+'_start',{cwd:project,prompt});
test('initialize and discover eight tools',async()=>{
  assert.ok((await rpc('initialize',{protocolVersion:'2025-06-18'})).capabilities.tools);
  assert.equal((await rpc('tools/list')).tools.length,8);
});
for(const provider of ['codex','gemini'])test(provider+' returns exact Unicode input',async()=>{
  const prompt='İncele $HOME & "ç"';
  const {jobId}=await start(provider,prompt);
  for(let n=0;n<100;n++){
    const r=await call(provider+'_result',{jobId});
    if(r.state!=='running'){assert.equal(r.answer,prompt);return}
    await wait(30);
  }
  assert.fail('response timeout');
});
test('reject parent and permission overrides',async()=>{
  assert.equal(await call('codex_start',{cwd:root,prompt:'a'}),'error');
  assert.equal(await call('gemini_start',{cwd:project,prompt:'a',permissions:'all'}),'error');
});
test('reject symlink escape',async()=>{
  const link=join(project,'outside');
  symlinkSync(root,link,'junction');
  assert.equal(await call('codex_start',{cwd:link,prompt:'a'}),'error');
});
test('isolate providers and cancel',async()=>{
  const {jobId}=await start('gemini','wait');
  assert.equal(await call('codex_status',{jobId}),'error');
  assert.equal((await call('gemini_cancel',{jobId})).state,'cancelled');
});
test('invalid CLI response fails',async()=>{
  const {jobId}=await start('gemini','bad');
  for(let i=0;i<100;i++){
    const r=await call('gemini_status',{jobId});
    if(r.state!=='running'){assert.equal(r.state,'failed');return}
    await wait(30);
  }
  assert.fail('response timeout');
});

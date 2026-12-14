import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';

const SERVER = { name: 'multi-agent-bridge', version: '0.1.0' };
const jobs = new Map();
const actions = ['start','status','result','cancel'];
const TOOLS = ['codex','gemini'].flatMap(provider => actions.map(action => ({
  name: provider + '_' + action,
  description: action === 'start' ? 'Start a review with '+provider+'. Use only trusted projects. Send no secrets.' : action+' a '+provider+' job by jobId',
  inputSchema: {
    type:'object', additionalProperties:false,
    properties: action==='start' ? {cwd:{type:'string'},prompt:{type:'string',maxLength:6000}} : {jobId:{type:'string'}},
    required: action==='start' ? ['cwd','prompt'] : ['jobId']
  }
})));

function directory(input) {
  const root = process.env.BRIDGE_ROOT;
  if (!root || !path.isAbsolute(root) || typeof input!=='string' || !path.isAbsolute(input))
    throw Error('Set BRIDGE_ROOT and cwd to absolute directories');
  const base=fs.realpathSync(root), cwd=fs.realpathSync(input);
  const rel=path.relative(base,cwd);
  if (base===path.parse(base).root || rel==='..' || rel.startsWith('..'+path.sep) ||
      path.isAbsolute(rel) || !fs.statSync(cwd).isDirectory()) throw Error('Directory outside project');
  return cwd;
}

function start(provider,{cwd,prompt}) {
  cwd=directory(cwd);
  if (typeof prompt!=='string'||!prompt.trim()||prompt.length>6000||prompt.includes('\0')) throw Error('Invalid prompt');
  if ([...jobs.values()].filter(j=>j.child).length>=4) throw Error('Four jobs are already active');
  const codex=provider==='codex';
  const bin=process.env[codex?'CODEX_BIN':'AGY_BIN'];
  if (!bin || !path.isAbsolute(bin) || !fs.statSync(bin).isFile()) throw Error('Configure an absolute CLI file');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'review-'));
  const output=path.join(dir,'answer.txt');
  const args=codex ? ['exec','--ignore-user-config','-s','read-only','-C',cwd,'--skip-git-repo-check','--ephemeral','--json','-o',output,'-']
    : ['-p='+prompt,'--mode','plan','--sandbox','--output-format','json'];
  const model=process.env[codex?'CODEX_MODEL':'AGY_MODEL'];
  if(model) args.splice(1,0,'--model',model);
  const js=/\.[cm]?js$/i.test(bin);
  let child;
  const cleanup=()=>fs.rmSync(dir,{recursive:true,force:true});
  try {
    child=spawn(js?process.execPath:bin,js?[bin,...args]:args,
      {cwd,windowsHide:true,stdio:['pipe',codex?'ignore':'pipe','ignore'],env:{...process.env,NODE_OPTIONS:''}});
  } catch(e){cleanup();throw e}
  const jobId=randomUUID();
  const job={provider,child,state:'running'};
  jobs.set(jobId,job);
  let stdout='';
  job.stop=reason=>{
    if(job.state!=='running')return;
    job.state=reason;
    child.kill('SIGKILL');
  };
  const timer=setTimeout(()=>job.stop('timeout'),30*60_000);
  child.stdin.on('error',()=>{});
  child.on('error',()=>{if(job.state==='running')job.state='failed'});
  child.stdout?.setEncoding('utf8').on('data',s=>{
    if(job.state!=='running')return;
    if(stdout.length+s.length>1024*1024) job.stop('output_limit');
    else stdout+=s;
  });
  child.once('close',code=>{
    clearTimeout(timer);
    try {
      if(job.state==='running'){
        if(code!==0 || (codex && fs.statSync(output).size>1024*1024))throw Error();
        const answer=codex?fs.readFileSync(output,'utf8'):JSON.parse(stdout).response;
        if(typeof answer!=='string'||!answer.trim())throw Error();
        job.answer=answer;
        job.state='completed';
      }
    } catch {job.state='failed'}
    finally {
      delete job.child;
      delete job.stop;
      try {cleanup()} catch {console.error('Temporary review directory cleanup failed')}
      setTimeout(()=>jobs.delete(jobId),15*60_000).unref();
    }
  });
  child.stdin.end(codex?prompt:'');
  return {jobId,state:job.state};
}

function callTool(name,args){
  const tool=TOOLS.find(t=>t.name===name);
  if(!tool||Object.keys(args).some(k=>!tool.inputSchema.required.includes(k)))throw Error('Unsupported tool or argument');
  const [provider,action]=name.split('_');
  if(action==='start')return start(provider,args);
  const job=jobs.get(args.jobId);
  if(!job||job.provider!==provider)throw Error('Unknown job');
  if(action==='cancel')job.stop?.('cancelled');
  return {state:job.state,answer:action==='result'?job.answer:undefined};
}

const send = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);

function handle(request) {
  const { id, method, params } = request;
  const reply = (result) => { if (id !== undefined) send({ jsonrpc: "2.0", id, result }); };
  const fail = (code, message) => { if (id !== undefined) send({ jsonrpc: "2.0", id, error: { code, message } }); };
  try {
    switch (method) {
      case "initialize": return reply({ protocolVersion: params?.protocolVersion ?? "2024-11-05", capabilities: { tools: {} }, serverInfo: SERVER });
      case "ping": return reply({});
      case "tools/list": return reply({ tools: TOOLS });
      case "tools/call": {
        try {
          const out = callTool(params?.name, params?.arguments ?? {});
          return reply({ content: [{ type: "text", text: JSON.stringify(out, null, 2) }] });
        } catch (e) {
          return reply({ isError: true, content: [{ type: "text", text: String(e.message ?? e) }] });
        }
      }
      default:
        if (method?.startsWith("notifications/")) return undefined;
        return fail(-32601, `method not found: ${method}`);
    }
  } catch (e) {
    return fail(-32603, String(e.message ?? e));
  }
}

let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let i;
  while ((i = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, i).trim();
    buffer = buffer.slice(i + 1);
    if (!line) continue;
    try { handle(JSON.parse(line)); } catch { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } }); }
  }
});

function shutdown(){for(const job of jobs.values())job.stop?.('cancelled')}
process.stdin.on('end',shutdown);
for(const sig of ['SIGINT','SIGTERM'])process.on(sig,()=>{shutdown();process.stdin.destroy()});

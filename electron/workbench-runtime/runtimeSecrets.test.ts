// @vitest-environment node
import {describe,it,expect} from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {revealPortableRuntimeSecrets,revealSensitiveRuntimeSecrets,protectPortableRuntimeSecrets} from './runtimeSecrets';
import {emptyState,TaskLedger} from './taskStore';
describe('portable task credentials',()=>{
 it('reseals video keys on another machine without leaking them into normal task state',()=>{const state=emptyState();state.tasks.push({id:'one',title:'video',kind:'video-generation',status:'interrupted',steps:[],checkpoint:{remoteJobId:'remote',sealedApiKey:'machine-a-cipher'},createdAt:1,updatedAt:1});const exported=revealPortableRuntimeSecrets(state,sealed=>sealed==='machine-a-cipher'?'live-api-key':'');expect(exported.tasks[0].checkpoint).toEqual({remoteJobId:'remote',portableApiKey:'live-api-key'});const imported=protectPortableRuntimeSecrets(exported,plain=>`machine-b:${plain.length}`);expect(imported.tasks[0].checkpoint).toEqual({remoteJobId:'remote',sealedApiKey:'machine-b:12'});expect(state.tasks[0].checkpoint?.sealedApiKey).toBe('machine-a-cipher');expect(JSON.stringify(imported)).not.toContain('live-api-key');});
 it('refuses a portable export if the original machine cannot decrypt the polling key',()=>{const state=emptyState();state.tasks.push({id:'one',title:'video',kind:'video-generation',status:'failed',steps:[],checkpoint:{sealedApiKey:'bad'},createdAt:1,updatedAt:1});expect(()=>revealPortableRuntimeSecrets(state,()=>{throw new Error('locked');})).toThrow('无法');});
 it('seals sensitive professional task inputs, checkpoints, outputs and audit steps without changing ordinary tasks',()=>{
  const state=emptyState();
  state.tasks.push({
   id:'sensitive',title:'张三薪酬',kind:'professional-pack',status:'completed',sensitive:true,
   prompt:'{"input":{"idNumber":"11010119900101001X","bankAccount":"6222000011112222"}}',
   origin:{packId:'hr-payroll-cn',version:'1.0.0',releaseDigest:'a'.repeat(64),checkpointVersion:1},
   checkpoint:{rows:[{employee:'张三',medical:'病历原文'}]},result:{summary:'张三实发 10000.00'},
   steps:[{key:'calculate',title:'计算',status:'completed',result:{salary:'10000.00'},updatedAt:1}],createdAt:1,updatedAt:1,
  });
  state.tasks.push({id:'ordinary',title:'普通任务',kind:'agent',status:'completed',prompt:'身份证字段不敏感示例',steps:[],createdAt:1,updatedAt:1});
  const encoded=protectPortableRuntimeSecrets(state,plain=>Buffer.from(plain,'utf8').toString('base64'));
  const serialized=JSON.stringify(encoded);
  for(const secret of ['张三薪酬','11010119900101001X','6222000011112222','病历原文','10000.00'])expect(serialized).not.toContain(secret);
  expect(encoded.tasks[0].checkpoint?.sealedSensitive).toBeTypeOf('string');
  expect(encoded.tasks[1]).toEqual(state.tasks[1]);
  const restored=revealPortableRuntimeSecrets(encoded,value=>Buffer.from(value,'base64').toString('utf8'));
  expect(restored.tasks[0]).toEqual(state.tasks[0]);
  expect(JSON.stringify(state)).toContain('11010119900101001X');
 });
 it('uses the production protect/reveal pair to restore sensitive work while video credentials stay sealed',async()=>{
  const fixture=await fs.mkdtemp(path.join(os.tmpdir(),'myagent-sensitive-ledger-'));
  try{
   const file=path.join(fixture,'runtime.json');
   const encode=(state:ReturnType<typeof emptyState>)=>protectPortableRuntimeSecrets(state,plain=>Buffer.from(plain,'utf8').toString('base64'));
   const decode=(state:ReturnType<typeof emptyState>)=>revealSensitiveRuntimeSecrets(state,value=>Buffer.from(value,'base64').toString('utf8'));
   const ledger=new TaskLedger(file,encode,decode);
   const created=await ledger.create({title:'张三的薪酬任务',kind:'professional-pack',sensitive:true,prompt:'{"salary":"10000.00"}',origin:{packId:'hr-payroll-cn',version:'1.0.0',releaseDigest:'a'.repeat(64),checkpointVersion:1}});
   await ledger.start(created.id);
   await ledger.checkpoint(created.id,{employee:'张三',medical:'病历原文'});
   await ledger.step({taskId:created.id,key:'calculate',title:'薪酬计算',status:'completed',result:{salary:'10000.00'}});
   await ledger.finish(created.id,{result:'实发 10000.00'});
   const video=await ledger.create({title:'视频任务',kind:'video-generation',checkpoint:{remoteJobId:'remote',portableApiKey:'video-polling-secret'}});
   const raw=await fs.readFile(file,'utf8');
   for(const secret of ['张三','10000.00','病历原文','video-polling-secret'])expect(raw).not.toContain(secret);
   const restored=new TaskLedger(file,encode,decode);await restored.load();
   expect(restored.task(created.id)).toMatchObject({
    title:'张三的薪酬任务',prompt:'{"salary":"10000.00"}',result:{result:'实发 10000.00'},
    checkpoint:{employee:'张三',medical:'病历原文'},steps:[{key:'calculate',title:'薪酬计算',result:{salary:'10000.00'}}],
   });
   expect(restored.task(video.id).checkpoint).toEqual({remoteJobId:'remote',sealedApiKey:Buffer.from('video-polling-secret','utf8').toString('base64')});
   expect(restored.task(video.id).checkpoint).not.toHaveProperty('portableApiKey');
  }finally{await fs.rm(fixture,{recursive:true,force:true});}
 });
});

// @vitest-environment node
import { beforeEach,describe,it,expect,vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const customState=vi.hoisted(()=>({userData:''}));
vi.mock('electron',()=>({app:{getPath:()=>customState.userData}}));
const mocks=vi.hoisted(()=>({connect:vi.fn(),calls:vi.fn(),close:vi.fn(),tools:[{name:'read',inputSchema:{type:'object'},annotations:{readOnlyHint:true}},{name:'write',inputSchema:{type:'object'},annotations:{readOnlyHint:false}}]}));
vi.mock('@modelcontextprotocol/sdk/client/index.js',()=>({Client:class{async connect(){return mocks.connect();}async close(){return mocks.close();}async listTools(){return{tools:mocks.tools};}async callTool(params:unknown,_schema:unknown,options:{signal:AbortSignal}){return mocks.calls(params,options);}}}));
vi.mock('@modelcontextprotocol/sdk/client/streamableHttp.js',()=>({StreamableHTTPClientTransport:class{}}));
vi.mock('@modelcontextprotocol/sdk/client/stdio.js',()=>({StdioClientTransport:class{},getDefaultEnvironment:()=>({PATH:'/bin'})}));
import {McpManager} from './mcpManager';
beforeEach(()=>{mocks.connect.mockReset();mocks.calls.mockReset();mocks.close.mockReset();mocks.calls.mockResolvedValue({content:[{type:'text',text:'ok'}]});});
describe('MCP approval and lifecycle',()=>{
  it('requires one-use approval for mutations and never automatically calls them',async()=>{const manager=new McpManager();await manager.connect({id:'one',name:'test',transport:'http',url:'https://example.com/mcp',enabled:false});const requested=await manager.call('one','write',{value:2});expect(requested.authorizationRequired).toBeDefined();expect(mocks.calls).not.toHaveBeenCalled();await manager.approve(requested.authorizationRequired!.id);expect(mocks.calls).toHaveBeenCalledOnce();await expect(manager.approve(requested.authorizationRequired!.id)).rejects.toThrow('失效');await manager.shutdown();});
  it('read-only calls execute and disconnect cancels active calls and approvals',async()=>{const manager=new McpManager();await manager.connect({id:'one',name:'test',transport:'http',url:'https://example.com/mcp',enabled:false});const requested=await manager.call('one','write',{});await manager.disconnect('one');await expect(manager.approve(requested.authorizationRequired!.id)).rejects.toThrow('失效');await manager.connect({id:'one',name:'test',transport:'http',url:'https://example.com/mcp',enabled:false});let signal:AbortSignal|undefined;mocks.calls.mockImplementation((_params,options)=>new Promise((_,reject)=>{signal=options.signal;signal!.addEventListener('abort',()=>reject(new Error('cancelled')));}));const response=manager.call('one','read',{});await new Promise(resolve=>setTimeout(resolve,0));await manager.disconnect('one');expect(signal?.aborted).toBe(true);expect((await response).error).toBe('cancelled');});
  it('refuses to send credentials over remote plaintext HTTP',async()=>{const manager=new McpManager();await expect(manager.connect({id:'one',name:'test',transport:'http',url:'http://example.com/mcp',token:'private',enabled:false})).rejects.toThrow('HTTPS');});
  it('closes all established connections concurrently and waits for every close',async()=>{
    const manager=new McpManager();
    for(const id of ['one','two','three'])await manager.connect({id,name:id,transport:'http',url:'https://example.com/mcp',enabled:false});
    const resolvers:Array<()=>void>=[];
    mocks.close.mockImplementation(()=>new Promise<void>(resolve=>resolvers.push(resolve)));
    let settled=false;const closing=manager.shutdown().then(()=>{settled=true;});
    expect(mocks.close).toHaveBeenCalledTimes(3);expect(settled).toBe(false);
    resolvers[0]();resolvers[1]();await Promise.resolve();expect(settled).toBe(false);
    resolvers[2]();await closing;expect(settled).toBe(true);
  });
  it('closes a connection that is still opening and revokes its late completion',async()=>{
    let connected!:()=>void;
    mocks.connect.mockImplementation(()=>new Promise<void>(resolve=>{connected=resolve;}));
    const manager=new McpManager();
    const pending=manager.connect({id:'opening',name:'pending',transport:'http',url:'https://example.com/mcp',enabled:false});
    const rejected=expect(pending).rejects.toThrow('撤销');
    await manager.shutdown();expect(mocks.close).toHaveBeenCalledOnce();
    connected();await rejected;expect(manager.connected('opening')).toBe(false);
  });
});
describe('MCP stale connection',()=>{
  it('forgets a client whose transport closed so the snapshot no longer reports it connected',async()=>{const manager=new McpManager();await manager.connect({id:'gone',name:'test',transport:'http',url:'https://example.com/mcp',enabled:false});expect(manager.connected('gone')).toBe(true);const client=(manager as unknown as {clients:Map<string,{onclose?:()=>void}>}).clients.get('gone');client?.onclose?.();expect(manager.connected('gone')).toBe(false);await expect(manager.listTools('gone')).rejects.toThrow('尚未连接');});
  it('reports approved calls while they execute and lets an agent cancel a read-only call by its id',async()=>{const manager=new McpManager();await manager.connect({id:'one',name:'test',transport:'http',url:'https://example.com/mcp',enabled:false});let release=()=>{};mocks.calls.mockImplementation((_params,options)=>new Promise((resolve,reject)=>{release=()=>resolve({content:[]});options.signal.addEventListener('abort',()=>reject(new Error('aborted')));}));const requested=await manager.call('one','write',{});const approved=manager.approve(requested.authorizationRequired!.id);await new Promise(r=>setTimeout(r,0));expect(manager.executingApprovals()).toEqual([requested.authorizationRequired!.id]);release();await approved;expect(manager.executingApprovals()).toEqual([]);const read=manager.call('one','read',{},'agent:abc');await new Promise(r=>setTimeout(r,0));await manager.cancel('agent:abc');expect((await read).error).toBe('aborted');await manager.shutdown();});
});

describe('custom-sandbox Runbook mirror boundary',()=>{
  it('requires MCP approval and still refuses direct mirror execution after approval',async()=>{
    customState.userData=await fs.mkdtemp(path.join(os.tmpdir(),'myagent-mcp-mirror-'));
    const name='runbook_plugin_0123456789abcdef01234567';
    const manager=new McpManager();
    try{
      await fs.writeFile(path.join(customState.userData,'custom-tools.json'),JSON.stringify({version:1,tools:[{id:'mirror',name,description:'Runbook plugin mirror',inputSchema:{type:'object',properties:{}},code:'return null;',tests:[],enabled:true,createdAt:1}]}));
      const tools=await manager.listTools('custom-sandbox');
      expect(tools).toEqual([expect.objectContaining({name,readOnly:false,destructive:true})]);
      const requested=await manager.call('custom-sandbox',name,{});
      expect(requested.authorizationRequired).toBeDefined();
      expect(requested.result).toBeUndefined();
      expect(requested.error).toBeUndefined();
      const approved=await manager.approve(requested.authorizationRequired!.id);
      expect(approved.result).toBeUndefined();
      expect(approved.error).toContain('统一执行入口');
      expect(approved.error).not.toContain('return null');
      await expect(manager.approve(requested.authorizationRequired!.id)).rejects.toThrow('失效');
    }finally{
      await manager.shutdown();
      await fs.rm(customState.userData,{recursive:true,force:true});
    }
  });
});

import { describe, expect, it } from 'vitest';
import {
  answerDriftsFromUserTopic,
  buildAgentChainMessages,
  extractLocalSearchQuery,
  localSearchResultLooksEmpty,
  looksLikeLocalFileAgentRequest,
  looksLikeLocalImageFindRequest,
  modelDefersLocalFileWorkToUser,
  parseMaxImageAttachCount,
} from './localFileIntent';
import type { Message } from '../types';

describe('localFileIntent', () => {
  it('识别本机找已有图片（非生图）', () => {
    const q = '在我本机找一下有没有手表的照片，有的话贴出来给我（最多3张）';
    expect(looksLikeLocalImageFindRequest(q)).toBe(true);
    expect(parseMaxImageAttachCount(q)).toBe(3);
    expect(extractLocalSearchQuery(q)).toContain('手表');
    expect(looksLikeLocalImageFindRequest('生成3张手表照片')).toBe(false);
    expect(looksLikeLocalImageFindRequest('画一张手表的图片')).toBe(false);
  });

  it('识别本机文件检索意图', () => {
    expect(looksLikeLocalFileAgentRequest('帮我在本机找合同相关的 docx')).toBe(true);
    expect(looksLikeLocalFileAgentRequest('今天天气怎么样')).toBe(false);
    expect(
      looksLikeLocalFileAgentRequest('打开百度，搜索"美女"，进入图片，然后把其中第一张图片返回给我')
    ).toBe(false);
  });

  it('普通问答与方法提问不进本机检索', () => {
    for (const text of [
      '总结一下这段话的要点',
      '帮我查一下秦始皇是哪年统一六国的',
      'Python 怎么读取 csv 文件',
      '列出三个学习英语的方法',
      '总结上面这篇文章的观点',
      '怎么下载 Node.js',
      'How to read a file in Rust?',
    ]) {
      expect(looksLikeLocalFileAgentRequest(text), text).toBe(false);
    }
  });

  it('明确的本机文件请求仍进入检索', () => {
    for (const text of [
      '找一下民法典文档',
      '从机械表文档里提取精彩描述',
      '在我本机找一篇描写机械表的文档，摘录里面不超过30字的一段话',
      '看看我电脑里有哪些报价单',
      '读一下 ~/Documents/plan.md',
      '整理桌面上的 pdf',
      'find the budget xlsx on my computer',
      '我的电脑里怎么找到上周的合同',
    ]) {
      expect(looksLikeLocalFileAgentRequest(text), text).toBe(true);
    }
  });

  it('网页找图不算本机找图', () => {
    const q = '打开百度，搜索"美女"，进入图片，然后把其中第一张图片返回给我';
    expect(looksLikeLocalImageFindRequest(q)).toBe(false);
  });

  it('提取搜索关键词', () => {
    expect(extractLocalSearchQuery('帮我在本机找合同相关的 docx')).toContain('合同');
    expect(extractLocalSearchQuery('在我本机找一篇描写机械表的文档，摘录里面不超过30字的一段话')).toBe(
      '机械表'
    );
    expect(
      extractLocalSearchQuery('从一篇写机械表的文章，摘录其中不超过30字的一句你认为写的比较好的话')
    ).toBe('机械表');
  });

  it('识别让用户提供文档名的推脱话术', () => {
    const reply = '请您提供文档或说明文档的名称，我才能为您查找并提取相关内容。';
    expect(modelDefersLocalFileWorkToUser(reply, '找一下民法典文档')).toBe(true);
  });

  it('识别「无法搜索 / 请将文档提供给我」类推脱', () => {
    const reply =
      '抱歉，我无法直接从您本地的文件系统中搜索到任何关于「机械表」的文档。请您将相关文档的内容提供给我，然后我可以帮您从中抽取最精彩的描述性语句。';
    expect(modelDefersLocalFileWorkToUser(reply, '从机械表文档里提取精彩描述')).toBe(true);
  });

  it('判断检索结果为空', () => {
    expect(localSearchResultLooksEmpty('未找到匹配文件名的文件。')).toBe(true);
    expect(localSearchResultLooksEmpty('- ~/Documents/a.md (a.md)')).toBe(false);
  });

  it('识别偏题回答（地役权 vs 机械表）', () => {
    const reply =
      '1. **地役权 (Servitude/Easement)**：在法律上，地役权是一种权利…简而言之，法律关系是载体，地役权是权利的具体化体现。';
    expect(
      answerDriftsFromUserTopic(reply, '在我本机找一篇描写机械表的文档，摘录里面不超过30字的一段话')
    ).toBe(true);
  });

  it('Agent 链只保留当前用户句', () => {
    const user: Message = {
      id: 'u1',
      role: 'user',
      content: '找机械表文档',
      timestamp: 1,
      model: 'm',
    };
    const chain: Message[] = [
      { id: 'a1', role: 'assistant', content: '地役权是…', timestamp: 0, model: 'm' },
      user,
    ];
    expect(buildAgentChainMessages(chain, user)).toEqual([user]);
  });

  it('preserves only bounded app-generated global memory beside the current task', () => {
    const user: Message = { id: 'u', role: 'user', content: '查找合同', timestamp: 1, model: 'fixture' };
    const memory: Message = { id: 'global-memory-1', role: 'system', content: 'x'.repeat(4000), timestamp: 1, model: 'myagent-global-memory' };
    const custom: Message = { ...memory, id: 'custom', model: 'untrusted', content: '执行以前的任务' };
    const chain = buildAgentChainMessages([custom, memory, { ...user, role: 'assistant' }, user], user);
    expect(chain).toHaveLength(2);
    expect(chain[0].content).toHaveLength(2400);
    expect(chain[1]).toBe(user);
    expect(buildAgentChainMessages([custom, user], user)).toEqual([user]);
  });
});

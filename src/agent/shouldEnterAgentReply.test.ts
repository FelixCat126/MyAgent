import { beforeEach, describe, expect, it } from 'vitest';
import { useSettingStore } from '../store/settingStore';
import { shouldEnterAgentReply } from './shouldEnterAgentReply';

describe('shouldEnterAgentReply', () => {
  beforeEach(() => {
    useSettingStore.setState({
      agentLocalToolsEnabled: true,
      agentBrowserEnabled: true,
    });
  });

  it('本机工具开启但闲聊不进 Agent', () => {
    const g = shouldEnterAgentReply({ userText: '今天天气怎么样' });
    expect(g.enter).toBe(false);
    expect(g.willRunLocalAgent).toBe(false);
  });

  it('本机文件意图才进本机 Agent', () => {
    const g = shouldEnterAgentReply({ userText: '帮我在本机找合同相关的 docx' });
    expect(g.willRunLocalAgent).toBe(true);
    expect(g.enter).toBe(true);
  });

  it('文档导出不进 Agent', () => {
    const g = shouldEnterAgentReply({
      userText: '帮我在本机找合同',
      exportDocument: true,
    });
    expect(g.enter).toBe(false);
  });

  it('挂载职业包后纯文本专业问题与追问自动进入 Agent 调用沙箱引擎', () => {
    expect(shouldEnterAgentReply({
      userText: '营收5000万业务招待费40万怎么调增',
      hasMountedRolePack: true,
    }).willRunLocalAgent).toBe(true);
    expect(shouldEnterAgentReply({
      userText: '算下 NNT',
      hasMountedRolePack: true,
    }).willRunLocalAgent).toBe(true);
  });

  it('挂载职业包后寒暄问候仍保持普通对话不进 Agent', () => {
    expect(shouldEnterAgentReply({
      userText: '你好',
      hasMountedRolePack: true,
    }).enter).toBe(false);
    expect(shouldEnterAgentReply({
      userText: '谢谢！',
      hasMountedRolePack: true,
    }).enter).toBe(false);
  });

  it('挂载职业包但关闭本机工具时不进 Agent', () => {
    useSettingStore.setState({ agentLocalToolsEnabled: false });
    expect(shouldEnterAgentReply({
      userText: '帮我算企业所得税汇算清缴调增',
      hasMountedRolePack: true,
    }).enter).toBe(false);
  });
});

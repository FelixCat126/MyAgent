import { isAgentToolsBuildEnabled } from './buildFlags';
import { looksLikeLocalFileAgentRequest } from './localFileIntent';
import { looksLikeWebBrowseRequest } from './webBrowseIntent';
import { useSettingStore } from '../store/settingStore';
import { mentionsConnectedExternalTool } from './toolRegistry';
import { detectProfessionalDomainIntent } from '../features/routing/domainIntentRouter';

export type AgentReplyGate = {
  /** 是否进入 Agent 回复路径 */
  enter: boolean;
  willRunLocalAgent: boolean;
  willRunWebAgent: boolean;
};

const TRIVIAL_GREETING_RE = /^(你好|您好|嗨|哈喽|在吗|谢谢|感谢|好的|收到|明白|ok|okay|hi|hello|thanks|thank you|bye|再见)[！!。.~～？?\s]*$/i;

function isSubstantivePackRequest(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || TRIVIAL_GREETING_RE.test(trimmed)) return false;
  if (detectProfessionalDomainIntent(trimmed)) return true;
  if (/\d|%|‰|元|万|年|月|日|p值|CI|OR|RR|HR|RD|NNT|SMD|FI|FQ|EPV|AUC|NPV|IRR|ROE|ROA|WACC|CVP|DOL|DFL|DTL|FTO|OA|PCT|DUS|LPR|CIT|VAT|IIT|CCC|2N|N\+1|算下|算一|再算|重算|计算|核算|测算|起草|撰写|审查|对比|分析|解读|体检|预审|答复|评估|校验|核查|调增|调减|折旧|分录|红线|时效|违约金|权利要求|说明书|样本量|回归|生存|卡方|方差/i.test(trimmed)) {
    return true;
  }
  return trimmed.length >= 10;
}

/**
 * 桌面/远端共用：是否走 Agent，以及是否应跳过向量注入。
 * 本机工具开启本身不够，还需命中本机文件意图或挂载了职业包并提出实质性专业请求；浏览器同理需命中浏览意图。
 */
export function shouldEnterAgentReply(opts: {
  userText: string;
  /** 文档导出任务不进 Agent */
  exportDocument?: boolean;
  hasDataAttachments?: boolean;
  /** 当前会话是否已挂载职业包（开启后允许纯文本专业问题直接调用 QuickJS 确定性引擎） */
  hasMountedRolePack?: boolean;
}): AgentReplyGate {
  const dataTask=opts.hasDataAttachments && /分析|计算|汇总|去重|筛选|统计|同比|环比|chart|calculat|analys|group|sum|filter|dedup/i.test(opts.userText);
  const externalTask=/\bMCP\b|外部工具|外部服务|connected tool/i.test(opts.userText)||mentionsConnectedExternalTool(opts.userText);
  const packTask=Boolean(opts.hasMountedRolePack && isSubstantivePackRequest(opts.userText));
  if (!isAgentToolsBuildEnabled() || (opts.exportDocument && !dataTask)) {
    return { enter: false, willRunLocalAgent: false, willRunWebAgent: false };
  }
  const { agentLocalToolsEnabled, agentBrowserEnabled } = useSettingStore.getState();
  const willRunLocalAgent =
    agentLocalToolsEnabled && (looksLikeLocalFileAgentRequest(opts.userText)||Boolean(dataTask)||packTask);
  const willRunWebAgent =
    agentBrowserEnabled && looksLikeWebBrowseRequest(opts.userText);
  return {
    enter: willRunLocalAgent || willRunWebAgent || externalTask,
    willRunLocalAgent,
    willRunWebAgent,
  };
}

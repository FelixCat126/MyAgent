import type { EntitlementSnapshot } from './types';
import { isSubscriptionPack } from './packPolicy';

export type ProfessionalPackAccessState = 'loading' | 'included' | 'active' | 'disabled' | InactivePackAccessState;
type InactivePackAccessState = 'missing' | 'expired' | 'revoked' | 'invalid' | 'unavailable';

export interface ProfessionalPackAccess {
  state: ProfessionalPackAccessState;
  label: string;
  locked: boolean;
  detail: string;
}

const INACTIVE_ACCESS: Record<InactivePackAccessState, { label: string; fallback: string }> = {
  missing: { label: '未订阅', fallback: '尚未激活有效授权' },
  expired: { label: '授权已到期', fallback: '授权已到期，请续期' },
  revoked: { label: '授权已撤销', fallback: '授权已被撤销' },
  invalid: { label: '授权无效', fallback: '许可证或授权状态无效' },
  unavailable: { label: '授权暂不可用', fallback: '授权服务暂不可用，请稍后重试' },
};

export function professionalPackAvailability(packId: string, lawyerEnabled: boolean, enabledByPack: Readonly<Record<string, boolean>>): boolean {
  return packId === 'lawyer-cn' ? lawyerEnabled : enabledByPack[packId] ?? true;
}

/** Base built-ins stay included; every dynamically discovered professional pack needs its own snapshot. */
export function professionalPackAccess(packId: string, snapshot: EntitlementSnapshot | undefined, loaded: boolean, available = true): ProfessionalPackAccess {
  if (!available) return { state: 'disabled', label: '未启用', locked: true, detail: '已暂停新选择；开启后可在当前对话中手动选择使用' };
  if (!isSubscriptionPack(packId)) return { state: 'included', label: '基础版包含', locked: false, detail: '无需额外授权' };
  if (!loaded) return { state: 'loading', label: '授权读取中', locked: true, detail: '正在读取授权状态' };
  if (snapshot?.active) return { state: 'active', label: snapshot.mode === 'community' ? '社区版包含' : '授权有效', locked: false, detail: snapshot.message };
  const status = snapshot?.status;
  const state: InactivePackAccessState = status === 'expired' || status === 'revoked' || status === 'invalid' || status === 'unavailable' ? status : 'missing';
  const inactive = INACTIVE_ACCESS[state];
  return { state, label: inactive.label, locked: true, detail: snapshot?.message || inactive.fallback };
}

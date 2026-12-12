export type ProfessionalPackServiceErrorCode =
  | 'INVALID_INPUT'
  | 'REQUEST_CONFLICT'
  | 'ENTITLEMENT_REQUIRED'
  | 'ACTIVE_RELEASE_NOT_FOUND'
  | 'ACTIVE_RELEASE_MISMATCH'
  | 'EXECUTION_NOT_ALLOWED'
  | 'TASK_NOT_FOUND'
  | 'TASK_METADATA_INVALID'
  | 'PARENT_TASK_NOT_READY'
  | 'PREFLIGHT_PARENT_NOT_ALLOWED'
  | 'REVIEW_CONFIRMATION_INVALID'
  | 'PORTAL_UNAVAILABLE'
  | 'CAPABILITY_RESULT_UNKNOWN'
  | 'OPERATION_FAILED';

const CODE_MESSAGES: Readonly<Record<string, string>> = {
  INVALID_INPUT: '职业包请求参数无效',
  REQUEST_CONFLICT: '相同 requestId 已绑定其他任务参数，不能覆盖或重新绑定',
  ENTITLEMENT_REQUIRED: '职业包授权无效、已欠费或已到期，请处理授权后手动继续',
  PAYMENT_REQUIRED: '职业包授权已欠费，请处理费用后手动继续',
  INSUFFICIENT_CREDITS: '职业包额度不足，请补充额度后手动继续',
  BILLING_REQUIRED: '职业包账单状态异常，请处理后手动继续',
  ACTIVE_RELEASE_NOT_FOUND: '职业包尚未安装或没有已验证的活动版本',
  ACTIVE_RELEASE_MISMATCH: '职业包活动版本与任务绑定版本不一致，请核对版本后手动继续',
  ACTIVE_RELEASE_UNAVAILABLE: '职业包活动版本暂时无法验证',
  EXECUTION_NOT_ALLOWED: '执行声明、操作、动作或工作流不在当前签名包白名单内',
  TASK_NOT_FOUND: '职业包任务不存在',
  TASK_METADATA_INVALID: '职业包任务元数据缺失或已损坏，不能安全继续',
  PARENT_TASK_NOT_READY: '父任务尚未完成或已终止，不能绕过原执行与复核门创建后续操作',
  PREFLIGHT_PARENT_NOT_ALLOWED: '受理预检不是完整业务结果，不能直接复核、修订或交付；请明确启动完整运行',
  REVIEW_CONFIRMATION_INVALID: '审核确认必须匹配当前任务、reviewId、stepId 和审核指纹',
  PORTAL_UNAVAILABLE: '职业包门户管理器尚未注入，无法访问目录或下载服务',
  CAPABILITY_RESULT_UNKNOWN: '能力调用结果未知，为避免重复外部副作用，请人工核对后再处理',
  CAPABILITY_EXECUTION_FAILED: '宿主能力执行失败，请人工核对结果后决定是否继续',
  GRANT_NOT_FOUND: '职业包能力授权不存在；进程内授权在重启后需要重新授予或由宿主持久化恢复',
  GRANT_STORE_FAILED: '职业包能力授权读取失败',
  GRANT_MISMATCH: '职业包能力授权与当前签名版本不匹配',
  ENTITLEMENT_CHECK_FAILED: '职业包授权状态暂时无法验证',
  UNKNOWN_CAPABILITY: '职业包请求了宿主未注册的能力',
  API_VERSION_MISMATCH: '职业包能力 API 版本与宿主不兼容',
  REVIEW_CONFIRMATION_INVALID_LEGACY: '审核确认指纹无效',
  ABORTED: '职业包执行已取消',
  CANCELLED: '职业包执行已取消',
  TIMED_OUT: '职业包引擎执行超时',
  MEMORY_LIMIT_EXCEEDED: '职业包引擎超出内存限制',
  OUTPUT_LIMIT_EXCEEDED: '职业包引擎输出超过大小限制',
  UNSUPPORTED_RUNTIME: '职业包运行时不受支持',
  STEP_FAILED: '职业包步骤执行失败，未自动重试',
  EXECUTION_FAILED: '职业包引擎执行失败，未自动重试',
  INVALID_DECLARATION: '职业包执行声明无效',
  INVALID_ORIGIN: '职业包任务来源与签名版本不一致',
  INVALID_CHECKPOINT: '职业包检查点无效或与当前执行声明不匹配',
  INVALID_EXPRESSION: '职业包声明式表达式无效',
  INVALID_CAPABILITY: '职业包能力声明无效',
};

const ENTITLEMENT_CODES = new Set([
  'ENTITLEMENT_REQUIRED',
  'PAYMENT_REQUIRED',
  'INSUFFICIENT_CREDITS',
  'BILLING_REQUIRED',
]);

export class ProfessionalPackServiceError extends Error {
  readonly code: ProfessionalPackServiceErrorCode;
  readonly cause?: unknown;

  constructor(code: ProfessionalPackServiceErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'ProfessionalPackServiceError';
    this.code = code;
    this.cause = cause;
  }
}

export function professionalPackErrorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object' || !('code' in error)) return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' ? code : undefined;
}

export function isProfessionalPackEntitlementError(error: unknown): boolean {
  const code = professionalPackErrorCode(error);
  if (code && ENTITLEMENT_CODES.has(code)) return true;
  if (!error || typeof error !== 'object') return false;
  const status = 'status' in error ? (error as { status?: unknown }).status : undefined;
  const statusCode = 'statusCode' in error ? (error as { statusCode?: unknown }).statusCode : undefined;
  return status === 402 || statusCode === 402;
}

export function professionalPackErrorMessage(error: unknown): string {
  const code = professionalPackErrorCode(error);
  if (code && CODE_MESSAGES[code]) return CODE_MESSAGES[code];
  const raw = (error instanceof Error ? error.message : String(error)).trim();
  if (/[\u3400-\u9fff]/.test(raw)) return raw.slice(0, 4_096);

  // Repository/signature and transport implementations currently use English errors.
  // Keep renderer-facing failures Chinese without hiding the stable error code.
  if (/pinned/i.test(raw)) return '职业包已锁定版本，请先解除锁定或显式批准本次更新';
  if (/downgrade/i.test(raw)) return '不能隐式降级职业包，请使用完整版本回滚操作';
  if (/signature|signing key|Ed25519/i.test(raw)) return '职业包签名或签名密钥校验失败';
  if (/SHA-256|hash|digest/i.test(raw)) return '职业包文件或版本摘要校验失败';
  if (/host.*version|hostApiVersion|minHostVersion|newer than the host/i.test(raw)) return '职业包版本与当前宿主不兼容';
  if (/not found|does not exist|ENOENT/i.test(raw)) return '请求的职业包、版本或任务不存在';
  if (/catalog/i.test(raw)) return '职业包目录获取失败，未自动重试';
  if (/download|network|socket|timeout|ECONN|ETIMEDOUT/i.test(raw)) return '职业包下载或外部请求失败，结果可能未知，未自动重试';
  if (/permission|grant/i.test(raw)) return '职业包权限或能力授权校验失败';
  if (/archive|ZIP|inflate/i.test(raw)) return '职业包归档格式或内容校验失败';
  return code ? `职业包操作失败（${code.slice(0, 128)}），未自动重试` : '职业包操作失败，请检查输入、安装状态和授权后重试';
}

export function asProfessionalPackServiceError(error: unknown): ProfessionalPackServiceError {
  if (error instanceof ProfessionalPackServiceError) return error;
  const code = isProfessionalPackEntitlementError(error) ? 'ENTITLEMENT_REQUIRED' : 'OPERATION_FAILED';
  return new ProfessionalPackServiceError(code, professionalPackErrorMessage(error), error);
}

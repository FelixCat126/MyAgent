import type { RuntimeState } from './taskStore';

const SENSITIVE_PREFIX = 'myagent-sensitive-v1:';

function seal(value: unknown, encrypt: (plain: string) => string): string {
  return `${SENSITIVE_PREFIX}${encrypt(JSON.stringify(value))}`;
}

function unseal(value: unknown, decrypt: (sealed: string) => string): unknown {
  if (typeof value !== 'string' || !value.startsWith(SENSITIVE_PREFIX)) return value;
  try { return JSON.parse(decrypt(value.slice(SENSITIVE_PREFIX.length))); }
  catch { throw new Error('敏感职业包任务无法在本机解密，请先恢复原设备密钥或重新授权'); }
}

function protectSensitiveTask(task: RuntimeState['tasks'][number], encrypt: (plain: string) => string): void {
  if (task.kind !== 'professional-pack' || task.sensitive !== true) return;
  if (typeof task.title === 'string' && !task.title.startsWith(SENSITIVE_PREFIX)) task.title = seal(task.title, encrypt);
  if (typeof task.prompt === 'string' && !task.prompt.startsWith(SENSITIVE_PREFIX)) task.prompt = seal(task.prompt, encrypt);
  if (typeof task.error === 'string' && !task.error.startsWith(SENSITIVE_PREFIX)) task.error = seal(task.error, encrypt);
  if (task.result !== undefined && !(typeof task.result === 'string' && task.result.startsWith(SENSITIVE_PREFIX))) task.result = seal(task.result, encrypt);
  if (task.checkpoint && typeof task.checkpoint.sealedSensitive !== 'string') {
    task.checkpoint = { sealedSensitive: seal(task.checkpoint, encrypt) };
  }
  for (const step of task.steps) {
    if (step.result !== undefined && !(typeof step.result === 'string' && step.result.startsWith(SENSITIVE_PREFIX))) {
      step.result = seal(step.result, encrypt);
    }
  }
}

function revealSensitiveTask(task: RuntimeState['tasks'][number], decrypt: (sealed: string) => string): void {
  if (task.kind !== 'professional-pack' || task.sensitive !== true) return;
  task.title = unseal(task.title, decrypt) as string;
  task.prompt = unseal(task.prompt, decrypt) as string | undefined;
  task.error = unseal(task.error, decrypt) as string | undefined;
  task.result = unseal(task.result, decrypt);
  const sealedCheckpoint = task.checkpoint?.sealedSensitive;
  if (typeof sealedCheckpoint === 'string' && sealedCheckpoint.startsWith(SENSITIVE_PREFIX)) {
    task.checkpoint = unseal(sealedCheckpoint, decrypt) as RuntimeState['tasks'][number]['checkpoint'];
  }
  for (const step of task.steps) step.result = unseal(step.result, decrypt);
}

/** Production task-state loads open sensitive work without exposing portable video polling credentials. */
export function revealSensitiveRuntimeSecrets(raw: RuntimeState, decrypt: (sealed: string) => string): RuntimeState {
  const state = structuredClone(raw);
  for (const task of state.tasks) revealSensitiveTask(task, decrypt);
  return state;
}

/** Video polling credentials stay sealed in ordinary state and are only opened inside the password-encrypted backup. */
export function revealPortableRuntimeSecrets(raw: RuntimeState, decrypt: (sealed: string) => string): RuntimeState {
  const state = structuredClone(raw);
  for (const task of state.tasks) {
    if (task.kind === 'video-generation' && task.checkpoint) {
      const sealed = task.checkpoint.sealedApiKey;
      if (typeof sealed === 'string' && sealed) {
        let plain: string;
        try { plain = decrypt(sealed); } catch { throw new Error('视频任务凭证无法在本机解密，请先更新服务配置'); }
        task.checkpoint.portableApiKey = plain;
        delete task.checkpoint.sealedApiKey;
      }
    }
    revealSensitiveTask(task, decrypt);
  }
  return state;
}

export function protectPortableRuntimeSecrets(raw: RuntimeState, encrypt: (plain: string) => string): RuntimeState {
  const state = structuredClone(raw);
  for (const task of state.tasks) {
    if (task.kind === 'video-generation' && task.checkpoint) {
      const plain = task.checkpoint.portableApiKey;
      if (typeof plain === 'string') {
        task.checkpoint.sealedApiKey = encrypt(plain);
        delete task.checkpoint.portableApiKey;
      }
    }
    protectSensitiveTask(task, encrypt);
  }
  return state;
}

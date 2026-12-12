import { imageTaskContext, checkImageTask } from './image-gen/task';
import { ipcMain, type WebContents } from 'electron';
import path from 'node:path';
import { getMediaVersionRepository } from './media-workbench';
import { imageCapabilities } from '../../src/features/media/capabilities';
import type { ModelConfig, ImageGenerationParams } from '../../src/types';
import type { RuntimeTask } from '../../src/features/runtime/api';
import { enqueueSerializedImageGeneration } from './image-gen/queue';
import { generateImageHttp, vendorImageCountLimit } from './image-gen/http';
import { generateImageCli } from './image-gen/cli';
import type { GeneratedImage, ImageGeneratedCallback } from './image-gen/adapters';
import { getRuntimeLedger, notifyRuntimeChanged, registerRuntimeTaskCanceller, registerRuntimeTaskExecutor } from '../workbench-runtime';

function isUsableImageConfig(
  c: ModelConfig['imageGeneratorConfig'] | undefined
): c is NonNullable<ModelConfig['imageGeneratorConfig']> {
  if (!c) return false;
  if (c.type === 'http') return Boolean(c.endpoint && String(c.endpoint).trim());
  return Boolean(c.command && String(c.command).trim());
}

interface ImageTaskCheckpoint {
  version: 1;
  params: ImageGenerationParams;
  desiredCount: number;
  completed: GeneratedImage[];
  submissionStarted: boolean;
}

const tasks = new Map<string, AbortController>();
const controllers = new Map<string, AbortController>();
const activeJobs = new Set<Promise<unknown>>();
let shuttingDown = false; let shutdownPromise: Promise<void> | undefined;

function trackJob<T>(promise: Promise<T>): Promise<T> {
  activeJobs.add(promise);
  void promise.then(() => activeJobs.delete(promise), () => activeJobs.delete(promise));
  return promise;
}

/** Wait for active CLI termination and queued requests before Electron exits. */
export function shutdownImageGeneration(): Promise<void> {
  if (shutdownPromise) return shutdownPromise;
  shuttingDown = true;
  for (const controller of tasks.values()) controller.abort(new Error('应用正在退出，已停止生图 / Image generation stopped for application shutdown'));
  for (const controller of controllers.values()) controller.abort(new Error('应用正在退出，已停止生图 / Image generation stopped for application shutdown'));
  shutdownPromise = Promise.allSettled([...activeJobs]).then(() => undefined);
  return shutdownPromise;
}

ipcMain.on('image-generation-cancel', (event, requestId: string) => {
  tasks.get(`${event.sender.id}:${requestId}`)?.abort(new Error('已停止生图'));
});

function imageQueueKey(params: ImageGenerationParams): string {
  if (params.imageGeneratorConfig?.type === 'http') {
    try {
      const url = new URL(params.imageGeneratorConfig.endpoint || '');
      if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return url.origin;
    } catch { /* Validation below reports an invalid endpoint. */ }
  }
  return 'local';
}

function imageTaskResult(checkpoint: ImageTaskCheckpoint) {
  const files = checkpoint.completed.map((image, index) => ({
    path: image.path,
    name: path.basename(image.path) || `image-${index + 1}.png`,
  }));
  const perImage = checkpoint.params.pricing?.perImage;
  return {
    images: checkpoint.completed,
    localPath: checkpoint.completed[0]?.path,
    files,
    partial: checkpoint.completed.length < checkpoint.desiredCount,
    ...(perImage !== undefined ? {
      estimatedCost: perImage * checkpoint.completed.length,
      currency: checkpoint.params.pricing?.currency,
    } : {}),
  };
}

async function executeImageTask(
  task: RuntimeTask,
  emit?: { sender: WebContents; requestId?: string },
  legacyKey?: string
) {
  const ledger = await getRuntimeLedger();
  const checkpoint = task.checkpoint as unknown as ImageTaskCheckpoint;
  if (!checkpoint || checkpoint.version !== 1 || !checkpoint.params || !Array.isArray(checkpoint.completed)) throw new Error('生图任务检查点不完整');
  if (controllers.has(task.id)) throw new Error('生图任务正在执行，请勿重复提交');
  const controller = new AbortController();
  controllers.set(task.id, controller);
  if (legacyKey) tasks.set(legacyKey, controller);
  const checkRunning = () => {
    if (controller.signal.aborted || ledger.task(task.id).status === 'cancelled') {
      controller.abort(new Error('已停止生图'));
      throw controller.signal.reason instanceof Error ? controller.signal.reason : new Error('已停止生图');
    }
  };
  try {
    checkRunning();
    if (checkpoint.completed.length >= checkpoint.desiredCount) {
      const result = imageTaskResult(checkpoint);
      await ledger.finish(task.id, result);
      notifyRuntimeChanged();
      return checkpoint.completed;
    }
    if (checkpoint.submissionStarted) {
      throw new Error('上次图片提交结果不确定；为避免重复付费，不会自动重发。请核对厂商记录后新建任务。');
    }
    const remaining = checkpoint.desiredCount - checkpoint.completed.length;
    const params: ImageGenerationParams = { ...checkpoint.params, count: remaining };
    const generated = await enqueueSerializedImageGeneration(() => imageTaskContext.run(controller.signal, async () => {
      checkRunning();
      const images = await invokeGenerateImageIpc(params, (image, _index, _total) => {
        checkRunning();
        checkpoint.completed.push(image);
        if (emit?.requestId && !emit.sender.isDestroyed()) {
          emit.sender.send('image-generation-image', {
            requestId: emit.requestId,
            image,
            index: checkpoint.completed.length,
            total: checkpoint.desiredCount,
          });
        }
      }, {
        beforeSubmit: async () => {
          checkpoint.submissionStarted = true;
          await ledger.checkpoint(task.id, { ...checkpoint });
          await ledger.step({ taskId: task.id, key: `submit-${checkpoint.completed.length}`, title: '提交生图请求', status: 'running' });
          notifyRuntimeChanged();
        },
        afterSubmit: async () => {
          checkpoint.submissionStarted = false;
          await ledger.checkpoint(task.id, { ...checkpoint });
          await ledger.step({ taskId: task.id, key: `submit-${checkpoint.completed.length}`, title: '提交生图请求', status: 'completed', result: { completed: checkpoint.completed.length } });
          notifyRuntimeChanged();
        },
      });
      await getMediaVersionRepository().record(images, params);
      return images;
    }), imageQueueKey(params), { priority: params.priority });
    void generated;
    checkRunning();
    const result = imageTaskResult(checkpoint);
    await ledger.finish(task.id, result);
    notifyRuntimeChanged();
    return checkpoint.completed;
  } catch (error) {
    if (controller.signal.aborted) await ledger.cancel(task.id);
    else await ledger.finish(task.id, undefined, error instanceof Error ? error.message : String(error));
    notifyRuntimeChanged();
    throw error;
  } finally {
    controllers.delete(task.id);
    if (legacyKey && tasks.get(legacyKey) === controller) tasks.delete(legacyKey);
  }
}

registerRuntimeTaskExecutor('image-generation', async (task) => { await trackJob(executeImageTask(task)); });
registerRuntimeTaskCanceller('image-generation', (task) => { controllers.get(task.id)?.abort(new Error('已停止生图')); });

ipcMain.handle('generate-image', (event, params: ImageGenerationParams) => {
  if (shuttingDown) throw new Error('应用正在退出，不能启动新的生图任务 / Application is shutting down');
  const key = `${event.sender.id}:${params.streamRequestId}`;
  if (tasks.has(key)) throw new Error('生图任务正在执行，请勿重复提交');
  return (async () => {
    const ledger = await getRuntimeLedger();
  const desiredCount = typeof params.count === 'number' && params.count > 0 ? Math.max(1, params.count) : 1;
  const checkpoint: ImageTaskCheckpoint = {
    version: 1,
    params: { ...params },
    desiredCount,
    completed: [],
    submissionStarted: false,
  };
  const task = await ledger.create({
    title: `生图：${String(params.prompt || '').slice(0, 80)}`,
    kind: 'image-generation',
    prompt: params.prompt,
    checkpoint: { ...checkpoint },
    idempotencyKey: params.streamRequestId ? `image:${params.streamRequestId}` : undefined,
  });
  await ledger.start(task.id);
  notifyRuntimeChanged();
  const onDestroyed = () => controllers.get(task.id)?.abort(new Error('窗口已关闭'));
  event.sender.once('destroyed', onDestroyed);
  const job = trackJob(executeImageTask(task, { sender: event.sender, requestId: params.streamRequestId }, key));
  try {
    return await job;
  } finally {
    event.sender.removeListener('destroyed', onDestroyed);
  }
  })();
});

async function invokeGenerateImageIpc(
  params: ImageGenerationParams,
  onImage?: ImageGeneratedCallback,
  hooks?: { beforeSubmit?: () => Promise<void>; afterSubmit?: () => Promise<void> }
) {
  checkImageTask();
  if (!params.prompt?.trim()) throw new Error('图片描述不能为空');
  if (params.count !== undefined && (!Number.isInteger(params.count) || params.count < 1 || params.count > 12)) throw new Error('单次图片数量必须为 1–12 张');
  for (const value of [params.width, params.height]) {
    if (value !== undefined && (!Number.isFinite(value) || value <= 0 || value > 8192)) throw new Error('图片尺寸无效');
  }
  const config = params.imageGeneratorConfig;
  if (!isUsableImageConfig(config)) {
    throw new Error('未配置图像生成工具：请在设置中添加模型并勾选「生图工具」，填写 CLI 或 HTTP；保存后重试。');
  }

  const capabilities = imageCapabilities(config);
  if (params.maskImage && !capabilities.mask) throw new Error('此服务未接入蒙版编辑 / Mask editing is not supported');
  if (params.referenceImages?.length && !capabilities.editing) throw new Error(capabilities.reason || '不支持参考编辑 / Reference editing unavailable');
  try {
    if (config.type === 'http') {
      const desiredCount = typeof params.count === 'number' && params.count > 0 ? Math.max(1, params.count) : 1;
      const collected: GeneratedImage[] = [];
      const vendorLimit = vendorImageCountLimit(config);
      const maxRounds = Math.min(12, Math.ceil(desiredCount / 1));
      for (let round = 0; round < maxRounds && collected.length < desiredCount; round++) {
        checkImageTask();
        const remaining = desiredCount - collected.length;
        const roundParams: ImageGenerationParams = { ...params, count: remaining };
        let imgs: GeneratedImage[];
        try {
          await hooks?.beforeSubmit?.();
          imgs = await generateImageHttp(roundParams, config);
        } catch (error) {
          if (collected.length === 0 || imageTaskContext.getStore()?.aborted) throw error;
          console.warn('[生图 HTTP] 补齐轮次失败，返回已完成部分:', error instanceof Error ? error.message : error);
          break;
        }
        for (const img of imgs.slice(0, remaining)) {
          collected.push(img);
          onImage?.(img, collected.length, desiredCount);
        }
        await hooks?.afterSubmit?.();
        if (imgs.length === 0) break;
        if (imgs.length >= remaining || imgs.length < Math.min(remaining, vendorLimit)) break;
      }
      return collected;
    }
    await hooks?.beforeSubmit?.();
    const images = await generateImageCli(params, config, onImage);
    await hooks?.afterSubmit?.();
    return images;
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    throw new Error('生图失败: ' + msg);
  }
}

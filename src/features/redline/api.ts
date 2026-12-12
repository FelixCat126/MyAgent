import type {
  RedlineExportRequest,
  RedlineExportResponse,
  RedlineRunResponse,
} from './types';

export const REDLINE_IPC_CHANNELS = {
  choose: 'redline:choose',
  run: 'redline:run',
  exportDocx: 'redline:export-docx',
} as const;

/** Renderer contract for the preload/main adapter owned by the integration thread. */
export interface RedlineRendererAPI {
  redlineChoose: () => Promise<string[]>;
  redlineRun: (paths: string[]) => Promise<RedlineRunResponse>;
  redlineExportDocx: (request: RedlineExportRequest) => Promise<RedlineExportResponse>;
}

function api(): RedlineRendererAPI {
  const candidate = (window as unknown as { electron?: Partial<RedlineRendererAPI> }).electron;
  if (!candidate?.redlineChoose || !candidate.redlineRun || !candidate.redlineExportDocx) {
    throw new Error('Redline IPC 尚未由 preload 注册');
  }
  return candidate as RedlineRendererAPI;
}

export function redlineChoose(): Promise<string[]> {
  return api().redlineChoose();
}

export function redlineRun(paths: string[]): Promise<RedlineRunResponse> {
  return api().redlineRun(paths);
}

export function redlineExportDocx(request: RedlineExportRequest): Promise<RedlineExportResponse> {
  return api().redlineExportDocx(request);
}

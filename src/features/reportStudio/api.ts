import type { ReportExportRequest, ReportExportResponse } from './types';

export const REPORT_STUDIO_IPC_CHANNELS = {
  exportDocx: 'reportStudio:export-docx',
  exportPdf: 'reportStudio:export-pdf',
} as const;

/** Renderer contract implemented by the preload/types integration thread. */
export interface ReportStudioRendererAPI {
  reportStudioExportDocx: (request: ReportExportRequest) => Promise<ReportExportResponse>;
  reportStudioExportPdf: (request: ReportExportRequest) => Promise<ReportExportResponse>;
}

function api(): Partial<ReportStudioRendererAPI> {
  return (window as unknown as { electron?: Partial<ReportStudioRendererAPI> }).electron ?? {};
}

export function reportStudioExportDocx(request: ReportExportRequest): Promise<ReportExportResponse> {
  const candidate = api();
  if (!candidate.reportStudioExportDocx) throw new Error('reportStudio:export-docx 尚未由 preload 注册');
  return candidate.reportStudioExportDocx(request);
}

export function reportStudioExportPdf(request: ReportExportRequest): Promise<ReportExportResponse> {
  const candidate = api();
  if (!candidate.reportStudioExportPdf) throw new Error('reportStudio:export-pdf 尚未由 preload 注册');
  return candidate.reportStudioExportPdf(request);
}

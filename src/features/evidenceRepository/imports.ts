import type {
  EvidenceArtifactKind,
  RegisterEvidenceArtifactInput,
} from './types';

export interface RuntimeTaskImportShape {
  id: string;
  kind: string;
  status: string;
  title?: string;
  workspaceId?: string;
  projectId?: string;
  result?: unknown;
  createdAt: number;
  updatedAt?: number;
}

export interface ResearchReportImportShape {
  id: string;
  workspaceId?: string;
  createdAt: number;
  goal?: string;
  summary?: string;
  sources?: Array<{
    ref: string;
    title?: string;
    url?: string;
    capturedAt?: number;
    textPath?: string;
    domPath?: string;
    screenshotPath?: string;
  }>;
}

export interface EvidenceBundleImportShape {
  id: string;
  matterId?: string;
  workspaceId?: string;
  title?: string;
  createdAt: number;
  sources?: Array<{
    id: string;
    ref?: string;
    title?: string;
    capturedAt?: number;
    anchor?: {
      path?: string;
      textPath?: string;
      domPath?: string;
      screenshotPath?: string;
      url?: string;
    };
  }>;
}

export interface EvidenceImportOptions {
  workspaceId?: string;
}

function json(value: unknown): string {
  const result = JSON.stringify(value, (_key, item) => typeof item === 'bigint' ? item.toString() : item, 2);
  if (result === undefined) throw new Error('Value is not JSON serializable');
  return result;
}

function boundedText(value: unknown): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return value.trim().slice(0, 20_000);
}

function safePart(value: unknown, fallback: string): string {
  const cleaned = String(value ?? '').trim().replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120);
  return cleaned && cleaned !== '.' && cleaned !== '..' ? cleaned : fallback;
}

function fileName(path: string, fallback: string): string {
  const part = path.split(/[\\/]/).pop();
  return safePart(part, fallback);
}

function mimeForPath(path: string): string {
  const extension = path.toLowerCase().split('.').pop();
  const types: Record<string, string> = {
    txt: 'text/plain', md: 'text/markdown', json: 'application/json', html: 'text/html', htm: 'text/html',
    png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
    pdf: 'application/pdf', csv: 'text/csv', mp3: 'audio/mpeg', wav: 'audio/wav', mp4: 'video/mp4',
  };
  return types[extension ?? ''] ?? 'application/octet-stream';
}

function taskWorkspace(task: RuntimeTaskImportShape, options: EvidenceImportOptions): string {
  return task.workspaceId ?? task.projectId ?? options.workspaceId ?? '';
}

/** Completed runtime results become immutable JSON artifacts; queued/failed empty results are skipped. */
export function runtimeTaskArtifactInputs(tasks: RuntimeTaskImportShape[], options: EvidenceImportOptions = {}): RegisterEvidenceArtifactInput[] {
  const inputs: RegisterEvidenceArtifactInput[] = [];
  for (const task of tasks) {
    if (task.status !== 'completed' || task.result === undefined) continue;
    const content = json(task.result);
    inputs.push({
      content,
      name: `${safePart(task.id, 'task')}.result.json`,
      workspaceId: taskWorkspace(task, options),
      kind: 'runtime-task',
      mimeType: 'application/json',
      createdAt: task.updatedAt ?? task.createdAt,
      description: boundedText(task.title),
      text: boundedText(`${task.title ?? ''}\n${content}`),
      source: { adapter: 'runtime-task', taskId: task.id },
    });
  }
  return inputs;
}

/** Imports the report and every available captured DOM/text/screenshot, relying on SHA-256 dedupe. */
export function researchArtifactInputs(report: ResearchReportImportShape, options: EvidenceImportOptions = {}): RegisterEvidenceArtifactInput[] {
  const workspaceId = report.workspaceId ?? options.workspaceId ?? '';
  const content = json(report);
  const inputs: RegisterEvidenceArtifactInput[] = [{
    content,
    name: `research-${safePart(report.id, 'report')}.json`,
    workspaceId,
    kind: 'research',
    mimeType: 'application/json',
    createdAt: report.createdAt,
    description: boundedText(report.goal),
    text: boundedText(`${report.goal ?? ''}\n${report.summary ?? ''}\n${content}`),
    source: { adapter: 'research', bundleId: report.id },
  }];
  const seenPaths = new Set<string>();
  for (const source of report.sources ?? []) {
    const captures: Array<[string | undefined, EvidenceArtifactKind, string]> = [
      [source.textPath, 'document', 'text'],
      [source.domPath, 'document', 'dom'],
      [source.screenshotPath, 'image', 'screenshot'],
    ];
    for (const [filePath, kind, suffix] of captures) {
      if (!filePath || seenPaths.has(filePath)) continue;
      seenPaths.add(filePath);
      inputs.push({
        filePath,
        name: `${safePart(report.id, 'research')}-${safePart(source.ref, 'source')}-${suffix}-${fileName(filePath, suffix)}`,
        workspaceId,
        kind,
        mimeType: mimeForPath(filePath),
        createdAt: source.capturedAt ?? report.createdAt,
        description: boundedText(source.title),
        text: boundedText(`${source.ref} ${source.title ?? ''} ${source.url ?? ''}`),
        source: { adapter: 'research', bundleId: report.id, ref: source.ref, uri: source.url },
      });
    }
  }
  return inputs;
}

/** Imports a serializable evidence bundle and all existing local source anchors. */
export function evidenceBundleArtifactInputs(bundle: EvidenceBundleImportShape, options: EvidenceImportOptions = {}): RegisterEvidenceArtifactInput[] {
  const workspaceId = bundle.workspaceId ?? bundle.matterId ?? options.workspaceId ?? '';
  const content = json(bundle);
  const inputs: RegisterEvidenceArtifactInput[] = [{
    content,
    name: `evidence-${safePart(bundle.id, 'bundle')}.json`,
    workspaceId,
    kind: 'evidence-bundle',
    mimeType: 'application/json',
    createdAt: bundle.createdAt,
    description: boundedText(bundle.title),
    text: boundedText(`${bundle.title ?? ''}\n${content}`),
    source: { adapter: 'evidence-bundle', bundleId: bundle.id },
  }];
  const seenPaths = new Set<string>();
  for (const source of bundle.sources ?? []) {
    const paths = [source.anchor?.path, source.anchor?.textPath, source.anchor?.domPath, source.anchor?.screenshotPath];
    for (const filePath of paths) {
      if (!filePath || seenPaths.has(filePath)) continue;
      seenPaths.add(filePath);
      inputs.push({
        filePath,
        name: `${safePart(bundle.id, 'evidence')}-${safePart(source.ref ?? source.id, 'source')}-${fileName(filePath, 'source')}`,
        workspaceId,
        kind: source.anchor?.screenshotPath === filePath ? 'image' : 'document',
        mimeType: mimeForPath(filePath),
        createdAt: source.capturedAt ?? bundle.createdAt,
        description: boundedText(source.title),
        text: boundedText(`${source.ref ?? source.id} ${source.title ?? ''} ${source.anchor?.url ?? ''}`),
        source: { adapter: 'evidence-bundle', bundleId: bundle.id, sourceId: source.id, ref: source.ref, uri: source.anchor?.url },
      });
    }
  }
  return inputs;
}

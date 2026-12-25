import type { FileInfo } from '../../types';

const LONG_MARKDOWN_THRESHOLD = 1_800;
const REPORT_KEYS = ['combinedMarkdown', 'reportMarkdown', 'opinionStatementMarkdown', 'summaryMarkdown', 'table1Markdown'] as const;

export interface UnpackedPackArtifacts {
  /** Compacted copy of the raw QuickJS result with huge SVGs/reports replaced by pointers. */
  compactedResult: unknown;
  /** Real downloadable / inline-previewable attachments saved via sanctioned IPC. */
  files: FileInfo[];
  /** Non-fatal warnings surfaced when optional artifact generation degrades. */
  warnings: string[];
}

function safeFileSlug(label: string, fallback: string): string {
  const cleaned = String(label ?? '')
    .trim()
    .replace(/[\\/:*?"<>|\s]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

function cloneJson<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

/**
 * Unpacks publication-grade SVGs, long Markdown deliverables (>1.8k chars), and
 * lawyer-cn Playbook findings (into real native OOXML Word Track Changes DOCX)
 * so chat replies show real previews/downloads instead of hitting the 24KB JSON wall.
 */
export async function unpackPackRichArtifacts(opts: {
  packId: string;
  executionId: string;
  rawResult: unknown;
}): Promise<UnpackedPackArtifacts> {
  const files: FileInfo[] = [];
  const warnings: string[] = [];
  if (!opts.rawResult || typeof opts.rawResult !== 'object') {
    return { compactedResult: opts.rawResult, files, warnings };
  }
  const cloned = cloneJson(opts.rawResult) as Record<string, unknown>;
  const saveRich = window.electron.packArtifactSave;
  const saveDocx = window.electron.packTrackChangesDocx;

  const trySaveSvg = async (name: string, svg: string): Promise<FileInfo | null> => {
    if (!saveRich || typeof svg !== 'string' || !svg.includes('<svg')) return null;
    try {
      const res = await saveRich({ name, content: svg, kind: 'svg' });
      if (res.ok && res.file) {
        files.push(res.file);
        return res.file;
      }
      if (!res.ok) warnings.push(`SVG 产物「${name}」保存失败：${res.error}`);
    } catch (error) {
      warnings.push(`SVG 产物「${name}」保存异常：${error instanceof Error ? error.message : String(error)}`);
    }
    return null;
  };

  const trySaveMd = async (name: string, content: string): Promise<FileInfo | null> => {
    if (!saveRich || typeof content !== 'string' || content.length <= LONG_MARKDOWN_THRESHOLD) return null;
    try {
      const res = await saveRich({ name, content, kind: 'md' });
      if (res.ok && res.file) {
        files.push(res.file);
        return res.file;
      }
      if (!res.ok) warnings.push(`报告产物「${name}」保存失败：${res.error}`);
    } catch (error) {
      warnings.push(`报告产物「${name}」保存异常：${error instanceof Error ? error.message : String(error)}`);
    }
    return null;
  };

  const visit = async (node: unknown, depth: number): Promise<void> => {
    if (!node || typeof node !== 'object' || Array.isArray(node) || depth > 4) return;
    const rec = node as Record<string, unknown>;

    // 1. Medical SVG plot arrays (forest / funnel / KM / ROC / RoB 2)
    if (rec.plots && typeof rec.plots === 'object' && !Array.isArray(rec.plots)) {
      const plots = rec.plots as Record<string, unknown>;
      for (const [bucket, prefix] of [
        ['forestPlotSvgs', 'forest-plot'],
        ['funnelPlotSvgs', 'funnel-plot'],
        ['kmCurveSvgs', 'km-survival'],
        ['rocCurveSvgs', 'roc-curve'],
        ['rob2PlotSvgs', 'rob2-plot'],
      ] as const) {
        const list = plots[bucket];
        if (!Array.isArray(list)) continue;
        for (let i = 0; i < list.length; i += 1) {
          const item = list[i] as Record<string, unknown>;
          if (!item || typeof item.svg !== 'string') continue;
          const label = String(item.analysisName ?? item.modelName ?? item.assessmentName ?? `${prefix}-${i + 1}`);
          const saved = await trySaveSvg(`${safeFileSlug(`${prefix}-${label}`, prefix)}.svg`, item.svg);
          if (saved) {
            item.svg = `[SVG已保存并随消息内嵌预览：${saved.name}]`;
            item.artifactFile = saved.name;
          }
        }
      }
    }

    // 2. Single SVG diagrams (IP-CN Claim Tree / Lawyer Fact Timeline)
    for (const [svgKey, filePrefix, outKey] of [
      ['claimTreeSvg', 'claim-tree', 'claimTreeArtifact'],
      ['timelineSvg', 'fact-timeline', 'timelineArtifact'],
    ] as const) {
      if (typeof rec[svgKey] === 'string' && String(rec[svgKey]).includes('<svg')) {
        const saved = await trySaveSvg(`${safeFileSlug(String(rec.title ?? filePrefix), filePrefix)}.svg`, String(rec[svgKey]));
        if (saved) {
          rec[svgKey] = `[SVG已保存并随消息内嵌预览：${saved.name}]`;
          rec[outKey] = saved.name;
        }
      }
    }

    // 3. Finance structured Markdown tables -> real downloadable Excel (.xlsx) workbook!
    if (
      opts.packId === 'finance-cn'
      && typeof rec.reportMarkdown === 'string'
      && /\|.*\|.*\|/.test(rec.reportMarkdown)
      && /\n\|[-\s:|]+\|/.test(rec.reportMarkdown)
      && typeof window.electron.createDocumentArtifact === 'function'
    ) {
      try {
        const xlsx = await window.electron.createDocumentArtifact({
          format: 'xlsx',
          content: rec.reportMarkdown,
          defaultBaseName: safeFileSlug(`${opts.packId}-${opts.executionId}`, 'finance-sheet'),
        });
        if (xlsx.ok && xlsx.file) {
          files.push(xlsx.file);
          rec.xlsxWorkbookArtifact = xlsx.file.name;
        } else if (!xlsx.ok) {
          warnings.push(`Excel 工作簿生成失败：${xlsx.error || '未知原因'}`);
        }
      } catch (error) {
        warnings.push(`Excel 工作簿生成异常：${error instanceof Error ? error.message : String(error)}`);
      }
    }

    // 4. Long Markdown deliverables -> downloadable .md attachment
    for (const key of REPORT_KEYS) {
      const text = rec[key];
      if (typeof text === 'string' && text.length > LONG_MARKDOWN_THRESHOLD) {
        const titleHint = String(rec.title ?? rec.applicationTitle ?? rec.groupName ?? rec.studyTitle ?? opts.executionId);
        const saved = await trySaveMd(`${safeFileSlug(`${opts.packId}-${titleHint}`, opts.executionId)}.md`, text);
        if (saved) {
          rec[key] = `${text.slice(0, 600)}\n\n…（完整底稿共 ${text.length} 字，已自动生成可下载附件：${saved.name}）`;
          rec[`${key}Artifact`] = saved.name;
        }
      }
    }

    // 4. Lawyer-CN Playbook findings -> genuine OOXML Word Track Changes .docx!
    if (
      opts.packId === 'lawyer-cn'
      && opts.executionId === 'pro.contract-playbook-matrix'
      && Array.isArray(rec.findings)
      && rec.findings.length > 0
      && saveDocx
    ) {
      const revisions = (rec.findings as Array<Record<string, unknown>>)
        .filter((f) => typeof f.redlineTemplate === 'string' && f.redlineTemplate.trim())
        .map((f, idx) => {
          const hasExactSpan = f.anchorKind === 'exact-span' && typeof f.anchoredOriginalSpan === 'string' && f.anchoredOriginalSpan.trim().length > 0;
          return {
            id: String(f.ruleId ?? `rev-${idx + 1}`),
            clauseTitle: `[${String(f.severity ?? 'medium').toUpperCase()}] ${String(f.clauseTopic ?? `条款${idx + 1}`)}${hasExactSpan ? '（原稿精确锚定）' : '（建议新增条款）'}`,
            ...(hasExactSpan ? { beforeText: String(f.anchoredOriginalSpan) } : {}),
            afterText: String(f.redlineTemplate),
            comment: `风险：${String(f.riskDetail ?? '')}｜法条锚点：${String(f.legalBasis ?? '请律师核验现行文本')}｜立场：${String(rec.stance ?? '')}`,
          };
        });
      if (revisions.length > 0) {
        try {
          const docx = await saveDocx({
            fileName: `${safeFileSlug(`contract-redline-${String(rec.archetype ?? 'review')}-${String(rec.stance ?? '')}`, 'contract-redlines')}.docx`,
            title: `合同双立场红线修订稿（${String(rec.archetype ?? '')} · ${String(rec.stance ?? '')}）`,
            revisions,
          });
          if (docx.ok && docx.file) {
            files.push(docx.file);
            rec.trackChangesDocxArtifact = docx.file.name;
          } else if (!docx.ok) {
            warnings.push(`Word 修订稿生成失败：${docx.error}`);
          }
        } catch (error) {
          warnings.push(`Word 修订稿生成异常：${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }

    // Recurse into known result containers only
    for (const childKey of ['output', 'result', 'workbench', 'audit', 'drafted', 'calculated', 'reviewed']) {
      if (rec[childKey] && typeof rec[childKey] === 'object') {
        await visit(rec[childKey], depth + 1);
      }
    }
  };

  await visit(cloned, 0);
  return { compactedResult: cloned, files, warnings };
}

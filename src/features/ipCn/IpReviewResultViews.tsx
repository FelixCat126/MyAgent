import React from 'react';
import type { IpReviewResult } from './api';
import type {
  ClaimChartRow,
  IpEvidenceTimeline,
  PatentClaimChartResult,
  TrademarkComparisonResult,
} from './types';
import {
  EVENT_KIND_LABELS,
  IP_UI,
  dateRaw,
  type SourceDraft,
} from './ipReviewHelpers';

export const SourceSelect: React.FC<{
  label: string;
  value: string;
  sources: readonly SourceDraft[];
  onChange: (value: string) => void;
  imageOnly?: boolean;
}> = ({ label, value, sources, onChange, imageOnly = false }) => (
  <label className="block text-xs font-medium">{label}
    <select aria-label={label} className={IP_UI.control} value={value} onChange={(event) => onChange(event.target.value)}>
      <option value="">{imageOnly ? '不绑定图样（不比较图样内容）' : '请选择已添加的来源文件'}</option>
      {sources.filter((source) => !imageOnly || source.mimeType === 'image/png' || source.mimeType === 'image/jpeg').map((source) => (
        <option key={source.sourceId} value={source.sourceId}>{source.sourceId} · {source.name}</option>
      ))}
    </select>
  </label>
);

const QaList: React.FC<{ review: IpReviewResult }> = ({ review }) => (
  <section className={`${IP_UI.panel} space-y-3`} aria-label="来源 QA 与人工复核">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="text-sm font-semibold">来源 QA 与人工复核</h4>
      <span className="rounded bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">待人工复核 {review.qa.pendingReviewCount} 项</span>
    </div>
    <p className="text-xs leading-5 text-stone-600 dark:text-slate-300">{review.qa.disclaimer} 定位仅表示按当前规则找到文本，未定位不等于未具备；所有事项均需人工判断。</p>
    <div className="grid gap-3 md:grid-cols-2">
      <div>
        <h5 className="text-xs font-semibold">核查事项（{review.qa.issues.length}）</h5>
        {review.qa.issues.length ? <ul className="mt-2 space-y-2">{review.qa.issues.map((issue) => (
          <li key={issue.id} className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/70" data-testid={`ip-qa-issue-${issue.code}`}>
            <span className="font-medium">{issue.severity === 'error' ? '需修正' : issue.severity === 'warning' ? '待复核' : '说明'} · {issue.code}</span>
            <p className="mt-1 leading-5">{issue.message}</p>
            {issue.sourceIds?.length ? <p className="mt-1 text-stone-500">来源：{issue.sourceIds.join('、')}</p> : null}
          </li>
        ))}</ul> : <p className="mt-2 text-xs text-stone-500">没有额外核查事项；不代表无需人工复核。</p>}
      </div>
      <div>
        <h5 className="text-xs font-semibold">来源警告（{review.qa.warnings.length}）</h5>
        {review.qa.warnings.length ? <ul className="mt-2 space-y-2">{review.qa.warnings.map((warning) => (
          <li key={warning.id} className="rounded bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/20 dark:text-amber-100">
            <span className="font-medium">{warning.code}{warning.sourceId ? ` · ${warning.sourceId}` : ''}</span>
            <p className="mt-1 leading-5">{warning.message}</p>
          </li>
        ))}</ul> : <p className="mt-2 text-xs text-stone-500">没有来源警告；仍应核对原件与完整性。</p>}
      </div>
    </div>
  </section>
);

const PatentResult: React.FC<{
  result: PatentClaimChartResult;
  onManualLocation?: (row: ClaimChartRow) => void;
}> = ({ result, onManualLocation }) => (
  <section className={IP_UI.panel} aria-label="专利候选分段与来源定位结果">
    <h4 className="text-sm font-semibold">专利候选分段与来源定位</h4>
    <p className="mt-1 text-xs text-stone-500">专利：{result.patentId} · 用户所选权利要求：{result.selectedClaimId ?? '未选择'} · 规范化：{result.normalization}</p>
    <p className="mt-2 text-xs leading-5 text-amber-800 dark:text-amber-200">{result.disclaimer}</p>
    {result.rows.length ? <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[720px] border-collapse text-left text-xs">
      <thead><tr className="border-b border-stone-200 dark:border-slate-700"><th className="p-2">候选要素</th><th className="p-2">对照材料</th><th className="p-2">定位状态</th><th className="p-2">材料原文与复核</th>{onManualLocation ? <th className="p-2">人工定位</th> : null}</tr></thead>
      <tbody>{result.rows.map((row) => <tr key={row.id} className="border-b border-stone-100 align-top dark:border-slate-800" data-testid={`ip-patent-row-${row.status}`}>
        <td className="max-w-xs whitespace-pre-wrap p-2">{row.element.text}</td>
        <td className="p-2">{row.materialId}</td>
        <td className="p-2">{row.status === 'located' ? `已定位（${row.basis === 'verbatim' ? '逐字' : row.basis === 'normalized-verbatim' ? '明确规范化后逐字' : '人工确认'}）` : '未在此材料定位'}</td>
        <td className="max-w-sm whitespace-pre-wrap p-2">{row.materialExcerpt ?? row.note ?? '未定位不等于未具备该特征。'}<br /><span className="text-stone-500">复核状态：{row.review.status === 'pending' ? '待人工复核' : row.review.status}</span></td>
        {onManualLocation ? <td className="p-2"><button type="button" className={IP_UI.button} aria-label={`人工定位 ${row.element.id} ${row.materialId}`} onClick={() => onManualLocation(row)}>人工定位</button></td> : null}
      </tr>)}</tbody>
    </table></div> : <p className="mt-3 text-xs text-stone-500">未生成对照行，请查看 QA 事项。</p>}
  </section>
);

const TrademarkResult: React.FC<{ result: TrademarkComparisonResult }> = ({ result }) => (
  <section className={`${IP_UI.panel} space-y-3`} aria-label="商标文字商品与图样元数据结果">
    <div><h4 className="text-sm font-semibold">商标文字、商品与图样元数据</h4><p className="mt-1 text-xs leading-5 text-stone-500">{result.disclaimer}</p></div>
    <div className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/70">
      规范化文字比较：<strong>{result.text.status === 'same' ? '相同' : result.text.status === 'different' ? '不同' : '未知（至少一侧未提供文字）'}</strong>
      <span className="ml-2 text-stone-500">仅为明确规范化步骤的文字结果，不是混淆判断。</span>
    </div>
    <div className="grid gap-2 md:grid-cols-2">{([['left', result.left], ['right', result.right]] as const).map(([side, sign]) => (
      <div key={side} className="rounded border border-stone-200 p-2 text-xs dark:border-slate-700">
        <h5 className="font-medium">{side === 'left' ? '左侧' : '右侧'}图样元数据</h5>
        {sign.image ? <p className="mt-1 break-all">{sign.image.mimeType} · {sign.image.width} × {sign.image.height} · {sign.image.byteLength} 字节<br />sourceId：{sign.image.source.id}<br />SHA-256：{sign.image.sha256}</p> : <p className="mt-1 text-stone-500">未提供真实 PNG/JPEG 图样，不比较图样内容。</p>}
      </div>
    ))}</div>
    <div><h5 className="text-xs font-semibold">商品/服务对照行（{result.goodsRows.length}）</h5>
      {result.goodsRows.length ? <ul className="mt-2 space-y-2">{result.goodsRows.map((row) => <li key={row.id} className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/70">
        <span className="font-medium">第 {row.classNumber} 类 · {row.classificationVersion} · {row.kind === 'exact-description' ? '规范化描述相同' : '同类别同版本交集'}</span>
        <p className="mt-1">左：{row.leftDescription}<br />右：{row.rightDescription}</p>
      </li>)}</ul> : <p className="mt-2 text-xs text-stone-500">没有符合明确比较条件的商品/服务对照行。</p>}
    </div>
  </section>
);

const WorkResult: React.FC<{ result: IpEvidenceTimeline }> = ({ result }) => (
  <section className={IP_UI.panel} aria-label="作品来源事件时间线结果">
    <h4 className="text-sm font-semibold">作品来源事件时间线</h4>
    <p className="mt-1 text-xs leading-5 text-stone-500">{result.disclaimer} 时间精度和时区缺口原样保留，不自动补齐。</p>
    <ol className="mt-3 space-y-2 border-l border-stone-300 pl-3 dark:border-slate-600">{result.entries.map((entry) => (
      <li key={entry.event.id} className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/70" data-testid="ip-work-event">
        <div className="flex flex-wrap gap-2"><strong>{EVENT_KIND_LABELS[entry.event.kind]}</strong><span>{entry.event.id}</span><span>{entry.occurredAt.orderable ? `可按 ${entry.occurredAt.precision} 精度排序` : '不可排序/日期未知'}</span></div>
        <p className="mt-1">发生时间原文：{dateRaw(entry)}</p>
        {entry.event.description ? <p className="mt-1 whitespace-pre-wrap">{entry.event.description}</p> : null}
        <p className="mt-1 text-stone-500">来源：{entry.event.sources.map((source) => source.id).join('、') || '未绑定（不参与最早有来源主张）'} · 复核：{entry.event.review?.status === 'pending' ? '待人工复核' : entry.event.review?.status ?? '未确认'}</p>
      </li>
    ))}</ol>
    <p className="mt-3 text-xs">最早有来源日期主张：{result.earliest.status === 'answered' ? `${result.earliest.assertion?.eventId ?? ''}（仅按已声明日期精度）` : result.earliest.status === 'ambiguous' ? '存在多个并列候选，未自动任选' : '没有可排序的有来源日期主张'}。</p>
    {result.conflicts.length ? <div className="mt-3 rounded bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/20 dark:text-amber-100"><strong>日期冲突并列保留（{result.conflicts.length}）</strong>{result.conflicts.map((conflict) => <p key={conflict.id} className="mt-1">{conflict.eventIds.join('、')}：{conflict.dates.map((date) => `${date.eventId}=${date.raw}`).join('；')}</p>)}</div> : null}
  </section>
);

export const ReviewResultView: React.FC<{
  review: IpReviewResult;
  onOpen: (path: string, label: string) => void;
  onManualLocation?: (row: ClaimChartRow) => void;
  manualLocationSlot?: React.ReactNode;
}> = ({ review, onOpen, onManualLocation, manualLocationSlot }) => (
  <div className="space-y-3" data-testid="ip-review-result">
    <div className="rounded-lg border border-cyan-200 bg-cyan-50/60 p-3 text-xs leading-5 text-cyan-950 dark:border-cyan-900 dark:bg-cyan-950/20 dark:text-cyan-100">
      确定性来源核查结果，仅供人工复核；不自动生成侵权、无效、近似、混淆或权属结论。未定位不等于未具备，定位也不等于法律评价。
    </div>
    {review.result.kind === 'patent' ? <PatentResult result={review.result as PatentClaimChartResult} onManualLocation={onManualLocation} /> : null}
    {manualLocationSlot}
    {review.result.kind === 'trademark' ? <TrademarkResult result={review.result as TrademarkComparisonResult} /> : null}
    {review.result.kind === 'work' ? <WorkResult result={review.result} /> : null}
    <QaList review={review} />
    <section className={IP_UI.panel} aria-label="冻结来源材料">
      <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">冻结来源材料（{review.sources.length}）</h4><button type="button" className={IP_UI.button} onClick={() => onOpen(review.reviewJson.path, '核查 JSON')}>打开核查 JSON</button></div>
      <ul className="mt-2 space-y-2">{review.sources.map((source) => <li key={source.sourceId} className="rounded bg-stone-50 p-2 text-xs dark:bg-slate-900/70" data-testid={`ip-frozen-source-${source.sourceId}`}>
        <div className="flex flex-wrap items-center justify-between gap-2"><span><strong>{source.sourceId}</strong> · {source.name}</span><button type="button" className={IP_UI.button} onClick={() => onOpen(source.path, `固化原件 ${source.sourceId}`)}>打开固化原件</button></div>
        <p className="mt-1 break-all text-stone-500">{source.path}<br />{source.mimeType} · {source.size} 字节 · SHA-256 {source.sha256}{source.ocr ? ' · OCR 待复核' : ''}{source.truncated ? ' · 截断待复核' : ''}</p>
      </li>)}</ul>
    </section>
  </div>
);

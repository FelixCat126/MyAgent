export interface ClaimNodeInput {
  claimNumber: number;
  text: string;
  dependsOn?: number[];
}

export interface ClaimTreeInput {
  title: string;
  claims: ClaimNodeInput[];
}

export interface ClaimTreeResult {
  schemaVersion: 1;
  title: string;
  totalClaims: number;
  independentClaims: number[];
  dependentClaims: number[];
  maxDepth: number;
  issues: Array<{ code: string; claimNumber: number; message: string }>;
  claimTreeSvg: string;
  disclaimer: string;
}

function esc(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const TREE_DISCLAIMER = '本权利要求依赖树拓扑图基于显式引用关系生成，辅助核查多引多、循环引用与保护层级梯度，不构成官方审查意见。';

/**
 * Validates patent claim dependency graph (missing parents, forward refs, cycles,
 * CNIPA Rule 22 multiple-dependent-on-multiple-dependent) and emits pure XML-escaped SVG.
 */
export function buildClaimDependencyTree(input: ClaimTreeInput): ClaimTreeResult {
  if (!Array.isArray(input.claims) || input.claims.length === 0) {
    throw new Error('权利要求依赖树至少需要 1 项权利要求');
  }
  const byNum = new Map<number, ClaimNodeInput>();
  for (const c of input.claims) byNum.set(c.claimNumber, c);

  const independentClaims: number[] = [];
  const dependentClaims: number[] = [];
  const issues: ClaimTreeResult['issues'] = [];
  const multiDependent = new Set<number>();

  for (const c of input.claims) {
    const deps = Array.from(new Set(c.dependsOn ?? []));
    if (deps.length === 0) independentClaims.push(c.claimNumber);
    else {
      dependentClaims.push(c.claimNumber);
      if (deps.length > 1) multiDependent.add(c.claimNumber);
      for (const dep of deps) {
        if (!byNum.has(dep)) {
          issues.push({ code: 'MISSING_PARENT_CLAIM', claimNumber: c.claimNumber, message: `权利要求${c.claimNumber}引用了不存在的权利要求${dep}` });
        } else if (dep >= c.claimNumber) {
          issues.push({ code: 'FORWARD_OR_SELF_REF', claimNumber: c.claimNumber, message: `权利要求${c.claimNumber}反向或自引用权利要求${dep}` });
        }
      }
    }
  }
  // CNIPA Implementing Regulations Rule 22: multiple dependent claim must not depend on another multiple dependent claim
  for (const c of input.claims) {
    const deps = Array.from(new Set(c.dependsOn ?? []));
    if (deps.length > 1) {
      const badParent = deps.find((d) => multiDependent.has(d));
      if (badParent !== undefined) {
        issues.push({ code: 'MULTI_DEP_ON_MULTI_DEP', claimNumber: c.claimNumber, message: `违反实施细则第22条：多项从属权利要求${c.claimNumber}引用了另一多项从属权利要求${badParent}` });
      }
    }
  }

  // Compute tier depth safely with cycle guard
  const depthMemo = new Map<number, number>();
  const computeDepth = (num: number, visiting: Set<number>): number => {
    if (depthMemo.has(num)) return depthMemo.get(num)!;
    if (visiting.has(num)) {
      issues.push({ code: 'CIRCULAR_DEPENDENCY', claimNumber: num, message: `权利要求${num}存在循环引用` });
      return 0;
    }
    visiting.add(num);
    const node = byNum.get(num);
    const deps = (node?.dependsOn ?? []).filter((d) => byNum.has(d));
    const depth = deps.length === 0 ? 0 : 1 + Math.max(...deps.map((d) => computeDepth(d, visiting)));
    visiting.delete(num);
    depthMemo.set(num, depth);
    return depth;
  };
  let maxDepth = 0;
  for (const c of input.claims) maxDepth = Math.max(maxDepth, computeDepth(c.claimNumber, new Set()));

  // Layout nodes by tier into SVG
  const tiers = new Map<number, ClaimNodeInput[]>();
  for (const c of input.claims) {
    const d = depthMemo.get(c.claimNumber) ?? 0;
    const arr = tiers.get(d) ?? [];
    arr.push(c);
    tiers.set(d, arr);
  }
  const maxCols = Math.max(1, ...Array.from(tiers.values()).map((a) => a.length));
  const nodeW = 132;
  const nodeH = 44;
  const colGap = 24;
  const rowGap = 48;
  const width = Math.max(480, maxCols * (nodeW + colGap) + 40);
  const height = (maxDepth + 1) * (nodeH + rowGap) + 74;

  const coords = new Map<number, { x: number; y: number }>();
  for (const [tier, list] of tiers.entries()) {
    const rowW = list.length * nodeW + (list.length - 1) * colGap;
    const startX = (width - rowW) / 2;
    const y = 48 + tier * (nodeH + rowGap);
    list.forEach((c, idx) => coords.set(c.claimNumber, { x: startX + idx * (nodeW + colGap), y }));
  }

  const edges: string[] = [];
  for (const c of input.claims) {
    const dst = coords.get(c.claimNumber);
    if (!dst) continue;
    for (const dep of c.dependsOn ?? []) {
      const src = coords.get(dep);
      if (!src) continue;
      edges.push(`<line x1="${src.x + nodeW / 2}" y1="${src.y + nodeH}" x2="${dst.x + nodeW / 2}" y2="${dst.y}" stroke="#64748b" stroke-width="1.5"/>`);
    }
  }

  const badNums = new Set(issues.map((i) => i.claimNumber));
  const nodes = input.claims.map((c) => {
    const pos = coords.get(c.claimNumber)!;
    const isIndep = (c.dependsOn ?? []).length === 0;
    const fill = badNums.has(c.claimNumber) ? '#fef2f2' : isIndep ? '#eff6ff' : '#f0fdf4';
    const stroke = badNums.has(c.claimNumber) ? '#dc2626' : isIndep ? '#2563eb' : '#16a34a';
    const label = `权${c.claimNumber} (${isIndep ? '独权' : '从权'})`;
    const snippet = c.text.replace(/\s+/g, ' ').slice(0, 10);
    return [
      `<rect x="${pos.x}" y="${pos.y}" width="${nodeW}" height="${nodeH}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`,
      `<text x="${pos.x + nodeW / 2}" y="${pos.y + 18}" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">${esc(label)}</text>`,
      `<text x="${pos.x + nodeW / 2}" y="${pos.y + 34}" text-anchor="middle" font-size="9.5" fill="#475569">${esc(snippet)}</text>`,
    ].join('');
  });

  const claimTreeSvg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="权利要求依赖树">`,
    `<rect width="${width}" height="${height}" fill="#ffffff" rx="8"/>`,
    `<text x="16" y="24" font-size="13" font-weight="700" fill="#0f172a">权利要求依赖树：${esc(input.title)}（共${input.claims.length}项 · 最大深度${maxDepth + 1}层 · 风险${issues.length}项）</text>`,
    ...edges,
    ...nodes,
    `<text x="16" y="${height - 14}" font-size="10" fill="#64748b">蓝=独立权利要求 ｜ 绿=从属权利要求 ｜ 红=引证异常/细则22条风险</text>`,
    `</svg>`,
  ].join('');

  return {
    schemaVersion: 1,
    title: input.title,
    totalClaims: input.claims.length,
    independentClaims,
    dependentClaims,
    maxDepth,
    issues,
    claimTreeSvg,
    disclaimer: TREE_DISCLAIMER,
  };
}

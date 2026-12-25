"use strict";
(() => {
  // api.ts
  var IP_CN_PACK_ID = "ip-cn";
  var IP_CN_GENERATOR_VERSION = "ip-cn-professional-pack-2.0.0";
  var IP_CN_CHECKPOINT_VERSION = 1;
  var IP_CN_DISCLAIMER = "仅呈现确定性材料处理、来源定位与人工复核状态，不构成侵权、无效、近似、混淆、权属或其他法律结论。";
  var IP_CN_TRADEMARK_PREFLIGHT_ACTION = "ip-cn-trademark-preflight";

  // src/engine/fingerprint.ts
  var K = new Uint32Array([
    1116352408,
    1899447441,
    3049323471,
    3921009573,
    961987163,
    1508970993,
    2453635748,
    2870763221,
    3624381080,
    310598401,
    607225278,
    1426881987,
    1925078388,
    2162078206,
    2614888103,
    3248222580,
    3835390401,
    4022224774,
    264347078,
    604807628,
    770255983,
    1249150122,
    1555081692,
    1996064986,
    2554220882,
    2821834349,
    2952996808,
    3210313671,
    3336571891,
    3584528711,
    113926993,
    338241895,
    666307205,
    773529912,
    1294757372,
    1396182291,
    1695183700,
    1986661051,
    2177026350,
    2456956037,
    2730485921,
    2820302411,
    3259730800,
    3345764771,
    3516065817,
    3600352804,
    4094571909,
    275423344,
    430227734,
    506948616,
    659060556,
    883997877,
    958139571,
    1322822218,
    1537002063,
    1747873779,
    1955562222,
    2024104815,
    2227730452,
    2361852424,
    2428436474,
    2756734187,
    3204031479,
    3329325298
  ]);
  function utf8(value) {
    const bytes = [];
    for (let index = 0; index < value.length; index += 1) {
      let code = value.charCodeAt(index);
      if (code >= 55296 && code <= 56319 && index + 1 < value.length) {
        const low = value.charCodeAt(index + 1);
        if (low >= 56320 && low <= 57343) {
          code = 65536 + (code - 55296 << 10) + low - 56320;
          index += 1;
        }
      }
      if (code < 128) bytes.push(code);
      else if (code < 2048) bytes.push(192 | code >> 6, 128 | code & 63);
      else if (code < 65536) bytes.push(224 | code >> 12, 128 | code >> 6 & 63, 128 | code & 63);
      else bytes.push(240 | code >> 18, 128 | code >> 12 & 63, 128 | code & 63, 128 | code & 63);
    }
    return new Uint8Array(bytes);
  }
  var rotate = (value, bits) => value >>> bits | value << 32 - bits;
  function sha256Hex(data) {
    const bytes = typeof data === "string" ? utf8(data) : data;
    const bitLength = bytes.length * 8;
    const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
    const padded = new Uint8Array(paddedLength);
    padded.set(bytes);
    padded[bytes.length] = 128;
    const high = Math.floor(bitLength / 4294967296);
    const low = bitLength >>> 0;
    padded[paddedLength - 8] = high >>> 24 & 255;
    padded[paddedLength - 7] = high >>> 16 & 255;
    padded[paddedLength - 6] = high >>> 8 & 255;
    padded[paddedLength - 5] = high & 255;
    padded[paddedLength - 4] = low >>> 24 & 255;
    padded[paddedLength - 3] = low >>> 16 & 255;
    padded[paddedLength - 2] = low >>> 8 & 255;
    padded[paddedLength - 1] = low & 255;
    const hash = new Uint32Array([1779033703, 3144134277, 1013904242, 2773480762, 1359893119, 2600822924, 528734635, 1541459225]);
    const words = new Uint32Array(64);
    for (let offset = 0; offset < padded.length; offset += 64) {
      for (let index = 0; index < 16; index += 1) {
        const at = offset + index * 4;
        words[index] = (padded[at] << 24 | padded[at + 1] << 16 | padded[at + 2] << 8 | padded[at + 3]) >>> 0;
      }
      for (let index = 16; index < 64; index += 1) {
        const s0 = rotate(words[index - 15], 7) ^ rotate(words[index - 15], 18) ^ words[index - 15] >>> 3;
        const s1 = rotate(words[index - 2], 17) ^ rotate(words[index - 2], 19) ^ words[index - 2] >>> 10;
        words[index] = words[index - 16] + s0 + words[index - 7] + s1 >>> 0;
      }
      let [a, b, c, d, e, f, g, h] = hash;
      for (let index = 0; index < 64; index += 1) {
        const s1 = rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25);
        const choose = e & f ^ ~e & g;
        const temporary1 = h + s1 + choose + K[index] + words[index] >>> 0;
        const s0 = rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22);
        const majority = a & b ^ a & c ^ b & c;
        const temporary2 = s0 + majority >>> 0;
        h = g;
        g = f;
        f = e;
        e = d + temporary1 >>> 0;
        d = c;
        c = b;
        b = a;
        a = temporary1 + temporary2 >>> 0;
      }
      hash[0] = hash[0] + a >>> 0;
      hash[1] = hash[1] + b >>> 0;
      hash[2] = hash[2] + c >>> 0;
      hash[3] = hash[3] + d >>> 0;
      hash[4] = hash[4] + e >>> 0;
      hash[5] = hash[5] + f >>> 0;
      hash[6] = hash[6] + g >>> 0;
      hash[7] = hash[7] + h >>> 0;
    }
    return [...hash].map((value) => value.toString(16).padStart(8, "0")).join("");
  }
  function canonicalJson(value) {
    if (value === void 0) return "null";
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
    const source = value;
    return `{${Object.keys(source).filter((key) => source[key] !== void 0).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(source[key])}`).join(",")}}`;
  }
  function withoutReviews(value, key) {
    if (key === "confirmation" || key === "review" || key === "reviewHistory" || key === "decisionHistory") return void 0;
    if (Array.isArray(value)) return value.map((item) => withoutReviews(item));
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([childKey, item]) => [childKey, withoutReviews(item, childKey)]).filter(([, item]) => item !== void 0));
  }
  function fingerprintSourceInput(input) {
    return sha256Hex(canonicalJson({ schema: "ip-cn-source-input-v1", input: withoutReviews(input) }));
  }
  function fingerprintReviewSubject(sourceFingerprint, revision, subject) {
    return sha256Hex(canonicalJson({ schema: "ip-cn-review-subject-v1", sourceFingerprint, revision, subject }));
  }

  // publication.ts
  var SHA256 = /^[a-f0-9]{64}$/;
  function isRecord(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }
  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function artifactKind(name) {
    if (name.endsWith(".docx") || name.endsWith(".md")) return "explanation";
    if (name.endsWith(".pdf")) return "document";
    if (name === "manifest.json") return "manifest";
    if (name.endsWith(".zip")) return "archive";
    if (name.endsWith(".json")) return "run";
    return "other";
  }
  function latestIpCnDeliveryPreparation(checkpoint) {
    return checkpoint.deliveryPreparations?.at(-1) ?? checkpoint.deliveryPreparation;
  }
  function recordIpCnPublication(checkpoint, receipt) {
    if (checkpoint.schemaVersion !== IP_CN_CHECKPOINT_VERSION || checkpoint.packId !== IP_CN_PACK_ID) {
      throw new Error("checkpoint 版本或 packId 不匹配");
    }
    const preparation = latestIpCnDeliveryPreparation(checkpoint);
    if (!preparation) throw new Error("发布历史缺少当前交付文档模型");
    if (!isRecord(receipt) || receipt.published !== true || receipt.externalSubmission !== false || receipt.generationId !== preparation.generationId || !Array.isArray(receipt.artifacts)) {
      throw new Error("知识产权历史成果需要与当前 generation 一致的真实宿主发布回执");
    }
    if ((checkpoint.publications ?? []).some((item) => item.generationId === preparation.generationId)) {
      throw new Error(`generationId 已存在知识产权历史成果：${preparation.generationId}`);
    }
    if (receipt.mode !== preparation.mode || receipt.testDraft !== preparation.testDraft || receipt.readyForFinalDelivery !== preparation.readyForFinalDelivery || canonicalJson(receipt.ruleBasis) !== canonicalJson(preparation.ruleBasis) || canonicalJson(receipt.classification) !== canonicalJson(preparation.classification)) {
      throw new Error("知识产权发布回执的交付分类与当前文档模型不一致");
    }
    const requiredNames = /* @__PURE__ */ new Set([
      ...preparation.artifacts.map((artifact) => artifact.relativePath),
      "manifest.json",
      "ip-cn-delivery.zip"
    ]);
    const seen = /* @__PURE__ */ new Set();
    const artifacts = receipt.artifacts.map((value) => {
      if (!isRecord(value) || typeof value.name !== "string" || !value.name || seen.has(value.name) || typeof value.path !== "string" || !value.path || typeof value.type !== "string" || !value.type || !Number.isSafeInteger(value.size) || Number(value.size) < 0 || typeof value.sha256 !== "string" || !SHA256.test(value.sha256)) {
        throw new Error("知识产权发布回执包含重复或无效的文件元数据");
      }
      seen.add(value.name);
      return {
        kind: artifactKind(value.name),
        name: value.name,
        path: value.path,
        type: value.type,
        size: Number(value.size),
        sha256: value.sha256
      };
    });
    if (!artifacts.length) throw new Error("知识产权发布回执没有实际成果文件");
    for (const name of requiredNames) {
      if (!seen.has(name)) throw new Error(`知识产权发布回执缺少计划成果：${name}`);
    }
    const publication = {
      published: true,
      generationId: preparation.generationId,
      sourceFingerprint: preparation.sourceFingerprint,
      revision: preparation.revision,
      ...preparation.responseBinding ? { responseBinding: clone(preparation.responseBinding) } : {},
      mode: preparation.mode,
      testDraft: preparation.testDraft,
      readyForFinalDelivery: preparation.readyForFinalDelivery,
      classification: clone(preparation.classification),
      externalSubmission: false,
      artifacts
    };
    return {
      ...clone(checkpoint),
      publications: [...checkpoint.publications ?? [], publication]
    };
  }

  // src/engine/review.ts
  function pendingReview(subjectRevision) {
    return { status: "pending", subjectRevision };
  }
  function isEffectiveConfirmation(decision2, subjectRevision) {
    return decision2?.status === "confirmed" && decision2.subjectRevision === subjectRevision;
  }
  function changed(previous, patch2) {
    return Object.entries(patch2).some(([key, value]) => JSON.stringify(value) !== JSON.stringify(previous[key]));
  }
  function revisePatentClaim(claim, patch2) {
    if (!changed(claim, patch2)) return claim;
    const revision = claim.revision + 1;
    return { ...claim, ...patch2, revision, confirmation: pendingReview(revision) };
  }
  function reviseEvidenceEvent(event, patch2) {
    if (!changed(event, patch2)) return event;
    const revision = event.revision + 1;
    return { ...event, ...patch2, revision, review: pendingReview(revision) };
  }
  function reviseTrademarkSign(sign, patch2) {
    if (!changed(sign, patch2)) return sign;
    const revision = sign.revision + 1;
    return { ...sign, ...patch2, revision, review: pendingReview(revision) };
  }

  // src/engine/patentClaims.ts
  var OPEN_TO_CLOSE = {
    "(": ")",
    "（": "）",
    "[": "]",
    "【": "】",
    "{": "}",
    "｛": "｝",
    "<": ">",
    "〈": "〉",
    "《": "》",
    "“": "”",
    "‘": "’",
    "「": "」",
    "『": "』"
  };
  var CJK = /[\u3400-\u9fff\uf900-\ufaff]/u;
  function issue(id, code, severity, message, relatedIds = []) {
    return { id, code, severity, message, ...relatedIds.length ? { relatedIds } : {} };
  }
  function hasLater(text, character, offset) {
    return text.indexOf(character, offset + 1) >= 0;
  }
  function segmentPatentClaim(claim) {
    const text = claim.text;
    const stack = [];
    const boundaries = [];
    const candidates = [];
    let candidateStart = 0;
    const pushCandidate = (rawStart, rawEnd) => {
      let start = rawStart;
      let end = rawEnd;
      while (start < end && /\s/u.test(text[start])) start += 1;
      while (end > start && /\s/u.test(text[end - 1])) end -= 1;
      if (start === end) return;
      const index = candidates.length;
      candidates.push({
        id: `${claim.id}:element:${index}`,
        claimId: claim.id,
        claimNumber: claim.claimNumber,
        index,
        text: text.slice(start, end),
        start,
        end,
        source: claim.source
      });
    };
    for (let offset = 0; offset < text.length; offset += 1) {
      const character = text[offset];
      const top = stack[stack.length - 1];
      if (character === '"' || character === "'") {
        if (top?.close === character) stack.pop();
        else if (hasLater(text, character, offset)) stack.push({ close: character });
        continue;
      }
      if (top?.close === character) {
        stack.pop();
        continue;
      }
      const close = OPEN_TO_CLOSE[character];
      if (close !== void 0) {
        const spacedComparison = character === "<" && /\s/u.test(text[offset - 1] ?? "") && /\s/u.test(text[offset + 1] ?? "");
        if (!spacedComparison && hasLater(text, close, offset)) stack.push({ close });
        continue;
      }
      if ((character === ";" || character === "；") && stack.length === 0) {
        boundaries.push({ delimiter: character, offset });
        pushCandidate(candidateStart, offset);
        candidateStart = offset + 1;
      }
    }
    pushCandidate(candidateStart, text.length);
    return {
      patentId: claim.patentId,
      claimId: claim.id,
      originalText: text,
      candidates,
      boundaries,
      references: [...claim.references ?? []]
    };
  }
  function isCjk(value) {
    return value !== void 0 && CJK.test(value);
  }
  function normalizeWithMap(text) {
    const tokens = [];
    let originalOffset = 0;
    for (const character of text) {
      const originalEnd = originalOffset + character.length;
      for (const normalizedCharacter of character.normalize("NFKC")) {
        tokens.push({ value: normalizedCharacter, start: originalOffset, end: originalEnd });
      }
      originalOffset = originalEnd;
    }
    const compact = [];
    for (let index = 0; index < tokens.length; ) {
      if (!/^\s+$/u.test(tokens[index].value)) {
        compact.push(tokens[index]);
        index += 1;
        continue;
      }
      let end = index + 1;
      while (end < tokens.length && /^\s+$/u.test(tokens[end].value)) end += 1;
      const previous = compact[compact.length - 1]?.value;
      const next = tokens[end]?.value;
      if (previous !== void 0 && next !== void 0 && !(isCjk(previous) && isCjk(next))) {
        compact.push({ value: " ", start: tokens[index].start, end: tokens[end - 1].end });
      }
      index = end;
    }
    const starts = [];
    const ends = [];
    let value = "";
    for (const token of compact) {
      value += token.value;
      for (let offset = 0; offset < token.value.length; offset += 1) {
        starts.push(token.start);
        ends.push(token.end);
      }
    }
    return { value, starts, ends };
  }
  function locateVerbatim(element, material) {
    const offset = material.text.indexOf(element.text);
    if (offset < 0 || element.text.length === 0) return void 0;
    return {
      basis: "verbatim",
      excerpt: material.text.slice(offset, offset + element.text.length)
    };
  }
  function locateNormalized(element, material) {
    const needle = normalizeWithMap(element.text).value;
    if (!needle) return void 0;
    const haystack = normalizeWithMap(material.text);
    const offset = haystack.value.indexOf(needle);
    if (offset < 0) return void 0;
    const endOffset = offset + needle.length - 1;
    return {
      basis: "normalized-verbatim",
      excerpt: material.text.slice(haystack.starts[offset], haystack.ends[endOffset])
    };
  }
  function findManualLocation(element, material, claim, locations, issues) {
    const matches = locations.filter((location2) => location2.elementId === element.id && location2.materialId === material.id);
    if (matches.length > 1) {
      issues.push(issue(
        `manual-location-ambiguous:${element.id}:${material.id}`,
        "MANUAL_LOCATION_AMBIGUOUS",
        "warning",
        "同一候选要素和材料存在多个人工定位；未自动选用。",
        [element.id, material.id]
      ));
      return void 0;
    }
    const location = matches[0];
    if (!location) return void 0;
    if (location.claimRevision !== claim.revision || location.materialRevision !== material.revision || !isEffectiveConfirmation(location.confirmation, claim.revision)) {
      issues.push(issue(
        `manual-location-stale:${element.id}:${material.id}`,
        "MANUAL_LOCATION_NOT_CONFIRMED_FOR_REVISION",
        "warning",
        "人工定位未对当前权利要求及材料修订完成确认，未作为人工定位采用。",
        [element.id, material.id]
      ));
      return void 0;
    }
    return location;
  }
  function buildPatentClaimChart(input) {
    const issues = [];
    const normalization = input.normalization ?? "none";
    const base = {
      kind: "patent",
      patentId: input.patentId,
      claims: input.claims,
      materials: input.materials,
      ...input.selectedClaimId ? { selectedClaimId: input.selectedClaimId } : {},
      normalization,
      disclaimer: "仅生成候选分段和来源定位；未定位不等于未具备该特征。"
    };
    if (input.claims.length === 0) {
      issues.push(issue("claims-empty", "PATENT_CLAIMS_REQUIRED", "error", "未提供权利要求。"));
      return { ...base, rows: [], issues };
    }
    const foreignClaims = input.claims.filter((claim) => claim.patentId !== input.patentId);
    if (foreignClaims.length) {
      issues.push(issue(
        "claims-single-patent",
        "SINGLE_PATENT_REQUIRED",
        "error",
        "一次对照只能包含同一件专利的权利要求。",
        foreignClaims.map((claim) => claim.id)
      ));
      return { ...base, rows: [], issues };
    }
    const claimIds = /* @__PURE__ */ new Set();
    const duplicateIds = input.claims.filter((claim) => {
      if (claimIds.has(claim.id)) return true;
      claimIds.add(claim.id);
      return false;
    });
    if (duplicateIds.length) {
      issues.push(issue(
        "claims-duplicate-id",
        "DUPLICATE_CLAIM_ID",
        "error",
        "权利要求标识重复，未生成对照表。",
        duplicateIds.map((claim) => claim.id)
      ));
      return { ...base, rows: [], issues };
    }
    const independent = input.claims.filter((claim) => claim.kind === "independent");
    if (!input.selectedClaimId) {
      const multiple = independent.length > 1;
      issues.push(issue(
        "claim-selection-required",
        multiple ? "MULTIPLE_INDEPENDENT_CLAIMS_REQUIRE_SELECTION" : "CLAIM_SELECTION_REQUIRED",
        "error",
        multiple ? "存在多项独立权利要求；不得自动选择，请由用户明确选择并确认一项。" : "请由用户明确选择并确认一项独立权利要求。",
        independent.map((claim) => claim.id)
      ));
      return { ...base, rows: [], issues };
    }
    const selected = input.claims.find((claim) => claim.id === input.selectedClaimId);
    if (!selected) {
      issues.push(issue("claim-selection-missing", "SELECTED_CLAIM_NOT_FOUND", "error", "所选权利要求不存在。", [input.selectedClaimId]));
      return { ...base, rows: [], issues };
    }
    if (selected.kind !== "independent") {
      issues.push(issue("claim-not-independent", "INDEPENDENT_CLAIM_REQUIRED", "error", "对照对象必须是用户确认的一项独立权利要求。", [selected.id]));
      return { ...base, rows: [], issues };
    }
    if (!isEffectiveConfirmation(selected.confirmation, selected.revision)) {
      issues.push(issue(
        "claim-confirmation-required",
        "CLAIM_CONFIRMATION_REQUIRED_FOR_REVISION",
        "error",
        "所选独立权利要求未对当前修订完成用户确认。",
        [selected.id]
      ));
      return { ...base, rows: [], issues };
    }
    if (input.materials.length === 0) {
      issues.push(issue("materials-empty", "COMPARISON_MATERIAL_REQUIRED", "error", "未提供对照材料。", [selected.id]));
    }
    const materialIds = /* @__PURE__ */ new Set();
    for (const material of input.materials) {
      if (materialIds.has(material.id)) {
        issues.push(issue(
          `material-duplicate:${material.id}`,
          "DUPLICATE_MATERIAL_ID",
          "error",
          "对照材料标识重复；相关行未生成。",
          [material.id]
        ));
      }
      materialIds.add(material.id);
    }
    const segmentation = segmentPatentClaim(selected);
    if (segmentation.candidates.length === 0) {
      issues.push(issue("claim-candidates-empty", "NO_CLAIM_CANDIDATES", "warning", "完整权利要求文本中没有可生成的非空候选分段。", [selected.id]));
    }
    const rows = [];
    for (const element of segmentation.candidates) {
      for (const material of input.materials) {
        if (input.materials.filter((candidate) => candidate.id === material.id).length > 1) continue;
        const rowId = `${element.id}:${material.id}`;
        const manual = findManualLocation(element, material, selected, input.manualLocations ?? [], issues);
        if (manual) {
          rows.push({
            id: rowId,
            element,
            materialId: material.id,
            status: "located",
            basis: "manual",
            materialExcerpt: manual.excerpt,
            source: manual.source,
            review: manual.confirmation
          });
          continue;
        }
        const located = locateVerbatim(element, material) ?? (normalization === "nfkc-whitespace" ? locateNormalized(element, material) : void 0);
        rows.push(located ? {
          id: rowId,
          element,
          materialId: material.id,
          status: "located",
          basis: located.basis,
          materialExcerpt: located.excerpt,
          source: material.source,
          review: pendingReview(selected.revision)
        } : {
          id: rowId,
          element,
          materialId: material.id,
          status: "unlocated",
          review: pendingReview(selected.revision),
          note: "未定位不等于未具备该特征。"
        });
      }
    }
    return { ...base, segmentation, rows, issues };
  }

  // src/engine/trademarkComparison.ts
  var TRADEMARK_NORMALIZATION_STEPS = [
    "nfkc",
    "remove-unicode-whitespace",
    "latin-lower-case"
  ];
  function normalizeTrademarkText(text) {
    return text.normalize("NFKC").replace(/\s+/gu, "").replace(/\p{Script=Latin}/gu, (character) => character.toLowerCase());
  }
  function issue2(id, code, severity, message, relatedIds = []) {
    return { id, code, severity, message, ...relatedIds.length ? { relatedIds } : {} };
  }
  function validateImage(side, image, issues) {
    if (!image) {
      issues.push(issue2(
        `image-missing:${side}`,
        "IMAGE_NOT_PROVIDED",
        "info",
        `${side === "left" ? "左" : "右"}侧未提供图样；不进行图样内容比较。`
      ));
      return;
    }
    const problems = [];
    if (!image.uri.trim()) problems.push("缺少图样地址");
    if (!Number.isInteger(image.width) || image.width <= 0) problems.push("宽度无效");
    if (!Number.isInteger(image.height) || image.height <= 0) problems.push("高度无效");
    if (!Number.isSafeInteger(image.byteLength) || image.byteLength <= 0) problems.push("字节数无效");
    if (!/^[a-f0-9]{64}$/i.test(image.sha256)) problems.push("SHA-256 格式无效");
    if (problems.length) {
      issues.push(issue2(
        `image-metadata:${side}`,
        "INVALID_IMAGE_METADATA",
        "error",
        `${side === "left" ? "左" : "右"}侧图样元数据：${problems.join("、")}。`,
        [image.source.id]
      ));
    }
  }
  function validateGoods(side, items, issues) {
    const ids = /* @__PURE__ */ new Set();
    for (const item of items) {
      if (ids.has(item.id)) {
        issues.push(issue2(
          `goods-duplicate:${side}:${item.id}`,
          "DUPLICATE_GOODS_ITEM_ID",
          "error",
          "商品/服务标识重复；对应比较行仍需人工复核。",
          [item.id]
        ));
      }
      ids.add(item.id);
      if (!Number.isInteger(item.classNumber) || item.classNumber < 1 || item.classNumber > 45) {
        issues.push(issue2(
          `goods-class:${side}:${item.id}`,
          "INVALID_CLASS_NUMBER",
          "error",
          "类别必须是 1 至 45 的整数；该项不参与同类交集。",
          [item.id]
        ));
      }
      if (!item.classificationVersion.trim()) {
        issues.push(issue2(
          `goods-version:${side}:${item.id}`,
          "CLASSIFICATION_VERSION_REQUIRED",
          "error",
          "分类版本为空；该项不参与精确描述或同类交集。",
          [item.id]
        ));
      }
      if (!item.description.trim()) {
        issues.push(issue2(
          `goods-description:${side}:${item.id}`,
          "EMPTY_GOODS_DESCRIPTION",
          "warning",
          "商品/服务描述为空；空白描述不形成精确匹配。",
          [item.id]
        ));
      }
    }
  }
  function classificationsFor(side, sign) {
    return sign.goods.map((item) => ({
      side,
      itemId: item.id,
      classNumber: item.classNumber,
      classificationVersion: item.classificationVersion
    }));
  }
  function validForComparison(item) {
    return Number.isInteger(item.classNumber) && item.classNumber >= 1 && item.classNumber <= 45 && Boolean(item.classificationVersion.trim());
  }
  function compareGoods(left, right) {
    const rows = [];
    const issues = [];
    for (const leftItem of left) {
      if (!validForComparison(leftItem)) continue;
      for (const rightItem of right) {
        if (!validForComparison(rightItem) || leftItem.classNumber !== rightItem.classNumber) continue;
        if (leftItem.classificationVersion !== rightItem.classificationVersion) {
          issues.push(issue2(
            `goods-version-mismatch:${leftItem.id}:${rightItem.id}`,
            "CLASSIFICATION_VERSION_MISMATCH",
            "warning",
            `类别 ${leftItem.classNumber} 的分类版本不同（${leftItem.classificationVersion} / ${rightItem.classificationVersion}），未合并为同类或精确描述结果。`,
            [leftItem.id, rightItem.id]
          ));
          continue;
        }
        const leftNormalizedDescription = normalizeTrademarkText(leftItem.description);
        const rightNormalizedDescription = normalizeTrademarkText(rightItem.description);
        const exact = Boolean(leftNormalizedDescription) && leftNormalizedDescription === rightNormalizedDescription;
        rows.push({
          id: `goods:${leftItem.id}:${rightItem.id}`,
          kind: exact ? "exact-description" : "same-class-intersection",
          classNumber: leftItem.classNumber,
          classificationVersion: leftItem.classificationVersion,
          leftItemId: leftItem.id,
          rightItemId: rightItem.id,
          leftDescription: leftItem.description,
          rightDescription: rightItem.description,
          leftNormalizedDescription,
          rightNormalizedDescription,
          sources: [...leftItem.sources, ...rightItem.sources]
        });
      }
    }
    return { rows, issues };
  }
  function compareTrademarkSigns(left, right) {
    const issues = [];
    validateImage("left", left.image, issues);
    validateImage("right", right.image, issues);
    validateGoods("left", left.goods, issues);
    validateGoods("right", right.goods, issues);
    const hasLeftText = Boolean(left.text?.trim());
    const hasRightText = Boolean(right.text?.trim());
    if (!hasLeftText || !hasRightText) {
      issues.push(issue2(
        "trademark-text-missing",
        "TEXT_COMPARISON_UNAVAILABLE",
        "info",
        "至少一侧未提供非空文字，文字比较状态保持未知。",
        [left.id, right.id]
      ));
    }
    const leftNormalized = hasLeftText ? normalizeTrademarkText(left.text) : void 0;
    const rightNormalized = hasRightText ? normalizeTrademarkText(right.text) : void 0;
    const text = {
      status: leftNormalized === void 0 || rightNormalized === void 0 ? "unknown" : leftNormalized === rightNormalized ? "same" : "different",
      ...left.text !== void 0 ? { leftOriginal: left.text } : {},
      ...right.text !== void 0 ? { rightOriginal: right.text } : {},
      ...leftNormalized !== void 0 ? { leftNormalized } : {},
      ...rightNormalized !== void 0 ? { rightNormalized } : {},
      normalization: TRADEMARK_NORMALIZATION_STEPS
    };
    const goods = compareGoods(left.goods, right.goods);
    issues.push(...goods.issues);
    return {
      kind: "trademark",
      left,
      right,
      text,
      goodsRows: goods.rows,
      classifications: [...classificationsFor("left", left), ...classificationsFor("right", right)],
      issues,
      disclaimer: "仅比较明确规范化文字、商品描述和同类交集；图样仅保留真实元数据。"
    };
  }

  // src/engine/evidenceTimeline.ts
  var UNZONED_DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?$/;
  var ZONED_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})$/;
  function issue3(id, code, severity, message, relatedIds = []) {
    return { id, code, severity, message, ...relatedIds.length ? { relatedIds } : {} };
  }
  function validYear(year) {
    return Number.isInteger(year) && year >= 1 && year <= 9999;
  }
  function leapYear(year) {
    return year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  }
  function daysInMonth(year, month) {
    if (month === 2) return leapYear(year) ? 29 : 28;
    return [4, 6, 9, 11].includes(month) ? 30 : 31;
  }
  function validDay(year, month, day) {
    return validYear(year) && Number.isInteger(month) && month >= 1 && month <= 12 && Number.isInteger(day) && day >= 1 && day <= daysInMonth(year, month);
  }
  function unknown(raw, reason) {
    return { kind: "unknown", ...raw !== void 0 ? { raw } : {}, reason };
  }
  function parseIpEvidenceDate(input) {
    const trimmed = input.trim();
    if (!trimmed) return unknown(input, "not-provided");
    const yearMatch = /^(\d{4})$/.exec(trimmed);
    if (yearMatch) {
      const year = Number(yearMatch[1]);
      return validYear(year) ? { kind: "year", raw: input, year } : unknown(input, "invalid-date");
    }
    const monthMatch = /^(\d{4})-(\d{2})$/.exec(trimmed);
    if (monthMatch) {
      const year = Number(monthMatch[1]);
      const month = Number(monthMatch[2]);
      return validYear(year) && month >= 1 && month <= 12 ? { kind: "month", raw: input, year, month } : unknown(input, "invalid-date");
    }
    const dayMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (dayMatch) {
      const year = Number(dayMatch[1]);
      const month = Number(dayMatch[2]);
      const day = Number(dayMatch[3]);
      return validDay(year, month, day) ? { kind: "day", raw: input, year, month, day } : unknown(input, "invalid-date");
    }
    const instantMatch = ZONED_DATETIME.exec(trimmed);
    if (instantMatch) {
      const year = Number(instantMatch[1]);
      const month = Number(instantMatch[2]);
      const day = Number(instantMatch[3]);
      const timestamp = Date.parse(trimmed);
      return validDay(year, month, day) && Number.isFinite(timestamp) ? { kind: "instant", raw: input, timestamp, timezone: instantMatch[8] } : unknown(input, "invalid-date");
    }
    if (UNZONED_DATETIME.test(trimmed)) return unknown(input, "missing-timezone");
    return unknown(input, "invalid-date");
  }
  function utcStart(year, month = 1, day = 1) {
    const value = /* @__PURE__ */ new Date(0);
    value.setUTCFullYear(year, month - 1, day);
    value.setUTCHours(0, 0, 0, 0);
    return value.getTime();
  }
  function boundsFor(date) {
    switch (date.kind) {
      case "year":
        return { start: utcStart(date.year), end: utcStart(date.year + 1) - 1 };
      case "month": {
        const nextYear = date.month === 12 ? date.year + 1 : date.year;
        const nextMonth = date.month === 12 ? 1 : date.month + 1;
        return { start: utcStart(date.year, date.month), end: utcStart(nextYear, nextMonth) - 1 };
      }
      case "day": {
        const start = utcStart(date.year, date.month, date.day);
        return { start, end: start + 864e5 - 1 };
      }
      case "instant":
        return { start: date.timestamp, end: date.timestamp };
      case "unknown":
        return void 0;
    }
  }
  function resolveInternal(input) {
    const date = typeof input === "string" ? parseIpEvidenceDate(input) : input?.kind === "unknown" ? input : input ? parseIpEvidenceDate(input.raw) : unknown(void 0, "not-provided");
    const bounds = boundsFor(date);
    return {
      value: {
        date,
        precision: date.kind,
        orderable: bounds !== void 0
      },
      ...bounds ? { bounds } : {}
    };
  }
  function ipEvidenceDateBounds(input) {
    const internal = resolveInternal(input);
    return {
      resolved: internal.value,
      ...internal.bounds ? { start: internal.bounds.start, end: internal.bounds.end } : {}
    };
  }
  function hasSource(event) {
    return event.sources.some((source) => Boolean(source.id.trim()));
  }
  function assertionFor(entry) {
    return {
      eventId: entry.event.id,
      workId: entry.event.workId,
      kind: entry.event.kind,
      date: entry.occurredAt.date,
      sources: entry.event.sources
    };
  }
  function earliestAssertion(entries, resolutions) {
    const excludedUnsourcedEventIds = entries.filter((entry) => !hasSource(entry.event)).map((entry) => entry.event.id).sort();
    const sourced = entries.filter((entry) => hasSource(entry.event));
    const excludedUnknownDateEventIds = sourced.filter((entry) => !resolutions.get(entry.event.id)?.bounds).map((entry) => entry.event.id).sort();
    const candidates = sourced.filter((entry) => resolutions.get(entry.event.id)?.bounds).sort((left, right) => {
      const a = resolutions.get(left.event.id).bounds;
      const b = resolutions.get(right.event.id).bounds;
      return a.start - b.start || a.end - b.end || left.event.id.localeCompare(right.event.id);
    });
    if (candidates.length === 0) {
      return {
        status: "no-sourced-date",
        candidates: [],
        excludedUnsourcedEventIds,
        excludedUnknownDateEventIds
      };
    }
    const cluster = [];
    let clusterEnd = -Infinity;
    for (const entry of candidates) {
      const bounds = resolutions.get(entry.event.id).bounds;
      if (cluster.length > 0 && bounds.start > clusterEnd) break;
      cluster.push(entry);
      clusterEnd = Math.max(clusterEnd, bounds.end);
    }
    const assertions = cluster.map(assertionFor);
    if (assertions.length > 1) {
      return {
        status: "ambiguous",
        candidates: assertions,
        excludedUnsourcedEventIds,
        excludedUnknownDateEventIds
      };
    }
    return {
      status: "answered",
      assertion: assertions[0],
      candidates: assertions,
      excludedUnsourcedEventIds,
      excludedUnknownDateEventIds
    };
  }
  function findConflicts(entries, resolutions) {
    const groups = /* @__PURE__ */ new Map();
    for (const entry of entries) {
      const key = JSON.stringify([entry.event.workId, entry.event.kind, entry.event.assertionKey ?? ""]);
      groups.set(key, [...groups.get(key) ?? [], entry]);
    }
    const conflicts = [];
    for (const group of groups.values()) {
      const dated = group.filter((entry) => resolutions.get(entry.event.id)?.bounds);
      if (dated.length < 2) continue;
      let disjointPair = false;
      for (let left = 0; left < dated.length && !disjointPair; left += 1) {
        for (let right = left + 1; right < dated.length; right += 1) {
          const a = resolutions.get(dated[left].event.id).bounds;
          const b = resolutions.get(dated[right].event.id).bounds;
          if (a.end < b.start || b.end < a.start) {
            disjointPair = true;
            break;
          }
        }
      }
      if (!disjointPair) continue;
      const first = group[0].event;
      const sorted = [...dated].sort((left, right) => left.event.id.localeCompare(right.event.id));
      conflicts.push({
        id: `conflict:${first.workId}:${first.kind}:${first.assertionKey ?? ""}`,
        workId: first.workId,
        kind: first.kind,
        ...first.assertionKey !== void 0 ? { assertionKey: first.assertionKey } : {},
        eventIds: sorted.map((entry) => entry.event.id),
        dates: sorted.map((entry) => ({ eventId: entry.event.id, raw: entry.occurredAt.date.kind === "unknown" ? entry.occurredAt.date.raw ?? "" : entry.occurredAt.date.raw }))
      });
    }
    return conflicts.sort((left, right) => left.id.localeCompare(right.id));
  }
  function buildEvidenceTimeline(events, options = {}) {
    const filtered = events.filter((event) => (options.workId === void 0 || event.workId === options.workId) && (options.kind === void 0 || event.kind === options.kind));
    const resolutions = /* @__PURE__ */ new Map();
    const issues = [];
    const entries = filtered.map((event) => {
      const occurredAt = resolveInternal(event.occurredAt);
      const capturedAt = resolveInternal(event.capturedAt);
      const recordedAt = resolveInternal(event.recordedAt);
      resolutions.set(event.id, occurredAt);
      if (!hasSource(event)) {
        issues.push(issue3(
          `event-source:${event.id}`,
          "EVIDENCE_SOURCE_REQUIRED",
          "warning",
          "事件没有可用来源，不参与最早有来源主张。",
          [event.id]
        ));
      }
      for (const [field, resolution] of [
        ["occurredAt", occurredAt],
        ["capturedAt", capturedAt],
        ["recordedAt", recordedAt]
      ]) {
        if (resolution.value.date.kind === "unknown" && (field === "occurredAt" || resolution.value.date.raw !== void 0)) {
          issues.push(issue3(
            `event-date:${event.id}:${field}`,
            resolution.value.date.reason === "missing-timezone" ? "EVIDENCE_TIMEZONE_UNKNOWN" : "EVIDENCE_DATE_UNKNOWN",
            "warning",
            `${event.id} 的 ${field} 保持未知：${resolution.value.date.reason}。`,
            [event.id]
          ));
        }
      }
      return { event, occurredAt: occurredAt.value, capturedAt: capturedAt.value, recordedAt: recordedAt.value };
    });
    const conflicts = findConflicts(entries, resolutions);
    for (const conflict of conflicts) {
      issues.push(issue3(
        conflict.id,
        "EVIDENCE_DATE_CONFLICT",
        "warning",
        "同一事件主张存在不相容日期；所有日期均并列保留。",
        conflict.eventIds
      ));
    }
    entries.sort((left, right) => {
      const a = resolutions.get(left.event.id)?.bounds;
      const b = resolutions.get(right.event.id)?.bounds;
      if (a && b) return a.start - b.start || a.end - b.end || left.event.id.localeCompare(right.event.id);
      if (a) return -1;
      if (b) return 1;
      return left.event.id.localeCompare(right.event.id);
    });
    return {
      kind: "work",
      entries,
      conflicts,
      issues,
      earliest: earliestAssertion(entries, resolutions),
      disclaimer: "仅按来源和已声明日期精度排列主张；冲突并列保留。"
    };
  }

  // src/engine/amendmentVersions.ts
  function fingerprintPatentResponse(sourceFingerprint, contentRevision, adoptedOpinionIds, adoptedVersion, subsequentNotices) {
    return fingerprintReviewSubject(sourceFingerprint, contentRevision, {
      schema: "ip-cn-patent-response-v1",
      adoptedOpinionIds: [...adoptedOpinionIds].sort(),
      adoptedAmendmentVersion: adoptedVersion ?? null,
      subsequentNotices: subsequentNotices.map((notice) => ({
        id: notice.id,
        title: notice.title,
        receivedAt: notice.receivedAt,
        registeredAt: notice.registeredAt,
        sourceRefs: notice.sourceRefs,
        note: notice.note,
        contentRevision: notice.contentRevision,
        lineageRevision: notice.lineageRevision
      }))
    });
  }
  var DISPOSITIONS = [
    "retained",
    "revise-required",
    "withdrawn",
    "not-applicable"
  ];
  function unique(values) {
    return [...new Set(values)];
  }
  function duplicates(values) {
    const seen = /* @__PURE__ */ new Set();
    const output = /* @__PURE__ */ new Set();
    for (const value of values) {
      if (seen.has(value)) output.add(value);
      seen.add(value);
    }
    return [...output];
  }
  function canonical(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    const source = value;
    return `{${Object.keys(source).filter((key) => source[key] !== void 0).sort().map((key) => `${JSON.stringify(key)}:${canonical(source[key])}`).join(",")}}`;
  }
  function claimContent(claim) {
    return canonical({
      patentId: claim.patentId,
      claimNumber: claim.claimNumber,
      text: claim.text,
      kind: claim.kind,
      references: [...claim.references ?? []]
    });
  }
  function segment(claim) {
    return segmentPatentClaim({
      ...claim,
      revision: "revision" in claim ? claim.revision : 1
    });
  }
  function rebuildPatentClaimDependencyGraph(claims, patentId, claimSet) {
    const duplicateClaimIds = duplicates(claims.map((claim) => claim.id));
    const duplicateClaimNumbers = duplicates(claims.map((claim) => claim.claimNumber));
    const foreignClaimIds = claims.filter((claim) => claim.patentId !== patentId).map((claim) => claim.id);
    const unknownClaimIds = claims.filter((claim) => claim.kind === "unknown").map((claim) => claim.id);
    const uniqueClaims = claims.filter((claim, index) => claims.findIndex((candidate) => candidate.id === claim.id) === index);
    const byNumber = /* @__PURE__ */ new Map();
    for (const claim of uniqueClaims) byNumber.set(claim.claimNumber, [...byNumber.get(claim.claimNumber) ?? [], claim]);
    const missingReferences = [];
    const dependencies = /* @__PURE__ */ new Map();
    const dependents = /* @__PURE__ */ new Map();
    for (const claim of uniqueClaims) {
      const resolved = [];
      for (const reference of claim.references ?? []) {
        const targets = byNumber.get(reference) ?? [];
        if (targets.length !== 1) {
          missingReferences.push({ claimId: claim.id, reference, reason: targets.length ? "ambiguous" : "missing" });
          continue;
        }
        resolved.push(targets[0].id);
        dependents.set(targets[0].id, [...dependents.get(targets[0].id) ?? [], claim.id]);
      }
      dependencies.set(claim.id, unique(resolved));
    }
    const state = /* @__PURE__ */ new Map();
    const stack = [];
    const cyclic = /* @__PURE__ */ new Set();
    const order = [];
    const visit = (claimId) => {
      if (state.get(claimId) === "visited") return;
      if (state.get(claimId) === "visiting") {
        const start = stack.indexOf(claimId);
        for (const id of stack.slice(Math.max(0, start))) cyclic.add(id);
        cyclic.add(claimId);
        return;
      }
      state.set(claimId, "visiting");
      stack.push(claimId);
      for (const dependency of dependencies.get(claimId) ?? []) visit(dependency);
      stack.pop();
      state.set(claimId, "visited");
      order.push(claimId);
    };
    for (const claim of uniqueClaims) visit(claim.id);
    const cyclicClaimIds = uniqueClaims.map((claim) => claim.id).filter((id) => cyclic.has(id));
    const valid = claims.length > 0 && !duplicateClaimIds.length && !duplicateClaimNumbers.length && !foreignClaimIds.length && !unknownClaimIds.length && !missingReferences.length && !cyclicClaimIds.length;
    const resolvedDependencies = /* @__PURE__ */ new Map();
    if (valid) {
      const resolve = (claimId) => {
        const cached = resolvedDependencies.get(claimId);
        if (cached) return cached;
        resolvedDependencies.set(claimId, []);
        const resolved = unique((dependencies.get(claimId) ?? []).flatMap((dependency) => [dependency, ...resolve(dependency)]));
        resolvedDependencies.set(claimId, resolved);
        return resolved;
      };
      for (const claim of uniqueClaims) resolve(claim.id);
    }
    const nodes = uniqueClaims.map((claim) => ({
      claimId: claim.id,
      claimNumber: claim.claimNumber,
      kind: claim.kind,
      referenceNumbers: [...claim.references ?? []],
      dependencyClaimIds: [...dependencies.get(claim.id) ?? []],
      dependentClaimIds: unique(dependents.get(claim.id) ?? []),
      resolvedDependencyClaimIds: valid ? [...resolvedDependencies.get(claim.id) ?? []] : [],
      ownElementIds: segment(claim).candidates.map((element) => element.id)
    }));
    return {
      claimSet,
      patentId,
      nodes,
      topologicalOrder: valid ? order : [],
      cyclicClaimIds,
      unknownClaimIds: unique(unknownClaimIds),
      foreignClaimIds: unique(foreignClaimIds),
      duplicateClaimIds,
      duplicateClaimNumbers,
      missingReferences,
      valid
    };
  }
  function features(versionId, claimSet, claims, graph) {
    const byId = new Map(claims.map((claim) => [claim.id, claim]));
    const order = graph.valid ? graph.topologicalOrder : claims.map((claim) => claim.id);
    return order.flatMap((claimId) => {
      const claim = byId.get(claimId);
      return claim ? segment(claim).candidates.map((element) => ({
        id: `${versionId}:${claimSet}:${element.id}`,
        elementId: element.id,
        claimSet,
        claimId: claim.id,
        claimNumber: claim.claimNumber,
        index: element.index,
        text: element.text,
        start: element.start,
        end: element.end,
        source: claim.source
      })) : [];
    });
  }
  function sourceKey(source) {
    return `${source.sourceId}\0${source.locator}\0${source.sha256}`;
  }
  function locatorKey(source) {
    return `${source.sourceId}\0${source.locator}`;
  }
  function uniqueSources(sources) {
    return sources.filter((source, index) => sources.findIndex((candidate) => sourceKey(candidate) === sourceKey(source)) === index);
  }
  function dispositionCounts() {
    return { retained: 0, "revise-required": 0, withdrawn: 0, "not-applicable": 0 };
  }
  function buildPatentAmendmentVersions(options) {
    const issues = [];
    const versions = [];
    const seenVersionIds = /* @__PURE__ */ new Set();
    for (const version of options.versions) {
      if (!version.id?.trim()) {
        issues.push({
          id: `amendment:invalid-version-id:${versions.length}`,
          code: "AMENDMENT_VERSION_ID_REQUIRED",
          severity: "error",
          message: "修改版本必须有明确 ID；空 ID 版本未生成，不能进入采用或交付。"
        });
        continue;
      }
      if (seenVersionIds.has(version.id)) {
        issues.push({
          id: `amendment:duplicate-version:${version.id}`,
          code: "DUPLICATE_AMENDMENT_VERSION_ID",
          severity: "error",
          message: "修改版本 ID 重复；重复版本未合并或自动覆盖，整个版本集失败关闭。",
          relatedIds: [version.id]
        });
        continue;
      }
      seenVersionIds.add(version.id);
      const issueStart = issues.length;
      const addIssue = (code, suffix, message, relatedIds = []) => {
        issues.push({
          id: `amendment:${version.id}:${suffix}`,
          code,
          severity: "error",
          message,
          relatedIds: [version.id, ...relatedIds]
        });
      };
      if (!version.title?.trim()) addIssue("AMENDMENT_VERSION_TITLE_REQUIRED", "title", "修改版本必须保留人工填写的标题或方案名。");
      const originalClaims = options.originalClaims;
      const candidateClaims = version.claims ?? [];
      const originalDag = rebuildPatentClaimDependencyGraph(originalClaims, options.patentId, "original");
      const candidateDag = rebuildPatentClaimDependencyGraph(candidateClaims, options.patentId, "candidate");
      const graphIssues = (graph) => {
        const side = graph.claimSet;
        const upper = side.toUpperCase();
        if (!graph.nodes.length) addIssue(`AMENDMENT_${upper}_CLAIMS_REQUIRED`, `${side}:claims-empty`, `${side === "original" ? "原" : "候选"}权项集为空；必须使用完整权项集。`);
        for (const id of graph.duplicateClaimIds) addIssue(`AMENDMENT_${upper}_DUPLICATE_CLAIM_ID`, `${side}:duplicate-id:${id}`, "权项 ID 重复，依赖和特征归属不确定。", [id]);
        for (const number of graph.duplicateClaimNumbers) addIssue(`AMENDMENT_${upper}_DUPLICATE_CLAIM_NUMBER`, `${side}:duplicate-number:${number}`, "权项编号重复，引用无法唯一解析。", [number]);
        for (const id of graph.foreignClaimIds) addIssue(`AMENDMENT_${upper}_FOREIGN_CLAIM`, `${side}:foreign:${id}`, "完整权项集包含其他专利的权项。", [id]);
        for (const id of graph.unknownClaimIds) addIssue(`AMENDMENT_${upper}_CLAIM_KIND_UNKNOWN`, `${side}:unknown-kind:${id}`, "权项类型未知；不得猜测独立/从属关系。", [id]);
        for (const failure of graph.missingReferences) {
          addIssue(
            `AMENDMENT_${upper}_DEPENDENCY_UNKNOWN`,
            `${side}:dependency:${failure.claimId}:${failure.reference}:${failure.reason}`,
            failure.reason === "ambiguous" ? "引用编号对应多项权项，依赖未知。" : "引用编号无法在当前完整权项集中解析，依赖未知。",
            [failure.claimId, failure.reference]
          );
        }
        for (const id of graph.cyclicClaimIds) addIssue(`AMENDMENT_${upper}_DEPENDENCY_CYCLE`, `${side}:cycle:${id}`, "权项依赖存在循环；拓扑顺序和递归影响均失败关闭。", [id]);
      };
      graphIssues(originalDag);
      graphIssues(candidateDag);
      const resolvedClaimSources = [];
      for (const claim of candidateClaims) {
        const source = claim.source;
        const refs = [{
          sourceId: source?.id ?? "",
          locator: source?.locator ?? "",
          ...source?.excerpt !== void 0 ? { excerpt: source.excerpt } : {}
        }];
        const resolved = options.resolveSources(refs, `${version.id}:candidate-claim:${claim.id}`);
        if (!resolved.length) {
          addIssue(
            "AMENDMENT_CANDIDATE_CLAIM_SOURCE_REQUIRED",
            `candidate-source:${claim.id}`,
            "候选完整权项必须绑定已冻结来源及可人工核对 locator；不得只在候选文本中伪造来源。",
            [claim.id]
          );
        }
        resolvedClaimSources.push(...resolved);
      }
      const originalFeatures = features(version.id, "original", originalClaims, originalDag);
      const candidateFeatures = features(version.id, "candidate", candidateClaims, candidateDag);
      const originalByElement = new Map(originalFeatures.map((feature) => [feature.elementId, feature]));
      const candidateByElement = new Map(candidateFeatures.map((feature) => [feature.elementId, feature]));
      const evidenceById = new Map(options.evidence.map((item) => [item.id, item]));
      for (const id of duplicates(options.evidence.map((item) => item.id))) {
        addIssue("AMENDMENT_EVIDENCE_ID_AMBIGUOUS", `evidence-duplicate:${id}`, "证据/反证 ID 重复，不能唯一挂接修改特征。", [id]);
      }
      const changedOriginal = /* @__PURE__ */ new Set();
      const changedCandidate = /* @__PURE__ */ new Set();
      const featureChanges = (version.featureChanges ?? []).map((change) => {
        const originalFeature = change.originalElementId ? originalByElement.get(change.originalElementId) : void 0;
        const candidateFeature = change.candidateElementId ? candidateByElement.get(change.candidateElementId) : void 0;
        if (change.originalElementId && !originalFeature) {
          addIssue(
            "AMENDMENT_ORIGINAL_FEATURE_NOT_FOUND",
            `change:${change.id}:original-feature`,
            "修改记录引用的原特征不在独立重建的原权项集中。",
            [change.id, change.originalElementId]
          );
        }
        if (change.candidateElementId && !candidateFeature) {
          addIssue(
            "AMENDMENT_CANDIDATE_FEATURE_NOT_FOUND",
            `change:${change.id}:candidate-feature`,
            "修改记录引用的候选特征不在该版本独立重建的完整权项集中。",
            [change.id, change.candidateElementId]
          );
        }
        const shapeValid = change.change === "added" && !change.originalElementId && Boolean(change.candidateElementId) || change.change === "deleted" && Boolean(change.originalElementId) && !change.candidateElementId || change.change === "modified" && Boolean(change.originalElementId) && Boolean(change.candidateElementId);
        if (!shapeValid) {
          addIssue(
            "AMENDMENT_FEATURE_CHANGE_SHAPE_INVALID",
            `change:${change.id}:shape`,
            "增/删/改必须分别只提供候选特征、只提供原特征、同时提供原与候选特征。",
            [change.id]
          );
        }
        if (originalFeature && originalFeature.claimId !== change.claimId || candidateFeature && candidateFeature.claimId !== change.claimId) {
          addIssue(
            "AMENDMENT_FEATURE_CHANGE_CLAIM_MISMATCH",
            `change:${change.id}:claim`,
            "特征修改的 claimId 与原/候选特征所属权项不一致。",
            [change.id, change.claimId]
          );
        }
        if (change.originalElementId) {
          if (changedOriginal.has(change.originalElementId)) {
            addIssue(
              "AMENDMENT_ORIGINAL_FEATURE_RECLASSIFIED",
              `change:${change.id}:original-duplicate`,
              "同一原特征被多条增删改记录重复归类。",
              [change.id, change.originalElementId]
            );
          }
          changedOriginal.add(change.originalElementId);
        }
        if (change.candidateElementId) {
          if (changedCandidate.has(change.candidateElementId)) {
            addIssue(
              "AMENDMENT_CANDIDATE_FEATURE_RECLASSIFIED",
              `change:${change.id}:candidate-duplicate`,
              "同一候选特征被多条增删改记录重复归类。",
              [change.id, change.candidateElementId]
            );
          }
          changedCandidate.add(change.candidateElementId);
        }
        const linkedEvidence = (change.evidenceIds ?? []).map((id) => evidenceById.get(id));
        const linkedCounterEvidence = (change.counterEvidenceIds ?? []).map((id) => evidenceById.get(id));
        linkedEvidence.forEach((item, index) => {
          if (!item || item.side !== "evidence") {
            addIssue(
              "AMENDMENT_CHANGE_EVIDENCE_NOT_FOUND",
              `change:${change.id}:evidence:${change.evidenceIds[index]}`,
              "修改特征的证据 ID 不存在或证据/反证方向不匹配。",
              [change.id, change.evidenceIds[index]]
            );
          }
        });
        linkedCounterEvidence.forEach((item, index) => {
          if (!item || item.side !== "counter-evidence") {
            addIssue(
              "AMENDMENT_CHANGE_COUNTER_EVIDENCE_NOT_FOUND",
              `change:${change.id}:counter:${change.counterEvidenceIds[index]}`,
              "修改特征的反证 ID 不存在或证据/反证方向不匹配。",
              [change.id, change.counterEvidenceIds[index]]
            );
          }
        });
        if (!(change.evidenceIds?.length || change.counterEvidenceIds?.length)) {
          addIssue(
            "AMENDMENT_CHANGE_EVIDENCE_REQUIRED",
            `change:${change.id}:evidence-empty`,
            "每项特征增删改必须至少关联一项证据或反证，以保留双方材料对照入口。",
            [change.id]
          );
        }
        let basis;
        let basisCoverage = change.change === "added" || change.change === "modified" ? "missing" : "not-required";
        if (change.basis) {
          const resolvedSources2 = options.resolveSources(change.basis.sourceRefs ?? [], `${version.id}:${change.id}:basis`);
          basis = {
            ...change.basis,
            sourceRefs: [...change.basis.sourceRefs ?? []],
            resolvedSources: resolvedSources2
          };
          const requestedLocators = unique((change.basis.sourceRefs ?? []).map(locatorKey));
          const resolvedLocators = unique(resolvedSources2.map((source) => `${source.sourceId}\0${source.locator}`));
          const confirmationValid = isEffectiveConfirmation(change.basis.confirmation, options.contentRevision) && Boolean(change.basis.confirmation.reviewer?.trim());
          const sourcesValid = requestedLocators.length > 0 && requestedLocators.length === resolvedLocators.length && requestedLocators.every((key) => resolvedLocators.includes(key));
          if (change.change === "added" || change.change === "modified" || change.basis) {
            if (!confirmationValid) {
              addIssue(
                "AMENDMENT_BASIS_CONFIRMATION_REQUIRED",
                `change:${change.id}:basis-confirmation`,
                "新增/修改特征依据必须由明确 reviewer 对当前内容修订确认；旧复核不得沿用。",
                [change.id]
              );
            }
            if (!sourcesValid) {
              addIssue(
                "AMENDMENT_BASIS_SOURCE_REQUIRED",
                `change:${change.id}:basis-source`,
                "新增/修改特征必须具有完整、可解析的人工依据 sourceId + locator + 冻结 SHA-256。",
                [change.id]
              );
            }
          }
          if ((change.change === "added" || change.change === "modified") && confirmationValid && sourcesValid) basisCoverage = "covered";
        }
        if ((change.change === "added" || change.change === "modified") && !change.basis) {
          addIssue(
            "AMENDMENT_BASIS_REQUIRED",
            `change:${change.id}:basis-empty`,
            "新增/修改特征缺少人工依据定位；不得从原权项或模型文本自动推定依据。",
            [change.id]
          );
        }
        return {
          id: change.id,
          claimId: change.claimId,
          change: change.change,
          ...change.originalElementId !== void 0 ? { originalElementId: change.originalElementId } : {},
          ...change.candidateElementId !== void 0 ? { candidateElementId: change.candidateElementId } : {},
          ...change.note !== void 0 ? { note: change.note } : {},
          evidenceIds: [...change.evidenceIds ?? []],
          counterEvidenceIds: [...change.counterEvidenceIds ?? []],
          ...originalFeature ? { originalFeature } : {},
          ...candidateFeature ? { candidateFeature } : {},
          ...basis ? { basis } : {},
          basisCoverage,
          evidence: linkedEvidence.filter((item) => item?.side === "evidence"),
          counterEvidence: linkedCounterEvidence.filter((item) => item?.side === "counter-evidence")
        };
      });
      const unchangedOriginal = /* @__PURE__ */ new Set();
      const unchangedCandidate = /* @__PURE__ */ new Set();
      for (const original of originalFeatures) {
        const candidate = candidateByElement.get(original.elementId);
        if (!candidate || candidate.text !== original.text) continue;
        unchangedOriginal.add(original.elementId);
        unchangedCandidate.add(candidate.elementId);
        if (changedOriginal.has(original.elementId) || changedCandidate.has(candidate.elementId)) {
          addIssue(
            "AMENDMENT_UNCHANGED_FEATURE_RECLASSIFIED",
            `feature-unchanged:${original.elementId}`,
            "相同位置且原文一致的特征被显式列为增删改；归类冲突，未自动任选。",
            [original.elementId]
          );
        }
      }
      for (const original of originalFeatures) {
        if (!unchangedOriginal.has(original.elementId) && !changedOriginal.has(original.elementId)) {
          addIssue(
            "AMENDMENT_ORIGINAL_FEATURE_CLASSIFICATION_REQUIRED",
            `feature-coverage:original:${original.elementId}`,
            "原权项特征既非逐字未变，也无删除/修改归类；完整特征对照失败关闭。",
            [original.claimId, original.elementId]
          );
        }
      }
      for (const candidate of candidateFeatures) {
        if (!unchangedCandidate.has(candidate.elementId) && !changedCandidate.has(candidate.elementId)) {
          addIssue(
            "AMENDMENT_CANDIDATE_FEATURE_CLASSIFICATION_REQUIRED",
            `feature-coverage:candidate:${candidate.elementId}`,
            "候选权项特征既非逐字未变，也无新增/修改归类；完整特征对照失败关闭。",
            [candidate.claimId, candidate.elementId]
          );
        }
      }
      const claimClassifications = [];
      const classificationByKey = /* @__PURE__ */ new Map();
      const candidateClaimIds = new Set(candidateClaims.map((claim) => claim.id));
      const originalClaimIds = new Set(originalClaims.map((claim) => claim.id));
      const classify = (claimSet, claim) => {
        const counterpartExists = claimSet === "original" ? candidateClaimIds.has(claim.id) : originalClaimIds.has(claim.id);
        const counterpart = claimSet === "original" ? candidateClaims.find((candidate) => candidate.id === claim.id) : originalClaims.find((candidate) => candidate.id === claim.id);
        const status = !counterpartExists ? claimSet === "original" ? "deleted" : "added" : counterpart && claimContent(counterpart) !== claimContent(claim) ? "modified" : "unchanged";
        const classification = {
          claimSet,
          claimId: claim.id,
          claimNumber: claim.claimNumber,
          ...counterpartExists ? { counterpartClaimId: claim.id } : {},
          status,
          featureChangeIds: featureChanges.filter((change) => change.claimId === claim.id).map((change) => change.id)
        };
        claimClassifications.push(classification);
        classificationByKey.set(`${claimSet}\0${claim.id}`, classification);
      };
      for (const claim of originalClaims) classify("original", claim);
      for (const claim of candidateClaims) classify("candidate", claim);
      const opinionById = new Map(options.responseOpinions.map((opinion) => [opinion.id, opinion]));
      for (const id of duplicates(options.responseOpinions.map((opinion) => opinion.id))) {
        addIssue("AMENDMENT_OPINION_ID_AMBIGUOUS", `opinion-duplicate:${id}`, "答复意见 ID 重复，无法完整归类。", [id]);
      }
      const classificationsByOpinion = /* @__PURE__ */ new Map();
      const classificationKeys = /* @__PURE__ */ new Set();
      const suppliedOpinionIds = /* @__PURE__ */ new Set();
      for (const classification of version.opinionClassifications ?? []) {
        const opinion = opinionById.get(classification.opinionId);
        const claimSetClaims = classification.claimSet === "original" ? originalClaims : candidateClaims;
        const claim = claimSetClaims.find((candidate) => candidate.id === classification.claimId);
        if (!opinion) {
          addIssue(
            "AMENDMENT_OPINION_NOT_FOUND",
            `opinion:${classification.opinionId}:${classification.claimSet}:${classification.claimId}`,
            "版本意见分类引用了不存在的答复意见；该记录不能成为孤儿意见。",
            [classification.opinionId]
          );
          continue;
        }
        suppliedOpinionIds.add(classification.opinionId);
        const key = `${classification.opinionId}\0${classification.claimSet}\0${classification.claimId}`;
        if (classificationKeys.has(key)) {
          addIssue(
            "AMENDMENT_OPINION_CLASSIFICATION_DUPLICATE",
            `opinion-duplicate:${key}`,
            "同一意见对同一原/候选权项存在重复分类。",
            [classification.opinionId, classification.claimId]
          );
        }
        classificationKeys.add(key);
        if (!claim || !["original", "candidate"].includes(classification.claimSet)) {
          addIssue(
            "AMENDMENT_OPINION_CLAIM_NOT_FOUND",
            `opinion-claim:${key}`,
            "意见分类引用的原/候选权项不存在或权项集方向无效。",
            [classification.opinionId, classification.claimId]
          );
        }
        if (!DISPOSITIONS.includes(classification.disposition) || !classification.rationale?.trim()) {
          addIssue(
            "AMENDMENT_OPINION_DISPOSITION_REQUIRED",
            `opinion-disposition:${key}`,
            "每项意见—权项分类必须明确 retained/revise-required/withdrawn/not-applicable 并附人工理由。",
            [classification.opinionId, classification.claimId]
          );
        }
        const graph = classification.claimSet === "original" ? originalDag : candidateDag;
        const graphNode = graph.nodes.find((node) => node.claimId === classification.claimId);
        const relatedClaimIds = /* @__PURE__ */ new Set([classification.claimId, ...graphNode?.resolvedDependencyClaimIds ?? []]);
        const relatedChanges = classification.disposition === "not-applicable" ? [] : featureChanges.filter((change) => relatedClaimIds.has(change.claimId));
        const result = {
          ...classification,
          id: `${version.id}:${classification.opinionId}:${classification.claimSet}:${classification.claimId}`,
          ...claim ? { claimNumber: claim.claimNumber } : {},
          ...classificationByKey.has(`${classification.claimSet}\0${classification.claimId}`) ? { claimStatus: classificationByKey.get(`${classification.claimSet}\0${classification.claimId}`).status } : {},
          featureChangeIds: relatedChanges.map((change) => change.id),
          evidenceIds: unique(relatedChanges.flatMap((change) => change.evidenceIds)),
          counterEvidenceIds: unique(relatedChanges.flatMap((change) => change.counterEvidenceIds))
        };
        classificationsByOpinion.set(classification.opinionId, [...classificationsByOpinion.get(classification.opinionId) ?? [], result]);
      }
      for (const opinion of options.responseOpinions) {
        if (!suppliedOpinionIds.has(opinion.id)) {
          addIssue(
            "AMENDMENT_ORPHAN_RESPONSE_OPINION",
            `opinion-orphan:${opinion.id}`,
            "答复意见未归入任何原/候选权项，禁止作为无归属意见进入采用版本。",
            [opinion.id]
          );
        }
        for (const claimSet of ["original", "candidate"]) {
          const claims = claimSet === "original" ? originalClaims : candidateClaims;
          const missing = claims.filter((claim) => !classificationKeys.has(`${opinion.id}\0${claimSet}\0${claim.id}`));
          if (missing.length) {
            addIssue(
              "AMENDMENT_OPINION_CLASSIFICATION_INCOMPLETE",
              `opinion-incomplete:${opinion.id}:${claimSet}`,
              "每项答复意见必须对原权项集和该候选权项集中的每一项权项逐一分类；当前存在未归类项。",
              [opinion.id, ...missing.map((claim) => claim.id)]
            );
          }
        }
      }
      const responseImpacts = options.responseOpinions.map((opinion) => {
        const classifications = classificationsByOpinion.get(opinion.id) ?? [];
        const counts = dispositionCounts();
        for (const classification of classifications) {
          if (DISPOSITIONS.includes(classification.disposition)) counts[classification.disposition] += 1;
        }
        return {
          versionId: version.id,
          opinionId: opinion.id,
          recalculationRevision: options.contentRevision,
          classifications,
          featureChangeIds: unique(classifications.flatMap((classification) => classification.featureChangeIds)),
          evidenceIds: unique(classifications.flatMap((classification) => classification.evidenceIds)),
          counterEvidenceIds: unique(classifications.flatMap((classification) => classification.counterEvidenceIds)),
          dispositionCounts: counts
        };
      });
      const requiredChangeIds = featureChanges.filter((change) => change.basisCoverage !== "not-required").map((change) => change.id);
      const coveredChangeIds = featureChanges.filter((change) => change.basisCoverage === "covered").map((change) => change.id);
      const missingChangeIds = featureChanges.filter((change) => change.basisCoverage === "missing").map((change) => change.id);
      const resolvedSources = uniqueSources([
        ...resolvedClaimSources,
        ...featureChanges.flatMap((change) => change.basis?.resolvedSources ?? [])
      ]);
      const valid = !issues.slice(issueStart).some((issue4) => issue4.severity === "error");
      versions.push({
        id: version.id,
        title: version.title,
        revision: options.contentRevision,
        claims: candidateClaims,
        originalDag,
        candidateDag,
        originalFeatures,
        candidateFeatures,
        featureChanges,
        claimClassifications,
        responseImpacts,
        basisCoverage: { requiredChangeIds, coveredChangeIds, missingChangeIds },
        resolvedSources,
        valid
      });
    }
    return { versions, issues };
  }

  // src/engine/patentProcedure.ts
  var SHA2562 = /^[a-f0-9]{64}$/i;
  function unique2(values) {
    return [...new Set(values)];
  }
  function rawIssue(target, id, code, severity, message, relatedIds = [], resolution = severity === "error" ? "revise" : "acknowledge", sourceIds2 = []) {
    if (target.some((issue4) => issue4.id === id)) return;
    target.push({
      id,
      code,
      severity,
      message,
      resolution,
      ...relatedIds.length ? { relatedIds: [...relatedIds] } : {},
      ...sourceIds2.length ? { sourceIds: [...sourceIds2] } : {}
    });
  }
  function sourceRegistry(input) {
    const registry = /* @__PURE__ */ new Map();
    for (const source of [...input.claims.map((claim) => claim.source), ...input.materials.map((material) => material.source)]) {
      const entries = registry.get(source.id) ?? [];
      if (!entries.some((candidate) => candidate === source)) entries.push(source);
      registry.set(source.id, entries);
    }
    return registry;
  }
  function identityFromSource(source, locator) {
    if (!SHA2562.test(source.sha256 ?? "")) return void 0;
    const actualLocator = locator?.locator ?? source.locator ?? "";
    if (!actualLocator.trim()) return void 0;
    return {
      sourceId: source.id,
      locator: actualLocator,
      ...locator?.excerpt !== void 0 || source.excerpt !== void 0 ? { excerpt: locator?.excerpt ?? source.excerpt } : {},
      sha256: source.sha256.toLowerCase(),
      source: {
        ...source,
        locator: actualLocator,
        ...locator?.excerpt !== void 0 ? { excerpt: locator.excerpt } : {},
        sha256: source.sha256.toLowerCase()
      }
    };
  }
  function resolveSources(refs, ownerId, registry, rawIssues) {
    const output = [];
    for (const [index, ref] of (refs ?? []).entries()) {
      const sourceId = typeof ref?.sourceId === "string" ? ref.sourceId.trim() : "";
      const locator = typeof ref?.locator === "string" ? ref.locator.trim() : "";
      if (!sourceId || !locator) {
        rawIssue(
          rawIssues,
          `procedure:${ownerId}:source-ref:${index}`,
          "SOURCE_ID_AND_LOCATOR_REQUIRED",
          "error",
          "证据/意见来源必须同时包含 sourceId 和可人工核对的 locator。",
          [ownerId],
          "revise"
        );
        continue;
      }
      const candidates = registry.get(sourceId) ?? [];
      if (!candidates.length) {
        rawIssue(
          rawIssues,
          `procedure:${ownerId}:source-not-frozen:${sourceId}:${index}`,
          "SOURCE_NOT_FROZEN",
          "error",
          "sourceId 未绑定本核查中由宿主冻结的权利要求或对照材料来源。",
          [ownerId, sourceId],
          "revise",
          [sourceId]
        );
        continue;
      }
      const hashes = unique2(candidates.map((source) => source.sha256?.toLowerCase() ?? ""));
      if (hashes.length !== 1 || !SHA2562.test(hashes[0])) {
        rawIssue(
          rawIssues,
          `procedure:${ownerId}:source-hash:${sourceId}:${index}`,
          "FROZEN_SOURCE_SHA256_REQUIRED",
          "error",
          "来源必须解析到唯一、真实冻结的 SHA-256；不接受计划值、空值或冲突哈希。",
          [ownerId, sourceId],
          "revise",
          [sourceId]
        );
        continue;
      }
      const identity = identityFromSource(candidates[0], ref);
      if (!identity) {
        rawIssue(
          rawIssues,
          `procedure:${ownerId}:source-identity:${sourceId}:${index}`,
          "SOURCE_IDENTITY_REQUIRED",
          "error",
          "无法形成 sourceId + locator + 冻结 SHA-256 的完整来源身份。",
          [ownerId, sourceId],
          "revise",
          [sourceId]
        );
        continue;
      }
      if (!output.some((candidate) => candidate.sourceId === identity.sourceId && candidate.locator === identity.locator && candidate.sha256 === identity.sha256)) output.push(identity);
    }
    return output;
  }
  function sourcesFullyResolved(refs, resolved) {
    return Boolean(refs?.length) && refs.every((ref) => {
      const sourceId = typeof ref?.sourceId === "string" ? ref.sourceId.trim() : "";
      const locator = typeof ref?.locator === "string" ? ref.locator.trim() : "";
      return Boolean(sourceId && locator) && resolved.some((identity) => identity.sourceId === sourceId && identity.locator.trim() === locator && SHA2562.test(identity.sha256));
    });
  }
  function restorationGrantedQaId(deadlineId) {
    return `procedure:${deadlineId}:restoration-granted`;
  }
  function definitelyInverted(earlier, later) {
    return earlier.start !== void 0 && later.end !== void 0 && earlier.start > later.end;
  }
  function restorationGrantEvidenceComplete(deadline) {
    const restoration = deadline.restoration;
    if (deadline.status !== "missed" || restoration?.outcome !== "granted" || !deadline.resolvedDueAt.orderable || !sourcesFullyResolved(deadline.sourceRefs, deadline.resolvedSources) || !sourcesFullyResolved(restoration.sourceRefs, restoration.resolvedSources) || !restoration.resolvedRequestedAt.orderable || !restoration.resolvedOutcomeAt.orderable) return false;
    const requestedAt = ipEvidenceDateBounds(restoration.requestedAt);
    const requestDueAt = ipEvidenceDateBounds(restoration.requestDueAt);
    const outcomeAt = ipEvidenceDateBounds(restoration.outcomeAt);
    if (restoration.requestDueAt !== void 0 && !requestDueAt.resolved.orderable) return false;
    return !definitelyInverted(requestedAt, requestDueAt) && !definitelyInverted(requestedAt, outcomeAt);
  }
  function mergeCombination(combination, input, rawIssues) {
    const features2 = [];
    const missingClaimIds = [];
    const cyclicClaimIds = [];
    const visited = /* @__PURE__ */ new Set();
    const visiting = /* @__PURE__ */ new Set();
    const claimById = new Map(input.claims.map((claim) => [claim.id, claim]));
    const visit = (claimId, path) => {
      if (visited.has(claimId)) return;
      const claim = claimById.get(claimId);
      if (!claim || claim.patentId !== input.patentId) {
        if (!missingClaimIds.includes(claimId)) missingClaimIds.push(claimId);
        return;
      }
      if (visiting.has(claimId)) {
        if (!cyclicClaimIds.includes(claimId)) cyclicClaimIds.push(claimId);
        return;
      }
      visiting.add(claimId);
      for (const number of claim.references ?? []) {
        const targets = input.claims.filter((candidate) => candidate.patentId === claim.patentId && candidate.claimNumber === number);
        if (!targets.length) {
          rawIssue(
            rawIssues,
            `procedure:${combination.id}:${claim.id}:missing-reference:${number}`,
            "CITED_CLAIM_REFERENCE_NOT_FOUND",
            "error",
            "引用权利要求编号无法在同一专利内解析，未补齐或猜测其技术特征。",
            [combination.id, claim.id, number],
            "revise"
          );
        }
        for (const target of targets) visit(target.id, [...path, claim.id]);
      }
      visiting.delete(claimId);
      visited.add(claimId);
      for (const element of segmentPatentClaim(claim).candidates) {
        features2.push({
          id: `${combination.id}:${element.id}`,
          sourceElementId: element.id,
          claimId: claim.id,
          claimNumber: claim.claimNumber,
          text: element.text,
          start: element.start,
          end: element.end,
          dependencyPath: [...path, claim.id],
          source: claim.source
        });
      }
    };
    for (const claimId of combination.citedClaimIds ?? []) visit(claimId, []);
    if (!combination.citedClaimIds?.length) {
      rawIssue(
        rawIssues,
        `procedure:${combination.id}:claims-empty`,
        "CITED_CLAIMS_REQUIRED",
        "error",
        "特征组合必须显式列出一项或多项引用权利要求。",
        [combination.id],
        "revise"
      );
    }
    for (const claimId of missingClaimIds) {
      rawIssue(
        rawIssues,
        `procedure:${combination.id}:missing-claim:${claimId}`,
        "CITED_CLAIM_NOT_FOUND",
        "error",
        "组合引用的权利要求 ID 不存在或不属于当前专利。",
        [combination.id, claimId],
        "revise"
      );
    }
    for (const claimId of cyclicClaimIds) {
      rawIssue(
        rawIssues,
        `procedure:${combination.id}:cycle:${claimId}`,
        "CITED_CLAIM_CYCLE",
        "error",
        "权利要求引用存在循环；已保留可确定分段但不推断循环内容。",
        [combination.id, claimId],
        "revise"
      );
    }
    return { ...combination, citedClaimIds: [...combination.citedClaimIds ?? []], features: features2, missingClaimIds, cyclicClaimIds };
  }
  function dateRelation(evidence, reference, evidenceKind, referenceKind) {
    if (evidence.start === void 0 || evidence.end === void 0 || reference.start === void 0 || reference.end === void 0) return "unknown";
    if (evidence.end < reference.start) return "before";
    if (evidence.start > reference.end) return "after";
    if (evidence.start === reference.start && evidence.end === reference.end && evidenceKind === "day" && referenceKind === "day") return "same-day";
    return "overlapping";
  }
  function currentDecision(history, targetType, targetId, revision, fingerprint) {
    const matches = history.filter((decision3) => decision3.targetType === targetType && decision3.targetId === targetId && decision3.revision === revision && decision3.fingerprint === fingerprint);
    if (matches.length > 1) throw new Error(`当前 fingerprint 存在重复复核决定：${targetId}`);
    const decision2 = matches[0];
    if (!decision2) return void 0;
    if (!decision2.reviewer?.trim() || !decision2.reason?.trim() || !Number.isSafeInteger(decision2.lineageRevision)) {
      throw new Error(`复核历史缺少 reviewer/reason/lineageRevision：${targetId}`);
    }
    return decision2;
  }
  function qaStatus(decision2) {
    if (decision2?.decision === "acknowledge") return "acknowledged";
    if (decision2?.decision === "reject") return "rejected";
    if (decision2?.decision === "revise-required") return "revise-required";
    return "pending";
  }
  function adoptionStatus(decision2) {
    if (decision2?.decision === "adopt") return "adopted";
    if (decision2?.decision === "not-adopt") return "not-adopted";
    return "pending";
  }
  function subjectSources(combinations, combination) {
    return combination.features.map((feature) => identityFromSource(feature.source, {
      sourceId: feature.source.id,
      locator: feature.source.locator ?? `权利要求${feature.claimNumber} / ${feature.sourceElementId}`,
      excerpt: feature.text
    })).filter((source) => source !== void 0).filter((source, index, all) => all.findIndex((candidate) => candidate.sourceId === source.sourceId && candidate.locator === source.locator && candidate.sha256 === source.sha256) === index);
  }
  function summarize(revision, sourceFingerprint, qaIssues, reviewItems, evidence, opinions, chart, amendmentVersions, responseFingerprint, currentResponseDelivery, proceduralDeadlines) {
    const pendingIssueCount = qaIssues.filter((issue4) => issue4.status === "pending").length;
    const rejectedIssueCount = qaIssues.filter((issue4) => issue4.status === "rejected").length;
    const reviseRequiredIssueCount = qaIssues.filter((issue4) => issue4.status === "revise-required").length;
    const pendingAdoptionCount = reviewItems.filter((item) => item.status === "pending").length;
    const blockers = [];
    if (pendingIssueCount) blockers.push("QA_PENDING");
    if (rejectedIssueCount) blockers.push("QA_REJECTED");
    if (reviseRequiredIssueCount) blockers.push("QA_REVISE_REQUIRED");
    if (pendingAdoptionCount) blockers.push("HUMAN_ADOPTION_PENDING");
    if (chart.rows.some((row) => row.review.status === "pending")) blockers.push("CLAIM_ROW_REVIEW_PENDING");
    if (chart.rows.some((row) => row.review.status === "rejected")) blockers.push("CLAIM_ROW_REVIEW_REJECTED");
    for (const item of evidence.filter((candidate) => candidate.decisive)) {
      const review = reviewItems.find((candidate) => candidate.id === `evidence:${item.id}`);
      if (item.availability.status !== "available") blockers.push(`DECISIVE_EVIDENCE_UNAVAILABLE:${item.id}`);
      if (!review || review.status === "pending") blockers.push(`DECISIVE_EVIDENCE_UNREVIEWED:${item.id}`);
      if (review?.status === "not-adopted") blockers.push(`DECISIVE_EVIDENCE_NOT_ADOPTED:${item.id}`);
      if (!item.resolvedPublicationDate.orderable || item.relationToReferenceDate === "unknown") {
        blockers.push(`DECISIVE_EVIDENCE_DATE_UNKNOWN:${item.id}`);
      }
    }
    if (!opinions.length || !opinions.some((opinion) => reviewItems.find((item) => item.id === `response-opinion:${opinion.id}`)?.status === "adopted")) {
      blockers.push("ADOPTED_RESPONSE_OPINION_REQUIRED");
    }
    const adoptedVersionIds = unique2(reviewItems.filter((item) => item.subjectType === "amendment-version" && item.status === "adopted").map((item) => item.subjectId));
    if (amendmentVersions.length) {
      if (!adoptedVersionIds.length) blockers.push("ADOPTED_AMENDMENT_VERSION_REQUIRED");
      if (adoptedVersionIds.length > 1) blockers.push("MULTIPLE_ADOPTED_AMENDMENT_VERSIONS");
      for (const version of amendmentVersions.filter((candidate) => !candidate.valid)) {
        blockers.push(`AMENDMENT_VERSION_INVALID:${version.id}`);
      }
    }
    const unclosedResponseDeadlineIds = currentResponseDelivery.status === "matched" ? proceduralDeadlines.filter((deadline) => deadline.responseClosureStatus === "open").map((deadline) => deadline.id) : [];
    for (const deadlineId of unclosedResponseDeadlineIds) blockers.push(`RESPONSE_DEADLINE_UNCLOSED:${deadlineId}`);
    for (const deadline of proceduralDeadlines) {
      if (deadline.status !== "missed") continue;
      const grantReview = qaIssues.find((issue4) => issue4.id === restorationGrantedQaId(deadline.id));
      if (!restorationGrantEvidenceComplete(deadline) || grantReview?.status !== "acknowledged") {
        blockers.push(`RESTORATION_NOT_GRANTED:${deadline.id}`);
      }
    }
    return {
      revision,
      sourceFingerprint,
      pendingIssueCount,
      acknowledgedIssueCount: qaIssues.filter((issue4) => issue4.status === "acknowledged").length,
      rejectedIssueCount,
      reviseRequiredIssueCount,
      pendingAdoptionCount,
      adoptedCount: reviewItems.filter((item) => item.status === "adopted").length,
      notAdoptedCount: reviewItems.filter((item) => item.status === "not-adopted").length,
      amendmentVersionCount: amendmentVersions.length,
      ...amendmentVersions.length && adoptedVersionIds.length === 1 ? { adoptedAmendmentVersionId: adoptedVersionIds[0] } : {},
      responseFingerprint,
      responseDeliveryStatus: currentResponseDelivery.status,
      ...currentResponseDelivery.receiptId ? { responseDeliveryReceiptId: currentResponseDelivery.receiptId } : {},
      unclosedResponseDeadlineIds,
      readyForFinalDelivery: blockers.length === 0,
      finalDeliveryBlockers: unique2(blockers)
    };
  }
  function buildPatentProcedure(input, chart, contentRevision, decisionHistory = [], responseDeliveries = [], subsequentNoticeRecords = []) {
    const procedure = input.procedure;
    const rawIssues = [];
    const registry = sourceRegistry(input);
    const sourceFingerprint = fingerprintSourceInput(input);
    for (const issue4 of chart.issues) {
      rawIssues.push({ ...issue4, resolution: issue4.severity === "error" ? "revise" : "acknowledge" });
    }
    for (const row of chart.rows.filter((candidate) => candidate.status === "unlocated")) {
      rawIssue(
        rawIssues,
        `unlocated:${row.id}`,
        "ELEMENT_UNLOCATED",
        "info",
        "该候选要素未在此材料中定位；未定位不等于未具备该特征。",
        [row.element.id, row.materialId],
        "acknowledge"
      );
    }
    const combinationIds = /* @__PURE__ */ new Set();
    for (const combination of procedure.claimCombinations ?? []) {
      if (combinationIds.has(combination.id)) {
        rawIssue(
          rawIssues,
          `procedure:combination:duplicate:${combination.id}`,
          "DUPLICATE_CLAIM_COMBINATION_ID",
          "error",
          "权利要求特征组合 ID 重复；未自动合并同 ID 记录。",
          [combination.id],
          "revise"
        );
      }
      combinationIds.add(combination.id);
    }
    const claimCombinations = (procedure.claimCombinations ?? []).map((combination) => mergeCombination(combination, input, rawIssues));
    const combinationById = new Map(claimCombinations.map((combination) => [combination.id, combination]));
    const allFeatureIds = new Set(claimCombinations.flatMap((combination) => combination.features.flatMap((feature) => [feature.id, feature.sourceElementId])));
    const claimConstructions = (procedure.claimConstructions ?? []).map((construction) => {
      const interpretations = (construction.interpretations ?? []).map((interpretation) => ({
        ...interpretation,
        sourceRefs: [...interpretation.sourceRefs ?? []],
        resolvedSources: resolveSources(interpretation.sourceRefs, `${construction.id}:${interpretation.side}`, registry, rawIssues)
      }));
      const competing = new Set(interpretations.map((interpretation) => interpretation.side)).size >= 2;
      if (!competing) {
        rawIssue(
          rawIssues,
          `procedure:${construction.id}:competing`,
          "COMPETING_INTERPRETATIONS_REQUIRED",
          "error",
          "权利要求解释必须并列保留至少两方来源解释；不得只留单方口径。",
          [construction.id],
          "revise"
        );
      }
      for (const featureId of construction.featureIds ?? []) {
        if (!allFeatureIds.has(featureId)) {
          rawIssue(
            rawIssues,
            `procedure:${construction.id}:feature:${featureId}`,
            "CONSTRUCTION_FEATURE_NOT_FOUND",
            "error",
            "权利要求解释关联的技术特征不在任何显式组合中。",
            [construction.id, featureId],
            "revise"
          );
        }
      }
      if (!interpretations.length || interpretations.some((interpretation) => !interpretation.text?.trim() || !interpretation.sourceRefs?.length)) {
        rawIssue(
          rawIssues,
          `procedure:${construction.id}:interpretation-content`,
          "INTERPRETATION_SOURCE_REQUIRED",
          "error",
          "每一方解释均需保留原文意见及至少一项 sourceRef/locator。",
          [construction.id],
          "revise"
        );
      }
      return { ...construction, featureIds: [...construction.featureIds ?? []], interpretations, competing };
    });
    const constructionIds = new Set(claimConstructions.map((construction) => construction.id));
    const reference = ipEvidenceDateBounds(procedure.referenceDate);
    const evidence = (procedure.evidence ?? []).map((item) => {
      const publication = ipEvidenceDateBounds(item.publicationDate);
      const relationToReferenceDate = dateRelation(publication, reference, publication.resolved.date.kind, reference.resolved.date.kind);
      const resolvedSources = resolveSources(item.sourceRefs, item.id, registry, rawIssues);
      if (!item.sourceRefs?.length) {
        rawIssue(
          rawIssues,
          `procedure:${item.id}:sources-empty`,
          "EVIDENCE_SOURCE_REQUIRED",
          "error",
          "证据及反证均必须保留 sourceRefs/locators；无来源内容不得作为可追溯证据。",
          [item.id],
          "revise"
        );
      }
      if (item.availability?.status !== "available") {
        rawIssue(
          rawIssues,
          `procedure:${item.id}:availability`,
          "EVIDENCE_NOT_AVAILABLE",
          item.decisive ? "error" : "warning",
          `证据可获得性为 ${item.availability?.status ?? "unknown"}；原因：${item.availability?.reason || "未说明"}。`,
          [item.id],
          item.decisive ? "revise" : "acknowledge"
        );
      }
      if (!publication.resolved.orderable) {
        rawIssue(
          rawIssues,
          `procedure:${item.id}:publication-unknown`,
          "PUBLICATION_DATE_UNKNOWN",
          item.decisive ? "error" : "warning",
          "公开日期缺失、无效或精度/时区不足；unknown/pending 不得被自动补齐。",
          [item.id],
          item.decisive ? "revise" : "acknowledge"
        );
      } else if (relationToReferenceDate === "after") {
        rawIssue(
          rawIssues,
          `procedure:${item.id}:publication-after`,
          "PUBLICATION_AFTER_REFERENCE_DATE",
          "info",
          "公开日期晚于显式参考日期边界；仅记录日期关系，不形成任何法律结论。",
          [item.id],
          "acknowledge"
        );
      } else if (relationToReferenceDate === "overlapping") {
        rawIssue(
          rawIssues,
          `procedure:${item.id}:publication-overlap`,
          "PUBLICATION_DATE_OVERLAPS_REFERENCE",
          "info",
          "公开日期精度范围与参考日期边界重叠，不能据此自动认定先后。",
          [item.id],
          "acknowledge"
        );
      }
      return {
        ...item,
        sourceRefs: [...item.sourceRefs ?? []],
        resolvedSources,
        resolvedPublicationDate: publication.resolved,
        relationToReferenceDate
      };
    });
    const evidenceById = new Map(evidence.map((item) => [item.id, item]));
    const issues = (procedure.issues ?? []).map((issue4) => {
      const combination = combinationById.get(issue4.combinationId);
      if (!combination) {
        rawIssue(
          rawIssues,
          `procedure:${issue4.id}:combination`,
          "ISSUE_CLAIM_COMBINATION_NOT_FOUND",
          "error",
          "争点必须关联一项明确的引用权利要求特征组合。",
          [issue4.id, issue4.combinationId],
          "revise"
        );
      }
      for (const constructionId of issue4.constructionIds ?? []) {
        if (!constructionIds.has(constructionId)) {
          rawIssue(
            rawIssues,
            `procedure:${issue4.id}:construction:${constructionId}`,
            "ISSUE_CONSTRUCTION_NOT_FOUND",
            "error",
            "争点关联的权利要求解释不存在。",
            [issue4.id, constructionId],
            "revise"
          );
        }
      }
      const featureMappings = (issue4.featureMappings ?? []).map((mapping) => {
        const feature = combination?.features.find((candidate) => candidate.id === mapping.featureId || candidate.sourceElementId === mapping.featureId);
        if (!feature) {
          rawIssue(
            rawIssues,
            `procedure:${issue4.id}:${mapping.id}:feature`,
            "MAPPED_FEATURE_NOT_FOUND",
            "error",
            "逐项内容映射未能绑定该争点组合中的技术特征。",
            [issue4.id, mapping.id, mapping.featureId],
            "revise"
          );
        }
        if (!(mapping.evidenceIds?.length || mapping.counterEvidenceIds?.length)) {
          rawIssue(
            rawIssues,
            `procedure:${issue4.id}:${mapping.id}:evidence`,
            "MAPPING_EVIDENCE_REQUIRED",
            "error",
            "每个特征/内容映射必须至少关联一项证据或反证。",
            [issue4.id, mapping.id],
            "revise"
          );
        }
        for (const evidenceId of mapping.evidenceIds ?? []) {
          const linked = evidenceById.get(evidenceId);
          if (!linked || linked.side !== "evidence") {
            rawIssue(
              rawIssues,
              `procedure:${issue4.id}:${mapping.id}:evidence:${evidenceId}`,
              "MAPPING_EVIDENCE_NOT_FOUND",
              "error",
              "映射的证据 ID 不存在或证据/反证方向不匹配。",
              [issue4.id, mapping.id, evidenceId],
              "revise"
            );
          }
        }
        for (const evidenceId of mapping.counterEvidenceIds ?? []) {
          const linked = evidenceById.get(evidenceId);
          if (!linked || linked.side !== "counter-evidence") {
            rawIssue(
              rawIssues,
              `procedure:${issue4.id}:${mapping.id}:counter:${evidenceId}`,
              "MAPPING_COUNTER_EVIDENCE_NOT_FOUND",
              "error",
              "映射的反证 ID 不存在或证据/反证方向不匹配。",
              [issue4.id, mapping.id, evidenceId],
              "revise"
            );
          }
        }
        return {
          ...mapping,
          evidenceIds: [...mapping.evidenceIds ?? []],
          counterEvidenceIds: [...mapping.counterEvidenceIds ?? []],
          ...feature ? { combinedFeatureId: feature.id, sourceElementId: feature.sourceElementId, featureText: feature.text } : {}
        };
      });
      return { ...issue4, constructionIds: [...issue4.constructionIds ?? []], featureMappings };
    });
    const issueIds = new Set(issues.map((issue4) => issue4.id));
    const invalidityGrounds = (procedure.invalidityGrounds ?? []).map((ground) => ({
      ...ground,
      sourceRefs: [...ground.sourceRefs ?? []],
      resolvedSources: resolveSources(ground.sourceRefs, ground.id, registry, rawIssues)
    }));
    const amendments = (procedure.amendments ?? []).map((amendment) => ({
      ...amendment,
      basisClaimIds: [...amendment.basisClaimIds ?? []],
      sourceRefs: [...amendment.sourceRefs ?? []],
      resolvedSources: resolveSources(amendment.sourceRefs, amendment.id, registry, rawIssues)
    }));
    const amendmentIds = new Set(amendments.map((amendment) => amendment.id));
    const responseOpinions = (procedure.responseOpinions ?? []).map((opinion) => ({
      ...opinion,
      sourceRefs: [...opinion.sourceRefs ?? []],
      amendmentIds: [...opinion.amendmentIds ?? []],
      resolvedSources: resolveSources(opinion.sourceRefs, opinion.id, registry, rawIssues)
    }));
    if (procedure.mode === "invalidity" && !invalidityGrounds.length) {
      rawIssue(
        rawIssues,
        "procedure:invalidity-grounds-empty",
        "INVALIDITY_GROUND_REQUIRED",
        "error",
        "无效工作流必须记录至少一项人工提出的无效理由；引擎不自动创造理由。",
        [],
        "revise"
      );
    }
    if (!responseOpinions.length) {
      rawIssue(
        rawIssues,
        "procedure:response-opinions-empty",
        "RESPONSE_OPINION_REQUIRED",
        "error",
        "正式答复前必须录入至少一项人工答复意见；引擎不自动代写法律结论。",
        [],
        "revise"
      );
    }
    for (const ground of invalidityGrounds) {
      if (!issueIds.has(ground.issueId) || !ground.statement?.trim() || !ground.sourceRefs?.length) {
        rawIssue(
          rawIssues,
          `procedure:${ground.id}:ground-link`,
          "INVALIDITY_GROUND_TRACE_REQUIRED",
          "error",
          "无效理由必须关联现有争点、保留人工陈述并附来源。",
          [ground.id, ground.issueId],
          "revise"
        );
      }
    }
    for (const opinion of responseOpinions) {
      if (!issueIds.has(opinion.issueId) || !opinion.text?.trim() || !opinion.sourceRefs?.length) {
        rawIssue(
          rawIssues,
          `procedure:${opinion.id}:opinion-link`,
          "RESPONSE_OPINION_TRACE_REQUIRED",
          "error",
          "答复意见必须关联现有争点、保留人工原文并附来源。",
          [opinion.id, opinion.issueId],
          "revise"
        );
      }
      for (const amendmentId of opinion.amendmentIds) {
        if (!amendmentIds.has(amendmentId)) {
          rawIssue(
            rawIssues,
            `procedure:${opinion.id}:amendment:${amendmentId}`,
            "OPINION_AMENDMENT_NOT_FOUND",
            "error",
            "答复意见关联的修改方案不存在。",
            [opinion.id, amendmentId],
            "revise"
          );
        }
      }
    }
    const claimIds = new Set(input.claims.map((claim) => claim.id));
    for (const amendment of amendments) {
      const missing = [amendment.claimId, ...amendment.basisClaimIds].filter((claimId) => !claimIds.has(claimId));
      if (missing.length || !amendment.amendedText?.trim() || !amendment.reason?.trim() || !amendment.sourceRefs?.length) {
        rawIssue(
          rawIssues,
          `procedure:${amendment.id}:amendment-trace`,
          "AMENDMENT_TRACE_REQUIRED",
          "error",
          "修改方案必须保留目标/依据权利要求、修改原文、人工理由和来源；不作可修改性法律结论。",
          [amendment.id, ...missing],
          "revise"
        );
      }
    }
    const amendmentBuild = buildPatentAmendmentVersions({
      patentId: input.patentId,
      originalClaims: input.claims,
      versions: procedure.amendmentVersions ?? [],
      responseOpinions,
      evidence,
      contentRevision,
      resolveSources: (refs, ownerId) => resolveSources(refs, ownerId, registry, rawIssues)
    });
    const amendmentVersions = amendmentBuild.versions;
    for (const issue4 of amendmentBuild.issues) {
      rawIssue(
        rawIssues,
        issue4.id,
        issue4.code,
        issue4.severity,
        issue4.message,
        issue4.relatedIds ?? [],
        issue4.severity === "error" ? "revise" : "acknowledge",
        issue4.sourceIds ?? []
      );
    }
    const baseProceduralDeadlines = (procedure.proceduralDeadlines ?? []).map((deadline) => {
      const { restoration: restorationInput, ...deadlineWithoutRestoration } = deadline;
      const due = ipEvidenceDateBounds(deadline.dueAt);
      const resolvedSources = resolveSources(deadline.sourceRefs, deadline.id, registry, rawIssues);
      const restoration = restorationInput === void 0 ? void 0 : (() => {
        const requestedAt = ipEvidenceDateBounds(restorationInput.requestedAt);
        const requestDueAt = ipEvidenceDateBounds(restorationInput.requestDueAt);
        const outcomeAt = ipEvidenceDateBounds(restorationInput.outcomeAt);
        const sourceRefs = [...restorationInput.sourceRefs ?? []];
        const restorationSources = resolveSources(sourceRefs, `${deadline.id}:restoration`, registry, rawIssues);
        if (deadline.status !== "missed") {
          rawIssue(
            rawIssues,
            `procedure:${deadline.id}:restoration-status`,
            "RESTORATION_REQUIRES_MISSED_DEADLINE",
            "error",
            "权利恢复记录只能附着于人工明确标记为 missed 的期限；不得借恢复配置改写其他期限状态。",
            [deadline.id],
            "revise"
          );
        }
        if (!["pending", "granted", "rejected"].includes(restorationInput.outcome)) {
          rawIssue(
            rawIssues,
            `procedure:${deadline.id}:restoration-outcome`,
            "RESTORATION_OUTCOME_INVALID",
            "error",
            "权利恢复 outcome 必须为人工记录的 pending、granted 或 rejected。",
            [deadline.id],
            "revise"
          );
        }
        if (!requestedAt.resolved.orderable) {
          rawIssue(
            rawIssues,
            `procedure:${deadline.id}:restoration-requested-at`,
            "RESTORATION_REQUEST_DATE_REQUIRED",
            "error",
            "恢复申请必须保留可排序的 requestedAt；缺失、无效或时区不足的日期不得补齐。",
            [deadline.id],
            "revise"
          );
        }
        if (restorationInput.requestDueAt !== void 0 && !requestDueAt.resolved.orderable) {
          rawIssue(
            rawIssues,
            `procedure:${deadline.id}:restoration-request-due-at`,
            "RESTORATION_REQUEST_DUE_DATE_INVALID",
            "error",
            "人工提供的 requestDueAt 必须可排序；引擎不推定两个月或任何其他法定期限。",
            [deadline.id],
            "revise"
          );
        }
        if (restorationInput.outcome === "granted" && !outcomeAt.resolved.orderable) {
          rawIssue(
            rawIssues,
            `procedure:${deadline.id}:restoration-outcome-at`,
            "RESTORATION_OUTCOME_DATE_REQUIRED",
            "error",
            "granted 恢复记录必须提供可排序的 outcomeAt；pending/rejected 不得被改写为已获准。",
            [deadline.id],
            "revise"
          );
        } else if (restorationInput.outcomeAt !== void 0 && !outcomeAt.resolved.orderable) {
          rawIssue(
            rawIssues,
            `procedure:${deadline.id}:restoration-outcome-at-invalid`,
            "RESTORATION_OUTCOME_DATE_INVALID",
            "error",
            "人工提供的 outcomeAt 必须保留可排序日期及必要精度/时区。",
            [deadline.id],
            "revise"
          );
        }
        if (!sourceRefs.length) {
          rawIssue(
            rawIssues,
            `procedure:${deadline.id}:restoration-sources`,
            "RESTORATION_SOURCE_REQUIRED",
            "error",
            "恢复申请及结果必须至少绑定一项 sourceId + locator，并解析到本核查的真实冻结来源。",
            [deadline.id],
            "revise"
          );
        }
        if (definitelyInverted(requestedAt, requestDueAt)) {
          rawIssue(
            rawIssues,
            `procedure:${deadline.id}:restoration-request-order`,
            "RESTORATION_DATE_ORDER_INVALID",
            "error",
            "requestedAt 晚于人工提供的 requestDueAt，日期倒置；引擎不自行修正或推断期限。",
            [deadline.id],
            "revise"
          );
        }
        if (definitelyInverted(requestedAt, outcomeAt)) {
          rawIssue(
            rawIssues,
            `procedure:${deadline.id}:restoration-outcome-order`,
            "RESTORATION_DATE_ORDER_INVALID",
            "error",
            "outcomeAt 早于 requestedAt，恢复结果日期倒置；不得据此解除恢复阻断。",
            [deadline.id],
            "revise"
          );
        }
        return {
          ...restorationInput,
          sourceRefs,
          resolvedRequestedAt: requestedAt.resolved,
          resolvedRequestDueAt: requestDueAt.resolved,
          resolvedOutcomeAt: outcomeAt.resolved,
          resolvedSources: restorationSources
        };
      })();
      const deadlineSourcesComplete = sourcesFullyResolved(deadline.sourceRefs, resolvedSources);
      if (!due.resolved.orderable || deadline.status === "unknown" || !deadlineSourcesComplete) {
        rawIssue(
          rawIssues,
          `procedure:${deadline.id}:deadline`,
          "PROCEDURAL_DEADLINE_UNRESOLVED",
          "error",
          `程序期限需人工核对明确日期和完整冻结来源；当前状态 ${deadline.status}，不得由引擎读取时钟推断。`,
          [deadline.id],
          "revise"
        );
      } else if (deadline.status === "missed") {
        rawIssue(
          rawIssues,
          `procedure:${deadline.id}:deadline`,
          "PROCEDURAL_DEADLINE_MISSED",
          "warning",
          "已按人工输入记录原期限 missed；这是需当前复核 acknowledge 的负面事实，不是引擎读取时钟作出的推断。",
          [deadline.id],
          "acknowledge"
        );
      }
      if (deadline.status === "missed" && restoration?.outcome === "granted") {
        rawIssue(
          rawIssues,
          restorationGrantedQaId(deadline.id),
          "RESTORATION_GRANTED",
          "warning",
          "人工记录恢复结果为 granted；必须核对当前日期、真实冻结来源并 acknowledge，且不代表官方受理或实体结果。",
          [deadline.id],
          "acknowledge",
          unique2(restoration.resolvedSources.map((source) => source.sourceId))
        );
      }
      return {
        ...deadlineWithoutRestoration,
        sourceRefs: [...deadline.sourceRefs ?? []],
        ...restoration ? { restoration } : {},
        resolvedDueAt: due.resolved,
        resolvedSources,
        responseClosureStatus: deadline.status === "completed" ? "completed" : "open"
      };
    });
    const reviewSeeds = [];
    for (const combination of claimCombinations) reviewSeeds.push({
      id: `claim-combination:${combination.id}`,
      subjectId: combination.id,
      subjectType: "claim-combination",
      label: `引用权利要求特征组合 ${combination.id}`,
      sourceRefs: subjectSources(claimCombinations, combination),
      subject: combination
    });
    for (const construction of claimConstructions) reviewSeeds.push({
      id: `claim-construction:${construction.id}`,
      subjectId: construction.id,
      subjectType: "claim-construction",
      label: `双方权利要求解释 ${construction.term}`,
      sourceRefs: construction.interpretations.flatMap((item) => item.resolvedSources),
      subject: construction
    });
    for (const issue4 of issues) reviewSeeds.push({
      id: `issue-mapping:${issue4.id}`,
      subjectId: issue4.id,
      subjectType: "issue-mapping",
      label: `争点逐项映射 ${issue4.title}`,
      sourceRefs: issue4.featureMappings.flatMap((mapping) => [...mapping.evidenceIds, ...mapping.counterEvidenceIds].flatMap((id) => evidenceById.get(id)?.resolvedSources ?? [])),
      subject: issue4
    });
    for (const item of evidence) reviewSeeds.push({
      id: `evidence:${item.id}`,
      subjectId: item.id,
      subjectType: "evidence",
      label: `${item.side === "evidence" ? "证据" : "反证"} ${item.title}`,
      sourceRefs: item.resolvedSources,
      subject: item
    });
    for (const ground of invalidityGrounds) reviewSeeds.push({
      id: `invalidity-ground:${ground.id}`,
      subjectId: ground.id,
      subjectType: "invalidity-ground",
      label: `人工无效理由 ${ground.id}`,
      sourceRefs: ground.resolvedSources,
      subject: ground
    });
    for (const opinion of responseOpinions) reviewSeeds.push({
      id: `response-opinion:${opinion.id}`,
      subjectId: opinion.id,
      subjectType: "response-opinion",
      label: `人工答复意见 ${opinion.id}`,
      sourceRefs: opinion.resolvedSources,
      subject: opinion
    });
    for (const amendment of amendments) reviewSeeds.push({
      id: `amendment:${amendment.id}`,
      subjectId: amendment.id,
      subjectType: "amendment",
      label: `人工修改方案 ${amendment.id}`,
      sourceRefs: amendment.resolvedSources,
      subject: amendment
    });
    for (const version of amendmentVersions) reviewSeeds.push({
      id: `amendment-version:${version.id}`,
      subjectId: version.id,
      subjectType: "amendment-version",
      label: `代理师确认采用候选完整权项版本 ${version.title}`,
      sourceRefs: unique2([
        ...version.resolvedSources,
        ...version.responseImpacts.flatMap((impact) => {
          const opinion = responseOpinions.find((candidate) => candidate.id === impact.opinionId);
          return opinion?.resolvedSources ?? [];
        })
      ].filter((source, index, all) => all.findIndex((candidate) => candidate.sourceId === source.sourceId && candidate.locator === source.locator && candidate.sha256 === source.sha256) === index)),
      subject: version
    });
    const reviewItems = reviewSeeds.map((seed) => {
      const fingerprint = fingerprintReviewSubject(sourceFingerprint, contentRevision, seed.subject);
      const decision2 = currentDecision(decisionHistory, "analysis", seed.id, contentRevision, fingerprint);
      if (decision2 && !["adopt", "not-adopt"].includes(decision2.decision)) throw new Error(`分析事项只能 adopt/not-adopt：${seed.id}`);
      return {
        id: seed.id,
        subjectId: seed.subjectId,
        subjectType: seed.subjectType,
        label: seed.label,
        fingerprint,
        revision: contentRevision,
        status: adoptionStatus(decision2),
        ...decision2 ? { decision: decision2 } : {},
        sourceRefs: seed.sourceRefs
      };
    }).sort((left, right) => left.id.localeCompare(right.id));
    const adoptedVersionIds = unique2(reviewItems.filter((item) => item.subjectType === "amendment-version" && item.status === "adopted").map((item) => item.subjectId));
    const adoptedVersion = adoptedVersionIds.length === 1 ? amendmentVersions.find((version) => version.id === adoptedVersionIds[0]) : void 0;
    const adoptedOpinionIds = reviewItems.filter((item) => item.subjectType === "response-opinion" && item.status === "adopted").map((item) => item.subjectId).sort();
    const responseFingerprint = fingerprintPatentResponse(
      sourceFingerprint,
      contentRevision,
      adoptedOpinionIds,
      adoptedVersion,
      subsequentNoticeRecords
    );
    const responseAdoptedVersionId = adoptedVersion?.id ?? null;
    const receiptIds = /* @__PURE__ */ new Set();
    const responseBindings = /* @__PURE__ */ new Set();
    for (const receipt of responseDeliveries) {
      const binding = `${receipt.responseFingerprint}\0${receipt.generationId}`;
      if (receiptIds.has(receipt.id) || responseBindings.has(binding)) {
        throw new Error(`专利答复送达回执重复：${receipt.id}`);
      }
      receiptIds.add(receipt.id);
      responseBindings.add(binding);
    }
    const matchingReceipts = responseDeliveries.filter((receipt) => receipt.contentRevision === contentRevision && receipt.responseFingerprint === responseFingerprint && receipt.adoptedAmendmentVersionId === responseAdoptedVersionId);
    if (matchingReceipts.length > 1) throw new Error("同一答复 fingerprint 存在多份当前送达回执");
    const currentReceipt = matchingReceipts[0];
    const currentResponseDelivery = {
      status: currentReceipt ? "matched" : "not-recorded",
      responseFingerprint,
      contentRevision,
      adoptedAmendmentVersionId: responseAdoptedVersionId,
      ...currentReceipt ? { receiptId: currentReceipt.id, generationId: currentReceipt.generationId } : {},
      historicalReceiptIds: responseDeliveries.filter((receipt) => receipt !== currentReceipt).map((receipt) => receipt.id),
      officialAcceptanceInferred: false,
      patentabilityInferred: false,
      validityInferred: false,
      infringementInferred: false,
      proceduralOutcomeInferred: false,
      externalSubmissionByPack: false
    };
    const subsequentNotices = subsequentNoticeRecords.map((notice) => {
      if (!Number.isSafeInteger(notice.contentRevision) || notice.contentRevision < 1 || notice.contentRevision > contentRevision || !Number.isSafeInteger(notice.lineageRevision) || notice.lineageRevision < 1) {
        throw new Error(`后续通知的 content/lineage revision 无效：${notice.id}`);
      }
      return { ...notice, sourceRefs: [...notice.sourceRefs], resolvedSources: resolveSources(notice.sourceRefs, notice.id, registry, rawIssues) };
    });
    if (new Set(subsequentNotices.map((notice) => notice.id)).size !== subsequentNotices.length) {
      throw new Error("后续通知 ID 不得重复");
    }
    const closedDeadlineIds = new Set(currentReceipt?.closesDeadlineIds ?? []);
    for (const deadlineId of closedDeadlineIds) {
      if (!baseProceduralDeadlines.some((deadline) => deadline.id === deadlineId)) {
        throw new Error(`答复送达回执关闭了不存在的期限：${deadlineId}`);
      }
    }
    const proceduralDeadlines = baseProceduralDeadlines.map((deadline) => {
      if (deadline.status === "completed") return deadline;
      if (currentReceipt && closedDeadlineIds.has(deadline.id)) {
        return {
          ...deadline,
          responseClosureStatus: "closed-by-response-delivery",
          closedByResponseDeliveryId: currentReceipt.id
        };
      }
      if (currentReceipt) {
        rawIssue(
          rawIssues,
          `procedure:${deadline.id}:response-unclosed`,
          "RESPONSE_DEADLINE_UNCLOSED",
          "error",
          "当前答复已有送达回执，但该期限未被回执明确关闭；不得推断官方受理或程序结果。",
          [deadline.id, currentReceipt.id],
          "revise"
        );
      }
      return deadline;
    });
    const qaIssues = rawIssues.map((issue4) => {
      const fingerprint = fingerprintReviewSubject(sourceFingerprint, contentRevision, issue4);
      const decision2 = currentDecision(decisionHistory, "qa", issue4.id, contentRevision, fingerprint);
      if (decision2 && !["acknowledge", "reject", "revise-required"].includes(decision2.decision)) {
        throw new Error(`QA 决定类型无效：${issue4.id}`);
      }
      if (decision2?.decision === "acknowledge" && issue4.resolution === "revise") {
        throw new Error(`必须修订的 QA 不可 acknowledge：${issue4.id}`);
      }
      return {
        ...issue4,
        fingerprint,
        revision: contentRevision,
        status: qaStatus(decision2),
        ...decision2 ? { decision: decision2 } : {}
      };
    }).sort((left, right) => left.id.localeCompare(right.id));
    const currentReview = summarize(
      contentRevision,
      sourceFingerprint,
      qaIssues,
      reviewItems,
      evidence,
      responseOpinions,
      chart,
      amendmentVersions,
      responseFingerprint,
      currentResponseDelivery,
      proceduralDeadlines
    );
    return {
      kind: "patent-procedure",
      mode: procedure.mode,
      caseId: procedure.caseId,
      referenceDate: reference.resolved,
      claimCombinations,
      claimConstructions,
      issues,
      evidence,
      invalidityGrounds,
      responseOpinions,
      amendments,
      amendmentVersions,
      ...currentReview.adoptedAmendmentVersionId ? { adoptedAmendmentVersionId: currentReview.adoptedAmendmentVersionId } : {},
      responseFingerprint,
      currentResponseDelivery,
      responseDeliveries: [...responseDeliveries],
      subsequentNotices,
      proceduralDeadlines,
      qaIssues,
      reviewItems,
      currentReview,
      decisionHistory: [...decisionHistory],
      disclaimer: "仅合并明确权利要求特征、保留双方解释与人工意见；不自动形成侵权、无效或其他法律结论，不对外提交。"
    };
  }

  // src/engine/qa.ts
  var QUALITY_CAUTION = {
    original: 0,
    "verified-copy": 1,
    manual: 2,
    "unverified-copy": 3,
    ocr: 4,
    unknown: 5
  };
  function addSource(target, source) {
    if (source) target.push(source);
  }
  function collectIpSources(input) {
    const sources = [];
    if (input.kind === "patent") {
      for (const claim of input.result.claims) addSource(sources, claim.source);
      for (const material of input.result.materials) addSource(sources, material.source);
      for (const row of input.result.rows) addSource(sources, row.source);
      if (input.result.procedure) {
        for (const item of input.result.procedure.evidence) sources.push(...item.resolvedSources.map((identity) => identity.source));
        for (const construction of input.result.procedure.claimConstructions) {
          for (const interpretation of construction.interpretations) sources.push(...interpretation.resolvedSources.map((identity) => identity.source));
        }
        for (const ground of input.result.procedure.invalidityGrounds) sources.push(...ground.resolvedSources.map((identity) => identity.source));
        for (const opinion of input.result.procedure.responseOpinions) sources.push(...opinion.resolvedSources.map((identity) => identity.source));
        for (const amendment of input.result.procedure.amendments) sources.push(...amendment.resolvedSources.map((identity) => identity.source));
        for (const version of input.result.procedure.amendmentVersions) {
          sources.push(...version.resolvedSources.map((identity) => identity.source));
        }
        for (const deadline of input.result.procedure.proceduralDeadlines) {
          sources.push(...deadline.resolvedSources.map((identity) => identity.source));
          if (deadline.restoration) sources.push(...deadline.restoration.resolvedSources.map((identity) => identity.source));
        }
        for (const notice of input.result.procedure.subsequentNotices) sources.push(...notice.resolvedSources.map((identity) => identity.source));
      }
    } else if (input.kind === "trademark") {
      for (const sign of [input.result.left, input.result.right]) {
        sources.push(...sign.sources);
        addSource(sources, sign.image?.source);
        for (const item of sign.goods) sources.push(...item.sources);
      }
    } else {
      for (const entry of input.result.entries) sources.push(...entry.event.sources);
    }
    return sources;
  }
  function mergeSourceWarnings(previous, next) {
    const result = [...previous ?? []];
    for (const warning of next ?? []) {
      if (!result.some((candidate) => candidate.code === warning.code && candidate.message === warning.message)) {
        result.push(warning);
      }
    }
    return result;
  }
  function mergeSources(sources) {
    const byId = /* @__PURE__ */ new Map();
    for (const source of sources) {
      const existing = byId.get(source.id);
      if (!existing) {
        byId.set(source.id, { ...source, warnings: [...source.warnings ?? []] });
        continue;
      }
      const warnings = mergeSourceWarnings(existing.warnings, source.warnings);
      if (existing.quality !== source.quality) {
        const message = `同一来源标识存在不同质量标记：${existing.quality} / ${source.quality}；采用较谨慎标记。`;
        if (!warnings.some((warning) => warning.code === "source-quality" && warning.message === message)) {
          warnings.push({ code: "source-quality", message });
        }
      }
      byId.set(source.id, {
        ...existing,
        quality: QUALITY_CAUTION[existing.quality] >= QUALITY_CAUTION[source.quality] ? existing.quality : source.quality,
        ocr: Boolean(existing.ocr || source.ocr),
        truncated: Boolean(existing.truncated || source.truncated),
        warnings
      });
    }
    return [...byId.values()].sort((left, right) => left.id.localeCompare(right.id));
  }
  function sourceIdentities(input, sources) {
    const identities = [];
    const add = (source) => {
      if (!source.locator?.trim() || !/^[a-f0-9]{64}$/i.test(source.sha256 ?? "")) return;
      identities.push({
        sourceId: source.id,
        locator: source.locator,
        ...source.excerpt !== void 0 ? { excerpt: source.excerpt } : {},
        sha256: source.sha256.toLowerCase(),
        source
      });
    };
    for (const source of sources) add(source);
    if (input.kind === "patent" && input.result.procedure) {
      for (const item of input.result.procedure.reviewItems) {
        for (const identity of item.sourceRefs) identities.push(identity);
      }
      for (const deadline of input.result.procedure.proceduralDeadlines) {
        identities.push(...deadline.resolvedSources);
        if (deadline.restoration) identities.push(...deadline.restoration.resolvedSources);
      }
    }
    return identities.filter((identity, index) => identities.findIndex((candidate) => candidate.sourceId === identity.sourceId && candidate.locator === identity.locator && candidate.sha256.toLowerCase() === identity.sha256.toLowerCase()) === index).sort((left, right) => `${left.sourceId}\0${left.locator}\0${left.sha256}`.localeCompare(`${right.sourceId}\0${right.locator}\0${right.sha256}`));
  }
  function sourceWarnings(sources) {
    const warnings = [];
    for (const source of sources) {
      const explicit = [...source.warnings ?? []];
      if ((source.ocr || source.quality === "ocr") && !explicit.some((warning) => warning.code === "ocr")) {
        explicit.push({ code: "ocr", message: "来源包含 OCR 文本，需对照原始材料复核。" });
      }
      if (source.truncated && !explicit.some((warning) => warning.code === "truncation")) {
        explicit.push({ code: "truncation", message: "来源被标记为截断，未定位或未知结果可能受完整性限制。" });
      }
      if ((source.quality === "unknown" || source.quality === "unverified-copy") && !explicit.some((warning) => warning.code === "source-quality")) {
        explicit.push({ code: "source-quality", message: `来源质量为 ${source.quality}，需复核来源可靠性。` });
      }
      for (const warning of explicit) {
        if (warnings.some((candidate) => candidate.sourceId === source.id && candidate.code === warning.code && candidate.message === warning.message)) continue;
        warnings.push({
          id: `source-warning:${source.id}:${warning.code}:${warnings.length}`,
          code: warning.code,
          message: warning.message,
          sourceId: source.id
        });
      }
    }
    return warnings;
  }
  function uniqueIssues(issues) {
    return issues.filter((item, index) => issues.findIndex((candidate) => candidate.id === item.id && candidate.code === item.code && candidate.message === item.message) === index);
  }
  function pendingReviewCount(input) {
    if (input.kind === "patent") {
      const rows = input.result.rows.filter((row) => row.review.status === "pending").length;
      const selected = input.result.claims.find((claim) => claim.id === input.result.selectedClaimId);
      const selectionPending = !selected || !isEffectiveConfirmation(selected.confirmation, selected.revision) ? 1 : 0;
      const procedure = input.result.procedure;
      return rows + selectionPending + (procedure?.qaIssues.filter((issue4) => issue4.status === "pending").length ?? 0) + (procedure?.reviewItems.filter((item) => item.status === "pending").length ?? 0);
    }
    if (input.kind === "trademark") {
      return [input.result.left, input.result.right].filter((sign) => sign.review?.status === "pending").length;
    }
    return input.result.entries.filter((entry) => entry.event.review?.status === "pending").length;
  }
  function runIpQa(input) {
    const sources = mergeSources(collectIpSources(input));
    const procedure = input.kind === "patent" ? input.result.procedure : void 0;
    const issues = procedure ? [...procedure.qaIssues] : [...input.result.issues];
    if (input.kind === "patent" && !procedure) {
      for (const row of input.result.rows) {
        if (row.status === "unlocated") {
          issues.push({
            id: `unlocated:${row.id}`,
            code: "ELEMENT_UNLOCATED",
            severity: "info",
            message: "该候选要素未在此材料中定位；未定位不等于未具备该特征。",
            relatedIds: [row.element.id, row.materialId]
          });
        }
      }
    } else if (input.kind === "work") {
      if (input.result.earliest.status === "ambiguous") {
        issues.push({
          id: "earliest-source-assertion-ambiguous",
          code: "EARLIEST_SOURCE_ASSERTION_AMBIGUOUS",
          severity: "warning",
          message: "多个有来源主张在各自日期精度下都可能最早，未自动任选其一。",
          relatedIds: input.result.earliest.candidates.map((candidate) => candidate.eventId)
        });
      } else if (input.result.earliest.status === "no-sourced-date") {
        issues.push({
          id: "earliest-source-assertion-unavailable",
          code: "NO_SOURCED_ORDERABLE_ASSERTION",
          severity: "info",
          message: "没有可排序的有来源日期主张；这不否定任何未提供来源或日期未知的事件。"
        });
      }
    }
    const uniqueCurrentIssues = uniqueIssues(issues);
    return {
      kind: input.kind,
      issues: uniqueCurrentIssues,
      warnings: sourceWarnings(sources),
      sources,
      sourceIdentities: sourceIdentities(input, sources),
      pendingReviewCount: pendingReviewCount(input),
      currentUnresolvedIssues: procedure ? procedure.qaIssues.filter((issue4) => ["pending", "rejected", "revise-required"].includes(issue4.status)) : uniqueCurrentIssues.filter((issue4) => issue4.severity !== "info"),
      ...procedure ? { currentReview: procedure.currentReview, sourceFingerprint: procedure.currentReview.sourceFingerprint } : {},
      disclaimer: "确定性来源核查结果，仅供人工复核，不构成法律意见。"
    };
  }

  // src/engine/trademarkSimilarity.ts
  function round4(value) {
    return Math.round((value + Number.EPSILON) * 1e4) / 1e4;
  }
  function levenshteinDistance(a, b) {
    const left = Array.from(a);
    const right = Array.from(b);
    const m = left.length;
    const n = right.length;
    if (m === 0) return n;
    if (n === 0) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    let curr = new Array(n + 1).fill(0);
    for (let i = 1; i <= m; i += 1) {
      curr[0] = i;
      for (let j = 1; j <= n; j += 1) {
        const cost = left[i - 1] === right[j - 1] ? 0 : 1;
        curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
      }
      [prev, curr] = [curr, prev];
    }
    return prev[n];
  }
  function longestCommonSubstring(a, b) {
    const left = Array.from(a);
    const right = Array.from(b);
    let bestLen = 0;
    let bestEnd = 0;
    const dp = new Array(right.length + 1).fill(0);
    for (let i = 1; i <= left.length; i += 1) {
      for (let j = right.length; j >= 1; j -= 1) {
        if (left[i - 1] === right[j - 1]) {
          dp[j] = dp[j - 1] + 1;
          if (dp[j] > bestLen) {
            bestLen = dp[j];
            bestEnd = i;
          }
        } else {
          dp[j] = 0;
        }
      }
    }
    return left.slice(bestEnd - bestLen, bestEnd).join("");
  }
  function computeTrademarkTextMetrics(leftRaw, rightRaw) {
    const leftNormalized = normalizeTrademarkText(leftRaw);
    const rightNormalized = normalizeTrademarkText(rightRaw);
    const maxLen = Math.max(Array.from(leftNormalized).length, Array.from(rightNormalized).length);
    const dist = levenshteinDistance(leftNormalized, rightNormalized);
    const normalizedSimilarity = maxLen === 0 ? 1 : round4(1 - dist / maxLen);
    const lcs = longestCommonSubstring(leftNormalized, rightNormalized);
    const leftSet = new Set(Array.from(leftNormalized));
    const rightSet = new Set(Array.from(rightNormalized));
    const union = /* @__PURE__ */ new Set([...leftSet, ...rightSet]);
    let intersection = 0;
    for (const ch of leftSet) if (rightSet.has(ch)) intersection += 1;
    const jaccardCharSimilarity = union.size === 0 ? 1 : round4(intersection / union.size);
    const reviewHint = leftNormalized === rightNormalized ? "identical-normalized" : normalizedSimilarity >= 0.7 || jaccardCharSimilarity >= 0.7 ? "high-lexical-overlap" : normalizedSimilarity >= 0.4 ? "moderate-lexical-overlap" : "low-lexical-overlap";
    return {
      leftNormalized,
      rightNormalized,
      levenshteinDistance: dist,
      normalizedSimilarity,
      longestCommonSubstring: lcs,
      jaccardCharSimilarity,
      reviewHint
    };
  }

  // src/engine/report.ts
  var SOURCE_LIST_HEADING = "## 来源清单";
  function md(value) {
    if (value === void 0 || value === "") return "—";
    return String(value).replace(/\|/g, "\\|").replace(/\r?\n|\r/g, "<br>");
  }
  function sourceIds(sources) {
    return sources?.length ? sources.map((source) => source.id).join("、") : "—";
  }
  function sourceIdentityIds(sources) {
    return sources?.length ? sources.map((source) => `${source.sourceId}@${source.locator}#${source.sha256}`).join("、") : "—";
  }
  function reviewLabel(review) {
    return review ? `${review.status}@r${review.subjectRevision}` : "—";
  }
  function dateLabel(date) {
    if (date.kind === "unknown") return `${date.raw || "未提供"}（未知：${date.reason}）`;
    return `${date.raw}（${date.kind}）`;
  }
  function resolvedDateLabel(date) {
    return `${dateLabel(date.date)}${date.orderable ? "" : "；不可排序"}`;
  }
  function renderQa(lines, qa) {
    lines.push("## 结构化 QA", "");
    lines.push(`- 待复核决定数：${qa.pendingReviewCount}`);
    lines.push(`- 当前未解决 QA：${qa.currentUnresolvedIssues.length}`);
    if (qa.currentReview) {
      lines.push(`- 当前内容修订：r${qa.currentReview.revision}；sourceFingerprint：${qa.currentReview.sourceFingerprint}`);
      lines.push(`- QA pending/acknowledged/rejected/revise-required：${qa.currentReview.pendingIssueCount}/${qa.currentReview.acknowledgedIssueCount}/${qa.currentReview.rejectedIssueCount}/${qa.currentReview.reviseRequiredIssueCount}`);
      lines.push(`- 人工采用 pending/adopt/not-adopt：${qa.currentReview.pendingAdoptionCount}/${qa.currentReview.adoptedCount}/${qa.currentReview.notAdoptedCount}`);
      lines.push(`- 候选完整权项版本数：${qa.currentReview.amendmentVersionCount}；当前唯一采用版本：${qa.currentReview.adoptedAmendmentVersionId ?? "无"}`);
      lines.push(`- 当前 responseFingerprint：${qa.currentReview.responseFingerprint}；答复送达：${qa.currentReview.responseDeliveryStatus}`);
      lines.push(`- final 交付门禁：${qa.currentReview.readyForFinalDelivery ? "通过" : qa.currentReview.finalDeliveryBlockers.join("、")}`);
    }
    lines.push(`- 说明：${qa.disclaimer}`, "");
    if (qa.issues.length) {
      lines.push("| 级别 | 代码 | 当前状态 | 修订 | fingerprint | 说明 | 关联项 |", "| --- | --- | --- | ---: | --- | --- | --- |");
      for (const item of qa.issues) {
        const current = item;
        lines.push(`| ${item.severity} | ${md(item.code)} | ${md(current.status)} | ${md(current.revision)} | ${md(current.fingerprint)} | ${md(item.message)} | ${md(item.relatedIds?.join("、"))} |`);
      }
    } else {
      lines.push("未触发已实现的 QA 规则；这不表示材料已经完备。");
    }
    lines.push("", "## 来源质量、OCR 与截断警告", "");
    if (qa.warnings.length) {
      lines.push("| 来源 ID | 类型 | 警告 |", "| --- | --- | --- |");
      for (const warning of qa.warnings) {
        lines.push(`| ${md(warning.sourceId)} | ${warning.code} | ${md(warning.message)} |`);
      }
    } else {
      lines.push("未收到来源质量、OCR 或截断警告；未收到警告不替代人工核验。");
    }
    lines.push("", SOURCE_LIST_HEADING, "");
    if (qa.sources.length) {
      lines.push(
        "| 来源 ID | 质量 | 定位 | URI | SHA-256 | OCR | 截断 | 原文摘录 |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |"
      );
      for (const source of qa.sources) {
        lines.push(`| ${md(source.id)} | ${source.quality} | ${md(source.locator)} | ${md(source.uri)} | ${md(source.sha256)} | ${source.ocr || source.quality === "ocr" ? "是" : "否"} | ${source.truncated ? "是" : "否"} | ${md(source.excerpt)} |`);
      }
    } else {
      lines.push("未提供来源。");
    }
    lines.push("");
  }
  function renderProcedure(lines, result) {
    lines.push("", "## 专利无效/审查意见答复可追溯工作底稿", "");
    lines.push(`- 案件：${md(result.caseId)}；类型：${result.mode}；内容修订：r${result.currentReview.revision}`);
    lines.push(`- 参考日期：${md(resolvedDateLabel(result.referenceDate))}`);
    lines.push(`- 边界：${result.disclaimer}`, "");
    lines.push("### 引用权利要求技术特征组合", "");
    for (const combination of result.claimCombinations) {
      lines.push(`- ${md(combination.id)}：${md(combination.citedClaimIds.join("、"))}`);
      if (combination.features.length) {
        lines.push("", "| 组合特征 ID | 来源要素 | 权利要求 | 原文 | 依赖路径 |", "| --- | --- | --- | --- | --- |");
        for (const feature of combination.features) {
          lines.push(`| ${md(feature.id)} | ${md(feature.sourceElementId)} | ${md(feature.claimNumber)} | ${md(feature.text)} | ${md(feature.dependencyPath.join(" → "))} |`);
        }
      }
      lines.push("");
    }
    lines.push("### 双方权利要求解释", "");
    for (const construction of result.claimConstructions) {
      lines.push(`- ${md(construction.id)} / ${md(construction.term)}；双方解释记录：${construction.competing ? "已并列" : "不足"}`);
      for (const interpretation of construction.interpretations) {
        lines.push(`  - ${interpretation.side}：${md(interpretation.text)}；来源：${md(sourceIdentityIds(interpretation.resolvedSources))}`);
      }
    }
    lines.push("", "### 争点—特征—内容—证据/反证映射", "");
    for (const issue4 of result.issues) {
      lines.push(`- ${md(issue4.id)}：${md(issue4.title)}；组合 ${md(issue4.combinationId)}；解释 ${md(issue4.constructionIds.join("、"))}`);
      lines.push("", "| 映射 | 特征 | 人工内容陈述 | 证据 | 反证 |", "| --- | --- | --- | --- | --- |");
      for (const mapping of issue4.featureMappings) {
        lines.push(`| ${md(mapping.id)} | ${md(mapping.featureText ?? mapping.featureId)} | ${md(mapping.content)} | ${md(mapping.evidenceIds.join("、"))} | ${md(mapping.counterEvidenceIds.join("、"))} |`);
      }
      lines.push("");
    }
    lines.push("### 证据公开日期与可获得性", "");
    lines.push("| ID | 方向 | 决定性 | 公开日期 | 相对参考日期 | 可获得性 | 原因 | sourceId + locator + SHA-256 |", "| --- | --- | --- | --- | --- | --- | --- | --- |");
    for (const item of result.evidence) {
      lines.push(`| ${md(item.id)} | ${item.side} | ${item.decisive ? "是" : "否"} | ${md(resolvedDateLabel(item.resolvedPublicationDate))} | ${item.relationToReferenceDate} | ${item.availability.status} | ${md(item.availability.reason)} | ${md(sourceIdentityIds(item.resolvedSources))} |`);
    }
    lines.push("", "### 人工无效理由与答复意见（非自动法律结论）", "");
    for (const ground of result.invalidityGrounds) lines.push(`- 理由 ${md(ground.id)} / ${ground.category} / 争点 ${md(ground.issueId)}：${md(ground.statement)}；来源 ${md(sourceIdentityIds(ground.resolvedSources))}`);
    for (const opinion of result.responseOpinions) lines.push(`- 意见 ${md(opinion.id)} / 争点 ${md(opinion.issueId)}：${md(opinion.text)}；来源 ${md(sourceIdentityIds(opinion.resolvedSources))}`);
    lines.push("", "### 修改方案与程序期限", "");
    for (const amendment of result.amendments) lines.push(`- 修改 ${md(amendment.id)} / 目标 ${md(amendment.claimId)} / 依据 ${md(amendment.basisClaimIds.join("、"))}：${md(amendment.amendedText)}；人工理由：${md(amendment.reason)}`);
    if (result.amendmentVersions.length) {
      lines.push("", "### 多版本完整权项修改—依据覆盖—答复影响重算", "");
      lines.push("每个候选版本均独立重建原/新依赖 DAG；有效性与采用状态仅表示材料结构及人工复核，不表示可专利性、有效性或侵权结论。", "");
      for (const version of result.amendmentVersions) {
        const adopted = result.currentReview.adoptedAmendmentVersionId === version.id;
        lines.push(`#### 版本 ${md(version.id)} / ${md(version.title)} / r${version.revision}`, "");
        lines.push(`- 结构 QA：${version.valid ? "未触发版本结构错误" : "失败关闭"}；代理师采用：${adopted ? "当前唯一采用" : "非当前唯一采用"}`);
        lines.push(`- 原 DAG 拓扑：${md(version.originalDag.topologicalOrder.join(" → "))}；候选 DAG 拓扑：${md(version.candidateDag.topologicalOrder.join(" → "))}`);
        lines.push(`- 依据覆盖：${version.basisCoverage.coveredChangeIds.length}/${version.basisCoverage.requiredChangeIds.length}；缺失：${md(version.basisCoverage.missingChangeIds.join("、"))}`, "");
        lines.push("| 权项集 | 权项 | 完整归类 | 对应权项 | 特征修改 |", "| --- | --- | --- | --- | --- |");
        for (const claim of version.claimClassifications) {
          lines.push(`| ${claim.claimSet} | ${md(claim.claimId)} / ${md(claim.claimNumber)} | ${claim.status} | ${md(claim.counterpartClaimId)} | ${md(claim.featureChangeIds.join("、"))} |`);
        }
        lines.push("", "| 特征修改 | 类型 | 原特征 | 候选特征 | 人工依据覆盖 | 依据 sourceId + locator + SHA-256 | 证据 | 反证 |", "| --- | --- | --- | --- | --- | --- | --- | --- |");
        for (const change of version.featureChanges) {
          lines.push(`| ${md(change.id)} / ${md(change.claimId)} | ${change.change} | ${md(change.originalFeature?.text ?? change.originalElementId)} | ${md(change.candidateFeature?.text ?? change.candidateElementId)} | ${change.basisCoverage} | ${md(sourceIdentityIds(change.basis?.resolvedSources))} | ${md(change.evidenceIds.join("、"))} | ${md(change.counterEvidenceIds.join("、"))} |`);
        }
        for (const impact of version.responseImpacts) {
          lines.push("", `答复影响重算 ${md(impact.opinionId)} / r${impact.recalculationRevision}：特征修改 ${md(impact.featureChangeIds.join("、"))}；证据 ${md(impact.evidenceIds.join("、"))}；反证 ${md(impact.counterEvidenceIds.join("、"))}`, "");
          lines.push("| 意见 | 权项集 | 权项 | 权项变化 | 人工答复归类 | 人工理由 | 关联特征修改 |", "| --- | --- | --- | --- | --- | --- | --- |");
          for (const classification of impact.classifications) {
            lines.push(`| ${md(classification.opinionId)} | ${classification.claimSet} | ${md(classification.claimId)} / ${md(classification.claimNumber)} | ${md(classification.claimStatus)} | ${classification.disposition} | ${md(classification.rationale)} | ${md(classification.featureChangeIds.join("、"))} |`);
          }
        }
        lines.push("");
      }
    }
    for (const deadline of result.proceduralDeadlines) {
      lines.push(`- 期限 ${md(deadline.id)}：${md(deadline.title)}；${md(resolvedDateLabel(deadline.resolvedDueAt))}；${deadline.status}；答复关闭：${deadline.responseClosureStatus}；来源 ${md(sourceIdentityIds(deadline.resolvedSources))}`);
      const restoration = deadline.restoration;
      if (restoration) {
        const grantReview = result.qaIssues.find((issue4) => issue4.id === `procedure:${deadline.id}:restoration-granted`);
        lines.push(`  - 权利恢复：${restoration.outcome}；申请日 ${md(resolvedDateLabel(restoration.resolvedRequestedAt))}；人工申请截止 ${md(restoration.requestDueAt === void 0 ? "未提供（不推定两个月）" : resolvedDateLabel(restoration.resolvedRequestDueAt))}；结果日 ${md(restoration.outcomeAt === void 0 ? "未提供" : resolvedDateLabel(restoration.resolvedOutcomeAt))}；当前 granted 复核 ${md(grantReview?.status)}`);
        lines.push(`  - 恢复来源 ${md(sourceIdentityIds(restoration.resolvedSources))}；恢复回执 ${md(restoration.receiptReference)}；说明 ${md(restoration.note)}`);
      } else if (deadline.status === "missed") {
        lines.push("  - 权利恢复：未记录申请；仅可形成带未决项的 draft，final 保留 RESTORATION_NOT_GRANTED 阻断。");
      }
    }
    if (result.proceduralDeadlines.some((deadline) => deadline.status === "missed" || deadline.restoration)) {
      lines.push("恢复字段只记录人工提供的程序事实；granted 不将原 missed 期限改写为 completed，不关闭其他期限，也不推断官方受理或实体结果。");
    }
    lines.push("", "### 答复送达回执与后续通知（不推断官方结果）", "");
    lines.push(`- 当前 responseFingerprint：${result.responseFingerprint}；内容修订：r${result.currentReview.revision}；采用版本：${md(result.currentResponseDelivery.adoptedAmendmentVersionId ?? void 0)}`);
    lines.push(`- 当前送达状态：${result.currentResponseDelivery.status}；当前回执：${md(result.currentResponseDelivery.receiptId)}；历史回执仅保留，不自动给新答复作证。`);
    if (result.responseDeliveries.length) {
      lines.push("", "| 回执 | 内容修订 | generation | 采用版本 | 显式关闭期限 | 证据来源 | 当前答复匹配 |", "| --- | ---: | --- | --- | --- | --- | --- |");
      for (const receipt of result.responseDeliveries) {
        lines.push(`| ${md(receipt.id)} | ${receipt.contentRevision} | ${md(receipt.generationId)} | ${md(receipt.adoptedAmendmentVersionId ?? "无")} | ${md(receipt.closesDeadlineIds.join("、"))} | ${receipt.evidenceSource} | ${receipt.id === result.currentResponseDelivery.receiptId ? "是" : "否（历史）"} |`);
      }
    }
    if (result.subsequentNotices.length) {
      lines.push("", "| 后续通知 | 标题 | 内容修订 | 接收时间 | 登记时间 | 来源 |", "| --- | --- | ---: | --- | --- | --- |");
      for (const notice of result.subsequentNotices) {
        lines.push(`| ${md(notice.id)} | ${md(notice.title)} | ${notice.contentRevision} | ${md(notice.receivedAt)} | ${md(notice.registeredAt)} | ${md(sourceIdentityIds(notice.resolvedSources))} |`);
      }
    }
    lines.push("", "本地 publish.artifacts 只证明本地发布，不证明专利局送达；不推断官方受理、可专利性、有效性、侵权或程序结果，本包不对外提交。", "");
    lines.push("", "### 当前人工 adopt / not-adopt 决定", "");
    lines.push("| 复核项 | 类型 | 状态 | 内容修订 | fingerprint | 复核人 | 理由 |", "| --- | --- | --- | ---: | --- | --- | --- |");
    for (const item of result.reviewItems) {
      lines.push(`| ${md(item.id)} | ${item.subjectType} | ${item.status} | ${item.revision} | ${md(item.fingerprint)} | ${md(item.decision?.reviewer)} | ${md(item.decision?.reason)} |`);
    }
    lines.push("", `历史决定数：${result.decisionHistory.length}；历史决定不会因 revise 自动批准新 revision/fingerprint。`, "");
  }
  function renderPatent(lines, result) {
    lines.push("## 专利权利要求材料", "");
    lines.push(`- 专利标识：${md(result.patentId)}`);
    lines.push(`- 所选权利要求：${md(result.selectedClaimId ?? "未选择")}`);
    lines.push(`- 定位规范化：${result.normalization}`);
    lines.push(`- 边界：${result.disclaimer}`, "");
    lines.push("| 权利要求 ID | 编号 | 类型 | 引用编号 | 修订 | 确认 |", "| --- | --- | --- | --- | ---: | --- |");
    for (const claim of result.claims) {
      lines.push(`| ${md(claim.id)} | ${md(claim.claimNumber)} | ${claim.kind} | ${md(claim.references?.join("、"))} | ${claim.revision} | ${md(reviewLabel(claim.confirmation))} |`);
    }
    lines.push("", "### 完整原文与候选分段", "");
    if (!result.segmentation) {
      lines.push("尚未满足显式选择和当前修订确认条件，未生成对照候选。", "");
    } else {
      lines.push(`完整原文：${md(result.segmentation.originalText)}`, "");
      lines.push(`候选边界数：${result.segmentation.boundaries.length}。偏移采用 UTF-16，start 包含、end 不包含。`, "");
      if (result.segmentation.candidates.length) {
        lines.push("| 候选 ID | 顺序 | start | end | 候选原文 | 来源 |", "| --- | ---: | ---: | ---: | --- | --- |");
        for (const element of result.segmentation.candidates) {
          lines.push(`| ${md(element.id)} | ${element.index} | ${element.start} | ${element.end} | ${md(element.text)} | ${md(element.source.id)} |`);
        }
      } else {
        lines.push("没有非空候选分段。");
      }
      lines.push("", "### 对照材料定位表", "");
      if (result.rows.length) {
        lines.push("| 候选要素 | 材料 | 状态 | 定位依据 | 材料原文 | 来源 | 复核 | 备注 |", "| --- | --- | --- | --- | --- | --- | --- | --- |");
        for (const row of result.rows) {
          lines.push(`| ${md(row.element.id)} | ${md(row.materialId)} | ${row.status} | ${md(row.basis)} | ${md(row.materialExcerpt)} | ${md(row.source?.id)} | ${md(reviewLabel(row.review))} | ${md(row.note)} |`);
        }
      } else {
        lines.push("没有对照定位行；这可能来自空候选、空材料或前置条件未满足。");
      }
      lines.push("");
    }
    if (result.procedure) renderProcedure(lines, result.procedure);
  }
  function imageMetadataValue(image, field) {
    if (!image) return field === "uri" ? "未提供" : "—";
    if (field === "dimensions") return `${image.width} × ${image.height}`;
    if (field === "source") return md(image.source.id);
    return md(image[field]);
  }
  function renderSignText(lines, side, sign) {
    lines.push(`| ${side} | ${md(sign.id)} | ${md(sign.text)} | ${sign.text?.trim() ? md(sign.text.normalize("NFKC")) : "—"} | ${sign.revision} | ${md(reviewLabel(sign.review))} |`);
  }
  function renderTrademark(lines, result) {
    lines.push("## 商标材料对比", "");
    lines.push(`- 边界：${result.disclaimer}`, "");
    lines.push("| 侧别 | 标识 ID | 文字原文 | NFKC 展示 | 修订 | 复核 |", "| --- | --- | --- | --- | ---: | --- |");
    renderSignText(lines, "left", result.left);
    renderSignText(lines, "right", result.right);
    lines.push("", "### 明确规范化文字结果", "");
    lines.push(`- 规范化步骤：${result.text.normalization.join(" → ")}`);
    lines.push(`- 左规范化值：${md(result.text.leftNormalized)}`);
    lines.push(`- 右规范化值：${md(result.text.rightNormalized)}`);
    lines.push(`- 文字相同性：${result.text.status}`);
    if (result.left.text?.trim() && result.right.text?.trim()) {
      const metrics = computeTrademarkTextMetrics(result.left.text, result.right.text);
      lines.push(`- 确定性字面度量（仅供参考，不替代混淆判断）：Levenshtein 编辑距离 ${metrics.levenshteinDistance}，归一化相似度 ${metrics.normalizedSimilarity}，最长公共子串「${md(metrics.longestCommonSubstring)}」，字符集 Jaccard ${metrics.jaccardCharSimilarity}`);
    }
    lines.push("");
    lines.push("### 商品/服务与分类版本", "");
    lines.push("| 侧别 | 项目 ID | 类别 | 分类版本 |", "| --- | --- | ---: | --- |");
    for (const item of result.classifications) {
      lines.push(`| ${item.side} | ${md(item.itemId)} | ${item.classNumber} | ${md(item.classificationVersion)} |`);
    }
    lines.push("");
    if (result.goodsRows.length) {
      lines.push("| 结果 | 类别 | 分类版本 | 左项目/描述 | 右项目/描述 | 来源 |", "| --- | ---: | --- | --- | --- | --- |");
      for (const row of result.goodsRows) {
        lines.push(`| ${row.kind} | ${row.classNumber} | ${md(row.classificationVersion)} | ${md(row.leftItemId)}：${md(row.leftDescription)} | ${md(row.rightItemId)}：${md(row.rightDescription)} | ${md(sourceIds(row.sources))} |`);
      }
    } else {
      lines.push("没有符合相同类别及相同分类版本前提的比较行；分类版本记录仍在上方完整保留。");
    }
    lines.push("", "### 图样元数据", "");
    lines.push("仅列示已提供图样的真实元数据，不生成图样内容判断。", "");
    lines.push("| 元数据 | 左图样 | 右图样 |", "| --- | --- | --- |");
    const imageMetadataRows = [
      ["URI", "uri"],
      ["MIME", "mimeType"],
      ["宽 × 高", "dimensions"],
      ["字节数", "byteLength"],
      ["SHA-256", "sha256"],
      ["来源", "source"]
    ];
    for (const [label, field] of imageMetadataRows) {
      lines.push(`| ${label} | ${imageMetadataValue(result.left.image, field)} | ${imageMetadataValue(result.right.image, field)} |`);
    }
    lines.push("");
  }
  function timelineRow(entry) {
    const event = entry.event;
    return `| ${md(event.id)} | ${md(event.workId)} | ${event.kind} | ${md(event.assertionKey)} | ${md(resolvedDateLabel(entry.occurredAt))} | ${md(resolvedDateLabel(entry.capturedAt))} | ${md(resolvedDateLabel(entry.recordedAt))} | ${md(sourceIds(event.sources))} | ${event.revision} | ${md(reviewLabel(event.review))} |`;
  }
  function renderWork(lines, result) {
    lines.push("## 作品证据时间线", "");
    lines.push(`- 边界：${result.disclaimer}`, "");
    if (result.entries.length) {
      lines.push("| 事件 ID | 作品 | 事件类型 | 主张键 | 事件时间 | 抓取时间 | 记录时间 | 来源 | 修订 | 复核 |", "| --- | --- | --- | --- | --- | --- | --- | --- | ---: | --- |");
      for (const entry of result.entries) lines.push(timelineRow(entry));
    } else {
      lines.push("未提供事件。");
    }
    lines.push("", "### 日期冲突并列项", "");
    if (result.conflicts.length) {
      lines.push("| 冲突 ID | 事件类型 | 事件与原始日期 |", "| --- | --- | --- |");
      for (const conflict of result.conflicts) {
        lines.push(`| ${md(conflict.id)} | ${conflict.kind} | ${md(conflict.dates.map((item) => `${item.eventId}=${item.raw}`).join("；"))} |`);
      }
    } else {
      lines.push("未识别到可排序日期之间的不相容冲突；未知日期不参与此判断。");
    }
    lines.push("", "### 最早的有来源主张", "");
    if (result.earliest.status === "answered" && result.earliest.assertion) {
      const assertion = result.earliest.assertion;
      lines.push(`- 事件：${md(assertion.eventId)}`);
      lines.push(`- 原始日期及精度：${md(dateLabel(assertion.date))}`);
      lines.push(`- 来源：${md(sourceIds(assertion.sources))}`);
    } else if (result.earliest.status === "ambiguous") {
      lines.push("多个主张在已声明日期精度下都可能最早，故不选定单项：", "");
      for (const candidate of result.earliest.candidates) {
        lines.push(`- ${md(candidate.eventId)}：${md(dateLabel(candidate.date))}；来源 ${md(sourceIds(candidate.sources))}`);
      }
    } else {
      lines.push("没有可排序的有来源日期主张。");
    }
    lines.push("", `- 因无来源而排除：${md(result.earliest.excludedUnsourcedEventIds.join("、"))}`);
    lines.push(`- 因日期未知而排除：${md(result.earliest.excludedUnknownDateEventIds.join("、"))}`, "");
  }
  function renderIpReviewMarkdown(input) {
    const qa = runIpQa(input);
    const title = input.kind === "patent" ? "专利权利要求来源核查" : input.kind === "trademark" ? "商标材料来源核查" : "作品证据来源核查";
    const lines = [
      `# ${title}报告`,
      "",
      "本报告仅呈现确定性材料处理、来源定位与人工复核状态，不构成法律意见。",
      ""
    ];
    if (input.kind === "patent") renderPatent(lines, input.result);
    else if (input.kind === "trademark") renderTrademark(lines, input.result);
    else renderWork(lines, input.result);
    renderQa(lines, qa);
    return lines.join("\n");
  }
  function insertIpReviewWorkProductMark(markdown, workProductMark) {
    const heading = `
${SOURCE_LIST_HEADING}
`;
    const index = markdown.indexOf(heading);
    if (index < 0 || index !== markdown.lastIndexOf(heading)) {
      throw new Error("报告必须且只能包含一个来源清单章节，无法放置成果标记");
    }
    const before = markdown.slice(0, index).replace(/\n+$/g, "");
    const after = markdown.slice(index + 1);
    return `${before}

${workProductMark.trim()}

${after}`;
  }

  // src/engine/workbook.ts
  function sheet(name, columns, rows) {
    return { name, columns, rows, stringAmountColumns: [] };
  }
  function procedureSheets(procedure) {
    const currentId = procedure.currentResponseDelivery.receiptId;
    const sheets = [
      sheet("答复与期限", ["类型", "ID", "内容修订", "状态", "generation", "采用版本", "关闭期限/来源"], [
        ...procedure.responseDeliveries.map((receipt) => [
          "response-delivery",
          receipt.id,
          receipt.contentRevision,
          receipt.id === currentId ? "current" : "historical",
          receipt.generationId,
          receipt.adoptedAmendmentVersionId ?? "none",
          receipt.closesDeadlineIds.join("|")
        ]),
        ...procedure.proceduralDeadlines.map((deadline) => [
          "deadline",
          deadline.id,
          procedure.currentReview.revision,
          deadline.responseClosureStatus,
          deadline.closedByResponseDeliveryId ?? null,
          null,
          deadline.resolvedSources.map((source) => `${source.sourceId}@${source.locator}#${source.sha256}`).join("|")
        ])
      ]),
      sheet("后续通知", ["ID", "标题", "内容修订", "接收时间", "登记时间", "来源"], procedure.subsequentNotices.map((notice) => [
        notice.id,
        notice.title,
        notice.contentRevision,
        notice.receivedAt,
        notice.registeredAt,
        notice.resolvedSources.map((source) => `${source.sourceId}@${source.locator}#${source.sha256}`).join("|")
      ]))
    ];
    const restorationDeadlines = procedure.proceduralDeadlines.filter((deadline) => deadline.status === "missed" || deadline.restoration);
    if (restorationDeadlines.length) {
      sheets.push(sheet("权利恢复", [
        "期限 ID",
        "原期限状态",
        "恢复 outcome",
        "requestedAt",
        "requestDueAt（人工可选）",
        "outcomeAt",
        "恢复来源",
        "回执引用",
        "说明",
        "final 恢复阻断"
      ], restorationDeadlines.map((deadline) => {
        const restoration = deadline.restoration;
        const notGranted = procedure.currentReview.finalDeliveryBlockers.includes(`RESTORATION_NOT_GRANTED:${deadline.id}`);
        return [
          deadline.id,
          deadline.status,
          restoration?.outcome ?? "not-requested",
          restoration?.resolvedRequestedAt.date.raw ?? null,
          restoration?.resolvedRequestDueAt.date.raw ?? null,
          restoration?.resolvedOutcomeAt.date.raw ?? null,
          restoration?.resolvedSources.map((source) => `${source.sourceId}@${source.locator}#${source.sha256}`).join("|") ?? null,
          restoration?.receiptReference ?? null,
          restoration?.note ?? null,
          notGranted ? `RESTORATION_NOT_GRANTED:${deadline.id}` : null
        ];
      })));
    }
    return sheets;
  }
  function buildIpCnWorkbook(kind, result, qa, sourceFingerprint) {
    const procedure = result.kind === "patent" ? result.procedure : void 0;
    const summary = sheet("核查摘要", ["字段", "值"], [
      ["kind", kind],
      ["sourceFingerprint", sourceFingerprint],
      ["issueCount", qa.issues.length],
      ["warningCount", qa.warnings.length],
      ["pendingReviewCount", qa.pendingReviewCount],
      ["contentRevision", procedure?.currentReview.revision ?? null],
      ["responseFingerprint", procedure?.responseFingerprint ?? null],
      ["responseDeliveryStatus", procedure?.currentResponseDelivery.status ?? null],
      ["adoptedAmendmentVersionId", procedure?.currentResponseDelivery.adoptedAmendmentVersionId ?? null],
      ["unclosedResponseDeadlineIds", procedure?.currentReview.unclosedResponseDeadlineIds.join("|") ?? null],
      ["imageSimilarity", kind === "trademark" ? "not-performed" : null],
      ["legalConclusion", "not-provided"],
      ["externalSubmissionByPack", false]
    ]);
    const qaSheet = sheet("QA", ["代码", "级别", "状态", "内容修订", "fingerprint"], qa.issues.map((issue4) => {
      const current = issue4;
      return [issue4.code, issue4.severity, current.status ?? null, current.revision ?? null, current.fingerprint ?? null];
    }));
    const domain = result.kind === "trademark" ? [sheet("商标比较", ["项目", "状态/数量"], [
      ["text", result.text.status],
      ["goodsRows", result.goodsRows.length],
      ["exactDescriptionRows", result.goodsRows.filter((row) => row.kind === "exact-description").length],
      ["sameClassIntersectionRows", result.goodsRows.filter((row) => row.kind === "same-class-intersection").length],
      ["leftImageSha256", result.left.image?.sha256 ?? null],
      ["rightImageSha256", result.right.image?.sha256 ?? null]
    ])] : result.kind === "work" ? [sheet("作品时间线", ["事件 ID", "类型", "日期精度", "可排序"], result.entries.map((entry) => [
      entry.event.id,
      entry.event.kind,
      entry.occurredAt.precision,
      entry.occurredAt.orderable
    ]))] : [sheet("专利对照", ["行 ID", "状态", "材料 ID", "复核状态"], result.rows.map((row) => [
      row.id,
      row.status,
      row.materialId,
      row.review.status
    ]))];
    return {
      format: "xlsx",
      artifactStage: "plan-only-no-file-created",
      sheets: [summary, qaSheet, ...domain, ...procedure ? procedureSheets(procedure) : []]
    };
  }

  // src/engine/claimQualityAudit.ts
  var VAGUE_TERMS = [
    { term: "大约/约/左右/大致", pattern: /大约|左右|大致|约(?=\d|为)/u, suggestion: "删除模糊副词，改为明确的数值范围（如“10℃至30℃”）或公差范围。" },
    { term: "较佳/优选/最好/例如/等", pattern: /较佳地?|优选地?|最好|例如|等等|诸如此类/u, suggestion: "权利要求中不得使用“优选/例如/等”造成保护范围不确定，请拆分为独立的从属权利要求限定具体方案。" },
    { term: "无基准程度词（高/低/大/小/厚/薄/快/慢）", pattern: /(?:较|很|极|超)(?:高|低|大|小|厚|薄|快|慢|强|弱|长|短)/u, suggestion: "补充明确的参照基准或量化数值区间（如“厚度为0.5mm~2.0mm”）。" },
    { term: "宣传性/纯效果用语", pattern: /显著提高|大幅降低|世界领先|节能环保|极大地|完美解决|最优性能/u, suggestion: "权利要求应限定实现该效果的具体技术特征（结构/连接/步骤），不应以技术效果替代技术特征。" }
  ];
  var UM_FORBIDDEN_PATTERNS = [
    { label: "方法/工艺/步骤", pattern: /一种[^，。]*?(?:方法|工艺|流程)|包括以下步骤|步骤[一二三四五1-9]/u, suggestion: "实用新型不保护方法，请删除方法权利要求或改申请发明专利。" },
    { label: "软件/算法/程序/存储介质", pattern: /计算机可读存储介质|计算机程序|软件模块|算法模型|神经网络训练|数据处理方法/u, suggestion: "实用新型不保护纯软件算法或存储介质，请改写为具体硬件结构连接关系（如传感器、控制电路板、执行器及机械连接）或改申请发明专利。" },
    { label: "无固定形状物质/配方/组合物", pattern: /配方|组合物|水溶液|溶液配比|粉末混合物|气体混合|质量百分比为/u, suggestion: "实用新型仅保护具有确定形状、构造的产品，无固定形状物质或化学配方请改申请发明专利。" }
  ];
  function extractSaidReferences(text) {
    const matches = text.match(/所述([\u4e00-\u9fffA-Za-z0-9]{2,10}?)(?=[，。；：、的与和及在被向从对由通过包括设具位连])/gu) ?? [];
    return [...new Set(matches.map((m) => m.slice(2).trim()).filter((t) => t.length >= 2))];
  }
  function extractSubjectTheme(text) {
    const indep = /^\d+\.\s*一种([^，。；]+?)(?:，|。)/u.exec(text.trim());
    if (indep?.[1]) return indep[1].trim();
    const dep = /^\d+\.\s*根据权利要求[^，。]+?所述的([^，。；]+?)(?:，|。)/u.exec(text.trim());
    if (dep?.[1]) return dep[1].trim();
    return void 0;
  }
  function auditPatentClaimSet(filingType, claims) {
    const findings = [];
    const byNum = /* @__PURE__ */ new Map();
    for (const c of claims) byNum.set(c.claimNumber, c);
    const multiDepNumbers = new Set(claims.filter((c) => c.dependsOn.length > 1).map((c) => c.claimNumber));
    const ancestorTextFor = (claim) => {
      const visited = /* @__PURE__ */ new Set();
      const stack = [...claim.dependsOn];
      const parts = [];
      while (stack.length > 0) {
        const n = stack.pop();
        if (visited.has(n)) continue;
        visited.add(n);
        const parent = byNum.get(n);
        if (parent) {
          parts.push(parent.text);
          for (const grand of parent.dependsOn) stack.push(grand);
        }
      }
      return parts.join("\n");
    };
    for (const claim of claims) {
      const text = claim.text.trim();
      if (claim.kind === "independent" && !/其特征在于/u.test(text)) {
        findings.push({
          claimNumber: claim.claimNumber,
          rule: "RULE_21_TWO_PART_FORM",
          severity: "warning",
          message: `独立权利要求 ${claim.claimNumber} 未使用“其特征在于”划界，缺少前序部分与特征部分的区分。`,
          suggestion: "按专利法实施细则第21条，将与最接近现有技术共有的必要技术特征写入前序部分，将区别技术特征写入“其特征在于”之后的特征部分。"
        });
      }
      for (const rule of VAGUE_TERMS) {
        const m = rule.pattern.exec(text);
        if (m) {
          findings.push({
            claimNumber: claim.claimNumber,
            rule: rule.term.includes("宣传") ? "NON_TECHNICAL_EFFECT" : "PATENT_LAW_26_4_CLARITY",
            severity: "warning",
            matchedTerm: m[0],
            message: `权利要求 ${claim.claimNumber} 包含不规范或模糊用语「${m[0]}」（${rule.term}），可能引发专利法第26条第4款审查意见。`,
            suggestion: rule.suggestion
          });
        }
      }
      if (claim.kind === "dependent" && claim.dependsOn.length > 1) {
        const hitsMulti = claim.dependsOn.filter((n) => multiDepNumbers.has(n));
        if (hitsMulti.length > 0) {
          findings.push({
            claimNumber: claim.claimNumber,
            rule: "RULE_22_MULTI_DEP",
            severity: "error",
            message: `多项从属权利要求 ${claim.claimNumber} 引用了多项从属权利要求 ${hitsMulti.join("、")}，违反专利法实施细则第22条。`,
            suggestion: "修改引用关系，使多项从属权利要求仅择一引用在先的独立权利要求或单项从属权利要求。"
          });
        }
        if (!/任一项/u.test(text) && !/或/u.test(text)) {
          findings.push({
            claimNumber: claim.claimNumber,
            rule: "RULE_22_MULTI_DEP",
            severity: "warning",
            message: `多项从属权利要求 ${claim.claimNumber} 应以择一方式引用（如“权利要求1或2中任一项”）。`,
            suggestion: "将引用语规范为“根据权利要求X或Y中任一项所述的……”。"
          });
        }
      }
      if (claim.kind === "dependent" && claim.dependsOn.length > 0) {
        const parent = byNum.get(claim.dependsOn[0]);
        const parentTheme = parent ? extractSubjectTheme(parent.text) : void 0;
        const currentTheme = extractSubjectTheme(text);
        if (parentTheme && currentTheme && parentTheme !== currentTheme) {
          findings.push({
            claimNumber: claim.claimNumber,
            rule: "THEME_CONSISTENCY",
            severity: "warning",
            message: `从属权利要求 ${claim.claimNumber} 主题名称「${currentTheme}」与所引用权利要求 ${parent.claimNumber} 主题名称「${parentTheme}」不一致。`,
            suggestion: `将权利要求 ${claim.claimNumber} 的主题名称统一为「${parentTheme}」。`
          });
        }
      }
      const priorContext = ancestorTextFor(claim);
      for (const refTerm of extractSaidReferences(text)) {
        const firstSaidPos = text.indexOf(`所述${refTerm}`);
        const beforeSaid = firstSaidPos >= 0 ? text.slice(0, firstSaidPos) : "";
        const introducedInPrior = priorContext.includes(refTerm);
        const introducedEarlierInSame = beforeSaid.includes(refTerm);
        if (!introducedInPrior && !introducedEarlierInSame) {
          findings.push({
            claimNumber: claim.claimNumber,
            rule: "ANTECEDENT_BASIS",
            severity: "warning",
            matchedTerm: `所述${refTerm}`,
            message: `权利要求 ${claim.claimNumber} 中的「所述${refTerm}」在当前权利要求前文及所引用的在先权利要求中未见引入，存在缺乏引用基础（专利法第26条第4款）风险。`,
            suggestion: `请先在独立权利要求或前文中引入「${refTerm}」，或去掉首次出现处的“所述”。`
          });
        }
      }
      if (filingType === "utility-model") {
        for (const forbidden of UM_FORBIDDEN_PATTERNS) {
          const m = forbidden.pattern.exec(text);
          if (m) {
            findings.push({
              claimNumber: claim.claimNumber,
              rule: "UTILITY_MODEL_SUBJECT",
              severity: "error",
              matchedTerm: m[0],
              message: `实用新型权利要求 ${claim.claimNumber} 命中非适格客体特征「${m[0]}」（${forbidden.label}），不符合专利法第2条第3款关于产品形状、构造的规定。`,
              suggestion: forbidden.suggestion
            });
          }
        }
      }
    }
    const errorCount = findings.filter((f) => f.severity === "error").length;
    const warningCount = findings.filter((f) => f.severity === "warning").length;
    const qaIssues = findings.map((f, idx) => ({
      id: `claim-audit:${f.claimNumber}:${f.rule}:${idx}`,
      code: f.rule,
      severity: f.severity,
      message: `${f.message} 建议：${f.suggestion}`
    }));
    return {
      passed: errorCount === 0,
      errorCount,
      warningCount,
      findings,
      qaIssues
    };
  }

  // src/engine/ipSpecialFilingRenderers.ts
  function renderDesignDraft(input, missing, qaIssues) {
    const creators = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
    const points = input.innovationPoints ?? [];
    const views = input.drawingsList?.length ? input.drawingsList : ["主视图", "后视图", "左视图", "右视图", "俯视图", "仰视图", "立体图"];
    const applicationDocument = [
      "# 外观设计专利请求书（草稿）",
      "",
      "> 注：外观设计专利不适用权利要求书，保护范围以表示在图片或者照片中的该产品的外观设计为准，简要说明用于解释图片或者照片。",
      "",
      "## 一、使用外观设计的产品名称",
      `- **产品名称**：${input.title}`,
      "",
      "## 二、申请人与设计人",
      ...partyBlock(input.applicant, missing),
      `- **设计人**：${creators.length ? creators.join("、") : fieldOrPlaceholder(void 0, "设计人姓名", missing)}`
    ].join("\n");
    const specificationOrBrief = [
      "# 外观设计简要说明",
      "",
      `1. **本外观设计产品的名称**：${input.title}。`,
      `2. **本外观设计产品的用途**：${fieldOrPlaceholder(input.designUse, "外观设计产品用途", missing)}。`,
      `3. **本外观设计产品的设计要点**：${points.length ? points.map((p) => `${p.title}（${p.description}）`).join("；") : fieldOrPlaceholder(void 0, "设计要点（形状/图案/色彩结合）", missing)}。`,
      `4. **最能表明设计要点的图片或照片**：${input.designMainView?.trim() || "立体图（【待核对】）"}。`,
      `5. **色彩保护声明**：${input.designClaimColor ? "请求保护色彩。" : "未单独声明请求保护色彩（如需保护请勾选）。"}`,
      "",
      "## 视图清单核查",
      ...views.map((v, i) => `- 视图 ${i + 1}：${v}`)
    ].join("\n");
    const checklist = [
      "外观设计专利请求书",
      "外观设计图片或照片（六面正投影视图 + 立体图/使用状态参考图，尺寸 3cm×8cm 至 15cm×22cm）",
      "外观设计简要说明",
      "专利代理委托书（如委托代理机构）"
    ];
    return {
      schemaVersion: 1,
      filingType: "design",
      filingTypeLabel: TYPE_LABELS.design,
      title: input.title,
      claimsApplicable: false,
      applicationDocument,
      claims: [],
      specificationOrBrief,
      combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}

${applicationDocument}

---

${specificationOrBrief}`,
      checklist,
      missingFields: [...new Set(missing)],
      qaIssues,
      disclaimer: IP_FILING_DISCLAIMER
    };
  }
  function renderPlantVarietyDraft(input, missing, qaIssues) {
    const breeders = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
    const dusRows = input.plantDusDifferences ?? [];
    if (dusRows.length === 0) {
      qaIssues.push({
        id: "plant:missing-dus",
        code: "DUS_COMPARISON_MISSING",
        severity: "warning",
        message: "未提供与近似品种的 DUS（特异性、一致性、稳定性）性状对比数据，请补充至少一项明显区别性状。"
      });
    }
    const applicationDocument = [
      "# 植物新品种权申请书（草稿）",
      "",
      "> 注：植物新品种权不适用专利权利要求书，审查核心为新颖性、特异性（D）、一致性（U）、稳定性（S）及适当命名。",
      "",
      "## 一、品种基本信息",
      `- **申请品种暂定名称**：${input.title}`,
      `- **所属属或者种（中文名）**：${fieldOrPlaceholder(input.plantSpeciesCn, "植物属/种中文名", missing)}`,
      `- **所属属或者种（拉丁学名）**：${fieldOrPlaceholder(input.plantSpeciesLatin, "植物属/种拉丁学名", missing)}`,
      `- **培育人**：${breeders.length ? breeders.join("、") : fieldOrPlaceholder(void 0, "培育人姓名", missing)}`,
      "",
      "## 二、申请人信息",
      ...partyBlock(input.applicant, missing)
    ].join("\n");
    const specificationOrBrief = [
      "# 植物新品种说明书与技术问卷摘要",
      "",
      "## 一、育种过程与亲本系谱",
      `- **育种方法**：${fieldOrPlaceholder(input.plantBreedingMethod, "育种方法（杂交/诱变/选择等）", missing)}`,
      `- **亲本来源及系谱**：${fieldOrPlaceholder(input.plantParentage, "亲本系谱与选育世代", missing)}`,
      "",
      "## 二、特异性、一致性与稳定性（DUS）对比说明",
      `- **对照近似品种**：${fieldOrPlaceholder(input.plantReferenceVariety, "对照近似品种名称", missing)}`,
      "",
      "| 对比性状 | 近似品种表达状态 | 申请品种表达状态 |",
      "|----------|------------------|------------------|",
      ...dusRows.length ? dusRows.map((r) => `| ${r.trait} | ${r.referenceState} | ${r.candidateState} |`) : ["| 【待补充：关键形态/生理性状】 | 【待补充】 | 【待补充】 |"],
      "",
      "## 三、主要创新特征与适应区域",
      ...input.innovationPoints?.length ? input.innovationPoints.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`) : ["【待补充：品种主要农艺/林艺特征及适宜种植区域】"]
    ].join("\n");
    return {
      schemaVersion: 1,
      filingType: "plant-variety",
      filingTypeLabel: TYPE_LABELS["plant-variety"],
      title: input.title,
      claimsApplicable: false,
      applicationDocument,
      claims: [],
      specificationOrBrief,
      combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}

${applicationDocument}

---

${specificationOrBrief}`,
      checklist: [
        "植物新品种权申请书",
        "植物新品种说明书（含育种过程、系谱、DUS 对比）",
        "对应属/种的官方技术问卷",
        "品种彩色照片（植株、花/果/穗及与近似品种对照图）",
        "按审批机关通知提交繁殖材料用于 DUS 测试"
      ],
      missingFields: [...new Set(missing)],
      qaIssues,
      disclaimer: IP_FILING_DISCLAIMER
    };
  }
  function renderIcLayoutDraft(input, missing, qaIssues) {
    const creators = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
    if (input.icFirstCommercialUseAt && input.icCompletedAt && input.icFirstCommercialUseAt < input.icCompletedAt) {
      qaIssues.push({
        id: "ic:commercial-before-complete",
        code: "IC_COMMERCIAL_USE_BEFORE_COMPLETION",
        severity: "error",
        message: `首次商业利用日（${input.icFirstCommercialUseAt}）早于创作完成日（${input.icCompletedAt}），请核对日期。`
      });
    }
    const applicationDocument = [
      "# 集成电路布图设计登记申请表（草稿）",
      "",
      "> 注：集成电路布图设计专有权不适用权利要求书；须在世界任何地方首次商业利用之日起 **2 年内** 提出登记申请。",
      "",
      "## 一、布图设计基本信息",
      `- **布图设计名称**：${input.title}`,
      `- **创作者**：${creators.length ? creators.join("、") : fieldOrPlaceholder(void 0, "创作者姓名", missing)}`,
      `- **创作完成日**：${fieldOrPlaceholder(input.icCompletedAt, "创作完成日期（YYYY-MM-DD）", missing)}`,
      `- **首次商业利用日**：${input.icFirstCommercialUseAt?.trim() || "尚未商业利用 / 【待核对】"}`,
      "",
      "## 二、申请人信息",
      ...partyBlock(input.applicant, missing)
    ].join("\n");
    const specificationOrBrief = [
      "# 集成电路布图设计简要说明",
      "",
      `- **采用工艺/技术节点**：${fieldOrPlaceholder(input.icProcessNode, "制造工艺与节点（如 CMOS 28nm）", missing)}`,
      `- **集成电路结构与功能**：${fieldOrPlaceholder(input.icFunctionSummary, "芯片结构与主要电子功能说明", missing)}`,
      "",
      "## 独创性设计要点",
      ...input.innovationPoints?.length ? input.innovationPoints.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`) : ["【待补充：布图设计的三维配置独创性说明】"]
    ].join("\n");
    return {
      schemaVersion: 1,
      filingType: "ic-layout",
      filingTypeLabel: TYPE_LABELS["ic-layout"],
      title: input.title,
      claimsApplicable: false,
      applicationDocument,
      claims: [],
      specificationOrBrief,
      combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}

${applicationDocument}

---

${specificationOrBrief}`,
      checklist: [
        "集成电路布图设计登记申请表",
        "布图设计复制件或图样（至少放大 20 倍的纸件或 GDSII/OASIS 电子文件）",
        "布图设计简要说明",
        "若已投入商业利用，须提交含有该布图设计的集成电路样品 4 件"
      ],
      missingFields: [...new Set(missing)],
      qaIssues,
      disclaimer: IP_FILING_DISCLAIMER
    };
  }
  function renderTrademarkDraft(input, missing, qaIssues) {
    const classes = input.trademarkClasses ?? [];
    if (classes.length === 0) {
      missing.push("尼斯分类类别及商品/服务项目");
      qaIssues.push({
        id: "tm:no-classes",
        code: "TRADEMARK_CLASSES_MISSING",
        severity: "warning",
        message: "未指定尼斯分类（1-45类）及规范商品/服务项目，请补充后提交。"
      });
    }
    const typeText = input.trademarkType === "collective" ? "集体商标" : input.trademarkType === "certification" ? "证明商标" : "普通商标";
    const applicationDocument = [
      "# 商标注册申请书（草稿）",
      "",
      "> 注：商标注册申请不适用专利权利要求书，核心为显著性标志、申请人主体资格及《类似商品和服务区分表》规范项目。",
      "",
      "## 一、申请人信息",
      ...partyBlock(input.applicant, missing),
      "",
      "## 二、商标标志信息",
      `- **商标类型**：${typeText}`,
      `- **商标名称/文字要素**：${input.trademarkSignText?.trim() || input.title}`,
      `- **商标说明（构成要素/设计含义/是否指定颜色）**：${fieldOrPlaceholder(input.trademarkSignDescription, "商标构成要素及含义说明", missing)}`
    ].join("\n");
    const specificationOrBrief = [
      "# 指定商品/服务项目清单（尼斯分类）",
      "",
      "| 类别 | 规范商品/服务项目 |",
      "|------|-------------------|",
      ...classes.length ? classes.map((c) => `| 第 ${c.classNumber} 类 | ${c.goodsOrServices.join("；")} |`) : ["| 【待补充：1-45类】 | 【待补充：按《类似商品和服务区分表》填写，每类默认 10 项】 |"]
    ].join("\n");
    return {
      schemaVersion: 1,
      filingType: "trademark",
      filingTypeLabel: TYPE_LABELS.trademark,
      title: input.title,
      claimsApplicable: false,
      applicationDocument,
      claims: [],
      specificationOrBrief,
      combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}

${applicationDocument}

---

${specificationOrBrief}`,
      checklist: [
        "商标注册申请书",
        "清晰商标图样（JPG，400×400 至 1500×1500 像素；指定颜色须提交彩色图样）",
        "申请人主体资格证明文件（营业执照/身份证复印件）",
        "商标代理委托书（如委托代理机构）",
        "优先权证明文件（如主张优先权）"
      ],
      missingFields: [...new Set(missing)],
      qaIssues,
      disclaimer: IP_FILING_DISCLAIMER
    };
  }
  function renderCopyrightDraft(input, missing, qaIssues) {
    const isSoftware = input.copyrightKind === "software";
    const creators = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
    const acqLabel = input.rightsAcquisition === "assigned" ? "受让取得" : input.rightsAcquisition === "inherited" ? "继承取得" : "原始取得";
    const applicationDocument = [
      `# ${isSoftware ? "计算机软件著作权登记申请表" : "作品著作权登记申请表"}（草稿）`,
      "",
      "> 注：著作权自创作完成之日起自动产生，登记不适用专利权利要求书，核心为独创性表达、权属证明与鉴别材料。",
      "",
      "## 一、作品/软件基本信息",
      `- **${isSoftware ? "软件全称" : "作品名称"}**：${input.title}`,
      ...isSoftware ? [`- **版本号**：${input.softwareVersion?.trim() || "V1.0"}`] : [`- **作品类别**：${fieldOrPlaceholder(input.workCategory, "作品类别（文字/美术/摄影/视听/图形等）", missing)}`],
      `- **创作/开发完成日期**：${fieldOrPlaceholder(input.workCompletedAt, "创作完成日期（YYYY-MM-DD）", missing)}`,
      `- **首次发表状态与日期**：${input.workFirstPublishedAt?.trim() ? `已发表（${input.workFirstPublishedAt}，${input.workFirstPublishedPlace?.trim() || "地点待补充"}）` : "未发表 / 【待确认】"}`,
      `- **作者/开发者**：${creators.length ? creators.join("、") : fieldOrPlaceholder(void 0, "作者/开发者名称", missing)}`,
      `- **权利取得方式**：${acqLabel}`,
      "",
      "## 二、著作权人信息",
      ...partyBlock(input.applicant, missing)
    ].join("\n");
    const specificationOrBrief = isSoftware ? [
      "# 软件鉴别材料与技术特点说明",
      "",
      `- **开发硬件与运行环境**：${fieldOrPlaceholder(input.softwareHardwareEnv, "开发/运行硬件及操作系统环境", missing)}`,
      `- **开发工具与编程语言**：${fieldOrPlaceholder(input.softwareDevTools, "编程语言与开发工具", missing)}`,
      "",
      "## 主要功能与技术特点",
      ...input.innovationPoints?.length ? input.innovationPoints.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`) : ["【待补充：软件核心功能模块及技术特点】"]
    ].join("\n") : [
      "# 作品创作说明书",
      "",
      "## 创作目的、过程与独创性说明",
      ...input.innovationPoints?.length ? input.innovationPoints.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`) : ["【待补充：作品创作背景、过程及独创性表达说明】"]
    ].join("\n");
    return {
      schemaVersion: 1,
      filingType: "copyright",
      filingTypeLabel: TYPE_LABELS.copyright,
      title: input.title,
      claimsApplicable: false,
      applicationDocument,
      claims: [],
      specificationOrBrief,
      combinedMarkdown: `> **免责声明**：${IP_FILING_DISCLAIMER}

${applicationDocument}

---

${specificationOrBrief}`,
      checklist: isSoftware ? [
        "计算机软件著作权登记申请表",
        "程序鉴别材料（源程序前 30 页与后 30 页，每页不少于 50 行；不足 60 页提交全部）",
        "文档鉴别材料（用户手册/设计说明书前 30 页与后 30 页）",
        "著作权人身份证明及权属证明（合作/委托开发协议，如适用）"
      ] : [
        "作品著作权登记申请表",
        "作品样本（电子件或纸件）",
        "作品说明书（阐述创作目的、过程、独创性）",
        "权利归属证明及申请人身份证明"
      ],
      missingFields: [...new Set(missing)],
      qaIssues,
      disclaimer: IP_FILING_DISCLAIMER
    };
  }

  // src/engine/ipFilingDraft.ts
  var IP_FILING_DISCLAIMER = "本申请书与权利要求书草稿依据用户提供材料与创新发明点生成，仅供申请人及专利/商标/版权代理师审阅、修改与补充，不构成正式法律意见或官方授权保证。";
  var TYPE_LABELS = {
    invention: "发明专利",
    "utility-model": "实用新型专利",
    design: "外观设计专利",
    "plant-variety": "植物新品种权",
    "ic-layout": "集成电路布图设计专有权",
    trademark: "商标注册",
    copyright: "著作权登记"
  };
  var METHOD_HINT_RE = /方法|步骤|算法|流程|软件程序|控制逻辑|数据处理|计算模型/u;
  function fieldOrPlaceholder(value, label, missing) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
    missing.push(label);
    return `【待补充：${label}】`;
  }
  function partyBlock(applicant, missing) {
    return [
      `- **申请人名称**：${fieldOrPlaceholder(applicant?.name, "申请人名称", missing)}`,
      `- **证件/统一社会信用代码**：${fieldOrPlaceholder(applicant?.idNumber, "申请人证件号或信用代码", missing)}`,
      `- **国籍/注册地**：${applicant?.nationality?.trim() || "中国"}`,
      `- **联系地址**：${fieldOrPlaceholder(applicant?.address, "申请人联系地址", missing)}`,
      `- **联系人及电话**：${fieldOrPlaceholder(applicant?.contact, "联系人及电话", missing)}`
    ];
  }
  function buildPatentClaims(filingType, title, points, priorArtSharedFeatures, includeMultiSubjectPortfolio, qaIssues) {
    const normalized = points.length > 0 ? points : [{ title: "核心技术方案", description: "【待补充：请提供具体技术特征与连接/步骤关系】", isCore: true, layer: "essential" }];
    const corePoints = normalized.filter((p) => p.isCore || p.layer === "essential");
    const effectiveCore = corePoints.length > 0 ? corePoints : [normalized[0]];
    const dependentPoints = normalized.filter((p) => !effectiveCore.includes(p));
    const tierOrder = { "structural-detail": 1, "parameter-range": 2, synergy: 3 };
    const sortedDependents = [...dependentPoints].sort((a, b) => (tierOrder[a.layer ?? ""] ?? 2) - (tierOrder[b.layer ?? ""] ?? 2));
    const claims = [];
    const coreText = effectiveCore.map((p) => `${p.title}，${p.description}`).join("；");
    if (filingType === "utility-model") {
      for (const point of normalized) {
        if (point.category === "method" || METHOD_HINT_RE.test(`${point.title} ${point.description}`)) {
          qaIssues.push({
            id: `um-subject-matter:${point.title}`,
            code: "UTILITY_MODEL_METHOD_RISK",
            severity: "warning",
            message: `创新点「${point.title}」包含方法/算法/流程类描述；实用新型仅保护产品的形状、构造或其结合，建议改写为硬件结构特征（如壳体、传感器、控制电路板及其连接关系）或改申请发明专利。`
          });
        }
      }
    }
    const bareTitle = title.replace(/^一种/u, "").trim() || title;
    const preambleText = priorArtSharedFeatures.filter((s) => s.trim()).join("；");
    const isMethodPrimary = filingType === "invention" && (effectiveCore.every((p) => p.category === "method") || /方法$/u.test(bareTitle));
    const claim1Text = preambleText ? `1. 一种${bareTitle}，包括${preambleText}，其特征在于，还包括：${coreText}。` : `1. 一种${bareTitle}，其特征在于，包括：${coreText}。`;
    claims.push({
      claimNumber: 1,
      kind: "independent",
      subjectMatter: isMethodPrimary ? "method" : "product",
      dependsOn: [],
      preamble: preambleText || void 0,
      characterizingPart: coreText,
      text: claim1Text
    });
    sortedDependents.forEach((point, idx) => {
      const claimNumber = idx + 2;
      const rawDeps = (point.dependsOnIndex ?? [1]).filter((n) => Number.isInteger(n) && n >= 1 && n < claimNumber);
      const deps = rawDeps.length > 0 ? [...new Set(rawDeps)].sort((a, b) => a - b) : [1];
      const parentIsMulti = deps.length > 1 && deps.some((parentNum) => {
        const parent = claims.find((c) => c.claimNumber === parentNum);
        return (parent?.dependsOn.length ?? 0) > 1;
      });
      if (parentIsMulti) {
        qaIssues.push({
          id: `claim-multi-on-multi:${claimNumber}`,
          code: "MULTIPLE_DEPENDENT_ON_MULTIPLE",
          severity: "warning",
          message: `权利要求 ${claimNumber} 引用了多项从属权利要求，存在违反专利法实施细则第22条风险，已自动调整为引用权利要求 1。`
        });
      }
      const safeDeps = parentIsMulti ? [1] : deps;
      const depPhrase = safeDeps.length === 1 ? `根据权利要求${safeDeps[0]}所述的${bareTitle}` : `根据权利要求${safeDeps.join("或")}中任一项所述的${bareTitle}`;
      claims.push({
        claimNumber,
        kind: "dependent",
        subjectMatter: isMethodPrimary ? "method" : "product",
        dependsOn: safeDeps,
        characterizingPart: `${point.title}：${point.description}`,
        text: `${claimNumber}. ${depPhrase}，其特征在于，${point.title}，${point.description}。`
      });
    });
    if (filingType === "invention" && includeMultiSubjectPortfolio) {
      const methodPoints = normalized.filter((p) => p.category === "method");
      const primaryCount = claims.length;
      if (isMethodPrimary || methodPoints.length > 0) {
        let methodRangeStart = 1;
        let methodRangeEnd = primaryCount;
        if (!isMethodPrimary && methodPoints.length > 0) {
          const methodClaimNum = claims.length + 1;
          methodRangeStart = methodClaimNum;
          methodRangeEnd = methodClaimNum;
          claims.push({
            claimNumber: methodClaimNum,
            kind: "independent",
            subjectMatter: "method",
            dependsOn: [],
            characterizingPart: methodPoints.map((p) => `${p.title}：${p.description}`).join("；"),
            text: `${methodClaimNum}. 一种应用于权利要求1所述${bareTitle}的工作方法，其特征在于，包括步骤：${methodPoints.map((p) => `${p.title}，${p.description}`).join("；")}。`
          });
        }
        const rangeRef = methodRangeStart === methodRangeEnd ? `权利要求${methodRangeStart}` : `权利要求${methodRangeStart}至${methodRangeEnd}中任一项`;
        if (isMethodPrimary) {
          const apparatusNum = claims.length + 1;
          claims.push({
            claimNumber: apparatusNum,
            kind: "independent",
            subjectMatter: "system",
            dependsOn: [],
            text: `${apparatusNum}. 一种${bareTitle.replace(/方法$/u, "")}装置，其特征在于，包括与${rangeRef}所述方法各步骤一一对应的功能处理模块，用于执行${rangeRef}所述的方法。`
          });
        }
        const deviceNum = claims.length + 1;
        claims.push({
          claimNumber: deviceNum,
          kind: "independent",
          subjectMatter: "device",
          dependsOn: [],
          text: `${deviceNum}. 一种电子设备，包括存储器和处理器，其特征在于，所述存储器存储有可在处理器上运行的计算机程序，所述处理器执行所述计算机程序时实现${rangeRef}所述的方法。`
        });
        const mediumNum = claims.length + 1;
        claims.push({
          claimNumber: mediumNum,
          kind: "independent",
          subjectMatter: "medium",
          dependsOn: [],
          text: `${mediumNum}. 一种计算机可读存储介质，其特征在于，其上存储有计算机程序，所述计算机程序被处理器执行时实现${rangeRef}所述的方法。`
        });
      }
    }
    return claims;
  }
  function renderPatentDraft(input, missing, qaIssues) {
    const filingType = input.filingType;
    const label = TYPE_LABELS[filingType];
    const points = input.innovationPoints ?? [];
    if (points.length === 0) {
      missing.push("创新发明点列表（innovationPoints）");
      qaIssues.push({
        id: "patent:no-points",
        code: "INNOVATION_POINTS_MISSING",
        severity: "warning",
        message: "未提供具体创新发明点，已生成占位框架，请补充核心技术特征。"
      });
    }
    const claims = buildPatentClaims(
      filingType,
      input.title,
      points,
      input.priorArtSharedFeatures ?? [],
      input.includeMultiSubjectPortfolio !== false,
      qaIssues
    );
    const claimQualityAudit = auditPatentClaimSet(filingType, claims);
    qaIssues.push(...claimQualityAudit.qaIssues);
    const inventors = input.inventorsOrCreators?.filter((s) => s.trim()) ?? [];
    const applicationDocument = [
      `# ${label}请求书（草稿）`,
      "",
      "## 一、发明创造名称",
      `- **名称**：${input.title}`,
      "",
      "## 二、申请人信息",
      ...partyBlock(input.applicant, missing),
      "",
      "## 三、发明人信息",
      `- **发明人**：${inventors.length ? inventors.join("、") : fieldOrPlaceholder(void 0, "发明人姓名", missing)}`,
      "",
      "## 四、代理与审查声明",
      `- **专利代理机构**：${input.agentInfo?.trim() || "自行办理 / 【待补充：代理机构名称及代码】"}`,
      ...filingType === "invention" ? ["- **实质审查请求**：建议在申请同时或自申请日起 3 年内提出实质审查请求", "- **提前公布声明**：【待确认：是否请求提前公布】"] : ["- **客体确认**：仅就产品形状、构造或其结合提出实用新型保护请求"]
    ].join("\n");
    const claimsDocument = [
      `# 权利要求书（${label}）`,
      "",
      ...claims.map((c) => `${c.text}
`)
    ].join("\n");
    const effects = points.filter((p) => p.technicalEffect?.trim()).map((p, i) => `${i + 1}. 针对「${p.title}」：${p.technicalEffect.trim()}`);
    const specificationOrBrief = [
      `# 说明书（${label}）`,
      "",
      "## 技术领域",
      input.technicalField?.trim() || `本发明创造涉及【待补充：所属技术领域】，具体涉及一种${input.title}。`,
      "",
      "## 背景技术",
      input.backgroundSummary?.trim() || "【待补充：现有技术方案及存在的具体缺陷】",
      "",
      "## 发明内容",
      `### 要解决的技术问题`,
      input.problemToSolve?.trim() || "【待补充：针对上述现有技术不足，本发明创造旨在解决的技术问题】",
      "",
      "### 技术方案",
      ...points.map((p, i) => `${i + 1}. **${p.title}**：${p.description}`),
      "",
      "### 有益效果",
      ...effects.length ? effects : ["【待补充：结合各技术特征说明相对于现有技术的有益技术效果】"],
      "",
      "## 附图说明",
      ...input.drawingsList?.length ? input.drawingsList.map((d, i) => `- 图${i + 1}：${d}`) : ["- 【待补充：各附图名称及附图标记说明】"],
      "",
      "## 具体实施方式",
      input.embodimentNotes?.trim() || "【待补充：结合附图详细描述至少一个完整可实施的具体实施例】",
      "",
      "## 说明书摘要",
      `本申请公开了一种${input.title}，包括${points.map((p) => p.title).join("、") || "核心技术方案"}，能够有效解决${input.problemToSolve?.trim() || "现有技术问题"}。`
    ].join("\n");
    const checklist = [
      `${label}请求书`,
      "权利要求书（独立权利要求 + 从属权利要求）",
      "说明书及说明书摘要",
      filingType === "utility-model" ? "说明书附图（实用新型必须提交）及摘要附图" : "说明书附图（如有）及摘要附图",
      "费用减缴请求书及证明（如适用）",
      "专利代理委托书（如委托代理机构）"
    ];
    const auditReportLines = [
      "## 权利要求书代理师级质检摘要",
      `- **法条合规状态**：${claimQualityAudit.passed ? "无阻断性法条错误" : `发现 ${claimQualityAudit.errorCount} 项阻断性错误`}（提示/警告 ${claimQualityAudit.warningCount} 项）`,
      ...claimQualityAudit.findings.length ? claimQualityAudit.findings.map((f) => `- [权利要求 ${f.claimNumber} · ${f.rule} · ${f.severity}] ${f.message}（修改建议：${f.suggestion}）`) : ["- 未检出专利法第26条第4款模糊用语、细则第21条划界缺陷、细则第22条多引多、引用基础缺失或客体违规问题。"]
    ];
    const combinedMarkdown = [
      `> **免责声明**：${IP_FILING_DISCLAIMER}`,
      "",
      applicationDocument,
      "",
      "---",
      "",
      claimsDocument,
      "",
      ...auditReportLines,
      "",
      "---",
      "",
      specificationOrBrief
    ].join("\n");
    return {
      schemaVersion: 1,
      filingType,
      filingTypeLabel: label,
      title: input.title,
      claimsApplicable: true,
      applicationDocument,
      claimsDocument,
      claims,
      claimQualityAudit,
      specificationOrBrief,
      combinedMarkdown,
      checklist,
      missingFields: [...new Set(missing)],
      qaIssues,
      disclaimer: IP_FILING_DISCLAIMER
    };
  }
  function generateIpFilingDraft(raw) {
    if (!raw || typeof raw !== "object") throw new Error("知识产权申请起草输入必须是对象");
    const title = String(raw.title ?? "").trim();
    if (!title) throw new Error("申请名称（title）不能为空");
    if (!(raw.filingType in TYPE_LABELS)) {
      throw new Error(`不支持的知识产权申请类型：${String(raw.filingType)}`);
    }
    const input = { ...raw, title };
    const missing = [];
    const qaIssues = [];
    switch (input.filingType) {
      case "invention":
      case "utility-model":
        return renderPatentDraft(input, missing, qaIssues);
      case "design":
        return renderDesignDraft(input, missing, qaIssues);
      case "plant-variety":
        return renderPlantVarietyDraft(input, missing, qaIssues);
      case "ic-layout":
        return renderIcLayoutDraft(input, missing, qaIssues);
      case "trademark":
        return renderTrademarkDraft(input, missing, qaIssues);
      case "copyright":
        return renderCopyrightDraft(input, missing, qaIssues);
    }
  }

  // src/engine/textTokens.ts
  var COMMON_STOP_WORDS = /* @__PURE__ */ new Set([
    "一种",
    "所述",
    "包括",
    "其特征在于",
    "其中",
    "以及",
    "或者",
    "用于",
    "通过",
    "进行",
    "根据",
    "权利",
    "要求",
    "所述方法",
    "所述装置",
    "所述系统",
    "步骤",
    "模块",
    "单元",
    "具有",
    "实现",
    "使得",
    "配置为",
    "连接",
    "设置",
    "任意",
    "一项",
    "至少",
    "一个",
    "多个",
    "电子设备",
    "存储介质",
    "程序",
    "指令",
    "执行"
  ]);
  function extractTechnicalTokens(text, maxTokens) {
    const cleaned = text.replace(/^\d+\.\s*/, "").replace(/根据权利要求\d+(?:[-~至、]\d+)?(?:任一项)?所述[^，,；;。]*[，,]/g, "").replace(/其特征在于[：:,，]?/g, " ").replace(/(?:一种|所述|并且|以及|或者|用于|通过|包括|具有|设有|涂覆|连接|固定|安装|位于|采用|形成|配置为|和|与|及|且|在|将|对|由|的|进一步)/g, " ");
    const cnChunks = cleaned.match(/[\u4e00-\u9fa5]{2,12}/g) ?? [];
    const enChunks = cleaned.match(/[A-Za-z][A-Za-z0-9_-]{2,}/g) ?? [];
    const tokens = [];
    const seen = /* @__PURE__ */ new Set();
    for (const raw of [...cnChunks, ...enChunks]) {
      const t = raw.trim();
      if (t.length < 2 || COMMON_STOP_WORDS.has(t) || seen.has(t)) continue;
      seen.add(t);
      tokens.push(t);
      if (maxTokens !== void 0 && tokens.length >= maxTokens) break;
    }
    return tokens;
  }

  // src/engine/specificationDraft.ts
  function countAbstractChars(text) {
    return text.replace(/\s+/g, "").length;
  }
  function generatePatentSpecification(input) {
    const title = String(input.title ?? "").trim();
    if (!title) throw new Error("说明书起草必须提供发明或实用新型名称（title）");
    if (!Array.isArray(input.claims) || input.claims.length === 0) {
      throw new Error("说明书起草与支持度核查必须提供至少 1 项权利要求（claims）");
    }
    const label = input.filingType === "invention" ? "发明" : "实用新型";
    const drawings = input.drawings && input.drawings.length > 0 ? input.drawings : [{ figureNo: "图1", description: `为本${label}一实施例的整体结构或流程示意图。` }];
    const embodiments = input.embodiments && input.embodiments.length > 0 ? [...input.embodiments] : (input.innovationPoints ?? []).map((pt, idx) => ({
      title: `实施例${idx + 1}：${pt.title}`,
      description: `${pt.description}${pt.technicalEffect ? `。通过该技术手段，实现了${pt.technicalEffect}` : ""}。`
    }));
    if (embodiments.length === 0) {
      embodiments.push({
        title: "实施例1（待补充具体结构/步骤与实验参数）",
        description: `结合附图对本${label}的技术方案进行说明：${input.claims.map((c) => c.text).join(" ")}`
      });
    }
    const specLines = [
      `# ${title}（说明书草稿）`,
      "",
      "## 一、技术领域",
      `本${label}涉及${input.technicalField || "【待补充 IPC 对应技术领域】"}，具体涉及${title}。`,
      "",
      "## 二、背景技术",
      input.backgroundSummary || "【待补充现有技术现状及其存在的具体技术缺陷】",
      "",
      `综上所述，现有技术亟需解决如下技术问题：${input.problemToSolve || "【待补充本申请实际解决的技术问题】"}。`,
      "",
      `## 三、${label}内容`,
      `### （一）所要解决的技术问题`,
      input.problemToSolve || "【待补充技术问题】",
      "",
      "### （二）技术方案",
      `为解决上述技术问题，本${label}提供如下技术方案：`,
      ...input.claims.map((c) => `- **对应权利要求 ${c.claimNumber}**：${c.text}`),
      "",
      "### （三）有益效果",
      `与现有技术相比，本${label}具有以下有益效果：`
    ];
    const effects = (input.innovationPoints ?? []).filter((p) => p.technicalEffect).map((p, i) => `${i + 1}. 针对「${p.title}」，${p.technicalEffect}。`);
    if (effects.length > 0) {
      specLines.push(...effects);
    } else {
      specLines.push(`1. 有效解决了${input.problemToSolve || "背景技术中的缺陷"}，提升了整体技术性能与可靠性（请补充量化对比实验数据）。`);
    }
    specLines.push("", "## 四、附图说明");
    for (const d of drawings) {
      specLines.push(`- **${d.figureNo}**：${d.description}`);
    }
    specLines.push("", "## 五、具体实施方式");
    specLines.push(`下面结合附图和具体实施例对本${label}作进一步详细说明，但本${label}的保护范围不限于以下实施例。`);
    for (const emb of embodiments) {
      specLines.push("", `### ${emb.title}`, emb.description);
      if (emb.parameters && emb.parameters.length > 0) {
        specLines.push("", "**关键参数与取值范围**：");
        for (const p of emb.parameters) {
          specLines.push(`- ${p.name}：${p.valueOrRange}${p.unit ? ` ${p.unit}` : ""}`);
        }
      }
      if (emb.effectComparison) {
        specLines.push("", `**对比例/效果验证**：${emb.effectComparison}`);
      }
    }
    const specificationMarkdown = specLines.join("\n");
    const rawAbstract = (input.abstractDraft ?? "").trim() || `本${label}公开了${title}，属于${input.technicalField || "相关技术"}领域。针对${input.problemToSolve || "现有技术缺陷"}，本${label}采用${(input.innovationPoints ?? []).slice(0, 2).map((p) => p.title).join("、") || "核心改进结构与方法"}，实现了${(input.innovationPoints ?? []).find((p) => p.technicalEffect)?.technicalEffect || "显著提升技术性能与稳定性"}的有益效果。`;
    const abstractCharCount = countAbstractChars(rawAbstract);
    const abstractRule23Passed = abstractCharCount > 0 && abstractCharCount <= 300;
    const embodimentsCorpus = embodiments.map((e) => `${e.title} ${e.description} ${(e.parameters ?? []).map((p) => `${p.name} ${p.valueOrRange}`).join(" ")} ${e.effectComparison ?? ""}`).join("\n");
    const claimSupportItems = [];
    let totalTokens = 0;
    let totalMatched = 0;
    for (const claim of input.claims) {
      const tokens = extractTechnicalTokens(claim.text, 14);
      const matchedTokens = [];
      const missingTokens = [];
      for (const tok of tokens) {
        if (embodimentsCorpus.includes(tok)) {
          matchedTokens.push(tok);
        } else {
          missingTokens.push(tok);
        }
      }
      totalTokens += tokens.length;
      totalMatched += matchedTokens.length;
      const ratio = tokens.length === 0 ? 1 : matchedTokens.length / tokens.length;
      const status = ratio >= 0.8 ? "supported" : ratio >= 0.45 ? "partial" : "unsupported";
      claimSupportItems.push({
        claimNumber: claim.claimNumber,
        featureExcerpt: claim.text.slice(0, 60) + (claim.text.length > 60 ? "..." : ""),
        status,
        matchedTokens,
        missingTokens,
        ...status !== "supported" ? { remediation: `《专利法》第26条第4款风险：权利要求 ${claim.claimNumber} 中的特征词【${missingTokens.slice(0, 5).join("、")}】在具体实施方式中缺少对应实施例展开，请补充具体结构/步骤及参数范围。` } : {}
      });
    }
    const enablementFindings = [];
    if (embodiments.every((e) => e.description.length < 30)) {
      enablementFindings.push("《专利法》第26条第3款充分公开预警：具体实施方式描述过短，本领域技术人员可能无法据以实施。");
    }
    if (input.filingType === "utility-model" && drawings.length === 0) {
      enablementFindings.push("实用新型专利必须提交说明书附图（《专利法实施细则》第17条）。");
    }
    if (!embodiments.some((e) => e.parameters && e.parameters.length > 0 || /\d+(?:\.\d+)?\s*(?:%|mm|cm|℃|MPa|ms|Hz|kHz|MHz|V|A|W|Ω|kg|g|ml|L|小时|分钟|秒)/i.test(e.description))) {
      enablementFindings.push("建议在具体实施方式中补充具体数值参数、对比例或实验测试数据，以增强充分公开与创造性说服力。");
    }
    if (!abstractRule23Passed) {
      enablementFindings.push(`《专利法实施细则》第23条：说明书摘要当前 ${abstractCharCount} 字，超过 300 字法定上限，请精简。`);
    }
    const article26Para4Score = totalTokens === 0 ? 100 : Math.round(totalMatched / totalTokens * 100);
    const article26Para3EnablementPassed = !enablementFindings.some((f) => f.includes("充分公开预警") || f.includes("必须提交说明书附图"));
    const passed = claimSupportItems.every((i) => i.status !== "unsupported") && article26Para3EnablementPassed && abstractRule23Passed;
    return {
      schemaVersion: 1,
      filingType: input.filingType,
      title,
      specificationMarkdown,
      abstractText: rawAbstract,
      supportAudit: {
        passed,
        article26Para4Score,
        article26Para3EnablementPassed,
        abstractCharCount,
        abstractRule23Passed,
        claimSupportItems,
        enablementFindings
      },
      disclaimer: "本说明书与第26条支持度/充分公开核查报告为辅助撰写草稿，请结合技术交底书与代理师复核意见定稿，不构成官方授权保证。"
    };
  }

  // src/engine/patentabilityAnalysis.ts
  function normalizeText(text) {
    return text.toLowerCase().replace(/[\s，,。；;：:（）()【】\[\]、-]+/g, "");
  }
  function extractBigrams(text) {
    const norm = normalizeText(text);
    const set = /* @__PURE__ */ new Set();
    for (let i = 0; i < norm.length - 1; i += 1) {
      set.add(norm.slice(i, i + 2));
    }
    return set;
  }
  function featureMatchesCorpus(featureText, corpusList) {
    const normFeat = normalizeText(featureText);
    if (normFeat.length < 2) return false;
    const featBigrams = extractBigrams(featureText);
    for (const doc of corpusList) {
      const normDoc = normalizeText(doc);
      if (!normDoc) continue;
      if (normDoc.includes(normFeat) || normFeat.includes(normDoc)) return true;
      if (featBigrams.size >= 3) {
        const docBigrams = extractBigrams(doc);
        let hit = 0;
        for (const bg of featBigrams) {
          if (docBigrams.has(bg)) hit += 1;
        }
        if (hit / featBigrams.size >= 0.55) return true;
      }
    }
    return false;
  }
  function analyzePatentabilityThreeStep(input) {
    if (!input.claim1Features || input.claim1Features.length === 0) {
      throw new Error("新颖性与创造性分析必须提供至少 1 项独立权利要求技术特征");
    }
    const refs = input.priorArtRefs ?? [];
    const commonHints = input.commonKnowledgeHints ?? [];
    const docOverlaps = refs.map((ref) => {
      let overlapCount = 0;
      for (const f of input.claim1Features) {
        if (featureMatchesCorpus(f.text, ref.disclosedFeatures)) overlapCount += 1;
      }
      return {
        ref,
        overlapCount,
        overlapRatio: Math.round(overlapCount / input.claim1Features.length * 1e3) / 1e3
      };
    });
    const noveltyDestroyingDocs = docOverlaps.filter((d) => d.overlapCount === input.claim1Features.length).map((d) => d.ref.docId);
    const noveltyRisk = noveltyDestroyingDocs.length > 0 ? "high" : "low";
    const sortedDocs = [...docOverlaps].sort((a, b) => b.overlapCount - a.overlapCount);
    const closest = sortedDocs.length > 0 && sortedDocs[0].overlapCount > 0 ? sortedDocs[0] : sortedDocs[0] ?? null;
    const secondaryDocs = closest ? refs.filter((r) => r.docId !== closest.ref.docId) : [];
    const featureMatrix = input.claim1Features.map((f) => {
      const disclosedByClosest = closest ? featureMatchesCorpus(f.text, closest.ref.disclosedFeatures) : false;
      const disclosedBySecondaryDocs = secondaryDocs.filter((r) => featureMatchesCorpus(f.text, r.disclosedFeatures)).map((r) => r.docId);
      const coveredByCommonKnowledge = featureMatchesCorpus(f.text, commonHints);
      return {
        featureId: f.id,
        featureText: f.text,
        disclosedByClosest,
        disclosedBySecondaryDocs,
        coveredByCommonKnowledge,
        isDistinguishing: !disclosedByClosest
      };
    });
    const distinguishingFeatures = input.claim1Features.filter(
      (f) => featureMatrix.find((row) => row.featureId === f.id)?.isDistinguishing
    );
    const problemEffects = distinguishingFeatures.map((f) => f.technicalEffect).filter((e) => Boolean(e && e.trim()));
    const step2ActualTechnicalProblem = problemEffects.length > 0 ? `相对于最接近现有技术 ${closest?.ref.docId ?? "无"}，通过区别特征实现：${problemEffects.join("；")}` : distinguishingFeatures.length > 0 ? `相对于 ${closest?.ref.docId ?? "现有技术"}，解决与区别特征【${distinguishingFeatures.map((f) => f.id).join("、")}】对应的具体技术问题（建议补充量化技术效果）` : "权利要求 1 相对于最接近现有技术无区别技术特征，需重构独立权利要求。";
    const teachingAwayDocs = refs.filter((r) => r.teachingAway && r.teachingAway.trim().length > 0).map((r) => r.docId);
    const allDistinguishingCoveredByOtherDocsOrCommon = distinguishingFeatures.length > 0 && distinguishingFeatures.every((f) => {
      const row = featureMatrix.find((r) => r.featureId === f.id);
      return row.disclosedBySecondaryDocs.length > 0 || row.coveredByCommonKnowledge;
    });
    const someDistinguishingCovered = distinguishingFeatures.some((f) => {
      const row = featureMatrix.find((r) => r.featureId === f.id);
      return row.disclosedBySecondaryDocs.length > 0 || row.coveredByCommonKnowledge;
    });
    const step3TechnicalTeachingFound = allDistinguishingCoveredByOtherDocsOrCommon && teachingAwayDocs.length === 0;
    let step3ObviousnessRisk;
    let step3Reasoning;
    if (noveltyRisk === "high") {
      step3ObviousnessRisk = "high";
      step3Reasoning = `对比文件 ${noveltyDestroyingDocs.join("、")} 单独公开了权利要求 1 的全部技术特征，存在极高新颖性（第22条第2款）与创造性风险。`;
    } else if (step3TechnicalTeachingFound) {
      step3ObviousnessRisk = input.filingType === "utility-model" ? "medium" : "high";
      step3Reasoning = `全部区别技术特征均在其他对比文件或公知常识中被检出，且未发现明确反向教导；审查员较可能以“${closest?.ref.docId}+其他对比文件/公知常识”结合评述创造性${input.filingType === "utility-model" ? "（实用新型审查标准相对宽松，仍需强化结构协同效果）" : ""}。`;
    } else if (teachingAwayDocs.length > 0) {
      step3ObviousnessRisk = "low";
      step3Reasoning = `存在未被最接近现有技术公开的区别特征，且对比文件 ${teachingAwayDocs.join("、")} 存在反向教导（Teaching Away），本领域技术人员无动机进行结合，创造性抗辩空间强。`;
    } else if (someDistinguishingCovered) {
      step3ObviousnessRisk = "medium";
      step3Reasoning = "部分区别特征在其他对比文件或公知常识中出现，但仍有核心区别特征未被现有技术公开，需重点论证特征间的协同配合关系及预料不到的技术效果。";
    } else {
      step3ObviousnessRisk = "low";
      step3Reasoning = "区别技术特征在全部检索对比文件及公知常识中均未公开，现有技术整体未给出将其结合至最接近现有技术的技术启示。";
    }
    const amendmentRecommendations = [];
    const allPriorArtCorpus = refs.flatMap((r) => r.disclosedFeatures);
    for (const dep of input.dependentFeatures ?? []) {
      const disclosed = featureMatchesCorpus(dep.text, allPriorArtCorpus) || featureMatchesCorpus(dep.text, commonHints);
      if (!disclosed) {
        amendmentRecommendations.push(
          `【优先并入独权】从属权利要求 ${dep.claimNumber}（${dep.id}）未被现有对比文件公开${dep.synergistic ? "且具备协同技术效果" : ""}，建议将其并入独立权利要求 1 以强化创造性：${dep.text}`
        );
      }
    }
    if (amendmentRecommendations.length === 0 && (noveltyRisk === "high" || step3ObviousnessRisk === "high")) {
      amendmentRecommendations.push("当前从属特征均可能被对比文件覆盖，建议从说明书具体实施方式中挖掘更精细的结构连接关系、工艺参数阈值或意料不到的实验效果，重新界定独立权利要求。");
    }
    const lines = [
      `# ${input.applicationTitle} — 新颖性与创造性“三步法”预审评估报告`,
      "",
      `- **专利类型**：${input.filingType === "invention" ? "发明专利（突出的实质性特点和显著的进步）" : "实用新型专利（实质性特点和进步）"}`,
      `- **新颖性风险（第22条第2款）**：${noveltyRisk === "high" ? `高风险（${noveltyDestroyingDocs.join("、")} 单独覆盖全部特征）` : "低风险（未见单篇对比文件完全覆盖）"}`,
      `- **创造性风险（第22条第3款）**：${step3ObviousnessRisk.toUpperCase()}`,
      "",
      "## 一、独立权利要求特征对比矩阵",
      "| 特征编号 | 技术特征 | 最接近现有技术公开 | 其他对比文件公开 | 公知常识 | 是否区别特征 |",
      "|----------|----------|--------------------|------------------|----------|--------------|",
      ...featureMatrix.map((r) => `| ${r.featureId} | ${r.featureText} | ${r.disclosedByClosest ? "是" : "否"} | ${r.disclosedBySecondaryDocs.join("、") || "-"} | ${r.coveredByCommonKnowledge ? "是" : "否"} | ${r.isDistinguishing ? "是" : "否"} |`),
      "",
      "## 二、创造性“三步法”推演",
      `1. **第一步（最接近现有技术）**：${closest ? `${closest.ref.docId}（${closest.ref.title}），重合特征 ${closest.overlapCount}/${input.claim1Features.length}（${Math.round(closest.overlapRatio * 100)}%）` : "无匹配对比文件"}`,
      `2. **第二步（区别特征与实际解决的技术问题）**：${step2ActualTechnicalProblem}`,
      `3. **第三步（技术启示与显而易见性判断）**：${step3Reasoning}`
    ];
    if (amendmentRecommendations.length > 0) {
      lines.push("", "## 三、权利要求修改与答辩建议", ...amendmentRecommendations.map((r) => `- ${r}`));
    }
    return {
      schemaVersion: 1,
      filingType: input.filingType,
      applicationTitle: input.applicationTitle,
      noveltyRisk,
      noveltyDestroyingDocs,
      threeStepAnalysis: {
        step1ClosestPriorArt: closest ? { docId: closest.ref.docId, title: closest.ref.title, overlapCount: closest.overlapCount, overlapRatio: closest.overlapRatio } : null,
        step2DistinguishingFeatures: distinguishingFeatures,
        step2ActualTechnicalProblem,
        step3TechnicalTeachingFound,
        step3TeachingAwayDocs: teachingAwayDocs,
        step3ObviousnessRisk,
        step3Reasoning
      },
      featureMatrix,
      amendmentRecommendations,
      reportMarkdown: lines.join("\n"),
      disclaimer: "本新颖性与创造性“三步法”分析基于用户提供的对比文件特征摘要生成，仅作专利挖掘与预审参考，不构成国知局官方审查结论或法律意见。"
    };
  }

  // src/engine/oaResponseDraft.ts
  var ARTICLE_LABELS = {
    "A22.2": "《专利法》第22条第2款（新颖性）",
    "A22.3": "《专利法》第22条第3款（创造性）",
    "A26.3": "《专利法》第26条第3款（充分公开）",
    "A26.4": "《专利法》第26条第4款（清楚/简要/以说明书为依据）",
    "A31.1": "《专利法》第31条第1款（单一性）",
    "A2.2": "《专利法》第2条第2款（技术方案客体）",
    "A33": "《专利法》第33条（修改超范围）"
  };
  function generateOaResponse(input) {
    if (!String(input.applicationNumber ?? "").trim()) {
      throw new Error("OA 答复必须提供专利申请号（applicationNumber）");
    }
    if (!Array.isArray(input.rejections) || input.rejections.length === 0) {
      throw new Error("OA 答复必须提供至少 1 项审查意见驳回要点（rejections）");
    }
    const originalCorpus = [
      input.originalSpecificationText ?? "",
      ...input.originalClaims.map((c) => c.text)
    ].join("\n");
    const origMap = new Map(input.originalClaims.map((c) => [c.claimNumber, c.text]));
    const amendMap = new Map(input.amendedClaims.map((c) => [c.claimNumber, c.text]));
    const allNumbers = Array.from(/* @__PURE__ */ new Set([...origMap.keys(), ...amendMap.keys()])).sort((a, b) => a - b);
    const claimDiffTable = allNumbers.map((num) => {
      const beforeText = origMap.get(num) ?? "";
      const afterText = amendMap.get(num) ?? "";
      let changeType = "unchanged";
      if (!beforeText && afterText) changeType = "added";
      else if (beforeText && !afterText) changeType = "deleted";
      else if (beforeText.trim() !== afterText.trim()) changeType = "amended";
      return { claimNumber: num, changeType, beforeText, afterText };
    });
    const article33Checks = [];
    for (const row of claimDiffTable) {
      if (row.changeType !== "amended" && row.changeType !== "added") continue;
      const beforeTokens = new Set(extractTechnicalTokens(row.beforeText));
      const afterTokens = extractTechnicalTokens(row.afterText);
      const addedTokens = afterTokens.filter((t) => !beforeTokens.has(t));
      const supportedInOriginal = [];
      const unsupportedTokens = [];
      for (const tok of addedTokens) {
        if (originalCorpus.includes(tok)) supportedInOriginal.push(tok);
        else unsupportedTokens.push(tok);
      }
      const status = unsupportedTokens.length > 0 ? "out-of-scope-risk" : "compliant";
      article33Checks.push({
        claimNumber: row.claimNumber,
        addedTokens,
        supportedInOriginal,
        unsupportedTokens,
        status,
        ...status === "out-of-scope-risk" ? { warning: `《专利法》第33条超范围预警：权利要求 ${row.claimNumber} 新增技术特征【${unsupportedTokens.join("、")}】在原说明书及原权利要求书中未检索到明确记载，请核对原文或改用原申请文件记载的上位/原词表述。` } : {}
      });
    }
    for (const rej of input.rejections) {
      if (!rej.addedFeatureText?.trim()) continue;
      const tokens = extractTechnicalTokens(rej.addedFeatureText);
      const unsupported = tokens.filter((t) => !originalCorpus.includes(t));
      if (unsupported.length > 0) {
        const targetNo = rej.targetClaims[0] ?? 1;
        if (!article33Checks.some((c) => c.claimNumber === targetNo && c.status === "out-of-scope-risk")) {
          article33Checks.push({
            claimNumber: targetNo,
            addedTokens: tokens,
            supportedInOriginal: tokens.filter((t) => originalCorpus.includes(t)),
            unsupportedTokens: unsupported,
            status: "out-of-scope-risk",
            warning: `《专利法》第33条超范围预警：针对驳回点 ${rej.id} 拟补充的特征【${unsupported.join("、")}】未见于原说明书/原权利要求书。`
          });
        }
      }
    }
    const article33Passed = article33Checks.every((c) => c.status === "compliant");
    const estoppelWarnings = [];
    for (const rej of input.rejections) {
      if ((rej.article === "A22.2" || rej.article === "A22.3") && (rej.amendmentAction === "merge-dependent" || rej.amendmentAction === "narrow-feature" || rej.amendmentAction === "delete")) {
        estoppelWarnings.push(
          `【禁止反悔原则提示】针对权利要求 ${rej.targetClaims.join("、")} 的 ${ARTICLE_LABELS[rej.article]} 采取了限缩性修改（${rej.amendmentAction}）。依据《最高法专利侵权解释（一）》第6条，未来侵权诉讼中对本次限缩所放弃的技术方案原则上不得再主张等同侵权，请确认修改幅度为克服驳回所需的最小限缩。`
        );
      }
    }
    const lines = [
      `# 意见陈述书（${input.officeActionRound}答复草稿）`,
      "",
      `- **申请号**：${input.applicationNumber}`,
      `- **发明/实用新型名称**：${input.applicationTitle}`,
      `- **《专利法》第33条修改超范围自检**：${article33Passed ? "通过（新增修改特征均已在原申请文件中找到文字记载）" : "存在超范围风险（提交前必须修正）"}`,
      "",
      "尊敬的审查员：",
      "",
      `针对国家知识产权局于本次发出的${input.officeActionRound}，申请人认真研究了审查意见及对比文件，对权利要求书进行了如下修改并陈述意见：`,
      "",
      "## 一、修改说明及《专利法》第33条合规依据"
    ];
    const modifiedRows = claimDiffTable.filter((r) => r.changeType !== "unchanged");
    if (modifiedRows.length === 0) {
      lines.push("本次答复未对权利要求书作实质性修改，仅针对审查意见陈述争辩理由。");
    } else {
      for (const row of modifiedRows) {
        const a33 = article33Checks.find((c) => c.claimNumber === row.claimNumber);
        lines.push(`- 权利要求 ${row.claimNumber}（${row.changeType}）：${a33?.status === "compliant" ? "修改依据来源于原说明书及原权利要求书，符合《专利法》第33条规定。" : a33?.warning ?? "请补充原说明书页/段号依据。"}`);
      }
    }
    lines.push("", "## 二、逐条意见陈述");
    input.rejections.forEach((rej, idx) => {
      lines.push(
        "",
        `### （${idx + 1}）关于权利要求 ${rej.targetClaims.join("、")} 的 ${ARTICLE_LABELS[rej.article]}`,
        `- **审查员意见摘要**：${rej.examinerReasoning}`,
        ...rej.citedDocs && rej.citedDocs.length > 0 ? [`- **涉及对比文件**：${rej.citedDocs.join("、")}`] : [],
        ...rej.specificationBasisRef ? [`- **修改依据定位**：${rej.specificationBasisRef}`] : [],
        `- **申请人陈述理由**：${rej.proposedArgument}`
      );
    });
    if (estoppelWarnings.length > 0) {
      lines.push("", "## 三、禁止反悔原则与保护范围风控提示（内部审阅，提交前删除）");
      for (const w of estoppelWarnings) lines.push(`- ${w}`);
    }
    lines.push("", "## 四、权利要求修改对照表", "| 权项 | 变更类型 | 修改前 | 修改后 |", "|------|----------|--------|--------|");
    for (const r of claimDiffTable) {
      lines.push(`| ${r.claimNumber} | ${r.changeType} | ${r.beforeText || "-"} | ${r.afterText || "（已删除）"} |`);
    }
    lines.push(
      "",
      "综上所述，修改后的权利要求书具备新颖性、创造性且符合《专利法》及其实施细则的全部规定，恳请审查员在修改文本的基础上早日授予专利权。"
    );
    return {
      schemaVersion: 1,
      applicationNumber: input.applicationNumber,
      applicationTitle: input.applicationTitle,
      officeActionRound: input.officeActionRound,
      article33Passed,
      article33Checks,
      estoppelWarnings,
      claimDiffTable,
      opinionStatementMarkdown: lines.join("\n"),
      disclaimer: "本意见陈述书与第33条超范围自检草稿仅供专利代理师与申请人内部复核定稿，不构成正式法律意见或授权保证。"
    };
  }

  // src/engine/ftoInfringement.ts
  function evaluateFtoInfringement(input) {
    if (!input.elements || input.elements.length === 0) {
      throw new Error("FTO 侵权分析必须提供至少 1 项权利要求技术特征比对（elements）");
    }
    const claimNumber = input.claimNumber ?? 1;
    const elementVerdicts = input.elements.map((el) => {
      if (el.literalMatch) {
        return {
          elementId: el.elementId,
          claimFeature: el.claimFeature,
          productFeature: el.productFeature,
          matchStatus: "literal",
          reasoning: "被控产品技术特征与权利要求特征字面相同（字面落入）。"
        };
      }
      const eq = el.equivalentAssessment;
      const isEquivalent = Boolean(eq && eq.sameMeans && eq.sameFunction && eq.sameEffect && eq.obviousToSkilledPerson);
      if (isEquivalent) {
        if (el.disclosedInSpecButUnclaimed) {
          return {
            elementId: el.elementId,
            claimFeature: el.claimFeature,
            productFeature: el.productFeature,
            matchStatus: "equivalent-blocked-dedication",
            reasoning: "虽满足“三基本一无需创造性劳动”等同要件，但该替代方案已在原说明书公开而未写入权利要求，依据《最高法专利侵权解释（一）》第5条【捐献原则】阻却等同侵权。"
          };
        }
        if (el.surrenderedInProsecution) {
          return {
            elementId: el.elementId,
            claimFeature: el.claimFeature,
            productFeature: el.productFeature,
            matchStatus: "equivalent-blocked-estoppel",
            reasoning: "虽满足等同要件，但专利权人在授权/无效程序中曾通过修改或意见陈述放弃该方案，依据《最高法专利侵权解释（一）》第6条【禁止反悔原则】阻却等同侵权。"
          };
        }
        return {
          elementId: el.elementId,
          claimFeature: el.claimFeature,
          productFeature: el.productFeature,
          matchStatus: "equivalent",
          reasoning: "采用基本相同的手段、实现基本相同的功能、达到基本相同的效果且本领域技术人员无需创造性劳动即可联想，构成等同落入（《最高法专利纠纷规定》第17条）。"
        };
      }
      return {
        elementId: el.elementId,
        claimFeature: el.claimFeature,
        productFeature: el.productFeature,
        matchStatus: "missing",
        reasoning: "既不构成字面相同，也不构成等同特征（缺少必要技术特征或手段/功能/效果存在实质性差异）。"
      };
    });
    const allElementsCovered = elementVerdicts.every((v) => v.matchStatus === "literal" || v.matchStatus === "equivalent");
    const hasEquivalent = elementVerdicts.some((v) => v.matchStatus === "equivalent");
    let riskLevel;
    if (!allElementsCovered) {
      riskLevel = "non-infringement-low-risk";
    } else if (hasEquivalent) {
      riskLevel = "equivalent-medium-high-risk";
    } else {
      riskLevel = "literal-high-risk";
    }
    let priorArtDefenseAvailable = false;
    let priorArtDefenseNote = "未提供现有技术抗辩对比文件。";
    if (input.priorArtDefense) {
      const pad = input.priorArtDefense;
      const isPrior = pad.publicationDate < pad.targetPatentFilingDate;
      if (isPrior && pad.coversAccusedProduct) {
        priorArtDefenseAvailable = true;
        priorArtDefenseNote = `现有技术抗辩成立路径明确（《专利法》第67条）：对比文件 ${pad.priorArtDocId} 公开日（${pad.publicationDate}）早于目标专利申请日（${pad.targetPatentFilingDate}），且完整覆盖被控产品对应技术方案。`;
      } else if (!isPrior) {
        priorArtDefenseNote = `对比文件 ${pad.priorArtDocId} 公开日（${pad.publicationDate}）不早于目标专利申请日（${pad.targetPatentFilingDate}），不构成法定现有技术抗辩。`;
      } else {
        priorArtDefenseNote = `对比文件 ${pad.priorArtDocId} 未完整覆盖被控产品对应方案，现有技术抗辩存在缺口，建议联合无效宣告程序评估。`;
      }
    }
    const designAroundRecommendations = [];
    if (allElementsCovered) {
      const ranked = [...input.elements].sort((a, b) => {
        const score = (d) => d === "easy" ? 0 : d === "moderate" ? 1 : 2;
        return score(a.designAroundDifficulty) - score(b.designAroundDifficulty);
      }).slice(0, 3);
      for (const el of ranked) {
        designAroundRecommendations.push(
          `【规避靶点 ${el.elementId}（难度：${el.designAroundDifficulty ?? "moderate"}）】${el.designAroundIdea || `尝试省略特征「${el.claimFeature}」或采用机理/效果存在实质性差异的替代技术路线，打破全面覆盖原则。`}`
        );
      }
      if (priorArtDefenseAvailable) {
        designAroundRecommendations.push("【并行抗辩】保留并公证固定现有技术抗辩证据链，同时评估提起专利权无效宣告作为防御筹码。");
      }
    } else {
      const missingIds = elementVerdicts.filter((v) => v.matchStatus !== "literal" && v.matchStatus !== "equivalent").map((v) => v.elementId);
      designAroundRecommendations.push(`依据全面覆盖原则，被控产品未落入特征【${missingIds.join("、")}】，当前不侵权抗辩基础较强；建议在研发迭代中严格锁定该差异特征不被后续版本消除。`);
    }
    const lines = [
      `# FTO 专利侵权风险与规避设计评估报告`,
      "",
      `- **评估产品**：${input.productName}`,
      `- **目标专利**：${input.targetPatentNumber}（${input.targetPatentTitle}，权利要求 ${claimNumber}）`,
      `- **全面覆盖原则判定**：${allElementsCovered ? "全部特征落入（存在较高侵权风险）" : "未全面覆盖（不侵权风险较低）"}`,
      `- **综合风险等级**：${riskLevel}`,
      `- **现有技术抗辩（专利法第67条）**：${priorArtDefenseNote}`,
      "",
      "## 一、逐特征比对表（字面 / 等同 / 捐献 / 禁止反悔）",
      "| 特征 | 权利要求特征 | 产品特征 | 比对结论 | 法律依据与说明 |",
      "|------|--------------|----------|----------|----------------|",
      ...elementVerdicts.map((v) => `| ${v.elementId} | ${v.claimFeature} | ${v.productFeature} | ${v.matchStatus} | ${v.reasoning} |`),
      "",
      "## 二、规避设计（Design-Around）与抗辩建议",
      ...designAroundRecommendations.map((r) => `- ${r}`)
    ];
    return {
      schemaVersion: 1,
      productName: input.productName,
      targetPatentNumber: input.targetPatentNumber,
      targetPatentTitle: input.targetPatentTitle,
      claimNumber,
      allElementsCovered,
      riskLevel,
      priorArtDefenseAvailable,
      priorArtDefenseNote,
      elementVerdicts,
      designAroundRecommendations,
      reportMarkdown: lines.join("\n"),
      disclaimer: "本 FTO 自由实施、等同/捐献/禁止反悔分析与规避设计建议仅供企业研发与法务内部风险排查参考，不构成正式法律意见或司法侵权认定。"
    };
  }

  // src/engine/ipPortfolioStrategy.ts
  function addMonthsIso(isoDate, months) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
    if (!m) return null;
    const year = Number(m[1]);
    const month = Number(m[2]) - 1;
    const day = Number(m[3]);
    const d = new Date(Date.UTC(year, month + months, day));
    if (Number.isNaN(d.getTime())) return null;
    return d.toISOString().slice(0, 10);
  }
  var INDUSTRY_TRADEMARK_MAP = {
    "hardware-iot": { core: [9, 42], defensive: [7, 11, 35, 37, 38], note: "硬件终端核心保护第9类（智能设备/软件）与第42类（研发云服务），防御延伸至第35类电商与第37类维修。" },
    "software-ai": { core: [9, 42], defensive: [35, 38, 41, 45], note: "AI/SaaS 核心锁定第9类（可下载软件）与第42类（SaaS/算法服务），防御覆盖第35类商业数据与第38类通信。" },
    "biopharma": { core: [5, 42, 44], defensive: [1, 10, 35], note: "医药研发核心保护第5类（药品/制剂）、第42类（医药研发）与第44类（医疗服务），防御第10类器械与第1类原料。" },
    "semiconductor": { core: [9, 42], defensive: [7, 40, 35], note: "芯片半导体核心保护第9类（集成电路/芯片）与第42类（芯片设计），防御第40类晶圆代工加工与第7类半导体设备。" },
    "agriculture": { core: [31, 44], defensive: [1, 5, 29, 30, 35], note: "育种农业核心保护第31类（种子/活植物）与第44类（农业种植服务），防御加工食品类与农资类。" },
    "consumer-product": { core: [35], defensive: [9, 21, 25, 42], note: "消费品需结合具体品类主类并同步布局第35类（线上线下销售推广）。" }
  };
  function buildIpPortfolioStrategy(input) {
    const projectName = String(input.projectName ?? "").trim();
    if (!projectName) throw new Error("知识产权组合战略评估必须提供项目名称（projectName）");
    const actionPlan = [];
    const dualFilingRecommended = input.hasHardwareStructure && input.isTimeToMarketUrgent;
    if (dualFilingRecommended) {
      actionPlan.push({
        priority: "P0-Immediate",
        ipType: "invention",
        title: "发明专利 + 实用新型「同日双报」（《专利法》第9条）",
        rationale: "产品含实体硬件结构且上市紧迫：同日就同一技术方案分别提交发明与实用新型，先在6~8个月获得实用新型快速确权维权，待发明实审授权时放弃实用新型无缝衔接20年长保护期。",
        deadlineOrWindow: "产品公开发布/参展/销售前完成同日提交"
      });
    } else {
      actionPlan.push({
        priority: "P0-Immediate",
        ipType: "invention",
        title: "核心发明专利多主题布局（方法 + 装置 + 设备 + 存储介质）",
        rationale: "围绕核心创新点构筑高壁垒20年发明专利保护网，防范竞争对手仅规避单一主体侵权。",
        deadlineOrWindow: "技术公开或论文发表前提交"
      });
    }
    if (input.hasDistinctiveAppearance) {
      actionPlan.push({
        priority: "P0-Immediate",
        ipType: "design",
        title: "外观设计专利（含局部外观设计 / GUI 界面保护）",
        rationale: "保护产品工业外观与核心交互界面，阻断抄袭仿冒与电商渠道侵权。",
        deadlineOrWindow: "产品渲染图/样机公开前提交"
      });
    }
    if (input.industry === "semiconductor") {
      actionPlan.push({
        priority: "P0-Immediate",
        ipType: "ic-layout",
        title: "集成电路布图设计专有权登记",
        rationale: "针对芯片物理版图独创性申请10年布图专有权，严格守住首次商业利用起2年法定登记红线。",
        deadlineOrWindow: "首次商业利用之日起2年内"
      });
    }
    if (input.industry === "agriculture") {
      actionPlan.push({
        priority: "P0-Immediate",
        ipType: "plant-variety",
        title: "植物新品种权申请（DUS 特性对比与亲本系谱固定）",
        rationale: "对具备特异性、一致性、稳定性的新品种依法申请品种权，建立种业核心壁垒。",
        deadlineOrWindow: "国内销售满1年前提交（避免丧失新颖性）"
      });
    }
    if (input.hasSoftwareOrAlgorithm) {
      actionPlan.push({
        priority: "P1-NearTerm",
        ipType: "copyright",
        title: "计算机软件著作权登记 + 源代码时间戳存证",
        rationale: "快速确权软件代码表达，满足高企/软著资质、招投标及应用商店上架与维权举证需求。",
        deadlineOrWindow: "首个稳定版本发布后30日内"
      });
    }
    const tmMap = INDUSTRY_TRADEMARK_MAP[input.industry];
    if ((input.brandNames?.length ?? 0) > 0 || input.industry === "consumer-product") {
      actionPlan.push({
        priority: "P0-Immediate",
        ipType: "trademark",
        title: `品牌商标注册矩阵（核心类：${tmMap.core.join("、")}；防御类：${tmMap.defensive.join("、")}）`,
        rationale: `市场未动商标先行，防范恶意抢注与品牌稀释。品牌清单：${input.brandNames?.join("、") || "主品牌/产品子品牌"}。`,
        deadlineOrWindow: "品牌官宣或产品上线前"
      });
    }
    const tradeSecretRecommendations = [];
    if (input.hasBackendTradeSecrets) {
      tradeSecretRecommendations.push(
        "【商业秘密优先保留】对部署在云端服务器、竞品无法通过反向工程获知的训练超参、后台风控权重、配方工艺微调参数，建议保留为商业秘密（而非公开写进专利说明书），并建立分级加密、NDA、访问审计与区块链时间戳存证体系。"
      );
      actionPlan.push({
        priority: "P1-NearTerm",
        ipType: "trade-secret",
        title: "核心黑盒工艺/后台算法商业秘密保护与存证",
        rationale: "防止专利申请18个月公开后“教会对手却难以取证侵权”，与外围专利形成互补护城河。",
        deadlineOrWindow: "持续执行（研发节点定期存证）"
      });
    }
    const overseasDeadlines = [];
    if ((input.targetOverseasMarkets?.length ?? 0) > 0 && input.firstFilingDate) {
      const m6 = addMonthsIso(input.firstFilingDate, 6);
      const m12 = addMonthsIso(input.firstFilingDate, 12);
      const m30 = addMonthsIso(input.firstFilingDate, 30);
      if (input.hasDistinctiveAppearance && m6) {
        overseasDeadlines.push({ milestone: "外观设计海外优先权截止日", dueDate: m6, legalBasis: "《巴黎公约》第4条（6个月优先权）" });
      }
      if (m12) {
        overseasDeadlines.push({ milestone: "发明/实用新型 PCT 国际申请或巴黎公约优先权截止日", dueDate: m12, legalBasis: "《巴黎公约》第4条 / PCT 条约（12个月优先权）" });
      }
      if (m30) {
        overseasDeadlines.push({ milestone: `PCT 进入目标国家阶段截止日（${input.targetOverseasMarkets.join("、")}）`, dueDate: m30, legalBasis: "PCT 第22/39条（优先权日起30个月）" });
      }
      actionPlan.push({
        priority: "P1-NearTerm",
        ipType: "pct-overseas",
        title: `海外专利布局（目标市场：${input.targetOverseasMarkets.join("、")}）`,
        rationale: "在12个月优先权窗口内提交 PCT 国际申请，争取30个月缓冲期评估海外商业化与FTO风险。",
        deadlineOrWindow: m12 ? `优先权截止日 ${m12}` : "首次申请日起12个月内"
      });
    }
    const existingMap = /* @__PURE__ */ new Map();
    for (const e of input.existingFilings ?? []) {
      existingMap.set(e.type, (existingMap.get(e.type) ?? 0) + e.count);
    }
    let score = 20;
    if ((existingMap.get("invention") ?? 0) > 0) score += 25;
    if ((existingMap.get("utility-model") ?? 0) > 0) score += 10;
    if ((existingMap.get("design") ?? 0) > 0 || !input.hasDistinctiveAppearance) score += 10;
    if ((existingMap.get("trademark") ?? 0) > 0) score += 15;
    if ((existingMap.get("copyright") ?? 0) > 0 || !input.hasSoftwareOrAlgorithm) score += 10;
    if (input.hasBackendTradeSecrets) score += 10;
    const moatScore = Math.min(100, score);
    const lines = [
      `# ${projectName} — 知识产权全生命周期组合战略与护城河体检报告`,
      "",
      `- **所属行业**：${input.industry}`,
      `- **当前 IP 护城河健康度评分**：${moatScore} / 100`,
      `- **发明+实用新型同日双报建议**：${dualFilingRecommended ? "强烈推荐（《专利法》第9条）" : "按常规发明为主路线"}`,
      `- **商标防御矩阵**：核心类 [${tmMap.core.join("、")}] + 防御类 [${tmMap.defensive.join("、")}]（${tmMap.note}）`,
      "",
      "## 一、分阶段 IP 申报与确权路线图",
      "| 优先级 | 知产类型 | 核心动作 | 建议时间窗口 | 战略理由 |",
      "|--------|----------|----------|--------------|----------|",
      ...actionPlan.map((a) => `| ${a.priority} | ${a.ipType} | ${a.title} | ${a.deadlineOrWindow ?? "-"} | ${a.rationale} |`)
    ];
    if (overseasDeadlines.length > 0) {
      lines.push("", "## 二、海外布局关键法定期限（优先权与 PCT）", "| 里程碑 | 截止日期 | 法律依据 |", "|--------|----------|----------|");
      for (const od of overseasDeadlines) lines.push(`| ${od.milestone} | ${od.dueDate} | ${od.legalBasis} |`);
    }
    if (tradeSecretRecommendations.length > 0) {
      lines.push("", "## 三、商业秘密与专利协同边界", ...tradeSecretRecommendations.map((r) => `- ${r}`));
    }
    return {
      schemaVersion: 1,
      projectName,
      dualFilingRecommended,
      moatScore,
      trademarkMatrix: {
        coreClasses: tmMap.core,
        defensiveClasses: tmMap.defensive,
        notes: tmMap.note
      },
      overseasDeadlines,
      tradeSecretRecommendations,
      actionPlan,
      reportMarkdown: lines.join("\n"),
      disclaimer: "本知识产权组合战略与期限测算仅供参考，具体海外国家阶段期限与官费减缴政策请以提交时各国官方最新规定及执业代理师复核为准。"
    };
  }

  // src/engine/priorArtChart.ts
  var CHART_DISCLAIMER = "本逐特征现有技术对照表基于输入文献摘录与词元覆盖率进行确定性比对，仅供专利代理师与研发人员进行可专利性预审及规避设计参考，不构成国知局官方审查结论或法律意见。";
  function buildPriorArtFeatureChart(input) {
    if (!input.claimFeatures?.length) throw new Error("逐特征对比表至少需要 1 项权利要求技术特征");
    if (!input.priorArtDocs?.length) throw new Error("逐特征对比表至少需要 1 篇对比文件");
    const docTokens = input.priorArtDocs.map((doc) => ({
      doc,
      tokens: new Set(extractTechnicalTokens(`${doc.title} ${doc.abstractOrExcerpt}`)),
      lowerText: `${doc.title} ${doc.abstractOrExcerpt}`.toLowerCase()
    }));
    const rows = input.claimFeatures.map((feat) => {
      const fTokens = Array.from(new Set(extractTechnicalTokens(feat.text)));
      const cells = docTokens.map(({ doc, tokens, lowerText }) => {
        if (fTokens.length === 0) {
          const direct = feat.text.trim().length >= 2 && lowerText.includes(feat.text.trim().toLowerCase());
          return { docId: doc.docId, disclosure: direct ? "full" : "none", overlapRatio: direct ? 1 : 0, matchedTerms: direct ? [feat.text.trim()] : [] };
        }
        const matched = fTokens.filter((tok) => tokens.has(tok) || lowerText.includes(tok.toLowerCase()));
        const ratio = Number((matched.length / fTokens.length).toFixed(3));
        const disclosure = ratio >= 0.65 ? "full" : ratio >= 0.25 ? "partial" : "none";
        return { docId: doc.docId, disclosure, overlapRatio: ratio, matchedTerms: matched };
      });
      const novelAgainstAll = cells.every((c) => c.disclosure === "none");
      const designAroundHint = feat.designAroundNote?.trim() || (novelAgainstAll ? "当前对比文件未披露该特征，建议在权利要求1中强化其与协同效果的绑定关系。" : "已被现有技术部分或全部公开，建议下沉至限定范围/结构细节并补充未披露协同特征。");
      return {
        featureId: feat.id,
        featureText: feat.text,
        essential: feat.essential !== false,
        cells,
        novelAgainstAll,
        designAroundHint
      };
    });
    const docRanking = input.priorArtDocs.map((doc) => {
      let fullHits = 0;
      let partialHits = 0;
      let scoreSum = 0;
      for (const row of rows) {
        const cell = row.cells.find((c) => c.docId === doc.docId);
        if (cell.disclosure === "full") fullHits += 1;
        else if (cell.disclosure === "partial") partialHits += 1;
        scoreSum += cell.overlapRatio;
      }
      return {
        docId: doc.docId,
        title: doc.title,
        source: doc.source || "user",
        fullHits,
        partialHits,
        coverageScore: Number((scoreSum / rows.length).toFixed(3))
      };
    }).sort((a, b) => b.coverageScore - a.coverageScore);
    const closest = docRanking[0] ?? null;
    const fullCoverBySingleDoc = closest && closest.fullHits === rows.length;
    const distinguishingFeatureIds = rows.filter((row) => !closest || row.cells.find((c) => c.docId === closest.docId)?.disclosure !== "full").map((row) => row.featureId);
    const noveltyRisk = fullCoverBySingleDoc ? "high" : closest && closest.coverageScore >= 0.6 ? "medium" : "low";
    const combinationWarnings = [];
    if (distinguishingFeatureIds.length > 0 && docRanking.length >= 2) {
      const coveredBySecondary = distinguishingFeatureIds.filter((fid) => {
        const row = rows.find((r) => r.featureId === fid);
        return row.cells.some((c) => c.docId !== closest?.docId && c.disclosure !== "none");
      });
      if (coveredBySecondary.length === distinguishingFeatureIds.length) {
        combinationWarnings.push(`全部区别特征（${coveredBySecondary.join(", ")}）均在其他对比文件中出现线索，需重点论证缺乏“结合启示”或存在“反向教导”。`);
      }
    }
    for (const doc of input.priorArtDocs) {
      if (doc.teachingAwayNote?.trim()) {
        combinationWarnings.push(`反向教导线索（${doc.docId}）：${doc.teachingAwayNote.trim()}`);
      }
    }
    const designAroundMatrix = rows.map((r) => ({
      featureId: r.featureId,
      priority: r.novelAgainstAll ? "low" : r.cells.some((c) => c.disclosure === "full") ? "high" : "medium",
      recommendation: r.designAroundHint
    }));
    const headerDocs = input.priorArtDocs.map((d) => d.docId).join(" | ");
    const sepDocs = input.priorArtDocs.map(() => "---").join(" | ");
    const reportMarkdown = [
      `## 现有技术逐特征对照表（Claim Chart）：${input.applicationTitle}`,
      "",
      `- **最接近现有技术**：${closest ? `${closest.docId}《${closest.title}》（综合覆盖率 ${(closest.coverageScore * 100).toFixed(1)}%）` : "无"}`,
      `- **新颖性风险**：${noveltyRisk.toUpperCase()} ｜ **区别技术特征**：${distinguishingFeatureIds.join(", ") || "无"}`,
      "",
      `| 特征ID | 权利要求技术特征 | ${headerDocs} | 新颖性 |`,
      `|--------|------------------| ${sepDocs} |--------|`,
      ...rows.map((r) => `| ${r.featureId} | ${r.featureText} | ${r.cells.map((c) => `${c.disclosure}(${Math.round(c.overlapRatio * 100)}%)`).join(" | ")} | ${r.novelAgainstAll ? "未披露" : "存在线索"} |`),
      ...combinationWarnings.length ? ["", "### 创造性结合启示与反向教导提示", ...combinationWarnings.map((w) => `- ${w}`)] : [],
      "",
      `> ${CHART_DISCLAIMER}`
    ].join("\n");
    return {
      schemaVersion: 1,
      applicationTitle: input.applicationTitle,
      filingType: input.filingType ?? "invention",
      docRanking,
      closestPriorArtDocId: closest?.docId ?? null,
      noveltyRisk,
      distinguishingFeatureIds,
      rows,
      combinationWarnings,
      designAroundMatrix,
      reportMarkdown,
      disclaimer: CHART_DISCLAIMER
    };
  }

  // resources/ip-standards-2026.json
  var ip_standards_2026_default = {
    ruleSetId: "CN-IP-STANDARDS-2026",
    policyVersion: "2026.1",
    jurisdiction: "CN",
    niceClassificationEdition: "12th-2026",
    cnipaGuidelineBaseline: "2023-amended-2026-ref",
    filingTypes: {
      invention: { label: "发明专利", claimsApplicable: true, termYears: 20, priorityMonths: 12, substantiveExam: true },
      "utility-model": { label: "实用新型专利", claimsApplicable: true, termYears: 10, priorityMonths: 12, substantiveExam: false },
      design: { label: "外观设计专利", claimsApplicable: false, termYears: 15, priorityMonths: 6, substantiveExam: false },
      "plant-variety": { label: "植物新品种权", claimsApplicable: false, termYears: 20, priorityMonths: 12, substantiveExam: true },
      "ic-layout": { label: "集成电路布图设计专有权", claimsApplicable: false, termYears: 10, commercialUseWindowYears: 2, substantiveExam: false },
      trademark: { label: "商标注册", claimsApplicable: false, termYears: 10, priorityMonths: 6, renewable: true },
      copyright: { label: "著作权登记", claimsApplicable: false, termYears: 50, priorityMonths: 0, substantiveExam: false }
    },
    niceDefenseClusters: [
      {
        clusterId: "software-ai-saas",
        label: "软件 / AI / SaaS / 互联网平台",
        coreClasses: [9, 42],
        defensiveClasses: [35, 38, 41, 45],
        rationale: "9类覆盖可下载软件与电子设备，42类覆盖SaaS与技术研发，35类覆盖商业运营与电商平台，38类覆盖数据通信，41类覆盖在线培训与内容，45类覆盖软件许可与安全服务。"
      },
      {
        clusterId: "hardware-medtech",
        label: "智能硬件 / 医疗器械 / 散热与制造",
        coreClasses: [7, 9, 10, 11],
        defensiveClasses: [35, 37, 40, 42],
        rationale: "核心设备/器械类别外，补充35类销售、37类维修安装、40类定制加工与42类工业设计研发。"
      },
      {
        clusterId: "biopharma-health",
        label: "生物医药 / 诊断试剂 / 健康消费",
        coreClasses: [5, 10, 44],
        defensiveClasses: [1, 3, 29, 30, 35, 42],
        rationale: "5类药品制剂、10类医疗器械、44类医疗服务；延伸1类原料试剂、42类临床研发与35类医药电商。"
      },
      {
        clusterId: "consumer-ecommerce",
        label: "消费品 / 零售品牌 / 餐饮食品",
        coreClasses: [25, 29, 30, 35, 43],
        defensiveClasses: [9, 16, 21, 32, 33, 39, 41],
        rationale: "防止跨类抢注与外卖/线上商城/联名周边被蹭标。"
      }
    ],
    legalAnchors: {
      art26_3: "《专利法》第26条第3款（充分公开）",
      art26_4: "《专利法》第26条第4款（权利要求清楚、简要且以说明书为依据）",
      art33: "《专利法》第33条（修改不得超出原说明书和权利要求书记载的范围）",
      art9: "《专利法》第9条（同日申请发明与实用新型双报）",
      art67: "《专利法》第67条（现有技术抗辩）"
    }
  };

  // src/engine/designAndNiceDefense.ts
  var DEFENSE_DISCLAIMER = "商标尼斯分类防御矩阵与外观设计差异清单基于 CN-IP-STANDARDS-2026 基准规则生成；图像像素级近似与混淆判定必须由代理师结合实物图样人工确认，不构成官方审查或司法侵权结论。";
  function buildIpDefenseMatrix(input, overlay) {
    const activeStandards = overlay && typeof overlay === "object" ? {
      ...ip_standards_2026_default,
      policyVersion: typeof overlay.policyVersion === "string" && overlay.policyVersion.trim() ? overlay.policyVersion.trim() : ip_standards_2026_default.policyVersion,
      niceClassificationEdition: typeof overlay.niceClassificationEdition === "string" && overlay.niceClassificationEdition.trim() ? overlay.niceClassificationEdition.trim() : ip_standards_2026_default.niceClassificationEdition,
      filingTypes: overlay.filingTypes && typeof overlay.filingTypes === "object" ? { ...ip_standards_2026_default.filingTypes, ...overlay.filingTypes } : ip_standards_2026_default.filingTypes,
      niceDefenseClusters: Array.isArray(overlay.niceDefenseClusters) && overlay.niceDefenseClusters.length ? overlay.niceDefenseClusters : ip_standards_2026_default.niceDefenseClusters
    } : ip_standards_2026_default;
    const clusterId = input.industryCluster ?? "software-ai-saas";
    const cluster = activeStandards.niceDefenseClusters.find((c) => c.clusterId === clusterId) ?? activeStandards.niceDefenseClusters[0];
    const owned = new Set(input.registeredClasses ?? []);
    const missingCoreClasses = cluster.coreClasses.filter((c) => !owned.has(c));
    const missingDefensiveClasses = cluster.defensiveClasses.filter((c) => !owned.has(c));
    const totalTargets = cluster.coreClasses.length + cluster.defensiveClasses.length;
    const hitTargets = totalTargets - missingCoreClasses.length - missingDefensiveClasses.length;
    const coveragePct = totalTargets > 0 ? Math.round(hitTargets / totalTargets * 100) : 0;
    let designVisualChecklist;
    if (input.designComparison) {
      const dc = input.designComparison;
      const dimensions = [
        { dimension: "六面正投影视图完整性", status: dc.sixViewCompleted ? "已齐备" : "缺失", note: dc.sixViewCompleted ? "满足视图比对基础" : "需补齐主/后/左/右/俯/仰视图及立体图" },
        { dimension: "产品外部形状与轮廓", status: dc.shapeDifference, note: "外观专利“整体观察、综合判断”中形状权重最高" },
        { dimension: "表面图案与装饰纹路", status: dc.patternDifference, note: "需关注惯常设计与显著设计特征差异" },
        { dimension: "色彩组合与配色方案", status: dc.colorDifference, note: "仅在权利人请求保护色彩时作为关键对比要素" },
        { dimension: "一般消费者整体视觉效果", status: dc.overallVisualImpression, note: "必须由人工代理师确认，引擎不作自动化像素近似判定" }
      ];
      const riskSummary = dc.overallVisualImpression === "similar" || dc.shapeDifference === "minimal" && dc.patternDifference === "minimal" ? "高风险：存在明显视觉近似线索，建议人工重点复核局部设计要点并评估规避改型。" : dc.overallVisualImpression === "unreviewed" ? "待人工确认：尚未录入整体视觉观察结论，不得视为低风险。" : "中低风险：人工已录入显著差异，仍需留存对比图样与设计特征来源。";
      designVisualChecklist = {
        productName: dc.productName,
        referenceDesignId: dc.referenceDesignId,
        pixelSimilarityAutomated: false,
        humanVerificationRequired: true,
        dimensions,
        riskSummary
      };
    }
    const reportMarkdown = [
      `## 知识产权防御矩阵与外观核查清单（${activeStandards.ruleSetId} v${activeStandards.policyVersion}）`,
      "",
      `- **行业布局簇**：${cluster.label}（尼斯分类 ${activeStandards.niceClassificationEdition}）`,
      `- **当前覆盖率**：${coveragePct}%（已注册 ${hitTargets}/${totalTargets} 类）`,
      `- **缺失核心类别**：${missingCoreClasses.length ? missingCoreClasses.map((c) => `第${c}类`).join("、") : "无"}`,
      `- **建议补强防御类别**：${missingDefensiveClasses.length ? missingDefensiveClasses.map((c) => `第${c}类`).join("、") : "无"}`,
      `- **布局依据**：${cluster.rationale}`,
      ...designVisualChecklist ? [
        "",
        `### 外观设计人工比对核查：${designVisualChecklist.productName} vs ${designVisualChecklist.referenceDesignId}`,
        `- **风险评估**：${designVisualChecklist.riskSummary}`,
        ...designVisualChecklist.dimensions.map((d) => `- **${d.dimension}**：${d.status}（${d.note}）`)
      ] : [],
      "",
      `> ${DEFENSE_DISCLAIMER}`
    ].join("\n");
    return {
      schemaVersion: 1,
      policyRuleSetId: activeStandards.ruleSetId,
      policyVersion: activeStandards.policyVersion,
      niceClassificationEdition: activeStandards.niceClassificationEdition,
      filingTypeRules: activeStandards.filingTypes,
      recommendedCluster: cluster,
      missingCoreClasses,
      missingDefensiveClasses,
      coveragePct,
      ...designVisualChecklist ? { designVisualChecklist } : {},
      reportMarkdown,
      disclaimer: DEFENSE_DISCLAIMER
    };
  }

  // src/engine/claimTree.ts
  function esc(raw) {
    return String(raw).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  var TREE_DISCLAIMER = "本权利要求依赖树拓扑图基于显式引用关系生成，辅助核查多引多、循环引用与保护层级梯度，不构成官方审查意见。";
  function buildClaimDependencyTree(input) {
    if (!Array.isArray(input.claims) || input.claims.length === 0) {
      throw new Error("权利要求依赖树至少需要 1 项权利要求");
    }
    const byNum = /* @__PURE__ */ new Map();
    for (const c of input.claims) byNum.set(c.claimNumber, c);
    const independentClaims = [];
    const dependentClaims = [];
    const issues = [];
    const multiDependent = /* @__PURE__ */ new Set();
    for (const c of input.claims) {
      const deps = Array.from(new Set(c.dependsOn ?? []));
      if (deps.length === 0) independentClaims.push(c.claimNumber);
      else {
        dependentClaims.push(c.claimNumber);
        if (deps.length > 1) multiDependent.add(c.claimNumber);
        for (const dep of deps) {
          if (!byNum.has(dep)) {
            issues.push({ code: "MISSING_PARENT_CLAIM", claimNumber: c.claimNumber, message: `权利要求${c.claimNumber}引用了不存在的权利要求${dep}` });
          } else if (dep >= c.claimNumber) {
            issues.push({ code: "FORWARD_OR_SELF_REF", claimNumber: c.claimNumber, message: `权利要求${c.claimNumber}反向或自引用权利要求${dep}` });
          }
        }
      }
    }
    for (const c of input.claims) {
      const deps = Array.from(new Set(c.dependsOn ?? []));
      if (deps.length > 1) {
        const badParent = deps.find((d) => multiDependent.has(d));
        if (badParent !== void 0) {
          issues.push({ code: "MULTI_DEP_ON_MULTI_DEP", claimNumber: c.claimNumber, message: `违反实施细则第22条：多项从属权利要求${c.claimNumber}引用了另一多项从属权利要求${badParent}` });
        }
      }
    }
    const depthMemo = /* @__PURE__ */ new Map();
    const computeDepth = (num, visiting) => {
      if (depthMemo.has(num)) return depthMemo.get(num);
      if (visiting.has(num)) {
        issues.push({ code: "CIRCULAR_DEPENDENCY", claimNumber: num, message: `权利要求${num}存在循环引用` });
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
    for (const c of input.claims) maxDepth = Math.max(maxDepth, computeDepth(c.claimNumber, /* @__PURE__ */ new Set()));
    const tiers = /* @__PURE__ */ new Map();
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
    const coords = /* @__PURE__ */ new Map();
    for (const [tier, list] of tiers.entries()) {
      const rowW = list.length * nodeW + (list.length - 1) * colGap;
      const startX = (width - rowW) / 2;
      const y = 48 + tier * (nodeH + rowGap);
      list.forEach((c, idx) => coords.set(c.claimNumber, { x: startX + idx * (nodeW + colGap), y }));
    }
    const edges = [];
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
      const pos = coords.get(c.claimNumber);
      const isIndep = (c.dependsOn ?? []).length === 0;
      const fill = badNums.has(c.claimNumber) ? "#fef2f2" : isIndep ? "#eff6ff" : "#f0fdf4";
      const stroke = badNums.has(c.claimNumber) ? "#dc2626" : isIndep ? "#2563eb" : "#16a34a";
      const label = `权${c.claimNumber} (${isIndep ? "独权" : "从权"})`;
      const snippet = c.text.replace(/\s+/g, " ").slice(0, 10);
      return [
        `<rect x="${pos.x}" y="${pos.y}" width="${nodeW}" height="${nodeH}" rx="8" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>`,
        `<text x="${pos.x + nodeW / 2}" y="${pos.y + 18}" text-anchor="middle" font-size="11" font-weight="700" fill="#0f172a">${esc(label)}</text>`,
        `<text x="${pos.x + nodeW / 2}" y="${pos.y + 34}" text-anchor="middle" font-size="9.5" fill="#475569">${esc(snippet)}</text>`
      ].join("");
    });
    const claimTreeSvg = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="权利要求依赖树">`,
      `<rect width="${width}" height="${height}" fill="#ffffff" rx="8"/>`,
      `<text x="16" y="24" font-size="13" font-weight="700" fill="#0f172a">权利要求依赖树：${esc(input.title)}（共${input.claims.length}项 · 最大深度${maxDepth + 1}层 · 风险${issues.length}项）</text>`,
      ...edges,
      ...nodes,
      `<text x="16" y="${height - 14}" font-size="10" fill="#64748b">蓝=独立权利要求 ｜ 绿=从属权利要求 ｜ 红=引证异常/细则22条风险</text>`,
      `</svg>`
    ].join("");
    return {
      schemaVersion: 1,
      title: input.title,
      totalClaims: input.claims.length,
      independentClaims,
      dependentClaims,
      maxDepth,
      issues,
      claimTreeSvg,
      disclaimer: TREE_DISCLAIMER
    };
  }

  // src/engine/globalFilingAndScope.ts
  function addMonthsIso2(iso, months) {
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) throw new Error(`无效日期格式（需 YYYY-MM-DD）：${iso}`);
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1 + months, Number(m[3])));
    return dt.toISOString().slice(0, 10);
  }
  var GLOBAL_DISCLAIMER = "本全球优先权与 PCT 期限规划按基准月数计算，未计入当地法定节假日顺延与特殊加速审查规则；正式递交前须由代理师按官方受理回执复核。";
  function buildGlobalFilingTimeline(input) {
    const targets = input.targetJurisdictions?.length ? input.targetJurisdictions : ["CN", "US", "EP"];
    const priorityMonths = input.filingType === "design" ? 6 : 12;
    const termYears = input.filingType === "invention" ? 20 : input.filingType === "design" ? 15 : 10;
    const milestones = [
      { code: "CN-BASE", date: input.firstFilingDate, label: "在先申请日（优先权基准日）", jurisdiction: "CN", legalBasis: "《专利法》第29条" },
      { code: "PARIS-DEADLINE", date: addMonthsIso2(input.firstFilingDate, priorityMonths), label: `巴黎公约优先权届满（${priorityMonths}个月）`, jurisdiction: targets.join("/"), legalBasis: "《巴黎公约》第4条" }
    ];
    if (input.filingType !== "design") {
      milestones.push(
        { code: "PCT-INTL-FILING", date: addMonthsIso2(input.firstFilingDate, 12), label: "PCT 国际申请最晚递交日", jurisdiction: "WO", legalBasis: "PCT 条约第8条" },
        { code: "PCT-PUBLISH", date: addMonthsIso2(input.firstFilingDate, 18), label: "PCT/发明申请 18 个月公开节点", jurisdiction: "WO/CN", legalBasis: "《专利法》第34条" },
        { code: "PCT-30M", date: addMonthsIso2(input.firstFilingDate, 30), label: "PCT 进入 CN/US/JP 国家阶段（30个月）", jurisdiction: "CN/US/JP", legalBasis: "PCT 条约第22/39条" },
        { code: "PCT-31M", date: addMonthsIso2(input.firstFilingDate, 31), label: "PCT 进入 EP 欧洲局国家阶段（31个月）", jurisdiction: "EP", legalBasis: "EPC Rule 159" },
        { code: "CN-SUBSTANTIVE-REQ", date: addMonthsIso2(input.firstFilingDate, 36), label: "中国发明实质审查请求最晚节点（3年）", jurisdiction: "CN", legalBasis: "《专利法》第35条" }
      );
    }
    if (input.sameDayDualFiling && input.filingType === "invention") {
      milestones.push({
        code: "DUAL-FILING-ALERT",
        date: addMonthsIso2(input.firstFilingDate, 24),
        label: "同日双报注意：发明获批授权前须声明放弃在先实用新型专利权",
        jurisdiction: "CN",
        legalBasis: "《专利法》第9条"
      });
    }
    milestones.sort((a, b) => a.date.localeCompare(b.date));
    const feeMap = {
      CN: "申请/实审官费低，符合条件可申请 70%-85% 费减",
      US: "Micro/Small/Large 实体阶梯差异大，需提前核查 IDS 披露义务",
      EP: "官费与译文/指定国成本较高，建议结合单一专利 UP 评估",
      JP: "需日语高质量翻译并注意 3 年实审请求期限",
      KR: "注意 3 年实审请求期及优先权副本 DAS 电子交换"
    };
    const estimatedOfficialFeeBands = targets.map((j) => ({ jurisdiction: j, stage: "国家阶段/巴黎直进", note: feeMap[j] ?? "按当地现行官费标准" }));
    const maxTermExpiryDate = addMonthsIso2(input.firstFilingDate, termYears * 12);
    const reportMarkdown = [
      `## 全球专利布局与 PCT/巴黎公约期限表：${input.title}`,
      "",
      `- **在先申请日**：${input.firstFilingDate} ｜ **法定最长保护期至**：${maxTermExpiryDate}（${termYears}年）`,
      "",
      "| 截止日期 | 节点 | 地域 | 法规依据 |",
      "|----------|------|------|----------|",
      ...milestones.map((m) => `| ${m.date} | ${m.label} | ${m.jurisdiction} | ${m.legalBasis} |`),
      "",
      `> ${GLOBAL_DISCLAIMER}`
    ].join("\n");
    return {
      schemaVersion: 1,
      title: input.title,
      filingType: input.filingType,
      firstFilingDate: input.firstFilingDate,
      maxTermExpiryDate,
      milestones,
      estimatedOfficialFeeBands,
      reportMarkdown,
      disclaimer: GLOBAL_DISCLAIMER
    };
  }
  function scoreClaim(text) {
    const flags = [];
    let score = 80;
    let transitionType = "unknown";
    if (/包括|包含|comprising/i.test(text)) transitionType = "open";
    else if (/由.*组成|consisting of/i.test(text)) {
      transitionType = "closed";
      score -= 25;
      flags.push("封闭式措辞“由...组成”显著收窄保护范围。");
    } else if (/基本由.*组成|consisting essentially of/i.test(text)) {
      transitionType = "semi-open";
      score -= 12;
    }
    const numericMatches = text.match(/\d+(?:\.\d+)?\s*(?:%|℃|mm|cm|nm|ms|s|Hz|kHz|MHz|W|kW|V|mV|MPa|Pa)/gi) ?? [];
    if (numericMatches.length > 0) {
      score -= Math.min(25, numericMatches.length * 6);
      flags.push(`含 ${numericMatches.length} 处数值/单位限定，缩小字面覆盖范围但增强稳定性。`);
    }
    const vagueHits = text.match(/大约|约|大致|基本|优选|例如|等|较高|较低|适当/g) ?? [];
    if (vagueHits.length > 0) flags.push(`检出模糊/非限定词（${Array.from(new Set(vagueHits)).join("、")}），易引发《专利法》第26条第4款不清楚驳回。`);
    if (text.length > 260) {
      score -= 12;
      flags.push("独立权利要求文本偏长（>260字），特征过多可能降低侵权取证与覆盖能力。");
    }
    return { score: Math.max(5, Math.min(100, score)), transitionType, flags };
  }
  function auditClaimScopeBreadth(input) {
    const orig = scoreClaim(input.originalClaimText);
    let amendedDelta;
    if (input.amendedClaimText?.trim()) {
      const amd = scoreClaim(input.amendedClaimText);
      const delta = amd.score - orig.score;
      const direction = delta < -2 ? "narrowed" : delta > 2 ? "broadened-risk" : "unchanged";
      amendedDelta = {
        amendedBreadthScore: amd.score,
        scoreDelta: delta,
        direction,
        note: direction === "narrowed" ? "修改后保护范围明显收窄，需同步评估禁止反悔原则对等同侵权的限制。" : direction === "broadened-risk" ? "⚠️ 修改后范围出现扩大迹象，严禁违反《专利法》第33条修改超范围（尤其授权后无效阶段绝对禁止扩权）！" : "保护范围宽窄度基本持平。"
      };
    }
    const reportMarkdown = [
      `## 权利要求保护范围量化评估`,
      "",
      `- **原始范围宽窄评分**：**${orig.score}/100** ｜ **过渡语类型**：${orig.transitionType}`,
      ...orig.flags.map((f) => `- ${f}`),
      ...amendedDelta ? [`- **修改后对比**：${amendedDelta.amendedBreadthScore}/100（Δ ${amendedDelta.scoreDelta >= 0 ? "+" : ""}${amendedDelta.scoreDelta}，${amendedDelta.note}）`] : []
    ].join("\n");
    return { schemaVersion: 1, breadthScore: orig.score, transitionType: orig.transitionType, flags: orig.flags, ...amendedDelta ? { amendedDelta } : {}, reportMarkdown };
  }

  // src/engine/infringementAndPct.ts
  var DISCLAIMER = "侵权“全面覆盖/等同原则”特征打分与 PCT 中英双语权利要求一致性核查均为辅助比对工具，不构成官方审查或司法侵权判定结论。";
  function extractNumbers(text) {
    return [...String(text ?? "").matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]);
  }
  function countOpenCloseSignals(text) {
    const s = String(text ?? "").toLowerCase();
    return {
      open: /包括|包含|comprising|including/.test(s),
      closed: /由.*组成|consisting of/.test(s)
    };
  }
  function evaluateInfringementAndPct(input) {
    const md2 = ["## 专利侵权判定打分卡与 PCT 双语一致性核查", ""];
    let infringementScorecard;
    let pctBilingualAudit;
    if (Array.isArray(input.features) && input.features.length > 0) {
      const literalCount = input.features.filter((f) => f.accusedMatch === "literal").length;
      const equivalentCount = input.features.filter((f) => f.accusedMatch === "equivalent").length;
      const missingCount = input.features.filter((f) => f.accusedMatch === "missing").length;
      const unreviewedCount = input.features.filter((f) => f.accusedMatch === "unreviewed").length;
      const estoppelBlocked = input.features.some((f) => f.accusedMatch === "equivalent" && f.estoppelRisk === true);
      let signal;
      if (unreviewedCount > 0) signal = "incomplete-review";
      else if (missingCount > 0) signal = "non-infringement-signal";
      else if (equivalentCount > 0 && !estoppelBlocked) signal = "possible-equivalents";
      else if (equivalentCount > 0 && estoppelBlocked) signal = "non-infringement-signal";
      else signal = "high-infringement-risk";
      infringementScorecard = {
        claimLabel: input.claimLabel?.trim() || "独立权利要求 1",
        totalFeatures: input.features.length,
        literalCount,
        equivalentCount,
        missingCount,
        unreviewedCount,
        estoppelBlocked,
        preliminarySignal: signal,
        rows: input.features
      };
      md2.push(
        `### 全面覆盖 + 等同原则核查（${infringementScorecard.claimLabel}）`,
        `- 字面落入：${literalCount} ｜ 等同落入：${equivalentCount} ｜ 缺失：${missingCount} ｜ 待复核：${unreviewedCount} ｜ 禁止反悔风险：${estoppelBlocked ? "⚠️ 触发" : "未触发"}`,
        `- 综合风险信号：**${signal}**`,
        "",
        "| 特征 | 权利要求技术特征 | 比对结果 | 禁止反悔 | 备注 |",
        "|------|------------------|----------|----------|------|",
        ...input.features.map((f) => `| ${f.featureId} | ${f.claimFeature} | ${f.accusedMatch} | ${f.estoppelRisk ? "是" : "否"} | ${f.note ?? "-"} |`),
        ""
      );
    }
    if (Array.isArray(input.bilingualClaims) && input.bilingualClaims.length > 0) {
      const issues = [];
      for (const pair2 of input.bilingualClaims) {
        const cnNums = extractNumbers(pair2.cnText).sort();
        const enNums = extractNumbers(pair2.enText).sort();
        if (cnNums.join(",") !== enNums.join(",")) {
          issues.push({
            claimNo: pair2.claimNo,
            code: "NUMERIC_MISMATCH",
            message: `权利要求 ${pair2.claimNo} 中英文数值不一致：CN=[${cnNums.join(", ")}] vs EN=[${enNums.join(", ")}]`
          });
        }
        const cnMode = countOpenCloseSignals(pair2.cnText);
        const enMode = countOpenCloseSignals(pair2.enText);
        if (cnMode.closed !== enMode.closed || cnMode.open && !enMode.open && !enMode.closed) {
          issues.push({
            claimNo: pair2.claimNo,
            code: "TRANSITION_MISMATCH",
            message: `权利要求 ${pair2.claimNo} 开放/封闭过渡词（包括/comprising vs 由…组成/consisting of）中英文不对应`
          });
        }
        if (!pair2.cnText.trim() || !pair2.enText.trim()) {
          issues.push({
            claimNo: pair2.claimNo,
            code: "EMPTY_PAIR",
            message: `权利要求 ${pair2.claimNo} 缺少中文或英文译文`
          });
        }
      }
      pctBilingualAudit = {
        pairCount: input.bilingualClaims.length,
        consistent: issues.length === 0,
        issues
      };
      md2.push(
        `### PCT 中英双语权利要求一致性核查（共 ${pair.lengthText(input.bilingualClaims.length)}）`,
        issues.length ? issues.map((i) => `- ⚠️ [${i.code}] ${i.message}`).join("\n") : "- 数值与开放/封闭过渡词均未发现明显中英差异。",
        ""
      );
    }
    if (!infringementScorecard && !pctBilingualAudit) {
      throw new Error("请至少提供 features（侵权特征比对）或 bilingualClaims（PCT 双语权利要求）之一");
    }
    md2.push(`> ${DISCLAIMER}`);
    return {
      schemaVersion: 1,
      ...infringementScorecard ? { infringementScorecard } : {},
      ...pctBilingualAudit ? { pctBilingualAudit } : {},
      reportMarkdown: md2.join("\n"),
      disclaimer: DISCLAIMER
    };
  }
  var pair = { lengthText: (n) => `${n} 项对照` };

  // engine.ts
  function record(value, label) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} 必须是对象`);
    return value;
  }
  function clone2(value) {
    return JSON.parse(JSON.stringify(value));
  }
  function canonical2(value) {
    if (value === null || typeof value !== "object") return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonical2).join(",")}]`;
    const source = value;
    return `{${Object.keys(source).sort().map((key) => `${JSON.stringify(key)}:${canonical2(source[key])}`).join(",")}}`;
  }
  function same(left, right) {
    return canonical2(left) === canonical2(right);
  }
  function positiveRevision(value, label) {
    if (!Number.isSafeInteger(value) || Number(value) < 1) throw new Error(`${label} 必须是正整数`);
    return Number(value);
  }
  function validateShape(kind, input) {
    const value = record(input, "input");
    if (kind === "patent") {
      if (typeof value.patentId !== "string" || !value.patentId.trim()) throw new Error("专利输入必须包含 patentId");
      if (!Array.isArray(value.claims) || !Array.isArray(value.materials)) throw new Error("专利输入必须包含 claims 和 materials 数组");
      if (value.procedure !== void 0) {
        const procedure = record(value.procedure, "input.procedure");
        if (!["invalidity", "office-action"].includes(String(procedure.mode)) || typeof procedure.caseId !== "string" || !procedure.caseId.trim()) {
          throw new Error("procedure 必须包含 invalidity/office-action mode 和 caseId");
        }
        for (const field of ["claimCombinations", "claimConstructions", "issues", "evidence", "invalidityGrounds", "responseOpinions", "amendments", "proceduralDeadlines"]) {
          if (!Array.isArray(procedure[field])) throw new Error(`procedure.${field} 必须是数组`);
        }
        if (procedure.amendmentVersions !== void 0 && !Array.isArray(procedure.amendmentVersions)) {
          throw new Error("procedure.amendmentVersions 必须是数组");
        }
      }
    } else if (kind === "trademark") {
      record(value.left, "input.left");
      record(value.right, "input.right");
    } else if (!Array.isArray(value.events)) throw new Error("作品输入必须包含 events 数组");
  }
  function decision(value, subjectRevision, label) {
    if (value === void 0) return void 0;
    const candidate = record(value, label);
    if (!["pending", "confirmed", "rejected"].includes(candidate.status)) throw new Error(`${label}.status 无效`);
    if (candidate.subjectRevision !== subjectRevision) {
      throw new Error(`${label} 必须明确对应当前 subjectRevision=${subjectRevision}`);
    }
    return clone2(candidate);
  }
  function applyPatentReview(input, decisions) {
    if (decisions.trademarkSigns || decisions.evidenceEvents) throw new Error("专利复核不能包含商标或作品决定");
    const claims = input.claims.map((claim) => {
      const next = decisions.patentClaims?.[claim.id];
      return next === void 0 ? claim : { ...claim, confirmation: decision(next, claim.revision, `patentClaims.${claim.id}`) };
    });
    for (const id of Object.keys(decisions.patentClaims ?? {})) {
      if (!claims.some((claim) => claim.id === id)) throw new Error(`复核决定引用了不存在的权利要求：${id}`);
    }
    return { ...input, claims };
  }
  function applyTrademarkReview(input, decisions) {
    if (decisions.patentClaims || decisions.claimRows || decisions.evidenceEvents || decisions.patentProcedure) throw new Error("商标复核不能包含专利或作品决定");
    const apply = (side, sign) => {
      const next = decisions.trademarkSigns?.[side];
      return next === void 0 ? sign : { ...sign, review: decision(next, sign.revision, `trademarkSigns.${side}`) };
    };
    return { left: apply("left", input.left), right: apply("right", input.right) };
  }
  function applyWorkReview(input, decisions) {
    if (decisions.patentClaims || decisions.claimRows || decisions.trademarkSigns || decisions.patentProcedure) throw new Error("作品复核不能包含专利或商标决定");
    const events = input.events.map((event) => {
      const next = decisions.evidenceEvents?.[event.id];
      return next === void 0 ? event : { ...event, review: decision(next, event.revision, `evidenceEvents.${event.id}`) };
    });
    for (const id of Object.keys(decisions.evidenceEvents ?? {})) {
      if (!events.some((event) => event.id === id)) throw new Error(`复核决定引用了不存在的作品事件：${id}`);
    }
    return { ...input, events };
  }
  function reviewInput(kind, input, decisions, allowEmpty = false) {
    const count = Object.keys(decisions.patentClaims ?? {}).length + Object.keys(decisions.claimRows ?? {}).length + Object.keys(decisions.evidenceEvents ?? {}).length + (decisions.patentProcedure?.length ?? 0) + (decisions.trademarkSigns?.left ? 1 : 0) + (decisions.trademarkSigns?.right ? 1 : 0);
    if (count === 0 && !allowEmpty) throw new Error("review 至少需要一项明确复核决定或答复送达回执");
    if (kind === "patent") return applyPatentReview(input, decisions);
    if (kind === "trademark") return applyTrademarkReview(input, decisions);
    return applyWorkReview(input, decisions);
  }
  function patch(previous, next, fields) {
    const output = {};
    for (const field of fields) {
      if (!same(previous[field], next[field])) output[field] = next[field];
    }
    return output;
  }
  function reviseClaim(previous, next) {
    if (!previous) {
      const created = clone2(next);
      positiveRevision(created.revision, `claim ${created.id}.revision`);
      if (created.confirmation) created.confirmation = decision(created.confirmation, created.revision, `claim ${created.id}.confirmation`);
      return created;
    }
    const revised = revisePatentClaim(previous, patch(previous, next, ["text", "claimNumber", "kind", "references", "source"]));
    if (next.revision !== revised.revision) {
      throw new Error(`权利要求 ${next.id} 的 revision 应为 ${revised.revision}；内容变化必须递增并重新确认`);
    }
    const nextDecision = decision(next.confirmation, revised.revision, `claim ${next.id}.confirmation`);
    return cleanUndefined({
      ...revised,
      ...nextDecision ? { confirmation: nextDecision } : {}
    });
  }
  function cleanUndefined(value) {
    return clone2(value);
  }
  function reviseMaterial(previous, next) {
    positiveRevision(next.revision, `material ${next.id}.revision`);
    if (!previous) return cleanUndefined({ id: next.id, text: next.text, source: next.source, revision: next.revision });
    const changes = patch(previous, next, ["text", "source"]);
    const revision = Object.keys(changes).length ? previous.revision + 1 : previous.revision;
    if (next.revision !== revision) {
      throw new Error(`材料 ${next.id} 的 revision 应为 ${revision}；内容变化必须递增，未变化不得伪造递增`);
    }
    return cleanUndefined({ id: previous.id, text: next.text, source: next.source, revision });
  }
  function revisePatentInput(previous, next) {
    if (previous.patentId !== next.patentId) throw new Error("修订不能更换 patentId；请创建新核查");
    if (previous.procedure && (!next.procedure || previous.procedure.mode !== next.procedure.mode || previous.procedure.caseId !== next.procedure.caseId)) {
      throw new Error("修订不能删除程序工作流或更换 mode/caseId；请创建新 lineage");
    }
    const claims = next.claims.map((claim) => reviseClaim(previous.claims.find((item) => item.id === claim.id), claim));
    const materials = next.materials.map((material) => reviseMaterial(previous.materials.find((item) => item.id === material.id), material));
    return cleanUndefined({
      patentId: previous.patentId,
      claims,
      ...next.selectedClaimId !== void 0 ? { selectedClaimId: next.selectedClaimId } : {},
      materials,
      normalization: next.normalization ?? "none",
      ...next.manualLocations !== void 0 ? { manualLocations: clone2(next.manualLocations) } : {},
      ...next.procedure !== void 0 ? { procedure: clone2(next.procedure) } : {}
    });
  }
  function reviseSign(previous, next, side) {
    if (previous.id !== next.id) throw new Error(`修订不能更换 ${side} 商标标识 ID`);
    const revised = reviseTrademarkSign(previous, patch(previous, next, ["text", "image", "goods", "sources"]));
    if (next.revision !== revised.revision) throw new Error(`商标 ${next.id} 的 revision 应为 ${revised.revision}`);
    const nextDecision = decision(next.review, revised.revision, `trademarkSigns.${side}`);
    return cleanUndefined({ ...revised, ...nextDecision ? { review: nextDecision } : {} });
  }
  function reviseTrademarkInput(previous, next) {
    return {
      left: reviseSign(previous.left, next.left, "left"),
      right: reviseSign(previous.right, next.right, "right")
    };
  }
  function reviseEvent(previous, next) {
    if (!previous) {
      const created = clone2(next);
      positiveRevision(created.revision, `event ${created.id}.revision`);
      if (created.review) created.review = decision(created.review, created.revision, `event ${created.id}.review`);
      return created;
    }
    const revised = reviseEvidenceEvent(previous, patch(previous, next, [
      "kind",
      "occurredAt",
      "capturedAt",
      "recordedAt",
      "assertionKey",
      "description",
      "sources"
    ]));
    if (next.revision !== revised.revision) throw new Error(`作品事件 ${next.id} 的 revision 应为 ${revised.revision}`);
    const nextDecision = decision(next.review, revised.revision, `event ${next.id}.review`);
    return cleanUndefined({ ...revised, workId: previous.workId, ...nextDecision ? { review: nextDecision } : {} });
  }
  function reviseWorkInput(previous, next) {
    if (previous.options?.workId !== next.options?.workId) throw new Error("修订不能更换 options.workId；请创建新核查");
    return cleanUndefined({
      events: next.events.map((event) => reviseEvent(previous.events.find((item) => item.id === event.id), event)),
      ...next.options ? { options: clone2(next.options) } : {}
    });
  }
  function reviseInput(kind, previous, next) {
    if (kind === "patent") return revisePatentInput(previous, next);
    if (kind === "trademark") return reviseTrademarkInput(previous, next);
    return reviseWorkInput(previous, next);
  }
  function calculate(kind, input, claimRowDecisions = {}, contentRevision = 1, patentDecisionHistory = [], responseDeliveries = [], subsequentNotices = []) {
    validateShape(kind, input);
    let qaInput;
    if (kind === "patent") {
      const typed = input;
      const baseChart = buildPatentClaimChart(typed);
      for (const rowId of Object.keys(claimRowDecisions)) {
        if (!baseChart.rows.some((row) => row.id === rowId)) throw new Error(`复核决定引用了不存在的对照行：${rowId}`);
      }
      const rows = baseChart.rows.map((row) => {
        const next = claimRowDecisions[row.id];
        return next === void 0 ? row : { ...row, review: decision(next, row.review.subjectRevision, `claimRows.${row.id}`) };
      });
      const chart = { ...baseChart, rows };
      const procedure = typed.procedure ? buildPatentProcedure(typed, chart, contentRevision, patentDecisionHistory, responseDeliveries, subsequentNotices) : void 0;
      qaInput = { kind, result: { ...chart, ...procedure ? { procedure } : {} } };
    } else if (kind === "trademark") {
      if (Object.keys(claimRowDecisions).length) throw new Error("商标结果不接受专利对照行决定");
      const typed = input;
      qaInput = { kind, result: compareTrademarkSigns(typed.left, typed.right) };
    } else {
      if (Object.keys(claimRowDecisions).length) throw new Error("作品结果不接受专利对照行决定");
      const typed = input;
      qaInput = { kind, result: buildEvidenceTimeline(typed.events, typed.options) };
    }
    const qa = runIpQa(qaInput);
    return {
      result: qaInput.result,
      qa,
      report: { format: "markdown", content: renderIpReviewMarkdown(qaInput) }
    };
  }
  function validatePatentProcedureReview(result, inputs, previousHistory, contentRevision, lineageRevision) {
    if (!inputs.length) return [...previousHistory];
    if (!result) throw new Error("patentProcedure 复核要求当前专利输入包含 procedure");
    const batch = /* @__PURE__ */ new Set();
    const appended = [];
    for (const input of inputs) {
      const candidate = record(input, "patentProcedure decision");
      if (!["qa", "analysis"].includes(candidate.targetType) || typeof candidate.targetId !== "string" || typeof candidate.fingerprint !== "string" || !Number.isSafeInteger(candidate.revision) || typeof candidate.reviewer !== "string" || !candidate.reviewer.trim() || typeof candidate.reason !== "string" || !candidate.reason.trim()) {
        throw new Error("专利程序复核必须包含 targetType/targetId/fingerprint/revision/reviewer/reason");
      }
      if (candidate.revision !== contentRevision) throw new Error(`复核 revision 已陈旧：${candidate.targetId}`);
      const key = `${candidate.targetType}\0${candidate.targetId}\0${candidate.revision}\0${candidate.fingerprint}`;
      if (batch.has(key) || previousHistory.some((entry) => `${entry.targetType}\0${entry.targetId}\0${entry.revision}\0${entry.fingerprint}` === key)) {
        throw new Error(`同一 revision/fingerprint 的复核决定不得重复：${candidate.targetId}`);
      }
      batch.add(key);
      if (candidate.targetType === "qa") {
        const issue4 = result.qaIssues.find((item) => item.id === candidate.targetId);
        if (!issue4 || issue4.fingerprint !== candidate.fingerprint || issue4.revision !== candidate.revision) {
          throw new Error(`QA 决定与当前 revision/fingerprint 不匹配：${candidate.targetId}`);
        }
        if (!["acknowledge", "reject", "revise-required"].includes(candidate.decision)) throw new Error(`QA 决定无效：${candidate.targetId}`);
        if (issue4.resolution === "revise" && candidate.decision === "acknowledge") {
          throw new Error(`revise-required QA 不可 acknowledge：${candidate.targetId}`);
        }
      } else {
        const item = result.reviewItems.find((entry) => entry.id === candidate.targetId);
        if (!item || item.fingerprint !== candidate.fingerprint || item.revision !== candidate.revision) {
          throw new Error(`分析决定与当前 revision/fingerprint 不匹配：${candidate.targetId}`);
        }
        if (!["adopt", "not-adopt"].includes(candidate.decision)) throw new Error(`分析事项只能 adopt/not-adopt：${candidate.targetId}`);
      }
      appended.push({ ...clone2(candidate), lineageRevision });
    }
    return [...previousHistory, ...appended];
  }
  function workProduct(request) {
    if (request.operation !== "deliver" || request.workProduct === void 0) {
      return { status: "draft", testOnly: false, label: "工作草稿 / WORKING DRAFT（非正式交付）" };
    }
    const candidate = record(request.workProduct, "workProduct");
    const status = candidate.status;
    if (status !== "draft" && status !== "final") throw new Error("workProduct.status 必须为 draft 或 final");
    const testOnly = candidate.testOnly === true;
    if (status === "final" && testOnly) throw new Error("test-only 成果只能是明确标记的 draft，不能作为 final");
    const standard = status === "final" ? "正式交付稿 / FINAL（仅供人工法律复核）" : testOnly ? "TEST ONLY / 测试草稿（非正式成果）" : "工作草稿 / WORKING DRAFT（非正式交付）";
    return {
      status,
      testOnly,
      label: typeof candidate.label === "string" && candidate.label.trim() ? `${standard}；${candidate.label.trim()}` : standard
    };
  }
  function assertFinalDeliveryAllowed(qa, result) {
    const procedure = "kind" in result && result.kind === "patent" ? result.procedure : void 0;
    const blockers = procedure ? [...procedure.currentReview.finalDeliveryBlockers] : [];
    if (!procedure) {
      if (qa.pendingReviewCount > 0) blockers.push("PENDING_REVIEW");
      if (qa.issues.some((issue4) => issue4.severity === "error")) blockers.push("QA_ERROR");
      if (result.kind === "patent" && result.rows.some((row) => row.review.status === "rejected")) blockers.push("REJECTED_REVIEW");
      if (result.kind === "trademark" && [result.left, result.right].some((sign) => sign.review?.status === "rejected")) blockers.push("REJECTED_REVIEW");
      if (result.kind === "work" && result.entries.some((entry) => entry.event.review?.status === "rejected")) blockers.push("REJECTED_REVIEW");
    }
    if (blockers.length) throw new Error(`正式答复/final 交付被阻止：${[...new Set(blockers)].join(", ")}；可显式交付标记草稿`);
  }
  function requireCheckpoint(request, checkpoint) {
    const value = record(checkpoint, "checkpoint");
    if (value.schemaVersion !== IP_CN_CHECKPOINT_VERSION || value.packId !== IP_CN_PACK_ID) throw new Error("checkpoint 版本或 packId 不匹配");
    if (value.kind !== request.kind) throw new Error("checkpoint 与请求的 kind 不匹配");
    positiveRevision(value.revision, "checkpoint.revision");
    if (request.operation !== "run" && value.revision !== request.expectedRevision) {
      throw new Error(`expectedRevision=${request.expectedRevision} 与当前 revision=${value.revision} 不匹配`);
    }
    validateShape(value.kind, value.input);
    return clone2(value);
  }
  function titleFor(kind) {
    return kind === "patent" ? "专利权利要求来源核查" : kind === "trademark" ? "商标材料来源核查" : "作品证据来源核查";
  }
  function documentModel(payload, generationId) {
    const marking = `${payload.workProduct.status}${payload.workProduct.testOnly ? "-test-only" : ""}`;
    const base = `${titleFor(payload.kind)}-r${payload.revision}-${marking}`;
    const classification = {
      mode: payload.workProduct.status,
      testDraft: payload.workProduct.testOnly,
      readyForFinalDelivery: payload.workProduct.status === "final",
      ruleBasis: {
        kind: "rule-free-deterministic",
        reason: "仅对冻结来源、技术特征、证据日期与人工决定作确定性映射，不依赖外部法律规则资源，也不自动形成法律结论。"
      }
    };
    const reviewRecord = {
      schemaVersion: 1,
      generatorVersion: IP_CN_GENERATOR_VERSION,
      kind: payload.kind,
      revision: payload.revision,
      workProduct: payload.workProduct,
      mode: classification.mode,
      testDraft: classification.testDraft,
      readyForFinalDelivery: classification.readyForFinalDelivery,
      ruleBasis: classification.ruleBasis,
      classification,
      sourceFingerprint: payload.sourceFingerprint,
      input: payload.input,
      result: payload.result,
      qa: payload.qa,
      sources: payload.sources,
      disclaimer: IP_CN_DISCLAIMER
    };
    const imageSourceIds = payload.kind === "trademark" ? [payload.result.left, payload.result.right].flatMap((sign) => sign.image ? [sign.image.source.id] : []) : [];
    return {
      schemaVersion: 1,
      generatorVersion: IP_CN_GENERATOR_VERSION,
      kind: payload.kind,
      revision: payload.revision,
      generationId,
      title: titleFor(payload.kind),
      disclaimer: IP_CN_DISCLAIMER,
      qa: payload.qa,
      report: payload.report,
      workbook: payload.workbook,
      workProduct: payload.workProduct,
      mode: classification.mode,
      testDraft: classification.testDraft,
      readyForFinalDelivery: classification.readyForFinalDelivery,
      ruleBasis: classification.ruleBasis,
      classification,
      sourceFingerprint: payload.sourceFingerprint,
      ...payload.result.kind === "patent" && payload.result.procedure ? {
        responseBinding: {
          responseFingerprint: payload.result.procedure.responseFingerprint,
          contentRevision: payload.result.procedure.currentReview.revision,
          generationId,
          adoptedAmendmentVersionId: payload.result.procedure.currentReview.adoptedAmendmentVersionId ?? null
        }
      } : {},
      artifactStage: "plan-only-no-files-created",
      imageSourceIds,
      artifacts: [
        { id: "review-json", kind: "json", relativePath: `${base}.json`, mimeType: "application/json", model: reviewRecord },
        { id: "report-markdown", kind: "markdown", relativePath: `${base}.md`, mimeType: "text/markdown", model: payload.report.content },
        {
          id: "report-docx",
          kind: "docx",
          relativePath: `${base}.docx`,
          mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          renderer: "host-required",
          sourceModel: "documentModel"
        },
        {
          id: "report-pdf",
          kind: "pdf",
          relativePath: `${base}.pdf`,
          mimeType: "application/pdf",
          renderer: "host-required",
          sourceModel: "documentModel"
        }
      ],
      archive: {
        includeReviewJson: true,
        includeMarkdown: true,
        includeHostRenderedDocx: true,
        includeHostRenderedPdf: true,
        includeFrozenSources: true,
        immutableManifest: true
      },
      publication: { mode: "immutable-new-generation", requiresReview: true, externalSubmission: false }
    };
  }
  function preparations(history) {
    const output = [...history.deliveryPreparations ?? []];
    if (history.deliveryPreparation && !output.some((item) => item.generationId === history.deliveryPreparation.generationId)) {
      output.push(history.deliveryPreparation);
    }
    return output;
  }
  function responseDeliveryReceipt(value, procedure, history, lineageRevision) {
    if (!procedure) throw new Error("答复送达回执只适用于当前 patent procedure");
    const candidate = record(value, "responseDelivery");
    const allowed = /* @__PURE__ */ new Set([
      "kind",
      "id",
      "responseFingerprint",
      "contentRevision",
      "generationId",
      "adoptedAmendmentVersionId",
      "evidenceSource",
      "receiptReference",
      "deliveredAt",
      "closesDeadlineIds",
      "note"
    ]);
    if (Object.keys(candidate).some((key) => !allowed.has(key))) {
      throw new Error("答复送达回执包含无效字段；本地 publish.artifacts/发布回执不能冒充外部送达证据");
    }
    if (candidate.kind !== "patent-response-delivery" || typeof candidate.id !== "string" || !candidate.id.trim() || typeof candidate.responseFingerprint !== "string" || !/^[a-f0-9]{64}$/i.test(candidate.responseFingerprint) || !Number.isSafeInteger(candidate.contentRevision) || Number(candidate.contentRevision) < 1 || typeof candidate.generationId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(candidate.generationId) || !(candidate.adoptedAmendmentVersionId === null || typeof candidate.adoptedAmendmentVersionId === "string" && candidate.adoptedAmendmentVersionId.trim()) || !["user", "host"].includes(String(candidate.evidenceSource)) || typeof candidate.receiptReference !== "string" || !candidate.receiptReference.trim() || typeof candidate.deliveredAt !== "string" || !candidate.deliveredAt.trim() || !Array.isArray(candidate.closesDeadlineIds) || candidate.closesDeadlineIds.some((id) => typeof id !== "string" || !id.trim())) {
      throw new Error("答复送达回执必须包含精确 fingerprint/revision/generation/采用版本及用户或宿主外部证据字段");
    }
    const closesDeadlineIds = candidate.closesDeadlineIds;
    if (new Set(closesDeadlineIds).size !== closesDeadlineIds.length) throw new Error("答复送达回执的关闭期限 ID 重复");
    const previous = history.patentResponseDeliveries ?? [];
    const current = procedure.currentResponseDelivery;
    if (candidate.contentRevision !== procedure.currentReview.revision || candidate.responseFingerprint.toLowerCase() !== procedure.responseFingerprint || candidate.adoptedAmendmentVersionId !== current.adoptedAmendmentVersionId) {
      throw new Error(`答复送达回执的 response fingerprint/content revision/采用版本已陈旧：${String(candidate.id)}`);
    }
    if (procedure.amendmentVersions.length && !current.adoptedAmendmentVersionId) {
      throw new Error("答复送达回执必须绑定唯一当前采用的 amendment version");
    }
    if (previous.some((receipt) => receipt.id === candidate.id || receipt.responseFingerprint === candidate.responseFingerprint)) {
      throw new Error(`答复送达回执重复：${String(candidate.id)}`);
    }
    const generation = preparations(history).find((item) => item.generationId === candidate.generationId);
    if (!generation?.responseBinding || generation.responseBinding.responseFingerprint !== candidate.responseFingerprint.toLowerCase() || generation.responseBinding.contentRevision !== candidate.contentRevision || generation.responseBinding.adoptedAmendmentVersionId !== candidate.adoptedAmendmentVersionId) {
      throw new Error(`答复送达回执的 generation 与精确答复绑定不匹配：${String(candidate.generationId)}`);
    }
    const deadlineIds = new Set(procedure.proceduralDeadlines.map((deadline) => deadline.id));
    if (closesDeadlineIds.some((id) => !deadlineIds.has(id))) throw new Error("答复送达回执包含不存在的关闭期限 ID");
    return {
      kind: "patent-response-delivery",
      id: candidate.id.trim(),
      responseFingerprint: candidate.responseFingerprint.toLowerCase(),
      contentRevision: Number(candidate.contentRevision),
      generationId: candidate.generationId,
      adoptedAmendmentVersionId: candidate.adoptedAmendmentVersionId,
      evidenceSource: candidate.evidenceSource,
      receiptReference: candidate.receiptReference.trim(),
      deliveredAt: candidate.deliveredAt,
      closesDeadlineIds: [...closesDeadlineIds],
      ...typeof candidate.note === "string" ? { note: candidate.note } : {},
      lineageRevision,
      externalSubmissionByPack: false,
      officialAcceptanceInferred: false,
      proceduralOutcomeInferred: false
    };
  }
  function subsequentNotice(value, previous, procedure, contentRevision, lineageRevision) {
    if (!procedure) throw new Error("后续通知登记只适用于当前 patent procedure");
    const candidate = record(value, "subsequentNotice");
    const allowed = /* @__PURE__ */ new Set(["id", "title", "receivedAt", "registeredAt", "sourceRefs", "note"]);
    if (Object.keys(candidate).some((key) => !allowed.has(key)) || typeof candidate.id !== "string" || !candidate.id.trim() || typeof candidate.title !== "string" || !candidate.title.trim() || typeof candidate.receivedAt !== "string" || !candidate.receivedAt.trim() || typeof candidate.registeredAt !== "string" || !candidate.registeredAt.trim() || !Array.isArray(candidate.sourceRefs) || !candidate.sourceRefs.length) {
      throw new Error("后续通知必须包含 ID、标题、显式接收/登记时间和来源定位");
    }
    if (previous.some((notice) => notice.id === candidate.id)) throw new Error(`后续通知重复：${candidate.id}`);
    const sourceRefs = candidate.sourceRefs.map((ref) => {
      const source = record(ref, "subsequentNotice.sourceRefs");
      if (typeof source.sourceId !== "string" || !source.sourceId.trim() || typeof source.locator !== "string" || !source.locator.trim()) throw new Error("后续通知来源必须包含 sourceId/locator");
      return {
        sourceId: source.sourceId,
        locator: source.locator,
        ...typeof source.excerpt === "string" ? { excerpt: source.excerpt } : {}
      };
    });
    const open = procedure.proceduralDeadlines.filter((deadline) => deadline.responseClosureStatus === "open");
    if (open.length) {
      throw new Error(`后续通知登记被未闭合期限阻止：${open.map((deadline) => deadline.id).join(", ")}；需明确完成或由当前精确答复送达回执关闭`);
    }
    return {
      id: candidate.id.trim(),
      title: candidate.title.trim(),
      receivedAt: candidate.receivedAt,
      registeredAt: candidate.registeredAt,
      sourceRefs,
      ...typeof candidate.note === "string" ? { note: candidate.note } : {},
      contentRevision,
      lineageRevision
    };
  }
  function makeOutput(request, input, revision, claimRowDecisions, contentRevision = 1, previousPatentHistory = [], decisionHistory = [], history = {}) {
    const previousResponseDeliveries = history.patentResponseDeliveries ?? [];
    const subsequentNotices = history.patentSubsequentNotices ?? [];
    const baseCalculated = calculate(
      request.kind,
      input,
      claimRowDecisions,
      contentRevision,
      previousPatentHistory,
      previousResponseDeliveries,
      subsequentNotices
    );
    const newPatentDecisions = request.operation === "review" ? request.decisions.patentProcedure ?? [] : [];
    const baseProcedure = baseCalculated.result.kind === "patent" ? baseCalculated.result.procedure : void 0;
    const patentDecisionHistory = validatePatentProcedureReview(
      baseProcedure,
      newPatentDecisions,
      previousPatentHistory,
      contentRevision,
      revision
    );
    const newResponseDelivery = request.operation === "review" && request.responseDelivery !== void 0 ? responseDeliveryReceipt(request.responseDelivery, baseProcedure, history, revision) : void 0;
    if (newResponseDelivery && newPatentDecisions.length) {
      throw new Error("答复送达回执必须单独追加，不能同时改变 adopt/not-adopt 决定");
    }
    const responseDeliveries = newResponseDelivery ? [...previousResponseDeliveries, newResponseDelivery] : previousResponseDeliveries;
    const calculated = newPatentDecisions.length || newResponseDelivery ? calculate(
      request.kind,
      input,
      claimRowDecisions,
      contentRevision,
      patentDecisionHistory,
      responseDeliveries,
      subsequentNotices
    ) : baseCalculated;
    const metadata = workProduct(request);
    if (request.operation === "deliver" && metadata.status === "final") assertFinalDeliveryAllowed(calculated.qa, calculated.result);
    const sourceFingerprint = calculated.result.kind === "patent" && calculated.result.procedure ? calculated.result.procedure.currentReview.sourceFingerprint : fingerprintSourceInput(input);
    const workbook = buildIpCnWorkbook(request.kind, calculated.result, calculated.qa, sourceFingerprint);
    const workProductMark = [
      `> 成果标记：${metadata.label}`,
      `> status=${metadata.status}；testOnly=${metadata.testOnly}；sourceFingerprint=${sourceFingerprint}`,
      "> 此处仅为交付计划，实际文件与发布状态只能来自宿主回执；从不对外提交。"
    ].join("\n");
    const report = {
      format: "markdown",
      content: insertIpReviewWorkProductMark(calculated.report.content, workProductMark)
    };
    const generationId = request.operation === "deliver" ? request.delivery.generationId : "";
    if (request.operation === "deliver" && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(generationId)) {
      throw new Error("deliver 必须提供文件安全的 delivery.generationId");
    }
    if (request.operation === "deliver" && preparations(history).some((item) => item.generationId === generationId)) {
      throw new Error(`delivery.generationId 已存在，不可覆盖或重复绑定：${generationId}`);
    }
    const base = {
      schemaVersion: 1,
      generatorVersion: IP_CN_GENERATOR_VERSION,
      kind: request.kind,
      revision,
      operation: request.operation,
      input,
      result: calculated.result,
      qa: calculated.qa,
      sources: calculated.qa.sources,
      report,
      workbook,
      workProduct: metadata,
      sourceFingerprint,
      disclaimer: IP_CN_DISCLAIMER,
      ...history.publications?.length ? { publications: clone2(history.publications) } : {},
      ...responseDeliveries.length ? { responseDeliveries: clone2(responseDeliveries) } : {},
      ...newResponseDelivery ? { responseDelivery: clone2(newResponseDelivery) } : {},
      ...subsequentNotices.length ? { subsequentNotices: clone2(subsequentNotices) } : {}
    };
    const output = request.operation === "deliver" ? { ...base, documentModel: documentModel(base, generationId) } : base;
    const nextDecisionHistory = request.operation === "review" ? [...decisionHistory ?? [], { lineageRevision: revision, contentRevision, decisions: clone2(request.decisions) }] : decisionHistory;
    const previousPreparations = preparations(history);
    const deliveryPreparations = request.operation === "deliver" && output.documentModel ? [...previousPreparations, clone2(output.documentModel)] : previousPreparations;
    const checkpoint = {
      schemaVersion: IP_CN_CHECKPOINT_VERSION,
      packId: IP_CN_PACK_ID,
      kind: request.kind,
      revision,
      contentRevision,
      input,
      ...claimRowDecisions && Object.keys(claimRowDecisions).length ? { claimRowDecisions: clone2(claimRowDecisions) } : {},
      ...patentDecisionHistory.length ? { patentDecisionHistory: clone2(patentDecisionHistory) } : {},
      ...nextDecisionHistory?.length ? { decisionHistory: clone2(nextDecisionHistory) } : {},
      ...deliveryPreparations.length ? { deliveryPreparations: clone2(deliveryPreparations) } : {},
      ...history.publications?.length ? { publications: clone2(history.publications) } : {},
      ...responseDeliveries.length ? { patentResponseDeliveries: clone2(responseDeliveries) } : {},
      ...subsequentNotices.length ? { patentSubsequentNotices: clone2(subsequentNotices) } : {}
    };
    return cleanUndefined({
      output,
      checkpoint,
      warnings: calculated.qa.warnings.map((warning) => `${warning.sourceId ?? "来源"} / ${warning.code}: ${warning.message}`)
    });
  }
  function recordedPublicationOutput(checkpoint) {
    const preparation = latestIpCnDeliveryPreparation(checkpoint);
    if (!preparation) throw new Error("发布历史缺少当前交付文档模型");
    const contentRevision = checkpoint.contentRevision ?? 1;
    const calculated = calculate(
      checkpoint.kind,
      checkpoint.input,
      checkpoint.claimRowDecisions,
      contentRevision,
      checkpoint.patentDecisionHistory ?? [],
      checkpoint.patentResponseDeliveries ?? [],
      checkpoint.patentSubsequentNotices ?? []
    );
    const sourceFingerprint = calculated.result.kind === "patent" && calculated.result.procedure ? calculated.result.procedure.currentReview.sourceFingerprint : fingerprintSourceInput(checkpoint.input);
    if (sourceFingerprint !== preparation.sourceFingerprint) throw new Error("发布记录时的来源指纹与当前原始输入不一致");
    const currentProcedure = calculated.result.kind === "patent" ? calculated.result.procedure : void 0;
    if (currentProcedure && (!preparation.responseBinding || preparation.responseBinding.responseFingerprint !== currentProcedure.responseFingerprint || preparation.responseBinding.contentRevision !== contentRevision || preparation.responseBinding.adoptedAmendmentVersionId !== currentProcedure.currentResponseDelivery.adoptedAmendmentVersionId)) {
      throw new Error("发布记录的 generation 与当前精确答复 fingerprint/revision/采用版本不一致");
    }
    const output = {
      schemaVersion: 1,
      generatorVersion: IP_CN_GENERATOR_VERSION,
      kind: checkpoint.kind,
      revision: checkpoint.revision,
      operation: "deliver",
      input: checkpoint.input,
      result: calculated.result,
      qa: calculated.qa,
      sources: calculated.qa.sources,
      report: calculated.report,
      workbook: buildIpCnWorkbook(checkpoint.kind, calculated.result, calculated.qa, sourceFingerprint),
      workProduct: preparation.workProduct,
      sourceFingerprint,
      disclaimer: IP_CN_DISCLAIMER,
      documentModel: preparation,
      publications: clone2(checkpoint.publications ?? []),
      publication: clone2(checkpoint.publications.at(-1)),
      ...checkpoint.patentResponseDeliveries?.length ? { responseDeliveries: clone2(checkpoint.patentResponseDeliveries) } : {},
      ...checkpoint.patentSubsequentNotices?.length ? { subsequentNotices: clone2(checkpoint.patentSubsequentNotices) } : {}
    };
    return cleanUndefined({
      output,
      checkpoint,
      warnings: calculated.qa.warnings.map((warning) => `${warning.sourceId ?? "来源"} / ${warning.code}: ${warning.message}`)
    });
  }
  function preflightTrademark(raw, checkpoint) {
    if (checkpoint !== void 0) throw new Error("商标真实材料预检只接受全新的 run，不接受 checkpoint");
    const envelope = raw;
    const request = record(envelope.engineRequest, "engineRequest");
    if (request.schemaVersion !== 1 || request.operation !== "run" || request.kind !== "trademark") {
      throw new Error("商标真实材料预检只接受 trademark 的全新 run；拒绝非 run 或 checkpoint");
    }
    if (!Array.isArray(envelope.frozenMaterials) || envelope.frozenMaterials.length < 2) {
      throw new Error("真实内容预检需要 host.material.freeze 返回左右真实材料；结构化 JSON 不能冒充内容预检");
    }
    const materials = /* @__PURE__ */ new Map();
    for (const value of envelope.frozenMaterials) {
      const material = record(value, "frozenMaterials item");
      const sourceId = typeof material.sourceId === "string" ? material.sourceId : "";
      if (!sourceId || materials.has(sourceId) || typeof material.path !== "string" || !material.path || typeof material.originalPath !== "string" || !material.originalPath || !Number.isSafeInteger(material.size) || Number(material.size) <= 0 || typeof material.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(material.sha256)) {
        throw new Error("真实内容预检的冻结材料描述无效或重复");
      }
      materials.set(sourceId, material);
    }
    validateShape("trademark", request.input);
    const input = clone2(request.input);
    for (const side of ["left", "right"]) {
      const sign = record(input[side], `input.${side}`);
      if (!sign.image) throw new Error(`真实内容预检必须同时提供左右 PNG/JPEG：缺少 ${side}`);
      const image2 = record(sign.image, `input.${side}.image`);
      const source = record(image2.source, `input.${side}.image.source`);
      const sourceId = typeof source.id === "string" ? source.id : "";
      const material = materials.get(sourceId);
      if (!material) throw new Error(`真实内容预检的 ${side} 图样没有对应冻结材料`);
      if (!["image/png", "image/jpeg"].includes(String(image2.mimeType)) || !Number.isSafeInteger(image2.width) || Number(image2.width) <= 0 || !Number.isSafeInteger(image2.height) || Number(image2.height) <= 0 || !Number.isSafeInteger(image2.byteLength) || Number(image2.byteLength) <= 0 || typeof image2.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(image2.sha256) || typeof image2.uri !== "string" || !image2.uri || typeof source.uri !== "string" || !source.uri) {
        throw new Error(`真实内容预检的 ${side} 图样必须是 host.image.metadata 解码的真实 PNG/JPEG`);
      }
      if (material.sha256 !== image2.sha256 || source.sha256 !== image2.sha256 || Number(material.size) !== Number(image2.byteLength)) {
        throw new Error(`真实内容预检的 ${side} 图样元数据与冻结字节不一致`);
      }
    }
    const comparison = compareTrademarkSigns(input.left, input.right);
    const qa = runIpQa({ kind: "trademark", result: comparison });
    const exactDescriptionCount = comparison.goodsRows.filter((row) => row.kind === "exact-description").length;
    const sameClassIntersectionCount = comparison.goodsRows.length - exactDescriptionCount;
    const goodsStatus = exactDescriptionCount > 0 ? "exact-description" : sameClassIntersectionCount > 0 ? "same-class-intersection" : input.left.goods.length && input.right.goods.length ? "no-comparable-same-class-version" : "unknown";
    const quality = (side) => {
      const counts = {};
      const sign = input[side];
      const sources = [...sign.sources, ...sign.image ? [sign.image.source] : [], ...sign.goods.flatMap((item) => item.sources)];
      for (const source of sources) {
        if (["original", "verified-copy", "unverified-copy", "ocr", "manual", "unknown"].includes(source.quality)) {
          counts[source.quality] = (counts[source.quality] ?? 0) + 1;
        }
      }
      return counts;
    };
    const image = (side) => {
      const value = input[side].image;
      return { mimeType: value.mimeType, width: value.width, height: value.height, byteLength: value.byteLength, sha256: value.sha256.toLowerCase() };
    };
    const issues = qa.issues.map((issue4) => ({ code: issue4.code, severity: issue4.severity }));
    const warnings = qa.warnings.map((warning) => ({ code: warning.code }));
    return cleanUndefined({
      output: {
        currentStep: "preflight",
        preflightOnly: true,
        kind: "trademark",
        revision: 1,
        text: { status: comparison.text.status },
        goods: {
          status: goodsStatus,
          leftItemCount: input.left.goods.length,
          rightItemCount: input.right.goods.length,
          comparisonRowCount: comparison.goodsRows.length,
          exactDescriptionCount,
          sameClassIntersectionCount
        },
        images: { left: image("left"), right: image("right") },
        issues,
        warnings,
        sourceQuality: { left: quality("left"), right: quality("right") },
        counts: {
          issueCount: issues.length,
          warningCount: warnings.length,
          errorCount: issues.filter((issue4) => issue4.severity === "error").length,
          warningIssueCount: issues.filter((issue4) => issue4.severity === "warning").length,
          infoCount: issues.filter((issue4) => issue4.severity === "info").length
        },
        boundary: {
          imageSimilarity: "not-performed",
          confusionAssessment: "not-performed",
          legalConclusion: "not-provided",
          checkpointCreated: false,
          reportCreated: false,
          deliveryCreated: false,
          publicationCreated: false,
          externalSubmission: false
        }
      },
      warnings: [.../* @__PURE__ */ new Set([
        "TRADEMARK_PREFLIGHT_ONLY",
        ...issues.map((issue4) => `ISSUE:${issue4.code}`),
        ...warnings.map((warning) => `SOURCE_WARNING:${warning.code}`)
      ])].sort()
    });
  }
  function run(input, checkpoint) {
    const raw = clone2(record(input, "input"));
    if (raw.action === IP_CN_TRADEMARK_PREFLIGHT_ACTION) return preflightTrademark(raw, checkpoint);
    if (raw.action === "ip-cn-draft-filing") {
      const draftInput = record(raw.draft ?? raw.input ?? raw, "draft");
      const draft = generateIpFilingDraft(draftInput);
      return clone2({
        output: draft,
        warnings: draft.qaIssues.map((item) => `ISSUE:${item.code}`)
      });
    }
    if (raw.action === "ip-cn-draft-specification") {
      const specInput = record(raw.specification ?? raw.input ?? raw, "specification");
      const spec = generatePatentSpecification(specInput);
      return clone2({
        output: spec,
        warnings: spec.supportAudit.enablementFindings
      });
    }
    if (raw.action === "ip-cn-patentability-check") {
      const patInput = record(raw.patentability ?? raw.input ?? raw, "patentability");
      const pat = analyzePatentabilityThreeStep(patInput);
      return clone2({
        output: pat,
        warnings: pat.noveltyRisk === "high" ? ["NOVELTY_HIGH_RISK"] : pat.threeStepAnalysis.step3ObviousnessRisk === "high" ? ["INVENTIVE_STEP_HIGH_RISK"] : []
      });
    }
    if (raw.action === "ip-cn-oa-response") {
      const oaInput = record(raw.oa ?? raw.input ?? raw, "oa");
      const oa = generateOaResponse(oaInput);
      return clone2({
        output: oa,
        warnings: [
          ...oa.article33Passed ? [] : ["ARTICLE_33_OUT_OF_SCOPE_RISK"],
          ...oa.estoppelWarnings
        ]
      });
    }
    if (raw.action === "ip-cn-fto-analysis") {
      const ftoInput = record(raw.fto ?? raw.input ?? raw, "fto");
      const fto = evaluateFtoInfringement(ftoInput);
      return clone2({
        output: fto,
        warnings: fto.allElementsCovered ? [`FTO_RISK:${fto.riskLevel}`] : []
      });
    }
    if (raw.action === "ip-cn-portfolio-strategy") {
      const stratInput = record(raw.strategy ?? raw.input ?? raw, "strategy");
      const strat = buildIpPortfolioStrategy(stratInput);
      return clone2({
        output: strat,
        warnings: strat.moatScore < 60 ? ["IP_MOAT_SCORE_LOW"] : []
      });
    }
    if (raw.action === "ip-cn-prior-art-chart") {
      const chartInput = record(raw.chart ?? raw.input ?? raw, "chart");
      const chart = buildPriorArtFeatureChart(chartInput);
      return clone2({
        output: chart,
        warnings: chart.noveltyRisk === "high" ? ["NOVELTY_HIGH_RISK"] : chart.combinationWarnings
      });
    }
    if (raw.action === "ip-cn-defense-matrix") {
      const defInput = record(raw.defense ?? raw.input ?? raw, "defense");
      const ovEnv = raw.__rulepackOverlay && typeof raw.__rulepackOverlay === "object" ? raw.__rulepackOverlay : void 0;
      const ov = ovEnv && ovEnv.payload && typeof ovEnv.payload === "object" ? ovEnv.payload : void 0;
      const mergedOv = ovEnv ? { ...ov ?? {}, policyVersion: typeof ovEnv.policyVersion === "string" ? ovEnv.policyVersion : ov?.policyVersion } : void 0;
      const defense = buildIpDefenseMatrix(defInput, mergedOv);
      return clone2({
        output: defense,
        warnings: defense.missingCoreClasses.length ? ["MISSING_CORE_TRADEMARK_CLASS"] : []
      });
    }
    if (raw.action === "ip-cn-infringement-pct") {
      const infInput = record(raw.infringement ?? raw.input ?? raw, "infringement");
      const out = evaluateInfringementAndPct(infInput);
      return clone2({
        output: out,
        warnings: out.pctBilingualAudit?.issues.map((i) => i.code) ?? []
      });
    }
    if (raw.action === "ip-cn-claim-tree") {
      const treeInput = record(raw.claimTree ?? raw.input ?? raw, "claimTree");
      const tree = buildClaimDependencyTree(treeInput);
      return clone2({
        output: tree,
        warnings: tree.issues.map((i) => i.code)
      });
    }
    if (raw.action === "ip-cn-global-timeline") {
      const tlInput = record(raw.timeline ?? raw.input ?? raw, "timeline");
      const tl = buildGlobalFilingTimeline(tlInput);
      return clone2({ output: tl, warnings: [] });
    }
    if (raw.action === "ip-cn-claim-scope") {
      const scInput = record(raw.scope ?? raw.input ?? raw, "scope");
      const sc = auditClaimScopeBreadth(scInput);
      return clone2({
        output: sc,
        warnings: sc.amendedDelta?.direction === "broadened-risk" ? ["ARTICLE_33_BROADENING_RISK"] : []
      });
    }
    const request = raw;
    if (request.action === "record-publication") {
      const recorded = recordIpCnPublication(clone2(record(checkpoint, "checkpoint")), request);
      return recordedPublicationOutput(recorded);
    }
    if (request.schemaVersion !== 1) throw new Error("input.schemaVersion 必须为 1");
    if (!["patent", "trademark", "work"].includes(request.kind)) throw new Error("仅支持 patent、trademark、work");
    if (!["run", "revise", "review", "deliver"].includes(request.operation)) throw new Error("不支持的 operation");
    if (request.operation === "run") {
      if (checkpoint !== void 0) throw new Error("run 创建新 lineage，不接受既有 checkpoint；修订请使用 revise");
      const next = clone2(request.input);
      return makeOutput(request, next, 1, void 0, 1);
    }
    const previous = requireCheckpoint(request, checkpoint);
    const contentRevision = previous.contentRevision ?? 1;
    positiveRevision(contentRevision, "checkpoint.contentRevision");
    if (request.operation === "revise") {
      const next = reviseInput(request.kind, previous.input, clone2(request.input));
      let history = previous;
      if (request.subsequentNotice !== void 0) {
        const current = calculate(
          previous.kind,
          previous.input,
          previous.claimRowDecisions,
          contentRevision,
          previous.patentDecisionHistory ?? [],
          previous.patentResponseDeliveries ?? [],
          previous.patentSubsequentNotices ?? []
        );
        const notice = subsequentNotice(
          request.subsequentNotice,
          previous.patentSubsequentNotices ?? [],
          current.result.kind === "patent" ? current.result.procedure : void 0,
          contentRevision + 1,
          previous.revision + 1
        );
        history = { ...previous, patentSubsequentNotices: [...previous.patentSubsequentNotices ?? [], notice] };
      }
      return makeOutput(
        request,
        next,
        previous.revision + 1,
        void 0,
        contentRevision + 1,
        previous.patentDecisionHistory ?? [],
        previous.decisionHistory ?? [],
        history
      );
    }
    if (request.operation === "review") {
      const next = reviewInput(request.kind, previous.input, request.decisions, request.responseDelivery !== void 0);
      const rows = request.kind === "patent" ? { ...previous.claimRowDecisions ?? {}, ...request.decisions.claimRows ?? {} } : previous.claimRowDecisions;
      return makeOutput(
        request,
        next,
        previous.revision + 1,
        rows,
        contentRevision,
        previous.patentDecisionHistory ?? [],
        previous.decisionHistory ?? [],
        previous
      );
    }
    return makeOutput(
      request,
      previous.input,
      previous.revision,
      previous.claimRowDecisions,
      contentRevision,
      previous.patentDecisionHistory ?? [],
      previous.decisionHistory ?? [],
      previous
    );
  }
  globalThis.run = run;
})();

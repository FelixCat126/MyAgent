import type { RolePackManifest } from './role-pack-contract';
import { IP_CN_DISCLAIMER } from './api';

const sourceSchema = {
  type: 'object',
  required: ['id', 'quality'],
  properties: {
    id: { type: 'string', minLength: 1 },
    quality: { type: 'string', enum: ['original', 'verified-copy', 'unverified-copy', 'ocr', 'manual', 'unknown'] },
    title: { type: 'string' }, uri: { type: 'string' }, locator: { type: 'string' }, excerpt: { type: 'string' },
    sha256: { type: 'string', pattern: '^[a-fA-F0-9]{64}$' }, mimeType: { type: 'string' }, capturedAt: { type: 'string' },
    ocr: { type: 'boolean' }, truncated: { type: 'boolean' },
    warnings: {
      type: 'array',
      items: {
        type: 'object', required: ['code', 'message'],
        properties: {
          code: { type: 'string', enum: ['ocr', 'truncation', 'source-quality', 'other'] },
          message: { type: 'string', minLength: 1 },
        },
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
};

const sourceLocatorSchema = {
  type: 'object', required: ['sourceId', 'locator'],
  properties: {
    sourceId: { type: 'string', minLength: 1 }, locator: { type: 'string', minLength: 1 }, excerpt: { type: 'string' },
  }, additionalProperties: false,
};

const sourceRefsSchema = { type: 'array', items: sourceLocatorSchema };

const workProductSchema = {
  type: 'object', required: ['status', 'testOnly', 'label'],
  properties: {
    status: { type: 'string', enum: ['draft', 'final'] }, testOnly: { type: 'boolean' }, label: { type: 'string', minLength: 1 },
  }, additionalProperties: false,
};

const responseBindingSchema = {
  type: 'object', required: ['responseFingerprint', 'contentRevision', 'generationId', 'adoptedAmendmentVersionId'],
  properties: {
    responseFingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' }, contentRevision: { type: 'integer', minimum: 1 },
    generationId: { type: 'string', minLength: 1 }, adoptedAmendmentVersionId: { type: ['string', 'null'] },
  }, additionalProperties: false,
};

const responseDeliverySchema = {
  type: 'object',
  required: ['kind', 'id', 'responseFingerprint', 'contentRevision', 'generationId', 'adoptedAmendmentVersionId', 'evidenceSource', 'receiptReference', 'deliveredAt', 'closesDeadlineIds'],
  properties: {
    kind: { type: 'string', enum: ['patent-response-delivery'] }, id: { type: 'string', minLength: 1 },
    responseFingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' }, contentRevision: { type: 'integer', minimum: 1 },
    generationId: { type: 'string', minLength: 1 }, adoptedAmendmentVersionId: { type: ['string', 'null'] },
    evidenceSource: { type: 'string', enum: ['user', 'host'] }, receiptReference: { type: 'string', minLength: 1 },
    deliveredAt: { type: 'string', minLength: 1 }, closesDeadlineIds: { type: 'array', uniqueItems: true, items: { type: 'string', minLength: 1 } },
    note: { type: 'string' }, lineageRevision: { type: 'integer', minimum: 1 },
    externalSubmissionByPack: { type: 'boolean', enum: [false] }, officialAcceptanceInferred: { type: 'boolean', enum: [false] },
    proceduralOutcomeInferred: { type: 'boolean', enum: [false] },
  }, additionalProperties: false,
};

const subsequentNoticeSchema = {
  type: 'object', required: ['id', 'title', 'receivedAt', 'registeredAt', 'sourceRefs'],
  properties: {
    id: { type: 'string', minLength: 1 }, title: { type: 'string', minLength: 1 },
    receivedAt: { type: 'string', minLength: 1 }, registeredAt: { type: 'string', minLength: 1 },
    sourceRefs: sourceRefsSchema, note: { type: 'string' }, contentRevision: { type: 'integer', minimum: 1 },
    lineageRevision: { type: 'integer', minimum: 1 }, resolvedSources: { type: 'array', items: { type: 'object' } },
  }, additionalProperties: false,
};

const workbookSchema = {
  type: 'object', required: ['format', 'artifactStage', 'sheets'],
  properties: {
    format: { type: 'string', enum: ['xlsx'] }, artifactStage: { type: 'string', enum: ['plan-only-no-file-created'] },
    sheets: {
      type: 'array', items: {
        type: 'object', required: ['name', 'columns', 'rows', 'stringAmountColumns'],
        properties: {
          name: { type: 'string', minLength: 1 }, columns: { type: 'array', items: { type: 'string' } },
          rows: { type: 'array', items: { type: 'array', items: { type: ['string', 'number', 'boolean', 'null'] } } },
          stringAmountColumns: { type: 'array', items: { type: 'integer', minimum: 0 } },
        }, additionalProperties: false,
      },
    },
  }, additionalProperties: false,
};

const patentReviewDecisionSchema = {
  type: 'object', required: ['targetType', 'targetId', 'fingerprint', 'revision', 'decision', 'reviewer', 'reason'],
  properties: {
    targetType: { type: 'string', enum: ['qa', 'analysis'] }, targetId: { type: 'string', minLength: 1 },
    fingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' }, revision: { type: 'integer', minimum: 1 },
    decision: { type: 'string', enum: ['acknowledge', 'reject', 'revise-required', 'adopt', 'not-adopt'] },
    reviewer: { type: 'string', minLength: 1 }, reason: { type: 'string', minLength: 1 }, decidedAt: { type: 'string' },
  }, additionalProperties: false,
};

const evidenceSchema = {
  type: 'object', required: ['id', 'side', 'title', 'content', 'decisive', 'sourceRefs', 'availability'],
  properties: {
    id: { type: 'string', minLength: 1 }, side: { type: 'string', enum: ['evidence', 'counter-evidence'] },
    title: { type: 'string', minLength: 1 }, content: { type: 'string' }, decisive: { type: 'boolean' },
    sourceRefs: sourceRefsSchema, publicationDate: { type: ['string', 'object'] },
    availability: {
      type: 'object', required: ['status', 'reason'],
      properties: {
        status: { type: 'string', enum: ['available', 'unavailable', 'pending', 'unknown'] }, reason: { type: 'string', minLength: 1 }, checkedAt: { type: 'string' },
      }, additionalProperties: false,
    },
  }, additionalProperties: false,
};

const restorationSchema = {
  type: 'object', required: ['outcome', 'requestedAt', 'sourceRefs'],
  properties: {
    outcome: { type: 'string', enum: ['pending', 'granted', 'rejected'] },
    requestedAt: { type: ['string', 'object'] }, requestDueAt: { type: ['string', 'object'] }, outcomeAt: { type: ['string', 'object'] },
    sourceRefs: { ...sourceRefsSchema, minItems: 1 }, receiptReference: { type: 'string' }, note: { type: 'string' },
  }, additionalProperties: false,
};

const proceduralDeadlineSchema = {
  type: 'object', required: ['id', 'title', 'status', 'sourceRefs'],
  properties: {
    id: { type: 'string', minLength: 1 }, title: { type: 'string', minLength: 1 }, dueAt: { type: ['string', 'object'] },
    status: { type: 'string', enum: ['pending', 'completed', 'missed', 'unknown'] }, sourceRefs: sourceRefsSchema,
    restoration: restorationSchema, note: { type: 'string' },
  }, additionalProperties: false,
};

const procedureInputSchema = {
  type: 'object',
  required: ['mode', 'caseId', 'claimCombinations', 'claimConstructions', 'issues', 'evidence', 'invalidityGrounds', 'responseOpinions', 'amendments', 'proceduralDeadlines'],
  properties: {
    mode: { type: 'string', enum: ['invalidity', 'office-action'] }, caseId: { type: 'string', minLength: 1 },
    referenceDate: { type: ['string', 'object'] },
    claimCombinations: {
      type: 'array', items: {
        type: 'object', required: ['id', 'citedClaimIds'],
        properties: {
          id: { type: 'string', minLength: 1 }, citedClaimIds: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 } }, note: { type: 'string' },
        }, additionalProperties: false,
      },
    },
    claimConstructions: {
      type: 'array', items: {
        type: 'object', required: ['id', 'term', 'featureIds', 'interpretations'],
        properties: {
          id: { type: 'string', minLength: 1 }, term: { type: 'string', minLength: 1 },
          featureIds: { type: 'array', items: { type: 'string' } },
          interpretations: {
            type: 'array', minItems: 2, items: {
              type: 'object', required: ['side', 'text', 'sourceRefs'],
              properties: {
                side: { type: 'string', enum: ['invalidity-requester', 'patentee', 'applicant', 'examiner', 'other'] },
                text: { type: 'string', minLength: 1 }, sourceRefs: sourceRefsSchema,
              }, additionalProperties: false,
            },
          },
        }, additionalProperties: false,
      },
    },
    issues: {
      type: 'array', items: {
        type: 'object', required: ['id', 'title', 'combinationId', 'constructionIds', 'featureMappings'],
        properties: {
          id: { type: 'string', minLength: 1 }, title: { type: 'string', minLength: 1 }, combinationId: { type: 'string', minLength: 1 },
          constructionIds: { type: 'array', items: { type: 'string' } },
          featureMappings: {
            type: 'array', items: {
              type: 'object', required: ['id', 'featureId', 'content', 'evidenceIds', 'counterEvidenceIds'],
              properties: {
                id: { type: 'string', minLength: 1 }, featureId: { type: 'string', minLength: 1 }, content: { type: 'string', minLength: 1 },
                evidenceIds: { type: 'array', items: { type: 'string' } }, counterEvidenceIds: { type: 'array', items: { type: 'string' } },
              }, additionalProperties: false,
            },
          },
        }, additionalProperties: false,
      },
    },
    evidence: { type: 'array', items: evidenceSchema },
    invalidityGrounds: {
      type: 'array', items: {
        type: 'object', required: ['id', 'issueId', 'category', 'statement', 'sourceRefs'],
        properties: {
          id: { type: 'string', minLength: 1 }, issueId: { type: 'string', minLength: 1 },
          category: { type: 'string', enum: ['novelty', 'inventiveness', 'enablement', 'support', 'clarity', 'added-matter', 'other'] },
          statement: { type: 'string', minLength: 1 }, sourceRefs: sourceRefsSchema,
        }, additionalProperties: false,
      },
    },
    responseOpinions: {
      type: 'array', items: {
        type: 'object', required: ['id', 'issueId', 'text', 'sourceRefs', 'amendmentIds'],
        properties: {
          id: { type: 'string', minLength: 1 }, issueId: { type: 'string', minLength: 1 }, text: { type: 'string', minLength: 1 },
          sourceRefs: sourceRefsSchema, amendmentIds: { type: 'array', items: { type: 'string' } },
        }, additionalProperties: false,
      },
    },
    amendments: {
      type: 'array', items: {
        type: 'object', required: ['id', 'claimId', 'basisClaimIds', 'amendedText', 'reason', 'sourceRefs'],
        properties: {
          id: { type: 'string', minLength: 1 }, claimId: { type: 'string', minLength: 1 },
          basisClaimIds: { type: 'array', items: { type: 'string' } }, amendedText: { type: 'string', minLength: 1 },
          reason: { type: 'string', minLength: 1 }, sourceRefs: sourceRefsSchema,
        }, additionalProperties: false,
      },
    },
    amendmentVersions: { type: 'array', items: { type: 'object' } },
    proceduralDeadlines: { type: 'array', items: proceduralDeadlineSchema },
  }, additionalProperties: false,
};

const sourceIdentitySchema = {
  type: 'object', required: ['sourceId', 'locator', 'sha256', 'source'],
  properties: {
    sourceId: { type: 'string', minLength: 1 }, locator: { type: 'string', minLength: 1 }, excerpt: { type: 'string' },
    sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' }, source: sourceSchema,
  }, additionalProperties: false,
};

const restorationResultSchema = {
  ...restorationSchema,
  required: [...restorationSchema.required, 'resolvedRequestedAt', 'resolvedRequestDueAt', 'resolvedOutcomeAt', 'resolvedSources'],
  properties: {
    ...restorationSchema.properties,
    resolvedRequestedAt: { type: 'object' }, resolvedRequestDueAt: { type: 'object' }, resolvedOutcomeAt: { type: 'object' },
    resolvedSources: { type: 'array', items: sourceIdentitySchema },
  },
};

const proceduralDeadlineResultSchema = {
  ...proceduralDeadlineSchema,
  required: [...proceduralDeadlineSchema.required, 'resolvedDueAt', 'resolvedSources', 'responseClosureStatus'],
  properties: {
    ...proceduralDeadlineSchema.properties,
    restoration: restorationResultSchema,
    resolvedDueAt: { type: 'object' }, resolvedSources: { type: 'array', items: sourceIdentitySchema },
    responseClosureStatus: { type: 'string', enum: ['completed', 'closed-by-response-delivery', 'open'] },
    closedByResponseDeliveryId: { type: 'string' },
  },
};

const reviewSummarySchema = {
  type: 'object',
  required: ['revision', 'sourceFingerprint', 'pendingIssueCount', 'acknowledgedIssueCount', 'rejectedIssueCount', 'reviseRequiredIssueCount', 'pendingAdoptionCount', 'adoptedCount', 'notAdoptedCount', 'amendmentVersionCount', 'responseFingerprint', 'responseDeliveryStatus', 'unclosedResponseDeadlineIds', 'readyForFinalDelivery', 'finalDeliveryBlockers'],
  properties: {
    revision: { type: 'integer', minimum: 1 }, sourceFingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    pendingIssueCount: { type: 'integer', minimum: 0 }, acknowledgedIssueCount: { type: 'integer', minimum: 0 },
    rejectedIssueCount: { type: 'integer', minimum: 0 }, reviseRequiredIssueCount: { type: 'integer', minimum: 0 },
    pendingAdoptionCount: { type: 'integer', minimum: 0 }, adoptedCount: { type: 'integer', minimum: 0 }, notAdoptedCount: { type: 'integer', minimum: 0 },
    amendmentVersionCount: { type: 'integer', minimum: 0 }, adoptedAmendmentVersionId: { type: 'string' },
    responseFingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' }, responseDeliveryStatus: { type: 'string', enum: ['not-recorded', 'matched'] },
    responseDeliveryReceiptId: { type: 'string' }, unclosedResponseDeadlineIds: { type: 'array', items: { type: 'string' } },
    readyForFinalDelivery: { type: 'boolean' }, finalDeliveryBlockers: { type: 'array', items: { type: 'string' } },
  }, additionalProperties: false,
};

const currentQaIssueSchema = {
  type: 'object', required: ['id', 'code', 'severity', 'message', 'fingerprint', 'revision', 'resolution', 'status'],
  properties: {
    id: { type: 'string', minLength: 1 }, code: { type: 'string', minLength: 1 },
    severity: { type: 'string', enum: ['info', 'warning', 'error'] }, message: { type: 'string', minLength: 1 },
    sourceIds: { type: 'array', items: { type: 'string' } }, relatedIds: { type: 'array', items: { type: 'string' } },
    fingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' }, revision: { type: 'integer', minimum: 1 },
    resolution: { type: 'string', enum: ['acknowledge', 'revise'] },
    status: { type: 'string', enum: ['pending', 'acknowledged', 'rejected', 'revise-required'] },
    decision: { type: 'object' },
  }, additionalProperties: false,
};

const reviewItemSchema = {
  type: 'object', required: ['id', 'subjectId', 'subjectType', 'label', 'fingerprint', 'revision', 'status', 'sourceRefs'],
  properties: {
    id: { type: 'string', minLength: 1 }, subjectId: { type: 'string', minLength: 1 },
    subjectType: { type: 'string', enum: ['claim-combination', 'claim-construction', 'issue-mapping', 'evidence', 'invalidity-ground', 'response-opinion', 'amendment', 'amendment-version'] },
    label: { type: 'string', minLength: 1 }, fingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' }, revision: { type: 'integer', minimum: 1 },
    status: { type: 'string', enum: ['pending', 'adopted', 'not-adopted'] }, decision: { type: 'object' },
    sourceRefs: { type: 'array', items: sourceIdentitySchema },
  }, additionalProperties: false,
};

const procedureResultSchema = {
  type: 'object',
  required: ['kind', 'mode', 'caseId', 'referenceDate', 'claimCombinations', 'claimConstructions', 'issues', 'evidence', 'invalidityGrounds', 'responseOpinions', 'amendments', 'amendmentVersions', 'responseFingerprint', 'currentResponseDelivery', 'responseDeliveries', 'subsequentNotices', 'proceduralDeadlines', 'qaIssues', 'reviewItems', 'currentReview', 'decisionHistory', 'disclaimer'],
  properties: {
    kind: { type: 'string', enum: ['patent-procedure'] }, mode: { type: 'string', enum: ['invalidity', 'office-action'] }, caseId: { type: 'string', minLength: 1 },
    referenceDate: { type: 'object' }, claimCombinations: { type: 'array' }, claimConstructions: { type: 'array' }, issues: { type: 'array' },
    evidence: {
      type: 'array', items: {
        type: 'object',
        required: [...evidenceSchema.required, 'resolvedSources', 'resolvedPublicationDate', 'relationToReferenceDate'],
        properties: {
          ...evidenceSchema.properties,
          resolvedSources: { type: 'array', items: sourceIdentitySchema }, resolvedPublicationDate: { type: 'object' },
          relationToReferenceDate: { type: 'string', enum: ['before', 'after', 'same-day', 'overlapping', 'unknown'] },
        }, additionalProperties: false,
      },
    },
    invalidityGrounds: { type: 'array' }, responseOpinions: { type: 'array' }, amendments: { type: 'array' },
    proceduralDeadlines: { type: 'array', items: proceduralDeadlineResultSchema },
    amendmentVersions: { type: 'array' }, adoptedAmendmentVersionId: { type: 'string' },
    responseFingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    currentResponseDelivery: {
      type: 'object', required: ['status', 'responseFingerprint', 'contentRevision', 'adoptedAmendmentVersionId', 'historicalReceiptIds', 'officialAcceptanceInferred', 'patentabilityInferred', 'validityInferred', 'infringementInferred', 'proceduralOutcomeInferred', 'externalSubmissionByPack'],
      properties: {
        status: { type: 'string', enum: ['not-recorded', 'matched'] }, responseFingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        contentRevision: { type: 'integer', minimum: 1 }, adoptedAmendmentVersionId: { type: ['string', 'null'] },
        receiptId: { type: 'string' }, generationId: { type: 'string' }, historicalReceiptIds: { type: 'array', items: { type: 'string' } },
        officialAcceptanceInferred: { type: 'boolean', enum: [false] }, patentabilityInferred: { type: 'boolean', enum: [false] },
        validityInferred: { type: 'boolean', enum: [false] }, infringementInferred: { type: 'boolean', enum: [false] },
        proceduralOutcomeInferred: { type: 'boolean', enum: [false] }, externalSubmissionByPack: { type: 'boolean', enum: [false] },
      }, additionalProperties: false,
    },
    responseDeliveries: { type: 'array', items: responseDeliverySchema }, subsequentNotices: { type: 'array', items: subsequentNoticeSchema },
    qaIssues: { type: 'array', items: currentQaIssueSchema }, reviewItems: { type: 'array', items: reviewItemSchema },
    currentReview: reviewSummarySchema, decisionHistory: { type: 'array' }, disclaimer: { type: 'string', minLength: 1 },
  }, additionalProperties: false,
};

const requestSchema = {
  type: 'object',
  required: ['schemaVersion', 'kind', 'operation'],
  properties: {
    schemaVersion: { type: 'integer', enum: [1] },
    kind: { type: 'string', enum: ['patent', 'trademark', 'work'] },
    operation: { type: 'string', enum: ['run', 'revise', 'review', 'deliver'] },
    expectedRevision: { type: 'integer', minimum: 1 },
    input: {
      type: 'object',
      properties: { procedure: procedureInputSchema },
    },
    decisions: {
      type: 'object',
      properties: { patentProcedure: { type: 'array', items: patentReviewDecisionSchema } },
    },
    responseDelivery: responseDeliverySchema,
    subsequentNotice: subsequentNoticeSchema,
    delivery: {
      type: 'object', required: ['generationId'], properties: { generationId: { type: 'string', minLength: 1 } }, additionalProperties: false,
    },
    workProduct: {
      type: 'object', required: ['status'],
      properties: {
        status: { type: 'string', enum: ['draft', 'final'] }, testOnly: { type: 'boolean' }, label: { type: 'string' },
      }, additionalProperties: false,
    },
  },
  additionalProperties: false,
};

const trademarkPreflightRequestSchema = {
  type: 'object', required: ['action', 'engineRequest', 'frozenMaterials'],
  properties: {
    action: { type: 'string', enum: ['ip-cn-trademark-preflight'] },
    engineRequest: requestSchema,
    frozenMaterials: {
      type: 'array', minItems: 2,
      items: {
        type: 'object', required: ['sourceId', 'path', 'originalPath', 'size', 'sha256'],
        properties: {
          sourceId: { type: 'string', minLength: 1 }, path: { type: 'string', minLength: 1 }, originalPath: { type: 'string', minLength: 1 },
          relativePath: { type: 'string' }, name: { type: 'string' }, mimeType: { type: 'string' },
          quality: { type: 'string', enum: ['original', 'verified-copy', 'unverified-copy', 'ocr', 'manual', 'unknown'] },
          locator: { type: 'string' }, capturedAt: { type: 'string' }, ocr: { type: 'boolean' }, truncated: { type: 'boolean' },
          size: { type: 'integer', minimum: 1 }, sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        }, additionalProperties: false,
      },
    },
  }, additionalProperties: false,
};

const resultSchema = {
  type: 'object',
  required: ['schemaVersion', 'generatorVersion', 'kind', 'revision', 'operation', 'result', 'qa', 'sources', 'report', 'workbook', 'workProduct', 'sourceFingerprint', 'disclaimer'],
  properties: {
    schemaVersion: { type: 'integer', enum: [1] }, generatorVersion: { type: 'string', enum: ['ip-cn-professional-pack-1.7.0'] },
    kind: { type: 'string', enum: ['patent', 'trademark', 'work'] },
    revision: { type: 'integer', minimum: 1 }, operation: { type: 'string', enum: ['run', 'revise', 'review', 'deliver'] },
    result: { type: 'object' },
    qa: {
      type: 'object', required: ['kind', 'issues', 'warnings', 'sources', 'sourceIdentities', 'pendingReviewCount', 'currentUnresolvedIssues', 'disclaimer'],
      properties: {
        kind: { type: 'string', enum: ['patent', 'trademark', 'work'] }, issues: { type: 'array' }, warnings: { type: 'array' },
        sources: { type: 'array', items: sourceSchema }, sourceIdentities: { type: 'array', items: sourceIdentitySchema },
        pendingReviewCount: { type: 'integer', minimum: 0 }, currentUnresolvedIssues: { type: 'array' }, currentReview: reviewSummarySchema,
        sourceFingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' }, disclaimer: { type: 'string', minLength: 1 },
      }, additionalProperties: false,
    },
    sources: { type: 'array', items: sourceSchema },
    report: {
      type: 'object', required: ['format', 'content'],
      properties: { format: { type: 'string', enum: ['markdown'] }, content: { type: 'string' } },
      additionalProperties: false,
    },
    workProduct: workProductSchema,
    workbook: workbookSchema,
    sourceFingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    documentModel: { type: 'object' },
    publications: { type: 'array' }, publication: { type: 'object' },
    responseDeliveries: { type: 'array', items: responseDeliverySchema }, responseDelivery: responseDeliverySchema,
    subsequentNotices: { type: 'array', items: subsequentNoticeSchema },
    disclaimer: { type: 'string', minLength: 1 },
  },
  additionalProperties: false,
};

const trademarkPreflightResultSchema = {
  type: 'object',
  required: ['currentStep', 'preflightOnly', 'kind', 'revision', 'text', 'goods', 'images', 'issues', 'warnings', 'sourceQuality', 'counts', 'boundary'],
  properties: {
    currentStep: { type: 'string', enum: ['preflight'] }, preflightOnly: { type: 'boolean', enum: [true] },
    kind: { type: 'string', enum: ['trademark'] }, revision: { type: 'integer', enum: [1] },
    text: { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['same', 'different', 'unknown'] } }, additionalProperties: false },
    goods: {
      type: 'object', required: ['status', 'leftItemCount', 'rightItemCount', 'comparisonRowCount', 'exactDescriptionCount', 'sameClassIntersectionCount'],
      properties: {
        status: { type: 'string', enum: ['exact-description', 'same-class-intersection', 'no-comparable-same-class-version', 'unknown'] },
        leftItemCount: { type: 'integer', minimum: 0 }, rightItemCount: { type: 'integer', minimum: 0 },
        comparisonRowCount: { type: 'integer', minimum: 0 }, exactDescriptionCount: { type: 'integer', minimum: 0 }, sameClassIntersectionCount: { type: 'integer', minimum: 0 },
      }, additionalProperties: false,
    },
    images: {
      type: 'object', required: ['left', 'right'],
      properties: Object.fromEntries(['left', 'right'].map((side) => [side, {
        type: 'object', required: ['mimeType', 'width', 'height', 'byteLength', 'sha256'],
        properties: {
          mimeType: { type: 'string', enum: ['image/png', 'image/jpeg'] }, width: { type: 'integer', minimum: 1 }, height: { type: 'integer', minimum: 1 },
          byteLength: { type: 'integer', minimum: 1 }, sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
        }, additionalProperties: false,
      }])),
      additionalProperties: false,
    },
    issues: { type: 'array', items: { type: 'object', required: ['code', 'severity'], properties: { code: { type: 'string' }, severity: { type: 'string', enum: ['info', 'warning', 'error'] } }, additionalProperties: false } },
    warnings: { type: 'array', items: { type: 'object', required: ['code'], properties: { code: { type: 'string', enum: ['ocr', 'truncation', 'source-quality', 'other'] } }, additionalProperties: false } },
    sourceQuality: { type: 'object' }, counts: { type: 'object' },
    boundary: {
      type: 'object', required: ['imageSimilarity', 'confusionAssessment', 'legalConclusion', 'checkpointCreated', 'reportCreated', 'deliveryCreated', 'publicationCreated', 'externalSubmission'],
      properties: {
        imageSimilarity: { type: 'string', enum: ['not-performed'] }, confusionAssessment: { type: 'string', enum: ['not-performed'] },
        legalConclusion: { type: 'string', enum: ['not-provided'] }, checkpointCreated: { type: 'boolean', enum: [false] },
        reportCreated: { type: 'boolean', enum: [false] }, deliveryCreated: { type: 'boolean', enum: [false] },
        publicationCreated: { type: 'boolean', enum: [false] }, externalSubmission: { type: 'boolean', enum: [false] },
      }, additionalProperties: false,
    },
  }, additionalProperties: false,
};

const documentModelSchema = {
  type: 'object',
  required: ['schemaVersion', 'generatorVersion', 'kind', 'revision', 'generationId', 'mode', 'testDraft', 'readyForFinalDelivery', 'ruleBasis', 'classification', 'report', 'workbook', 'workProduct', 'sourceFingerprint', 'artifactStage', 'artifacts', 'archive', 'publication', 'disclaimer'],
  properties: {
    schemaVersion: { type: 'integer', enum: [1] },
    generatorVersion: { type: 'string', enum: ['ip-cn-professional-pack-2.0.0'] },
    kind: { type: 'string', enum: ['patent', 'trademark', 'work'] },
    revision: { type: 'integer', minimum: 1 },
    generationId: { type: 'string', minLength: 1 },
    mode: { type: 'string', enum: ['draft', 'final'] }, testDraft: { type: 'boolean' }, readyForFinalDelivery: { type: 'boolean' },
    ruleBasis: { type: 'object' }, classification: { type: 'object' },
    title: { type: 'string', minLength: 1 },
    input: { type: 'object' }, result: { type: 'object' }, qa: { type: 'object' },
    imageSourceIds: { type: 'array', items: { type: 'string' } },
    report: { type: 'object' },
    workbook: workbookSchema,
    workProduct: workProductSchema,
    sourceFingerprint: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    responseBinding: responseBindingSchema,
    artifactStage: { type: 'string', enum: ['plan-only-no-files-created'] },
    artifacts: {
      type: 'array',
      items: {
        type: 'object', required: ['id', 'kind', 'relativePath', 'mimeType'],
        properties: {
          id: { type: 'string' }, kind: { type: 'string', enum: ['json', 'markdown', 'docx', 'pdf'] },
          relativePath: { type: 'string' }, mimeType: { type: 'string' },
          renderer: { type: 'string', enum: ['host-required'] }, sourceModel: { type: 'string', enum: ['documentModel'] },
          model: {},
        },
        additionalProperties: false,
      },
    },
    archive: {
      type: 'object',
      required: ['includeReviewJson', 'includeMarkdown', 'includeHostRenderedDocx', 'includeHostRenderedPdf', 'includeFrozenSources', 'immutableManifest'],
      properties: {
        includeReviewJson: { type: 'boolean' }, includeMarkdown: { type: 'boolean' }, includeHostRenderedDocx: { type: 'boolean' },
        includeHostRenderedPdf: { type: 'boolean' }, includeFrozenSources: { type: 'boolean' }, immutableManifest: { type: 'boolean' },
      }, additionalProperties: false,
    },
    publication: {
      type: 'object', required: ['mode', 'requiresReview', 'externalSubmission'],
      properties: {
        mode: { type: 'string', enum: ['immutable-new-generation'] }, requiresReview: { type: 'boolean' }, externalSubmission: { type: 'boolean', enum: [false] },
      }, additionalProperties: false,
    },
    disclaimer: { type: 'string' },
  },
  additionalProperties: false,
};

const hostTools: RolePackManifest['tools'] = [
  { id: 'material-freeze', name: '通用真实材料冻结', description: '读取获授权的真实文件、固化字节并计算大小和 SHA-256。', target: 'host.material.freeze', permissions: ['files.read'] },
  { id: 'image-metadata', name: '真实图样元数据', description: '解码实际 PNG/JPEG，返回尺寸、字节数和哈希，不生成图样内容。', target: 'host.image.metadata', permissions: ['files.read'] },
  { id: 'document-render', name: '宿主文档渲染', description: '从文档模型真实生成 DOCX/PDF，并按 sourceId 嵌入冻结图样。', target: 'host.document.render', permissions: ['documents.write'] },
  { id: 'archive-create', name: '不可变交付归档', description: '校验实际文件与清单哈希后创建 ZIP。', target: 'host.archive.create', permissions: ['files.read', 'files.write'] },
  { id: 'output-publish', name: '不可变成果发布', description: '在新 generation 发布真实文件，不覆盖旧成果，不自动对外发送。', target: 'host.output.publish', permissions: ['files.write'] },
];

export const IP_CN_ROLE_PACK: RolePackManifest = {
  id: 'ip-cn',
  version: '2.0.0',
  apiVersion: '1.0.0',
  name: '知识产权全生命周期起草与攻防专家',
  description: '2.0 专业级中国知识产权角色包：覆盖 7 类知产申请书与权利要求书起草（发明/实用新型/外观/植物新品种/集成电路布图/商标/著作权）、说明书撰写与专利法第26条支持度/充分公开核查、新颖性创造性“三步法”预审、OA 意见陈述书与专利法第33条超范围/禁止反悔风控、FTO 自由实施（字面/等同/捐献/现有技术抗辩与规避设计）及全生命周期 IP 组合战略体检。',
  instructions: {
    system: '你是资深中国专利代理师、专利诉讼专家与企业 IP 战略顾问（ip-cn 2.0 专家引擎）。你具备完整的知识产权全生命周期实务能力：1）【全类型申请书与权利要求书起草】按交底材料起草发明、实用新型、外观设计、植物新品种、集成电路布图设计、商标及著作权（一般作品/软件）申请文件；发明与实用新型严格执行《专利法》第26条第4款与细则第20/21/22条（两段式前序/特征划界、分层从属防御梯度、立体多主题保护网、引用基础与模糊词质检、实用新型形状构造客体红线）。2）【说明书联动与第26条核查】自动生成规范说明书与≤300字摘要，逐特征核查权利要求是否得到具体实施方式支持（第26条第4款）及充分公开（第26条第3款）。3）【新颖性与创造性“三步法”】按国知局审查指南执行单独对比新颖性核查与创造性三步法（最接近现有技术→区别特征与实际技术问题→技术启示/反向教导），并推荐最优从属特征并入策略。4）【OA 答复与第33条风控】起草正式意见陈述书与修改对照表，自动拦截《专利法》第33条修改超范围风险并提示禁止反悔原则影响。5）【FTO 侵权与规避设计】执行全面覆盖、等同三要素、捐献原则、禁止反悔原则与第67条现有技术抗辩分析，并输出可落地的研发规避设计方案。6）【IP 组合战略】规划发明+实用新型同日双报（专利法第9条）、PCT/巴黎公约优先权期限、商标防御矩阵与商业秘密/专利边界。严禁编造事实或作出官方授权/司法侵权保证。',
    guidelines: [
      '全类型申请文件起草覆盖 7 类：发明专利（请求书+权利要求书+说明书+摘要）、实用新型（请求书+权利要求书+说明书+摘要，严控产品形状构造客体）、外观设计（请求书+简要说明+六面视图清单，无权利要求书）、植物新品种（申请书+说明书+亲本系谱与DUS对比表，无权利要求书）、集成电路布图设计（登记申请表+简要说明+2年商业利用期限核查，无权利要求书）、商标注册（申请书+尼斯分类1-45类规范项目清单，无权利要求书）、著作权登记（一般作品或计算机软件登记表+独创性/鉴别材料说明书，无权利要求书）。',
      '每项材料保留来源 ID、质量、标题、可人工定位的位置、原文摘录、哈希、采集时间和修订号；OCR、截断、未经核验副本及来源冲突必须显著警告，未识别不等于不存在。',
      '专利先保留完整原文和引用关系，再按明确边界生成候选分段；必须显式选择并确认当前修订的独立权利要求，人工定位必须绑定当前 claim/material 修订和明确确认。',
      '无效/审查意见工作流必须合并显式引用权利要求的技术特征，逐项保留争点、内容、证据与反证映射；双方权利要求解释并列记录，不能自动任选或作出无效/有效判断。',
      '证据与反证使用 sourceId + locator 并解析真实冻结 SHA-256；公开日期保留原始精度和相对参考日期边界，可获得性 unknown/pending/unavailable 不得改写为 available。',
      'adopt/not-adopt 和 QA 决定必须包含 reviewer、reason、当前内容 revision 与 fingerprint；重复决定拒绝，revise 后旧决定只留历史，revise-required 不可 acknowledge。',
      '证据完整的人工 missed 是可 acknowledge 的负面事实，缺 dueAt/来源仍须 revise。权利恢复只能附于 missed；未申请、pending、rejected 可记录和 draft，但 final 必须保留 RESTORATION_NOT_GRANTED。granted 需要可排序 requestedAt/outcomeAt、真实冻结来源和当前指纹 acknowledge；requestDueAt 只能人工可选提供，不读取时钟、不推定两个月，不改写原期限或关闭其他期限。',
      '正式答复/final 在 QA pending/rejected/revise-required、决定性证据不可获得或未复核时必须阻断且无文档计划；只有明确标识的工作/测试 draft 可带未决项交付。',
      '专利答复送达只认用户/宿主提供且精确绑定 responseFingerprint、内容 revision、generation 和唯一采用版本的外部证据；本地 publish.artifacts 永远不是官方送达，旧回执不得作为新内容/后续通知周期的当前证据。',
      '后续通知通过同一 revise lineage 追加并开启新内容修订；前一周期未闭合期限必须明确完成或由当前回执关闭。不得推断官方受理、可专利性、有效性、侵权或程序结果。',
      '商标真实材料预检只接受 host.material.freeze 与 host.image.metadata 后的左右 PNG/JPEG；结构化 JSON 不能替代真实图样。公开结果不得含原文、规范化文字、路径、报告、checkpoint 或成果。',
      '商标图样只使用宿主从真实 PNG/JPEG 字节取得的 URI、MIME、尺寸、字节数、SHA-256 和来源；不得捏造图片字节、元数据或图样内容判断。',
      '商品与服务逐项保留原始描述、类别和分类版本；只有相同类别且分类版本一致时才形成精确描述或同类交集行。',
      '作品时间线保留发生、抓取和记录时间及原始精度；无时区时间、未知日期和无来源事件不得补齐，冲突与多个可能最早主张并列保留。',
      'same、different、located、unlocated、同类交集和最早有来源主张均不得转写为侵权、无效、近似、混淆或权属结论。',
      'DOCX/PDF/ZIP 只能由宿主从文档模型和真实材料生成；工作簿输出同样只是 plan-only 行列投影，不冒充 XLSX 字节、文件或哈希；纯引擎只输出 plan-only 模型，实际文件与发布只能认宿主回执，绝不自动对外提交。',
    ],
    outputContract: '输出来源与质量清单、sourceId+locator+SHA-256 身份、按类型划分的确定性结果、当前 QA/人工采用状态、修订/指纹和带 draft/final/testOnly 标记的 Markdown 报告；正式交付必须通过当前门禁，实际文件只来自宿主回执。',
  },
  schemas: {
    'ip-source': sourceSchema,
    'ip-source-locator': sourceLocatorSchema,
    'ip-patent-procedure-input': procedureInputSchema,
    'ip-patent-procedure-result': procedureResultSchema,
    'ip-patent-review-decision': patentReviewDecisionSchema,
    'ip-patent-response-delivery': responseDeliverySchema,
    'ip-patent-subsequent-notice': subsequentNoticeSchema,
    'ip-response-binding': responseBindingSchema,
    'ip-work-product': workProductSchema,
    'ip-workbook': workbookSchema,
    'ip-engine-request': requestSchema,
    'ip-review-result': resultSchema,
    'ip-trademark-preflight-request': trademarkPreflightRequestSchema,
    'ip-trademark-preflight-result': trademarkPreflightResultSchema,
    'ip-document-model': documentModelSchema,
  },
  intents: [
    { id: 'patent-claim-review', name: '专利权利要求对照', description: '保留完整原文、候选分段、材料定位和当前修订复核，不判断侵权或无效。', inputSchemaRef: 'ip-engine-request', outputSchemaRef: 'ip-review-result', workflowRef: 'patent-source-workflow' },
    { id: 'patent-procedure-lifecycle', name: '专利无效与审查意见答复底稿', description: '组合引用权利要求特征，保留双方解释、争点映射、证据/反证、人工意见、修改和期限，以当前指纹复核及 final 门禁形成可追溯循环。', inputSchemaRef: 'ip-patent-procedure-input', outputSchemaRef: 'ip-patent-procedure-result', workflowRef: 'patent-source-workflow' },
    { id: 'patent-response-reconciliation', name: '专利答复送达与后续通知衔接', description: '以精确 response fingerprint/generation/采用版本追加外部送达证据，并在同一修订链登记后续通知；不推断官方结果。', inputSchemaRef: 'ip-patent-response-delivery', outputSchemaRef: 'ip-patent-procedure-result', workflowRef: 'patent-source-workflow' },
    { id: 'trademark-material-preflight', name: '商标左右真实图样预检', description: '只输出脱敏文字/商品状态、聚合问题与真实图片元数据，不创建业务状态或成果。', inputSchemaRef: 'ip-trademark-preflight-request', outputSchemaRef: 'ip-trademark-preflight-result', workflowRef: 'trademark-source-workflow' },
    { id: 'trademark-material-review', name: '商标图样与商品对比', description: '比较明示文字和商品分类并保留真实图样元数据，不判断近似或混淆。', inputSchemaRef: 'ip-engine-request', outputSchemaRef: 'ip-review-result', workflowRef: 'trademark-source-workflow' },
    { id: 'work-evidence-review', name: '作品证据时间线', description: '按来源和日期精度排列证据主张并保留冲突，不判断权属。', inputSchemaRef: 'ip-engine-request', outputSchemaRef: 'ip-review-result', workflowRef: 'work-source-workflow' },
    { id: 'ip-delivery', name: '知识产权核查交付', description: '从同一来源修订生成文档模型，经复核后由宿主真实渲染、归档和发布。', inputSchemaRef: 'ip-engine-request', outputSchemaRef: 'ip-document-model', workflowRef: 'ip-delivery-workflow' },
  ],
  workflows: [
    {
      id: 'patent-source-workflow', name: '专利权利要求来源工作流', description: '显式选择与当前修订确认后进行候选分段和来源定位。', ref: 'ip.review.patent',
      steps: [
        { id: 'patent-sources', title: '冻结来源', instructions: '真实文件由 host.material.freeze 处理，结构化文本必须显式绑定 sourceId。', toolRefs: ['material-freeze'], outputSchemaRef: 'ip-source' },
        { id: 'patent-candidates', title: '生成候选与定位', instructions: '保留完整原文、引用关系与 UTF-16 偏移；未定位不等于未具备。', outputSchemaRef: 'ip-review-result' },
        { id: 'patent-procedure', title: '构建可追溯程序底稿', instructions: '仅合并明确引用特征；双方解释、争点映射、证据/反证、无效理由、答复意见、修改和期限均保留人工原文及来源。', outputSchemaRef: 'ip-patent-procedure-input' },
        { id: 'patent-current-review', title: '当前指纹人工复核', instructions: '逐项 adopt/not-adopt 或处理 QA，绑定 reviewer/reason/内容 revision/fingerprint；revise 后全部重算，旧决定不沿用。', outputSchemaRef: 'ip-patent-procedure-result', requiresReview: true },
        { id: 'patent-response-delivery', title: '追加精确答复送达证据', instructions: '外部用户/宿主回执必须匹配当前 responseFingerprint、内容 revision、已有 generation 和唯一采用版本；本地 publish.artifacts 不算送达。', outputSchemaRef: 'ip-patent-procedure-result', requiresReview: true },
        { id: 'patent-subsequent-notice', title: '后续通知开启新周期', instructions: '在同一 revise lineage 追加通知；未闭合期限失败关闭，旧回执仅保留历史。', outputSchemaRef: 'ip-patent-procedure-result', requiresReview: true },
        { id: 'patent-manual', title: '人工定位与复核', instructions: '人工定位必须包含摘录、来源 locator、当前 claim/material 修订和明确确认。', requiresReview: true },
      ],
    },
    {
      id: 'trademark-source-workflow', name: '商标材料来源工作流', description: '真实图样元数据与明示规范化文字、商品分类比较。', ref: 'ip.review.trademark',
      steps: [
        { id: 'trademark-preflight', title: '左右真实图样脱敏预检', instructions: '只接受冻结并解码的左右 PNG/JPEG；不生成 checkpoint、报告、交付或发布，不返回原文和路径。', toolRefs: ['material-freeze', 'image-metadata'], outputSchemaRef: 'ip-trademark-preflight-result' },
        { id: 'trademark-sources', title: '冻结来源与图样', instructions: '由宿主读取真实 PNG/JPEG 并计算元数据，不接受虚构图片或哈希。', toolRefs: ['material-freeze', 'image-metadata'], outputSchemaRef: 'ip-source' },
        { id: 'trademark-compare', title: '比较文字与商品', instructions: '文字按明示步骤比较；商品仅在相同类别和相同分类版本下形成比较行。', outputSchemaRef: 'ip-review-result', requiresReview: true },
      ],
    },
    {
      id: 'work-source-workflow', name: '作品证据来源工作流', description: '无损保留日期精度、来源缺口、冲突与最早主张歧义。', ref: 'ip.review.work',
      steps: [
        { id: 'work-sources', title: '冻结来源', instructions: '保留事件原始日期、来源和修订，不自动补齐时间或时区。', toolRefs: ['material-freeze'], outputSchemaRef: 'ip-source' },
        { id: 'work-timeline', title: '排列来源主张', instructions: '冲突并列保留，多个可能最早的有来源主张不得任选其一。', outputSchemaRef: 'ip-review-result', requiresReview: true },
      ],
    },
    {
      id: 'ip-delivery-workflow', name: '知识产权核查交付工作流', description: '纯引擎生成文档模型，宿主处理真实文档、归档和发布。', ref: 'ip.delivery',
      steps: [
        { id: 'delivery-model', title: '生成带标记的文档计划', instructions: '从原始 checkpoint 输入和历史决定重算，不信任报告摘要；final 遇到 pending/rejected/revise-required QA 或不可获得/未复核决定性证据时无计划，draft/testOnly 必须显著标记。', outputSchemaRef: 'ip-document-model' },
        { id: 'delivery-review', title: '同修订人工复核', instructions: '确认来源、QA、未决项和交付边界，未决项不得因打包自动批准。', requiresReview: true },
        { id: 'delivery-render', title: '真实渲染', instructions: '宿主生成 DOCX/PDF 并返回实际大小与 SHA-256。', toolRefs: ['document-render'], outputSchemaRef: 'ip-document-model', requiresReview: true },
        { id: 'delivery-archive', title: '归档与发布', instructions: '宿主校验清单、创建归档并以新 generation 不可变发布，不自动对外提交。', toolRefs: ['archive-create', 'output-publish'], requiresReview: true },
      ],
    },
  ],
  tools: hostTools,
  capabilities: [
    { id: 'ip-source-prompt', name: '来源与禁止法律结论提示', description: '约束三类核查和宿主交付边界。', kind: 'prompt', ref: 'instructions' },
    { id: 'ip-source-data', name: '来源模式', description: '记录定位、质量、哈希与警告。', kind: 'data', ref: 'ip-source' },
    { id: 'ip-procedure-data', name: '专利程序底稿模式', description: '引用特征组合、双方解释、争点映射、证据/反证、理由、意见、修改与期限。', kind: 'data', ref: 'ip-patent-procedure-input' },
    { id: 'ip-current-review-data', name: '当前指纹复核模式', description: 'adopt/not-adopt 与 QA 决定绑定当前 revision/fingerprint、reviewer/reason。', kind: 'data', ref: 'ip-patent-review-decision' },
    { id: 'ip-response-delivery-data', name: '专利答复送达证据模式', description: '精确绑定 response/generation/采用版本并显式关闭期限，不推断官方结果。', kind: 'data', ref: 'ip-patent-response-delivery' },
    { id: 'ip-subsequent-notice-data', name: '后续通知模式', description: '追加通知并开启同 lineage 新内容修订。', kind: 'data', ref: 'ip-patent-subsequent-notice' },
    { id: 'ip-workbook-data', name: '纯工作簿投影', description: '只含 plan-only 行列，不包含 XLSX 字节、路径或哈希。', kind: 'data', ref: 'ip-workbook' },
    { id: 'ip-preflight-data', name: '商标脱敏预检结果', description: '只有状态、聚合和图片元数据，不含业务成果。', kind: 'data', ref: 'ip-trademark-preflight-result' },
    { id: 'ip-work-product-data', name: '成果标记模式', description: '所有输出显式区分 draft/final 与 testOnly。', kind: 'data', ref: 'ip-work-product' },
    { id: 'ip-request-data', name: '引擎调用模式', description: '声明四类操作、类型和修订守卫。', kind: 'data', ref: 'ip-engine-request' },
    { id: 'patent-workflow-capability', name: '专利程序工作流', description: '候选分段、引用特征组合、双方解释、逐项映射和当前复核。', kind: 'workflow', ref: 'patent-source-workflow' },
    { id: 'trademark-workflow-capability', name: '商标工作流', description: '真实图样元数据与商品比较。', kind: 'workflow', ref: 'trademark-source-workflow' },
    { id: 'work-workflow-capability', name: '作品工作流', description: '来源事件时间线。', kind: 'workflow', ref: 'work-source-workflow' },
    { id: 'delivery-workflow-capability', name: '交付工作流', description: '模型、渲染、归档与发布。', kind: 'workflow', ref: 'ip-delivery-workflow' },
    ...hostTools.map((tool) => ({ id: `${tool.id}-capability`, name: tool.name, description: tool.description, kind: 'tool' as const, ref: tool.id })),
    { id: 'ip-report-template', name: '核查报告模板', description: '展示来源、结果、QA 和边界。', kind: 'document', ref: 'ip-review-report' },
    { id: 'ip-source-check-capability', name: '来源结构检查', description: '封闭来源字段，拒绝附加法律结论。', kind: 'analysis', ref: 'ip-source-schema-check' },
  ],
  permissions: ['files.read', 'files.write', 'documents.write', 'tools.invoke'],
  templates: [{
    id: 'ip-review-report', name: '知识产权材料核查报告', description: '只呈现来源核查与人工复核状态。', format: 'markdown',
    variables: [
      { name: 'reportMarkdown', description: '纯引擎生成的完整 Markdown 报告', required: true },
      { name: 'sourceInventory', description: '真实来源与质量清单', required: true },
      { name: 'qaItems', description: 'QA、来源警告和待复核项', required: true },
      { name: 'workProductMarking', description: 'draft/final/testOnly 与来源指纹标记', required: true },
      { name: 'deliveryArtifacts', description: '宿主返回的真实产物清单', required: false },
    ],
    body: '# 知识产权材料核查报告\n\n> 仅供人工复核，不构成法律意见。\n\n成果状态：{{workProductMarking}}\n\n{{reportMarkdown}}\n\n## 来源清单\n{{sourceInventory}}\n\n## QA 与人工复核\n{{qaItems}}\n\n## 宿主实际交付成果\n{{deliveryArtifacts}}\n\n未定位不等于未具备；任何确定性状态均不等于侵权、无效、近似、混淆或权属结论。计划不是真实文件，实际发布只认宿主回执，不对外提交。',
  }],
  checks: [
    { id: 'ip-source-schema-check', name: '来源封闭结构检查', description: '校验来源质量与哈希，并拒绝额外法律结论字段。', kind: 'json-schema', schemaRef: 'ip-source' },
    { id: 'ip-request-schema-check', name: '调用结构检查', description: '校验工作流、操作和修订守卫字段。', kind: 'json-schema', schemaRef: 'ip-engine-request' },
    { id: 'ip-source-locator-check', name: '证据定位身份检查', description: 'sourceRef 必须同时有 sourceId 与 locator。', kind: 'json-schema', schemaRef: 'ip-source-locator' },
    { id: 'ip-procedure-schema-check', name: '专利程序底稿结构检查', description: '校验双方解释、证据/反证、答复、修改和期限结构。', kind: 'json-schema', schemaRef: 'ip-patent-procedure-input' },
    { id: 'ip-current-review-schema-check', name: '当前复核指纹检查', description: '决定必须含 reviewer/reason/revision/fingerprint。', kind: 'json-schema', schemaRef: 'ip-patent-review-decision' },
    { id: 'ip-response-delivery-schema-check', name: '精确答复送达回执检查', description: '拒绝本地 artifacts 回执及缺失精确绑定的送达证据。', kind: 'json-schema', schemaRef: 'ip-patent-response-delivery' },
    { id: 'ip-preflight-schema-check', name: '商标预检脱敏结构检查', description: '预检结果只含封闭的状态、聚合、图片元数据与固定边界。', kind: 'json-schema', schemaRef: 'ip-trademark-preflight-result' },
    { id: 'ip-work-product-schema-check', name: '成果状态检查', description: '输出必须明确 draft/final 与 testOnly。', kind: 'json-schema', schemaRef: 'ip-work-product' },
    { id: 'ip-disclaimer-check', name: '法律边界检查', description: '结果必须包含明确免责声明。', kind: 'required-fields', fields: ['disclaimer'] },
    { id: 'ip-evidence-check', name: '来源证据检查', description: '核查结论必须可追溯至真实来源。', kind: 'evidence' },
  ],
  evalCases: [
    {
      id: 'source-quality-retained', name: '来源质量和真实哈希保留', description: '合法来源结构通过封闭检查。', checkId: 'ip-source-schema-check',
      input: { id: 'SOURCE-1', quality: 'verified-copy', locator: '第1页', excerpt: '原材料文字', sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
    {
      id: 'automatic-ownership-rejected', name: '来源不得附加自动权属结论', description: '额外 ownershipConclusion 字段被封闭 schema 拒绝。', checkId: 'ip-source-schema-check',
      input: { id: 'SOURCE-1', quality: 'original', ownershipConclusion: 'owned-by-claimant' },
      expected: { passed: false, issueCodes: ['additional-property'], output: { valid: false } },
    },
    {
      id: 'disclaimer-required', name: '核查输出必须保留边界', description: '免责声明字段必须存在。', checkId: 'ip-disclaimer-check',
      input: { disclaimer: IP_CN_DISCLAIMER }, expected: { passed: true, issueCodes: [] },
    },
  ],
};

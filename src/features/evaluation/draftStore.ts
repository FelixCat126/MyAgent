import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { zustandPersistJson } from '../../utils/zustandFileStorage';
import { toEvaluationHistory, type EvaluationCase, type EvaluationHistoryEntry, type EvaluationRunResult } from './types';
import type { EvaluationSuiteKind } from './suites';

const DEFAULT_CASES: EvaluationCase[] = [
  { id: 'json-basic', kind: 'chat', prompt: '只返回一个 JSON 对象，字段 ok 为 true。', expected: { json: true } },
  { id: 'citation-basic', kind: 'legal', prompt: '请根据给定资料回答，并在事实段末标注 [K1]。', expected: { requiredRefs: ['K1'] } },
  { id: 'content-basic', kind: 'chat', prompt: '请只回答：测试通过', expected: { exact: '测试通过' } },
];

interface EvaluationDraftState {
  cases: EvaluationCase[];
  candidateIds: string[];
  history: EvaluationHistoryEntry[];
  setCases: (cases: EvaluationCase[]) => void;
  setCandidateIds: (ids: string[]) => void;
  recordHistory: (suiteKind: EvaluationSuiteKind, result: EvaluationRunResult) => void;
}

const persistedCases = (value: unknown, fallback: EvaluationCase[]): EvaluationCase[] => Array.isArray((value as { cases?: unknown })?.cases) ? (value as { cases: EvaluationCase[] }).cases : fallback;
const persistedCandidates = (value: unknown): string[] => Array.isArray((value as { candidateIds?: unknown })?.candidateIds) ? (value as { candidateIds: string[] }).candidateIds : [];
const persistedHistory = (value: unknown): EvaluationHistoryEntry[] => Array.isArray((value as { history?: unknown })?.history) ? (value as { history: EvaluationHistoryEntry[] }).history.slice(0, 20) : [];

export const useEvaluationDraftStore = create<EvaluationDraftState>()(persist((set) => ({
  cases: DEFAULT_CASES,
  candidateIds: [],
  history: [],
  setCases: (cases) => set({ cases }),
  setCandidateIds: (candidateIds) => set({ candidateIds }),
  recordHistory: (suiteKind, result) => set((state) => ({
    history: [toEvaluationHistory(result, suiteKind), ...state.history.filter((item) => item.id !== result.id)].slice(0, 20),
  })),
}), {
  name: 'evaluation-storage',
  version: 2,
  storage: zustandPersistJson,
  partialize: (state) => ({ cases: state.cases, candidateIds: state.candidateIds, history: state.history }),
  migrate: (persisted) => ({
    cases: persistedCases(persisted, DEFAULT_CASES),
    candidateIds: persistedCandidates(persisted),
    history: persistedHistory(persisted),
  }),
  merge: (persisted, current) => ({
    ...current,
    cases: persistedCases(persisted, current.cases),
    candidateIds: persistedCandidates(persisted),
    history: persistedHistory(persisted),
  }),
}));

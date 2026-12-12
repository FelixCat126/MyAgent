import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { zustandPersistJson } from '../../utils/zustandFileStorage';
import type { RedlineReport } from './types';

export interface RegisteredRedlineReport {
  report: RedlineReport;
  matterId?: string;
}

interface RedlineReportState {
  reports: RegisteredRedlineReport[];
  registerReport: (report: RedlineReport, matterId?: string) => void;
  clearReport: (reportId: string) => void;
}

export const useRedlineReportStore = create<RedlineReportState>()(persist((set) => ({
  reports: [],
  registerReport: (report, matterId) => set((state) => ({
    reports: [{ report, ...(matterId ? { matterId } : {}) }, ...state.reports.filter((item) => item.report.id !== report.id)].slice(0, 12),
  })),
  clearReport: (reportId) => set((state) => ({ reports: state.reports.filter((item) => item.report.id !== reportId) })),
}), {
  name: 'redline-reports-storage',
  version: 1,
  storage: zustandPersistJson,
  partialize: (state) => ({ reports: state.reports }),
  merge: (persisted, current) => ({
    ...current,
    reports: Array.isArray((persisted as { reports?: unknown })?.reports) ? (persisted as { reports: RegisteredRedlineReport[] }).reports.slice(0, 12) : [],
  }),
}));

export function registerRedlineReport(report: RedlineReport, matterId?: string): void {
  useRedlineReportStore.getState().registerReport(report, matterId);
}

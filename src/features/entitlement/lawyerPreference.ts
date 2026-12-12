import { create } from 'zustand';
import { PERSIST_KEYS } from '../../utils/persistKeys';

interface LawyerPreferenceState {
  autoEnabled: boolean;
  setAutoEnabled: (enabled: boolean) => void;
}

function initialAutoEnabled(): boolean {
  try {
    const parsed = JSON.parse(window.electron.persistGetSync(PERSIST_KEYS.lawyerPreference) || '{}') as { version?: unknown; autoEnabled?: unknown };
    if (parsed.version === 2 && typeof parsed.autoEnabled === 'boolean') return parsed.autoEnabled;
    return true;
  } catch {
    return true;
  }
}

export const useLawyerPreferenceStore = create<LawyerPreferenceState>((set) => ({
  autoEnabled: initialAutoEnabled(),
  setAutoEnabled: (autoEnabled) => {
    window.electron.persistSetSync(PERSIST_KEYS.lawyerPreference, JSON.stringify({ version: 2, autoEnabled }));
    set({ autoEnabled });
  },
}));

import { create } from 'zustand';
import { PERSIST_KEYS } from '../../utils/persistKeys';

interface ProfessionalPreferenceState {
  enabledByPack: Record<string, boolean>;
  setPackEnabled: (id: string, enabled: boolean) => void;
}

function initialEnabledByPack(): Record<string, boolean> {
  try {
    const value = JSON.parse(window.electron.persistGetSync(PERSIST_KEYS.professionalPreference) || '{}').enabledByPack;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    const entries = Object.entries(value).filter(
      (entry): entry is [string, boolean] => /^[a-z0-9.-]+$/i.test(entry[0]) && typeof entry[1] === 'boolean',
    );
    return Object.fromEntries(entries);
  } catch { return {}; }
}

export const useProfessionalPreferenceStore = create<ProfessionalPreferenceState>((set, get) => ({
  enabledByPack: initialEnabledByPack(),
  setPackEnabled: (id, enabled) => {
    const enabledByPack = { ...get().enabledByPack, [id]: enabled };
    window.electron.persistSetSync(PERSIST_KEYS.professionalPreference, JSON.stringify({ version: 1, enabledByPack }));
    set({ enabledByPack });
  },
}));

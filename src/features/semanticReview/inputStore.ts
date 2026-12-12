import { create } from 'zustand';
import type { HybridSemanticInput } from './types';

interface SemanticReviewInputState {
  input: HybridSemanticInput | null;
  setInput: (input: HybridSemanticInput | null) => void;
}

export const useSemanticReviewInputStore = create<SemanticReviewInputState>()((set) => ({
  input: null,
  setInput: (input) => set({ input }),
}));

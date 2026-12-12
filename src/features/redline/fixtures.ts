import type { SemanticDocument } from '../semanticDiff/types';

export function redlineFixtureDocument(path: string, text: string, line = 1): SemanticDocument {
  return { path, segments: [{ text, line }] };
}

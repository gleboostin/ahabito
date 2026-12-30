// Short introductions for the reading UI. Source lessons, question identities and
// saved course transcripts remain unchanged; the full source theory stays available.
import { introductions } from './pack/index.js';

export function theoryCopy(lesson) {
  if (!Object.hasOwn(introductions, lesson?.id)) return null;
  const copy = introductions[lesson.id];
  return {
    ...copy,
    paragraphs: [...copy.paragraphs],
    ...(copy.terms ? { terms: copy.terms.map(term => ({ ...term })) } : {}),
  };
}

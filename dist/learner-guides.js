import { guides as packGuides } from './pack/index.js';

// Reading copy is separate from the question bank and saved answer transcripts.
const guides = { ...packGuides };
let overrides = {};

/** Published explanations are plain text; question banks and source structure stay unchanged. */
export function setGuideOverrides(value) {
  const next = {};
  const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [id, guide] of Object.entries(value)) {
      if (!Object.hasOwn(guides,id) || !guide || !text(guide.heading,300)
        || !Array.isArray(guide.paragraphs) || !guide.paragraphs.length || guide.paragraphs.length > 30
        || !guide.paragraphs.every(p=>text(p,12000)) || !Array.isArray(guide.sections)
        || guide.sections.length !== guides[id].sections.length
        || !guide.sections.every(s=>s && text(s.heading,300) && text(s.body,20000))) continue;
      next[id] = {heading:guide.heading,paragraphs:[...guide.paragraphs],sections:guide.sections.map(s=>({heading:s.heading,body:s.body}))};
    }
  }
  overrides = next;
  return Object.keys(next).length;
}

export function learnerGuide(lesson) {
  const id = typeof lesson === 'string' ? lesson : lesson?.id;
  return typeof id === 'string' && Object.hasOwn(guides, id)
    ? structuredClone({...guides[id],...(overrides[id] || {})}) : null;
}

/** Keep formulas, proofs and source order; replace only the explanation. */
export function learnerTheory(lesson) {
  const source = lesson?.theory ?? {};
  const guide = learnerGuide(lesson);
  return {
    ...source,
    heading: guide?.heading ?? source.heading,
    body: guide?.paragraphs.join(' ') ?? source.body,
    paragraphs: guide?.paragraphs ?? null,
    sections: (source.sections ?? []).map((section, index) => ({
      ...section, ...(guide?.sections[index] ?? {}),
    })),
  };
}

/** Course plans hold original source text so replay never depends on copy edits. */
export function learnerSections(lesson, sections = []) {
  const source = lesson?.theory ?? {};
  const explanation = learnerTheory(lesson);
  return sections.map(section => {
    const index = (source.sections ?? []).findIndex(item => item.body === section.body && item.heading === section.heading);
    if (index >= 0) return { ...section, heading: explanation.sections[index].heading, body: explanation.sections[index].body };
    if (section.body === source.body) return { ...section, heading: explanation.heading, body: explanation.body };
    return { ...section };
  });
}

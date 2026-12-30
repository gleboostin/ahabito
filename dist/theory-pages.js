import { lessonText } from './content-copy.js';
import { learnerGuide, learnerSections } from './learner-guides.js';

// Split only at sentence boundaries; decimals, abbreviations and formula chains stay intact.
export function theoryParagraphs(value) {
  const text = String(lessonText(value) ?? '').trim();
  if (!text) return [];
  const sentences = typeof Intl.Segmenter === 'function'
    ? [...new Intl.Segmenter('ru', {granularity:'sentence'}).segment(text)].map(item => item.segment.trim())
    : text.split(/(?<=[.!?])\s+(?=[А-ЯЁA-Z])/u);
  const paragraphs = [];
  for (const sentence of sentences) {
    if (paragraphs.length && paragraphs.at(-1).length + sentence.length < 230) paragraphs[paragraphs.length - 1] += ` ${sentence}`;
    else paragraphs.push(sentence);
  }
  return paragraphs;
}

const uniqueSections = sections => [...(sections ?? []).reduce((map, section) => {
  const key = section.body || section.heading;
  map.set(key, {...map.get(key), ...section});
  return map;
}, new Map()).values()];

function explanationPages({title, paragraphs, formula = '', terms = [], diagram = false}) {
  const groups = [];
  for (const original of paragraphs) {
    const paragraph = lessonText(original);
    const last = groups.at(-1);
    if (last && last.join(' ').length + paragraph.length < 480 && last.length < 3) last.push(paragraph);
    else groups.push([paragraph]);
  }
  if (!groups.length) groups.push([]);
  return groups.map((group, index) => ({kind:'rule', title:lessonText(title), paragraphs:group,
    formula:index === groups.length - 1 ? formula : '', terms:index === 0 ? terms : [],
    diagram:diagram && index === 0, part:groups.length > 1 ? `${index + 1} / ${groups.length}` : ''}));
}

/** Reading cards are presentation only: course IDs, questions and replay stay unchanged. */
export function lessonTheoryPages(step, lesson) {
  const foundation = step.kind === 'foundation' || step.blockIndex === 0;
  const sections = uniqueSections(learnerSections(lesson, step.sections));
  const pages = [];
  if (foundation) {
    const guide = learnerGuide(lesson);
    const copy = guide;
    const introBody = guide?.paragraphs.join(' ') ?? lesson.theory.body;
    const intro = sections.find(section => section.body === introBody) ?? {heading:lesson.theory.heading,body:introBody};
    const introduction = explanationPages({title:copy?.heading || intro.heading || lesson.title,
      paragraphs:copy?.paragraphs || theoryParagraphs(intro.body),
      formula:guide ? '' : step.formula,
      terms:copy?.terms || [], diagram:!!lesson.diagram});
    if (guide && step.formula) introduction[0].referenceFormula = step.formula;
    pages.push(...introduction);
    // Show the operation in a concrete case before asking a beginner to absorb
    // all its general rules. The same example also models the notebook record.
    pages.push({kind:'notebook',title:'Пример и запись решения'});
    // All prerequisite rules remain available before the first exercise. Some easy
    // variants use a later subsection, so reducing this to sections[0] is unsafe.
    for (const section of sections.filter(section => section.body !== intro.body)) {
      pages.push(...explanationPages({title:section.heading || 'Правило', paragraphs:theoryParagraphs(section.body), formula:section.formula}));
    }
    // A section may share the overview wording but carry a separate formula.
    for (const section of sections.filter(section => section.body === intro.body && section.formula && section.formula !== step.formula)) {
      pages.push({kind:'rule',title:section.heading || 'Формула',paragraphs:[],formula:section.formula});
    }
  } else {
    if (step.kind !== 'deeper') for (const section of sections) pages.push(...explanationPages({title:section.heading || 'Правило',paragraphs:theoryParagraphs(section.body),formula:section.formula}));
    for (const section of sections) {
      if (section.example) pages.push({kind:'example',title:section.heading || 'Пример',paragraphs:theoryParagraphs(section.example),rule:section.body,formula:section.formula});
      if (section.proof) pages.push({kind:'proof',title:section.heading || 'Доказательство',paragraphs:theoryParagraphs(section.proof),rule:section.body,formula:section.formula});
    }
    if (step.example && !sections.some(section => section.example === step.example)) pages.push({kind:'example',title:'Пример решения',paragraphs:theoryParagraphs(step.example)});
    if (!pages.length) {
      const question = lesson.questions[1] || lesson.questions[0];
      pages.push({kind:'example',title:'Пример решения',prompt:question.prompt,paragraphs:theoryParagraphs(question.explanation),answer:question.options[question.answer],question});
    }
    if (step.mistakes?.length) pages.push({kind:'mistakes',title:'Частые ошибки',items:step.mistakes});
  }
  return pages;
}

export function currentTheoryPage(session, step, lesson) {
  const pages = lessonTheoryPages(step, lesson);
  const cursor = session.theoryPage;
  const index = cursor?.stepId === step.id && Number.isInteger(cursor.index) && cursor.index >= 0 && cursor.index < pages.length ? cursor.index : 0;
  return {pages,index,page:pages[index]};
}

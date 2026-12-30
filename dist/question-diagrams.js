import { practiceGeometryDrawing } from './practice-geometry-diagrams.js';
import { planeQuestionDrawing } from './question-diagrams-plane.js';
import { advancedQuestionDrawing } from './question-diagrams-advanced.js';
import { spaceQuestionDrawing } from './question-diagrams-space.js';

const escape = value => String(value).replace(/[&<>"']/g, character => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[character]));

// A written check may quote a deliberately incorrect proposed answer. It is
// not part of the givens and must never change the diagram of the problem.
export function geometryQuestionPrompt(question) {
  const prompt = String(typeof question?.diagramPrompt === 'string' ? question.diagramPrompt : question?.prompt || '');
  if (!question?.writtenProposal) return prompt;
  return prompt.match(/^Ученик ответил на вопрос «([\s\S]*?)» так: «/)?.[1] || prompt;
}

export function geometryQuestionDrawing(lesson, question) {
  if (lesson?.subject !== 'geometry' || !question?.prompt) return null;
  const supplied = practiceGeometryDrawing(question.practiceDiagram);
  if (supplied) return supplied;
  const prompt = geometryQuestionPrompt(question);
  // Builders receive the condition and diagram metadata, not the solution or
  // answer choices. Changing a learner's answer cannot change the drawing.
  const facts = Object.fromEntries(Object.entries(question.variant?.facts || {})
    .filter(([key]) => ['first', 'second', 'edge', 'face', 'radius', 'distance', 'theta', 'phi', 'coefficient'].includes(key)));
  const condition = { prompt, kind:question.kind, variant:{family:question.variant?.family, kind:question.variant?.kind, facts} };
  return planeQuestionDrawing(lesson, condition, prompt)
    || advancedQuestionDrawing(lesson, condition, prompt)
    || spaceQuestionDrawing(lesson, condition, prompt);
}

export function geometryQuestionDiagram(lesson, question) {
  const drawing = geometryQuestionDrawing(lesson, question);
  if (!drawing?.svg) return '';
  return `<figure class="question-diagram" data-question-diagram="${escape(lesson.id || '')}"><div class="question-diagram-top"><div class="question-diagram-heading">Чертёж к заданию</div><details class="question-diagram-zoom"><summary><span class="diagram-zoom-in">Крупнее</span><span class="diagram-zoom-out">Уменьшить</span></summary><p>Прокручивай рисунок влево и вправо.</p></details></div><div class="question-diagram-canvas" tabindex="0" role="region" aria-label="Чертёж к условию"><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260" fill="none" stroke="currentColor" stroke-width="2" font-size="15" stroke-linejoin="round" stroke-linecap="round" role="img" aria-label="${escape(drawing.label)}"><title>${escape(drawing.label)}</title>${drawing.svg}</svg></div><figcaption>Чертёж не в масштабе.</figcaption></figure>`;
}

// Diagnostics know the skill's lesson ID, but do not carry the full textbook
// lesson. Keeping this adapter small avoids loading the curriculum into views.
export function diagnosticQuestionDiagram(question, grade) {
  return geometryQuestionDiagram({
    id:question.lessonId || '', subject:question.subject,
    grade:question.grade || Number(question.lessonId?.match(/^geometry-(\d+)-/)?.[1]) || grade,
  }, question);
}

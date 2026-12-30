// Generators, diagrams and practice recipes are code keyed by lesson id. They
// are tested with the pack's lesson when it exists, otherwise with a minimal
// lesson carrying only that id, so the public tests need no textbook content.
import { lessons } from '../../dist/content.js';

export function stubLesson(id) {
  const [subject, grade] = id.split('-');
  return {
    id, grade: Number(grade), subject, title: id, description: '',
    theory: { heading: id, body: '', sections: [] },
    questions: [{ prompt: 'Реши задачу.', options: ['1', '2', '3', '4'], answer: 0, explanation: 'Ответ: 1.', hint: '' }],
  };
}

export const lessonOrStub = id => lessons.find(item => item.id === id) ?? stubLesson(id);

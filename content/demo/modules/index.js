// Public demo content pack: 12 original Ahabito lessons in the format every
// pack implements (see scripts/content-pack.mjs).
import { demoLessons, demoReviews } from './lessons.js';
export { guides, introductions, recapSelections, notebookExamples, copy } from './reading.js';

export const lessons = demoLessons;
export const reviews = demoReviews;
export const textbooks = [{
  id: 'ahabito-demo',
  title: 'Ahabito: авторский демо-курс',
  authors: 'Команда Ahabito',
  edition: 'Открытая демо-версия, лицензия CC BY-SA 4.0',
  paragraphLabel: 'урок',
}];

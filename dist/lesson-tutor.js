// The opening question for the AI tutor inside a lesson. It names the lesson
// and the current task so the tutor has context, asks for an explanation
// rather than the answer, and stays an editable draft.
import { lessonText } from './content-copy.js';
import { currentCourseStep } from './course.js';

export function lessonTutorDraft(lesson, course) {
  const title = lessonText(lesson?.title ?? '');
  let step = null;
  try { step = course ? currentCourseStep(course, lesson) : null; } catch { step = null; }
  const prompt = step?.question?.prompt ? lessonText(step.question.prompt) : '';
  if (prompt) return `Урок «${title}». Задание: ${prompt}\nПодскажи, с чего начать решение, но не называй ответ.`.slice(0, 2000);
  return `Урок «${title}». Объясни эту тему простыми словами и приведи короткий пример.`.slice(0, 2000);
}

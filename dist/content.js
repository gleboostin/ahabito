import { LESSON_DURATION_MINUTES, LESSON_DURATION_MAX_MINUTES } from './learning-format.js';
import { lessons as packLessons } from './pack/index.js';
import { stereometryIllustration, stereometryIcon } from './stereometry-visuals.js';

// The first lessons of the original app keep their positions for diagnostic
// references and saved progress. Their content comes from the content pack.
const starterIds = ['algebra-7-linear-equations', 'geometry-7-triangle-angles', 'algebra-8-square-roots',
  'geometry-8-pythagoras', 'algebra-9-quadratic-equations', 'geometry-9-circle', 'algebra-10-powers',
  'geometry-10-cube', 'algebra-11-derivative', 'geometry-11-cylinder'];

// Course lessons come from the content pack (dist/pack, see scripts/content-pack.mjs).
const courseLessons = packLessons.map(lesson => ({ ...lesson, diagram: stereometryIllustration(lesson), icon: stereometryIcon(lesson) }));
const courseById = new Map(courseLessons.map(lesson => [lesson.id, lesson]));
const starters = new Set(starterIds);
export const lessons = [
  ...starterIds.filter(id => courseById.has(id)).map(id => courseById.get(id)),
  ...courseLessons.filter(lesson => !starters.has(lesson.id)),
].map(lesson => ({ ...lesson, duration: LESSON_DURATION_MINUTES, durationMax: LESSON_DURATION_MAX_MINUTES }));

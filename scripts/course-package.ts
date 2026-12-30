import { z } from 'zod';
import { buildCourseGraph, PLACEMENT_LENGTH } from '../server/adaptive/engine.ts';
import { COURSE_AUDIO_PATH, COURSE_HTTPS_AUDIO_URL, isCourseAudioSource } from '../dist/adaptive/rich-text.js';

const code = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Ожидается код в нижнем регистре, например linear-equations').max(64);
const text = (max: number) => z.string().trim().min(1).max(max);
const difficulty = z.number().int().min(1).max(10);
const context = z.strictObject({
  passage: text(20000).optional(),
  description: text(4000).optional(),
  audio: z.strictObject({
    src: z.union([z.string().max(2048).regex(COURSE_AUDIO_PATH), z.string().max(2048).regex(COURSE_HTTPS_AUDIO_URL).meta({ format: 'uri' })])
      .refine(isCourseAudioSource, 'Нужен HTTPS URL без учётных данных или локальный файл /media/'),
    label: text(160).optional(),
  }).optional(),
}).refine(value => !!(value.passage || value.description || value.audio), 'Контекст должен содержать текст, описание или аудио')
  .meta({ minProperties: 1 });
const questionFields = {
  code, skill_code: code, prompt: text(3000), difficulty, time_limit_seconds: z.number().int().min(5).max(1200),
  explanation: z.array(text(1000)).min(1).max(15), source: text(300).optional(), context: context.optional(),
};

const question = z.discriminatedUnion('answer_type', [
  z.strictObject({ ...questionFields, answer_type: z.literal('choice'), options: z.array(text(600)).min(2).max(8), answer: z.number().int().min(0) }),
  z.strictObject({ ...questionFields, answer_type: z.literal('equivalence'), answer: text(128) }),
]);

function duplicateIndex(values: readonly string[]) {
  const seen = new Set<string>();
  return values.findIndex(value => {
    if (seen.has(value)) return true;
    seen.add(value);
    return false;
  });
}

export const coursePackageSchema = z.strictObject({
  schema_version: z.literal(1),
  course: z.strictObject({ code, title: text(160) }),
  modules: z.array(z.strictObject({
    code, title: text(160),
    topics: z.array(z.strictObject({ code, title: text(160) })).min(1).max(2000),
  })).min(1).max(200),
  skills: z.array(z.strictObject({
    code, topic_code: code, title: text(160), theory: text(6000),
    validation_difficulty: difficulty, prerequisite_skill_codes: z.array(code).max(100),
  })).min(1).max(5000),
  exercises: z.array(question).min(1).max(50000),
  diagnostic: z.array(question).length(PLACEMENT_LENGTH),
}).superRefine((bundle, ctx) => {
  const complain = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
  const unique = (codes: string[], path: string[], label: string) => {
    const duplicate = duplicateIndex(codes);
    if (duplicate !== -1) complain(path, `${label}: повтор кода «${codes[duplicate]}»`);
  };
  const topics = bundle.modules.flatMap(module => module.topics.map(topic => topic.code));
  unique(bundle.modules.map(module => module.code), ['modules'], 'Модули');
  unique(topics, ['modules'], 'Темы');
  unique(bundle.skills.map(skill => skill.code), ['skills'], 'Навыки');
  unique([...bundle.exercises, ...bundle.diagnostic].map(item => item.code), ['exercises'], 'Задания и диагностика');
  const topicCodes = new Set(topics);
  const skillCodes = new Set(bundle.skills.map(skill => skill.code));
  const exerciseLevels = new Map<string, number[]>();
  for (const [group, questions] of [['exercises', bundle.exercises], ['diagnostic', bundle.diagnostic]] as const) {
    for (const [index, item] of questions.entries()) {
      if (!skillCodes.has(item.skill_code)) complain([group, index, 'skill_code'], `Неизвестный навык «${item.skill_code}»`);
      if (item.answer_type === 'choice') {
        if (item.answer >= item.options.length) complain([group, index, 'answer'], 'Индекс ответа выходит за границы вариантов');
        if (duplicateIndex(item.options) !== -1) complain([group, index, 'options'], 'Варианты ответа должны отличаться');
      }
      if (group === 'exercises') {
        const levels = exerciseLevels.get(item.skill_code) ?? [];
        levels.push(item.difficulty);
        exerciseLevels.set(item.skill_code, levels);
      }
    }
  }
  for (const [index, skill] of bundle.skills.entries()) {
    if (!topicCodes.has(skill.topic_code)) complain(['skills', index, 'topic_code'], `Неизвестная тема «${skill.topic_code}»`);
    if (duplicateIndex(skill.prerequisite_skill_codes) !== -1) complain(['skills', index, 'prerequisite_skill_codes'], 'Основа указана дважды');
    const levels = exerciseLevels.get(skill.code) ?? [];
    if (levels.filter(level => level === 1).length < 3) complain(['skills', index], `Для закрепления навыка «${skill.code}» нужны три задачи уровня 1`);
    if (!levels.some(level => level >= skill.validation_difficulty)) complain(['skills', index], `Для навыка «${skill.code}» нет задачи для подтверждения мастерства`);
  }
  try {
    buildCourseGraph(bundle.course.code, bundle.skills.map(skill => ({
      id: skill.code, topicId: skill.topic_code, prerequisiteIds: skill.prerequisite_skill_codes,
      validationDifficulty: skill.validation_difficulty, theoryRef: skill.code,
    })));
  } catch (error) {
    complain(['skills'], `Ошибка графа зависимостей: ${(error as Error).message}`);
  }
});

export type CoursePackage = z.infer<typeof coursePackageSchema>;

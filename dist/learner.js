import { shortenAdaptiveDraft, restoreAdaptiveResult, getAdaptiveState, evaluateAdaptive } from './adaptive.js';
import { buildPersonalPlan, buildSubjectPlans } from './personal-plan.js';
import { LESSON_DURATION_LABEL } from './learning-format.js';
import { readStrengths, readAbout } from './achievements.js';

export const GOALS = [
  { id: 'understand', label: 'Понять сложные темы', description: 'Разобраться в теории и научиться решать задачи.' },
  { id: 'improve', label: 'Улучшить оценки', description: 'Повторить правила и потренироваться в решении задач.' },
  { id: 'exams', label: 'Готовиться к экзаменам', description: 'Проверить знания и повторить нужные темы.' },
  { id: 'habit', label: 'Заниматься регулярно', description: 'Проходить темы по порядку и решать задания.' },
];
export const FOCUSES = [
  { id: 'both', label: 'Алгебра и геометрия' },
  { id: 'algebra', label: 'Алгебра' },
  { id: 'geometry', label: 'Геометрия' },
];
const GRADES = [7, 8, 9, 10, 11];
const SUBJECTS = [{ id: 'algebra', label: 'Алгебра' }, { id: 'geometry', label: 'Геометрия' }];
const validGrade = grade => GRADES.includes(grade);
const safeGrade = grade => validGrade(grade) ? grade : 7;
const validChoice = choice => choice === null || (Number.isInteger(choice) && choice >= 0 && choice < 4);
const validAnswers = answers => Array.isArray(answers) && Array.from(answers).every(validChoice);
const cleanText = (value, limit) => typeof value === 'string'
  ? Array.from(value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()).slice(0, limit).join('') : '';

export function birthDateBounds(now = new Date()) {
  const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
  return { min: `${now.getFullYear()-120}${today.slice(4)}`, max: today };
}
export function validBirthDate(value, now = new Date()) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`), bounds = birthDateBounds(now);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10) === value && value >= bounds.min && value <= bounds.max;
}

// Account creation already collected a name. Continue with the next question,
// while retaining the old numeric steps used by saved guest profiles.
export function prepareAccountSetup(learner, user) {
  if (!user?.id || learner.onboarded) return learner;
  const name = learner.setup.name || cleanText(user.displayName || user.name || user.username,40);
  if (learner.setup.accountSetup) {
    const step = name ? Math.max(1,learner.setup.step) : 0;
    if (name === learner.setup.name && step === learner.setup.step) return learner;
    return {...learner,setup:{...learner.setup,name,step}};
  }
  const birthDate = validBirthDate(learner.setup.birthDate) ? learner.setup.birthDate : '';
  return {...learner,setup:{...learner.setup,name,birthDate,accountSetup:true,birthDatePending:!birthDate,step:name ? Math.max(1,learner.setup.step) : 0}};
}

export function freshLearner(grade = 7) {
  return {
    onboarded: false, profile: null,
    setup: { flowVersion: 3, step: 0, name: '', grade: safeGrade(grade), country: '', goal: 'understand', focus: 'both' },
    assessment: null, assessmentDraft: null,
  };
}

const lessonIds = {
  7: { algebra: 'algebra-7-linear-equations', geometry: 'geometry-7-triangle-angles' },
  8: { algebra: 'algebra-8-square-roots', geometry: 'geometry-8-pythagoras' },
  9: { algebra: 'algebra-9-quadratic-equations', geometry: 'geometry-9-circle' },
  10: { algebra: 'algebra-10-powers', geometry: 'geometry-10-cube' },
  11: { algebra: 'algebra-11-derivative', geometry: 'geometry-11-cylinder' },
};

// These six tasks sample two available topics; they do not assess a whole grade.
const diagnosticBank = {
  7: [
    ['algebra', 'Линейные уравнения', 'Какое число нужно поставить вместо x: x − 4 = 9?', ['5', '13', '−13', '36'], 1, 'Прибавляем 4 к обеим сторонам: x = 9 + 4 = 13.'],
    ['geometry', 'Углы треугольника', 'Какова сумма внутренних углов треугольника на плоскости?', ['90°', '360°', '180°', '270°'], 2, 'Сумма внутренних углов любого треугольника на плоскости равна 180°.'],
    ['algebra', 'Линейные уравнения', 'Найди x, если 5x = 35.', ['30', '7', '40', '175'], 1, 'Делим обе стороны на 5: x = 35 ÷ 5 = 7.'],
    ['geometry', 'Углы треугольника', 'Два угла треугольника равны 32° и 78°. Найди третий.', ['110°', '80°', '58°', '70°'], 3, 'Третий угол равен 180° − 32° − 78° = 70°.'],
    ['algebra', 'Линейные уравнения', 'Реши уравнение: 4x − 3 = 2x + 9.', ['3', '−6', '6', '12'], 2, 'Вычитаем 2x и прибавляем 3 с обеих сторон: 2x = 12, значит x = 6.'],
    ['geometry', 'Углы треугольника', 'В равнобедренном треугольнике угол при основании равен 48°. Найди угол между равными сторонами.', ['84°', '48°', '96°', '132°'], 0, 'Оба угла при основании равны 48°. Оставшийся угол: 180° − 48° − 48° = 84°.'],
  ],
  8: [
    ['algebra', 'Квадратные корни', 'Найди значение √121.', ['−11', '11 и −11', '11', '61'], 2, '11² = 121. Арифметический квадратный корень неотрицателен, поэтому ответ — 11.'],
    ['geometry', 'Теорема Пифагора', 'В прямоугольном треугольнике a и b — катеты, c — гипотенуза. Какое равенство верно?', ['a + b = c', 'a² + b² = c²', 'a² − b² = c²', 'a · b = c²'], 1, 'По теореме Пифагора квадрат гипотенузы равен сумме квадратов катетов.'],
    ['algebra', 'Квадратные корни', 'Вычисли: √100 − √16.', ['√84', '96', '14', '6'], 3, '√100 = 10, √16 = 4. Вычитаем: 10 − 4 = 6.'],
    ['geometry', 'Теорема Пифагора', 'Катеты прямоугольного треугольника равны 8 и 15. Найди гипотенузу.', ['23', '17', '7', '289'], 1, 'c² = 8² + 15² = 64 + 225 = 289, поэтому c = 17.'],
    ['algebra', 'Квадратные корни', 'Чему равно √((−12)²)?', ['−12', '144', '12', '−144'], 2, 'Квадрат числа −12 равен 144, а √144 = 12. Иначе: √(a²) = |a|.'],
    ['geometry', 'Теорема Пифагора', 'Гипотенуза равна 25, один катет — 7. Найди второй катет.', ['18', '32', '576', '24'], 3, 'Второй катет: √(25² − 7²) = √(625 − 49) = √576 = 24.'],
  ],
  9: [
    ['algebra', 'Квадратные уравнения', 'Найди все действительные корни уравнения x² = 36.', ['Только 6', '−6 и 6', 'Только −6', '0 и 36'], 1, 'Числа 6 и −6 при возведении в квадрат дают 36. Оба являются корнями.'],
    ['geometry', 'Окружность и круг', 'Диаметр окружности равен 18 см. Чему равен радиус?', ['36 см', '18 см', '9 см', '81 см'], 2, 'Радиус — половина диаметра: 18 ÷ 2 = 9 см.'],
    ['algebra', 'Квадратные уравнения', 'Чему равен дискриминант уравнения x² − 4x + 3 = 0?', ['4', '28', '−4', '16'], 0, 'D = b² − 4ac = (−4)² − 4 · 1 · 3 = 16 − 12 = 4.'],
    ['geometry', 'Окружность и круг', 'Диаметр окружности равен 8 см. Найди её длину.', ['16π см', '4π см', '8π см', '64π см'], 2, 'Длина окружности L = πd. При d = 8 см получаем L = 8π см.'],
    ['algebra', 'Квадратные уравнения', 'Найди корни уравнения x² − 8x + 15 = 0.', ['−3 и −5', '1 и 15', '2 и 6', '3 и 5'], 3, 'D = 64 − 60 = 4. Корни: (8 − 2) / 2 = 3 и (8 + 2) / 2 = 5.'],
    ['geometry', 'Окружность и круг', 'Площадь круга равна 49π см². Найди его радиус.', ['7 см', '14 см', '49 см', '√7 см'], 0, 'Из S = πr² получаем r² = 49. Радиус положителен, поэтому r = 7 см.'],
  ],
  10: [
    ['algebra', 'Свойства степеней', 'Упрости: 3² · 3³.', ['3⁶', '3⁵', '6⁵', '9⁵'], 1, 'Основания одинаковые, поэтому показатели складываются: 3² · 3³ = 3⁵.'],
    ['geometry', 'Куб: от грани к объёму', 'Ребро куба равно 4 см. Найди его объём.', ['16 см³', '96 см³', '64 см³', '12 см³'], 2, 'V = a³ = 4 · 4 · 4 = 64 см³.'],
    ['algebra', 'Свойства степеней', 'Упрости: a⁷ / a⁴, где a ≠ 0.', ['a¹¹', 'a²⁸', 'a³', 'a⁻³'], 2, 'При делении степеней с одинаковым ненулевым основанием вычитаем показатели: a⁷ / a⁴ = a³.'],
    ['geometry', 'Куб: от грани к объёму', 'Ребро куба равно 6 см. Найди площадь полной поверхности.', ['36 см²', '216 см²', '72 см²', '144 см²'], 1, 'Каждая из шести граней имеет площадь 6² = 36 см². Полная поверхность равна 6 · 36 = 216 см².'],
    ['algebra', 'Свойства степеней', 'Упрости: (x²)³ · x⁴.', ['x⁹', 'x¹⁰', 'x²⁴', 'x⁵'], 1, 'Сначала (x²)³ = x⁶, затем x⁶ · x⁴ = x¹⁰.'],
    ['geometry', 'Куб: от грани к объёму', 'Пространственная диагональ куба равна 5√3 см. Найди длину ребра.', ['15 см', '5√2 см', '√5 см', '5 см'], 3, 'Пространственная диагональ d = a√3. Делим 5√3 на √3: a = 5 см.'],
  ],
  11: [
    ['algebra', 'Первая производная', 'Чему равна производная постоянной функции f(x) = 12?', ['12', '1', '0', '12x'], 2, 'Постоянная функция не изменяется при изменении x, поэтому её производная равна 0.'],
    ['geometry', 'Объём и поверхность цилиндра', 'Диаметр основания цилиндра равен 10 см. Найди площадь одного основания.', ['10π см²', '100π см²', '50π см²', '25π см²'], 3, 'Радиус основания равен 5 см. Площадь круга S = π · 5² = 25π см².'],
    ['algebra', 'Первая производная', 'Найди производную f(x) = 2x³ − 5x.', ['6x² − 5', '6x² − 5x', '2x² − 5', '6x − 5'], 0, 'Производная 2x³ равна 6x², производная −5x равна −5. Получаем f′(x) = 6x² − 5.'],
    ['geometry', 'Объём и поверхность цилиндра', 'Радиус основания цилиндра равен 4 см, высота — 3 см. Найди объём.', ['12π см³', '48π см³', '36π см³', '24π см³'], 1, 'V = πr²h = π · 4² · 3 = 48π см³.'],
    ['algebra', 'Первая производная', 'Дана функция f(x) = x² + 3x. Чему равно f′(4)?', ['28', '8', '11', '7'], 2, 'f′(x) = 2x + 3. Подставляем x = 4: f′(4) = 8 + 3 = 11.'],
    ['geometry', 'Объём и поверхность цилиндра', 'Радиус основания цилиндра равен 1 см, высота — 5 см. Найди площадь полной поверхности.', ['10π см²', '5π см²', '11π см²', '12π см²'], 3, 'Боковая поверхность: 2π · 1 · 5 = 10π см². Два основания: 2π · 1² = 2π см². Всего 12π см².'],
  ],
};

export function getDiagnostic(grade) {
  const chosenGrade = safeGrade(grade);
  return diagnosticBank[chosenGrade].map(([subject, topic, prompt, options, answer, explanation], index) => ({
    id: `diagnostic-${chosenGrade}-${index + 1}`, subject, topic, prompt,
    options: [...options], answer, explanation, lessonId: lessonIds[chosenGrade][subject],
  }));
}

export function evaluateDiagnostic(grade, answers, now = Date.now()) {
  if (!validGrade(grade) || !validAnswers(answers) || answers.length !== 6 || !Number.isFinite(now) || now <= 0) return null;
  const questions = getDiagnostic(grade);
  const subjects = SUBJECTS.map(subject => {
    const indices = questions.map((question, index) => question.subject === subject.id ? index : -1).filter(index => index !== -1);
    return { ...subject, correct: indices.filter(index => answers[index] === questions[index].answer).length, total: indices.length };
  });
  const recommendations = [...subjects].sort((a, b) => a.correct / a.total - b.correct / b.total)
    .filter(subject => subject.correct < subject.total).map(subject => lessonIds[grade][subject.id]);
  return {
    grade, answers: [...answers], completedAt: now, total: questions.length,
    correct: subjects.reduce((sum, subject) => sum + subject.correct, 0), subjects, recommendations,
  };
}

function readProfile(profile) {
  if (!profile || typeof profile !== 'object' || !validGrade(profile.grade)
    || !GOALS.some(goal => goal.id === profile.goal) || !FOCUSES.some(focus => focus.id === profile.focus)
    || typeof profile.country !== 'string') return null;
  const name = cleanText(profile.name, 40);
  if (!name) return null;
  const strengths = readStrengths(profile.strengths), about = readAbout(profile.about);
  return { name, grade: profile.grade, country: cleanText(profile.country, 60), goal: profile.goal, focus: profile.focus,
    ...(validBirthDate(profile.birthDate) ? {birthDate:profile.birthDate} : {}),
    ...(strengths.length ? { strengths } : {}), ...(about ? { about } : {}) };
}

export function readLearner(raw, fallbackGrade = 7) {
  const learner = freshLearner(fallbackGrade);
  try {
    const input = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!input || typeof input !== 'object' || Array.isArray(input)) return learner;
    const setup = input.setup;
    if (setup && typeof setup === 'object') {
      const stepMap = setup.flowVersion === 3 ? [0, 1, 2, 3, 4, 5]
        : setup.flowVersion === 2 ? [0, 1, 2, 3, 4, 4, 5] : [0, 2, 4, 5];
      const validStep = Number.isInteger(setup.step) && setup.step >= 0 && setup.step < stepMap.length;
      learner.setup = {
        flowVersion: 3,
        step: validStep ? stepMap[setup.step] : 0,
        name: cleanText(setup.name, 40), grade: validGrade(setup.grade) ? setup.grade : learner.setup.grade,
        country: cleanText(setup.country, 60),
        goal: GOALS.some(goal => goal.id === setup.goal) ? setup.goal : 'understand',
        focus: FOCUSES.some(focus => focus.id === setup.focus) ? setup.focus : 'both',
        ...(typeof setup.birthDate === 'string' ? {birthDate:validBirthDate(setup.birthDate) ? setup.birthDate : ''} : {}),
        ...(setup.accountSetup === true ? {accountSetup:true,birthDatePending:setup.birthDatePending === true || !validBirthDate(setup.birthDate)} : {}),
      };
    }
    learner.profile = readProfile(input.profile);
    learner.onboarded = input.onboarded === true && learner.profile !== null;
    // «Пройти позже» on the knowledge test is remembered with the account.
    if (Number.isSafeInteger(input.assessmentDeferredAt) && input.assessmentDeferredAt > 0) learner.assessmentDeferredAt = input.assessmentDeferredAt;
    const matchesProfile = grade => !learner.profile || grade === learner.profile.grade;
    if (input.assessment && matchesProfile(input.assessment.grade)
      && Number.isFinite(input.assessment.completedAt) && input.assessment.completedAt > 0) {
      learner.assessment = [2, 3].includes(input.assessment.version)
        ? restoreAdaptiveResult(input.assessment)
        : evaluateDiagnostic(input.assessment.grade, input.assessment.answers, input.assessment.completedAt);
    }
    const draft = input.assessmentDraft;
    if ([2, 3].includes(draft?.version) && matchesProfile(draft.grade)) {
      const restored = shortenAdaptiveDraft(draft);
      if (restored) {
        if (getAdaptiveState(restored).complete) learner.assessment = evaluateAdaptive(restored);
        else learner.assessmentDraft = restored;
      }
    } else if (draft && validGrade(draft.grade) && matchesProfile(draft.grade)
      && validAnswers(draft.answers) && draft.answers.length <= 6) {
      if (draft.answers.length === 6) {
        // Recover an interrupted save after the last answer without showing a seventh question.
        learner.assessment = evaluateDiagnostic(draft.grade, draft.answers);
      } else {
        learner.assessmentDraft = {
          grade: draft.grade, answers: [...draft.answers],
          selected: validChoice(draft.selected) ? draft.selected : null,
        };
      }
    }
    return learner;
  } catch {
    return learner;
  }
}

function describeLearningPlan(plan, profile, subjectOverride) {
  const focus = ['algebra', 'geometry'].includes(subjectOverride) ? subjectOverride : (profile?.focus ?? 'both');
  return {
    ...plan,
    goalLabel: GOALS.find(goal => goal.id === (profile?.goal ?? 'understand')).label,
    focusLabel: FOCUSES.find(item => item.id === focus).label,
    durationLabel: LESSON_DURATION_LABEL,
    // Retained for existing consumers: a lesson is a complete topic block, not a time quota.
    lessonTarget: 1,
  };
}

export function getLearningPlan(state, lessons, subjectOverride) {
  const learner = readLearner(state?.learner ?? state, state?.grade);
  return describeLearningPlan(buildPersonalPlan(state, lessons, learner, subjectOverride), learner.profile, subjectOverride);
}

export function getSubjectLearningPlans(state, lessons) {
  const learner = readLearner(state?.learner ?? state, state?.grade);
  const plans = buildSubjectPlans(state, lessons, learner);
  return Object.fromEntries(Object.entries(plans).map(([subject, plan]) => [subject, describeLearningPlan(plan, learner.profile, subject)]));
}

import { mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DatabaseSync } from 'node:sqlite';
import { migrateRailwayDatabase, openRailwayDatabase } from '../railway-runtime.js';
import { DEFAULT_COURSE, loadCourse, transaction } from './store.ts';

type Exercise = { text: string; answer: number | string; explanation: string[]; options?: string[] };
type SkillContent = {
  id: string; title: string; requires: string[]; theory: string;
  diagnosticLevels: [number, number]; exercise: (variant: number, level: number) => Exercise;
};

const minus = (n: number) => String(n).replace('-', '−');
const term = (n: number) => n < 0 ? `− ${-n}` : `+ ${n}`;
const factor = (root: number) => `(x ${term(-root)})`;
const polynomial = (a: number, b: number, c: number) =>
  `${a === 1 ? '' : a === -1 ? '−' : minus(a)}x²${b ? ` ${term(b).replace(/1$/, Math.abs(b) === 1 ? '' : '1').trim()}x` : ''}${c ? ` ${term(c)}` : ''}`;
const number = (text: string, answer: number, ...explanation: string[]): Exercise =>
  ({ text, answer: String(answer), explanation });

function choice(text: string, correct: string, distractors: string[], variant: number, ...explanation: string[]): Exercise {
  const options = [...distractors];
  const answer = variant % (options.length + 1);
  options.splice(answer, 0, correct);
  return { text, options, answer, explanation };
}

const signedRootPair = (variant: number) => ({ r: -variant - 1, s: variant % 8 + 2 });

function linear(i: number, level: number) {
  const x = i % 2 === 0 ? i + 2 : -i - 2;
  const b = i % 7 + 2;
  const a = i % 4 + 2;
  if (level <= 1) {
    return number(`Найди x: x + ${b} = ${minus(x + b)}.`, x,
      `Вычти ${b} из обеих частей.`, `x = ${minus(x + b)} − ${b} = ${minus(x)}.`);
  }
  if (level <= 5) {
    return number(`Реши уравнение ${a}x + ${b} = ${minus(a * x + b)}.`, x,
      `Вычти ${b} из обеих частей: ${a}x = ${minus(a * x)}.`,
      `Раздели обе части на ${a}: x = ${minus(x)}.`);
  }
  const c = a - 1;
  const right = x + b;
  if (level >= 9) {
    return number(`Найди x: (${a}x − ${b})/2 = (${c}x ${term(x - b)})/2.`, x,
      `Умножь обе части на 2: ${a}x − ${b} = ${c}x ${term(x - b)}.`,
      `Вычти ${c}x и прибавь ${b} в обеих частях: x = ${minus(x)}.`);
  }
  return number(`Найди x: ${a}x + ${b} = ${c}x ${term(right)}.`, x,
    `Вычти ${c}x из обеих частей: x + ${b} = ${minus(right)}.`,
    `Вычти ${b}: x = ${minus(x)}.`);
}

function systems(i: number, level: number) {
  const x = i + 2;
  const y = (i % 5) - 2;
  if (level <= 2) return number(`Система: y = ${minus(y)} и x + y = ${minus(x + y)}. Найди x.`, x,
    `Подставь y = ${minus(y)} во второе уравнение.`, `Вычти y из обеих частей: x = ${x}.`);
  if (level <= 6) return number(`Система: x + y = ${minus(x + y)} и x − y = ${minus(x - y)}. Найди x.`, x,
    `Сложи уравнения, чтобы исключить y: 2x = ${2 * x}.`, `Раздели на 2: x = ${x}.`);
  const a = i % 3 + 2;
  const b = i % 4 + 2;
  const first = a * x + b * y;
  const second = (2 * a + 1) * x + 2 * b * y;
  return number(`Система: ${a}x + ${b}y = ${first} и ${2 * a + 1}x + ${2 * b}y = ${second}. Найди x.`, x,
    'Умножь первое уравнение на 2 и вычти его из второго.',
    `Коэффициент при x станет 1, слагаемые с y сократятся: x = ${second} − 2 · ${first} = ${x}.`);
}

function factoring(i: number, level: number) {
  const { r, s } = signedRootPair(i);
  const a = level >= 8 ? 2 : 1;
  const g = (root: number) => `(${a === 1 ? '' : a}x ${term(-a * root)})`;
  const correct = g(r) + factor(s);
  return choice(`Разложи ${polynomial(a, -a * (r + s), a * r * s)} на множители.`, correct,
    [g(r - 1) + factor(s), g(r) + factor(s + 1), g(r - 2) + factor(s + 2)], i,
    a === 1 ? 'Старший коэффициент равен 1.' : 'Вынеси из трёхчлена общий множитель 2.',
    `Ищи числа с суммой ${minus(r + s)} и произведением ${minus(r * s)}: это ${minus(r)} и ${s}.`,
    `При раскрытии скобок получаем исходный трёхчлен: ${correct}.`);
}

function quadratics(i: number, level: number) {
  const { r, s } = signedRootPair(i);
  if (level <= 2) return number(`Найди больший корень уравнения ${factor(r)}${factor(s)} = 0.`, s,
    'Произведение равно нулю, когда хотя бы один множитель равен нулю.',
    `Корни: ${minus(r)} и ${s}. Больший равен ${s}.`);
  const a = level >= 7 ? 3 : 1;
  const expression = polynomial(a, -a * (r + s), a * r * s);
  const combined = level >= 8;
  return number(`Найди ${combined ? 'сумму корней' : 'больший корень'} уравнения ${expression} = 0.`, combined ? r + s : s,
    `Запиши левую часть как ${a === 1 ? '' : a}${factor(r)}${factor(s)}.`,
    `Приравняй каждый множитель с x к нулю. Корни равны ${minus(r)} и ${s}.`,
    combined ? `Их сумма равна ${minus(r + s)}.` : `Больший корень равен ${s}.`);
}

function signs(i: number, level: number) {
  const { r, s } = signedRootPair(i);
  const x = [r - 2, r, 0, s + 2][i % 4];
  const left = x - r;
  const right = x - s;
  const quotient = level >= 7;
  const value = quotient ? left / right : left * right;
  const label = value < 0 ? 'Отрицательный' : value > 0 ? 'Положительный' : 'Ноль';
  const options = ['Положительный', 'Отрицательный', 'Ноль'];
  return choice(`Какой знак у выражения ${factor(r)} ${quotient ? '÷' : '·'} ${factor(s)} при x = ${minus(x)}?`, label,
    options.filter(option => option !== label), i,
    `Подставь x = ${minus(x)}. Значения двух выражений: ${minus(left)} и ${minus(right)}.`,
    value === 0 ? 'Первое значение равно нулю, а второе отлично от нуля. Результат равен нулю.'
      : `Знаки ${Math.sign(left) === Math.sign(right) ? 'одинаковые, поэтому результат положительный' : 'разные, поэтому результат отрицательный'}.`);
}

function inequalities(i: number, level: number) {
  const { r, s } = signedRootPair(i);
  const a = level >= 8 ? -2 : 1;
  const inside = i % 2 === 0;
  const closed = i % 3 === 0;
  const positive = inside ? a < 0 : a > 0;
  const sign = positive ? (closed ? '≥' : '>') : (closed ? '≤' : '<');
  const between = (include: boolean) => `${include ? '[' : '('}${minus(r)}; ${s}${include ? ']' : ')'}`;
  const outside = (include: boolean) => `(−∞; ${minus(r)}${include ? ']' : ')'} ∪ ${include ? '[' : '('}${s}; +∞)`;
  const correct = inside ? between(closed) : outside(closed);
  const options = [between(false), between(true), outside(false), outside(true)];
  const expression = level <= 2 ? `${factor(r)}${factor(s)}` : polynomial(a, -a * (r + s), a * r * s);
  return choice(`Реши неравенство ${expression} ${sign} 0.`, correct, options.filter(option => option !== correct), i,
    `Нули трёхчлена: ${minus(r)} и ${s}.`,
    `Между корнями знак ${a > 0 ? 'отрицательный' : 'положительный'}, вне этого промежутка — противоположный.`,
    `Выбираем ${inside ? 'промежуток между корнями' : 'два внешних промежутка'}. ${closed ? 'Корни включаем.' : 'Корни исключаем.'}`);
}

const content: SkillContent[] = [
  { id: 'linear-equations', title: 'Линейные уравнения', requires: [], diagnosticLevels: [4, 5], exercise: linear,
    theory: 'Собери слагаемые с x в одной части, числа — в другой. Прибавляй, вычитай или дели обе части на одно и то же число. Например, 3x + 2 = 14 → 3x = 12 → x = 4.' },
  { id: 'linear-systems', title: 'Системы линейных уравнений', requires: ['linear-equations'], diagnosticLevels: [5, 7], exercise: systems,
    theory: 'Вырази одну переменную и подставь её в другое уравнение. Если коэффициенты при переменной противоположны, сложи уравнения: в системе x + y = 7, x − y = 1 получится 2x = 8.' },
  { id: 'factor-quadratics', title: 'Разложение трёхчлена на множители', requires: [], diagnosticLevels: [6, 9], exercise: factoring,
    theory: 'Для x² + bx + c найди числа m и n с суммой −b и произведением c. Тогда x² + bx + c = (x − m)(x − n). Например, x² − 5x + 6 = (x − 2)(x − 3).' },
  { id: 'quadratic-equations', title: 'Квадратные уравнения', requires: ['linear-equations', 'factor-quadratics'], diagnosticLevels: [5, 10], exercise: quadratics,
    theory: 'Если левая часть разложена на множители и равна нулю, приравняй каждый множитель к нулю. Например, из (x − 1)(x + 4) = 0 получаем корни 1 и −4.' },
  { id: 'sign-intervals', title: 'Знак выражения на интервале', requires: ['factor-quadratics'], diagnosticLevels: [4, 8], exercise: signs,
    theory: 'Отметь нули множителей на числовой оси. Внутри каждого промежутка выбери контрольную точку. Одинаковые знаки множителей дают плюс, разные — минус. Для частного значения, обращающие знаменатель в ноль, исключаются.' },
  { id: 'quadratic-inequalities', title: 'Квадратные неравенства', requires: ['quadratic-equations', 'sign-intervals'], diagnosticLevels: [6, 10], exercise: inequalities,
    theory: 'Найди корни трёхчлена и отметь их на оси. Проверь знак на нужных интервалах. Для ≤ или ≥ включи точки, где трёхчлен равен нулю. Для < или > исключи их.' },
];

const levels = [...Array<number>(10).fill(1), 2, 3, 4, 5, 6, 7, 8, 9, 10];

export function seedAdaptive(db: DatabaseSync) {
  return transaction(db, true, () => {
    db.prepare("INSERT OR IGNORE INTO adaptive_courses(id,title,status) VALUES (?,?,'active')")
      .run(DEFAULT_COURSE, 'Алгебра · базовый граф');
    db.prepare("UPDATE adaptive_courses SET title=?,status='active' WHERE id=? AND status='draft'")
      .run('Алгебра · базовый граф', DEFAULT_COURSE);
    const module = db.prepare('INSERT OR IGNORE INTO adaptive_modules(id,course_id,title,position) VALUES (?,?,?,?)');
    const modules = ['algebra-equations', 'algebra-inequalities'];
    module.run(modules[0], DEFAULT_COURSE, 'Уравнения и выражения', 0);
    module.run(modules[1], DEFAULT_COURSE, 'Знаки и неравенства', 1);
    const topic = db.prepare('INSERT OR IGNORE INTO adaptive_topics(id,course_id,module_id,title,position) VALUES (?,?,?,?,?)');
    const skill = db.prepare(`INSERT OR IGNORE INTO adaptive_skills
      (id,course_id,topic_id,title,position,validation_difficulty,theory_ref,theory_text) VALUES (?,?,?,?,0,4,?,?)`);
    const edge = db.prepare('INSERT OR IGNORE INTO adaptive_prerequisites(course_id,skill_id,prerequisite_id) VALUES (?,?,?)');
    const question = db.prepare(`INSERT OR IGNORE INTO adaptive_questions
      (id,version,course_id,skill_id,difficulty,time_limit,answer_type,prompt_json,grading_json,modes_json,source_ref,is_active)
      VALUES (?,1,?,?,?,?,?,?,?,?,?,1)`);
    let inserted = 0;
    for (const [index, node] of content.entries()) {
      const topicId = `algebra-${node.id}`;
      topic.run(topicId, DEFAULT_COURSE, modules[index < 4 ? 0 : 1], node.title, index < 4 ? index : index - 4);
      skill.run(node.id, DEFAULT_COURSE, topicId, node.title, `algebra-basics/${node.id}`, node.theory);
    }
    for (const node of content) {
      for (const dependency of node.requires) edge.run(DEFAULT_COURSE, node.id, dependency);
      for (const [index, level] of levels.entries()) {
        const exercise = node.exercise(index, level);
        const modes = ['practice', ...(level <= 3 ? ['recovery'] : ['review']),
          ...(node.diagnosticLevels.includes(level) ? ['placement'] : [])];
        const result = question.run(`${node.id}-${String(index + 1).padStart(2, '0')}`, DEFAULT_COURSE, node.id, level, 25 + 8 * level,
          exercise.options ? 'choice' : 'equivalence',
          JSON.stringify({ text: exercise.text, options: exercise.options }),
          JSON.stringify({ answer: exercise.answer, explanation: exercise.explanation }),
          JSON.stringify(modes), 'Ahabito · авторские упражнения');
        inserted += Number(result.changes);
      }
    }
    loadCourse(db, DEFAULT_COURSE); // Reject a malformed dependency graph before committing.
    return { courseId: DEFAULT_COURSE, skills: content.length, questions: content.length * levels.length, diagnostic: 12, inserted };
  });
}

async function main() {
  const [option, databasePath, extra] = process.argv.slice(2);
  if (option !== '--db' || !databasePath || extra !== undefined) {
    throw new Error('Укажи SQLite: npm run db:seed:adaptive -- --db ./tmp/adaptive.sqlite');
  }
  const path = resolve(databasePath);
  await mkdir(dirname(path), { recursive: true });
  const database = openRailwayDatabase(path);
  try {
    await migrateRailwayDatabase(database);
    console.log(JSON.stringify(seedAdaptive(database.raw)));
  } finally {
    database.close();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main();

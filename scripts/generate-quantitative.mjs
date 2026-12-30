import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { z } from 'zod';
import { openRailwayDatabase } from '../server/railway-runtime.js';

const itemSchema = z.strictObject({
  prompt: z.string().min(1).max(1000), options: z.array(z.string()).length(4),
  answer: z.number().int().min(0).max(3),
  solution: z.array(z.string().min(1)).min(2).max(6),
  distractorExplanations: z.array(z.string().min(1)).length(4),
  parameters: z.strictObject({ a: z.number().int(), b: z.number().int(), variant:z.number().int().min(0).max(3) }),
}).superRefine((value, ctx) => {
  if (new Set(value.options).size !== 4) ctx.addIssue({ code: 'custom', message: 'Duplicate options' });
});

export const quantitativeSubjects = ['math', 'geometry', 'physics', 'chemistry', 'sat-math', 'ort'];

/** Deterministic independent original exercises; four types provide 10,000 distinct prompts per subject. */
export function generateQuantitative(subject, serial) {
  if (!quantitativeSubjects.includes(subject) || !Number.isInteger(serial) || serial < 0 || serial >= 10000) {
    throw new Error('Unknown subject or serial outside 0..9999');
  }
  const variant = serial % 4, index = Math.floor(serial / 4);
  const a = index % 50 + 1, b = Math.floor(index / 50) + 1;
  let prompt, correct, solution;
  if (subject === 'math') {
    const c = a + 1;
    if (variant === 0) {
      prompt = `Реши уравнение ${c}x + 3 = ${c*b+3}.`; correct = b;
      solution = [`Вычти 3: ${c}x = ${c*b}.`, `Раздели на ${c}: x = ${b}.`];
    } else if (variant === 1) {
      prompt = `Найди x: x + ${a} = ${a+b}.`; correct = b;
      solution = [`Вычти ${a} из обеих частей.`, `x = ${a+b} − ${a} = ${b}.`];
    } else if (variant === 2) {
      prompt = `Найди x: x − ${a} = ${b}.`; correct = a+b;
      solution = [`Прибавь ${a} к обеим частям.`, `x = ${b} + ${a} = ${correct}.`];
    } else {
      prompt = `Реши уравнение ${c}(x + 2) = ${c*(b+2)}.`; correct = b;
      solution = [`Раздели обе части на ${c}: x + 2 = ${b+2}.`, `Вычти 2: x = ${b}.`];
    }
  } else if (subject === 'geometry') {
    if (variant === 0) {
      prompt = `Длина прямоугольника равна ${a} см, ширина — ${b} см. Найди его площадь в см².`; correct = a*b;
      solution = ['Площадь — произведение сторон.',`${a} · ${b} = ${correct} см².`];
    } else if (variant === 1) {
      prompt = `Стороны прямоугольника ${a} см и ${b} см. Найди его периметр в см.`; correct = 2*(a+b);
      solution = ['Периметр равен удвоенной сумме сторон.',`2 · (${a} + ${b}) = ${correct} см.`];
    } else if (variant === 2) {
      prompt = `Основание треугольника ${2*a} см, высота к нему ${b} см. Найди площадь в см².`; correct = a*b;
      solution = ['Площадь равна половине произведения основания на высоту.',`${2*a} · ${b} / 2 = ${correct} см².`];
    } else {
      prompt = `Рёбра прямоугольного параллелепипеда равны ${a} см, ${b} см и 3 см. Найди объём в см³.`; correct = 3*a*b;
      solution = ['Объём равен произведению трёх рёбер.',`${a} · ${b} · 3 = ${correct} см³.`];
    }
  } else if (subject === 'physics') {
    if (variant === 0) {
      prompt = `Тело равномерно движется со скоростью ${a} м/с в течение ${b} с. Найди путь в метрах.`; correct = a*b;
      solution = ['При равномерном движении s = vt.',`${a} · ${b} = ${correct} м.`];
    } else if (variant === 1) {
      prompt = `Тело равномерно прошло ${a*b} м за ${b} с. Найди скорость в м/с.`; correct = a;
      solution = ['Скорость равна пути, делённому на время: v = s/t.',`${a*b} / ${b} = ${a} м/с.`];
    } else if (variant === 2) {
      prompt = `На тело массой ${a} кг действует сила, создающая ускорение ${b} м/с². Найди силу в ньютонах.`; correct = a*b;
      solution = ['По второму закону Ньютона F = ma.',`${a} · ${b} = ${correct} Н.`];
    } else {
      prompt = `Однородный образец массой ${a*b} г занимает ${b} см³. Найди плотность в г/см³.`; correct = a;
      solution = ['Плотность равна массе, делённой на объём: ρ = m/V.',`${a*b} / ${b} = ${a} г/см³.`];
    }
  } else if (subject === 'chemistry') {
    if (variant === 0) {
      prompt = `Молярная масса вещества равна ${a} г/моль. Какова масса ${b} моль этого вещества в граммах?`; correct = a*b;
      solution = ['Масса равна m = nM.',`${b} · ${a} = ${correct} г.`];
    } else if (variant === 1) {
      prompt = `Молярная масса вещества ${a} г/моль, масса образца ${a*b} г. Найди количество вещества в моль.`; correct = b;
      solution = ['Количество вещества равно n = m/M.',`${a*b} / ${a} = ${b} моль.`];
    } else if (variant === 2) {
      prompt = `Смешали ${a} г растворённого вещества и ${b} г растворителя без потерь. Найди массу раствора в граммах.`; correct = a+b;
      solution = ['Масса раствора равна сумме масс компонентов.',`${a} + ${b} = ${correct} г.`];
    } else {
      prompt = `В растворе концентрация вещества ${a} моль/л, объём раствора ${b} л. Найди количество вещества в моль.`; correct = a*b;
      solution = ['Количество вещества равно произведению концентрации на объём: n = cV.',`${a} · ${b} = ${correct} моль.`];
    }
  } else if (subject === 'sat-math') {
    if (variant === 0) {
      prompt = `What is ${a}% of ${b*100}?`; correct = a*b;
      solution = [`Convert ${a}% to ${a}/100.`,`${a}/100 × ${b*100} = ${correct}.`];
    } else if (variant === 1) {
      prompt = `A rectangle has sides of ${a} and ${b} units. What is its perimeter?`; correct = 2*(a+b);
      solution = ['The perimeter is twice the sum of the sides.',`2 × (${a} + ${b}) = ${correct}.`];
    } else if (variant === 2) {
      prompt = `Solve for x: ${a+1}x + 2 = ${(a+1)*b+2}.`; correct = b;
      solution = [`Subtract 2: ${a+1}x = ${(a+1)*b}.`,`Divide by ${a+1}: x = ${b}.`];
    } else {
      prompt = `A vehicle travels ${a*b} miles in ${b} hours at a constant speed. What is its speed in miles per hour?`; correct = a;
      solution = ['Speed is distance divided by time.',`${a*b} / ${b} = ${a}.`];
    }
  } else {
    if (variant === 0) {
      prompt = `Одна тетрадь стоит ${a} сомов. Сколько сомов стоят ${b} таких тетрадей?`; correct = a*b;
      solution = ['Умножь цену на количество.',`${a} · ${b} = ${correct} сомов.`];
    } else if (variant === 1) {
      prompt = `Найди ${a}% от ${b*100}.`; correct = a*b;
      solution = [`Переведи проценты в дробь: ${a}/100.`,`${a}/100 · ${b*100} = ${correct}.`];
    } else if (variant === 2) {
      prompt = `Машина равномерно проехала ${a*b} км за ${b} ч. Найди скорость в км/ч.`; correct = a;
      solution = ['Раздели расстояние на время.',`${a*b} / ${b} = ${a} км/ч.`];
    } else {
      prompt = `Реши уравнение ${a+1}x + 1 = ${(a+1)*b+1}.`; correct = b;
      solution = [`Вычти 1: ${a+1}x = ${(a+1)*b}.`,`Раздели на ${a+1}: x = ${b}.`];
    }
  }
  const answer = (index * 7 + variant) % 4;
  const english = subject === 'sat-math';
  const candidates = [a+b,a*b,2*(a+b),a,b,correct+1,correct+2,correct+10];
  const distractors = [];
  for (const value of candidates) {
    const difference = Math.abs(value-correct);
    const explanation = english ? `This is ${difference} ${value>correct ? 'above' : 'below'} the calculated result; check the operation.`
      : `Это на ${difference} ${value>correct ? 'больше' : 'меньше'} вычисленного результата; проверь действие.`;
    if (value !== correct && !distractors.some(item => item.value === value)) distractors.push({value,explanation});
    if (distractors.length === 3) break;
  }
  const ordered = [...distractors];
  ordered.splice(answer,0,{value:correct,explanation:english ? 'This agrees with the calculation.' : 'Это результат вычисления.'});
  const options = ordered.map(item => String(item.value));
  return itemSchema.parse({ prompt, options, answer, solution,
    distractorExplanations: ordered.map(item => item.explanation),
    parameters: { a, b, variant } });
}

export function saveQuantitative(db, subject, start, count) {
  if (!quantitativeSubjects.includes(subject) || !Number.isInteger(start) || !Number.isInteger(count) || start < 0 || count < 1 || start + count > 10000) {
    throw new Error('Expected a nonempty range within 0..9999');
  }
  const insert = db.prepare(`INSERT OR IGNORE INTO learning_materials
    (id,subject_id,source_id,kind,title,language,status,content_json,created_at,difficulty,solution_json,distractors_json,generator_json)
    VALUES (?,?,'ahabito-original','practice',?,?, 'draft',?,?,?,?,?,?)`);
  const topicFor = variant => subject === 'sat-math'
    ? ['sat-math:data:quantitative','sat-math:geometry:geometry','sat-math:algebra:linear','sat-math:data:quantitative'][variant]
    : subject === 'ort' ? 'ort:math:math'
      : subject === 'physics' && variant === 2 ? 'physics:school-programme:force'
        : subject === 'physics' && variant === 3 ? 'physics:school-programme:density' : `${subject}:school-programme:foundation`;
  const link = db.prepare('INSERT OR IGNORE INTO learning_material_topics(material_id,topic_id) VALUES (?,?)');
  const skillLink = db.prepare('INSERT OR IGNORE INTO learning_material_micro_skills(material_id,skill_id) VALUES (?,?)');
  const skillInsert = db.prepare(`INSERT OR IGNORE INTO learning_micro_skills(id,topic_id,title,position,source_url)
    SELECT ?,id,?,?,source_url FROM learning_topics WHERE id=?`);
  const hasTopic = db.prepare('SELECT 1 FROM learning_topics WHERE id=?');
  const hasSkill = db.prepare('SELECT 1 FROM learning_micro_skills WHERE id=? AND topic_id=?');
  let inserted = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    // Validate and link each template once per batch, rather than issuing the
    // same SELECT and INSERT for every generated exercise.
    const variantLinks = new Map();
    for (let index = start; index < Math.min(start + count, start + 4); index++) {
      const variant = index % 4;
      const topicId = topicFor(variant);
      const skillId = `generated:${subject}:${variant}`;
      if (!hasTopic.get(topicId)) throw new Error('Seed the learning taxonomy first');
      skillInsert.run(skillId,`Практика: ${subject}, тип ${variant + 1}`,2000+variant,topicId);
      if (!hasSkill.get(skillId,topicId)) throw new Error('Generated skill conflicts with another taxonomy entry');
      variantLinks.set(variant, {topicId, skillId});
    }
    for (let index = start; index < start + count; index++) {
      const item = generateQuantitative(subject, index);
      const {topicId, skillId} = variantLinks.get(item.parameters.variant);
      const digest = createHash('sha256').update(`${subject}\0${item.prompt}`).digest('hex');
      const data = JSON.stringify({ prompt: item.prompt, options: item.options, answer: item.answer });
      const id = `generated:${digest}`;
      inserted += Number(insert.run(id, subject, item.prompt, subject === 'sat-math' ? 'en' : 'ru', data,
        Date.now(), item.parameters.variant + 1, JSON.stringify(item.solution), JSON.stringify(item.distractorExplanations),
        JSON.stringify({ template: `${subject}-v2`, serial: index, ...item.parameters })).changes);
      link.run(id, topicId);
      skillLink.run(id, skillId);
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return { subject, requested: count, inserted };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [subject, startValue, countValue] = process.argv.slice(2);
  if (!process.env.DATABASE_PATH) throw new Error('Set DATABASE_PATH to an explicitly selected migrated SQLite database.');
  const db = openRailwayDatabase(process.env.DATABASE_PATH);
  try { console.log(JSON.stringify(saveQuantitative(db.raw, subject, Number(startValue), Number(countValue)))); }
  finally { db.close(); }
}

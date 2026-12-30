import { seedKgMathSynergies } from './learning-synergy-seed.js';

// Concise paraphrases of the 2025 mathematics standard, table 1. These entries
// describe content lines, not a complete lesson-by-lesson school timetable.
const source = 'https://kao.kg/wp-content/uploads/2025/08/7.-ПС-Математика-7-12-русс.pdf#page=10';
const outlines = [
  [7,'numbers','Числа и выражения',[['rational','Рациональные числа и пропорции'],['expressions','Числовые и буквенные выражения']]],
  [7,'algebra','Алгебра и зависимости',[['linear-equations','Линейные уравнения'],['linear-relations','Линейные зависимости и неравенства']]],
  [7,'geometry','Геометрия и пространство',[['plane','Основы планиметрии'],['coordinates','Основы координат']]],
  [7,'data','Данные и вероятность',[['charts','Таблицы и диаграммы'],['probability','Начальные понятия вероятности']]],
  [8,'numbers','Числа и выражения',[['numbers','Расширение представлений о числах'],['transforms','Преобразования выражений']]],
  [8,'algebra','Алгебра и функции',[['factor-quadratics','Преобразования квадратных многочленов'],['quadratic-equations','Квадратные уравнения и функции']]],
  [8,'geometry','Геометрия и пространство',[['plane','Плоские фигуры'],['solids','Пространственные фигуры']]],
  [8,'data','Данные и вероятность',[['interpretation','Обработка и интерпретация данных'],['probability','Расчёт вероятностей']]],
];

export function seedKgMathStandard(db) {
  const moduleInsert = db.prepare(`INSERT OR IGNORE INTO learning_modules(id,subject_id,grade_level_id,title,position,source_url,status)
    VALUES (?,'math',?,?,?,?, 'verified')`);
  const topicInsert = db.prepare(`INSERT OR IGNORE INTO learning_topics(id,module_id,title,position,source_url,status)
    VALUES (?,?,?,?,?,'verified')`);
  const skillInsert = db.prepare(`INSERT OR IGNORE INTO learning_micro_skills(id,topic_id,title,position,source_url,status)
    VALUES (?,?,?,0,?,'verified')`);
  const skillLink = db.prepare(`INSERT OR IGNORE INTO learning_adaptive_skill_links(learning_skill_id,course_id,skill_id,status)
    VALUES (?,'algebra-basics',?,'verified')`);
  const materialLink = db.prepare('INSERT OR IGNORE INTO learning_material_micro_skills(material_id,skill_id) VALUES (?,?)');
  for (const [grade,code,title,topics] of outlines) {
    const moduleId = `kg12:math:${grade}:${code}`;
    const position = ['numbers','algebra','geometry','data'].indexOf(code);
    moduleInsert.run(moduleId,`kg-12:math:${grade}`,title,position,source);
    topics.forEach(([topicCode,topicTitle],index) => {
      const topicId = `${moduleId}:${topicCode}`;
      topicInsert.run(topicId,moduleId,topicTitle,index,source);
      if (!['linear-equations','factor-quadratics','quadratic-equations'].includes(topicCode)) return;
      const skillId = `${topicId}:skill`;
      skillInsert.run(skillId,topicId,topicTitle,source);
      skillLink.run(skillId,topicCode);
      if (topicCode === 'linear-equations') for (const code of ['theory','example','practice','practice-2','practice-3'])
        materialLink.run(`starter:math:${code}`,skillId);
    });
  }
  seedKgMathSynergies(db);
  return {modules:outlines.length,topics:outlines.reduce((sum,row)=>sum+row[3].length,0),skills:3};
}

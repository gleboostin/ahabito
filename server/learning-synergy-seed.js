// Each transfer is limited to the exact micro-skill practised by both small
// starter lessons. It is not evidence of a whole exam domain or an exam score.
const schoolMath = 'https://kao.kg/wp-content/uploads/2023/08/18-Программа-Математика-5-11-кл.-русс..pdf#page=20';
const schoolEnglish = 'https://kao.kg/учебные-программы-для-школ-с-русским-я/';
const links = [
  ['starter:math','starter:sat-linear',schoolMath,'https://satsuite.collegeboard.org/practice/content-domains',
    'Линейное уравнение с одной переменной','SAT Math: linear equations in one variable'],
  ['starter:math','starter:ort-linear',schoolMath,'https://testing.kg/media/uploads/files/posobie-gotovimsia-ort/brosh_russ.pdf#page=28',
    'Линейное уравнение с одной переменной','ОРТ: уравнения в предметной математике'],
  ['starter:general-english','starter:sat-agreement',schoolEnglish,'https://satsuite.collegeboard.org/media/pdf/skills-insight-digital-sat-suite.pdf#page=19',
    'Present simple: подлежащее и глагол','SAT: subject–verb agreement'],
  ['starter:general-english','starter:ielts-agreement',schoolEnglish,'https://ielts.org/news-and-insights/how-to-increase-your-ielts-grammar-score-from-band-4-to-band-5',
    'Present simple: подлежащее и глагол','IELTS: subject–verb agreement как часть грамматики'],
];

const kgLinks = [
  ['kg12:math:7:algebra:linear-equations:skill','starter:sat-linear',
    'https://kao.kg/wp-content/uploads/2025/08/7.-ПС-Математика-7-12-русс.pdf#page=10',
    'https://satsuite.collegeboard.org/practice/content-domains',
    '7 класс: линейные уравнения','SAT Math: linear equations in one variable'],
  ['kg12:math:7:algebra:linear-equations:skill','starter:ort-linear',
    'https://kao.kg/wp-content/uploads/2025/08/7.-ПС-Математика-7-12-русс.pdf#page=10',
    'https://testing.kg/media/uploads/files/posobie-gotovimsia-ort/brosh_russ.pdf#page=28',
    '7 класс: линейные уравнения','ОРТ: уравнения в предметной математике'],
];

function insertSynergies(db,entries) {
  const insert = db.prepare(`INSERT OR IGNORE INTO learning_skill_mappings
    (source_skill_id,target_skill_id,relation,source_url,status) VALUES (?,?,'equivalent',?,'verified')`);
  const evidence = db.prepare(`INSERT OR IGNORE INTO learning_mapping_evidence
    (source_skill_id,target_skill_id,relation,role,source_url,description) VALUES (?,?,'equivalent',?,?,?)`);
  for (const [source,target,schoolUrl,examUrl,schoolDescription,examDescription] of entries) {
    insert.run(source,target,examUrl);
    evidence.run(source,target,'school',schoolUrl,schoolDescription);
    evidence.run(source,target,'exam',examUrl,examDescription);
  }
  return {mappings:entries.length};
}

export const seedLearningSynergies = db => insertSynergies(db,links);
export const seedKgMathSynergies = db => insertSynergies(db,kgLinks);

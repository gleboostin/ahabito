// Titles and links are editorial descriptions of public specifications; official
// questions and copyrighted passages are not copied into the learning bank.
const sat = 'https://satsuite.collegeboard.org/practice/content-domains';
const ort = 'https://testing.kg/news/registratsiya-na-obscherespublikanskoe-testirovanie-provoditsya-s-17-fevralya-po-2-aprelya697';
const ielts = 'https://ielts.org/take-a-test/test-types/ielts-academic-test/';
const school = 'https://kao.kg/учебные-программы-для-школ-с-русским-я/';
const iga = 'https://edu.gov.kg/posts/5024/';
const nctHistory = 'https://edu.gov.kg/media/files/22d9947b-6efc-47a0-b0d3-0a496f16641c.pdf';

// Each topic groups skills described on the linked specification page.
export const modules = [
  ['sat-math','algebra','Algebra',sat,[['linear','Linear equations and functions',['Linear equations in one variable','Linear functions','Linear equations in two variables','Systems of two linear equations','Linear inequalities']]]],
  ['sat-math','advanced','Advanced Math',sat,[['nonlinear','Nonlinear expressions and equations',['Nonlinear functions','Nonlinear equations in one variable','Systems of equations','Equivalent expressions']]]],
  ['sat-math','data','Problem-Solving and Data Analysis',sat,[['quantitative','Quantitative reasoning and data',['Ratios, rates and units','Percentages','One-variable data','Two-variable data','Probability','Inference and margin of error','Statistical claims']]]],
  ['sat-math','geometry','Geometry and Trigonometry',sat,[['geometry','Geometry and trigonometry',['Area and volume','Lines, angles and triangles','Right triangles and trigonometry','Circles']]]],
  ['sat-verbal','information','Information and Ideas',sat,[['evidence','Comprehension and evidence',['Central ideas and details','Command of textual and quantitative evidence','Inferences']]]],
  ['sat-verbal','craft','Craft and Structure',sat,[['structure','Words and structure',['Words in context','Text structure and purpose','Cross-text connections']]]],
  ['sat-verbal','expression','Expression of Ideas',sat,[['revision','Revision',['Rhetorical synthesis','Transitions']]]],
  ['sat-verbal','conventions','Standard English Conventions',sat,[['editing','Editing',['Boundaries','Form, structure and sense']]]],
  ['ort','math','Математика',ort,[['math','Количественные рассуждения',['Математические задачи']]]],
  ['ort','analogies','Аналогии и дополнение предложений',ort,[['verbal','Словесно-логический тест',['Аналогии','Дополнение предложений']]]],
  ['ort','reading','Чтение и понимание',ort,[['reading','Работа с текстом',['Понимание текста']]]],
  ['ort','grammar','Практическая грамматика',ort,[['grammar','Грамматика языка тестирования',['Практическая грамматика']]]],
  ['ort','subject-tests','Предметные тесты',ort,[
    ['subjects','Предметы ОРТ',['Английский язык','Химия','Биология','Физика','Математика','История','Кыргызский язык и литература','Русский язык и литература']]]],
  ['iga','iga-2026','ИГА: примеры предметов 2026 года',iga,[
    ['grade9','9 класс: алгебра',['Письменная проверка по алгебре']],
    ['grade11','11 класс: родной язык и литература',['Сочинение']]]],
  ['nct','historical-nct','НЦТ: историческая справка, актуальный формат уточняется',nctHistory,[]],
  ['ielts-listening','listening','Listening',ielts,[['listening','Listening: Academic и General Training',['Понимание аудио']]]],
  ['ielts-reading','reading','Reading',ielts,[['academic','Academic Reading',['Понимание академических текстов']],['general','General Training Reading',['Понимание общих текстов']]]],
  ['ielts-writing','writing','Writing',ielts,[
    ['academic','Academic Writing',['Task 1','Task 2']],
    ['general','General Training Writing',['Task 1','Task 2']],
    ['criteria','Критерии Writing',['Task achievement or response','Coherence and cohesion','Lexical resource','Grammatical range and accuracy']]]],
  ['ielts-speaking','speaking','Speaking',ielts,[
    ['speaking','Speaking: Academic и General Training',['Устный ответ','Part 1','Part 2','Part 3']],
    ['criteria','Критерии Speaking',['Fluency and coherence','Lexical resource','Grammatical range and accuracy','Pronunciation']]]],
  ...[
    ['chemistry','Вещества и их свойства'],['russian','Слово и его формы'],
    ['math','Числа и выражения'],['geometry','Геометрические фигуры'],
    ['general-english','Reading comprehension'],['biology','Клетка'],['physics','Движение'],
  ].map(([subject, title]) => [subject,'school-programme','Учебная программа',school,
    subject === 'physics' ? [['foundation',title,[]],['force','Сила и ускорение',[]],['density','Плотность',[]]]
      : [['foundation',title,[]]]]),
];

export const schoolSubjects = ['chemistry','russian','math','geometry','general-english','biology','physics'];

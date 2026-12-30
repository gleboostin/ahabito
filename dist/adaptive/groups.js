// Shared navigation labels for the learning catalogue and dashboard.
export const LEARNING_GROUPS = [
  { id:'school', title:'Школьные предметы', description:'7–11 классы', subjects:[
    ['chemistry','Химия'], ['russian','Русский язык'], ['math','Математика'], ['geometry','Геометрия'],
    ['general-english','General English'], ['biology','Биология'], ['physics','Физика'],
  ] },
  { id:'sat', title:'SAT', description:'Подготовка к SAT', subjects:[['sat-math','SAT Math'],['sat-verbal','SAT Verbal']] },
  { id:'ielts', title:'IELTS', description:'Четыре части экзамена', subjects:[
    ['ielts-listening','Listening'],['ielts-reading','Reading'],['ielts-writing','Writing'],['ielts-speaking','Speaking'],
  ] },
  { id:'state-exams', title:'Государственные экзамены', description:'Подготовка к экзаменам Кыргызстана', subjects:[['nct','НЦТ'],['ort','ОРТ'],['iga','Итоговая государственная аттестация']] },
];

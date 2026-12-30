import { lessonText } from './content-copy.js';
import { notebookExample } from './notebook-content.js';
import { geometryQuestionDiagram } from './question-diagrams.js';
import { geometryDiagram } from './geometry-visuals.js';
import { lessonTheoryPages, theoryParagraphs } from './theory-pages.js';

const paragraphs = (items, esc) => items.map(text => `<p>${esc(lessonText(text))}</p>`).join('');
const formulaView = (formula, esc) => formula ? `<div class="formula theory-formula">${esc(formula)}</div>` : '';

export function notebookView(lesson, {esc}) {
  const example = notebookExample(lesson);
  return `<div class="notebook-example">
    <p class="notebook-task">${esc(lessonText(example.prompt))}</p>
    ${example.choices?.length ? `<ul class="notebook-choices">${example.choices.map(choice=>`<li>${esc(choice)}</li>`).join('')}</ul>` : ''}
    ${example.question ? geometryQuestionDiagram(lesson, example.question) : ''}
    <div class="notebook-sheet">
      ${example.given?.length ? `<div class="notebook-given"><strong>Дано</strong>${paragraphs(example.given,esc)}${example.find ? `<strong>${esc(example.findLabel || 'Найти')}</strong><p>${esc(example.find)}</p>` : ''}</div>` : ''}
      <h2>Решение</h2>
      <ol class="notebook-lines">${example.steps.map(item => `<li><div class="notebook-write">${esc(item.write)}</div>${item.note ? `<p class="notebook-explanation">${esc(lessonText(item.note))}</p>` : ''}</li>`).join('')}</ol>
      ${example.check ? `<div class="notebook-check"><strong>Проверка</strong><p>${esc(lessonText(example.check))}</p></div>` : ''}
      <p class="notebook-answer"><strong>Ответ:</strong> ${esc(example.answer)}</p>
    </div>
  </div>`;
}

export function theoryPageView(page, lesson, helpers) {
  const {esc} = helpers;
  if (page.kind === 'notebook') return notebookView(lesson,helpers);
  if (page.kind === 'mistakes') return `<ul class="theory-mistake-list">${page.items.map(item=>`<li>${esc(lessonText(item))}</li>`).join('')}</ul>`;
  return `<div class="theory-reading">
    ${page.prompt ? `<p class="notebook-task">${esc(lessonText(page.prompt))}</p>` : ''}
    ${page.question ? geometryQuestionDiagram(lesson,page.question) : page.diagram ? geometryDiagram(lesson.diagram) : ''}
    ${paragraphs(page.paragraphs || [],esc)}${formulaView(page.formula,esc)}
    ${page.referenceFormula ? `<details class="theory-rule-reference"><summary>Запись формулой</summary>${formulaView(page.referenceFormula,esc)}</details>` : ''}
    ${page.terms?.length ? `<dl class="theory-terms">${page.terms.map(item=>`<div><dt>${esc(lessonText(item.term))}</dt><dd>${esc(lessonText(item.meaning))}</dd></div>`).join('')}</dl>` : ''}
    ${page.answer ? `<p class="notebook-answer"><strong>Ответ:</strong> ${esc(page.answer)}</p>` : ''}
    ${page.rule ? `<details class="theory-rule-reference"><summary>Правило</summary>${paragraphs(theoryParagraphs(page.rule),esc)}</details>` : ''}
  </div>`;
}

export function theoryReaderView(lesson, helpers) {
  const {esc} = helpers;
  const foundation = lessonTheoryPages({kind:'foundation',blockIndex:0,sections:[{heading:lesson.theory.heading,body:lesson.theory.body},...(lesson.theory.sections || [])],formula:lesson.theory.formula},lesson);
  const deeper = lessonTheoryPages({kind:'deeper',blockIndex:2,sections:lesson.theory.sections,example:lesson.theory.example,mistakes:lesson.mistakes},lesson);
  return `<div class="theory-reader-cards">${[...foundation,...deeper].map((page,index)=>`<details class="theory-reader-part"${index === 0 ? ' open' : ''}><summary><span>${esc(lessonText(page.title))}</span>${helpers.icon('down')}</summary>${theoryPageView(page,lesson,helpers)}</details>`).join('')}</div>`;
}

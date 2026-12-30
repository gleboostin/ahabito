import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sat from '../content/courses/sat-math.json' with { type: 'json' };

// Render the real Theory component from the adaptive practice in Node.
async function loadTheory() {
  const result = await build({
    entryPoints: ['dist/adaptive/App.jsx'], absWorkingDir: process.cwd(), bundle: true, platform: 'node',
    format: 'cjs', packages: 'external', write: false, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports.Theory;
}

test('skill theory shows the short rule and keeps worked guides behind a disclosure', async () => {
  const Theory = await loadTheory();
  const skill = sat.skills.find(item => item.code === 'linear');
  const html = renderToStaticMarkup(React.createElement(Theory, { theory: { title: skill.title, text: skill.theory } }));
  const [summary] = skill.theory.split(/\n\s*\n/);
  assert.match(html, /<aside class="adaptive-theory" aria-label="Краткая теория"><strong>Linear Equations &amp; Inequalities<\/strong><p>/);
  assert.ok(html.indexOf(summary.slice(0, 20)) < html.indexOf('<details'), 'the short rule comes first');
  assert.match(html, /<details class="adaptive-theory__guides"><summary>Подробные разборы \(5\)<\/summary>/);
  assert.equal(html.match(/class="adaptive-theory__guide"/g).length, 5);
  assert.match(html, /class="course-math"/, 'guide formulas are rendered with KaTeX');
});

test('theory without guides renders no empty disclosure', async () => {
  const Theory = await loadTheory();
  const html = renderToStaticMarkup(React.createElement(Theory, { theory: { title: 'Rule', text: 'Only a short rule.' } }));
  assert.equal(html, '<aside class="adaptive-theory" aria-label="Краткая теория"><strong>Rule</strong><p>Only a short rule.</p></aside>');
  assert.equal(renderToStaticMarkup(React.createElement(Theory, { theory: null })), '');
});

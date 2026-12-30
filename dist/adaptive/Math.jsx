import React, { useMemo } from 'react';
import katex from 'katex';

const safeText = value => typeof value === 'string' ? value.slice(0, 60000) : '';

/** Renders trusted course TeX with KaTeX; falls back to the source text on errors. */
export function CourseMath({ value = '', display = false }) {
  const markup = useMemo(() => {
    try {
      return katex.renderToString(safeText(value), { displayMode: display, throwOnError: false, trust: false, strict: 'ignore',
        maxExpand: 500, maxSize: 20, output: 'htmlAndMathml' });
    } catch { return null; }
  }, [value, display]);
  return markup ? <span className={`course-math${display ? ' course-math--display' : ''}`} dangerouslySetInnerHTML={{ __html: markup }} /> : <span>{value}</span>;
}

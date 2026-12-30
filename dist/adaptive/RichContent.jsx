import React, { useMemo, useState } from 'react';
import { CourseMath } from './Math.jsx';
import { isCourseAudioSource, splitCourseMath } from './rich-text.js';

export function CourseText({ children }) {
  const parts = useMemo(() => splitCourseMath(String(children ?? '')), [children]);
  return <>{parts.map((part, index) => 'math' in part
    ? <CourseMath key={index} value={part.math} display={part.display} /> : part.text)}</>;
}

export function CourseAnswer({ value }) {
  const rational = typeof value === 'string' && /^(-?\d+)\s*\/\s*(\d+)$/.exec(value);
  return rational ? <CourseMath value={`\\frac{${rational[1]}}{${rational[2]}}`} /> : <CourseText>{value}</CourseText>;
}

export function QuestionContext({ context }) {
  const [audioUnavailable, setAudioUnavailable] = useState(false);
  if (!context) return null;
  return <aside className="adaptive-context" aria-label="Материал к заданию">
    {context.passage?.split(/\n\s*\n/).map((paragraph, index) => <p key={index}><CourseText>{paragraph}</CourseText></p>)}
    {context.description && <p className="adaptive-context__description"><CourseText>{context.description}</CourseText></p>}
    {context.audio && isCourseAudioSource(context.audio.src) && <div className="adaptive-context__audio">
      <audio controls preload="none" src={context.audio.src} onError={() => setAudioUnavailable(true)}
        aria-label={context.audio.label ?? 'Аудиозапись к заданию'} />
      {audioUnavailable && <p role="status">Аудиозапись не загрузилась.</p>}
    </div>}
  </aside>;
}

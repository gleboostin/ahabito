// A short guide to the learning tools. Examples are illustrations, not saved answers.
export function aboutContentView(_lessons, {icon}) {
  return `<div class="about-content">
    <section class="about-intro" id="about-intro" aria-labelledby="about-title" data-about-reveal>
      <h2 id="about-title" tabindex="-1">Алгебра и геометрия</h2>
      <p>7–11 классы. Теория и задачи по школьным темам.</p>
    </section>
    <div class="about-tools">
      <article class="about-tool" data-about-reveal>
        <div class="about-tool-copy"><h3>Теория</h3><p>Правила, чертежи и примеры решений.</p></div>
        <div class="about-tool-example about-tool-example--theory" aria-label="Пример: квадратный корень из 36 равен 6"><span>√36 = 6</span><div class="about-tool-grid" aria-hidden="true">${'<i></i>'.repeat(36)}</div></div>
        <a class="about-tool-link" href="#topics">Найти тему ${icon('arrow')}</a>
      </article>
      <article class="about-tool" data-about-reveal>
        <div class="about-tool-copy"><h3>Практика</h3><p>Задачи с проверкой ответа и объяснением.</p></div>
        <div class="about-tool-example about-tool-example--practice" aria-label="Пример: из уравнения 3x плюс 6 равно 18 получаем x равно 4"><span>3x + 6 = 18</span><strong>x = 4</strong></div>
        <a class="about-tool-link" href="#classes">Открыть уроки ${icon('arrow')}</a>
      </article>
      <article class="about-tool" data-about-reveal>
        <div class="about-tool-copy"><h3>Повторение</h3><p>Вопросы и задачи по пройденным темам.</p></div>
        <div class="about-tool-example about-tool-example--review" aria-label="Пример задания для повторения: найди квадратный корень из 49"><span>√49 = <i>?</i></span></div>
        <a class="about-tool-link" href="#review">Повторить темы ${icon('arrow')}</a>
      </article>
    </div>
  </div>`;
}

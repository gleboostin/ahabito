// Selection only changes the visible controls. The existing lesson handler owns saved progress.
export function toggleTopicChoice(button, root = document) {
  const choice = button.closest('[data-topic-choice]');
  const actions = choice?.querySelector('[data-topic-actions]');
  if (!choice || !actions || button.disabled) return false;
  const expand = button.getAttribute('aria-expanded') !== 'true';
  for (const row of root.querySelectorAll('[data-topic-choice]')) {
    const selected = expand && row === choice;
    row.classList.toggle('is-selected', selected);
    row.querySelector('[data-action="select-topic"]')?.setAttribute('aria-expanded', String(selected));
    const panel = row.querySelector('[data-topic-actions]');
    if (panel) panel.hidden = !selected;
  }
  if (expand) actions.scrollIntoView?.({ block: 'nearest', behavior: 'auto' });
  return expand;
}

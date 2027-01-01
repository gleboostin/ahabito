// Line icons of the Sky design: one 24px grid, 1.8 stroke, round joins.
const paths = {
  home: '<path d="M4 10.2 12 4l8 6.2V19a1 1 0 0 1-1 1h-4.6v-5.6H9.6V20H5a1 1 0 0 1-1-1Z"/>',
  courses: '<path d="M12 7c-1.6-1.4-4.2-2-8-2v13c3.8 0 6.4.6 8 2 1.6-1.4 4.2-2 8-2V5c-3.8 0-6.4.6-8 2Z"/><path d="M12 7v13"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  users: '<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 20c.7-3.6 3.2-5.5 6.5-5.5s5.8 1.9 6.5 5.5"/><path d="M15.5 5.2a3.5 3.5 0 0 1 0 6.6M18 14.8c2 .7 3.2 2.5 3.6 5.2"/>',
  chats: '<path d="M4 5h11a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H9l-4 3v-3H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z"/><path d="M16 9h4a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-1v3l-4-3h-5a1 1 0 0 1-1-1v-1"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  down: '<path d="m6.5 9.5 5.5 5.5 5.5-5.5"/>',
  right: '<path d="m9.5 6 6 6-6 6"/>',
  arrow: '<path d="M5 12h14m-5.5-5.5L19 12l-5.5 5.5"/>',
  back: '<path d="M19 12H5m5.5-5.5L5 12l5.5 5.5"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  close: '<path d="M6.5 6.5 17.5 17.5M17.5 6.5 6.5 17.5"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M8 3.5v4M16 3.5v4M4 10h16"/>',
  flame: '<path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.4 2.3-5.4 3.6-7.6.2 1.9 1.1 3.1 2.2 3.6.3-2.9 1.4-5.6 3.9-7.3-.4 3.4 3.3 5.7 3.3 10.6 0 4.1-2.6 6.9-6.5 6.9Z"/>',
  review: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4 4.5v4h4"/>',
  book: '<path d="M5 4.5h10.5a2 2 0 0 1 2 2V20H7a2 2 0 0 1-2-2Z"/><path d="M5 18a2 2 0 0 1 2-2h10.5"/>',
  bot: '<rect x="4.5" y="8" width="15" height="11" rx="3"/><path d="M12 4.5V8M9 13h.01M15 13h.01M9.5 16.5h5"/>',
  tutor: '<path d="M4 5.5h10a1 1 0 0 1 1 1V13a1 1 0 0 1-1 1H8.5L5 17v-3H4a1 1 0 0 1-1-1V6.5a1 1 0 0 1 1-1Z"/><path d="M15 9h5a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1h-1v3l-3.5-3H11a1 1 0 0 1-1-1V14"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0Z"/><path d="M8 6H5v1.5A3 3 0 0 0 8 10.5M16 6h3v1.5a3 3 0 0 1-3 3M12 13v3.5M8.5 20h7M10 16.5h4V20h-4Z"/>',
  user: '<circle cx="12" cy="8.5" r="3.75"/><path d="M5 20c.9-3.4 3.6-5.25 7-5.25S18.1 16.6 19 20"/>',
  logout: '<path d="M14 4.5h4a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-4M10 16l-4-4 4-4M6 12h9"/>',
  progress: '<path d="M4 20h16"/><path d="M6.5 20v-5M11.5 20v-9M16.5 20V6"/>',
  send: '<path d="M4 12 20 4l-5 16-3.2-6.8Z"/><path d="m11.8 13.2 3.7-3.7"/>',
  sparkle: '<path d="M12 3.5 13.8 9l5.7 1.9-5.7 1.9L12 18.5l-1.8-5.7L4.5 11l5.7-1.9Z"/>',
  /* Subjects */
  algebra: '<path d="M3.5 13.5 6 12l3 7 4.5-14H20.5"/>',
  geometry: '<path d="M4 19.5 18.5 5v14.5Z"/><path d="M14.5 19.5v-4h4"/>',
  sat: '<path d="M4 20h16"/><path d="M6.5 16v-3M10.5 16v-6M14.5 16v-4M18.5 16V7"/><path d="m5.5 10.5 4.5-4 4 2.5 5-4.5"/>',
  ort: '<path d="M9 4.5h3.5a1.5 1.5 0 0 1 3 0H19v4a1.5 1.5 0 0 1 0 3V16h-3.5a1.5 1.5 0 0 0-3 0H9v-3.5a1.5 1.5 0 0 0 0-3Z"/><path d="M5 9.5v10h10"/>',
  ielts: '<path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2"/><rect x="3.5" y="13.5" width="4" height="6" rx="1.5"/><rect x="16.5" y="13.5" width="4" height="6" rx="1.5"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
};

export const skyIconNames = Object.freeze(Object.keys(paths));

export function skyIcon(name, className = '') {
  return `<svg class="sky-icon${className ? ` ${className}` : ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name] || paths.book}</svg>`;
}

// Оригинальные схемы к стереометрии; не зависят от рисунков в заданиях учебника.
export const stereometryDrawings = {
  'space-frustum': ['Усечённый конус имеет два радиуса R и r. Высота h перпендикулярна основаниям; l — образующая.', '<ellipse cx="180" cy="45" rx="38" ry="13"/><path d="M142 45 100 145M218 45 260 145M100 145A80 22 0 0 0 260 145"/><path stroke-dasharray="5 5" d="M100 145A80 22 0 0 1 260 145M180 45V145"/><path d="M180 45H218M180 145H260"/><text x="184" y="38">r</text><text x="214" y="138">R</text><text x="162" y="100">h</text><text x="247" y="97">l</text>'],
  'space-cube': ['Диагональ AC₁ соединяет противоположные вершины куба. Пунктир показывает скрытые рёбра.', '<path d="M90 150H220V65H90ZM90 65 150 20H280V105L220 150M220 65 280 20"/><path stroke-dasharray="5 5" d="M90 150 150 105H280M150 105V20"/><path stroke-width="3" d="M90 150 280 20"/><text x="70" y="168">A</text><text x="220" y="173">B</text><text x="288" y="112">C</text><text x="129" y="119">D</text><text x="68" y="59">A₁</text><text x="212" y="58">B₁</text><text x="286" y="20">C₁</text><text x="129" y="18">D₁</text>'],
  'space-planes': ['Плоскости α и β параллельны. Секущая плоскость пересекает их по параллельным прямым a и b.', '<path class="geometry-fill" d="M55 65 115 20H315L255 65ZM55 155 115 110H315L255 155Z"/><path d="M120 65 180 20M120 155 180 110" stroke-width="3"/><path stroke-dasharray="5 5" d="M120 65V155M180 20V110"/><text x="74" y="53">α</text><text x="74" y="143">β</text><text x="151" y="52">a</text><text x="151" y="142">b</text>'],
  'space-projection': ['AH — перпендикуляр к плоскости, AM — наклонная, HM — её проекция. Угол φ расположен между AM и HM.', '<path class="geometry-fill" d="M45 145 145 90 320 130 220 180Z"/><path d="M155 25V135L270 145ZM155 120 170 122V137"/><path d="M240 142Q242 130 248 123"/><text x="139" y="19">A</text><text x="135" y="151">H</text><text x="276" y="157">M</text><text x="226" y="135">φ</text><text x="92" y="143">α</text>'],
  'space-pyramid': ['Высота SO пирамиды перпендикулярна основанию. Боковое ребро и высота — разные отрезки.', '<path class="geometry-fill" d="M75 145 225 160 290 110 150 95Z"/><path d="M75 145 180 20 225 160M180 20 290 110"/><path stroke-dasharray="5 5" d="M180 20 150 95M180 20V128M180 113 195 115V130"/><text x="170" y="17">S</text><text x="161" y="145">O</text><text x="58" y="158">A</text><text x="226" y="179">B</text><text x="297" y="119">C</text><text x="128" y="98">D</text>'],
  'space-coordinates': ['Точка в пространстве имеет три координаты. Оси Ox, Oy и Oz попарно перпендикулярны; на плоском рисунке углы искажены.', '<path d="M140 125 305 145M140 125 55 170M140 125V25"/><path d="m296 138 9 7-11 4m-230 10-9 11 13-1M134 35l6-10 6 10"/><circle cx="140" cy="125" r="3"/><text x="120" y="119">O</text><text x="312" y="151">x</text><text x="37" y="176">y</text><text x="150" y="28">z</text><text x="210" y="111">(x; y; z)</text>'],
  'space-cylinder': ['Радиус основания r перпендикулярен оси цилиндра; высота h соединяет плоскости оснований.', '<ellipse cx="180" cy="40" rx="76" ry="22"/><path d="M104 40V145M256 40V145M104 145A76 22 0 0 0 256 145"/><path stroke-dasharray="5 5" d="M104 145A76 22 0 0 1 256 145M180 40V145"/><path d="M180 145H256"/><text x="188" y="99">h</text><text x="213" y="139">r</text><text x="162" y="144">O</text>'],
  'space-cone': ['В прямом круговом конусе r² + h² = l²: r — радиус, h — высота, l — образующая.', '<path d="M100 145 180 20 260 145M100 145A80 24 0 0 0 260 145"/><path stroke-dasharray="5 5" d="M100 145A80 24 0 0 1 260 145M180 20V145"/><path d="M180 145H260M180 130H195V145"/><text x="162" y="92">h</text><text x="221" y="138">r</text><text x="229" y="80">l</text><text x="170" y="17">S</text>'],
  'space-sphere': ['Сфера — поверхность: все её точки находятся на расстоянии R от центра O. Шар включает также внутреннюю область.', '<circle cx="180" cy="95" r="68"/><path d="M112 95A68 20 0 0 0 248 95M180 95 228 47"/><path stroke-dasharray="5 5" d="M112 95A68 20 0 0 1 248 95"/><circle cx="180" cy="95" r="3"/><text x="163" y="114">O</text><text x="202" y="65">R</text>'],
};

export function stereometryIllustration(lesson) {
  const id=lesson.id;
  if (lesson.source?.book !== 'atanasyan-2018-stereometry') return lesson.diagram;
  if (/frustum-surface/.test(id)) return 'space-frustum';
  if (/volume-sections/.test(id)) return 'space-cube';
  if (/cylinder/.test(id)) return 'space-cylinder';
  if (/cone/.test(id)) return 'space-cone';
  if (/sphere|ball/.test(id)) return 'space-sphere';
  if (/pyramid/.test(id)) return 'space-pyramid';
  if (/cube|box|prism/.test(id)) return 'space-cube';
  if (/distance-projection|three-perpendiculars|line-plane-angle/.test(id)) return 'space-projection';
  if (/parallel-planes/.test(id)) return 'space-planes';
  if (/coordinates|distance-midpoint|dot-product|plane-equation/.test(id)) return 'space-coordinates';
  return lesson.diagram;
}

export function stereometryIcon(lesson) {
  if (lesson.icon !== 'geometry') return lesson.icon;
  const diagram=stereometryIllustration(lesson);
  if (['circle','triangle'].includes(diagram)) return diagram;
  if (/cone|frustum/.test(diagram ?? '')) return 'cone';
  if (/sphere/.test(diagram ?? '')) return 'sphere';
  if (/cylinder/.test(diagram ?? '')) return 'cylinder';
  if (/parabola|ellipse|hyperbola/.test(lesson.id)) return 'parabola';
  return 'cube';
}

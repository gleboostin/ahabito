// An entrance screening, not a certificate of mastery. Unasked skills remain unknown.
// Items are original diagnostic examples, separate from the lesson/review banks.
const q = (prompt, options, answer, explanation) => ({ prompt, options, answer, explanation });
const skill = (id, title, grade, subject, prerequisites, lessonIds, questions) => ({
  id, title, grade, subject, prerequisites, lessonIds,
  questions: questions.map((item, index) => ({ ...item, id: `${id}-${index + 1}` })),
});
export const skills = [
  skill('arithmetic', 'Дроби, знаки и порядок действий', 7, 'algebra', [], ['algebra-7-numerical-expressions', 'algebra-7-arithmetic-properties'], [
    q('Вычисли: −9 + 4 · 3.', ['−15', '3', '−5', '15'], 1, 'Сначала 4 · 3 = 12, затем −9 + 12 = 3.'),
    q('Вычисли: 3/4 − 1/6.', ['2/2', '2/10', '7/12', '1/2'], 2, 'Общий знаменатель 12: 9/12 − 2/12 = 7/12.'),
    q('Вычисли: (−18) : (−3) − 8.', ['−14', '14', '2', '−2'], 3, 'Частное двух отрицательных чисел положительно: 6 − 8 = −2.'),
  ]),
  skill('expressions', 'Скобки и подобные слагаемые', 7, 'algebra', ['arithmetic'], ['algebra-7-brackets', 'algebra-7-like-terms'], [
    q('Упрости: 7a − 3a + 2.', ['4a + 2', '6a', '10a + 2', '4a² + 2'], 0, 'Коэффициенты при a: 7 − 3 = 4; число 2 остаётся отдельно.'),
    q('Раскрой скобки: −3(2x − 5).', ['−6x − 15', '−6x + 15', '−6x − 5', '6x + 15'], 1, 'Умножаем оба слагаемых на −3: −6x + 15.'),
    q('При t = −2 найди 3t + 11.', ['17', '−17', '5', '9'], 2, 'Подставляем: 3 · (−2) + 11 = −6 + 11 = 5.'),
  ]),
  skill('linear-equations', 'Линейные уравнения', 7, 'algebra', ['expressions'], ['algebra-7-linear-equations', 'algebra-7-equation-word-problems'], [
    q('Реши: 4x − 7 = 21.', ['3,5', '7', '14', '−7'], 1, 'Прибавим 7: 4x = 28. Делим на 4: x = 7.'),
    q('Реши: 5x + 2 = 2x + 17.', ['3', '19/7', '5', '15'], 2, 'Вычитаем 2x и 2: 3x = 15, значит x = 5.'),
    q('Реши: 2(x − 4) = 10.', ['1', '7', '−9', '9'], 3, 'Делим на 2: x − 4 = 5. Прибавляем 4: x = 9.'),
  ]),
  skill('powers', 'Степени и их свойства', 7, 'algebra', ['arithmetic'], ['algebra-7-natural-powers', 'algebra-7-power-product-quotient', 'algebra-7-power-of-power'], [
    q('Упрости: a³ · a⁴.', ['a¹²', '2a⁷', 'a⁷', 'a'], 2, 'При умножении степеней одного основания складываем показатели: 3 + 4 = 7.'),
    q('Чему равно (−4)²?', ['−16', '8', '−8', '16'], 3, 'Квадрат означает (−4) · (−4) = 16.'),
    q('Упрости: (b³)².', ['b⁶', 'b⁵', '2b³', 'b⁹'], 0, 'При возведении степени в степень перемножаем показатели: 3 · 2 = 6.'),
  ]),
  skill('factorization', 'Разложение на множители', 7, 'algebra', ['expressions', 'powers'], ['algebra-7-common-factor', 'algebra-7-difference-squares', 'algebra-7-binomial-squares'], [
    q('Разложи на множители: 6x + 18.', ['6(x + 3)', '6(x + 18)', 'x(6 + 18)', '3(x + 6)'], 0, 'Общий множитель 6: 6x + 18 = 6(x + 3).'),
    q('Какая запись равна y² − 81?', ['(y − 9)²', '(y − 9)(y + 9)', '(y − 81)(y + 1)', '(y + 9)²'], 1, 'Применяем разность квадратов: y² − 9² = (y − 9)(y + 9).'),
    q('Раскрой: (x + 6)².', ['x² + 36', 'x² + 6x + 36', 'x² + 12x + 36', '2x + 12'], 2, 'Квадрат суммы: x² + 2 · x · 6 + 6².'),
  ]),
  skill('linear-functions', 'Функции и координаты', 7, 'algebra', ['linear-equations'], ['algebra-7-coordinates', 'algebra-7-function-basics', 'algebra-7-linear-function'], [
    q('Для y = 3x − 4 найди y при x = 5.', ['19', '15', '7', '11'], 3, 'y = 3 · 5 − 4 = 11.'),
    q('Какая точка лежит на графике y = 2x + 3?', ['(2; 7)', '(2; 5)', '(3; 2)', '(0; 0)'], 0, 'При x = 2 получаем y = 7.'),
    q('При каком x значение y = 4x − 12 равно нулю?', ['−3', '3', '12', '4'], 1, '4x − 12 = 0, поэтому x = 3.'),
  ]),
  skill('systems', 'Системы двух уравнений', 7, 'algebra', ['linear-equations'], ['algebra-7-two-variable-equations', 'algebra-7-substitution', 'algebra-7-elimination'], [
    q('Реши систему: x + y = 13, x − y = 5.', ['x = 4, y = 9', 'x = 9, y = 4', 'x = 8, y = 5', 'x = 5, y = 8'], 1, 'Складываем: 2x = 18. Тогда x = 9 и y = 4.'),
    q('В системе y = 3x и x + y = 16 найди x.', ['3', '16', '4', '12'], 2, 'Подставляем y: x + 3x = 16, откуда x = 4.'),
    q('Сколько решений у системы x + y = 2 и 2x + 2y = 7?', ['Одно', 'Два', 'Бесконечно много', 'Ни одного'], 3, 'Первое равенство даёт 2x + 2y = 4, что несовместимо со вторым.'),
  ]),
  skill('angles', 'Углы и параллельные прямые', 7, 'geometry', ['arithmetic'], ['geometry-7-adjacent-vertical', 'geometry-7-parallel-angle-properties'], [
    q('Один из двух смежных углов равен 124°. Найди другой.', ['56°', '124°', '66°', '236°'], 0, 'Смежные углы дают 180°: 180 − 124 = 56°.'),
    q('Один угол при пересечении двух прямых равен 73°. Чему равен вертикальный ему угол?', ['107°', '73°', '17°', '146°'], 1, 'Вертикальные углы равны.'),
    q('Две параллельные прямые пересечены секущей. Один соответственный угол равен 118°. Найди второй соответственный угол.', ['62°', '28°', '118°', '236°'], 2, 'При параллельных прямых соответственные углы равны.'),
  ]),
  skill('triangles', 'Углы и стороны треугольника', 7, 'geometry', ['angles'], ['geometry-7-triangle-angles', 'geometry-7-isosceles', 'geometry-7-triangle-inequality'], [
    q('Два угла треугольника равны 47° и 68°. Найди третий.', ['115°', '75°', '55°', '65°'], 3, '180 − 47 − 68 = 65°.'),
    q('Угол при вершине равнобедренного треугольника равен 34°. Найди угол при основании.', ['73°', '146°', '34°', '56°'], 0, 'Два угла при основании равны: (180 − 34)/2 = 73°.'),
    q('Можно ли построить треугольник со сторонами 4, 7 и 12?', ['Да, всегда', 'Нет: 4 + 7 < 12', 'Да, если угол прямой', 'Нет: стороны должны быть равны'], 1, 'Сумма любых двух сторон должна быть больше третьей, но 4 + 7 = 11 < 12.'),
  ]),
  skill('congruence', 'Признаки равенства треугольников', 7, 'geometry', ['triangles'], ['geometry-7-congruence-sas', 'geometry-7-congruence-asa-sss'], [
    q('Две стороны и угол между ними одного треугольника равны соответствующим элементам другого. Что следует?', ['Только равенство площадей', 'Только подобие', 'Треугольники равны', 'Данных недостаточно'], 2, 'Это первый признак равенства: две стороны и угол между ними.'),
    q('Какие данные гарантируют равенство двух треугольников?', ['Три равных угла', 'Равные периметры', 'Одна равная сторона', 'Три попарно равные стороны'], 3, 'Три стороны определяют треугольник с точностью до движения.'),
    q('У двух треугольников равны сторона и оба прилежащих к ней угла. Они…', ['равны', 'обязательно прямоугольные', 'могут иметь разные площади', 'обязательно равносторонние'], 0, 'Это второй признак равенства треугольников.'),
  ]),
  skill('rational-fractions', 'Алгебраические дроби', 8, 'algebra', ['factorization'], ['algebra-8-rational-expressions', 'algebra-8-fraction-reduction', 'algebra-8-common-denominator'], [
    q('При x ≠ 0 сократи 12x²/(4x).', ['3x²', '3x', '8x', '3'], 1, 'Делим числитель и знаменатель на 4x: остаётся 3x.'),
    q('При каком значении x дробь 5/(x + 7) не имеет значения?', ['7', '0', '−7', '5'], 2, 'При x = −7 знаменатель равен нулю, а деление на ноль не определено. Поэтому x ≠ −7.'),
    q('При x ≠ 0 сложи: 2/x + 5/(3x).', ['7/(4x)', '7/(3x)', '10/(3x²)', '11/(3x)'], 3, 'Общий знаменатель 3x: 6/(3x) + 5/(3x) = 11/(3x).'),
  ]),
  skill('square-roots', 'Смысл квадратного корня', 8, 'algebra', ['powers'], ['algebra-8-square-roots', 'algebra-8-root-products', 'algebra-8-root-powers'], [
    q('Чему равно √121?', ['11', '−11', '11 и −11', '60,5'], 0, 'Арифметический корень неотрицателен; 11² = 121.'),
    q('Найди √((−13)²).', ['−13', '13', '169', '±13'], 1, '√(a²) = |a|, поэтому ответ 13.'),
    q('Какое выражение имеет действительное значение?', ['√(−16)', '√(−1)', '√0', '√(−0,25)'], 2, 'Для квадратного корня подкоренное число неотрицательно. Здесь подходит только 0.'),
  ]),
  skill('radical-sums', 'Сложение и упрощение корней', 8, 'algebra', ['square-roots', 'expressions'], ['algebra-8-root-factors', 'algebra-8-root-transformations'], [
    q('Упрости: 3√7 + 5√7.', ['8√14', '15√7', '√56', '8√7'], 3, 'Подобные корни складываются по коэффициентам: (3 + 5)√7 = 8√7.'),
    q('Упрости: √75 − √12.', ['3√3', '√63', '7√3', '3'], 0, '√75 = 5√3, √12 = 2√3. Разность равна 3√3.'),
    q('Упрости: 2√18 + √50.', ['7√2', '11√2', '√86', '11√4'], 1, '2√18 = 6√2, √50 = 5√2; сумма равна 11√2.'),
  ]),
  skill('quadratics', 'Квадратные уравнения', 8, 'algebra', ['linear-equations', 'factorization', 'square-roots'], ['algebra-8-incomplete-quadratics', 'algebra-8-quadratic-formula', 'algebra-8-vieta'], [
    q('Реши: x² − 7x + 10 = 0.', ['−2 и −5', '1 и 10', '2 и 5', '−1 и −10'], 2, 'x² − 7x + 10 = (x − 2)(x − 5), поэтому корни 2 и 5.'),
    q('Найди дискриминант уравнения x² + 6x + 5 = 0.', ['56', '11', '−16', '16'], 3, 'D = 6² − 4 · 1 · 5 = 36 − 20 = 16.'),
    q('Сколько действительных корней у x² + 4x + 8 = 0?', ['Ни одного', 'Один', 'Два', 'Бесконечно много'], 0, 'D = 16 − 32 = −16 < 0, действительных корней нет.'),
  ]),
  skill('inequalities', 'Линейные неравенства', 8, 'algebra', ['linear-equations'], ['algebra-8-inequality-properties', 'algebra-8-linear-inequalities', 'algebra-8-inequality-systems'], [
    q('Реши: −3x < 12.', ['x < −4', 'x > −4', 'x > 4', 'x < 4'], 1, 'При делении на отрицательное число знак меняется: x > −4.'),
    q('Реши: 2x + 5 ≥ 17.', ['x ≥ 11', 'x ≤ 6', 'x ≥ 6', 'x > 6'], 2, '2x ≥ 12, значит x ≥ 6; равенство включается.'),
    q('Одновременно x > −2 и x ≤ 5. Какой промежуток подходит?', ['[−2; 5]', '(−∞; 5]', '(−2; 5)', '(−2; 5]'], 3, '−2 не входит, 5 входит: (−2; 5].'),
  ]),
  skill('pythagoras', 'Теорема Пифагора', 8, 'geometry', ['triangles', 'square-roots'], ['geometry-8-pythagoras'], [
    q('Катеты прямоугольного треугольника 9 и 12. Найди гипотенузу.', ['15', '21', '225', '3'], 0, 'c = √(9² + 12²) = √225 = 15.'),
    q('Гипотенуза равна 17, один катет 8. Найди второй катет.', ['25', '15', '9', '√353'], 1, 'Катет равен √(17² − 8²) = √225 = 15.'),
    q('Какая тройка длин образует прямоугольный треугольник?', ['4, 5, 6', '5, 6, 7', '7, 24, 25', '8, 9, 10'], 2, '7² + 24² = 49 + 576 = 625 = 25².'),
  ]),
  skill('areas', 'Площади плоских фигур', 8, 'geometry', ['triangles', 'arithmetic'], ['geometry-8-area-basics', 'geometry-8-triangle-area', 'geometry-8-trapezoid-area'], [
    q('Основание треугольника 14 см, высота к нему 5 см. Найди площадь.', ['70 см²', '19 см²', '140 см²', '35 см²'], 3, 'S = ah/2 = 14 · 5 / 2 = 35 см².'),
    q('Основания трапеции 6 и 14, высота 3. Найди площадь.', ['30', '60', '42', '20'], 0, 'S = (6 + 14) · 3 / 2 = 30.'),
    q('Основание параллелограмма 9, высота к нему 4. Найди площадь.', ['18', '36', '26', '13'], 1, 'S = ah = 9 · 4 = 36.'),
  ]),
  skill('similarity', 'Подобие и масштаб', 8, 'geometry', ['triangles', 'arithmetic'], ['geometry-8-similarity-basics', 'geometry-8-similarity-two-angles', 'geometry-8-similarity-sides'], [
    q('Фигуру преобразовали подобием с коэффициентом 3. Во сколько раз выросла её площадь?', ['В 3', 'В 6', 'В 9', 'В 27'], 2, 'Площадь подобных фигур меняется в квадрат коэффициента: 3² = 9.'),
    q('Два треугольника подобны. Стороне малого треугольника 5 соответствует сторона большого 15. Другой стороне малого 7 соответствует…', ['9', '12', '17', '21'], 3, 'Коэффициент подобия 15/5 = 3; соответствующая сторона 7 · 3 = 21.'),
    q('У двух треугольников попарно равны два угла. Что гарантировано?', ['Треугольники подобны', 'Треугольники равны', 'Площади равны', 'Стороны равны'], 0, 'Два равных угла — признак подобия, но не равенства треугольников.'),
  ]),
  skill('circle-angles', 'Окружность и вписанные углы', 8, 'geometry', ['angles', 'triangles'], ['geometry-8-line-circle', 'geometry-8-inscribed-angles', 'geometry-8-cyclic-quadrilateral'], [
    q('Вписанный угол опирается на дугу 136°. Чему равен угол?', ['136°', '68°', '272°', '44°'], 1, 'Вписанный угол равен половине дуги: 136/2 = 68°.'),
    q('Какой угол образуют касательная и радиус в точке касания?', ['0°', '45°', '90°', '180°'], 2, 'Радиус, проведённый в точку касания, перпендикулярен касательной.'),
    q('Угол вписанного четырёхугольника равен 112°. Чему равен противоположный?', ['112°', '56°', '248°', '68°'], 3, 'Противоположные углы вписанного четырёхугольника в сумме дают 180°.'),
  ]),
  skill('right-trigonometry', 'Синус и косинус в треугольнике', 8, 'geometry', ['similarity', 'pythagoras'], ['geometry-8-trigonometry', 'geometry-8-special-angles'], [
    q('В прямоугольном треугольнике противолежащий углу α катет 7, гипотенуза 25. Найди sin α.', ['7/25', '25/7', '24/25', '7/24'], 0, 'Синус острого угла — противолежащий катет, делённый на гипотенузу.'),
    q('Прилежащий к острому углу β катет 20, гипотенуза 29. Чему равен cos β?', ['21/29', '20/29', '29/20', '20/21'], 1, 'Косинус — прилежащий катет, делённый на гипотенузу.'),
    q('Найди tg 45°.', ['0', '1/2', '1', '√3'], 2, 'У прямоугольного равнобедренного треугольника катеты равны, их отношение равно 1.'),
  ]),
  skill('parabolas', 'Квадратичная функция', 9, 'algebra', ['quadratics', 'linear-functions'], ['algebra-9-parabola-basic', 'algebra-9-parabola-shifts', 'algebra-9-quadratic-graph'], [
    q('Найди вершину параболы y = (x − 4)² + 2.', ['(−4; 2)', '(4; −2)', '(2; 4)', '(4; 2)'], 3, 'Минимум квадрата при x = 4, тогда y = 2.'),
    q('Куда направлены ветви y = −3x² + 8?', ['Вниз', 'Вверх', 'Вправо', 'Влево'], 0, 'Коэффициент при x² отрицателен, поэтому ветви вниз.'),
    q('Найди нули функции y = x² − 36.', ['Только 6', '−6 и 6', '0 и 36', '−36 и 36'], 1, 'y = 0 при x² = 36, то есть x = −6 или x = 6.'),
  ]),
  skill('progressions', 'Числовые прогрессии', 9, 'algebra', ['linear-equations', 'powers'], ['algebra-9-arithmetic-progression', 'algebra-9-arithmetic-sum', 'algebra-9-geometric-progression'], [
    q('В арифметической прогрессии a₁ = 7, d = 4. Найди a₅.', ['27', '20', '23', '11'], 2, 'a₅ = a₁ + 4d = 7 + 16 = 23.'),
    q('Продолжи геометрическую прогрессию: 3, 12, 48, …', ['84', '144', '60', '192'], 3, 'Каждый следующий член в 4 раза больше: 48 · 4 = 192.'),
    q('Найди сумму первых пяти членов: 2, 5, 8, 11, 14.', ['40', '35', '70', '16'], 0, 'Сумма равна (2 + 14) · 5 / 2 = 40.'),
  ]),
  skill('probability', 'Вероятность и подсчёт исходов', 9, 'algebra', ['arithmetic'], ['algebra-9-counting-principles', 'algebra-9-classical-probability'], [
    q('В мешке 4 синих и 6 белых шаров. Найди вероятность случайно достать синий.', ['4/6', '2/5', '3/5', '1/4'], 1, 'Всего 10 равновозможных шаров, подходящих 4: 4/10 = 2/5.'),
    q('Сколько разных комплектов можно выбрать из 3 футболок и 5 пар брюк?', ['8', '2', '15', '30'], 2, 'Каждой из 3 футболок соответствуют 5 вариантов брюк: 3 · 5 = 15.'),
    q('Бросают правильный шестигранный кубик с числами от 1 до 6; все грани равновероятны. Какова вероятность числа больше 4?', ['1/6', '2/3', '1/2', '1/3'], 3, 'Подходят 5 и 6: 2 исхода из 6, то есть 1/3.'),
  ]),
  skill('vectors', 'Векторы на плоскости', 9, 'geometry', ['expressions'], ['geometry-9-vectors', 'geometry-9-vector-sum', 'geometry-9-vector-coordinates'], [
    q('Сложи векторы a = (3; −2) и b = (−1; 5).', ['(2; 3)', '(4; −7)', '(−3; −10)', '(2; −3)'], 0, 'Складываем соответствующие координаты: (3 − 1; −2 + 5) = (2; 3).'),
    q('Если a = (−4; 3), то 2a равно…', ['(−2; 1,5)', '(−8; 6)', '(−8; 3)', '(8; 6)'], 1, 'Умножаем каждую координату на 2.'),
    q('A(2; 1), B(7; −3). Найди вектор AB.', ['(9; −2)', '(−5; 4)', '(5; −4)', '(5; 4)'], 2, 'Из координат конца вычитаем координаты начала: (7 − 2; −3 − 1).'),
  ]),
  skill('coordinates', 'Расстояние и середина отрезка', 9, 'geometry', ['vectors', 'pythagoras'], ['geometry-9-vector-endpoints', 'geometry-9-distance-midpoint', 'geometry-9-circle-equation'], [
    q('Найди расстояние между A(1; 2) и B(7; 10).', ['14', '100', '8', '10'], 3, 'Расстояние √((7 − 1)² + (10 − 2)²) = √100 = 10.'),
    q('Найди середину отрезка с концами (−2; 4) и (8; 10).', ['(3; 7)', '(6; 14)', '(5; 3)', '(−5; −3)'], 0, 'Усредняем координаты: ((−2 + 8)/2; (4 + 10)/2) = (3; 7).'),
    q('Каков радиус окружности (x − 2)² + (y + 3)² = 49?', ['49', '7', '14', '√7'], 1, 'В правой части квадрат радиуса: R² = 49, R = 7.'),
  ]),
  skill('circle-measures', 'Длина окружности и площадь круга', 9, 'geometry', ['areas', 'powers'], ['geometry-9-circle', 'geometry-9-radians-arcs', 'geometry-9-sector-segment'], [
    q('Радиус круга равен 6. Чему равна площадь?', ['12π', '6π', '36π', '18π'], 2, 'S = πr² = 36π.'),
    q('Диаметр окружности 15. Найди её длину.', ['30π', '225π', '7,5π', '15π'], 3, 'Длина окружности C = πd = 15π.'),
    q('У сектора угол 90°, радиус 8. Найди его площадь.', ['16π', '64π', '8π', '32π'], 0, 'Сектор — четверть круга: π · 8² / 4 = 16π.'),
  ]),
  skill('rational-powers', 'Дробные показатели и корни', 10, 'algebra', ['powers', 'radical-sums'], ['algebra-10-nth-root', 'algebra-10-fractional-powers', 'algebra-10-powers'], [
    q('Вычисли: 27^(2/3).', ['6', '9', '18', '81'], 1, 'Кубический корень из 27 равен 3; 3² = 9.'),
    q('Чему равно 49^(−1/2)?', ['−7', '7', '1/7', '−1/7'], 2, 'Отрицательный показатель даёт обратное число: 1/√49 = 1/7.'),
    q('При a > 0 чему равно a^(1/2) · a^(3/2)?', ['a^(3/4)', '2a', 'a', 'a²'], 3, 'Показатели складываются: 1/2 + 3/2 = 2.'),
  ]),
  skill('exponentials', 'Показательные уравнения', 10, 'algebra', ['rational-powers', 'linear-equations'], ['algebra-10-exponential-function', 'algebra-10-exponential-equations'], [
    q('Реши: 3^(x − 1) = 81.', ['5', '4', '3', '−5'], 0, '81 = 3⁴, значит x − 1 = 4 и x = 5.'),
    q('Реши: 2^(2x) = 64.', ['6', '3', '4', '12'], 1, '64 = 2⁶, поэтому 2x = 6 и x = 3.'),
    q('Какая функция убывает на всей числовой прямой?', ['y = 2ˣ', 'y = 5ˣ', 'y = (1/3)ˣ', 'y = 10ˣ'], 2, 'Показательная функция убывает при основании между 0 и 1.'),
  ]),
  skill('logarithms', 'Логарифмы и область определения', 10, 'algebra', ['exponentials', 'inequalities'], ['algebra-10-logarithm', 'algebra-10-logarithm-rules', 'algebra-10-logarithmic-equations'], [
    q('Чему равно log₂ 32?', ['16', '64', '3', '5'], 3, 'Логарифм спрашивает показатель: 2⁵ = 32.'),
    q('При каких x определён log₃(x − 4)?', ['x > 4', 'x ≥ 4', 'x ≠ 4', 'x < 4'], 0, 'Аргумент логарифма положителен: x − 4 > 0.'),
    q('Вычисли: log₅ 25 + log₅ 5.', ['2', '3', '5', '30'], 1, 'log₅25 = 2, log₅5 = 1; сумма равна 3.'),
  ]),
  skill('trig-circle', 'Тригонометрия на окружности', 10, 'algebra', ['right-trigonometry', 'radical-sums'], ['algebra-10-radians', 'algebra-10-unit-circle', 'algebra-10-trig-relations', 'algebra-10-sin-equations'], [
    q('Сколько радиан в угле 270°?', ['π/2', '3π', '3π/2', '2π/3'], 2, '270° · π/180° = 3π/2.'),
    q('Угол α острый, sin α = 3/5. Найди cos α.', ['3/5', '2/5', '16/25', '4/5'], 3, 'cos²α = 1 − 9/25 = 16/25. Для острого угла косинус положителен: 4/5.'),
    q('Найди все решения sin x = 0, где k — целое число.', ['x = πk', 'x = π/2 + 2πk', 'x = π/2 + πk', 'Только x = 0'], 0, 'Синус равен нулю во всех целых кратных π.'),
  ]),
  skill('space-lines', 'Прямые и плоскости в пространстве', 10, 'geometry', ['angles', 'congruence'], ['geometry-10-space-axioms', 'geometry-10-plane-determination', 'geometry-10-skew-lines'], [
    q('Сколько плоскостей можно провести через прямую и точку вне этой прямой?', ['Ни одной', 'Одну', 'Две', 'Бесконечно много'], 1, 'Две точки на прямой и данная точка вне неё образуют три неколлинеарные точки, задающие одну плоскость.'),
    q('Как называются две прямые, не лежащие в одной плоскости?', ['Параллельные', 'Перпендикулярные', 'Скрещивающиеся', 'Совпадающие'], 2, 'Скрещивающиеся прямые не лежат в одной плоскости.'),
    q('Две различные плоскости имеют общую точку. Их пересечение — это…', ['Только эта точка', 'Окружность', 'Отрезок', 'Прямая'], 3, 'Если различные плоскости пересекаются, их общие точки образуют прямую.'),
  ]),
  skill('space-perpendicular', 'Расстояния и перпендикуляры в пространстве', 10, 'geometry', ['space-lines', 'pythagoras'], ['geometry-10-perpendicular-plane', 'geometry-10-distance-projection', 'geometry-10-line-plane-angle'], [
    q('Какой отрезок задаёт расстояние от точки до плоскости?', ['Перпендикуляр к плоскости', 'Любая наклонная', 'Любой отрезок в плоскости', 'Самая длинная наклонная'], 0, 'Расстояние измеряют длиной перпендикуляра из точки к плоскости.'),
    q('Высота точки над плоскостью 12, длина проекции наклонной 5. Найди длину наклонной.', ['17', '13', '7', '√119'], 1, 'Получается прямоугольный треугольник: √(12² + 5²) = 13.'),
    q('Угол между наклонной и плоскостью — это угол между наклонной и…', ['Любой прямой плоскости', 'Нормалью плоскости', 'Её ортогональной проекцией на плоскость', 'Любой параллельной прямой'], 2, 'По определению берём угол с ортогональной проекцией наклонной.'),
  ]),
  skill('prisms', 'Призмы и пирамиды', 10, 'geometry', ['areas', 'space-perpendicular'], ['geometry-10-cube', 'geometry-10-prism', 'geometry-10-pyramid'], [
    q('У прямой призмы периметр основания 18, высота 7. Найди площадь боковой поверхности.', ['25', '63', '252', '126'], 3, 'Боковая площадь прямой призмы равна Pосн · h = 18 · 7 = 126.'),
    q('Найди площадь полной поверхности куба с ребром 5.', ['150', '125', '30', '100'], 0, 'У куба 6 квадратных граней: 6 · 5² = 150.'),
    q('Апофема правильной пирамиды — это…', ['Любое ребро основания', 'Высота боковой грани к стороне основания', 'Высота пирамиды', 'Диагональ основания'], 1, 'Апофема — высота треугольной боковой грани, проведённая к её основанию.'),
  ]),
  skill('derivatives', 'Производная и исследование функции', 11, 'algebra', ['rational-powers', 'linear-functions', 'parabolas'], ['algebra-11-derivative-meaning', 'algebra-11-derivative', 'algebra-11-monotonicity'], [
    q('Найди производную f(x) = 4x³ − 7.', ['4x²', '12x³', '12x²', 'x⁴ − 7x'], 2, 'Производная 4x³ равна 12x², производная константы равна нулю.'),
    q('На интервале f′(x) > 0. Что верно для f?', ['Она убывает', 'Она постоянна', 'Она обязательно положительна', 'Она возрастает'], 3, 'Положительная производная означает возрастание функции на интервале.'),
    q('Для f(x) = x² − 6x найди f′(4).', ['2', '−8', '8', '−2'], 0, 'f′(x) = 2x − 6; f′(4) = 8 − 6 = 2.'),
  ]),
  skill('integrals', 'Первообразная и интеграл', 11, 'algebra', ['derivatives'], ['algebra-11-antiderivative', 'algebra-11-integral-meaning', 'algebra-11-integral-calculation'], [
    q('Какая функция является первообразной для 6x?', ['6x²', '3x²', '6', '3x'], 1, 'Производная 3x² равна 6x.'),
    q('Вычисли интеграл ∫₀² 3x² dx.', ['6', '12', '8', '4'], 2, 'Первообразная x³; 2³ − 0³ = 8.'),
    q('Чем отличаются любые две первообразные одной функции на интервале?', ['Множителем x', 'Обязательно знаком', 'Производной', 'Постоянным слагаемым'], 3, 'Все первообразные имеют вид F(x) + C.'),
  ]),
  skill('combinatorics', 'Комбинаторика и независимые события', 11, 'algebra', ['probability', 'powers'], ['algebra-11-permutations', 'algebra-11-combinations', 'algebra-11-probability-product'], [
    q('Сколькими способами можно расставить 5 разных книг в ряд?', ['120', '25', '10', '60'], 0, 'Перестановок 5! = 5 · 4 · 3 · 2 · 1 = 120.'),
    q('Сколькими способами выбрать 2 человека из 6, если порядок не важен?', ['30', '15', '12', '36'], 1, 'Число сочетаний C(6,2) = 6 · 5 / 2 = 15.'),
    q('Симметричную монету бросают дважды независимо; орёл и решка равновероятны. Какова вероятность двух орлов?', ['1/2', '1/8', '1/4', '3/4'], 2, 'Вероятности независимых событий перемножаются: 1/2 · 1/2 = 1/4.'),
  ]),
  skill('space-vectors', 'Координаты и векторы в пространстве', 11, 'geometry', ['coordinates', 'vectors'], ['geometry-11-coordinates', 'geometry-11-distance-midpoint', 'geometry-11-dot-product'], [
    q('Найди длину вектора (2; 3; 6).', ['11', '49', '√11', '7'], 3, 'Длина равна √(2² + 3² + 6²) = √49 = 7.'),
    q('Найди скалярное произведение (1; 2; −1) и (3; 0; 4).', ['−1', '7', '3', '−4'], 0, '1 · 3 + 2 · 0 + (−1) · 4 = −1.'),
    q('Ненулевые векторы имеют нулевое скалярное произведение. Они…', ['Параллельны', 'Перпендикулярны', 'Обязательно равны', 'Обязательно противоположны'], 1, 'Для ненулевых векторов a · b = |a||b| cos α = 0 означает α = 90°.'),
  ]),
  skill('rotation-bodies', 'Цилиндр, конус и сфера', 11, 'geometry', ['circle-measures', 'pythagoras'], ['geometry-11-cylinder', 'geometry-11-cone-surface', 'geometry-11-sphere-area'], [
    q('Радиус цилиндра 4, высота 7. Найди площадь боковой поверхности.', ['28π', '112π', '56π', '32π'], 2, 'Sбок = 2πrh = 2π · 4 · 7 = 56π.'),
    q('Радиус конуса 5, образующая 9. Найди боковую площадь.', ['25π', '90π', '14π', '45π'], 3, 'Sбок = πrl = π · 5 · 9 = 45π.'),
    q('Найди площадь сферы радиуса 3.', ['36π', '9π', '12π', '27π'], 0, 'S = 4πr² = 4π · 9 = 36π.'),
  ]),
  skill('volumes', 'Объёмы пространственных тел', 11, 'geometry', ['prisms', 'rotation-bodies'], ['geometry-11-volume-box', 'geometry-11-prism-cylinder-volume', 'geometry-11-pyramid-volume', 'geometry-11-ball-volume'], [
    q('Площадь основания пирамиды 42, высота 9. Найди объём.', ['378', '126', '51', '189'], 1, 'V = Sосн · h / 3 = 42 · 9 / 3 = 126.'),
    q('Радиус цилиндра 3, высота 8. Найди объём.', ['24π', '48π', '72π', '216π'], 2, 'V = πr²h = π · 9 · 8 = 72π.'),
    q('Во сколько раз увеличится объём шара при увеличении радиуса в 2 раза?', ['В 2', 'В 4', 'В 6', 'В 8'], 3, 'Объём пропорционален кубу радиуса: 2³ = 8.'),
  ]),
];

export const ADAPTIVE_MAX_QUESTIONS = 6;
// The old policy remains available only for replaying saved transcripts.
const LEGACY_MAX_QUESTIONS = 30;
const questionLimit = draft => draft.format === 'quick' ? ADAPTIVE_MAX_QUESTIONS
  : draft.format === 'legacy-short' ? draft.questionLimit : LEGACY_MAX_QUESTIONS;
const byId = new Map(skills.map(item => [item.id, item]));
const focuses = new Set(['algebra', 'geometry', 'both']);
const reasons = new Set(['unknown', 'not-studied']);
const validTime = value => Number.isSafeInteger(value) && value > 0 && value <= Date.now() + 300_000;
const anchors = {
  7: ['linear-equations', 'triangles', 'powers', 'congruence', 'expressions', 'angles', 'linear-functions', 'systems', 'factorization', 'arithmetic'],
  8: ['radical-sums', 'pythagoras', 'quadratics', 'similarity', 'rational-fractions', 'areas', 'inequalities', 'circle-angles', 'right-trigonometry', 'systems'],
  9: ['radical-sums', 'coordinates', 'parabolas', 'vectors', 'progressions', 'circle-measures', 'probability', 'right-trigonometry', 'quadratics', 'similarity'],
  10: ['radical-sums', 'space-lines', 'rational-powers', 'space-perpendicular', 'exponentials', 'prisms', 'logarithms', 'trig-circle', 'quadratics', 'coordinates'],
  11: ['radical-sums', 'space-vectors', 'derivatives', 'rotation-bodies', 'integrals', 'volumes', 'combinatorics', 'logarithms', 'trig-circle', 'parabolas'],
};

export function createAdaptiveDraft(grade, focus = 'both', now = Date.now()) {
  return {
    version: 2, format: 'quick',
    grade: Number.isInteger(grade) && grade >= 7 && grade <= 11 ? grade : 7,
    focus: focuses.has(focus) ? focus : 'both',
    startedAt: validTime(now) ? now : Date.now(),
    answers: [], selected: null,
  };
}

function eligibleSkills(grade, focus) {
  const included = new Set();
  const add = id => {
    if (included.has(id)) return;
    const item = byId.get(id);
    if (!item || item.grade > grade) return;
    included.add(id);
    item.prerequisites.forEach(add);
  };
  skills.filter(item => item.grade <= grade && (focus === 'both' || item.subject === focus)).forEach(item => add(item.id));
  return skills.filter(item => included.has(item.id));
}

function statusFor(item, answers) {
  const records = answers.filter(record => record.skillId === item.id);
  const correct = records.filter(record => item.questions.find(question => question.id === record.questionId)?.answer === record.choice).length;
  const notStudied = records.filter(record => record.reason === 'not-studied').length;
  const total = records.length;
  let status = 'unseen';
  if (total) {
    status = 'uncertain';
    if (total >= 2 && notStudied === total) status = 'unlearned';
    else if (total >= 2 && correct === total) status = 'ready';
    else if (total >= 2 && total - correct >= 2) status = 'gap';
  }
  return { id: item.id, title: item.title, grade: item.grade, subject: item.subject,
    prerequisites: [...item.prerequisites], lessonIds: [...item.lessonIds], status, correct, total };
}

function stateOf(draft) {
  const eligible = eligibleSkills(draft.grade, draft.focus);
  const entries = eligible.map(item => statusFor(item, draft.answers));
  const states = new Map(entries.map(item => [item.id, item]));
  const checkedSkills = entries.filter(item => item.total >= 2).length;
  const maxQuestions = questionLimit(draft);
  const base = { answered: draft.answers.length, maxQuestions,
    checkedSkills, totalSkills: eligible.length, skills: entries };
  if (draft.answers.length >= maxQuestions) return { ...base, question: null, complete: true, reason: 'Лимит диагностики достигнут. Непроверенные темы уточним во время обучения.' };
  let selectedSkill;
  let reason;
  const last = draft.answers.at(-1);
  // Always confirm one response with a different item; resolve mixed evidence with a third.
  if (last) {
    const lastState = states.get(last.skillId);
    if (lastState && (lastState.total < 2 || (lastState.total < 3 && lastState.status === 'uncertain'))) {
      selectedSkill = byId.get(last.skillId);
      reason = lastState.total < 2 ? 'Проверим этот навык на другом примере.' : 'Ответы различаются — нужен ещё один пример.';
    }
  }
  // Reserve evidence for both subjects before a long prerequisite branch can spend the budget.
  // In the short format the other subject starts by question four, even after
  // mixed answers. Keep the former threshold for authentic legacy replay.
  if (!selectedSkill && draft.focus === 'both' && draft.answers.length >= (draft.format === 'quick' ? 2 : 8)) {
    const checkedSubjects = new Set(entries.filter(item => item.total >= 2).map(item => item.subject));
    const missingSubject = ['algebra', 'geometry'].find(subject => !checkedSubjects.has(subject));
    if (missingSubject) {
      selectedSkill = [...anchors[draft.grade].map(id => byId.get(id)), ...eligible]
        .find(item => item.subject === missingSubject && states.get(item.id)?.status === 'unseen');
      if (selectedSkill) reason = missingSubject === 'geometry'
        ? 'Проверим также геометрию, чтобы учесть оба предмета в программе.'
        : 'Проверим также алгебру, чтобы учесть оба предмета в программе.';
    }
  }
  // Trace prerequisites after trouble, starting with the most recent weak skill.
  if (!selectedSkill) {
    const weakIds = [...new Set([...draft.answers].reverse().map(record => record.skillId))]
      .filter(id => ['gap', 'unlearned', 'uncertain'].includes(states.get(id)?.status));
    const findPrerequisite = (id, seen = new Set()) => {
      if (seen.has(id)) return null;
      seen.add(id);
      for (const prerequisite of byId.get(id).prerequisites) {
        const status = states.get(prerequisite);
        if (!status) continue;
        if (status.status === 'unseen') return byId.get(prerequisite);
        if (['gap', 'unlearned', 'uncertain'].includes(status.status)) {
          const earlier = findPrerequisite(prerequisite, seen);
          if (earlier) return earlier;
        }
      }
      return null;
    };
    for (const id of weakIds) {
      selectedSkill = findPrerequisite(id);
      if (selectedSkill) { reason = `Проверим основу для темы «${byId.get(id).title}» — ${selectedSkill.grade} класс.`; break; }
    }
  }
  if (!selectedSkill) {
    // Subject focus limits anchors, but prerequisite checks can cross subjects.
    const ordered = [...anchors[draft.grade], ...eligible.filter(item => item.grade === draft.grade).map(item => item.id),
      ...[...eligible].reverse().map(item => item.id)];
    selectedSkill = ordered.map(id => byId.get(id)).find(item => item && states.get(item.id)?.status === 'unseen'
      && (draft.focus === 'both' || item.subject === draft.focus));
    reason = selectedSkill?.grade < draft.grade
      ? `Проверим важную опору из ${selectedSkill.grade} класса.` : 'Проверим следующий навык для твоей программы.';
  }
  if (!selectedSkill) return { ...base, question: null, complete: true, reason: 'Первичная проверка завершена. Навыки будем уточнять в уроках и повторениях.' };
  const answeredIds = new Set(draft.answers.map(record => record.questionId));
  const question = selectedSkill.questions.find(item => !answeredIds.has(item.id));
  return { ...base, complete: false, reason, question: { ...question, skillId: selectedSkill.id,
    topic: selectedSkill.title, subject: selectedSkill.subject, grade: selectedSkill.grade, lessonId: selectedSkill.lessonIds[0] } };
}


// ---------------------------------------------------------------------------
// Knowledge test (version 3): a short adaptive test over the skill graph.
// Every skill carries a probability that the learner knows it. Answers update
// the skill directly and, more weakly, its prerequisites (after a correct
// answer) or the skills built on it (after a mistake). The next question goes
// to the skill whose state is least certain and matters most for the grade.
export const KNOWLEDGE_TEST = Object.freeze({ min: 10, target: 12, max: 15, perSkill: 2 });
const LLR = { correct: Math.log(0.9 / 0.25), wrong: Math.log(0.1 / 0.75), unknown: Math.log(0.15 / 0.8), 'not-studied': -3 };
const SPREAD = 0.6;
const logit = p => Math.log(p / (1 - p));
const sigmoid = x => 1 / (1 + Math.exp(-x));

export function createKnowledgeDraft(grade, focus = 'both', now = Date.now()) {
  return { ...createAdaptiveDraft(grade, focus, now), version: 3, format: 'knowledge' };
}

function priorFor(skill, grade) {
  if (skill.grade === grade) return 0.45;
  return Math.max(0.55, 0.72 - 0.04 * (grade - skill.grade - 1));
}

function knowledgeModel(draft) {
  const eligible = eligibleSkills(draft.grade, draft.focus);
  const ids = new Set(eligible.map(item => item.id));
  const children = new Map(eligible.map(item => [item.id, []]));
  for (const item of eligible) for (const pre of item.prerequisites) if (ids.has(pre)) children.get(pre).push(item.id);
  const direct = new Map(eligible.map(item => [item.id, { llr: 0, asked: 0, correct: 0, notStudied: 0 }]));
  for (const record of draft.answers) {
    const entry = direct.get(record.skillId);
    if (!entry) continue;
    const question = byId.get(record.skillId).questions.find(item => item.id === record.questionId);
    const right = record.choice !== null && question?.answer === record.choice;
    entry.asked++; if (right) entry.correct++;
    if (record.reason === 'not-studied') entry.notStudied++;
    entry.llr += right ? LLR.correct : record.choice === null ? LLR[record.reason === 'not-studied' ? 'not-studied' : 'unknown'] : LLR.wrong;
  }
  const spread = new Map(eligible.map(item => [item.id, 0]));
  const walk = (start, next, amount) => {
    const seen = new Set([start]);
    let frontier = [start], weight = amount;
    while (frontier.length && Math.abs(weight *= SPREAD) > 0.05) {
      const level = [];
      for (const id of frontier) for (const other of next(id)) if (!seen.has(other) && ids.has(other)) { seen.add(other); level.push(other); spread.set(other, spread.get(other) + weight); }
      frontier = level;
    }
  };
  for (const [id, entry] of direct) {
    if (entry.llr > 0) walk(id, skillId => byId.get(skillId).prerequisites, entry.llr); // knowing X implies its basics
    if (entry.llr < 0) walk(id, skillId => children.get(skillId) || [], entry.llr); // a gap in X undermines what builds on it
  }
  const descendants = id => { const seen = new Set(), stack = [...(children.get(id) || [])]; while (stack.length) { const next = stack.pop(); if (!seen.has(next)) { seen.add(next); stack.push(...(children.get(next) || [])); } } return seen; };
  return eligible.map(item => {
    const own = direct.get(item.id), inferred = spread.get(item.id);
    const p = sigmoid(logit(priorFor(item, draft.grade)) + own.llr + inferred);
    const below = descendants(item.id);
    const weight = 1 + (item.grade === draft.grade ? 1.5 : 0) + 0.4 * [...below].filter(id => byId.get(id).grade === draft.grade).length
      + ((anchors[draft.grade] || []).indexOf(item.id) >= 0 && (anchors[draft.grade] || []).indexOf(item.id) < 4 ? 1 : 0);
    let status = 'unseen';
    if (own.asked && own.notStudied === own.asked && p < 0.35) status = 'unlearned';
    else if (p >= 0.75 && (own.asked || inferred > 0.4)) status = 'ready';
    else if (p <= 0.3 && (own.asked || inferred < -0.4)) status = 'gap';
    else if (own.asked || Math.abs(inferred) > 0.4) status = 'uncertain';
    return { id: item.id, title: item.title, grade: item.grade, subject: item.subject,
      prerequisites: [...item.prerequisites], lessonIds: [...item.lessonIds], status,
      correct: own.correct, total: own.asked, mastery: Math.round(p * 100), inferred: !own.asked && status !== 'unseen',
      p, weight, asked: own.asked, llr: own.llr };
  });
}

function knowledgeState(draft) {
  const model = knowledgeModel(draft);
  const answered = draft.answers.length;
  const byIdModel = new Map(model.map(item => [item.id, item]));
  const answeredIds = new Set(draft.answers.map(record => record.questionId));
  const inFocus = item => draft.focus === 'both' || item.subject === draft.focus;
  let candidates = model.filter(item => item.asked < KNOWLEDGE_TEST.perSkill
    && byId.get(item.id).questions.some(question => !answeredIds.has(question.id)));
  const publicSkills = model.map(({ p, weight, asked, llr, ...item }) => item);
  const checkedSkills = model.filter(item => item.asked > 0).length;
  const target = answered >= KNOWLEDGE_TEST.target ? KNOWLEDGE_TEST.max : KNOWLEDGE_TEST.target;
  const base = { answered, maxQuestions: target, checkedSkills, totalSkills: model.length, skills: publicSkills };
  const uncertainty = item => item.p * (1 - item.p);
  const important = candidates.filter(item => item.grade === draft.grade || item.weight >= 2);
  const open = important.length ? Math.max(...important.map(uncertainty)) : 0;
  const done = answered >= KNOWLEDGE_TEST.max || !candidates.length
    || (answered >= KNOWLEDGE_TEST.target && open < 0.2)
    || (answered >= KNOWLEDGE_TEST.min && open < 0.12);
  if (done) return { ...base, maxQuestions: Math.max(answered, 1), question: null, complete: true,
    reason: 'Тест завершён. Программа построена по твоим ответам и будет уточняться в уроках.' };
  let reason = 'Проверим следующий навык программы.';
  // Keep both subjects in view when both are studied.
  if (draft.focus === 'both' && answered >= 3) {
    const asked = new Set(model.filter(item => item.asked).map(item => item.subject));
    const missing = ['algebra', 'geometry'].find(subject => !asked.has(subject));
    if (missing && candidates.some(item => item.subject === missing)) {
      candidates = candidates.filter(item => item.subject === missing);
      reason = missing === 'geometry' ? 'Теперь проверим геометрию.' : 'Теперь проверим алгебру.';
    }
  }
  const last = draft.answers.at(-1);
  const lastSkill = last ? byIdModel.get(last.skillId) : null;
  const tracing = lastSkill && lastSkill.llr < 0 ? new Set(byId.get(lastSkill.id).prerequisites) : new Set();
  let best = null, bestScore = -1;
  for (const item of candidates) {
    if (!inFocus(item) && !tracing.has(item.id) && item.grade === draft.grade) continue;
    let score = item.weight * uncertainty(item) * (item.asked ? 0.6 : 1);
    if (tracing.has(item.id)) score *= 1.8;
    if (!answered && (anchors[draft.grade] || [])[0] === item.id) score += 10;
    if (score > bestScore) { bestScore = score; best = item; }
  }
  if (!best) return { ...base, question: null, complete: true, reason: 'Тест завершён.' };
  if (tracing.has(best.id)) reason = `Проверим основу для темы «${lastSkill.title}» — ${best.grade} класс.`;
  else if (best.asked) reason = 'Уточним этот навык на другом примере.';
  else if (best.grade < draft.grade) reason = `Проверим опору из ${best.grade} класса.`;
  const skill = byId.get(best.id);
  const question = skill.questions.find(item => !answeredIds.has(item.id));
  return { ...base, complete: false, reason, question: { ...question, skillId: skill.id,
    topic: skill.title, subject: skill.subject, grade: skill.grade, lessonId: skill.lessonIds[0] } };
}

function sanitizeKnowledgeDraft(raw) {
  if (!raw || raw.version !== 3 || raw.format !== 'knowledge' || !Number.isInteger(raw.grade) || raw.grade < 7 || raw.grade > 11
    || !focuses.has(raw.focus) || !validTime(raw.startedAt) || !Array.isArray(raw.answers) || raw.answers.length > KNOWLEDGE_TEST.max) return null;
  const draft = createKnowledgeDraft(raw.grade, raw.focus, raw.startedAt);
  for (const record of raw.answers) {
    const state = knowledgeState(draft);
    const question = state.question;
    if (!record || state.complete || record.questionId !== question.id || record.skillId !== question.skillId) return null;
    const choice = record.choice, reason = record.reason ?? null;
    if (choice === null ? !reasons.has(reason) : (!Number.isInteger(choice) || choice < 0 || choice >= question.options.length || reason !== null)) return null;
    draft.answers.push({ questionId: question.id, skillId: question.skillId, choice, reason });
  }
  const state = knowledgeState(draft);
  const selected = raw.selected ?? null;
  if (selected !== null && (state.complete || !Number.isInteger(selected) || selected < 0 || selected >= state.question.options.length)) return null;
  draft.selected = selected;
  return draft;
}

function evaluateKnowledge(clean, now) {
  const state = knowledgeState(clean);
  if (!state.complete) return null;
  const skillsById = new Map(state.skills.map(item => [item.id, item]));
  const ordered = [], visited = new Set();
  const add = id => {
    if (visited.has(id)) return;
    visited.add(id);
    const entry = skillsById.get(id);
    if (!entry || entry.status === 'ready') return;
    entry.prerequisites.forEach(add);
    ordered.push(...entry.lessonIds);
  };
  state.skills.filter(item => ['gap', 'unlearned'].includes(item.status)).sort((a, b) => a.grade - b.grade).forEach(item => add(item.id));
  const subjects = ['algebra', 'geometry'].map(id => ({ id, label: id === 'algebra' ? 'Алгебра' : 'Геометрия',
    correct: state.skills.filter(item => item.subject === id).reduce((sum, item) => sum + item.correct, 0),
    total: state.skills.filter(item => item.subject === id).reduce((sum, item) => sum + item.total, 0) }));
  const known = state.skills.filter(item => item.status === 'ready').length;
  const gaps = state.skills.filter(item => ['gap', 'unlearned'].includes(item.status)).length;
  return { version: 3, format: 'knowledge', grade: clean.grade, focus: clean.focus, startedAt: clean.startedAt, completedAt: now,
    answers: clean.answers, correct: subjects.reduce((sum, item) => sum + item.correct, 0), total: clean.answers.length,
    subjects, skills: state.skills, recommendations: [...new Set(ordered)],
    coverage: { checked: state.checkedSkills, total: state.totalSkills, known, gaps },
    provisional: true, note: 'Оценка по ответам теста. Она уточняется по результатам уроков и повторений.' };
}

// Only an authentic deterministic transcript is restored. Saved scores/statuses are not evidence.
export function sanitizeAdaptiveDraft(raw) {
  if (raw?.version === 3) return sanitizeKnowledgeDraft(raw);
  if (!raw || raw.version !== 2 || !Number.isInteger(raw.grade) || raw.grade < 7 || raw.grade > 11
    || !focuses.has(raw.focus) || !validTime(raw.startedAt) || !Array.isArray(raw.answers)
    || ![undefined, 'quick', 'legacy-short'].includes(raw.format)
    || (raw.format === 'legacy-short' ? !Number.isInteger(raw.questionLimit)
      || raw.questionLimit < ADAPTIVE_MAX_QUESTIONS || raw.questionLimit > LEGACY_MAX_QUESTIONS
      || (raw.questionLimit > ADAPTIVE_MAX_QUESTIONS && raw.answers.length !== raw.questionLimit)
      : raw.questionLimit !== undefined)
    || raw.answers.length > questionLimit(raw)) return null;
  const draft = createAdaptiveDraft(raw.grade, raw.focus, raw.startedAt);
  if (raw.format === undefined) delete draft.format;
  else if (raw.format === 'legacy-short') { draft.format = raw.format; draft.questionLimit = raw.questionLimit; }
  for (const record of raw.answers) {
    const state = stateOf(draft);
    const question = state.question;
    if (!record || state.complete || record.questionId !== question.id || record.skillId !== question.skillId) return null;
    const choice = record.choice;
    const reason = record.reason ?? null;
    if (choice === null ? !reasons.has(reason) : (!Number.isInteger(choice) || choice < 0 || choice >= question.options.length || reason !== null)) return null;
    draft.answers.push({ questionId: question.id, skillId: question.skillId, choice, reason });
  }
  const state = stateOf(draft);
  const selected = raw.selected ?? null;
  if (selected !== null && (state.complete || !Number.isInteger(selected) || selected < 0 || selected >= state.question.options.length)) return null;
  draft.selected = selected;
  return draft;
}

// Convert only unfinished legacy work. Its question sequence and saved answers
// remain intact; an already long session finishes immediately without data loss.
export function shortenAdaptiveDraft(raw) {
  const clean = sanitizeAdaptiveDraft(raw);
  if (clean?.version === 3) return clean;
  if (!clean || clean.format || stateOf(clean).complete) return clean;
  return sanitizeAdaptiveDraft({ ...clean, format: 'legacy-short',
    questionLimit: Math.max(ADAPTIVE_MAX_QUESTIONS, clean.answers.length),
    selected: clean.answers.length >= ADAPTIVE_MAX_QUESTIONS ? null : clean.selected });
}

export function getAdaptiveState(draft) {
  const clean = sanitizeAdaptiveDraft(draft);
  if (clean?.version === 3) return knowledgeState(clean);
  return stateOf(clean ?? createAdaptiveDraft(7));
}

export function answerAdaptive(draft, choice, reason = null) {
  const clean = sanitizeAdaptiveDraft(draft);
  if (!clean) throw new TypeError('Некорректная диагностика');
  const state = clean.version === 3 ? knowledgeState(clean) : stateOf(clean);
  if (state.complete) return clean;
  if (choice === null ? !reasons.has(reason) : (!Number.isInteger(choice) || choice < 0 || choice >= state.question.options.length || reason !== null)) {
    throw new RangeError('Выбери ответ или причину пропуска');
  }
  return { ...clean, selected: null, answers: [...clean.answers,
    { questionId: state.question.id, skillId: state.question.skillId, choice, reason }] };
}

export function evaluateAdaptive(draft, now = Date.now()) {
  const clean = sanitizeAdaptiveDraft(draft);
  if (!clean || !validTime(now) || now < clean.startedAt) return null;
  if (clean.version === 3) return evaluateKnowledge(clean, now);
  const state = stateOf(clean);
  if (!state.complete) return null;
  const states = new Map(state.skills.map(item => [item.id, item]));
  const ordered = [];
  const visited = new Set();
  const add = id => {
    if (visited.has(id)) return;
    visited.add(id);
    const entry = states.get(id);
    if (!entry || entry.status === 'ready') return;
    entry.prerequisites.forEach(add);
    ordered.push(...entry.lessonIds);
  };
  state.skills.filter(item => ['gap', 'unlearned', 'uncertain'].includes(item.status)).forEach(item => add(item.id));
  // When answers are strong, continue to current-grade material; never assert mastery of unseen topics.
  if (!ordered.length) state.skills.filter(item => item.grade === clean.grade && item.status === 'unseen'
    && (clean.focus === 'both' || item.subject === clean.focus)).forEach(item => add(item.id));
  const subjects = ['algebra', 'geometry'].map(id => ({ id, label: id === 'algebra' ? 'Алгебра' : 'Геометрия',
    correct: state.skills.filter(item => item.subject === id).reduce((sum, item) => sum + item.correct, 0),
    total: state.skills.filter(item => item.subject === id).reduce((sum, item) => sum + item.total, 0) }));
  return { version: 2, ...(clean.format ? {format:clean.format} : {}),
    ...(clean.format === 'legacy-short' ? {questionLimit:clean.questionLimit} : {}),
    grade: clean.grade, focus: clean.focus, startedAt: clean.startedAt, completedAt: now,
    answers: clean.answers, correct: subjects.reduce((sum, item) => sum + item.correct, 0), total: clean.answers.length,
    subjects, skills: state.skills, recommendations: [...new Set(ordered)], coverage: { checked: state.checkedSkills, total: state.totalSkills },
    provisional: true, note: 'Это первичная оценка по отдельным навыкам. Уточняем её в самостоятельных заданиях и повторениях.' };
}

export function restoreAdaptiveResult(raw) {
  if (!raw || !validTime(raw.completedAt) || raw.completedAt < raw.startedAt) return null;
  const draft = sanitizeAdaptiveDraft({ ...raw, selected: null });
  return draft ? evaluateAdaptive(draft, raw.completedAt) : null;
}

export function skillForLesson(id) {
  return skills.find(item => item.lessonIds.includes(id)) ?? null;
}

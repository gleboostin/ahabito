// Different mathematical requests, not just different numbers. These recipes are
// opt-in: saved earlier courses continue to use exercise-variants.js unchanged.
const recipes = new Map();
const add = (ids, build) => ids.split(/\s+/).forEach(id => recipes.set(id, build));
const d = (shape, ...labels) => ({shape, labels});
const question = (format, prompt, value, explanation, diagram, unit = 'см') => ({
  format, label: /from|missing|complete|equation/.test(format) ? 'Обратная задача' : /scale|scaling/.test(format) ? 'Что изменится?' : /angle|complement|apex/.test(format) ? 'Найди угол' : /test-/.test(format) ? 'Проверь утверждение' : /ladder/.test(format) ? 'Задача из жизни' : 'Примени свойство', prompt: `${prompt}${unit ? ` Ответ запиши в ${unit}.` : ''}`, value, explanation,
  hint: 'Отметь известные величины на чертеже. Запиши связь между ними, затем вырази искомое.',
  steps: [explanation], unit, distractors: [], diagram,
});
const choose = (format, prompt, value, explanation, diagram) => ({...question(format, prompt, value, explanation, diagram, ''), choices:['Да', 'Нет']});
const indexOf = c => ((c.recipeIndex ?? c.index ?? 0) % 4 + 4) % 4;

add('geometry-7-triangle-angles', c => {
  const i=indexOf(c), a=c.int(25,65), b=c.int(25,65), shape='triangle';
  if(i===0) return question('missing-angle', `В треугольнике ABC угол A равен ${a}°, угол B — ${b}°. Найди угол C.`, 180-a-b, `∠C=180°−${a}°−${b}°=${180-a-b}°. Сумма трёх углов треугольника равна 180°.`, d(shape,`∠A = ${a}°; ∠B = ${b}°`,'∠C = ?'), 'градусах');
  if(i===1) return question('right-complement', `В треугольнике ABC угол C прямой, угол A равен ${a}°. Найди угол B.`,90-a,`Острые углы прямоугольного треугольника в сумме дают 90°. ∠B=90°−${a}°=${90-a}°.`,d('right-triangle',`∠C = 90°; ∠A = ${a}°`,'∠B = ?'),'градусах');
  if(i===2) return question('isosceles-apex',`В равнобедренном треугольнике ABC стороны AB и AC равны. Угол B равен ${a}°. Найди угол A.`,180-2*a,`Углы при основании BC равны: ∠C=∠B=${a}°. ∠A=180°−2·${a}°=${180-2*a}°.`,d(shape,'AB = AC',`∠B = ${a}°; ∠A = ?`),'градусах');
  return question('exterior-angle',`В треугольнике ABC внешний угол при C равен ${a+b}°. Внутренний угол A равен ${a}°. Найди внутренний угол B.`,b,`Внешний угол равен сумме двух внутренних, не смежных с ним: ${a+b}°=∠A+∠B. ∠B=${a+b}°−${a}°=${b}°.`,d('triangle-exterior',`Внешний при C: ${a+b}°`,`∠A = ${a}°; ∠B = ?`),'градусах');
});
add('geometry-7-isosceles',c=>{
  const i=indexOf(c),base=2*c.a,leg=c.a+c.b,angle=c.int(25,70);
  if(i===0)return question('equal-base-angles',`В равнобедренном треугольнике ABC стороны AB и AC равны, угол B равен ${angle}°. Найди угол C.`,angle,`Основание — BC. Углы при основании равны: ∠C=∠B=${angle}°.`,d('triangle','AB = AC',`∠B = ${angle}°; ∠C = ?`),'градусах');
  if(i===1)return question('bisector-base-half',`В равнобедренном треугольнике ABC AB=AC. Биссектриса AD проведена к основанию BC=${base} см. Найди DC.`,base/2,`Биссектриса к основанию равнобедренного треугольника является также медианой. Значит, DC=BC/2=${base}/2=${base/2} см.`,d('triangle-median','AB = AC; AD — биссектриса',`BC = ${base} см; DC = ?`));
  if(i===2)return question('leg-from-perimeter',`Периметр равнобедренного треугольника ABC равен ${base+2*leg} см, основание BC=${base} см. AB=AC. Найди AB.`,leg,`Сумма равных боковых сторон P−BC=${base+2*leg}−${base}=${2*leg}. AB=(P−BC)/2=${leg} см.`,d('triangle','AB = AC',`P = ${base+2*leg} см; BC = ${base} см`,'AB = ?'));
  return question('perimeter-from-equality',`В равнобедренном треугольнике ABC AB=AC=${leg} см, BC=${base} см. Найди периметр.`,base+2*leg,`P=AB+AC+BC=2·${leg}+${base}=${base+2*leg} см.`,d('triangle',`AB = AC = ${leg} см`,`BC = ${base} см; P = ?`));
});
add('geometry-8-parallelogram',c=>{
  const i=indexOf(c),a=c.a,b=c.b,angle=c.int(35,145);
  if(i===0)return question('opposite-side',`В параллелограмме ABCD AB=${a} см, BC=${b} см. Найди CD.`,a,`Противоположные стороны параллелограмма равны: CD=AB=${a} см.`,d('parallelogram',`AB = ${a} см; BC = ${b} см`,'CD = ?'));
  if(i===1)return question('adjacent-angle',`В параллелограмме ABCD угол A равен ${angle}°. Найди угол B.`,180-angle,`Соседние углы параллелограмма в сумме дают 180°: ∠B=180°−${angle}°=${180-angle}°.`,d('parallelogram',`∠A = ${angle}°; ∠B = ?`),'градусах');
  if(i===2)return question('side-from-perimeter',`Периметр параллелограмма ABCD равен ${2*(a+b)} см. AB=${a} см. Найди BC.`,b,`P=2(AB+BC). BC=P/2−AB=${a+b}−${a}=${b} см.`,d('parallelogram',`P = ${2*(a+b)} см; AB = ${a} см`,'BC = ?'));
  return question('half-diagonal',`В параллелограмме ABCD диагонали пересекаются в O. AC=${2*a} см, BD=${2*b} см. Найди AO.`,a,`Диагонали параллелограмма точкой пересечения делятся пополам: AO=AC/2=${2*a}/2=${a} см.`,d('parallelogram-diagonals',`AC = ${2*a} см; BD = ${2*b} см`,'AO = ?'));
});
add('geometry-8-parallelogram-tests',c=>{
 const i=indexOf(c),a=c.a,b=c.b;
 if(i===0)return question('complete-diagonal',`Диагонали выпуклого четырёхугольника ABCD пересекаются в O. AO=OC=${a} см, BO=${b} см. Какой должна быть длина OD, чтобы по делению диагоналей пополам доказать, что ABCD — параллелограмм?`,b,`Для признака нужны AO=OC и BO=OD. Первое равенство дано, поэтому OD=BO=${b} см.`,d('parallelogram-diagonals',`AO = OC = ${a} см; BO = ${b} см`,'OD = ?'));
 if(i===1)return question('complete-opposite-side',`В выпуклом четырёхугольнике ABCD AB параллельна CD и AB=${a+b} см. Какой должна быть длина CD, чтобы доказать параллелограмм по одной паре равных и параллельных сторон?`,a+b,`Одна пара противоположных сторон должна быть одновременно параллельной и равной. Параллельность дана, значит CD=AB=${a+b} см.`,d('parallel-pair',`AB ∥ CD; AB = ${a+b} см`,'CD = ?'));
 if(i===2){const same=c.int(0,1)===1,other=b+(same?0:1);return choose('test-diagonal-data',`Диагонали выпуклого четырёхугольника ABCD пересекаются в O. AO=OC=${a} см, BO=${b} см, OD=${other} см. Является ли ABCD параллелограммом?`,same?'Да':'Нет',same?'Обе диагонали делятся точкой пересечения пополам. Это признак параллелограмма.':`У параллелограмма обе диагонали делятся пополам. Здесь BO≠OD (${b}≠${other}), поэтому ABCD не параллелограмм.`,d(same?'parallelogram-diagonals':'quadrilateral-diagonals',`AO = OC = ${a} см`,`BO = ${b} см; OD = ${other} см`));}
 return question('diagonal-equation',`Диагонали выпуклого четырёхугольника ABCD пересекаются в O. AO=OC, BO=(2x+${a}) см, OD=${2*b+a} см. При каком x диагонали делятся пополам и ABCD является параллелограммом?`,b,`Нужно BO=OD: 2x+${a}=${2*b+a}. Тогда 2x=${2*b}, x=${b}. При этом обе пары половин диагоналей равны.`,d('parallelogram-diagonals','AO = OC',`BO = 2x + ${a}; OD = ${2*b+a}`,'x = ?'),'');
});
add('geometry-8-trapezoid',c=>{
 const i=indexOf(c),a=2*c.a,b=a+2*c.b,angle=c.int(40,140),leg=c.b+1;
 if(i===0)return question('trapezoid-adjacent-angle',`В трапеции ABCD основания AD и BC параллельны. Угол A равен ${angle}°. Найди угол B.`,180-angle,`AB — секущая параллельных оснований. ∠A+∠B=180°, поэтому ∠B=${180-angle}°.`,d('trapezoid',`AD ∥ BC; ∠A = ${angle}°`,'∠B = ?'),'градусах');
 if(i===1)return question('trapezoid-midline',`Основания трапеции равны ${a} см и ${b} см. Найди длину средней линии m.`,(a+b)/2,`Средняя линия равна полусумме оснований: m=(${a}+${b})/2=${(a+b)/2} см.`,d('trapezoid-midline',`a = ${a} см; b = ${b} см`,'m = ?'));
 if(i===2)return question('trapezoid-missing-base',`Средняя линия трапеции равна ${(a+b)/2} см, меньшее основание — ${a} см. Найди большее основание.`,b,`m=(a+b)/2, поэтому b=2m−a=2·${(a+b)/2}−${a}=${b} см.`,d('trapezoid-midline',`m = ${(a+b)/2} см; a = ${a} см`,'b = ?'));
 return question('trapezoid-leg-perimeter',`У равнобедренной трапеции основания ${a} см и ${b} см, периметр ${a+b+2*leg} см. Найди боковую сторону.`,leg,`Боковые стороны равны. Каждая равна (P−a−b)/2=(${a+b+2*leg}−${a}−${b})/2=${leg} см.`,d('trapezoid',`a = ${a} см; b = ${b} см`,`P = ${a+b+2*leg} см`,'Боковые стороны равны; l = ?'));
});
// Area recipes ask for different unknowns and explicitly name the corresponding height.
add('geometry-8-parallelogram-area geometry-8-triangle-area',c=>{
 const triangle=c.lesson.id.includes('triangle'),shape=triangle?'triangle-height':'parallelogram-height',name=triangle?'треугольника':'параллелограмма',i=indexOf(c),a=2*c.a,h=c.b,S=triangle?a*h/2:a*h,k=c.int(2,4),factor=triangle?2:1;
 if(i===0)return question('area-from-base-height',`Основание ${name} a=${a} см, высота к нему h=${h} см. Найди площадь.`,S,`S=${triangle?'ah/2':'ah'}=${a}·${h}${triangle?'/2':''}=${S} см².`,d(shape,`a = ${a} см; h = ${h} см`,'S = ?'),'см²');
 if(i===1)return question('height-from-area',`Площадь ${name} равна ${S} см², основание a=${a} см. Найди высоту h, проведённую к этому основанию.`,h,`Из S=${triangle?'ah/2':'ah'} выражаем h=${triangle?'2S/a':'S/a'}. h=${factor*S}/${a}=${h} см.`,d(shape,`S = ${S} см²; a = ${a} см`,'h = ?'));
 if(i===2)return question('base-from-area',`Площадь ${name} равна ${S} см². Высота h=${h} см проведена к основанию a. Найди a.`,a,`Из S=${triangle?'ah/2':'ah'} получаем a=${triangle?'2S/h':'S/h'}=${factor*S}/${h}=${a} см.`,d(shape,`S = ${S} см²; h = ${h} см`,'a = ?'));
 return question('area-scaling',`Площадь ${name} равна ${S} см². Его основание увеличили в ${k} раза, а соответствующую высоту оставили прежней. Чему равна новая площадь?`,S*k,`В формуле S=${triangle?'ah/2':'ah'} основание умножилось на ${k}, высота не изменилась. Поэтому S₂=${k}S₁=${S*k} см².`,d(shape,`S₁ = ${S} см²`,`a₂ = ${k}a₁; h₂ = h₁`,'S₂ = ?'),'см²');
});
add('geometry-8-trapezoid-area',c=>{
 const i=indexOf(c),a=2*c.a,b=a+2*c.b,h=c.x,m=(a+b)/2,S=m*h;
 if(i===0)return question('trapezoid-area',`Основания трапеции a=${a} см и b=${b} см, высота h=${h} см. Найди площадь.`,S,`S=(a+b)h/2=(${a}+${b})·${h}/2=${S} см².`,d('trapezoid-height',`a = ${a} см; b = ${b} см`,`h = ${h} см; S = ?`),'см²');
 if(i===1)return question('trapezoid-height-from-area',`Площадь трапеции ${S} см², основания ${a} см и ${b} см. Найди высоту.`,h,`h=2S/(a+b)=2·${S}/(${a}+${b})=${h} см.`,d('trapezoid-height',`a = ${a} см; b = ${b} см`,`S = ${S} см²; h = ?`));
 if(i===2)return question('trapezoid-base-from-area',`Площадь трапеции ${S} см², высота ${h} см, меньшее основание ${a} см. Найди большее основание.`,b,`a+b=2S/h=${2*S}/${h}=${a+b}. Поэтому b=${a+b}−${a}=${b} см.`,d('trapezoid-height',`S = ${S} см²; h = ${h} см`,`a = ${a} см; b = ?`));
 return question('trapezoid-area-midline',`Средняя линия трапеции m=${m} см, высота h=${h} см. Найди площадь.`,S,`m=(a+b)/2, значит S=mh=${m}·${h}=${S} см².`,d('trapezoid-midline-height',`m = ${m} см; h = ${h} см`,'S = ?'),'см²');
});
add('geometry-8-pythagoras',c=>{
 const i=indexOf(c),k=c.int(1,c.hard?9:5),a=3*k,b=4*k,hyp=5*k;
 if(i===0)return question('hypotenuse-from-legs',`В прямоугольном треугольнике ABC угол C прямой, AC=${a} см, BC=${b} см. Найди AB.`,hyp,`AB²=AC²+BC²=${a*a}+${b*b}=${hyp*hyp}; AB=${hyp} см.`,d('right-triangle',`AC = ${a} см; BC = ${b} см`,'∠C = 90°; AB = ?'));
 if(i===1)return question('leg-from-hypotenuse',`В прямоугольном треугольнике ABC угол C прямой, AB=${hyp} см, BC=${b} см. Найди AC.`,a,`AC²=AB²−BC²=${hyp*hyp}−${b*b}=${a*a}; AC=${a} см.`,d('right-triangle',`AB = ${hyp} см; BC = ${b} см`,'∠C = 90°; AC = ?'));
 if(i===2)return question('ladder-distance',`Лестница длиной ${hyp} м касается вертикальной стены на высоте ${b} м. Пол горизонтальный. На каком расстоянии от стены стоит нижний конец лестницы?`,a,`Стена и пол образуют прямой угол. Лестница — гипотенуза. Расстояние x=√(${hyp}²−${b}²)=√${a*a}=${a} м.`,d('right-triangle',`Лестница: ${hyp} м`,`Высота: ${b} м; расстояние = ?`),'м');
 return question('rectangle-diagonal',`Прямоугольник имеет стороны ${a} см и ${b} см. Найди длину его диагонали.`,hyp,`Диагональ делит прямоугольник на прямоугольные треугольники. d²=${a}²+${b}²=${hyp*hyp}, d=${hyp} см.`,d('rectangle-diagonal',`a = ${a} см; b = ${b} см`,'d = ?'));
});
add('geometry-9-triangle-sine-area',c=>{
 const i=indexOf(c),a=2*c.a,b=2*c.b,S=a*b/4;
 if(i===0)return question('sine-area-thirty',`Две стороны треугольника равны ${a} см и ${b} см, угол между ними 30°. Найди площадь.`,S,`S=ab·sin30°/2=${a}·${b}·(1/2)/2=${S} см².`,d('triangle',`a = ${a} см; b = ${b} см`,'Угол между a и b: 30°; S = ?'),'см²');
 if(i===1)return question('sine-area-missing-side',`Площадь треугольника ${S} см². Одна сторона a=${a} см, угол между ней и стороной b равен 30°. Найди b.`,b,`S=ab·sin30°/2=ab/4. b=4S/a=${4*S}/${a}=${b} см.`,d('triangle',`S = ${S} см²; a = ${a} см`,'Угол между a и b: 30°; b = ?'));
 if(i===2)return question('sine-from-area',`Площадь треугольника ${S} см². Две его стороны равны ${a} см и ${b} см. Найди синус угла между этими сторонами.`,0.5,`S=ab·sinγ/2, поэтому sinγ=2S/(ab)=2·${S}/(${a}·${b})=1/2. Сам угол может быть 30° или 150°, но его синус определён однозначно.`,d('triangle',`S = ${S} см²; a = ${a}; b = ${b} см`,'sin γ = ?'),'');
 return question('sine-area-scaling-side',`У треугольника площадь ${S} см². Одну из двух сторон, образующих данный угол, увеличили в 3 раза, вторую сторону и угол между ними сохранили. Найди новую площадь.`,3*S,`В S=ab·sinγ/2 изменился только множитель a: он утроился. Значит, S₂=3S₁=${3*S} см².`,d('triangle',`S₁ = ${S} см²; a₂ = 3a₁`,'b₂ = b₁; γ₂ = γ₁; S₂ = ?'),'см²');
});
add('geometry-10-cube',c=>{
 const i=indexOf(c),k=c.int(1,c.hard?8:4),a=3*k,b=4*k,h=12*k,D=13*k;
 if(i===0)return question('box-space-diagonal',`Рёбра прямоугольного параллелепипеда a=${a} см, b=${b} см, h=${h} см. Найди пространственную диагональ.`,D,`d²=a²+b²+h²=${a*a}+${b*b}+${h*h}=${D*D}; d=${D} см.`,d('box',`a = ${a}; b = ${b}; h = ${h} см`,'d = ?'));
 if(i===1)return question('box-missing-height',`Пространственная диагональ прямоугольного параллелепипеда ${D} см. Рёбра его основания ${a} см и ${b} см. Найди высоту.`,h,`h²=d²−a²−b²=${D*D}−${a*a}−${b*b}=${h*h}; h=${h} см.`,d('box',`d = ${D}; a = ${a}; b = ${b} см`,'h = ?'));
 if(i===2)return question('box-base-diagonal',`У прямоугольного параллелепипеда рёбра основания ${a} см и ${b} см, высота ${h} см. Найди диагональ основания.`,5*k,`В задаче нужна диагональ основания, поэтому высота не входит в формулу: dосн=√(${a}²+${b}²)=${5*k} см.`,d('box',`a = ${a}; b = ${b}; h = ${h} см`,'d основания = ?'));
 return question('cube-diagonal-square',`Ребро куба равно ${c.a} см. Найди квадрат длины его пространственной диагонали.`,3*c.a*c.a,`d²=a²+a²+a²=3a²=3·${c.a}²=${3*c.a*c.a} см². Требуется d², поэтому корень извлекать не нужно.`,d('box',`a = b = h = ${c.a} см`,'d² = ?'),'см²');
});
add('geometry-10-spatial-pythagoras',c=>{
 const i=indexOf(c),S=2*c.a*c.b,P=S/2,k=c.int(1,8);
 if(i===0)return question('projection-area',`Площадь плоского многоугольника ${S} см². Угол между его плоскостью и плоскостью ортогональной проекции равен 60°. Найди площадь проекции.`,P,`Sпроекции=S·cos60°=${S}·(1/2)=${P} см².`,d('projection',`S = ${S} см²; φ = 60°`,'S проекции = ?'),'см²');
 if(i===1)return question('source-area-from-projection',`Площадь ортогональной проекции плоского многоугольника ${P} см², угол между плоскостями 60°. Найди площадь самого многоугольника.`,S,`Sпроекции=S·cos60°, поэтому S=Sпроекции/(1/2)=2·${P}=${S} см².`,d('projection',`S проекции = ${P} см²; φ = 60°`,'S = ?'),'см²');
 if(i===2)return question('cosine-from-area-ratio',`Площадь плоского многоугольника ${S} см², площадь его ортогональной проекции ${P} см². Найди косинус угла между плоскостями.`,0.5,`Sпроекции=S·cosφ, поэтому cosφ=Sпроекции/S=${P}/${S}=1/2.`,d('projection',`S = ${S} см²; S проекции = ${P} см²`,'cos φ = ?'),'');
 return question('tetrahedron-face-areas',`В тетраэдре OABC рёбра OA, OB и OC попарно перпендикулярны. Площади граней OAB, OBC и OCA равны ${3*k}, ${4*k} и ${12*k} см². Найди площадь грани ABC.`,13*k,`По пространственной теореме Пифагора SABC²=SOAB²+SOBC²+SOCA²=${3*k}²+${4*k}²+${12*k}²=${(13*k)**2}. SABC=${13*k} см². Здесь складываются квадраты площадей, а не длин рёбер.`,d('right-tetrahedron',`SOAB = ${3*k}; SOBC = ${4*k} см²`,`SOCA = ${12*k} см²; SABC = ?`),'см²');
});
add('geometry-11-volume-box',c=>{
 const i=indexOf(c),a=c.a,b=c.b,h=c.x,V=a*b*h;
 if(i===0)return question('box-volume',`Рёбра прямоугольного параллелепипеда ${a} см, ${b} см и ${h} см. Найди объём.`,V,`V=abh=${a}·${b}·${h}=${V} см³.`,d('box',`a = ${a}; b = ${b}; h = ${h} см`,'V = ?'),'см³');
 if(i===1)return question('box-height-from-volume',`Объём прямоугольного параллелепипеда ${V} см³, рёбра основания ${a} см и ${b} см. Найди высоту.`,h,`h=V/(ab)=${V}/(${a}·${b})=${h} см.`,d('box',`V = ${V} см³; a = ${a}; b = ${b} см`,'h = ?'));
 if(i===2)return question('box-base-area-from-volume',`Объём прямоугольного параллелепипеда ${V} см³, высота ${h} см. Найди площадь основания.`,a*b,`V=Sосн·h, значит Sосн=V/h=${V}/${h}=${a*b} см².`,d('box',`V = ${V} см³; h = ${h} см`,'S основания = ?'),'см²');
 return question('box-scale-volume',`Объём прямоугольного параллелепипеда ${V} см³. Все три его измерения увеличили в 2 раза. Найди новый объём.`,8*V,`V=abh. Три множителя удвоились, поэтому объём увеличился в 2³=8 раз: V₂=8·${V}=${8*V} см³.`,d('box',`V₁ = ${V} см³`,'a₂ = 2a₁; b₂ = 2b₁; h₂ = 2h₁','V₂ = ?'),'см³');
});
add('geometry-11-prism-cylinder-volume geometry-11-pyramid-volume',c=>{
 const pyramid=c.lesson.id.includes('pyramid'),name=pyramid?'пирамиды':'прямой призмы',shape=pyramid?'pyramid':'prism',factor=pyramid?3:1,i=indexOf(c),S=factor*c.a*c.b,h=c.x,V=S*h/factor;
 if(i===0)return question('solid-volume',`Площадь основания ${name} ${S} см², высота ${h} см. Найди объём.`,V,`V=${pyramid?'Sосн·h/3':'Sосн·h'}=${S}·${h}${pyramid?'/3':''}=${V} см³.`,d(shape,`S основания = ${S} см²; h = ${h} см`,'V = ?'),'см³');
 if(i===1)return question('solid-height-from-volume',`Объём ${name} ${V} см³, площадь основания ${S} см². Найди высоту.`,h,`h=${pyramid?'3V/Sосн':'V/Sосн'}=${factor*V}/${S}=${h} см.`,d(shape,`V = ${V} см³; S основания = ${S} см²`,'h = ?'));
 if(i===2)return question('solid-base-from-volume',`Объём ${name} ${V} см³, высота ${h} см. Найди площадь основания.`,S,`Sосн=${pyramid?'3V/h':'V/h'}=${factor*V}/${h}=${S} см².`,d(shape,`V = ${V} см³; h = ${h} см`,'S основания = ?'),'см²');
 return question('solid-volume-height-scale',`Объём ${name} ${V} см³. Площадь основания сохраняется, а высоту увеличивают в 3 раза. Найди новый объём.`,3*V,`В формуле объёма высота входит множителем первой степени. V₂=3V₁=${3*V} см³.`,d(shape,`V₁ = ${V} см³`,'S₂ = S₁; h₂ = 3h₁; V₂ = ?'),'см³');
});

export function buildGeometryPractice(context) {
 if(context.lesson?.subject!=='geometry')return null;
 return recipes.get(context.lesson.id)?.(context)||null;
}
export const geometryPracticeLessonIds = Object.freeze([...recipes.keys()]);

// Original, question-specific spatial sketches. Only the condition is read:
// answer keys and generated solutions must never become drawing annotations.
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const line = (a,b,attrs='') => `<path d="M${a.join(' ')}L${b.join(' ')}" ${attrs}/>`;
const poly = (points,attrs='') => `<polygon points="${points.map(p=>p.join(',')).join(' ')}" ${attrs}/>`;
const text = (x,y,value,anchor='middle') => `<text x="${x}" y="${y}" text-anchor="${anchor}" stroke="none" fill="currentColor">${esc(value)}</text>`;
const dot = (p,name,dx=0,dy=-9) => `<circle cx="${p[0]}" cy="${p[1]}" r="3" fill="currentColor" stroke="none"/>${name?text(p[0]+dx,p[1]+dy,name):''}`;
const hidden = 'stroke-dasharray="5 5" opacity=".55"';
const wash = 'fill="currentColor" fill-opacity=".045"';
const heavy = 'stroke-width="3.5"';
const mid = (a,b) => a.map((v,i)=>(v+b[i])/2);
const arrow = (a,b,attrs='') => {const theta=Math.atan2(b[1]-a[1],b[0]-a[0]);return line(a,b,attrs)+line(b,[b[0]-9*Math.cos(theta-.45),b[1]-9*Math.sin(theta-.45)],attrs)+line(b,[b[0]-9*Math.cos(theta+.45),b[1]-9*Math.sin(theta+.45)],attrs);};
const NUM = '[−-]?\\d+(?:[.,]\\d+)?(?:√\\d+)?';
function value(prompt,names) {for(const name of names){const m=prompt.match(new RegExp(`(?:^|[\\s,;:])${name}\\s*=\\s*(${NUM})`));if(m)return m[1];}return '';}
function words(prompt,pattern) {return prompt.match(new RegExp(`(?:${pattern})[^\\d−-]{0,45}(${NUM})`,'i'))?.[1]||'';}
const dim = (name,v) => v ? `${name} = ${v}` : name;
const result = (svg,label) => ({svg,label});
const planarExtension = /geometry-11-(?:circle-angles|power-of-point|special-quadrilaterals|triangle-medians|triangle-bisectors|triangle-area-radii|euler-line|menelaus|ceva|ellipse|hyperbola|parabola)$/;

function cube(prompt,question) {
  const p={A:[88,200],B:[255,200],C:[320,145],D:[153,145],'A₁':[88,90],'B₁':[255,90],'C₁':[320,35],'D₁':[153,35]};
  const faces={ABCD:['A','B','C','D'],'A₁B₁C₁D₁':['A₁','B₁','C₁','D₁'],'ABB₁A₁':['A','B','B₁','A₁'],'BCC₁B₁':['B','C','C₁','B₁'],'DCC₁D₁':['D','C','C₁','D₁'],'ADD₁A₁':['A','D','D₁','A₁']};
  const facts=question.variant?.facts??{};
  const edgeNames=raw=>(raw?.match(/[ABCD]₁?/g)||[]);
  let svg='';
  const face=faces[facts.face]||edgeNames(facts.face);
  if(face?.length>=3&&face.every(n=>p[n]))svg+=poly(face.map(n=>p[n]),'fill="currentColor" fill-opacity=".13" stroke-width="3"');
  for(const [a,b] of [['A','B'],['B','C'],['C','C₁'],['C₁','B₁'],['B₁','A₁'],['A₁','A'],['A₁','D₁'],['D₁','C₁'],['B','B₁']])svg+=line(p[a],p[b]);
  for(const [a,b] of [['A','D'],['D','C'],['D','D₁']])svg+=line(p[a],p[b],hidden);
  for(const name of new Set([facts.first,facts.second,facts.edge].filter(Boolean))){const [a,b]=edgeNames(name);if(p[a]&&p[b])svg+=line(p[a],p[b],heavy);}
  // Extra diagonals are drawn only when the condition mentions them.
  const drawn=new Set();
  if(/диагонал/i.test(prompt)||/AC₁|B₁D|BD₁/.test(prompt)){
    let diagonal=/B₁D|DB₁/.test(prompt)?['B₁','D']:/BD₁/.test(prompt)?['B','D₁']:['A','C₁'];
    svg+=line(p[diagonal[0]],p[diagonal[1]],'stroke-dasharray="7 4" stroke-width="2.5"');drawn.add(diagonal.join(''));
    if(/\bO\b|центр|пересечени.*диагонал/i.test(prompt))svg+=dot(mid(p[diagonal[0]],p[diagonal[1]]),'O',-12,-5);
  }
  if(/сечени.*параллельн|пересечён плоскостью, параллельной/.test(prompt))svg+=poly([[88,145],[255,145],[320,90],[153,90]],'fill="currentColor" fill-opacity=".12" stroke-width="3"');
  for(const [name,point] of Object.entries(p))svg+=dot(point,name,name==='D'?-14:0,name.endsWith('₁')?-10:19);
  const sizes=prompt.match(/(?:[Рр]ёбра|[Рр]азмеры)[^\d]{0,50}(\d+)[,; ]+(\d+)(?:\s*[,и]\s*|\s+)(\d+)/);
  const edge=words(prompt,'[Рр]ебро (?:куба)?|куб[а-я]* с ребром|[Дд]лина ребра (?:куба)?');
  const ab=value(prompt,['AB'])||sizes?.[1]||edge,ad=value(prompt,['AD'])||sizes?.[2],aa=value(prompt,['AA₁'])||sizes?.[3];
  if(ab)svg+=text(170,233,dim(edge?'a':'AB',ab));
  if(ad)svg+=text(330,183,dim('AD',ad),'end');
  if(aa)svg+=text(42,149,aa);
  const diagonalLength=words(prompt,'[Дд]иагональ (?:прямоугольного )?параллелепипеда');
  if(diagonalLength)svg+=text(200,253,`Диагональ: ${diagonalLength}`);
  return result(svg,facts.face?'Прямая и грань из условия выделены на рисунке.':facts.first?'Указанные в условии рёбра выделены.':'Чертёж пространственной фигуры из условия.');
}

function tetrahedron(prompt) {
  const apex=/из O|при O|OA, OB, OC|OA, OB и OC/.test(prompt)?'O':/тетраэдр[ае]? ABCD|середины AB, AC и AD/.test(prompt)?'A':'S';
  const names=apex==='A'?['B','C','D']:['A','B','C'];
  const top=[190,35],base=[[80,205],[320,205],[225,115]];
  let svg=poly(base,wash)+line(top,base[0])+line(top,base[1])+line(top,base[2],hidden);
  for(let i=0;i<3;i++)svg+=dot(base[i],names[i],i===2?18:0,20);svg+=dot(top,apex);
  if(/середин|сечени/.test(prompt)){
    const cuts=base.map(p=>mid(top,p));svg+=poly(cuts,'fill="currentColor" fill-opacity=".12" stroke-width="3"');
    cuts.forEach((p,i)=>{svg+=dot(p,['M','N','K'][i],i===2?17:-10,-9);});
  }
  if(/M и N.*середины AC и BC/.test(prompt)){
    // This authored question names the tetrahedron ABCD; draw those exact edges.
    return namedTetrahedron(prompt);
  }
  const known=prompt.match(/(?:площад[ьи]|Площад[ьи])[^.?!]*?\b(\d+)/)?.[1];
  if(known&&/противоположной гран/.test(prompt)&&!/Площади граней при/.test(prompt))svg+=text(200,240,`Площадь основания: ${known}`);
  const areas=prompt.match(/Площади граней при O:\s*([\d, ]+)/)?.[1];if(areas)svg+=text(200,245,`Площади граней при O: ${areas.trim()}`);
  return result(svg,'Схема тетраэдра к условию задачи.');
}

function namedTetrahedron(prompt) {
  const p={A:[65,200],B:[320,200],C:[215,135],D:[190,35]};let svg='';
  for(const [a,b] of [['A','B'],['B','C'],['C','A'],['D','A'],['D','B'],['D','C']])svg+=line(p[a],p[b],b==='C'||a==='C'?hidden:'');
  for(const [name,point]of Object.entries(p))svg+=dot(point,name,0,name==='D'?-10:20);
  if(/M.*N.*середины AC и BC/.test(prompt)){p.M=mid(p.A,p.C);p.N=mid(p.B,p.C);svg+=arrow(p.M,p.N,heavy)+dot(p.M,'M',-12,-7)+dot(p.N,'N',15,-7);}
  if(/K.*середина BC/.test(prompt)){p.K=mid(p.B,p.C);svg+=dot(p.K,'K',17,1)+arrow(p.D,p.K,heavy);}
  if(/AB и CD/.test(prompt))svg+=line(p.A,p.B,heavy)+line(p.C,p.D,heavy);
  const ab=value(prompt,['AB']);if(ab)svg+=text(190,237,dim('AB',ab));
  return result(svg,'Вершины и отрезки названы как в условии.');
}

function pyramid(prompt,frustum=false) {
  const triangular=/треугольн/.test(prompt),n=/шестиугольн/.test(prompt)?6:/пятиугольн/.test(prompt)?5:triangular?3:4;
  const base=n>4?Array.from({length:n},(_,i)=>[200+115*Math.cos(2*Math.PI*i/n+.3),180+38*Math.sin(2*Math.PI*i/n+.3)]):triangular?[[75,200],[315,210],[225,130]]:[[75,200],[255,215],[325,155],[145,140]],top=[200,27],o=[200,177];
  let svg=poly(base,wash);
  if(frustum){const upper=base.map(p=>[200+(p[0]-200)*.48,62+(p[1]-177)*.48]);svg+=poly(upper,wash);base.forEach((p,i)=>svg+=line(p,upper[i],i===3?hidden:''));svg+=line([200,62],o,hidden);svg+=text(187,127,dim('h',value(prompt,['h'])||words(prompt,'высот[а-я]*')));svg+=text(280,125,dim('l',value(prompt,['l'])||words(prompt,'апофем[а-я]*')));}
  else {base.forEach((p,i)=>svg+=line(top,p,i===3?hidden:''));svg+=line(top,o,hidden)+dot(top,'S')+dot(o,'O',-13,18);svg+=text(182,110,dim('h',value(prompt,['h'])||words(prompt,'высот[а-я]*')));if(/апофем/.test(prompt)){const m=mid(base[0],base[1]);svg+=line(top,m,heavy)+dot(m,'M',0,19)+text(114,99,dim('l',words(prompt,'апофем[а-я]*')));}}
  base.forEach((p,i)=>svg+=dot(p,'ABCDEF'[i],i===3?-15:0,i===3?-3:20));
  const a=words(prompt,'сторон[а-я]* основания')||prompt.match(/квадрат\s+(\d+)×/)?.[1];
  const area=value(prompt,['S','S₁'])||words(prompt,'[Пп]лощадь основания');
  const perimeter=words(prompt,'периметр основания');
  if(a)svg+=text(205,253,`Сторона основания: ${a}`);else if(area)svg+=text(205,253,`S основания = ${area}`);else if(perimeter)svg+=text(205,253,`P основания = ${perimeter}`);
  if(/сечени|плоскость параллельно основанию/.test(prompt)&&!frustum)svg+=poly(base.map(p=>mid(top,p)),'fill="currentColor" fill-opacity=".12" stroke-width="3"');
  return result(svg,frustum?'Схема усечённой пирамиды.':'Схема пирамиды; h обозначает высоту. Основание показано условно.');
}

function prism(prompt) {
  let n=Number(prompt.match(/(?:Основание призмы — |основании )(\d+)-угольник/)?.[1])||(/треугольн/.test(prompt)?3:/пятиугольн/.test(prompt)?5:/шестиугольн/.test(prompt)?6:4);
  n=Math.max(3,Math.min(n,80));
  const oblique=/наклонной|ребро.*под углом|ребро.*образует/.test(prompt),shift=oblique?35:0;
  const base=Array.from({length:n},(_,i)=>[190+105*Math.cos(2*Math.PI*i/n+.3),196+32*Math.sin(2*Math.PI*i/n+.3)]);
  const top=base.map(([x,y])=>[x+shift,y-125]);let svg=poly(base,wash)+poly(top,wash);
  for(let i=0;i<n;i++)svg+=line(base[i],top[i],base[i][1]<196?hidden:'');
  const h=value(prompt,['h'])||words(prompt,'высот[а-я]*');svg+=line([325,66],[325,191],hidden)+text(350,135,dim('h',h));
  const side=words(prompt,'сторон[а-я]* основания'),area=words(prompt,'[Пп]лощадь основания|основание площадью'),perimeter=words(prompt,'периметр основания');
  if(side)svg+=text(190,249,`Сторона основания: ${side}`);else if(area)svg+=text(190,249,`S основания = ${area}`);else if(perimeter)svg+=text(190,249,`P основания = ${perimeter}`);
  return result(svg,/Основание призмы —/.test(prompt)?'Схема призмы с указанным числом сторон основания.':'Схема призмы к условию; основание показано условно.');
}

function revolved(prompt,kind) {
  const frustum=kind==='frustum',cylinder=kind==='cylinder';const rx=95,by=201,ty=cylinder?54:frustum?68:28;
  if(cylinder&&/сфер|шар/.test(prompt)){
    const fully=/вписан шар|касается оснований и боковой/.test(prompt),left=fully?120:145,right=fully?280:255,radius=fully?80:55;
    let svg=poly([[left,42],[right,42],[right,222],[left,222]],wash)+`<circle cx="200" cy="${fully?132:142}" r="${radius}"/>`+line([200,42],[200,222],hidden)+line([200,fully?132:142],[right,fully?132:142]);
    // In a fully inscribed case the axial section is a square, so both bases touch.
    if(fully)svg=poly([[120,52],[280,52],[280,212],[120,212]],wash)+`<circle cx="200" cy="132" r="80"/>`+line([200,52],[200,212],hidden)+line([200,132],[280,132]);
    const r=value(prompt,['R','r'])||words(prompt,'радиус[а-я]*'),h=value(prompt,['h']);
    svg+=text(235,124,dim('R',r))+text(310,140,dim('h',h));return result(svg,'Осевое сечение цилиндра и сферы из условия.');
  }
  let svg=`<path d="M105 ${by}A95 26 0 0 0 295 ${by}"/><path d="M105 ${by}A95 26 0 0 1 295 ${by}" ${hidden}/>`;
  if(cylinder)svg+=`<ellipse cx="200" cy="${ty}" rx="95" ry="26"/>`+line([105,ty],[105,by])+line([295,ty],[295,by]);
  else if(frustum)svg+=`<ellipse cx="200" cy="${ty}" rx="45" ry="15"/>`+line([155,ty],[105,by])+line([245,ty],[295,by]);
  else svg+=line([200,ty],[105,by])+line([200,ty],[295,by])+dot([200,ty],'S');
  svg+=line([200,ty],[200,by],hidden)+line([200,by],[295,by])+dot([200,by],'O',-13,17);
  const r=value(prompt,['r'])||(!frustum?words(prompt,'[Рр]адиус (?:основания )?(?:конуса|цилиндра)?|[Рр]адиусом'):''),h=value(prompt,['h'])||words(prompt,'высот[а-я]*'),l=value(prompt,['l'])||words(prompt,'образующ[а-я]*');
  svg+=text(181,134,dim('h',h),'end')+text(250,193,dim(frustum?'R':'r',frustum?value(prompt,['R']):r));
  if(!cylinder)svg+=text(290,123,dim('l',l));
  if(frustum){const radii=prompt.match(/[Рр]адиусы[^\d]{0,30}(\d+) и (\d+)/);svg+=line([200,ty],[245,ty])+text(225,ty-9,dim('r',value(prompt,['r'])||radii?.[1]));if(radii)svg+=text(195,249,`Радиусы оснований: ${radii[1]} и ${radii[2]}`);}
  if(/осев[а-я]* сечени/.test(prompt))svg+=poly(cylinder?[[105,ty],[295,ty],[295,by],[105,by]]:frustum?[[155,ty],[245,ty],[295,by],[105,by]]:[[200,ty],[295,by],[105,by]],'fill="currentColor" fill-opacity=".09" stroke-width="2.5"');
  if(/сечени.*параллельно основанию|пересечён посередине/.test(prompt)&&!cylinder&&!frustum)svg+=`<ellipse cx="200" cy="114" rx="47" ry="13" fill="currentColor" fill-opacity=".09"/>`;
  if(!cylinder&&!frustum&&/вписанной сферы|сферы.*касающейся|Сфера.*касающейся/.test(prompt)){const h=by-ty,r=95*h/(Math.hypot(95,h)+95);svg+=`<circle cx="200" cy="${by-r}" r="${r}"/>`;}
  if(/вписан шар|вписанной сферы|Сфера касается оснований/.test(prompt)&&cylinder)svg+=`<ellipse cx="200" cy="127" rx="73" ry="73"/>`;
  const diameter=words(prompt,'диаметр[а-я]*');if(diameter&&!r)svg+=text(200,249,`Диаметр основания: ${diameter}`);
  return result(svg,cylinder?'Цилиндр: показаны основание и высота.':frustum?'Усечённый конус: основания, высота и образующая.':'Конус: основание, высота и образующая.');
}

function sphere(prompt,question) {
  const facts=question.variant?.facts||{};const O=[180,133],R=85;
  let svg=`<circle cx="180" cy="133" r="85" ${wash}/><path d="M95 133A85 24 0 0 0 265 133"/><path d="M95 133A85 24 0 0 1 265 133" ${hidden}/>`+dot(O,'O',-11,18);
  const radius=value(prompt,['R','r'])||words(prompt,'[Рр]адиус[а-я]* (?:сфер[а-я]*|шара)?');
  const distance=value(prompt,['d'])||words(prompt,'расстоянии|на расстоянии|расстояние от центра до прямой');
  if(/касательн/.test(prompt)&&/AO|AT|точк[аи] A|Точка A/.test(prompt)){
    const T=[211,54],A=[366,113];svg+=line(O,T)+line(T,A,heavy)+line(O,A,hidden)+dot(T,'T',0,-11)+dot(A,'A',10,5)+text(191,85,dim('R',radius),'end')+text(280,151,dim('AO',value(prompt,['AO'])||words(prompt,'удалена от центра O на')));return result(svg,'Радиус, внешняя точка и касательная из условия.');
  }
  const plane=/плоскост|сечени|сегмент|слой|полушар/.test(prompt),lineCase=/прям[а-я]*.*(?:удал|расстояни)|расстояние от центра до прямой/.test(prompt);
  if(plane||lineCase){
    const rn=Number(radius),dn=Number(distance),outside=rn>0&&dn>rn,tangent=rn>0&&dn===rn||/касания плоскости/.test(prompt);
    const y=outside?32:tangent?48:/полушар/.test(prompt)?133:93;
    if(plane)svg+=poly([[65,y+18],[281,y+18],[313,y-15],[97,y-15]],'fill="currentColor" fill-opacity=".06"');
    else svg+=line([55,y],[318,y],heavy);
    if(!outside&&!tangent&&plane)svg+=`<ellipse cx="180" cy="${y}" rx="${Math.sqrt(R*R-(133-y)**2).toFixed(2)}" ry="18" stroke-width="3"/>`;
    svg+=line(O,[180,y],hidden)+dot([180,y],'H',-14,-6)+(y!==133?text(144,(y+133)/2+7,dim('d',distance),'end'):'');
    if(/сегмент|слой/.test(prompt)){svg+=line([291,48],[291,y])+text(310,(48+y)/2+5,dim('h',value(prompt,['h'])||words(prompt,'высот[а-я]*')));}
  }
  svg+=line(O,[240,73])+text(227,100,dim('R',radius),'start');
  if(facts.distance!==undefined&&facts.radius!==undefined){const m=[180+Math.min(148,85*Number(facts.distance)/Number(facts.radius)),133];svg+=dot(m,'M',0,-12)+line(O,m,heavy);}
  else if(/Точка M.*от.*центра/.test(prompt)){const r=Number(words(prompt,'шара радиуса')),d=Number(words(prompt,'центра на расстоянии'));if(r>0&&Number.isFinite(d)){const m=[180+Math.min(148,85*d/r),133];svg+=line(O,m,heavy)+dot(m,'M',0,-12);}}
  const diameter=words(prompt,'[Дд]иаметр шара');if(diameter)svg+=text(180,246,`Диаметр: ${diameter}`);
  if(/цент[рм].*\(/.test(prompt)){const coords=prompt.match(/(?:[Цц]ентр[^()]*)(\([^()]+\))/)?.[1];if(coords)svg+=text(200,246,`Центр ${coords}`);}
  return result(svg,plane?'Сфера и плоскость сечения из условия.':lineCase?'Сфера и прямая из условия.':'Схема сферы с центром O.');
}

function projection(prompt) {
  if(/площадь|Площадь|площад[ьи].*проекци/.test(prompt)){
    const lower=[[100,195],[275,210],[315,165],[140,150]],upper=lower.map(([x,y],i)=>[x,y-(/параллельную/.test(prompt)?75:[50,130,130,50][i])]);let svg=poly([[50,180],[130,130],[350,172],[270,232]],wash)+poly(lower,'fill="currentColor" fill-opacity=".09"')+poly(upper,'fill="currentColor" fill-opacity=".07"');
    upper.forEach((p,i)=>svg+=line(p,lower[i],hidden));const area=words(prompt,'[Пп]лощадь многоугольника|проекции равна'),angle=prompt.match(/(\d+)°/)?.[1];
    if(area)svg+=text(200,/проекции равна/.test(prompt)?214:98,`S = ${area}`);if(angle)svg+=text(335,118,`${angle}°`);
    return result(svg,'Многоугольник и его ортогональная проекция на плоскость.');
  }
  const b=/\bB\b|AB\s*[=д]|HB\s*=/.test(prompt)&&!/\bM\b|AM|HM/.test(prompt)?'B':'M';
  const A=[145,35],H=[145,172],B=[300,194];
  let svg=poly([[55,208],[144,132],[355,162],[265,238]],wash)+text(82,199,'α')+line(A,H)+line(H,B)+line(A,B,heavy)+dot(A,'A')+dot(H,'H',-14,17)+dot(B,b,15,9)+`<path d="M145 157L159 159L159 174"/>`;
  const av=value(prompt,['AH'])||words(prompt,'[Пп]ерпендикуляр к плоскости равен|высота точки над плоскостью'),hv=value(prompt,['H'+b])||words(prompt,'проекци[а-я]* наклонной'),bv=value(prompt,['A'+b])||words(prompt,'[Нн]аклонная длины');
  if(av)svg+=text(131,109,av,'end');if(hv)svg+=text(220,211,hv);if(bv)svg+=text(243,103,bv);
  if(/Прямая b|прямая b|b проходит|b лежит/.test(prompt)){svg+=line([266,229],[341,154],heavy)+text(353,152,'b');}
  if(/с плоскостью угол|составляет с плоскостью|плоскостью угол|образует с плоскостью/.test(prompt)){const degrees=prompt.match(/(?:угол\s*|плоскостью\s*)(\d+)°/)?.[1];svg+=`<path d="M274 190Q274 178 282 175"/>`;if(degrees)svg+=text(266,169,`${degrees}°`);}
  if(/с перпендикуляром.*\d+°|с нормалью.*\d+°/.test(prompt)){const degrees=prompt.match(/(\d+)°/)?.[1];svg+=`<path d="M145 65Q158 66 165 56"/>`+text(172,79,`${degrees}°`);}
  return result(svg,'Наклонная и её проекция на плоскость α.');
}

function plane(prompt,kind='general') {
  const patch=[[55,180],[140,116],[350,150],[265,215]];let svg=poly(patch,wash)+text(83,176,'α');
  if(/параллельн.*плоскост|плоскости α и β|между.*плоскост/.test(prompt)||kind==='parallel'){
    svg+=poly(patch.map(([x,y])=>[x,y-90]),wash)+text(83,86,'β');
    if(/AB|CD/.test(prompt)){const pts={A:[144,151],B:[144,61],C:[280,177],D:[280,87]};svg+=line(pts.A,pts.B,heavy)+line(pts.C,pts.D,heavy);for(const [n,p]of Object.entries(pts))svg+=dot(p,n,-13,5);const ab=prompt.match(/AB\s*=\s*(\([^)]*\)|\d+)/)?.[1],cd=value(prompt,['CD']);if(ab)svg+=text(162,110,ab,'start');if(cd)svg+=text(296,137,cd,'start');}
    else svg+=line([162,145],[162,55],hidden)+line([275,180],[275,90],hidden);
    return result(svg,'Плоскости и отрезки, указанные в условии.');
  }
  if(/середины AC и BC|MN соединяет середины|средняя линия/.test(prompt)){
    const A=[125,176],B=[305,192],C=[210,35],M=mid(A,C),N=mid(B,C);svg+=line(A,B)+line(A,C)+line(B,C)+line(M,N,heavy);for(const [n,p]of Object.entries({A,B,C,M,N}))svg+=dot(p,n,n==='M'?-15:n==='N'?15:0,n==='C'?-10:20);const ab=value(prompt,['AB']);if(ab)svg+=text(218,232,dim('AB',ab));return result(svg,'Треугольник ABC и отрезок MN из условия.');
  }
  if(/пересекаются|пересечени|общую точку|двугранн/.test(prompt)&&/плоскост|двугранн/.test(prompt)){
    svg+=poly([[130,35],[300,63],[300,195],[130,168]],wash)+line([130,168],[300,195],heavy)+text(147,66,'β');
    return result(svg,'Схема расположения плоскостей; обозначения из условия.');
  }
  if(/перпендикуляр|⟂/.test(prompt)){
    svg+=line([196,166],[196,33],heavy)+dot([196,166],/AO/.test(prompt)?'O':'H',-14,18)+text(207,38,/AO/.test(prompt)?'A':'a');
    svg+=line([104,152],[310,183])+text(323,190,'b')+line([135,214],[264,107])+text(271,107,'c');
    return result(svg,'Плоскость и прямые из условия.');
  }
  if(/отмечены (\d+) точ/.test(prompt)){
    const n=Number(prompt.match(/отмечены (\d+) точ/)?.[1]);for(let i=0;i<n;i++){const angle=2*Math.PI*i/n;svg+=dot([203+99*Math.cos(angle),166+30*Math.sin(angle)],'');}
    svg+=text(200,246,`${n} точек в плоскости α`);return result(svg,'Точки показаны условно; каждая пара задаёт прямую.');
  }
  if(/Через одну точку O.*прям/.test(prompt)){
    const n=Number(prompt.match(/проходят (\d+)/)?.[1])||3;svg='';for(let i=0;i<Math.min(n,30);i++){const a=Math.PI*i/n;svg+=line([200-95*Math.cos(a),130-70*Math.sin(a)],[200+95*Math.cos(a),130+70*Math.sin(a)]);}svg+=dot([200,130],'O',-13,-12);return result(svg,'Прямые через O; их пространственное расположение показано условно.');
  }
  if(/параллельн|∥/.test(prompt)){svg+=line([100,165],[292,195])+line([130,140],[322,170])+text(95,156,'a')+text(322,159,'b');if(/a ∥ c|b ∥ c/.test(prompt))svg+=line([143,123],[335,153])+text(343,151,'c');else if(/точк.*M|Через M/.test(prompt))svg+=dot([237,143],'M',0,-10);return result(svg,'Схема прямых из условия.');}
  if(/не лежит в α|вне.*плоскост/.test(prompt)){svg+=line([130,175],[280,194])+dot([130,175],'A',0,20)+dot([280,194],'B',0,20)+dot([195,53],'C');}
  else if(/прям.*точк|точк.*прям/.test(prompt)){svg+=line([108,168],[300,196])+dot([140,173],'A',0,21)+dot([270,192],'B',0,21)+dot([220,142],/M/.test(prompt)?'M':'C');}
  else svg+=dot([132,171],'A',0,20)+dot([281,189],'B',0,20)+dot([222,142],'C');
  return result(svg,'Пространственная схема объектов из условия.');
}

function coordinate(prompt) {
  const O=[190,156];let svg=arrow(O,[344,190])+arrow(O,[70,230])+arrow(O,[190,27])+dot(O,'O',-12,-9)+text(356,195,'x')+text(59,243,'y')+text(204,28,'z');
  const tuples=[...prompt.matchAll(/(?:([A-Zabuv])\s*=?\s*)?\(\s*([−-]?\d+(?:[.,]\d+)?)\s*;\s*([−-]?\d+(?:[.,]\d+)?)\s*(?:;\s*([−-]?\d+(?:[.,]\d+)?)\s*)?\)/g)].slice(0,3);
  const all=tuples.map(m=>({name:m[1]||'',v:[m[2],m[3],m[4]||0].map(s=>Number(String(s).replace('−','-').replace(',','.')))}));
  const scale=all.length?Math.min(75/Math.max(1,...all.map(t=>Math.abs((.22*t.v[0]+.44*t.v[1]-t.v[2])*.85))),115/Math.max(1,...all.map(t=>Math.abs(t.v[0]-.72*t.v[1])))):1;
  const project=v=>[190+(v[0]-.72*v[1])*scale,156+(.22*v[0]+.44*v[1]-v[2])*.85*scale];
  for(let i=0;i<all.length;i++){const t=all[i],p=project(t.v),name=t.name||(['a','b','c'][i]);if(/[a-z]/.test(name)||/вектор/.test(prompt)&&!/[AB]\(/.test(prompt))svg+=arrow(O,p,heavy);else svg+=line(project([t.v[0],t.v[1],0]),p,hidden);svg+=dot(p,name,10,-8);}
  if(all.length===2&&/[AB]\(/.test(prompt))svg+=line(project(all[0].v),project(all[1].v),heavy);
  if(/Oxy|Oxz|Oyz|плоскост/.test(prompt))svg=poly([[111,163],[196,111],[328,142],[243,194]],wash)+svg;
  return result(svg,'Координатная схема; пространственные оси показаны в проекции.');
}

function vectors(prompt) {
  if(/некомпланар/.test(prompt)){
    const p=[165,170];let svg=poly([[60,196],[159,109],[337,145],[237,233]],wash);
    svg+=arrow(p,[310,199],heavy)+arrow(p,[79,222],heavy)+arrow(p,[165,35],heavy)+text(327,206,'a')+text(67,239,'b')+text(181,34,/a, b, d/.test(prompt)?'d':'c');
    return result(svg,'Три исходных пространственных направления. Искомый вектор не построен.');
  }
  if(/параллелограмм/.test(prompt)){const A=[75,198],B=[270,198],C=[323,65],D=[128,65];let svg=poly([A,B,C,D],wash)+arrow(A,B,heavy)+arrow(A,D,heavy);for(const[n,p]of Object.entries({A,B,C,D}))svg+=dot(p,n,0,n==='A'||n==='B'?21:-10);return result(svg,'Векторы на параллелограмме ABCD.');}
  const opposite=/противоположн|−\d+a|b = −/.test(prompt),same=/сонаправлен|равны|коллинеар/.test(prompt);
  let svg=arrow([90,95],[300,95],heavy)+arrow(opposite?[300,178]:[90,178],opposite?[90,178]:same?[300,178]:[245,143],heavy);
  if(/AB|CD/.test(prompt)){svg+=dot([90,95],'A',0,-12)+dot([300,95],'B',0,-12)+dot([90,178],'C',0,24)+dot([300,178],'D',0,24);const ab=value(prompt,['AB']);if(ab)svg+=text(195,80,ab);}else svg+=text(195,78,'a')+text(200,205,/−\d+a/.test(prompt)?prompt.match(/−\d+a/)?.[0]:'b');
  const lengths=[...prompt.matchAll(/\|([ab])\|\s*=\s*(\d+)/g)];for(const m of lengths)svg+=text(m[1]==='a'?195:200,m[1]==='a'?121:244,`|${m[1]}| = ${m[2]}`);
  return result(svg,'Направления и обозначения векторов из условия.');
}

function angle(prompt,dihedral=false) {
  const degrees=prompt.match(/(?:∠AOB\s*=\s*|образуют угол |угол равен |угол )(\d+)°/)?.[1],theta=(Number(degrees)||140)*Math.PI/180;
  const O=[195,177],A=[195+115*Math.cos(theta),177-115*Math.sin(theta)],B=[328,177];let svg='';
  if(dihedral){svg+=poly([[55,182],[330,217],[350,155],[78,120]],wash)+poly([[55,182],[330,217],[330,65],[55,30]],wash)+line([55,182],[330,217],heavy);}
  svg+=line(O,A,heavy)+line(O,B,heavy)+dot(O,'O',0,24)+dot(A,'A',-8,-9)+dot(B,'B',10,6)+`<path d="M222 177A27 27 0 0 0 ${195+27*Math.cos(theta)} ${177-27*Math.sin(theta)}"/>`;
  if(degrees)svg+=text(211,139,`${degrees}°`);
  if(!dihedral)svg+=line([70,177],[O[0],O[1]])+line(O,[292,255]);
  if(/OB ∥ CD/.test(prompt))svg+=line([85,48],[332,48])+dot([110,48],'C',0,-10)+dot([310,48],'D',0,-10);
  return result(svg,dihedral?'Грани двугранного угла и лучи OA, OB.':'Лучи и угол из условия задачи.');
}

function conicSurface(prompt) {
  const cylinder=/цилиндр/.test(prompt);
  if(cylinder&&/параллельна оси/.test(prompt)){
    const radius=words(prompt,'радиус'),distance=words(prompt,'удалена от неё на'),r=Number(radius),d=Number(distance),offset=r>0?Math.min(144,80*d/r):80;
    let svg=`<circle cx="160" cy="130" r="80" ${wash}/>`+dot([160,130],'O',-12,19)+line([160,130],[160,50])+text(147,87,dim('r',radius),'end');
    svg+=line([160+offset,31],[160+offset,225],heavy)+text(173+offset,39,'α')+line([160,130],[160+offset,130],hidden)+text(160+offset/2,151,dim('d',distance));
    return result(svg,'Вид вдоль оси цилиндра: плоскость α изображена прямой.');
  }
  let svg='';
  const theta=prompt.match(/θ\s*=\s*(\d+)°/)?.[1]||prompt.match(/с осью (\d+)°/)?.[1],phi=prompt.match(/φ\s*=\s*(\d+)°/)?.[1]||prompt.match(/плоскость — (\d+)°/)?.[1];
  if(cylinder)svg=`<ellipse cx="195" cy="45" rx="75" ry="22"/><path d="M120 45V220M270 45V220M120 220A75 22 0 0 0 270 220"/>`;
  else {const t=(Number(theta)||40)*Math.PI/180,h=Math.min(90,125/Math.tan(t)),w=h*Math.tan(t);svg=line([195-w,130-h],[195+w,130+h])+line([195+w,130-h],[195-w,130+h])+`<ellipse cx="195" cy="${130-h}" rx="${w}" ry="15"/><path d="M${195-w} ${130+h}A${w} 15 0 0 0 ${195+w} ${130+h}"/>`;}
  svg+=line([195,17],[195,233],hidden)+text(210,230,'ось');
  const angle=(Number(phi)||55)*Math.PI/180,v=[Math.sin(angle)*125,Math.cos(angle)*105],c=[/проходит через ось/.test(prompt)?195:222,130];
  svg+=poly([[c[0]-v[0],c[1]-v[1]],[c[0]+v[0],c[1]+v[1]],[c[0]+v[0]-20,c[1]+v[1]-12],[c[0]-v[0]-20,c[1]-v[1]-12]],'fill="currentColor" fill-opacity=".10" stroke-width="2.5"');
  svg+=text(77,151,'α');if(theta||phi)svg+=text(195,252,`${theta?`θ = ${theta}°`:''}${theta&&phi?' · ':''}${phi?`φ = ${phi}°`:''}`);
  return result(svg,'Поверхность и секущая плоскость; линия сечения не построена.');
}

function regularSolid(prompt) {
  const phi=(1+Math.sqrt(5))/2;let vertices=[];
  if(/додекаэдр/.test(prompt)){
    for(const x of [-1,1])for(const y of [-1,1])for(const z of [-1,1])vertices.push([x,y,z]);
    for(const a of [-1,1])for(const b of [-1,1])vertices.push([0,a/phi,b*phi],[a/phi,b*phi,0],[a*phi,0,b/phi]);
  }else if(/икосаэдр/.test(prompt)){for(const a of [-1,1])for(const b of [-1,1])vertices.push([0,a,b*phi],[a,b*phi,0],[a*phi,0,b]);}
  else if(/октаэдр/.test(prompt))vertices=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  else {const n=/шестиугольник/.test(prompt)?6:5,points=Array.from({length:n},(_,i)=>[200+85*Math.cos(2*Math.PI*i/n-Math.PI/2),132+85*Math.sin(2*Math.PI*i/n-Math.PI/2)]);return result(poly(points,wash),'Пример многоугольной грани; вид многогранника нужно определить.');}
  const rotated=vertices.map(([x,y,z])=>{const a=.38,b=.32,X=x*Math.cos(a)-z*Math.sin(a),Z=x*Math.sin(a)+z*Math.cos(a);return[X,y*Math.cos(b)-Z*Math.sin(b),y*Math.sin(b)+Z*Math.cos(b)];});
  const max=Math.max(...rotated.flatMap(p=>p.slice(0,2).map(Math.abs))),points=rotated.map(([x,y])=>[200+100*x/max,130-100*y/max]);
  let min=Infinity;for(let i=0;i<vertices.length;i++)for(let j=i+1;j<vertices.length;j++){const d=vertices[i].reduce((s,v,k)=>s+(v-vertices[j][k])**2,0);if(d>1e-8)min=Math.min(min,d);}
  let svg='';for(let i=0;i<vertices.length;i++)for(let j=i+1;j<vertices.length;j++){const d=vertices[i].reduce((s,v,k)=>s+(v-vertices[j][k])**2,0);if(Math.abs(d-min)<1e-6)svg+=line(points[i],points[j],rotated[i][2]+rotated[j][2]<0?hidden:'');}
  const length=words(prompt,'Длина ребра');if(length)svg+=text(200,254,`Длина ребра: ${length}`);
  return result(svg,'Правильный многогранник из условия; скрытые рёбра показаны пунктиром.');
}

function polyhedralAngle(prompt) {
  const O=[200,195],points=[[60,157],[200,35],[340,160]];let svg=points.map(p=>line(O,p,heavy)).join('')+dot(O,'O',0,22);
  points.forEach((p,i)=>svg+=dot(p,'ABC'[i],i===0?-10:i===2?10:0,-9));
  const angles=[...prompt.matchAll(/(\d+)°/g)].map(m=>m[1]).slice(0,3);angles.forEach((a,i)=>svg+=text([144,253,198][i],[133,133,180][i],`${a}°`));
  return result(svg,'Рёбра и заданные плоские углы; существование такой фигуры нужно проверить.');
}

function symmetry(prompt) {
  if(/плоскост/.test(prompt))return result(poly([[175,45],[225,85],[225,220],[175,180]],wash)+line([72,132],[328,132],hidden)+dot([72,132],'A')+dot([328,132],'A′')+dot([200,132],'H',0,23)+text(130,123,words(prompt,'удалена.*на')||'d'),'Точка и её отражение относительно плоскости.');
  const length=value(prompt,['OA','AB']);
  return result(line([75,130],[325,130])+dot([75,130],'A')+dot([200,130],'O',0,24)+dot([325,130],'A′')+text(138,119,length||'a'),'Точки A и A′ относительно центра O; длины показаны по условию.');
}

function similarBodies(prompt) {
  const box=(x,y,s)=>{const p=[[x,y],[x+s,y],[x+s,y-s],[x,y-s]],offset=[s*.35,-s*.25];return poly(p,wash)+poly([p[3],p[2],[p[2][0]+offset[0],p[2][1]+offset[1]],[p[3][0]+offset[0],p[3][1]+offset[1]]],wash)+line(p[1],[p[1][0]+offset[0],p[1][1]+offset[1]])+line([p[1][0]+offset[0],p[1][1]+offset[1]],[p[2][0]+offset[0],p[2][1]+offset[1]]);};
  const k=value(prompt,['k'])||words(prompt,'Коэффициент подобия.*равен');let svg=box(53,190,70)+box(225,190,100)+arrow([151,130],[211,130])+text(91,228,'Первое тело')+text(286,228,'Второе тело');if(k)svg+=text(181,114,dim('k',k));
  return result(svg,'Условные подобные тела; их размеры на схеме не задают ответ.');
}

export function spaceQuestionDrawing(lesson,question,prompt=question?.prompt??'') {
  if(lesson?.subject!=='geometry'||Number(lesson.grade)<10||planarExtension.test(lesson.id??''))return null;
  const id=lesson.id??'';prompt=String(prompt);question??={};
  if(/similarity-space/.test(id)&&!/сфер|координат|\(/.test(prompt))return similarBodies(prompt);
  if(/трёхгранн|многогранн[а-я]* угол|плоских углов/.test(prompt)||/polyhedral-angles/.test(id))return polyhedralAngle(prompt);
  if(/октаэдр|икосаэдр|додекаэдр/.test(prompt))return regularSolid(prompt);
  if(/коническ.*поверхност|двойного конуса|цилиндрическ.*поверхност.*сечени/.test(prompt)||/conic-sections/.test(id))return conicSurface(prompt);
  if(/ABCDA₁B₁C₁D₁|параллелепипед|куб[аеу]?\b/i.test(prompt)||/куба|кубе|куб с/.test(prompt))return cube(prompt,question);
  if(/space-symmetry/.test(id)&&!/\([^()]*;|Oz|Oxy|Oxz|Oyz/.test(prompt))return symmetry(prompt);
  if(/тетраэдр[ае]? ABCD/.test(prompt)&&!/середины AB, AC и AD/.test(prompt))return namedTetrahedron(prompt);
  if(/тетраэдр|три.*ребра.*попарно перпендикуляр|OA, OB, OC/.test(prompt))return tetrahedron(prompt);
  if(/усечённ.*пирамид/.test(prompt))return pyramid(prompt,true);
  if(/пирамид/.test(prompt))return pyramid(prompt);
  if(/усечённ.*конус|\bR\s*=.*\br\s*=/.test(prompt)||/frustum-surface/.test(id))return revolved(prompt,'frustum');
  if(/конус|коническ/.test(prompt)||/cone-surface|cone-volume/.test(id))return revolved(prompt,'cone');
  if(/цилиндр/.test(prompt)||/cylinder/.test(id)&&!/призм/.test(prompt))return revolved(prompt,'cylinder');
  if(/шар|сфер/.test(prompt)||/sphere|ball/.test(id))return sphere(prompt,question);
  if(/призм/.test(prompt))return prism(prompt);
  if(/наклонн|AH|проекци.*плоскост|плоскост.*проекци|[Пп]лощадь.*проекци|Высота точки над/.test(prompt)||/distance-projection|three-perpendiculars|line-plane-angle/.test(id))return projection(prompt);
  if(/двугранн/.test(prompt)||/dihedral-angle/.test(id))return angle(prompt,true);
  if(/∠AOB|угол между.*прям|пересекающиеся прямые образуют/.test(prompt)||/line-angles/.test(id))return angle(prompt);
  if(/\([−\d][^()]*;[^()]*\)|[xyz]\s*[=+−-]|координат|Oxy|Oyz|Oxz|Oz/.test(prompt)||/coordinates|midpoint|dot-product|plane-equation|space-symmetry|vector-basis/.test(id))return coordinate(prompt);
  if(/вектор|→|компланар|сонаправлен|коллинеар/.test(prompt)||/vector/.test(id))return vectors(prompt);
  if(/frustum/.test(id))return pyramid(prompt,true);
  if(/pyramid/.test(id))return pyramid(prompt);
  if(/regular-solids/.test(id))return regularSolid(prompt);
  if(/prism|polyhedra|euler/.test(id))return prism(prompt);
  if(/cube|box/.test(id))return cube(prompt,question);
  return plane(prompt,/parallel-planes/.test(id)?'parallel':'general');
}

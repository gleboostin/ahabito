// The metadata contains only visible givens and unknown markers. Answer keys and
// worked solutions are deliberately absent from this renderer's contract.
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const text=(x,y,value,size=14)=>`<text x="${x}" y="${y}" fill="currentColor" stroke="none" text-anchor="middle" font-size="${size}">${esc(value)}</text>`;
const path=(points,close=false,dashed=false)=>`<path d="${points.map((p,i)=>`${i?'L':'M'}${p.join(',')}`).join(' ')}${close?'Z':''}"${dashed?' stroke-dasharray="5 5"':''}/>`;
const line=(a,b,dashed=false)=>path([a,b],false,dashed);
const names=(points,labels,positions)=>labels.split('').map((name,i)=>text(positions?.[i]?.[0]??points[i][0],positions?.[i]?.[1]??points[i][1]+20,name)).join('');
const shapes=new Set(['triangle','triangle-height','triangle-median','triangle-exterior','right-triangle','parallelogram','parallelogram-height','parallelogram-diagonals','quadrilateral-diagonals','parallel-pair','trapezoid','trapezoid-height','trapezoid-midline','trapezoid-midline-height','rectangle-diagonal','box','prism','pyramid','projection','right-tetrahedron']);
export function practiceGeometryDrawing(raw) {
 if(!raw||!shapes.has(raw.shape)||!Array.isArray(raw.labels)||raw.labels.length>3||raw.labels.some(label=>typeof label!=='string'||label.length>120))return null;
 const shape=raw.shape;let svg='',label='Схема к условию. Данные и искомые величины указаны под фигурой.';
 if(shape.startsWith('triangle')||shape==='right-triangle'){
   const right=shape==='right-triangle',points=right?[[90,35],[320,156],[90,156]]:[[188,30],[70,156],[310,156]];
   svg+=path(points,true)+names(points,'ABC',right?[[78,28],[335,166],[76,171]]:[[188,20],[55,171],[324,171]]);
   if(right)svg+=path([[90,141],[105,141],[105,156]]);
   if(shape==='triangle-height'){svg+=line([188,30],[188,156],true)+path([[188,143],[201,143],[201,156]])+text(207,100,'h')+text(188,176,'a');}
   if(shape==='triangle-median'){svg+=line([188,30],[190,156],true)+text(190,176,'D');}
   if(shape==='triangle-exterior'){svg+=line([310,156],[372,156])+path([[336,156],[334,146],[329,136]])+text(353,137,'внешний',11);}
   label=right?'Прямоугольный треугольник ABC. Прямой угол C.':'Треугольник ABC и величины из условия.';
 }else if(shape==='projection'){
   svg+=path([[60,165],[290,165],[350,115],[120,115]],true,true);
   svg+=path([[105,55],[260,55],[309,93],[154,93]],true);
   svg+=path([[105,145],[260,145],[309,121],[154,121]],true,true);
   svg+=[[105,55,145],[260,55,145],[309,93,121],[154,93,121]].map(([x,y,y2])=>line([x,y],[x,y2],true)).join('');
   svg+=text(200,47,'Многоугольник',12)+text(200,181,'Ортогональная проекция',12);
   label='Многоугольник и его ортогональная проекция. Пунктиром показаны перпендикуляры к плоскости проекции.';
 }else if(shape==='right-tetrahedron'){
   const O=[185,135],A=[70,160],B=[315,165],C=[185,28];
   svg+=path([A,B,C],true)+line(O,A,true)+line(O,B,true)+line(O,C,true);
   svg+=text(188,154,'O')+text(55,172,'A')+text(330,178,'B')+text(185,18,'C');
   label='Тетраэдр OABC. Рёбра OA, OB и OC попарно перпендикулярны; данные обозначают площади граней.';
 }else if(shape==='box'||shape==='prism'){
   const front=[[90,70],[255,70],[255,158],[90,158]],back=front.map(([x,y])=>[x+52,y-33]);
   svg+=path(front,true)+path(back,true,true)+front.map((p,i)=>line(p,back[i],i===3)).join('');
   if(shape==='box')svg+=line(front[3],back[1],true)+text(207,95,'d');
   svg+=text(172,178,'a')+text(295,152,'b')+text(72,116,'h');
   label=shape==='box'?'Прямоугольный параллелепипед. a и b — рёбра основания, h — высота.':'Пример призмы. h — высота между плоскостями оснований.';
 }else if(shape==='pyramid'){
   const base=[[70,135],[180,175],[320,135],[200,98]],top=[200,25];
   svg+=path(base,true,true)+base.map(p=>line(top,p,p===base[3])).join('')+line(top,[200,135],true)+text(216,94,'h');
   svg+=path([[200,125],[210,129],[210,139]]);
   label='Пирамида: высота h проведена перпендикулярно плоскости основания.';
 }else{
   const trap=shape.startsWith('trapezoid'),rectangle=shape==='rectangle-diagonal';
   let points=rectangle?[[80,156],[80,38],[320,38],[320,156]]:trap?[[60,156],[115,38],[265,38],[340,156]]:[[60,156],[110,38],[340,38],[290,156]];
   if(shape==='parallel-pair')points=[[80,156],[105,28],[290,58],[272.5,147.6]];
   if(shape==='quadrilateral-diagonals')points=[[60,150],[150,25],[340,50],[245,167.5]];
   svg+=path(points,true)+names(points,'ABCD',points.map((p,i)=>[p[0]+(i<2?-14:14),p[1]+(i===0||i===3?17:-10)]));
   if(shape.includes('diagonals')){
     svg+=line(points[0],points[2],true)+line(points[1],points[3],true);
     svg+=text(209,112,'O');
   }
   if(rectangle)svg+=line(points[0],points[2],true)+text(214,108,'d')+path([[80,141],[95,141],[95,156]]);
   if(shape.includes('height')){svg+=line(points[1],[points[1][0],156],true)+path([[points[1][0],143],[points[1][0]+13,143],[points[1][0]+13,156]])+text(points[1][0]+18,105,'h');}
   if(shape.includes('midline'))svg+=line([87.5,97],[302.5,97],true)+text(203,89,'m');
   if(trap)svg+=text(191,25,'a',12)+text(200,180,'b',12);
   if(shape==='parallelogram-height')svg+=text(175,179,'a');
   label=trap?'Трапеция ABCD. Параллельные основания AD и BC.':rectangle?'Прямоугольник и его диагональ.':shape==='quadrilateral-diagonals'?'Четырёхугольник ABCD. O — точка пересечения диагоналей.':shape==='parallel-pair'?'Четырёхугольник ABCD с параллельными сторонами AB и CD.':'Четырёхугольник ABCD и обозначения из условия.';
 }
 svg+=raw.labels.map((value,i)=>text(200,202+21*i,value,value.length>41?12:14)).join('');
 return {svg,label};
}

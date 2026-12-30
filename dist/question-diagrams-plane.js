// Exercise diagrams use only the visible condition. No answers/options enter this module.
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const text = (x,y,value,extra='') => `<text x="${x}" y="${y}" fill="currentColor" stroke="none" text-anchor="middle" ${extra}>${esc(value)}</text>`;
const line = (a,b,dash=false) => `<path d="M${a[0]},${a[1]} L${b[0]},${b[1]}"${dash?' stroke-dasharray="5 5"':''}/>`;
const path = (points,close=false,dash=false) => `<path d="${points.map((p,i)=>`${i?'L':'M'}${p[0]},${p[1]}`).join(' ')}${close?'Z':''}"${dash?' stroke-dasharray="5 5"':''}/>`;
const circle = (x,y,r,dash=false) => `<circle cx="${x}" cy="${y}" r="${r}"${dash?' stroke-dasharray="5 5"':''}/>`;
const dot = (p,label,dx=0,dy=-10) => `<circle cx="${p[0]}" cy="${p[1]}" r="2.8" fill="currentColor"/>${label?text(p[0]+dx,p[1]+dy,label):''}`;
const mid=(a,b,k=.5)=>[a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k];
const right = (p,dx=12,dy=-12) => path([[p[0],p[1]+dy],[p[0]+dx,p[1]+dy],[p[0]+dx,p[1]]]);
const valPattern='-?\\d+(?:[.,]\\d+)?(?:√\\d+)?(?:/\\d+)?';
const number = s => Number(String(s).replace(',','.'));
const allNumbers=p=>[...p.matchAll(/-?\d+(?:[.,]\d+)?(?:√\d+)?(?:\/\d+)?/g)].map(x=>x[0]);
const degrees=p=>[...p.matchAll(/(-?\d+(?:[.,]\d+)?)\s*°/g)].map(x=>x[1]+'°');
const firstMatch=(p,re)=>p.match(re)?.[1]||'';
const knownValues = p => {
 const values={};
 for(const match of p.matchAll(new RegExp(`((?:[A-Z][₁₂′]?[A-Z][₁₂′]?\\s*=\\s*)+)(${valPattern})(?:\\s*(см|мм|дм|м))?`,'g'))){
   for(const pair of match[1].match(/[A-Z][₁₂′]?[A-Z][₁₂′]?/g)||[])values[pair]=match[2]+(match[3]?' '+match[3]:'');
 }
 return values;
};
const requested = p => firstMatch(p,/(?:[Нн]айди|равн[ао]|равен|равняется)\s+(?:длину\s+|отрезок\s+|катет\s+|сторону\s+)?([A-Z][₁₂′]?[A-Z][₁₂′]?)(?![A-Z])/);
function annotate(points,p,positions={}){
 let svg=''; const values=knownValues(p),target=requested(p);
 for(const [key,value] of Object.entries(values)){
  const names=key.match(/[A-Z][₁₂′]?/g);if(names?.length!==2||!points[names[0]]||!points[names[1]])continue;
  const a=points[names[0]],b=points[names[1]],m=mid(a,b),length=Math.hypot(b[0]-a[0],b[1]-a[1])||1;
  const pos=positions[key]||positions[names.slice().reverse().join('')]||[m[0]+(b[1]-a[1])*17/length,m[1]-(b[0]-a[0])*17/length];
  svg+=text(pos[0],pos[1],value,'font-size="14"');
 }
 if(target&&!values[target]&&points[target[0]]&&points[target[1]])svg+=text(200,248,`${target} — ?`);
 return svg;
}
function figure(svg,label='Схема к условию задачи'){return{svg,label};}
function note(p,pattern,prefix,x=200,y=238){const v=firstMatch(p,pattern);return v?text(x,y,`${prefix}${v}`):'';}
function segmentDrawing(p){
 const pts={A:[45,125],B:[355,125]},order=['A','B'];
 let match=p.match(/([A-Z]) (?:лежит )?между ([A-Z]) и ([A-Z])/);
 if(match){order.splice(0,2,match[2],match[1],match[3]);}
 else if(/C — середина AB/.test(p))order.splice(0,2,'A',...(/O — середина AC/.test(p)?['O']:[]),'C','B');
 else if((match=p.match(/([A-Z]) — середина (?:ненулевого отрезка |отрезка )?([A-Z])([A-Z])/)))order.splice(0,2,match[2],match[1],match[3]);
 else if(/середин|пополам/.test(p))order.splice(0,2,'A','M','B');
 if(/четыре точки/i.test(p))order.splice(0,2,'A','B','C','D');
 else if(/три (?:различные )?точки/i.test(p))order.splice(0,2,'A','B','C');
 order.forEach((label,i)=>pts[label]=[45+310*i/(order.length-1),125]);
 if(order.join('')==='AOCB'){pts.O=[122.5,125];pts.C=[200,125];}
 let svg=line([25,125],[375,125],false)+order.map(k=>dot(pts[k],k)).join('');
 const values=knownValues(p);let y=178;
 for(const [key,value] of Object.entries(values)){svg+=text(200,y,`${key} = ${value}`);y+=23;}
 if(!Object.keys(values).length&&/длиной/.test(p)){svg+=note(p,/длиной\s+(\d+(?:[.,]\d+)?\s*(?:см|мм|м)?)/,'Длина: ',200,180);y=208;}
 const ask=requested(p);if(ask&&y<250)svg+=text(200,y,`${ask} — ?`);
 return figure(svg,'Точки и отрезки из условия');
}
function angleDrawing(p){
 const d=degrees(p); const isAdjacent=/смежн|вертикальн|пересечени[ия] (?:двух )?прямых/.test(p);
 if(isAdjacent){const vertex=[200,130];let svg=line([45,130],[355,130])+line([115,222],[285,38])+dot(vertex,'O',-14,21);
  const deg=d[0];if(deg)svg+=text(246,111,deg);if(/смежн/.test(p))svg+=text(155,105,'?');else if(/вертикальн/.test(p))svg+=text(151,162,'?');return figure(svg,'Углы при пересечении прямых');}
 const m=p.match(/угла?\s+([A-Z])([A-Z])([A-Z])/);const a=m?.[1]||'A',o=m?.[2]||'O',b=m?.[3]||'B';const v=[80,205],pa=[340,205],pb=[125,40];
 const rightAngle=/прямой угол|прямого угла|прямого.*угол/.test(p);if(rightAngle)pb[0]=80;
 const inside=p.match(/луч\s+([A-Z])([A-Z])\s+(?:проходит|делит)/)?.[2]||(/OE/.test(p)?'E':'C');
 const hasInside=/биссектрис|внутр|делит|раздел/.test(p);const pc=[265,83];
 let svg=line(v,pa)+line(v,pb)+dot(v,o,-18,17)+dot(pa,a,12,3)+dot(pb,b,0,-12);
 if(hasInside){svg+=line(v,pc,true)+dot(pc,inside,11,-4);if(d.length>1)svg+=text(205,177,d[0])+text(132,136,d[1]);else if(d[0])svg+=text(235,234,`Дано: ${d[0]}`);}
 else if(d[0])svg+=text(153,180,d[0]);
 if(rightAngle)svg+=right(v,15,-15);
 return figure(svg,'Лучи и углы из условия');
}
function parallelDrawing(p){
 const numeric=degrees(p);let svg=line([35,86],[365,86])+line([35,182],[365,182])+line([115,234],[277,29]);
 svg+=text(372,90,'a')+text(372,186,'b')+text(285,30,'c');
 if(/соответствен/.test(p)){svg+=text(267,65,numeric[0]||'α')+text(193,163,numeric[1]||'?');}
 else if(/односторон/.test(p)){svg+=text(261,116,numeric[0]||'α')+text(196,160,numeric[1]||'?');}
 else{svg+=text(203,119,numeric[0]||'α')+text(195,160,numeric[1]||'?');}
 return figure(svg,'Две прямые и секущая');
}
function axisDrawing(p){
 let svg=line([200,25],[200,220],true)+text(216,28,/Oy/.test(p)?'y':'ось');
 const a=[105,116],b=[295,116];svg+=line(a,b,true)+dot(a,'A',0,-13)+dot(b,'A′',0,-13)+right([200,116],12,-12);
 const coord=p.match(/A\(([^)]+)\)/);if(coord)svg+=text(102,158,`A(${coord[1]})`);
 else{const nums=allNumbers(p);if(nums.length===1)svg+=text(146,107,nums[0]+' см');else if(nums.length===2&&/расстояни/i.test(p))svg+=text(147,107,nums[0])+text(248,107,nums[1]);}
 return figure(svg,'Точка и её положение относительно оси');
}
function centralDrawing(p){
 const m=p.match(/([A-Z])′? — образ ([A-Z])/);const name=m?.[2]||(/MM′/.test(p)?'M':'A');const pts={[name]:[65,190],O:[200,125],[`${name}′`]:[335,60]};
 let svg=line(pts[name],pts[`${name}′`])+dot(pts[name],name,-15,8)+dot(pts.O,'O',0,22)+dot(pts[`${name}′`],`${name}′`,13,-8);
 const values=knownValues(p);let y=230;for(const [key,value]of Object.entries(values)){svg+=text(200,y,`${key} = ${value}`);y+=18;}
 return figure(svg,'Симметрия относительно точки O');
}
function trianglesPair(p){
 const names=/ABC.*KLM/.test(p)?['ABC','KLM']:['ABC','DEF'];
 let svg='',pts={};for(let i=0;i<2;i++){const base=28+203*i;const tri=[[base,187],[base+77,44],[base+151,187]];svg+=path(tri,true);names[i].split('').forEach((name,j)=>{pts[name]=tri[j];svg+=dot(tri[j],name,j===0?-10:j===2?11:0,j===1?-12:20);});}
 svg+=annotate(pts,p,{AB:[53,104],BC:[147,104],AC:[104,217],DE:[257,104],EF:[350,104],DF:[307,217]});
 const d=degrees(p);if(d.length)svg+=text(109,239,`Дано: ${d.join(', ')}`);
 return figure(svg,'Два треугольника из условия. Соответствие вершин — в тексте');
}
function triangleDrawing(p,lesson){
 const triName=/AB и AC|AB и BC|AB = AC|треугольника ABC|треугольнике ABC/.test(p)?'ABC':p.match(/(?:△|треугольник[аеу]?\s+|В\s+|в\s+)([A-Z]{3})(?![A-Z])/i)?.[1]||'ABC';
 let apex=triName[0],left=triName[1],rght=triName[2];
 if(/DEK/.test(p)){apex='E';left='D';rght='K';}
 const rightTriangle=/прямоугольн|гипотенуз|катет/.test(p),projection=/проекци|высот[аыу].*(?:гипотенуз|из прямого)|CH — высота к AB/i.test(p);
 let pts={},svg='';
 if(projection){pts={A:[45,197],B:[355,197],C:[143,197-Math.sqrt(98*212)],H:[143,197]};apex='C';left='A';rght='B';}
 else if(rightTriangle){const namedRight=p.match(/угол\s+([A-Z])\s+прямой/);const corner=namedRight?.[1]||'C';const others='ABC'.split('').filter(x=>x!==corner);left=corner;apex=others[1];rght=others[0];pts[left]=[70,200];pts[apex]=[70,45];pts[rght]=[340,200];}
 else {pts[apex]=[180,40];pts[left]=[55,200];pts[rght]=[345,200];}
 svg=path([pts[left],pts[apex],pts[rght]],true);
 if(rightTriangle&&!projection)svg+=right(pts[left],13,-13);
 let aux='';
 const median=p.match(/(?:медиан[аыау]|биссектрис[аыау]|высот[аыау])\s+([A-Z])([A-Z])|([A-Z])([A-Z]) — (?:медиан|биссектрис|высот)/);
 if(projection){svg+=line(pts.C,pts.H,true)+right(pts.H,12,-12);}
 else if(/высоты BH.*CK/.test(p)){
  const project=(v,a,b)=>{const d=[b[0]-a[0],b[1]-a[1]],k=((v[0]-a[0])*d[0]+(v[1]-a[1])*d[1])/(d[0]*d[0]+d[1]*d[1]);return mid(a,b,k)};
  pts.H=project(pts.B,pts.A,pts.C);pts.K=project(pts.C,pts.A,pts.B);svg+=line(pts.B,pts.H,true)+line(pts.C,pts.K,true);
 }
 else if(/средн[яю]я линия|середины (?:сторон )?AB и AC|M — середина AB, N/.test(p)){
  const labels=/P и Q|△APQ/.test(p)?['P','Q']:['M','N'];pts[labels[0]]=mid(pts.A,pts.B);pts[labels[1]]=mid(pts.A,pts.C);svg+=line(pts[labels[0]],pts[labels[1]],true);
  if(/середины (?:всех )?его сторон|середины всех/.test(p)){pts.K=mid(pts.B,pts.C);svg+=line(pts[labels[0]],pts.K,true)+line(pts[labels[1]],pts.K,true);}
 }
 else if(/медиан|биссектрис|высот|AM\/AB|MN ∥ BC/.test(p)&&!(/вписанн|описанн/.test(p))){
  let start=median?.[1]||median?.[3]||apex;aux=median?.[2]||median?.[4]||(/EF/.test(p)?'F':/AD|BD|DC/.test(p)?'D':/AM/.test(p)?'M':'H');
  if(!pts[start])start=apex;
  const end=/высот/.test(p)?[pts[start][0],200]:mid(pts[left],pts[rght]);pts[aux]=end;
  svg+=line(pts[start],end,true);if(/высот/.test(p))svg+=right(end,12,-12);
  if(/пересечени[ея] медиан|G делит/.test(p)){pts.G=mid(pts[start],end,2/3);svg+=line(pts[left],mid(pts[start],pts[rght]),true);}
 }
 else if(/высот|основани[еяю].*высот/.test(p)&&!rightTriangle){pts.H=[pts[apex][0],200];svg+=line(pts[apex],pts.H,true)+right(pts.H,12,-12);}
 if(/вписанн.*окружност/.test(p)&&!rightTriangle){svg+=circle(182,145,55)+dot([182,145],'O',-13,-8)+line([182,145],[182,200],true)+text(197,176,'r');}
 if(/AB = AC/.test(p)&&/AD — общая|∠BAD = ∠DAC/.test(p)){pts.D=mid(pts.B,pts.C);svg+=line(pts.A,pts.D,true);}
 if(/BD = DC.*D внутри/.test(p)){pts.D=[180,137];svg+=line(pts.A,pts.D,true)+line(pts.B,pts.D,true)+line(pts.C,pts.D,true);}
 Object.entries(pts).forEach(([name,pnt])=>svg+=dot(pnt,name,name===apex?0:pnt[0]<180?-11:11,pnt[1]>=197?20:-10));
 svg+=annotate(pts,p,projection?{AB:[200,231],AH:[92,183],HB:[247,183],CH:[161,125],AC:[78,123],BC:[260,120]}:{});
 const vals=knownValues(p);const dg=degrees(p);
 const namedAngle=/угол\s+([A-Z])\s*(?:равен|=)\s*(\d+)\s*°/g;let hasNamed=false;
 for(const match of p.matchAll(namedAngle)){if(pts[match[1]]){const pt=pts[match[1]];svg+=text(pt[0]+(pt[0]<180?30:-30),pt[1]+(pt[1]>150?-18:34),match[2]+'°');hasNamed=true;}}
 if(!hasNamed&&dg.length){if(/между равными/.test(p))svg+=text(pts[apex][0]+8,pts[apex][1]+40,dg[0]);else if(dg.length===2&&!rightTriangle)svg+=text(100,182,dg[0])+text(295,182,dg[1]);else svg+=text(280,180,dg[0]);}
 if(!Object.keys(vals).length){
  const nums=allNumbers(p);const trip=p.match(/сторон[ыа]?(?:ми)?(?:\s+треугольника)?(?:\s+равны|\s+равн[ао])?\s+(\d+(?:[.,]\d+)?),\s*(\d+(?:[.,]\d+)?)\s+и\s+(\d+(?:[.,]\d+)?)/i);
  if(trip)svg+=text(83,118,trip[1])+text(286,118,trip[2])+text(200,229,trip[3]);
  else if(/катеты .*равны/i.test(p)&&nums.length>=2)svg+=text(44,126,nums[0])+text(200,229,nums[1]);
  else if(/гипотенуза .*равна|Гипотенуза равна|гипотенуза \d|Гипотенуза прямоугольного треугольника \d/i.test(p)){
   const hyp=p.match(/гипотенуза(?:\s+прямоугольного\s+треугольника)?(?:\s+равна)?\s+(\d+(?:[.,]\d+)?)/i)?.[1];if(hyp)svg+=text(225,108,hyp);
   const cat=p.match(/катет(?:\s+равен|\s+—)?\s+(\d+(?:[.,]\d+)?)/)?.[1];if(cat)svg+=text(200,229,cat);
  }
  else if(projection){const n=p.match(/(?:на |равны )(\d+) и (\d+)/);if(n)svg+=text(91,181,n[1])+text(246,181,n[2]);}
  else if(/основани[ея]/.test(p)&&/высот/.test(p)){
   const base=p.match(/основани[ея](?:\s+треугольника)?(?:\s+равно)?\s+(\d+)/i)?.[1];const h=p.match(/высота(?:\s+к\s+нему)?(?:\s+равна)?\s+(\d+)/)?.[1];if(base)svg+=text(200,230,base+' см');if(h)svg+=text(199,137,h+' см');
  }
 }
 return figure(svg,'Треугольник и отрезки из условия');
}
function diagonalCross(p){
 let labels=['A','B','C','D'],center='O';let points={A:[60,200],B:[105,50],C:[340,50],D:[295,200],O:[200,125]};
 const values=knownValues(p);if(/прямоугольник/.test(p))points={A:[65,200],B:[65,50],C:[335,50],D:[335,200],O:[200,125]};if(values.AO&&values.AO===values.OC&&values.AO===values.BO&&values.BO===values.OD)points={A:[65,200],B:[65,50],C:[335,50],D:[335,200],O:[200,125]};
 if(/трапеци/.test(p)){points={A:[45,200],B:[355,200],C:[280,50],D:[120,50],O:[200,101.0638]};}
 if(/AE и DC.*середине B/.test(p)){labels=['A','C','E','D'];center='B';points={A:[55,45],E:[345,205],D:[55,205],C:[345,45],B:[200,125]};}
 else if(/AB и CD|AB и CD/.test(p)){labels=['A','C','B','D'];points={A:[55,45],B:[345,205],C:[345,45],D:[55,205],O:[200,125]};}
 let svg=path(labels.map(k=>points[k]),true)+line(points[labels[0]],points[labels[2]])+line(points[labels[1]],points[labels[3]]);
 if(/M, N, P, Q/.test(p)){for(const [name,outer]of [['M','A'],['N','B'],['P','C'],['Q','D']])points[name]=mid(points.O,points[outer]);svg+=path(['M','N','P','Q'].map(n=>points[n]),true,true);}
 for(const [name,pnt]of Object.entries(points))svg+=dot(pnt,name,name===center?0:(pnt[0]<200?-13:13),name===center?-12:(pnt[1]<125?-10:19));
 svg+=annotate(points,p,{AO:[130,188],OC:[270,72],BO:[132,65],OD:[270,183],OA:[130,188],CO:[270,72],OB:[132,65],DO:[270,183],AC:[88,240],BD:[312,240],AB:[61,117],CD:[340,143],BC:[215,32],AD:[182,231]});
 return figure(svg,'Четырёхугольник и пересечение диагоналей');
}
function quadDrawing(p,lesson){
 const trapezoid=/трапеци/.test(p),rhombus=/ромб/.test(p),square=/квадрат/.test(p)&&!/не хватает|не.*квадрат/.test(p),rectangle=/прямоугольник/.test(p);
 const baseAB=/основани[яе] (?:AB и CD|AB, CD)/.test(p);
 let points=trapezoid?{A:[45,198],B:[120,57],C:[280,57],D:[355,198]}:rhombus?{A:[42,130],B:[200,35],C:[358,130],D:[200,225]}:(rectangle||square)?{A:[square?110:60,200],B:[square?110:60,50],C:[square?260:340,50],D:[square?260:340,200]}:{A:[45,200],B:[105,50],C:[355,50],D:[295,200]};
 if(trapezoid&&baseAB)points={A:[45,198],B:[355,198],C:[280,57],D:[120,57]};
 let svg=path(['A','B','C','D'].map(k=>points[k]),true);
 if(/диагонал|AC|BD/.test(p)){svg+=line(points.A,points.C,true);if(/диагонали|пересекаются|BD/.test(p))svg+=line(points.B,points.D,true);}
 if(/средн[яю]я линия|среднюю линию|средней линии/.test(p)){const pair1=baseAB?['A','D']:['A','B'],pair2=baseAB?['B','C']:['D','C'];points.M=mid(points[pair1[0]],points[pair1[1]]);points.N=mid(points[pair2[0]],points[pair2[1]]);svg+=line(points.M,points.N,true);}
 if(/высот|Перпендикулярная им/.test(p)){const top=baseAB?points.D:points.B;points.H=[top[0],198];svg+=line(top,points.H,true)+right(points.H,12,-12);}
 if(rectangle||square)svg+=right(points.A,12,-12);
 for(const[name,pt]of Object.entries(points))svg+=dot(pt,name,pt[0]<200?-13:13,pt[1]<110?-10:20);
 svg+=annotate(points,p,{AB:baseAB?[200,229]:[50,125],BC:[220,36],CD:baseAB?[200,36]:[350,133],AD:[200,230],DA:[200,230]});
 const angles=[...p.matchAll(/(?:∠|угол\s+)([A-D])(?:\s+равен|\s*=)?\s*(\d+)°/g)];for(const m of angles){const pt=points[m[1]];svg+=text(pt[0]+(pt[0]<200?36:-36),pt[1]+(pt[1]>125?-18:26),m[2]+'°');}
 const n=allNumbers(p);if(!Object.keys(knownValues(p)).length){
  const bases=p.match(/основани[яе](?:\s+прямоугольной)?(?:\s+трапеции)?\s+(\d+(?:[.,]\d+)?) и (\d+(?:[.,]\d+)?)/i);if(bases)svg+=text(200,233,bases[1]+' см')+text(200,36,bases[2]+' см');
  const base=p.match(/основание(?:\s+параллелограмма)?\s+(\d+(?:[.,]\d+)?)/i);if(base)svg+=text(200,233,base[1]+' см');
  const height=p.match(/высота(?:\s+к основанию|\s+к нему)?\s+(\d+(?:[.,]\d+)?)/);if(height)svg+=text((points.H?.[0]||125)+20,142,height[1]);
  const sides=p.match(/сторон[ыа]?(?:\s+равны)?\s+(\d+(?:[.,]\d+)?) и (\d+(?:[.,]\d+)?)/);if(sides&&!bases)svg+=text(195,232,sides[1]+' см')+text(35,128,sides[2]+' см');
  if(square&&/сторона квадрата/i.test(p)&&n.length)svg+=text(195,233,n[0]+' см');
  if(/диагонали равны/.test(p)&&n.length>=2)svg+=text(130,147,n[0])+text(215,85,n[1]);
  if(!base&&!bases&&!sides&&!height&&/периметр/i.test(p)){const perimeter=p.match(/периметр(?:\s+параллелограмма)?\s+(\d+)/i)?.[1];if(perimeter)svg+=text(200,247,`P = ${perimeter} см`);}
 }
 if(/AB = CD/.test(p))svg+=text(200,247,/BC = AD/.test(p)?'AB = CD; BC = AD':'AB = CD');
 else if(/AB ∥ CD/.test(p))svg+=text(200,247,'AB ∥ CD');
 return figure(svg,trapezoid?'Трапеция из условия':rhombus?'Ромб из условия':square?'Квадрат из условия':rectangle?'Прямоугольник из условия':'Четырёхугольник ABCD');
}
function polygonDrawing(p){
 const names={пяти:5,шести:6,семи:7,восьми:8,девяти:9,десяти:10,четырёх:4};let n=Object.entries(names).find(([stem])=>p.includes(stem+'угольник'))?.[1];
 const numerical=p.match(/(?:многоугольник[^.]*?n\s*=|У выпуклого многоугольника)\s*(\d+)/)?.[1];if(numerical)n=Number(numerical);const explicitN=p.match(/(\d+)-угольник/)?.[1];if(explicitN)n=Number(explicitN);
 const unknown=!n;n=n||6;const shown=Math.min(Math.max(n,3),30),pts=Array.from({length:shown},(_,i)=>[200+95*Math.cos(-Math.PI/2+Math.PI*2*i/shown),132+95*Math.sin(-Math.PI/2+Math.PI*2*i/shown)]);
 let svg=path(pts,true);if(/диагонал/.test(p))for(let i=2;i<pts.length-1;i++)svg+=line(pts[0],pts[i],true);
 if(!unknown)svg+=text(200,251,`Число вершин: ${n}`);else svg+=text(200,251,'Пример многоугольника');
 const dg=degrees(p);if(dg.length===3&&shown===4)svg+=text(181,66,dg[0])+text(256,125,dg[1])+text(195,194,dg[2]);
 return figure(svg,unknown?'Иллюстрация многоугольника; число сторон определяется по условию':'Выпуклый многоугольник');
}
function existenceDrawing(p){
 const nums=allNumbers(p).slice(0,3);let svg='';for(let i=0;i<3;i++){const y=60+i*70;const labels=nums[i]||(i===2?'x':'a');svg+=line([70,y],[330,y])+dot([70,y])+dot([330,y])+text(200,y-13,labels);}
 return figure(svg,'Данные отрезки. Возможность составить треугольник ещё нужно проверить');
}
function circleDrawing(p,lesson){
 if(/касательн/.test(p))return tangentDrawing(p);
 if(/дв[еу] окружност|Окружности радиусов|Окружности имеют|радиусы окружност|Радиусы двух окружност/i.test(p))return circlesPair(p);
 const cx=200,cy=128,r=91;let svg=circle(cx,cy,r),points={O:[cx,cy]};
 if(/AB и CD — диаметры|AB и CD — диаметры|AB и CD.*диаметр/.test(p)){
  points={O:[cx,cy],A:[109,128],B:[291,128],C:[256,56],D:[144,200]};svg+=line(points.A,points.B)+line(points.C,points.D)+line(points.C,points.B,true)+line(points.A,points.D,true);
 }else if(/MK — диаметр/.test(p)){points={O:[cx,cy],M:[109,128],K:[291,128],P:[200,37]};svg+=line(points.M,points.K)+line(points.M,points.P)+line(points.P,points.K)+line(points.O,points.P,true);}
 else if(/диаметр.*перпендикуляр|Диаметр, перпендикулярный|диаметр перпендикулярен/i.test(p)){
  const label=p.match(/пересекает её в ([A-Z])|пересекает её? в ([A-Z])|пересекает.*в ([A-Z])/);const middle=label?.[1]||label?.[2]||label?.[3]||'H';points={O:[cx,cy],A:[125,180],B:[275,180],[middle]:[200,180]};svg+=line(points.A,points.B)+line([200,37],[200,219],true)+right(points[middle],12,-12);
 }else if(/хорды.*пересекаются|хордами|Две хорды/i.test(p)){
  points={A:[122,81],B:[278,175],C:[253,54],D:[147,202],E:[200,128]};svg+=line(points.A,points.B)+line(points.C,points.D);const ds=degrees(p);if(ds[0])svg+=text(121,160,ds[0]);if(ds[1])svg+=text(280,104,ds[1]);
 }else if(/секущ/.test(p)){
  const O=[165,130],P=[350,130],R=82;svg=circle(O[0],O[1],R);points={O,P,A:[231,81],B:[93,91],C:[231,179],D:[93,169]};svg+=line(P,points.B)+line(P,points.D);const ds=degrees(p);if(ds[0])svg+=text(62,137,ds[0]);if(ds[1])svg+=text(257,137,ds[1]);
 }else if(/четырёхугольник|Около параллелограмма|ромба|трапеция/.test(p)){
  points={O:[cx,cy],A:[121,173],B:[143,57],C:[265,64],D:[284,163]};svg+=path(['A','B','C','D'].map(k=>points[k]),true);const angle=p.match(/∠([ABCD])\s*=\s*(\d+)°/);if(angle){const pt=points[angle[1]];svg+=text(pt[0]+(pt[0]<200?26:-26),pt[1]+(pt[1]<128?28:-20),angle[2]+'°');}
 }else if(/вписанн|AB — диаметр|концы диаметра|угол ACB|∠CAB|окружность через три точки/.test(p)){
  points={O:[cx,cy],A:[109,128],B:[291,128],C:[227,41]};svg+=line(points.A,points.B)+line(points.A,points.C)+line(points.B,points.C);
  if(/ACB и ADB/.test(p)){points.D=[160,46];svg+=line(points.A,points.D,true)+line(points.B,points.D,true);}
  const dg=degrees(p);if(dg[0]){
   const named=p.match(/∠([A-Z])([A-Z])([A-Z])\s*=\s*(\d+)°/);
   if(named&&points[named[2]]){const vertex=points[named[2]];svg+=text(vertex[0]+(vertex[0]<200?31:-26),vertex[1]+(vertex[1]<100?36:-16),named[4]+'°');}
   else if(/на \d+° больше/.test(p))svg+=text(200,249,'Разность углов: '+dg[0]);
   else if(/(?:дугу|Дуга|дуга).*равн[ао]|дугу \d|опирается на дугу/.test(p))svg+=text(200,242,dg[0]);
   else svg+=text(240,85,dg[0]);
  }
 }else if(/хорд/.test(p)){points={O:[cx,cy],A:[125,180],B:[275,180]};svg+=line(points.A,points.B)+line(points.O,mid(points.A,points.B),true);}
 else{points={O:[cx,cy],A:[109,128],B:[291,128]};svg+=line(points.A,points.B);}
 for(const[name,pt]of Object.entries(points))svg+=dot(pt,name,name==='O'?11:pt[0]<200?-12:12,name==='O'?-10:pt[1]<128?-11:18);
 svg+=annotate(points,p,{AB:[200,155],CB:[285,87],BC:[285,87],AO:[151,114],OD:[156,162],AD:[107,144]});
 if(!Object.keys(knownValues(p)).length){const radius=p.match(/радиус(?:\s+окружности)?(?:\s+равен)?\s+(\d+(?:[.,]\d+)?)/i)?.[1];const diameter=p.match(/диаметр(?:\s+окружности)?(?:\s+равен)?\s+(\d+(?:[.,]\d+)?)/i)?.[1];if(radius)svg+=text(200,253,`Радиус: ${radius} см`);else if(diameter)svg+=text(200,253,`Диаметр: ${diameter} см`);}
 return figure(svg,'Окружность и отрезки из условия');
}
function tangentDrawing(p){
 const ext=/PB и PC|PB =/.test(p)?'P':/MT/.test(p)?'M':'A';const first=/MT/.test(p)?'T':'B',second='C';const c=[155,130],r=77,external=[335,130],dx=180,x=c[0]+r*r/dx,y=Math.sqrt(r*r-(x-c[0])**2);const points={O:c,[ext]:external,[first]:[x,130-y]};
 let svg=circle(c[0],c[1],r)+line(external,points[first])+line(c,points[first],true)+line(c,external,true);
 if(/касательные|касательных|AB и AC|PB и PC/.test(p)){points[second]=[x,130+y];svg+=line(external,points[second])+line(c,points[second],true);}
 Object.entries(points).forEach(([name,pt])=>svg+=dot(pt,name,name==='O'?-12:name===ext?14:0,name==='O'?18:pt[1]>130?20:-13));
 svg+=annotate(points,p,{AB:[271,74],AC:[271,199],PB:[271,74],PC:[271,199],MT:[271,74],OM:[247,153],OB:[160,81],OT:[160,81]});
 const dg=degrees(p);if(dg[0])svg+=text(193,112,dg[0]);
 if(!Object.keys(knownValues(p)).length){const radius=p.match(/радиус(?:\s+окружности)?(?:\s+равен)?\s+(\d+)/i)?.[1];const diameter=p.match(/диаметр(?:\s+окружности)?(?:\s+равен)?\s+(\d+)/i)?.[1];if(radius)svg+=text(200,248,`Радиус: ${radius} см`);else if(diameter)svg+=text(200,248,`Диаметр: ${diameter} см`);}
 return figure(svg,'Радиус к точке касания и касательная');
}
function circlesPair(p){
 const nums=allNumbers(p),r1=number(nums[0])||5,r2=number(nums[1])||3;let d;
 if(/внутренним/.test(p))d=Math.abs(r1-r2);else if(/внешним/.test(p))d=r1+r2;else d=number(nums[2])||r1+r2+2;
 const s=Math.min(82/Math.max(r1,r2),280/(r1+r2+d));const ca=[200-d*s/2,125],cb=[200+d*s/2,125];
 let svg=circle(ca[0],ca[1],r1*s)+circle(cb[0],cb[1],r2*s)+line(ca,cb,true)+dot(ca,'O₁',-10,-10)+dot(cb,'O₂',12,-10);
 svg+=text(112,231,`r₁ = ${nums[0]||'r₁'}`)+text(286,231,`r₂ = ${nums[1]||'r₂'}`);if(nums[2])svg+=text(200,253,`O₁O₂ = ${nums[2]}`);else svg+=text(200,253,'O₁O₂ — ?');
 return figure(svg,'Две окружности и расстояние между центрами');
}
function distanceDrawing(p){
 if(/параллельн|по разные стороны|по одну сторону|расстоянии.*от данной/.test(p)){
  let svg=line([40,80],[360,80])+line([40,180],[360,180])+text(372,84,'a')+text(372,184,'b')+line([160,80],[160,180],true)+right([160,180],12,-12);const nums=allNumbers(p);if(nums[0])svg+=text(190,133,nums[0]+' см');return figure(svg,'Перпендикулярное расстояние между прямыми');
 }
 const points={A:[110,45],H:[110,195],B:[335,195]};let svg=line([35,195],[370,195])+line(points.A,points.H,true)+line(points.A,points.B)+right(points.H,12,-12)+text(375,199,'l');
 for(const [name,pt]of Object.entries(points))svg+=dot(pt,name,name==='A'?0:-8,name==='A'?-13:23);svg+=annotate(points,p,{AH:[85,125],AB:[245,105],HB:[221,225]});return figure(svg,'Перпендикуляр и наклонная к прямой');
}
function tangentialQuad(p){
 const points={A:[113.69,216.31],B:[141.26,60],C:[270,60],D:[270,188.74],O:[200,130]};
 let svg=path(['A','B','C','D'].map(k=>points[k]),true)+circle(200,130,70);
 for(const name of ['A','B','C','D']){const pt=points[name];svg+=dot(pt,name,pt[0]<200?-15:15,pt[1]<130?-12:18);}
 svg+=dot(points.O,'O',-12,6)+line(points.O,[200,60],true)+text(214,100,'r');
 svg+=annotate(points,p,{AB:[102,137],BC:[206,39],CD:[299,130],AD:[203,235],DA:[203,235]});
 return figure(svg,'Четырёхугольник, описанный около окружности');
}
function pointsDrawing(p){
 if(/не лежат на одной прямой/.test(p)){const a=[70,195],b=[310,195],c=[170,55];return figure(line(a,b)+line(a,c)+line(b,c)+dot(a,'A',-13,17)+dot(b,'B',14,17)+dot(c,'C',0,-13),'Три точки, не лежащие на одной прямой');}
 if(/две различные прямые/.test(p))return figure(line([50,60],[350,190])+line([50,195],[350,55]),'Две различные прямые; показан случай пересечения');
 if(/ломаная из трёх/.test(p))return figure(path([[60,200],[180,50],[340,200]],true),'Замкнутая ломаная из трёх звеньев');
 return segmentDrawing(p);
}
function shadowsDrawing(p){
 let svg=line([20,206],[380,206]);const a=[65,155],b=[210,51];svg+=line(a,[65,206])+line(a,[130,206],true)+line(b,[210,206])+line(b,[375,206],true);
 svg+=circle(65,145,8)+line([55,177],[75,177])+path([[193,106],[210,61],[227,106]],true)+text(61,234,'человек / шест')+text(278,234,'дерево / башня');
 return figure(svg,'Высоты и тени при одинаковом направлении солнечных лучей');
}
export function planeQuestionDrawing(lesson,question,prompt=question?.prompt||''){
 if(lesson?.subject!=='geometry'||![7,8].includes(Number(lesson.grade)))return null;
 const p=String(prompt),id=lesson.id||'';
 // Specific conditions outrank the nominal lesson: generated tasks may use a related figure.
 if(/тень человека|тень дерева|тень.*башн|шест высотой/.test(p))return shadowsDrawing(p);
 if(/не лежат на одной прямой|две различные прямые|ломаная из трёх/.test(p))return pointsDrawing(p);
 if(/(?:существует ли|Существует ли|может быть сторонами|Какое условие верно для третьей|возможная целая длина|возможное c|Получится ли|Возможен ли|Можно построить|Можно ли построить|Путь по ломаной)/.test(p))return existenceDrawing(p);
 if(/Диагонали.*(?:пересекаются|общую середину)|диагонали имеют общую середину|AC и BD пересекаются|AB и CD.*(?:пересекаются|делятся)|AE и DC пересекаются/i.test(p))return diagonalCross(p);
 if(/перпендикуляр AH|перпендикуляр и наклонная|Перпендикуляр и наклонная|наклонная AB|расстояни[ияе].*(?:прямой|между.*прямыми)/.test(p)&&!/окружност/.test(p))return distanceDrawing(p);
 if(/окружност|хорд|касательн|дуг[ауи]|вписанный угол|Вписанный угол/.test(p)&&!/треугольник.*(?:радиус|вписанн|описанн)|радиус.*треугольник/.test(p)){
  if(/описанн.*четырёхугольник|четырёхугольник.*вписана окружность/.test(p))return tangentialQuad(p);
  return circleDrawing(p,lesson);
 }
 if(/отраж|зеркальн|осей симметрии|оси.*симметр|симметр.*оси/.test(p))return axisDrawing(p);
 if(/центральн.*симметр|симметри.*относительно O|M′ — образ M/.test(p))return centralDrawing(p);
 if(/многоугольник|пятиугольник|шестиугольник|восьмиугольник|\d+-угольник/.test(p))return polygonDrawing(p);
 if(/параллелограмм|трапеци|ромб|квадрат|прямоугольник|четырёхугольник|В ABCD|в ABCD/.test(p))return quadDrawing(p,lesson);
 if(/накрест|односторон|соответственн.*угл|параллельных прямых.*угол|прямых.*секущ/.test(p))return parallelDrawing(p);
 if(/(?:ABC и DEF|ABC и KLM|ABC = KLM|Треугольники ABC и DEF|У двух .*треугольников|Два (?:(?:равных|подобных|равнобедренных|равносторонних|прямоугольных|остроугольных|тупоугольных) )*треугольника|двух треугольников|треугольники со сторонами|треугольников равны|подобных фигур|подобных треугольников)/.test(p))return trianglesPair(p);
 if(/(?:между [A-Z] и [A-Z]|середина (?:ненулевого отрезка |отрезка )?[A-Z]{2}|На прямой отмечены|Четыре точки лежат)/.test(p))return segmentDrawing(p);
 if(/треугольник|△|медиан|гипотенуз|катет|биссектриса AD|В ABC|в ABC|AB = AC|к стороне BC|К стороне BC|AM\/AB/.test(p))return triangleDrawing(p,lesson);
 if(/угол|луч|пересечении.*прямых/.test(p))return angleDrawing(p);
 if(/окружност|circle|tangent|inscribed|chord|cyclic/.test(id))return circleDrawing(p,lesson);
 if(/parallel/.test(id))return parallelDrawing(p);
 if(/triangle|isosceles|pythagoras|trigonometry|special-angles|similarity/.test(id))return figure(triangleDrawing(p,lesson).svg,'Иллюстрация треугольника к теме вопроса; дополнительные свойства не заданы');
 if(/parallelogram|trapezoid|rectangle|rhombus|area-basics|polygon/.test(id))return figure(quadDrawing(p,lesson).svg,'Иллюстрация четырёхугольника к теме вопроса; дополнительные свойства не заданы');
 if(/symmetry/.test(id))return /central/.test(id)?centralDrawing(p):axisDrawing(p);
 if(/angle|perpendicular/.test(id))return angleDrawing(p);
 return figure(segmentDrawing(p).svg,'Иллюстрация точек и отрезков к теме вопроса');
}

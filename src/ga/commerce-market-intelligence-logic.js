export function parseSinascCsv(text) {
  const header='nivel;ano;mes;sexo;nascimentos;indicador;fonte;situacao;codigo_uf;codigo_municipio_sinasc';
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>line.trim()!=='');
  if(lines.shift()!==header) throw Error('Cabeçalho SINASC inválido. Use o CSV agregado.');
  const records=[], keys=new Set(), national=new Map(), states=new Map(), municipal=new Map();
  const ufs=new Set('11 12 13 14 15 16 17 21 22 23 24 25 26 27 28 29 31 32 33 35 41 42 43 50 51 52 53'.split(' '));
  const add=(map,k,v)=>map.set(k,(map.get(k)||0)+v);
  for (let i=0;i<lines.length;i++){
    const fields=lines[i].split(';');
    const [nivel,ano,mes,sexo,raw,indicador,fonte,situacao,uf,municipio]=fields;
    const value=Number(raw);
    const valid=fields.length===10 && ['brasil','uf','municipio'].includes(nivel) &&
      /^20\d{2}$/.test(ano) && /^(?:[1-9]|1[0-2])$/.test(mes) && ['F','M'].includes(sexo) &&
      /^\d+$/.test(raw) && Number.isSafeInteger(value) && indicador==='nascidos_vivos' &&
      fonte==='SINASC' && ['preliminar','definitivo'].includes(situacao) &&
      (nivel==='brasil'?uf===''&&municipio==='':ufs.has(uf)&&(nivel==='uf'?municipio==='':/^\d{6}$/.test(municipio)&&municipio.startsWith(uf)));
    if(!valid) throw Error(`Registro inválido na linha ${i+2}.`);
    const period=`${ano}-${mes.padStart(2,'0')}-${sexo}`;
    const key=[period,nivel,uf,municipio].join('|');
    if(keys.has(key)) throw Error(`Registro duplicado na linha ${i+2}.`);
    keys.add(key);
    records.push({source:fonte,indicator:indicador,period:`${ano}-${mes.padStart(2,'0')}-01`,sex:sexo,level:nivel,uf,municipality:municipio,status:situacao,value});
    if(nivel==='brasil')national.set(period,{value,status:situacao});
    if(nivel==='uf')states.set(`${period}|${uf}`,{value,status:situacao});
    if(nivel==='municipio')add(municipal,`${period}|${uf}`,value);
  }
  if(!records.length||!national.size)throw Error('Arquivo sem totais nacionais.');
  for(const row of records){
    const k=row.period.slice(0,7)+'-'+row.sex;
    if(national.get(k)?.status!==row.status)throw Error(`Situação ou período inconsistente: ${k}.`);
  }
  for(const [key,row] of national){
    let sum=0;
    for(const uf of ufs){
      const k=`${key}|${uf}`,state=states.get(k);
      if(!state)throw Error(`UF ausente: ${k}.`);
      if((municipal.get(k)||0)!==state.value)throw Error(`Total municipal divergente: ${k}.`);
      sum+=state.value;
    }
    if(sum!==row.value)throw Error(`Total nacional divergente: ${key}.`);
  }
  return records;
}

export function summarizeMarket(records,{year,month=null,sex,level='brasil',uf='',municipality='',through=null}) {
  // through: último mês com nascimentos de um ano parcial (1-11). Sem month, o ano inteiro passa a ser janeiro até esse mês.
  const last=!month&&Number.isInteger(through)&&through>=1&&through<=12?through:12;
  const rows=records.filter(r=>r.level===level&&r.period.slice(0,4)===String(year)&&(!month||Number(r.period.slice(5,7))===Number(month))&&Number(r.period.slice(5,7))<=last&&r.sex===sex&&r.uf===uf&&r.municipality===municipality);
  const total=rows.reduce((sum,r)=>sum+r.value,0), expected=month?1:last;
  return {value:rows.length===expected?total:null,observed:total,months:rows.length,expected,status:rows.some(r=>r.status==='preliminar')?'preliminar':rows.length?'definitivo':null};
}

export function marketRatio(units,population,coverageComplete){
  if(!coverageComplete||!Number.isFinite(units)||units<0||!Number.isFinite(population)||population<=0)return null;
  return 100*units/population;
}

export function prepareSinascYear(records,year){
  const y=Number(year);
  if(!Number.isInteger(y)||y<2000||y>2099)throw Error('Ano inválido.');
  const rows=records.filter(r=>r.period.slice(0,4)===String(y)&&['brasil','uf'].includes(r.level)).map(({period,sex,level,uf,status,value})=>({period,sex,level,uf,status,value}));
  if(rows.length<56||rows.length>672||rows.length%56!==0)throw Error('A gravação exige meses completos, ambos os sexos e todas as UFs. Pode ser um ano parcial.');
  return {year:y,rows};
}

export function marketPeriod(year,month='',through=''){
  if(!/^20\d{2}$/.test(String(year))||(month!==''&&!/^(?:[1-9]|1[0-2])$/.test(String(month)))||(through!==''&&through!==null&&!/^(?:[1-9]|1[0-2])$/.test(String(through))))return null;
  const y=Number(year),m=month===''?0:Number(month),t=month===''&&through!==''&&through!==null?Number(through):0;
  return {start:`${y}-${String(m||1).padStart(2,'0')}-01`,end:new Date(Date.UTC(y,m||t||12,0)).toISOString().slice(0,10)};
}

export function observedMarketRatio(units,population,records){
  return Number.isInteger(records)&&records>0?marketRatio(units,population,true):null;
}

export function validateSinascYear(payload){
  const {year,rows}=payload||{};
  if(!Number.isInteger(year)||year<2000||year>2099||!Array.isArray(rows)||rows.length<56||rows.length>672||rows.length%56!==0)return false;
  const validUfs=new Set('11 12 13 14 15 16 17 21 22 23 24 25 26 27 28 29 31 32 33 35 41 42 43 50 51 52 53'.split(' '));
  const keys=new Set(), groups=new Map();
  for(const row of rows){
    if(!row||!['F','M'].includes(row.sex)||!['brasil','uf'].includes(row.level)||
      typeof row.period!=='string'||!new RegExp('^'+year+'-(0[1-9]|1[0-2])-01$').test(row.period)||
      !['preliminar','definitivo'].includes(row.status)||!Number.isSafeInteger(row.value)||row.value<0||row.value>10000000||
      (row.level==='brasil'?row.uf!=='':!validUfs.has(row.uf)))return false;
    const group=row.period+'|'+row.sex,key=group+'|'+row.level+'|'+row.uf;
    if(keys.has(key))return false;
    keys.add(key);
    const g=groups.get(group)||{national:null,sum:0,count:0,status:row.status};
    if(g.status!==row.status)return false;
    if(row.level==='brasil')g.national=row.value;
    else {g.sum+=row.value;g.count++;}
    groups.set(group,g);
  }
  const months=new Map();
  for(const k of groups.keys()){const [m,sx]=k.split('|');months.set(m,(months.get(m)||new Set()).add(sx));}
  return groups.size===rows.length/28&&[...months.values()].every(v=>v.size===2)&&[...groups.values()].every(g=>g.count===27&&g.national!==null&&g.sum===g.national);
}

export function normalizeMarketRegions(payload){
  if(!payload||typeof payload!=='object'||Array.isArray(payload))return null;
  const ufs=new Set('11 12 13 14 15 16 17 21 22 23 24 25 26 27 28 29 31 32 33 35 41 42 43 50 51 52 53'.split(' '));
  const {national,identified,unidentified,states}=payload;
  const count=n=>Number.isSafeInteger(n)&&n>=0;
  if(!count(identified)||!states||typeof states!=='object'||Array.isArray(states)||!Object.entries(states).every(([k,v])=>ufs.has(k)&&count(v)))return null;
  if(Object.values(states).reduce((a,b)=>a+b,0)!==identified)return null;
  if(national===null){return identified===0&&unidentified===null?{national:null,identified,unidentified:null,states:{},complete:false,coverage:null}:null;}
  if(!count(national)||!count(unidentified)||identified+unidentified!==national)return null;
  return {national,identified,unidentified,states,complete:identified===national,coverage:national>0?100*identified/national:null};
}

export function marketRegionUnits(regions,uf,coverageComplete=false){
  if(!regions||regions.national===null)return null;
  if(!uf)return regions.national>0||coverageComplete?regions.national:null;
  if(Object.hasOwn(regions.states,uf))return regions.states[uf]>0||coverageComplete?regions.states[uf]:null;
  return regions.complete&&coverageComplete?0:null;
}

/** Detalhamento só é aceito se fechar exatamente com a categoria e os destinos. */
export function normalizeMarketDetails(payload,regions,sex,period){
  if(!Array.isArray(payload)||!regions||!period)return null;
  const keys=new Set(), states={};let national=0,identified=0;
  const start=Number(period.start.slice(5,7)),end=Number(period.end.slice(5,7));
  const prefix=sex==='F'?'VACMNA':sex==='M'?'VACMNO':null;
  if(!prefix)return null;
  const rows=[];
  for(const row of payload){
    if(!row||typeof row.sku!=='string'||!row.sku.startsWith(prefix)||!Number.isInteger(row.month)||row.month<start||row.month>end)return null;
    const key=row.sku+'|'+row.month;
    if(keys.has(key))return null;keys.add(key);
    const region=normalizeMarketRegions(row);
    if(!region||region.national===null)return null;
    national+=region.national;identified+=region.identified;
    for(const [uf,v] of Object.entries(region.states))states[uf]=(states[uf]||0)+v;
    rows.push({sku:row.sku,name:typeof row.name==='string'&&row.name.trim()?row.name:row.sku,month:row.month,...region});
  }
  if(regions.national===null)return rows.length===0?[]:null;
  if(!rows.length||national!==regions.national||identified!==regions.identified)return null;
  if(Object.keys({...regions.states,...states}).some(k=>(states[k]||0)!==(regions.states[k]||0)))return null;
  return rows;
}
export function aggregateMarketDetails(rows){
  if(!Array.isArray(rows)||!rows.length)return null;
  const states={};let national=0,identified=0;
  for(const row of rows){national+=row.national;identified+=row.identified;for(const [uf,v] of Object.entries(row.states))states[uf]=(states[uf]||0)+v;}
  return normalizeMarketRegions({national,identified,unidentified:national-identified,states});
}
export function marketProducts(details,uf,coverageComplete){
  if(!Array.isArray(details))return [];
  const bySku=new Map();
  for(const row of details){const group=bySku.get(row.sku)||{sku:row.sku,name:row.name,rows:[]};group.rows.push(row);bySku.set(row.sku,group);}
  return [...bySku.values()].map(p=>({...p,regions:aggregateMarketDetails(p.rows),units:marketRegionUnits(aggregateMarketDetails(p.rows),uf,coverageComplete)})).sort((a,b)=>(b.units??-1)-(a.units??-1)||a.sku.localeCompare(b.sku));
}

/** Meses (1-12) com nascimentos no ano, nos dados já salvos. Ano parcial = menos de 12. */
export function marketBirthMonths(rows,year){
  return [...new Set((rows||[]).filter(r=>r.level==='brasil'&&r.period.slice(0,4)===String(year)).map(r=>Number(r.period.slice(5,7))))].sort((a,b)=>a-b);
}

// Ranking de estados: compara cada estado com a média dos próprios estados identificados (vendas ÷ nascimentos).
// Estado com menos de `minUnits` vendas é "base pequena": mostra o valor, mas não entra na ordem principal.
export function rankRegions(rows,minUnits=30){
  const ok=(rows||[]).filter(r=>Number.isFinite(r.units)&&Number.isFinite(r.value)&&r.value>0);
  const u=ok.reduce((s,r)=>s+r.units,0),b=ok.reduce((s,r)=>s+r.value,0);
  const base=b>0&&u>0?u/b:null;
  const out=(rows||[]).map(r=>{
    const has=Number.isFinite(r.units)&&Number.isFinite(r.value)&&r.value>0;
    const rel=has&&base!==null?(r.units/r.value)/base:null;
    return {...r,rel,low:has&&r.units<minUnits};
  });
  const rank=r=>r.rel===null?2:r.low?1:0;
  return out.sort((a,b)=>rank(a)-rank(b)||(b.rel??0)-(a.rel??0)||String(a.name).localeCompare(String(b.name),'pt-BR'));
}

// Série suavizada: acumulado do ano (jan até o mês) e média móvel de 3 meses. Valores em % (vendas ÷ nascimentos),
// como marketRatio. Mês sem venda registrada (units null) não entra na soma; a média móvel exige os 3 meses com dado.
export function smoothMonthly(rows){
  const list=rows||[];
  const has=r=>r&&Number.isFinite(r.units)&&Number.isFinite(r.value)&&r.value>0;
  const pct=(u,b)=>b>0?100*u/b:null;
  return list.map((r,i)=>{
    const upto=list.slice(0,i+1).filter(has);
    const acc=upto.length?pct(upto.reduce((s,x)=>s+x.units,0),upto.reduce((s,x)=>s+x.value,0)):null;
    const w=list.slice(Math.max(0,i-2),i+1);
    const mov=i>=2&&w.every(has)?pct(w.reduce((s,x)=>s+x.units,0),w.reduce((s,x)=>s+x.value,0)):null;
    return {...r,acc,mov};
  });
}

// Aviso de cobertura sempre visível: o índice é piso quando faltam dias importados ou estados sem identificação.
export function coverageWarning(complete,regions,minCoverage=0.9){
  const out=[];
  if(complete!==true)out.push('Histórico de vendas não comprovado: dias sem relatório contam como sem venda, então o índice é um piso.');
  if(regions&&Number.isFinite(regions.coverage)&&regions.coverage<minCoverage)out.push('Só '+Math.round(regions.coverage*100)+'% das unidades têm estado identificado: os índices por estado são parciais.');
  return out.length?out.join(' '):null;
}

// Estados: sigla (mapa), código IBGE (chaves do GA) e região do Brasil.
export const BR_UFS=[['ac','12','N'],['al','27','NE'],['ap','16','N'],['am','13','N'],['ba','29','NE'],['ce','23','NE'],['df','53','CO'],['es','32','SE'],['go','52','CO'],['ma','21','NE'],['mt','51','CO'],['ms','50','CO'],['mg','31','SE'],['pa','15','N'],['pb','25','NE'],['pr','41','S'],['pe','26','NE'],['pi','22','NE'],['rj','33','SE'],['rn','24','NE'],['rs','43','S'],['ro','11','N'],['rr','14','N'],['sc','42','S'],['sp','35','SE'],['se','28','NE'],['to','17','N']].map(([sigla,code,region])=>({sigla,code,region}));
export const BR_REGIONS=[['N','Norte'],['NE','Nordeste'],['CO','Centro-Oeste'],['SE','Sudeste'],['S','Sul']].map(([id,name])=>({id,name}));

// Soma estados por região. Vendas só valem quando TODOS os estados da região têm venda identificada;
// senão o índice compararia vendas parciais com nascimentos completos.
export function regionSummary(rows){
  const byCode=new Map((rows||[]).map(r=>[String(r.code),r]));
  return BR_REGIONS.map(g=>{
    const ufs=BR_UFS.filter(u=>u.region===g.id).map(u=>byCode.get(u.code)).filter(Boolean);
    const births=ufs.reduce((s,r)=>s+(Number.isFinite(r.value)?r.value:0),0);
    const full=ufs.length>0&&ufs.every(r=>Number.isFinite(r.units));
    const units=full?ufs.reduce((s,r)=>s+r.units,0):null;
    return {...g,births,units,index:units!==null&&births>0?100*units/births:null};
  });
}

// Faixa de cor (0 a bins-1) de cada valor, em escala linear entre o menor e o maior; null fica sem faixa.
export function shadeBins(values,bins=5){
  const v=(values||[]).filter(x=>Number.isFinite(x));
  if(!v.length)return (values||[]).map(()=>null);
  const lo=Math.min(...v),hi=Math.max(...v);
  return (values||[]).map(x=>!Number.isFinite(x)?null:hi===lo?bins-1:Math.min(bins-1,Math.floor((x-lo)/(hi-lo)*bins)));
}

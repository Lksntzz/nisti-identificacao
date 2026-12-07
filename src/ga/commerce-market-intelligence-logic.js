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

export function summarizeMarket(records,{year,month=null,sex,level='brasil',uf='',municipality=''}) {
  const rows=records.filter(r=>r.level===level&&r.period.slice(0,4)===String(year)&&(!month||Number(r.period.slice(5,7))===Number(month))&&r.sex===sex&&r.uf===uf&&r.municipality===municipality);
  const total=rows.reduce((sum,r)=>sum+r.value,0), expected=month?1:12;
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
  if(rows.length!==672)throw Error('A gravação desta etapa exige 12 meses, ambos os sexos e todas as UFs.');
  return {year:y,rows};
}

export function marketPeriod(year,month=''){
  if(!/^20\d{2}$/.test(String(year))||(month!==''&&!/^(?:[1-9]|1[0-2])$/.test(String(month))))return null;
  const y=Number(year),m=month===''?0:Number(month);
  return {start:`${y}-${String(m||1).padStart(2,'0')}-01`,end:new Date(Date.UTC(y,m||12,0)).toISOString().slice(0,10)};
}

export function observedMarketRatio(units,population,records){
  return Number.isInteger(records)&&records>0?marketRatio(units,population,true):null;
}

export function validateSinascYear(payload){
  const {year,rows}=payload||{};
  if(!Number.isInteger(year)||year<2000||year>2099||!Array.isArray(rows)||rows.length!==672)return false;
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
  return groups.size===24&&[...groups.values()].every(g=>g.count===27&&g.national!==null&&g.sum===g.national);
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

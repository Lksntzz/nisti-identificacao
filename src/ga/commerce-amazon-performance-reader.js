import readExcelFile from 'read-excel-file/browser';

// Exportação da "Análise personalizada" da Amazon: painel "Vendas e tráfego da página de detalhes", bloco "Por produto child".
// Só lê métricas por produto. Nenhum dado pessoal existe nesse arquivo e nenhum é lido além dos listados.
// O arquivo NÃO traz o ASIN (só o nome); o cruzamento com os anúncios do GA é feito no banco, que nunca adivinha.
// O arquivo também NÃO traz o período: ele é digitado por quem importa (validateAmazonPeriod).
const MAX_BYTES=12*1024*1024, MAX_ROWS=5000;
const REQUIRED=['Nome do produto','Sessões','Unidades pedidas','Receita dos pedidos (R$)'];
const WRONG_BLOCK='Exporte o bloco "Por produto child" da Análise personalizada (painel "Vendas e tráfego da página de detalhes"). Os blocos "parent" e "SKU" não servem.';
const str=v=>String(v??'').trim();
const blank=v=>v===null||v===undefined||str(v)===''||str(v)==='-';

function count(v){
  if(blank(v))return null;
  if(typeof v==='number'){
    if(!Number.isFinite(v)||v<0)throw Error('Número inválido no relatório.');
    return Math.round(v);
  }
  const clean=str(v).replace(/\./g,'').replace(/,/g,'');
  if(!/^\d{1,12}$/.test(clean))throw Error('Número inválido no relatório.');
  return Number(clean);
}
function money(v){
  if(blank(v))return null;
  if(typeof v==='number'){
    if(!Number.isFinite(v)||v<0)throw Error('Valor inválido no relatório.');
    return Math.round(v*100)/100;
  }
  const n=str(v).replace(/^R\$\s*/i,'').replace(/\./g,'').replace(',','.');
  if(!/^\d{1,12}(?:\.\d{1,2})?$/.test(n))throw Error('Valor inválido no relatório.');
  return Number(n);
}
// "Índice de Ofertas em destaque" vem como fração (0,96 = 96%). Acima de 1 já está em %.
function percent(v){
  if(blank(v))return null;
  const n=typeof v==='number'?v:Number(str(v).replace('%','').replace(',','.'));
  if(!Number.isFinite(n)||n<0||n>100)throw Error('Percentual inválido no relatório.');
  return Math.round((n<=1?n*100:n)*100)/100;
}

// Período digitado: datas reais, fim depois do início, no máximo 401 dias e sem datas futuras.
export function validateAmazonPeriod(start,end,today=new Date().toISOString().slice(0,10)){
  if(!start||!end)throw Error('Informe a data inicial e a data final do relatório.');
  for(const d of [start,end])
    if(!/^20\d{2}-\d{2}-\d{2}$/.test(d)||Number.isNaN(Date.parse(d))||new Date(d).toISOString().slice(0,10)!==d)
      throw Error('Data inválida no período do relatório.');
  if(end<start)throw Error('A data final precisa ser igual ou depois do início.');
  if(end>today)throw Error('A data final está no futuro. Use até a data dos dados mais recentes (a Amazon mostra "Dados atualizados em").');
  const days=(Date.parse(end)-Date.parse(start))/86400000+1;
  if(days>401)throw Error('O período do relatório deve ter no máximo 401 dias.');
  return {start,end,days};
}

export function parseAmazonPerformanceSheets(sheets,filename,period){
  const per=period?validateAmazonPeriod(period.start,period.end,period.today):null; // sem período: só leitura, as datas vêm depois
  if(!Array.isArray(sheets)||!sheets.length)throw Error('Planilha vazia.');
  const grid=Array.isArray(sheets[0]?.data)?sheets[0].data:[];
  const head=grid.findIndex(row=>Array.isArray(row)&&REQUIRED.every(c=>row.map(str).includes(c)));
  if(head<0){
    const heads=grid.find(row=>Array.isArray(row)&&row.map(str).includes('Sessões'))||grid.find(row=>Array.isArray(row)&&row.map(str).includes('Nome do produto parent'));
    if(heads)throw Error('Este arquivo não é o bloco por produto (child). '+WRONG_BLOCK);
    throw Error('Não reconheci o relatório de vendas e tráfego da Amazon. '+WRONG_BLOCK);
  }
  const idx=Object.fromEntries(grid[head].map((s,i)=>[str(s),i]));
  const rows=[];
  for(const row of grid.slice(head+1)){
    if(!Array.isArray(row)||!row.some(v=>!blank(v)))continue;
    if(str(row[0])==='Total')continue; // linha de total do próprio relatório
    const take=name=>idx[name]==null?null:row[idx[name]];
    const title=str(take('Nome do produto')).slice(0,300);
    const asin=str(take('ASIN')).toUpperCase();
    if(!title&&!asin)continue;
    if(rows.length>=MAX_ROWS)throw Error('Arquivo excede 5.000 linhas.');
    const item={title,sessions:count(take('Sessões')),page_views:count(take('Visualizações de página')),
      buy_box:percent(take('Índice de Ofertas em destaque')),units:count(take('Unidades pedidas')),
      orders:count(take('Total order items')),revenue:money(take('Receita dos pedidos (R$)'))};
    if(/^[A-Z0-9]{10}$/.test(asin))item.asin=asin;
    rows.push(item);
  }
  if(!rows.length)throw Error('Nenhum produto encontrado no relatório.');
  const sum=key=>rows.reduce((a,r)=>a+(r[key]||0),0);
  if(sum('sessions')===0)throw Error('Este arquivo não tem nenhuma sessão. '+WRONG_BLOCK);
  return {report:{filename:String(filename).slice(0,220),...(per?{start:per.start,end:per.end}:{})},days:per?per.days:null,rows,
    totals:{rows:rows.length,sessions:sum('sessions'),units:sum('units'),revenue:Math.round(sum('revenue')*100)/100}};
}

export async function readAmazonPerformanceFile(file,period){
  if(!file||!/\.xlsx$/i.test(file.name||'')||!Number.isFinite(file.size)||file.size<=0||file.size>MAX_BYTES)
    throw Error('Selecione o arquivo .xlsx exportado da Análise personalizada da Amazon (até 12 MB).');
  const buffer=await file.arrayBuffer();
  const sheets=await readExcelFile(buffer);
  const parsed=parseAmazonPerformanceSheets(sheets,file.name,period);
  const digest=await crypto.subtle.digest('SHA-256',buffer);
  const sha256=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
  return {...parsed,report:{...parsed.report,sha256}};
}

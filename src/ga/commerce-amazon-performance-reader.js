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
  const {start,end,days}=validateAmazonPeriod(period?.start,period?.end,period?.today);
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
  return {report:{filename:String(filename).slice(0,220),start,end},days,rows,
    totals:{rows:rows.length,sessions:sum('sessions'),units:sum('units'),revenue:Math.round(sum('revenue')*100)/100}};
}

// ---- Relatório antigo (CSV) --------------------------------------------------------------------------------------
// "Relatórios comerciais → Vendas e tráfego da página de detalhes por produto child" (a Amazon vai desativar até o fim de 2026).
// Mesmos dados do xlsx, com ASIN e títulos, mas números em dois formatos no mesmo arquivo: contagens e % em padrão
// americano ("10,415" e "99.99%") e dinheiro em padrão brasileiro ("R$ 10.014,90"). Também não traz o período.
const LEGACY_REQUIRED=['ASIN (child)','Título','Sessões - Total','Unidades pedidas','Vendas de produtos pedidos'];
const LEGACY_WRONG='Exporte o relatório "Vendas e tráfego da página de detalhes por produto child" (Relatórios comerciais → Por código ASIN) com o botão "Fazer download (.csv)".';

// Leitor de CSV (aspas, vírgula dentro de aspas, quebra de linha dentro de aspas). Devolve linhas de textos.
export function parseCsvText(text){
  const src=String(text??'').replace(/^\uFEFF/,'');
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<src.length;i++){
    const ch=src[i];
    if(quoted){
      if(ch==='"'){if(src[i+1]==='"'){cell+='"';i++;}else quoted=false;}
      else cell+=ch;
    }else if(ch==='"')quoted=true;
    else if(ch===','){row.push(cell);cell='';}
    else if(ch==='\n'||ch==='\r'){
      if(ch==='\r'&&src[i+1]==='\n')i++;
      row.push(cell);cell='';
      if(row.some(v=>v!==''))rows.push(row);
      row=[];
    }else cell+=ch;
  }
  if(quoted)throw Error('O arquivo CSV está incompleto (aspas abertas).');
  row.push(cell);
  if(row.some(v=>v!==''))rows.push(row);
  return rows;
}
function legacyCount(v){
  if(blank(v))return null;
  const t=str(v);
  if(!/^(?:\d{1,3}(?:,\d{3})+|\d{1,12})$/.test(t))throw Error('Número inválido no relatório.');
  return Number(t.replace(/,/g,''));
}
function legacyPercent(v){
  if(blank(v))return null;
  const t=str(v).replace('%','');
  if(!/^\d{1,3}(?:\.\d{1,4})?$/.test(t)||Number(t)>100)throw Error('Percentual inválido no relatório.');
  return Math.round(Number(t)*100)/100;
}
export function parseAmazonLegacyCsv(text,filename,period){
  const {start,end,days}=validateAmazonPeriod(period?.start,period?.end,period?.today);
  const grid=parseCsvText(text);
  if(!grid.length)throw Error('Arquivo vazio.');
  const head=grid.findIndex(row=>LEGACY_REQUIRED.every(c=>row.map(str).includes(c)));
  if(head<0)throw Error('Não reconheci o relatório de vendas e tráfego da Amazon. '+LEGACY_WRONG);
  const idx=Object.fromEntries(grid[head].map((s,i)=>[str(s),i]));
  const col=(...names)=>{const n=names.find(x=>idx[x]!=null);return n==null?null:idx[n];};
  const iBuy=col('Porcentagem de Ofertas em destaque','Porcentagem de ofertas em destaque'),iPv=col('Visualizações da página - Total'),iOrd=col('Total de itens do pedido');
  const rows=[];
  for(const row of grid.slice(head+1)){
    if(!row.some(v=>!blank(v)))continue;
    const title=str(row[idx['Título']]).slice(0,300);
    const asin=str(row[idx['ASIN (child)']]).toUpperCase();
    if(!title&&!asin)continue;
    if(rows.length>=MAX_ROWS)throw Error('Arquivo excede 5.000 linhas.');
    const item={title,sessions:legacyCount(row[idx['Sessões - Total']]),page_views:iPv==null?null:legacyCount(row[iPv]),
      buy_box:iBuy==null?null:legacyPercent(row[iBuy]),units:legacyCount(row[idx['Unidades pedidas']]),
      orders:iOrd==null?null:legacyCount(row[iOrd]),revenue:money(row[idx['Vendas de produtos pedidos']])};
    if(/^[A-Z0-9]{10}$/.test(asin))item.asin=asin;
    rows.push(item);
  }
  if(!rows.length)throw Error('Nenhum produto encontrado no relatório.');
  const sum=key=>rows.reduce((a,r)=>a+(r[key]||0),0);
  if(sum('sessions')===0)throw Error('Este arquivo não tem nenhuma sessão. '+LEGACY_WRONG);
  return {report:{filename:String(filename).slice(0,220),start,end},days,rows,
    totals:{rows:rows.length,sessions:sum('sessions'),units:sum('units'),revenue:Math.round(sum('revenue')*100)/100}};
}

export async function readAmazonPerformanceFile(file,period){
  const isCsv=/\.csv$/i.test(file?.name||''),isXlsx=/\.xlsx$/i.test(file?.name||'');
  if(!file||(!isCsv&&!isXlsx)||!Number.isFinite(file.size)||file.size<=0||file.size>MAX_BYTES)
    throw Error('Selecione o arquivo exportado da Amazon: .xlsx da Análise personalizada ou .csv do relatório comercial antigo (até 12 MB).');
  const buffer=await file.arrayBuffer();
  const parsed=isCsv?parseAmazonLegacyCsv(new TextDecoder('utf-8').decode(buffer),file.name,period)
    :parseAmazonPerformanceSheets(await readExcelFile(buffer),file.name,period);
  const digest=await crypto.subtle.digest('SHA-256',buffer);
  const sha256=[...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('');
  return {...parsed,report:{...parsed.report,sha256}};
}

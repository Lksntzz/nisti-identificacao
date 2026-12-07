import React, { useEffect, useMemo, useState } from 'react';
import {
  approveCommerceNewRows,
  approveCommerceProbableRows,
  commitCommerceImport,
  decideCommerceImportRow,
  deleteCommerceImport,
  getCommerceImport,
  getCommerceImportRows,
  getCommerceCatalogYearTargets,
  decideCommerceCatalogYear,
  listCommerceImports,
  listCommerceSalesImports,
  stageCommerceSalesWorkbook,
  reprocessShopeeSalesFinance,
  stageCommerceWorkbook,
  retryCommerceImportReconciliation,
  syncCommerceListingStatuses
} from './commerce-import-client.js';
import { readCommerceSalesXlsx } from './commerce-sales-import-reader.js';
import CommerceShopeeAdsImport from './commerce-shopee-ads-import.jsx';
import CommerceShopeeAftercareImport from './commerce-shopee-aftercare-import.jsx';
import CommercePerformanceImport from './commerce-performance-import.jsx';
import { readCommerceXlsx } from './commerce-xlsx-reader.js';
import { attestShopeeActiveExport } from './commerce-shopee-sales-info.js';
import './commerce-import-center.css';
import { maskMoney } from './commerce-privacy.js';
import AmazonSalesImport from './commerce-amazon-import.jsx';

const CATALOG_PLATFORMS = [
  ['SHOPEE', 'Shopee'],
  ['MERCADO_LIVRE', 'Mercado Livre'],
  ['AMAZON', 'Amazon'],
  ['SHEIN', 'Shein'],
  ['LOJA_INTEGRADA', 'Loja Integrada'],
  ['KWAI', 'Kwai'],
  ['TIKTOK', 'TikTok'],
  ['ALIEXPRESS', 'AliExpress'],
  ['MAGALU', 'Magalu']
];

const SALES_PLATFORMS = [
  ['SHOPEE', 'Shopee'],
  ['ML_NOVO', 'Mercado Livre Novo'],
  ['ML_ANTIGO', 'Mercado Livre Antigo'],
  ['AMAZON', 'Amazon (relatório de pedidos)']
];

// Quadro de Importações (GA-033): abre a janela já na plataforma da célula clicada.
const startCatalogPlatform = p => (p === 'ML_NOVO' || p === 'ML_ANTIGO') ? 'MERCADO_LIVRE' : (CATALOG_PLATFORMS.some(([v]) => v === p) ? p : 'SHOPEE');
const startCatalogAccount = p => p === 'ML_NOVO' ? 'NOVO' : p === 'ML_ANTIGO' ? 'ANTIGO' : '';

const PENDING_SALES_PLATFORMS = [
  ['TIKTOK', 'TikTok Shop — aguardando modelo de relatório']
];

const STATUS_LABELS = {
  UPLOADED: 'Enviado',
  STAGED: 'Preparado',
  PARSED: 'Processado',
  REVIEW: 'Precisa revisão',
  COMMITTED: 'Concluído',
  FAILED: 'Falhou',
  PENDING: 'Pendente',
  MATCHED: 'Vinculado',
  PROBABLE: 'Provável',
  NEW_PRODUCT: 'Produto novo',
  CONFLICT: 'Conflito',
  INVALID: 'Inválido',
  IGNORED: 'Ignorado'
};

function brNumber(value) {
  return new Intl.NumberFormat('pt-BR').format(Number(value || 0));
}

function brCurrency(value) {
  return maskMoney(new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(Number(value || 0)));
}

function brDate(value) {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Sao_Paulo',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(value));
  } catch {
    return '—';
  }
}

function platformLabel(code, sales = false) {
  const source = sales ? SALES_PLATFORMS : CATALOG_PLATFORMS;
  return source.find(([value]) => value === code)?.[1] || code || '—';
}

function StatusPill({ value }) {
  const status = String(value || 'PENDING').toUpperCase();
  const tone = status === 'COMMITTED' || status === 'MATCHED'
    ? 'ok'
    : ['FAILED', 'CONFLICT', 'INVALID'].includes(status)
      ? 'danger'
      : ['REVIEW', 'PROBABLE', 'NEW_PRODUCT', 'PENDING', 'STAGED'].includes(status)
        ? 'warn'
        : 'neutral';

  return <span className={`import-center-status ${tone}`}>{STATUS_LABELS[status] || status}</span>;
}

function ModeIcon({ type }) {
  if (type === 'sales') {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 19V5" />
        <path d="M4 19h16" />
        <path d="m7 15 4-5 3 3 5-7" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 7h14v13H5z" />
      <path d="M8 7V5a4 4 0 0 1 8 0v2" />
      <path d="M9 11h6" />
    </svg>
  );
}

function Step({ number, title, subtitle, children, complete = false, className = '' }) {
  return (
    <section className={`import-center-step ${complete ? 'complete' : ''} ${className}`.trim()}>
      <div className="import-center-step-index">{complete ? '✓' : number}</div>
      <div className="import-center-step-body">
        <div className="import-center-step-heading">
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {children}
      </div>
    </section>
  );
}

function FileDrop({ file, accept, disabled, onChange, hint, onClear }) {
  const shortName = file?.name && file.name.length > 44
    ? file.name.slice(0, 27) + '…' + file.name.slice(-14)
    : file?.name;
  const sizeText = file ? (file.size / 1024 / 1024 >= 1
    ? (file.size / 1024 / 1024).toFixed(1) + ' MB'
    : Math.max(1, Math.ceil(file.size / 1024)) + ' KB') : '';
  return (
    <div className="import-center-file-wrapper">
      <label className={`import-center-file ${disabled ? 'disabled' : ''}`}
        title={file?.name || 'Selecionar planilha'}>
        <input type="file" accept={accept} disabled={disabled}
          onChange={event => { onChange(event); event.target.value = ''; }}
          aria-label={file ? 'Trocar arquivo ' + file.name : 'Selecionar planilha'} />
        <span className="import-center-file-icon">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 16V4" />
            <path d="m7 9 5-5 5 5" />
            <path d="M5 20h14" />
          </svg>
        </span>
        <strong className="import-center-filename">{shortName || 'Selecionar planilha .xlsx'}</strong>
        <small>{file ? sizeText + ' · Clique para trocar o arquivo' : hint}</small>
      </label>
      {file && onClear && <button type="button" className="import-center-file-remove"
        disabled={disabled} onClick={onClear}>Remover arquivo</button>}
    </div>
  );
}


function StatCard({ label, value, tone = 'blue' }) {
  return (
    <div className={`import-center-stat ${tone}`}>
      <span className="import-center-stat-dot" />
      <div>
        <strong>{value}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}

function CatalogPreview({ parsed }) {
  const s = parsed?.summary || {};
  return (
    <div className={`import-center-preview ${parsed ? '' : 'empty'}`}>
      <StatCard label="Linhas reconhecidas" value={parsed ? brNumber(s.accepted_rows) : '—'} tone="blue" />
      <StatCard label="Prontas" value={parsed ? brNumber(s.ready_rows) : '—'} tone="green" />
      <StatCard label="Revisar" value={parsed ? brNumber(s.review_rows) : '—'} tone="amber" />
      <StatCard label="Inválidas" value={parsed ? brNumber(s.invalid_rows) : '—'} tone="red" />
      {parsed?.format === 'SHOPEE_SALES_INFO' && <div className="import-center-shopee-stats">
        <strong>Exportação oficial Shopee reconhecida</strong>
        <span>{brNumber(s.listing_count)} anúncios · {brNumber(s.variation_count)} registros de variações</span>
        <small>{brNumber(s.missing_sku_rows)} registros sem SKU seguro. Serão apresentados para revisão, sem vínculo automático.</small>
      </div>}
    </div>
  );
}

function SalesPreview({ parsed }) {
  const s = parsed?.summary || {};
  return (
    <div className={`import-center-preview ${parsed ? '' : 'empty'}`}>
      <StatCard label="Pedidos líquidos" value={parsed ? brNumber(s.net_orders) : '—'} tone="blue" />
      <StatCard label="Unidades" value={parsed ? brNumber(s.units) : '—'} tone="green" />
      <StatCard label="Faturamento" value={parsed ? brCurrency(s.product_revenue) : '—'} tone="amber" />
      <StatCard label="Dias com vendas"
        value={parsed ? brNumber(s.period_count) : '—'} tone="purple" />
      {s.package_items_recovered != null && (
        <div className="import-center-sales-validation" role="status">
          <div className="import-center-validation-head">
            <strong>Relatório Mercado Livre validado</strong>
            <span>{brNumber(s.accepted_sales_rows)} itens · {brNumber(s.package_summaries)} pacotes conferidos</span>
          </div>
          {s.source_warning && <p className="import-center-validation-warning">
            Aviso do Mercado Livre: alguns dados podem estar indisponíveis. Confira os totais antes de importar.
          </p>}
          <details className="import-center-validation-details">
            <summary>Ver critérios de validação</summary>
            <div>
              <p>{brNumber(s.package_items_recovered)} itens tiveram a receita recuperada pelo preço unitário verificado.</p>
              <p>Receita bruta dos produtos, sem frete e tarifas. Resumos de pacotes, cancelamentos e reembolsos não são somados duas vezes.</p>
            </div>
          </details>
        </div>
      )}
    </div>
  );
}

function ProgressBlock({ progress, text, disabledText = 'Aguardando arquivo…' }) {
  const total = Number(progress?.total || 0);
  const completed = Number(progress?.completed || 0);
  let percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  if (progress?.phase === 'done') percent = 100;
  if (progress?.phase === 'reconcile') percent = Math.min(95, Math.max(percent, 90));
  if (progress?.phase === 'commit') percent = Math.max(percent, 90);
  if (progress?.phase === 'failed') percent = 0;
  if (progress?.phase === 'finalize' || progress?.phase === 'summary') percent = Math.max(percent, 75);

  return (
    <div className="import-center-progress-block">
      <div className="import-center-progress-top">
        <strong>{percent}%</strong>
        <span>{text || disabledText}</span>
      </div>
      <div className="import-center-progress-track">
        <span style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

function ImportHistory({ mode, items, loading, onOpen, onRefresh, onDelete, deletingId }) {
  return (
    <section className="import-center-side-card import-center-history">
      <div className="import-center-side-head">
        <div>
          <span className="import-center-side-icon">◷</span>
          <strong>Últimas importações</strong>
        </div>
        <button type="button" onClick={onRefresh} disabled={loading}>Atualizar</button>
      </div>

      {loading ? <div className="import-center-side-empty">Carregando histórico…</div> : (
        <div className="import-center-history-list">
          {items.slice(0, 10).map(item => {
            const content = (
              <>
                <span className="import-center-history-file">▤</span>
                <div className="import-center-history-copy">
                  <strong>#{item.id} · {mode === 'sales' ? platformLabel(item.platform_code, true) : item.marketplace_name}</strong>
                  <span>{item.source_filename || 'Arquivo sem nome'}</span>
                </div>
                <StatusPill value={item.status} />
                <small>{brDate(item.created_at)}</small>
              </>
            );

            return mode === 'catalog' ? (
              <div key={item.id} className="import-center-history-row import-center-history-actions">
                <button type="button" className="import-center-history-open"
                  disabled={Boolean(deletingId)} onClick={() => onOpen?.(item)}
                  aria-label={`Abrir lote #${item.id}`}>
                  {content}
                </button>
                {item.status !== 'COMMITTED' && (
                  <button type="button" className="import-center-delete-btn"
                    disabled={Boolean(deletingId)}
                    aria-label={`Apagar importação #${item.id}`}
                    title="Apagar somente o lote de importação, sem excluir produtos ou anúncios"
                    onClick={() => onDelete?.(item)}>
                    {deletingId === item.id ? 'Apagando…' : 'Apagar'}
                  </button>
                )}
              </div>
            ) : (
              <div key={item.id} className="import-center-history-row static">
                {content}
              </div>
            );
          })}
          {!items.length && <div className="import-center-side-empty">Nenhuma importação registrada.</div>}
        </div>
      )}
    </section>
  );
}

function ImportSummary({ mode, history, batch }) {
  const latest = history?.[0] || null;
  const platform = mode === 'sales'
    ? platformLabel(latest?.platform_code, true)
    : (latest?.marketplace_name || '—');
  const pending = mode === 'catalog'
    ? Number(batch?.unresolved_count ?? latest?.unresolved_count ?? 0)
    : 0;

  return (
    <section className="import-center-side-card import-center-summary">
      <div className="import-center-side-head">
        <div>
          <span className="import-center-side-icon">▥</span>
          <strong>Resumo</strong>
        </div>
      </div>

      <dl>
        <div>
          <dt>Última importação</dt>
          <dd>{latest ? `#${latest.id} · ${platform}` : 'Nenhuma'}</dd>
        </div>
        <div>
          <dt>Última atualização</dt>
          <dd>{latest ? brDate(latest.completed_at || latest.imported_at || latest.created_at) : '—'}</dd>
        </div>
        <div>
          <dt>Status atual</dt>
          <dd>{latest ? <StatusPill value={latest.status} /> : '—'}</dd>
        </div>
        <div>
          <dt>Pendências abertas</dt>
          <dd className={pending > 0 ? 'pending' : ''}>{mode === 'catalog' ? `${brNumber(pending)} itens` : '—'}</dd>
        </div>
      </dl>
    </section>
  );
}

function CatalogBatchReview({ batch, rows, yearTargets, busy, page, onPageChange, onDecision, onYearDecision, onApproveProbable, onApproveNew, onCommit, onSyncStatuses, onRetryReconcile }) {
  const totalPages = Math.max(1, Math.ceil(Number(batch?.row_count || 0) / 20));
  const rowCount = Number(batch?.row_count || 0);
  const matched = Number(batch?.matched_count || 0);
  const invalid = Number(batch?.invalid_count || 0);
  const ignored = Number(batch?.ignored_count || 0);
  const reviewCount = Math.max(0, rowCount - matched - invalid - ignored);

  return (
    <section className={`import-center-review-card ${batch ? '' : 'empty'}`}>
      <div className="import-center-review-header">
        <div className="import-center-review-title">
          <span className="import-center-step-index">{batch ? '5' : '5'}</span>
          <div>
            <h3>Revisão do lote</h3>
            <p>{batch ? `Lote #${batch.id} · ${batch.marketplace_name}${batch.account_code === 'ANTIGO' ? ' — Conta Antiga' : batch.account_code === 'NOVO' ? ' — Conta Nova' : ''} · ${batch.source_filename}` : 'Confira os itens que precisam de atenção antes de gravar no catálogo.'}</p>
          </div>
        </div>
        {batch && (
          <div className="import-center-review-totals">
            <span>{brNumber(rowCount)} itens</span>
            <small className="green">Prontas: {brNumber(matched)}</small>
            <small className="amber">Revisar: {brNumber(reviewCount)}</small>
            <small className="red">Inválidas: {brNumber(invalid)}</small>
          </div>
        )}
      </div>

      {!batch ? (
        <div className="import-center-review-empty">
          Prepare uma planilha para gerar o lote de revisão.
        </div>
      ) : (
        <>
          <div className="import-center-review-table-wrap">
            <table className="import-center-review-table">
              <thead>
                <tr>
                  <th>Produto</th>
                  <th>SKU</th>
                  <th>Situação</th>
                  <th>Ação</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(row => {
                  const payload = row.normalized_payload || {};
                  const year = yearTargets[row.id];
                  const candidates = Array.isArray(row.candidates) ? row.candidates : [];
                  const duplicateSku = row.status === 'CONFLICT' && row.error_code === 'duplicate_sku_in_batch';
                  const variation = payload.source_variation || '';
                  const variationId = payload.source_variation_id || '';
                  return (
                    <tr key={row.id}>
                      <td>
                        <strong>{payload.product_name || 'Produto sem nome'}</strong>
                        <small>{row.sheet_name} · linha {row.row_number}</small>
                        {(variation || variationId) && <small>Variação: {variation || 'sem nome'}{variationId ? ` · ID ${variationId}` : ''}</small>}
                        {payload.external_listing_id && <small>Anúncio: {payload.external_listing_id}</small>}
                      </td>
                      <td>
                        <code>{payload.sku_primary || payload.sku_secondary || '—'}</code>
                        {year?.suggested_sku && <small className="import-center-pb27-target">NISTI 2027: <code>{year.suggested_sku}</code></small>}
                        {year?.match_state === 'VERIFIED_TARGET' && <small>Correspondência validada no catálogo</small>}
                        {year?.platform_status === 'PENDING_PLATFORM' && <small className="import-center-pb27-warning">Aguardando alteração manual na plataforma</small>}
                        {year?.platform_status === 'CONFIRMED_MANUALLY' && <small className="import-center-pb27-target">Alteração declarada como concluída</small>}
                      </td>
                      <td>
                        <StatusPill value={row.status} />
                        {duplicateSku && <small title="SKU compartilhado por linhas da mesma importação; a capa/variação precisa ser conferida antes do vínculo.">SKU repetido no lote. Conferir capa e variação.</small>}
                        {row.status === 'CONFLICT' && !duplicateSku && row.error_code && <small>Motivo: {row.error_code}</small>}
                      </td>
                      <td>
                        <div className="import-center-row-actions">
                          {['PROBABLE', 'CONFLICT'].includes(row.status) && candidates.slice(0, 1).map(candidate => (
                            <button
                              type="button"
                              className="primary"
                              key={candidate.product_id}
                              disabled={busy}
                              title={`Confirmar manualmente vínculo com ${candidate.product_name || `produto #${candidate.product_id}`}`}
                              onClick={() => onDecision(row.id, 'CONFIRM_PRODUCT', candidate.product_id)}
                            >
                              Conferir vínculo
                            </button>
                          ))}
                          {['NEW_PRODUCT', 'PROBABLE'].includes(row.status) && (
                            <button type="button" disabled={busy} onClick={() => onDecision(row.id, 'CREATE_NEW')}>Criar novo</button>
                          )}
                          {!['MATCHED', 'COMMITTED', 'IGNORED'].includes(row.status) && (
                            <button type="button" className="danger" disabled={busy} onClick={() => onDecision(row.id, 'IGNORE')}>Ignorar</button>
                          )}
                          {batch.status === 'COMMITTED' && year?.match_state === 'VERIFIED_TARGET' && year?.platform_status === 'NOT_REGISTERED' && (
                            <button type="button" disabled={busy} onClick={() => onYearDecision(row.id,'REGISTER_PENDING')}>Registrar PB27 pendente</button>
                          )}
                          {batch.status === 'COMMITTED' && year?.platform_status === 'PENDING_PLATFORM' && (
                            <button type="button" disabled={busy} onClick={() => onYearDecision(row.id,'CONFIRM_PLATFORM')}>Confirmei na plataforma</button>
                          )}
                          {['MATCHED', 'COMMITTED'].includes(row.status) && <span className="import-center-row-done">—</span>}
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!rows.length && (
                  <tr>
                    <td colSpan="4" className="import-center-review-empty-cell">
                      Nenhuma linha pendente neste lote.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <nav className="import-center-review-pages" aria-label="Páginas da revisão">
              <button type="button" disabled={busy || page <= 1} onClick={() => onPageChange(page - 1)}>Anterior</button>
              <span>Página {page} de {totalPages} · {rowCount.toLocaleString('pt-BR')} itens</span>
              <button type="button" disabled={busy || page >= totalPages} onClick={() => onPageChange(page + 1)}>Próxima</button>
            </nav>
          )}
          <div className="import-center-review-footer">
            <div>
              {['PARSED', 'REVIEW'].includes(batch.status) && Number(batch.pending_count || 0) > 0 && (
                <button type="button" className="import-center-primary compact" disabled={busy}
                  onClick={onRetryReconcile}
                  title="Retoma a reconciliação do lote já enviado, sem duplicar registros e sem publicar anúncios.">
                  Retomar comparação ({brNumber(batch.pending_count)} linhas)
                </button>
              )}
              {Number(batch.approvable_probable_count || 0) > 0 && (
                <button type="button" disabled={busy} onClick={onApproveProbable}>
                  Aprovar prováveis ({brNumber(batch.approvable_probable_count)})
                </button>
              )}
              {Number(batch.unapproved_new_count || 0) > 0 && (
                <button type="button" disabled={busy} onClick={onApproveNew}>
                  Aprovar novos ({brNumber(batch.unapproved_new_count)})
                </button>
              )}
            </div>
            {batch.marketplace_code === 'MERCADO_LIVRE' && ['REVIEW', 'PARSED', 'COMMITTED'].includes(batch.status) && (
              <button type="button" disabled={busy} onClick={onSyncStatuses}
                title="Aplica apenas os status explicitamente informados no Excel. Não altera SKUs nem vínculos e não desativa anúncios ausentes.">
                Atualizar status dos anúncios
              </button>
            )}
            <button
              type="button"
              className="import-center-primary compact"
              disabled={busy || !batch.can_commit || batch.status === 'COMMITTED'}
              onClick={onCommit}
            >
              {batch.status === 'COMMITTED' ? 'Importação concluída' : 'Confirmar no catálogo'}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

const IMPORT_MODES=['catalog','sales','ads','aftercare','performance'];
const STANDALONE_MODES=['ads','aftercare','performance'];
export default function CommerceImportCenter({ embedded = false, initialMode = null, initialPlatform = null, hideModeSelector = false, onSalesChanged, onCatalogChanged }) {
  const [mode, setMode] = useState(IMPORT_MODES.includes(initialMode) ? initialMode : embedded ? '' : 'catalog');
  const [showHistory, setShowHistory] = useState(false);

  const [catalogPlatform, setCatalogPlatform] = useState(startCatalogPlatform(initialPlatform));
  const [catalogAccount, setCatalogAccount] = useState(startCatalogAccount(initialPlatform));
  const [catalogFile, setCatalogFile] = useState(null);
  const [catalogParsed, setCatalogParsed] = useState(null);
  const [shopeeActiveConfirmed, setShopeeActiveConfirmed] = useState(false);
  const [catalogReading, setCatalogReading] = useState(false);
  const [catalogImporting, setCatalogImporting] = useState(false);
  const [catalogProgress, setCatalogProgress] = useState(null);
  const [catalogHistory, setCatalogHistory] = useState([]);
  const [catalogHistoryLoading, setCatalogHistoryLoading] = useState(false);
  const [catalogBatch, setCatalogBatch] = useState(null);
  const [catalogRows, setCatalogRows] = useState([]);
  const [catalogYearTargets, setCatalogYearTargets] = useState({});
  const [catalogPage, setCatalogPage] = useState(1);
  const [catalogBusy, setCatalogBusy] = useState(false);
  const [deletingCatalogId, setDeletingCatalogId] = useState(null);

  const [salesPlatform, setSalesPlatform] = useState(SALES_PLATFORMS.some(([v]) => v === initialPlatform) ? initialPlatform : 'SHOPEE');
  const [salesFile, setSalesFile] = useState(null);
  const [salesParsed, setSalesParsed] = useState(null);
  const [salesReading, setSalesReading] = useState(false);
  const [salesImporting, setSalesImporting] = useState(false);
  const [salesProgress, setSalesProgress] = useState(null);
  const [salesHistory, setSalesHistory] = useState([]);
  const [salesHistoryLoading, setSalesHistoryLoading] = useState(false);

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function refreshCatalogHistory() {
    setCatalogHistoryLoading(true);
    try {
      const result = await listCommerceImports({ limit: 30, offset: 0 });
      setCatalogHistory(Array.isArray(result?.items) ? result.items : []);
    } catch (err) {
      setError(err.message || 'Não foi possível carregar o histórico do catálogo.');
    } finally {
      setCatalogHistoryLoading(false);
    }
  }

  async function handleDeleteCatalogImport(item) {
    if (!item?.id || deletingCatalogId || item.status === 'COMMITTED') return;
    const confirmed = window.confirm(
      `Apagar a importação #${item.id} (${item.source_filename || 'sem nome'})?\n\n` +
      'Serão excluídos somente o lote e suas linhas de revisão. Produtos, anúncios e vendas não serão apagados. Esta ação não pode ser desfeita.'
    );
    if (!confirmed) return;
    setDeletingCatalogId(item.id);
    setError('');
    setMessage('');
    try {
      await deleteCommerceImport(item.id);
      if (Number(catalogBatch?.id) === Number(item.id)) {
        setCatalogBatch(null);
        setCatalogRows([]);
        setCatalogYearTargets({});
        setCatalogPage(1);
      }
      await refreshCatalogHistory();
      setMessage(`Importação #${item.id} apagada. Os produtos e anúncios foram preservados.`);
    } catch (err) {
      setError(err.message || 'Não foi possível apagar a importação.');
    } finally {
      setDeletingCatalogId(null);
    }
  }

  async function refreshSalesHistory() {
    setSalesHistoryLoading(true);
    try {
      const result = await listCommerceSalesImports({ limit: 30, offset: 0 });
      setSalesHistory(Array.isArray(result?.items) ? result.items : []);
    } catch (err) {
      setError(err.message || 'Não foi possível carregar o histórico de vendas.');
    } finally {
      setSalesHistoryLoading(false);
    }
  }

  async function openCatalogBatch(batchId, page = catalogPage) {
    setCatalogBusy(true);
    setError('');
    try {
      const [batch, rowsResult, targetResult] = await Promise.all([
        getCommerceImport(batchId),
        getCommerceImportRows(batchId, { limit: 20, offset: (page - 1) * 20 }),
        getCommerceCatalogYearTargets(batchId)
      ]);
      setCatalogYearTargets(Object.fromEntries((targetResult?.items || []).map(item => [item.import_row_id, item])));
      setCatalogPage(page);
      setCatalogBatch(batch);
      setCatalogRows(Array.isArray(rowsResult?.items) ? rowsResult.items : []);
    } catch (err) {
      setError(err.message || 'Não foi possível abrir o lote.');
    } finally {
      setCatalogBusy(false);
    }
  }

  useEffect(() => {
    if (!embedded || showHistory) {
      refreshCatalogHistory();
      refreshSalesHistory();
    }
  }, [embedded, showHistory]);

  async function handleCatalogFile(event) {
    const file = event.target.files?.[0] || null;
    setCatalogFile(file);
    setCatalogParsed(null);
    setShopeeActiveConfirmed(false);
    setCatalogBatch(null);
    setCatalogRows([]);
    setCatalogYearTargets({});
    setCatalogPage(1);
    setCatalogProgress(null);
    setError('');
    setMessage('');
    if (!file) return;

    setCatalogReading(true);
    try {
      setCatalogParsed(await readCommerceXlsx(file, catalogPlatform, catalogPlatform === 'MERCADO_LIVRE' ? catalogAccount : null));
    } catch (err) {
      setError(err.message || 'Não foi possível validar a planilha.');
    } finally {
      setCatalogReading(false);
    }
  }

  async function handleCatalogImport() {
    if (!catalogParsed) return;
    if (catalogParsed.format === 'SHOPEE_SALES_INFO' && !shopeeActiveConfirmed) {
      setError('Confirme que a exportação da Shopee contém somente os anúncios ativos.');
      return;
    }
    if (catalogParsed.marketplace === 'MERCADO_LIVRE' && !['ANTIGO','NOVO'].includes(catalogParsed.account_code)) {
      setError('Selecione a conta de origem antes de preparar a importação.');
      return;
    }
    setCatalogImporting(true);
    setError('');
    setMessage('');
    try {
      const source = catalogParsed.format === 'SHOPEE_SALES_INFO'
        ? attestShopeeActiveExport(catalogParsed) : catalogParsed;
      const result = await stageCommerceWorkbook(source, setCatalogProgress);
      setMessage(result?.reconciled?.automatic_sync && !result.reconciled.automatic_sync.skipped
        ? `Conta ${catalogParsed.account_code === 'ANTIGO' ? 'Antiga' : 'Nova'}: ${brNumber(result.reconciled.automatic_sync.observed_listings || 0)} anúncios ativos sincronizados automaticamente; ${brNumber(result.reconciled.automatic_sync.linked_variation_rows || 0)} vínculos verificados com o Scanner NISTI. SKUs sem identidade segura permanecem sem vínculo, mas visíveis como anúncios ativos.`
        : `Lote #${result.batchId} comparado. Confira o resultado no catálogo.`);
      await Promise.all([refreshCatalogHistory(), openCatalogBatch(result.batchId, 1)]);
      onCatalogChanged?.();
    } catch (err) {
      setCatalogProgress({ phase: 'failed', completed: 0, total: catalogParsed?.rows?.length || 1 });
      if (err.batchId) {
        await Promise.all([refreshCatalogHistory(), openCatalogBatch(err.batchId, 1)]);
        setError(`A comparação do lote #${err.batchId} não terminou. O arquivo continua salvo. Abra o lote no histórico e clique em Retomar comparação. Nenhum anúncio foi alterado.`);
      } else {
        setError(err.message || 'Falha ao preparar a importação do catálogo.');
      }
    } finally {
      setCatalogImporting(false);
    }
  }

  async function handleCatalogRetryReconcile() {
    if (!catalogBatch?.id || !['PARSED', 'REVIEW'].includes(catalogBatch.status)) return;
    setCatalogBusy(true);
    setError('');
    setMessage('');
    try {
      const result = await retryCommerceImportReconciliation(catalogBatch.id);
      setMessage(`Lote #${catalogBatch.id} comparado. ${brNumber(result.matched)} vínculos diretos; os demais continuam em revisão. Nenhum anúncio foi publicado.`);
      await Promise.all([refreshCatalogHistory(), openCatalogBatch(catalogBatch.id, 1)]);
    } catch (err) {
      setError(`Não foi possível retomar o lote #${catalogBatch.id}. Os dados enviados permanecem salvos e os anúncios não foram modificados.`);
    } finally {
      setCatalogBusy(false);
    }
  }

  async function handleCatalogDecision(rowId, action, productId = null) {
    if (!catalogBatch?.id) return;
    setCatalogBusy(true);
    setError('');
    try {
      await decideCommerceImportRow(rowId, action, productId);
      await Promise.all([openCatalogBatch(catalogBatch.id), refreshCatalogHistory()]);
    } catch (err) {
      setError(err.message || 'Não foi possível registrar a decisão.');
    } finally {
      setCatalogBusy(false);
    }
  }

  async function handleCatalogYearDecision(rowId, action) {
    if (!catalogBatch?.id) return;
    setCatalogBusy(true);
    setError('');
    try {
      await decideCommerceCatalogYear(rowId, action);
      await openCatalogBatch(catalogBatch.id, catalogPage);
      setMessage(action === 'REGISTER_PENDING'
        ? 'SKU PB27 registrado como meta interna. Atualize o anúncio manualmente na plataforma.'
        : 'Atualização manual declarada como concluída. O NISTI não altera a plataforma automaticamente.');
    } catch (err) {
      setError(err.message || 'Não foi possível registrar a decisão de atualização.');
    } finally {
      setCatalogBusy(false);
    }
  }

  async function handleApproveProbable() {
    if (!catalogBatch?.id) return;
    setCatalogBusy(true);
    try {
      await approveCommerceProbableRows(catalogBatch.id);
      await Promise.all([openCatalogBatch(catalogBatch.id), refreshCatalogHistory()]);
    } catch (err) {
      setError(err.message || 'Não foi possível aprovar as correspondências prováveis.');
    } finally {
      setCatalogBusy(false);
    }
  }

  async function handleApproveNew() {
    if (!catalogBatch?.id) return;
    setCatalogBusy(true);
    try {
      await approveCommerceNewRows(catalogBatch.id);
      await Promise.all([openCatalogBatch(catalogBatch.id), refreshCatalogHistory()]);
    } catch (err) {
      setError(err.message || 'Não foi possível aprovar os produtos novos.');
    } finally {
      setCatalogBusy(false);
    }
  }

  async function handleCatalogStatusSync() {
    if (!catalogBatch?.id || catalogBatch.marketplace_code !== 'MERCADO_LIVRE') return;
    setCatalogBusy(true);
    setError('');
    try {
      const result = await syncCommerceListingStatuses(catalogBatch.id);
      setMessage(`Conta ${result.account_code === 'ANTIGO' ? 'Antiga' : 'Nova'}: ${brNumber(result.observed_listings)} anúncios observados; ${brNumber(result.created)} registros criados, ${brNumber(result.status_changed)} status atualizados.${result.ambiguous_unassigned ? ' ' + brNumber(result.ambiguous_unassigned) + ' anúncio(s) aguardam revisão de conta.' : ''} Nenhum SKU foi modificado.`);
      await Promise.all([openCatalogBatch(catalogBatch.id), refreshCatalogHistory()]);
      onCatalogChanged?.();
    } catch (err) {
      setError(err.message || 'Não foi possível atualizar os status dos anúncios.');
    } finally {
      setCatalogBusy(false);
    }
  }

  async function handleCatalogCommit() {
    if (!catalogBatch?.id || !catalogBatch.can_commit) return;
    setCatalogBusy(true);
    setError('');
    try {
      const result = await commitCommerceImport(catalogBatch.id);
      setMessage(`Lote #${catalogBatch.id} concluído com ${brNumber(result?.committed_rows || result?.batch?.committed_row_count || 0)} linha(s).`);
      await Promise.all([openCatalogBatch(catalogBatch.id), refreshCatalogHistory()]);
      onCatalogChanged?.();
    } catch (err) {
      setError(err.message || 'Não foi possível confirmar a importação.');
    } finally {
      setCatalogBusy(false);
    }
  }

  async function handleSalesFile(event) {
    const file = event.target.files?.[0] || null;
    setSalesFile(file);
    setSalesParsed(null);
    setSalesProgress(null);
    setError('');
    setMessage('');
    if (!file) return;

    setSalesReading(true);
    try {
      setSalesParsed(await readCommerceSalesXlsx(file, salesPlatform));
    } catch (err) {
      setError(err.message || 'Não foi possível validar o relatório de vendas.');
    } finally {
      setSalesReading(false);
    }
  }

  async function handleSalesImport() {
    if (!salesParsed) return;
    setSalesImporting(true);
    setError('');
    setMessage('');
    try {
      const result = await stageCommerceSalesWorkbook(salesParsed, setSalesProgress);
      const outcome = result?.result || {};
      if (outcome.status === 'WAITING_PARTS') {
        const missing = Array.isArray(outcome.missing_parts) ? outcome.missing_parts.join(', ') : '';
        setMessage(`Parte recebida (${outcome.parts_received || '?'} de ${outcome.parts_expected || '?'}). Aguardando as demais partes${missing ? ': ' + missing : ''}. Nenhuma venda foi consolidada ainda.`);
      } else {
        const rebuilt = Array.isArray(outcome.rebuilt_months) && outcome.rebuilt_months.length
          ? ` Meses recalculados: ${outcome.rebuilt_months.join(', ')}.` : '';
        const keptReason = { PARTIAL_DAY: 'dia parcial: já existe o dia completo salvo', STALE_FILE: 'arquivo mais antigo que o dado já salvo' };
        const kept = Array.isArray(outcome.kept_days) && outcome.kept_days.length
          ? ` ${outcome.kept_days.length} dia(s) já salvos foram mantidos: ${outcome.kept_days.map(item => `${item.date} (${keptReason[item.reason] || 'mantido'})`).join('; ')}.` : '';
        const gaps = Array.isArray(outcome.days_without_records) && outcome.days_without_records.length
          ? ` Atenção: ${outcome.days_without_records.length} dia(s) dentro do período não têm nenhum registro no arquivo (${outcome.days_without_records.slice(0, 8).join(', ')}${outcome.days_without_records.length > 8 ? '…' : ''}). Isso não prova que não houve venda: o arquivo pode estar filtrado ou incompleto. Nada foi apagado nem zerado nesses dias.` : '';
        setMessage(`Vendas importadas. Snapshot #${outcome.snapshot_id || '—'} atualizado.${rebuilt}${kept}${gaps}`);
        onSalesChanged?.();
      }
      setSalesFile(null);
      setSalesParsed(null);
      setSalesProgress(null);
      await refreshSalesHistory();
    } catch (err) {
      setSalesProgress(current => current ? {...current, phase: 'failed'} : null);
      setError(err?.status === 429
        ? 'O servidor limitou as requisições. Aguarde alguns instantes; a importação não foi confirmada.'
        : err.message || 'Falha ao importar as vendas.');
    } finally {
      setSalesImporting(false);
    }
  }

  async function handleSalesFinanceOnly() {
    // This operation never stages or commits product sales. It only restores
    // verified Shopee order fees from the EXACT already-imported workbook.
    if (salesPlatform !== 'SHOPEE' || salesImporting || salesReading) return;
    if (!salesParsed || !Array.isArray(salesParsed.finance_month_rows)
      || !salesParsed.finance_month_rows.length) {
      setError('Este Excel não possui comissões e taxas Shopee reconhecíveis. Selecione o arquivo original já importado.');
      return;
    }
    setSalesImporting(true);
    setError('');
    setMessage('');
    setSalesProgress(null);
    try {
      const response = await reprocessShopeeSalesFinance(salesParsed,setSalesProgress);
      const result = response?.result || {};
      if (result.status === 'WAITING_PARTS') {
        setMessage('Taxas recebidas. Este relatório pertence a uma exportação dividida: selecione também as demais partes originais para concluir a conciliação, sem reimportar vendas.');
      } else if (result.status === 'COMMITTED') {
        setMessage('Taxas recuperadas em '+Number(result.finance_months || 0)+' mês(es). Os pedidos, produtos do Scanner e valores de vendas permanecem inalterados.');
        onSalesChanged?.();
      } else {
        throw new Error('O banco não confirmou a conciliação financeira.');
      }
      setSalesFile(null);
      setSalesParsed(null);
      setSalesProgress(null);
    } catch (err) {
      setSalesProgress(current => current ? {...current, phase:'failed'} : null);
      setError(err.message || 'Não foi possível recuperar as taxas da Shopee.');
    } finally {
      setSalesImporting(false);
    }
  }

  const catalogProgressText = useMemo(() => {
    if (!catalogProgress) return '';
    const labels = {
      create: 'Criando lote',
      upload: 'Enviando dados',
      finalize: 'Validando arquivo',
      reconcile: 'Comparando com o catálogo',
      failed: 'Comparação interrompida; lote salvo para retomada',
      done: 'Pronto para revisão'
    };
    return labels[catalogProgress.phase] || 'Processando';
  }, [catalogProgress]);

  const salesProgressText = useMemo(() => {
    if (!salesProgress) return '';
    const labels = {
      create: 'Criando lote',
      upload: 'Enviando vendas',
      summary: 'Consolidando períodos',
      listings: 'Conferindo vendas por ID de anúncio',
      'daily-sku': 'Salvando datas reais e SKUs dos pedidos Shopee',
      finance: 'Conferindo descontos e taxas por pedido, sem alterar vendas',
      commit: 'Atualizando painel',
      failed: 'Importação interrompida · não confirmada',
      done: 'Concluído'
    };
    return labels[salesProgress.phase] || 'Processando';
  }, [salesProgress]);

  const history = mode === 'catalog' ? catalogHistory : salesHistory;
  const historyLoading = mode === 'catalog' ? catalogHistoryLoading : salesHistoryLoading;

  return (
    <div className={`import-center${embedded ? ' import-center-embedded' : ''}`}>
      {embedded && !hideModeSelector && <p className="import-center-embedded-intro">Selecione primeiro o tipo de relatório. Depois escolha a plataforma e envie a planilha exportada.</p>}
      {!hideModeSelector && <div className="import-center-mode-grid" aria-label="Tipo de importação">
        <button type="button" className={mode === 'catalog' ? 'active' : ''}
          disabled={catalogImporting || salesImporting || catalogReading || salesReading}
          onClick={() => { setMode('catalog'); setError(''); setMessage(''); }}>
          <span className="import-center-mode-icon"><ModeIcon type="catalog" /></span>
          <strong>Produtos e anúncios</strong>
          <small>Importar catálogo de anúncios ativos</small>
        </button>
        <button type="button" className={mode === 'sales' ? 'active' : ''}
          disabled={catalogImporting || salesImporting || catalogReading || salesReading}
          onClick={() => { setMode('sales'); setError(''); setMessage(''); }}>
          <span className="import-center-mode-icon"><ModeIcon type="sales" /></span>
          <strong>Vendas</strong>
          <small>Importar vendas, pedidos e faturamento</small>
        </button>
        <button type="button" className={mode === 'ads' ? 'active' : ''}
          disabled={catalogImporting || salesImporting || catalogReading || salesReading}
          onClick={() => {setMode('ads');setError('');setMessage('');}}>
          <span className="import-center-mode-icon" aria-hidden="true">ADS</span>
          <strong>Shopee Ads</strong>
          <small>Importar desempenho de anúncios CPC</small>
        </button>
        <button type="button" className={mode === 'aftercare' ? 'active' : ''}
          disabled={catalogImporting || salesImporting || catalogReading || salesReading}
          onClick={() => {setMode('aftercare');setError('');setMessage('');}}>
          <span className="import-center-mode-icon" aria-hidden="true">↩</span>
          <strong>Pós-venda Shopee</strong>
          <small>Devoluções e reembolsos por SKU</small>
        </button>
        <button type="button" className={mode === 'performance' ? 'active' : ''}
          disabled={catalogImporting || salesImporting || catalogReading || salesReading}
          onClick={() => {setMode('performance');setError('');setMessage('');}}>
          <span className="import-center-mode-icon" aria-hidden="true">↗</span>
          <strong>Desempenho</strong>
          <small>Visitas, vendas e conversão por anúncio</small>
        </button>
      </div>}
      {mode==='ads'&&<CommerceShopeeAdsImport/>}
      {mode==='aftercare'&&<CommerceShopeeAftercareImport/>}
      {mode==='performance'&&<CommercePerformanceImport initialPlatform={initialPlatform}/>}

      {!STANDALONE_MODES.includes(mode) && error && <div className="import-center-alert error" role="alert">
        <span className="import-center-alert-icon" aria-hidden="true">!</span>
        <span className="import-center-alert-text"><strong>Não foi possível concluir a operação</strong><small>{error}</small></span>
        <button type="button" className="import-center-alert-dismiss"
          aria-label="Fechar aviso de erro" onClick={() => setError('')}>Fechar</button>
      </div>}
      {!STANDALONE_MODES.includes(mode) && message && <div className="import-center-alert success" role="status">
        <span className="import-center-alert-text">{message}</span>
        <button type="button" className="import-center-alert-dismiss"
          aria-label="Fechar mensagem" onClick={() => setMessage('')}>Fechar</button>
      </div>}

      {!STANDALONE_MODES.includes(mode) && embedded && mode && <button type="button" className="import-center-history-toggle" aria-expanded={showHistory} onClick={() => setShowHistory(value => !value)}>{showHistory ? 'Ocultar histórico e resumo' : 'Ver histórico de importações e resumo'}</button>}
      {!STANDALONE_MODES.includes(mode) && (!embedded || mode) && <div className="import-center-layout">
        <div className="import-center-flow">
          {mode === 'catalog' ? (
            <>
              <Step number="1" title="Escolha a plataforma" complete={Boolean(catalogPlatform)}>
                <select
                  className="import-center-select"
                  value={catalogPlatform}
                  disabled={catalogReading || catalogImporting}
                  onChange={event => {
                    setCatalogPlatform(event.target.value);
                    setCatalogAccount('');
                    setCatalogFile(null);
                    setCatalogParsed(null);
                    setShopeeActiveConfirmed(false);
                    setCatalogBatch(null);
                    setCatalogRows([]);
                    setCatalogProgress(null);
                  }}
                >
                  {CATALOG_PLATFORMS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                {['AMAZON','TIKTOK'].includes(catalogPlatform) && <p className="import-center-sales-limits">O arquivo de produtos será validado pelo leitor do catálogo. Se o layout de exportação desta plataforma for incompatível, o NISTI bloqueará a importação e indicará a necessidade de adaptar as colunas.</p>}
                {catalogPlatform === 'MERCADO_LIVRE' && (
                  <div className="import-center-account-select">
                    <label htmlFor="ml-import-account">Conta do Mercado Livre</label>
                    <select id="ml-import-account" className="import-center-select" value={catalogAccount}
                      disabled={catalogReading || catalogImporting}
                      onChange={event => {
                        setCatalogAccount(event.target.value);
                        setCatalogFile(null);
                        setCatalogParsed(null);
                        setShopeeActiveConfirmed(false);
                        setCatalogBatch(null);
                        setCatalogRows([]);
                        setCatalogProgress(null);
                      }}>
                      <option value="">Selecione a conta antes de enviar</option>
                      <option value="ANTIGO">Mercado Livre — Conta Antiga</option>
                      <option value="NOVO">Mercado Livre — Conta Nova</option>
                    </select>
                    <small>Os IDs e os status serão atualizados somente na conta selecionada.</small>
                  </div>
                )}
              </Step>

              <Step number="2" title="Selecione a planilha" complete={Boolean(catalogFile)}>
                <FileDrop
                  file={catalogFile}
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  disabled={catalogReading || catalogImporting || (catalogPlatform === 'MERCADO_LIVRE' && !catalogAccount)}
                  onChange={handleCatalogFile}
                  onClear={() => {setCatalogFile(null);setCatalogParsed(null);setShopeeActiveConfirmed(false);setCatalogProgress(null);setError('');}}
                  hint="Aceita planilhas .xlsx exportadas da plataforma"
                />
                {catalogReading && <div className="import-center-loading">Lendo e validando a planilha…</div>}
              </Step>

              {(!embedded || catalogParsed) && <Step number="3" title="Conferência antes de enviar" className="import-center-step-review" complete={Boolean(catalogParsed)}>
                <CatalogPreview parsed={catalogParsed} />
                {catalogParsed?.format === 'SHOPEE_SALES_INFO' && <label className="import-center-shopee-confirm">
                  <input type="checkbox" checked={shopeeActiveConfirmed}
                    disabled={catalogImporting || catalogReading}
                    onChange={event => setShopeeActiveConfirmed(event.target.checked)}/>
                  <span><strong>Confirmo que exportei somente anúncios ativos na Shopee.</strong>
                    <small>Esta planilha não informa o status. Anúncios ausentes não serão desativados, e nenhum produto do Scanner será modificado.</small>
                  </span>
                </label>}
              </Step>}

              {(!embedded || catalogParsed) && <Step
                number="4"
                title="Importação"
                className="import-center-step-submit"
                subtitle="O arquivo será validado antes de alterar os dados."
              >
                <div className="import-center-action-line">
                  <button
                    type="button"
                    className="import-center-primary"
                    disabled={!catalogParsed || catalogReading || catalogImporting || (catalogParsed.format === 'SHOPEE_SALES_INFO' && !shopeeActiveConfirmed)}
                    onClick={handleCatalogImport}
                  >
                    {catalogImporting ? 'Preparando…' : 'Preparar e comparar com o catálogo'}
                  </button>
                  <ProgressBlock progress={catalogProgress} text={catalogProgressText} />
                </div>
              </Step>}

              {(!embedded || catalogBatch) && <CatalogBatchReview
                batch={catalogBatch}
                rows={catalogRows}
                yearTargets={catalogYearTargets}
                busy={catalogBusy}
                page={catalogPage}
                onPageChange={nextPage => openCatalogBatch(catalogBatch.id, nextPage)}
                onDecision={handleCatalogDecision}
                onYearDecision={handleCatalogYearDecision}
                onApproveProbable={handleApproveProbable}
                onApproveNew={handleApproveNew}
                onCommit={handleCatalogCommit}
                onSyncStatuses={handleCatalogStatusSync}
                onRetryReconcile={handleCatalogRetryReconcile}
              />}
            </>
          ) : (
            <>
              <Step number="1" title="Escolha a origem" complete={Boolean(salesPlatform)}>
                <div className="import-center-inline-fields">
                  <label>
                    <span>Plataforma</span>
                    <select
                      className="import-center-select"
                      value={salesPlatform}
                      disabled={salesReading || salesImporting}
                      onChange={event => {
                        setSalesPlatform(event.target.value);
                        setSalesFile(null);
                        setSalesParsed(null);
                        setSalesProgress(null);
                      }}
                    >
                      {SALES_PLATFORMS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      {PENDING_SALES_PLATFORMS.map(([value, label]) => <option key={value} value={value} disabled>{label}</option>)}
                    </select>
                  </label>
                </div>
                <p className="import-center-sales-limits">Vendas: Shopee, Mercado Livre (Antigo/Novo) e Amazon (relatório "Todos os pedidos", em .txt) possuem leitores ativos. TikTok exige um exemplo do relatório para configurar o extrator sem atribuir dados incorretos.</p>
              </Step>

              {salesPlatform==='AMAZON'?<Step number="2" title="Envie os relatórios da Amazon" complete={false}>
                <AmazonSalesImport onDone={onSalesChanged}/>
              </Step>:<>
              <Step number="2" title="Selecione o relatório" complete={Boolean(salesFile)}>
                <FileDrop
                  file={salesFile}
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  disabled={salesReading || salesImporting}
                  onChange={handleSalesFile}
                  onClear={() => {setSalesFile(null);setSalesParsed(null);setSalesProgress(null);setError('');}}
                  hint="Aceita relatórios .xlsx exportados da plataforma"
                />
                {salesPlatform==='SHOPEE'&&<div className="import-center-finance-recovery">
                  <div className="import-center-finance-recovery-copy">
                    <strong>Recuperação financeira da Shopee</strong>
                    <small>Selecione o mesmo arquivo Excel já importado para recuperar comissões, descontos e taxas, sem substituir pedidos, unidades ou faturamento.</small>
                    {salesParsed&&!salesParsed.finance_month_rows?.length&&
                      <small className="import-center-finance-recovery-warning">
                        Este arquivo não possui taxas reconhecidas. Confira se é o relatório original de pedidos da Shopee.
                      </small>}
                  </div>
                  <button type="button" className="import-center-finance-only"
                    disabled={salesReading||salesImporting||!salesParsed?.finance_month_rows?.length}
                    onClick={handleSalesFinanceOnly}
                    title="Recupera somente informações financeiras de um Excel da Shopee já importado">
                    {salesImporting?'Conferindo taxas…':'Recuperar só taxas'}
                  </button>
                </div>}
                {salesReading && <div className="import-center-loading">Lendo vendas e identificando colunas…</div>}
              </Step>

              {(!embedded || salesParsed) && <Step number="3" title="Conferência antes de enviar" className="import-center-step-review" complete={Boolean(salesParsed)}>
                <SalesPreview parsed={salesParsed} />
              </Step>}

              {(!embedded || salesParsed) && <Step
                number="4"
                title="Importação"
                className="import-center-step-submit"
                subtitle="Os períodos do arquivo serão consolidados antes de atualizar o painel."
              >
                <div className="import-center-action-line">
                  <button
                    type="button"
                    className="import-center-primary"
                    disabled={!salesParsed || salesReading || salesImporting}
                    onClick={handleSalesImport}
                  >
                    {salesImporting ? 'Importando…' : 'Importar vendas'}
                  </button>
                  <ProgressBlock progress={salesProgress} text={salesProgressText} />
                </div>
              </Step>}
              </>}
            </>
          )}
        </div>

        {(!embedded || showHistory) && <aside className="import-center-sidebar">
          <ImportHistory
            mode={mode}
            items={history}
            loading={historyLoading}
            onOpen={item => openCatalogBatch(item.id, 1)}
            onRefresh={mode === 'catalog' ? refreshCatalogHistory : refreshSalesHistory}
            onDelete={handleDeleteCatalogImport}
            deletingId={deletingCatalogId}
          />
          <ImportSummary
            mode={mode}
            history={history}
            batch={mode === 'catalog' ? catalogBatch : null}
          />
        </aside>}
      </div>}
    </div>
  );
}

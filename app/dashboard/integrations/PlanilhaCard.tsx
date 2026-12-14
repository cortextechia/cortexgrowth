'use client';

// Planilha do Google (formulário do site) → CRM (pedido do Ruan, 08/12/2026).
// O admin gera um link e cola na planilha o script abaixo (Apps Script): a cada
// minuto ele manda as linhas novas para o backend. O script não escreve nada na
// planilha — guarda só o número da última linha enviada.

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { apiService, API_BASE_URL } from '@/lib/api';
import type { CrmSheetsStatus } from '@/types';

/** Script colado em Extensões › Apps Script. Exportado para teste. */
export function scriptDaPlanilha(urlCrm: string): string {
  return `// Cromalex Growth — manda as linhas novas desta planilha para o CRM.
// 1) Salve. 2) No topo, escolha a função "instalar" e clique em Executar.
// 3) Autorize com a conta dona da planilha. Pronto: roda sozinho a cada minuto.

const URL_CRM = '${urlCrm}';
const ABA = '';                         // vazio = primeira aba da planilha
const IMPORTAR_LINHAS_ANTIGAS = false;  // true = manda também o que já está na planilha

function instalar() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'enviarLinhasNovas') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('enviarLinhasNovas').timeBased().everyMinutes(1).create();
  const props = PropertiesService.getScriptProperties();
  if (!IMPORTAR_LINHAS_ANTIGAS && !props.getProperty('ultimaLinha')) {
    props.setProperty('ultimaLinha', String(aba_().getLastRow()));
  }
  enviarLinhasNovas();
}

function aba_() {
  const planilha = SpreadsheetApp.getActiveSpreadsheet();
  return ABA ? planilha.getSheetByName(ABA) : planilha.getSheets()[0];
}

function enviarLinhasNovas() {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(1000)) return;
  try {
    const aba = aba_();
    const props = PropertiesService.getScriptProperties();
    const total = aba.getLastRow();
    let ultima = Number(props.getProperty('ultimaLinha') || '1'); // linha 1 = cabeçalho
    if (ultima > total) ultima = total; // linhas apagadas
    if (total <= ultima) { props.setProperty('ultimaLinha', String(ultima)); return; }

    const colunas = aba.getLastColumn();
    const cabecalho = aba.getRange(1, 1, 1, colunas).getDisplayValues()[0];
    const fim = Math.min(total, ultima + 20);
    const valores = aba.getRange(ultima + 1, 1, fim - ultima, colunas).getDisplayValues();
    const linhas = valores.map(function (v) {
      const linha = {};
      cabecalho.forEach(function (c, i) { if (c) linha[c] = v[i]; });
      return linha;
    });

    const r = UrlFetchApp.fetch(URL_CRM, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ linhas: linhas }),
      muteHttpExceptions: true,
    });
    if (r.getResponseCode() !== 200) {
      console.log('O CRM respondeu ' + r.getResponseCode() + ': ' + r.getContentText().slice(0, 300));
      return; // tenta de novo no próximo minuto
    }
    props.setProperty('ultimaLinha', String(fim));
  } finally {
    trava.releaseLock();
  }
}
`;
}

const ENTRY_LABEL: Record<string, string> = {
  CREATED: 'Novo card',
  UPDATED: 'Card existente atualizado',
  SKIPPED: 'Não virou card',
  FAILED: 'Falhou',
  RECEIVED: 'Processando',
};

const fmtDataHora = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

const errMsg = (e: unknown, fallback: string) =>
  (e as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback;

export function PlanilhaCard({ showToast }: { showToast: (m: string, t?: 'success' | 'error') => void }) {
  const [crmEnabled, setCrmEnabled] = useState(false);
  const [status, setStatus] = useState<CrmSheetsStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [verScript, setVerScript] = useState(false);

  const load = useCallback(async () => {
    try {
      const { data } = await apiService.getCrmSheetsStatus();
      setStatus(data);
    } catch {
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    apiService.getCrmStatus()
      .then((res) => setCrmEnabled(res.success && res.data.enabled))
      .catch(() => setCrmEnabled(false));
  }, []);

  useEffect(() => {
    if (crmEnabled) void load();
  }, [crmEnabled, load]);

  const hook = status?.hook ?? null;
  const script = hook ? scriptDaPlanilha(`${API_BASE_URL}/crm/sheets/webhook/${hook.token}`) : '';

  const gerar = async (trocar: boolean) => {
    if (trocar && !confirm('Gerar um link novo? O script que já está na planilha para de funcionar até você colar o novo.')) return;
    setBusy(true);
    try {
      await apiService.rotateCrmSheetsHook();
      await load();
      setVerScript(true);
      showToast(trocar ? 'Link trocado. Cole o script novo na planilha.' : 'Link gerado. Agora cole o script na planilha.');
    } catch (e) {
      showToast(errMsg(e, 'Erro ao gerar o link.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const desligar = async () => {
    if (!confirm('Desligar a planilha? As próximas linhas não entram mais no CRM. Os cards já criados continuam.')) return;
    setBusy(true);
    try {
      await apiService.deleteCrmSheetsHook();
      await load();
      setVerScript(false);
      showToast('Planilha desligada.');
    } catch (e) {
      showToast(errMsg(e, 'Erro ao desligar a planilha.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(script);
      showToast('Script copiado.');
    } catch {
      setVerScript(true);
      showToast('Não deu para copiar sozinho. Selecione o texto do script e copie.', 'error');
    }
  };

  return (
    <div className="mt-6">
      <div className="ui-card">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-lg" style={{ backgroundColor: 'var(--bg-elevated)' }} aria-hidden>
            📄
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Planilha do Google (formulário do site)</p>
            <p className="text-xs mt-0.5 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              O formulário do seu site grava numa planilha? Cada linha nova vira card em “Novos contatos”, com origem
              “Outro › Site”. Nome, telefone e e-mail viram campos do card; as outras colunas ficam numa nota fixada.
            </p>
          </div>
        </div>

        {!crmEnabled ? (
          <p className="mt-4 text-xs" style={{ color: 'var(--text-secondary)' }}>Ative o CRM Cromalex para receber os leads da planilha.</p>
        ) : !hook ? (
          <button onClick={() => gerar(false)} disabled={busy} className="ui-btn ui-btn-primary ui-btn-sm mt-4">
            {busy ? 'Gerando...' : 'Ligar uma planilha'}
          </button>
        ) : (
          <>
            <p className="mt-4 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <span style={{ color: hook.lastLeadAt ? 'var(--badge-success-text)' : 'var(--badge-warn-text)' }}>●</span>{' '}
              {hook.lastLeadAt ? `Recebendo — último lead ${fmtDataHora(hook.lastLeadAt)}` : 'Link pronto — nenhum lead recebido ainda'}
            </p>

            <ol className="mt-3 space-y-1.5 text-xs list-decimal pl-5" style={{ color: 'var(--text-primary)' }}>
              <li>Abra a planilha e vá em <b>Extensões › Apps Script</b>.</li>
              <li>Apague o que estiver no editor e cole o script.</li>
              <li>Salve, escolha a função <b>instalar</b> no topo e clique em <b>Executar</b>. Autorize com a conta dona da planilha.</li>
            </ol>
            <p className="mt-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
              A primeira linha da planilha precisa ser o cabeçalho (Nome, Telefone…). Só entram as linhas que chegarem
              depois da instalação, e cada uma leva até 1 minuto. Linha sem telefone não vira card.
            </p>

            <div className="mt-4 flex flex-wrap gap-2">
              <button onClick={copiar} className="ui-btn ui-btn-primary ui-btn-sm">Copiar script</button>
              <button onClick={() => setVerScript((v) => !v)} className="ui-btn ui-btn-secondary ui-btn-sm">
                {verScript ? 'Esconder script' : 'Ver script'}
              </button>
              <button onClick={() => gerar(true)} disabled={busy} className="ui-btn ui-btn-secondary ui-btn-sm">Trocar link</button>
              <button onClick={desligar} disabled={busy} className="ui-btn ui-btn-danger ui-btn-sm">Desligar</button>
            </div>

            {verScript && (
              <pre
                className="mt-3 max-h-72 overflow-auto rounded-lg p-3 text-[11px] leading-relaxed whitespace-pre"
                style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border)' }}
              >
                {script}
              </pre>
            )}

            {status && status.entries.length > 0 && (
              <div className="mt-5">
                <p className="text-xs font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>Últimas linhas recebidas</p>
                <ul className="space-y-1.5">
                  {status.entries.slice(0, 5).map((e) => {
                    const problema = e.status === 'SKIPPED' || e.status === 'FAILED';
                    return (
                      <li key={e.id} className="flex items-start justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <span style={{ color: 'var(--text-secondary)' }}>{fmtDataHora(e.createdAt)} · </span>
                          {e.name && <span style={{ color: 'var(--text-primary)' }}>{e.name} · </span>}
                          <span className="font-medium" style={{ color: problema ? 'var(--badge-error-text)' : 'var(--text-primary)' }}>
                            {ENTRY_LABEL[e.status] ?? e.status}
                          </span>
                          {e.reason && <span style={{ color: 'var(--text-secondary)' }}> — {e.reason}</span>}
                        </div>
                        {e.clientId && (
                          <Link href={`/dashboard/crm?client=${e.clientId}`} className="ui-btn ui-btn-secondary ui-btn-sm shrink-0" style={{ padding: '4px 10px', fontSize: 12 }}>
                            Abrir card
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

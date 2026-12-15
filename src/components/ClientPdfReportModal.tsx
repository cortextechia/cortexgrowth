'use client';

// Janela "Relatório em PDF" da aba Gestão (15/12/2026). O gestor escolhe período, marca
// (agência, o próprio nome ou outro texto, com logo opcional) e se quer o diagnóstico da
// IA. A marca fica lembrada neste navegador. O cliente vai no X-Org-Id: quem abre a janela
// chama `apiService.setSelectedClientOrgId(client.id)` antes (mesmo padrão de Relatórios).

import { useState } from 'react';
import { isAxiosError } from 'axios';
import { apiService } from '@/lib/api';
import type { ClientReportDiagnosis } from '@/types';

type Periodo = 'mes' | 'mes_passado' | '30d' | 'custom';
type MarcaModo = 'agencia' | 'gestor' | 'outro';
interface MarcaSalva { modo: MarcaModo; outro: string; logo: string | null }

const CHAVE_MARCA = 'relatorio_cliente_marca';
const LOGO_MAX_BYTES = 400_000;

/** Hoje em Fortaleza, AAAA-MM-DD. */
function hojeFortaleza(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Fortaleza', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
function somaDias(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function intervalo(p: Periodo, de: string, ate: string): { from: string; to: string } {
  const hoje = hojeFortaleza();
  if (p === 'mes') return { from: `${hoje.slice(0, 7)}-01`, to: hoje };
  if (p === 'mes_passado') {
    const fimAnterior = somaDias(`${hoje.slice(0, 7)}-01`, -1);
    return { from: `${fimAnterior.slice(0, 7)}-01`, to: fimAnterior };
  }
  if (p === '30d') return { from: somaDias(hoje, -30), to: somaDias(hoje, -1) };
  return { from: de, to: ate };
}
const br = (iso: string) => (iso ? iso.split('-').reverse().join('/') : '');

function lerMarca(): MarcaSalva {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_MARCA) ?? 'null') as MarcaSalva | null;
    if (v && ['agencia', 'gestor', 'outro'].includes(v.modo)) return { modo: v.modo, outro: v.outro ?? '', logo: v.logo ?? null };
  } catch { /* sem localStorage: começa do padrão */ }
  return { modo: 'agencia', outro: '', logo: null };
}

function mensagemDeErro(err: unknown, padrao: string): string {
  if (isAxiosError(err)) {
    const m = (err.response?.data as { message?: string } | undefined)?.message;
    if (m) return m;
    if (err.code === 'ECONNABORTED') return 'Demorou demais para responder. Tente um período menor.';
  }
  return padrao;
}

export default function ClientPdfReportModal({ clientName, agencyName, managerName, onClose }: {
  clientName: string;
  agencyName: string;
  managerName: string;
  onClose: () => void;
}) {
  const [periodo, setPeriodo] = useState<Periodo>('mes_passado');
  const [de, setDe] = useState('');
  const [ate, setAte] = useState('');
  const [marca, setMarca] = useState<MarcaSalva>(lerMarca);
  const [comIA, setComIA] = useState(true);
  const [etapa, setEtapa] = useState<'' | 'dados' | 'ia' | 'pdf'>('');
  const [erro, setErro] = useState('');
  const [erroIA, setErroIA] = useState(false);

  const nomeMarca = marca.modo === 'agencia' ? agencyName : marca.modo === 'gestor' ? managerName : marca.outro.trim();
  const { from, to } = intervalo(periodo, de, ate);
  const periodoOk = !!from && !!to && from <= to;
  const ocupado = etapa !== '';

  const salvarMarca = (m: MarcaSalva) => {
    setMarca(m);
    try { localStorage.setItem(CHAVE_MARCA, JSON.stringify(m)); } catch { /* cheio ou bloqueado: vale só nesta sessão */ }
  };

  const escolherLogo = (file: File | undefined) => {
    setErro('');
    if (!file) return;
    if (!['image/png', 'image/jpeg'].includes(file.type)) { setErro('O logo precisa ser PNG ou JPG.'); return; }
    if (file.size > LOGO_MAX_BYTES) { setErro('O logo pode ter até 400 KB.'); return; }
    const leitor = new FileReader();
    leitor.onload = () => salvarMarca({ ...marca, logo: String(leitor.result) });
    leitor.onerror = () => setErro('Não consegui ler esse arquivo.');
    leitor.readAsDataURL(file);
  };

  const gerar = async (usarIA: boolean) => {
    setErro('');
    setErroIA(false);
    if (!periodoOk) { setErro('Escolha a data inicial e a final.'); return; }
    if (!nomeMarca) { setErro('Escreva o nome que vai na capa.'); return; }
    try {
      setEtapa('dados');
      const { data } = await apiService.getClientReport(from, to);
      let diagnosis: ClientReportDiagnosis | null = null;
      if (usarIA) {
        setEtapa('ia');
        try {
          diagnosis = (await apiService.getClientReportDiagnosis(from, to)).data;
        } catch (err) {
          setErro(mensagemDeErro(err, 'Não consegui gerar o diagnóstico da IA.'));
          setErroIA(true);
          setEtapa('');
          return;
        }
      }
      setEtapa('pdf');
      const [{ pdf }, { ClientReportPdf }] = await Promise.all([
        import('@react-pdf/renderer'),
        import('@/components/ClientReportPdf'),
      ]);
      const blob = await pdf(<ClientReportPdf data={data} diagnosis={diagnosis} brand={{ name: nomeMarca, logo: marca.logo }} />).toBlob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Relatório ${clientName} ${from} a ${to}.pdf`.replace(/[\\/:*?"<>|]/g, '-');
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setEtapa('');
    } catch (err) {
      setErro(mensagemDeErro(err, 'Não consegui montar o relatório. Tente de novo.'));
      setEtapa('');
    }
  };

  const seg = (ativo: boolean) => ({
    backgroundColor: ativo ? 'var(--bg-elevated)' : 'transparent',
    color: ativo ? 'var(--text-primary)' : 'var(--text-secondary)',
    border: `1px solid ${ativo ? 'var(--border-md)' : 'transparent'}`,
  });
  const label = 'block text-xs font-medium mb-1.5';
  const input = { backgroundColor: 'var(--input-bg)', border: '1px solid var(--input-border)', color: 'var(--text-primary)' };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }} role="dialog" aria-modal="true" aria-labelledby="pdf-rel-titulo">
      <div className="w-full max-w-md rounded-2xl flex flex-col" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-md)', maxHeight: '90vh' }}>
        <div className="flex items-start justify-between px-5 py-4" style={{ borderBottom: '1px solid var(--border)' }}>
          <div>
            <p id="pdf-rel-titulo" className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Relatório em PDF</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>{clientName}</p>
          </div>
          <button onClick={onClose} disabled={ocupado} aria-label="Fechar" className="p-1.5 rounded-lg" style={{ color: 'var(--text-secondary)' }}>
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="overflow-y-auto flex-1 px-5 py-4 space-y-5">
          {/* Período */}
          <div>
            <span className={label} style={{ color: 'var(--text-secondary)' }}>Período</span>
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl" style={{ backgroundColor: 'var(--input-bg)' }}>
              {([['mes', 'Este mês'], ['mes_passado', 'Mês passado'], ['30d', 'Últimos 30 dias'], ['custom', 'Personalizado']] as [Periodo, string][]).map(([k, t]) => (
                <button key={k} type="button" onClick={() => setPeriodo(k)} className="py-2 rounded-lg text-xs font-medium" style={seg(periodo === k)} aria-pressed={periodo === k}>{t}</button>
              ))}
            </div>
            {periodo === 'custom' ? (
              <div className="grid grid-cols-2 gap-2 mt-2">
                <label className="text-xs" style={{ color: 'var(--text-secondary)' }}>De
                  <input id="pdf-rel-de" type="date" value={de} max={hojeFortaleza()} onChange={(e) => setDe(e.target.value)} className="mt-1 w-full rounded-lg px-3 py-2 text-base sm:text-sm" style={input} />
                </label>
                <label className="text-xs" style={{ color: 'var(--text-secondary)' }}>Até
                  <input id="pdf-rel-ate" type="date" value={ate} max={hojeFortaleza()} onChange={(e) => setAte(e.target.value)} className="mt-1 w-full rounded-lg px-3 py-2 text-base sm:text-sm" style={input} />
                </label>
              </div>
            ) : (
              <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>{br(from)} a {br(to)}, comparado com o período anterior de mesmo tamanho</p>
            )}
          </div>

          {/* Marca */}
          <div>
            <span className={label} style={{ color: 'var(--text-secondary)' }}>Marca na capa</span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl" style={{ backgroundColor: 'var(--input-bg)' }}>
              {([['agencia', 'Agência'], ['gestor', 'Meu nome'], ['outro', 'Outro']] as [MarcaModo, string][]).map(([k, t]) => (
                <button key={k} type="button" onClick={() => salvarMarca({ ...marca, modo: k })} className="py-2 rounded-lg text-xs font-medium" style={seg(marca.modo === k)} aria-pressed={marca.modo === k}>{t}</button>
              ))}
            </div>
            {marca.modo === 'outro' ? (
              <input id="pdf-rel-marca" value={marca.outro} maxLength={60} placeholder="Nome que vai na capa" onChange={(e) => salvarMarca({ ...marca, outro: e.target.value })} className="mt-2 w-full rounded-lg px-3 py-2 text-base sm:text-sm" style={input} />
            ) : (
              <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>Vai sair como <strong style={{ color: 'var(--text-primary)' }}>{nomeMarca}</strong></p>
            )}
            <div className="flex items-center gap-3 mt-3">
              {marca.logo ? (
                // eslint-disable-next-line @next/next/no-img-element -- data URL local, sem otimização
                <img src={marca.logo} alt="Logo escolhido" className="h-10 max-w-32 object-contain rounded" style={{ backgroundColor: '#0c0e0b', padding: 4 }} />
              ) : null}
              <label className="ui-btn ui-btn-secondary ui-btn-sm cursor-pointer">
                {marca.logo ? 'Trocar logo' : 'Adicionar logo'}
                <input id="pdf-rel-logo" type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => { escolherLogo(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              {marca.logo ? (
                <button type="button" onClick={() => salvarMarca({ ...marca, logo: null })} className="ui-btn ui-btn-secondary ui-btn-sm">Tirar logo</button>
              ) : null}
            </div>
            <p className="text-xs mt-2" style={{ color: 'var(--text-secondary)' }}>PNG ou JPG até 400 KB. Fica lembrado neste navegador.</p>
          </div>

          {/* IA */}
          <label className="flex items-start gap-3 cursor-pointer">
            <input id="pdf-rel-ia" type="checkbox" checked={comIA} onChange={(e) => setComIA(e.target.checked)} className="mt-0.5 h-4 w-4" style={{ accentColor: 'var(--accent)' }} />
            <span>
              <span className="block text-sm" style={{ color: 'var(--text-primary)' }}>Incluir diagnóstico da IA</span>
              <span className="block text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                Resumo, pontos positivos e negativos e recomendações, escritos a partir dos números. Usa 1 da cota mensal do cliente. Os possíveis problemas saem sempre.
              </span>
            </span>
          </label>

          {erro && (
            <div className="text-xs rounded-lg px-3 py-2" role="alert" style={{ backgroundColor: 'var(--badge-error-bg)', color: 'var(--text-primary)' }}>
              {erro}
              {erroIA && (
                <button type="button" onClick={() => void gerar(false)} className="ui-btn ui-btn-secondary ui-btn-sm mt-2 block">Gerar sem o diagnóstico</button>
              )}
            </div>
          )}
        </div>

        <div className="flex gap-2 px-5 py-4" style={{ borderTop: '1px solid var(--border)' }}>
          <button type="button" onClick={onClose} disabled={ocupado} className="ui-btn ui-btn-secondary flex-1">Cancelar</button>
          <button type="button" onClick={() => void gerar(comIA)} disabled={ocupado || !periodoOk} className="ui-btn ui-btn-primary flex-1">
            {etapa === 'dados' ? 'Juntando os números…' : etapa === 'ia' ? 'Escrevendo o diagnóstico…' : etapa === 'pdf' ? 'Montando o PDF…' : 'Gerar PDF'}
          </button>
        </div>
      </div>
    </div>
  );
}

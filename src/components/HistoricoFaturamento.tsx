'use client';

// Histórico de faturamento — antes × depois do Growth (lista do Ruan, item 5, 07/12/2026).
// O cliente lança à mão o faturamento total de cada mês; as contas vêm prontas do backend
// (lib/revenueHistory.ts): médias, crescimento e o mesmo mês do ano anterior.

import { useCallback, useEffect, useMemo, useState } from 'react';
import { BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine, ResponsiveContainer } from 'recharts';
import { apiService } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import type { RevenueHistoryData } from '@/types';

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const MESES_LONGOS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

interface AnoMes { year: number; month: number }
const idx = (m: AnoMes) => m.year * 12 + (m.month - 1);
const deIdx = (i: number): AnoMes => ({ year: Math.floor(i / 12), month: (i % 12) + 1 });
const rotulo = (m: AnoMes) => `${MESES[m.month - 1]}/${String(m.year).slice(2)}`;
const chave = (m: AnoMes) => `${m.year}-${m.month}`;

/** Mês corrente no calendário de Fortaleza (UTC-3), o mesmo do backend. */
function mesAtual(): AnoMes {
  const t = new Date(Date.now() - 3 * 60 * 60 * 1000);
  return { year: t.getUTCFullYear(), month: t.getUTCMonth() + 1 };
}

const fmtMoney = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtEixo = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });
const fmtPct = (v: number) => `${v > 0 ? '+' : ''}${v.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;

// Máscara de dinheiro ao digitar (mesma do CRM): "1980" → "1.980", "1980,5" → "1.980,5".
function maskMoney(raw: string): string {
  let s = raw.replace(/[^\d,]/g, '');
  const primeira = s.indexOf(',');
  if (primeira !== -1) s = s.slice(0, primeira + 1) + s.slice(primeira + 1).replace(/,/g, '');
  const temVirgula = s.includes(',');
  const [intRaw = '', decRaw = ''] = s.split(',');
  const intDigits = intRaw.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  const intFmt = intDigits === '' ? '' : Number(intDigits).toLocaleString('pt-BR');
  if (!temVirgula) return intFmt;
  return `${intFmt === '' ? '0' : intFmt},${decRaw.replace(/\D/g, '').slice(0, 2)}`;
}
const parseMoney = (masked: string) => {
  const n = parseFloat(masked.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};
const paraMascara = (v: number) => maskMoney(v.toFixed(2).replace('.', ','));

const erroDaApi = (e: unknown) =>
  (e as { response?: { data?: { message?: string } } }).response?.data?.message ?? 'Não foi possível salvar. Tente de novo.';

// ─── Seção ────────────────────────────────────────────────────────────────────

export function HistoricoFaturamento() {
  const { user } = useAuth();
  const podeLancar = user?.role === 'ADMIN' || user?.role === 'SUPER_ADMIN' || user?.role === 'TRAFFIC_MANAGER';
  const [data, setData] = useState<RevenueHistoryData | null>(null);
  const [erro, setErro] = useState('');
  const [aberto, setAberto] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const r = await apiService.getRevenueHistory();
      setData(r.data);
      setErro('');
    } catch {
      setErro('Não foi possível carregar o histórico de faturamento.');
    }
  }, []);

  useEffect(() => {
    apiService.getRevenueHistory()
      .then((r) => setData(r.data))
      .catch(() => setErro('Não foi possível carregar o histórico de faturamento.'));
  }, []);

  // Eixo contínuo: do primeiro mês da janela (ou do 1º lançado, se anterior) até o mês atual.
  // Mês sem lançamento fica sem barra — não é R$ 0.
  const serie = useMemo(() => {
    if (!data) return [];
    const porChave = new Map(data.months.map((m) => [chave(m), m]));
    const ini = Math.min(idx(data.windowStart), ...data.months.map(idx));
    const fim = Math.max(idx(mesAtual()), ...data.months.map(idx));
    const entrada = idx(data.start);
    const janela = idx(data.windowStart);
    const out = [];
    for (let i = ini; i <= fim; i++) {
      const m = deIdx(i);
      const l = porChave.get(chave(m));
      out.push({
        label: rotulo(m),
        revenue: l ? l.revenue : null,
        depois: i >= entrada,
        foraDaMedia: !!l && i < janela,
        yoyPct: l?.yoyPct ?? null,
        anoAnterior: rotulo({ year: m.year - 1, month: m.month }),
      });
    }
    return out;
  }, [data]);

  const entradaRotulo = data ? rotulo(data.start) : '';
  const vazio = !!data && data.months.length === 0;

  return (
    <div className="ui-card">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="ui-h2">Faturamento: antes × depois do Growth</h2>
          <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
            Faturamento total da empresa, lançado mês a mês.
            {data && <> Entrada no Growth: <strong style={{ color: 'var(--text-primary)' }}>{MESES_LONGOS[data.start.month - 1]} de {data.start.year}</strong>.</>}
          </p>
        </div>
        {podeLancar && data && (
          <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={() => setAberto(true)}>
            Lançar faturamento
          </button>
        )}
      </div>

      {erro && <p className="text-sm" style={{ color: 'var(--badge-error-text)' }}>{erro}</p>}
      {!data && !erro && <p className="text-sm py-6" style={{ color: 'var(--text-muted)' }}>Carregando…</p>}

      {data && vazio && (
        <div className="ui-inset py-8 px-4 text-center">
          <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Nenhum mês lançado ainda</p>
          <p className="text-xs mt-1" style={{ color: 'var(--text-secondary)' }}>
            {podeLancar
              ? 'Lance o faturamento dos 12 meses antes da entrada no Growth e dos meses seguintes para ver o crescimento.'
              : 'O administrador da empresa ou o gestor lança o faturamento de cada mês.'}
          </p>
        </div>
      )}

      {data && !vazio && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-5">
            <Numero titulo="Média mensal antes" valor={data.before.average} meses={data.before.count} />
            <Numero titulo="Média mensal com o Growth" valor={data.after.average} meses={data.after.count} />
            <div className="ui-inset px-4 py-3">
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>Crescimento</p>
              {data.growthPct != null ? (
                <p className="text-xl font-bold mt-1" style={{ color: data.growthPct >= 0 ? 'var(--badge-success-text)' : 'var(--badge-error-text)' }}>
                  {data.growthPct >= 0 ? '▲' : '▼'} {fmtPct(data.growthPct)}
                </p>
              ) : (
                <p className="text-xl font-bold mt-1" style={{ color: 'var(--text-muted)' }}>—</p>
              )}
              <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
                {data.growthPct != null ? 'comparando as médias mensais' : 'precisa de meses antes e depois'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 mb-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
            <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: 'var(--chart-secondary)' }} />Antes do Growth</span>
            <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: 'var(--chart-primary)' }} />Com o Growth</span>
            <span className="flex items-center gap-1.5"><span className="inline-block h-3 w-0 border-l-2 border-dashed" style={{ borderColor: 'var(--text-secondary)' }} />Entrada ({entradaRotulo})</span>
          </div>

          <div style={{ width: '100%', height: 280 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={serie} margin={{ top: 20, right: 8, left: 0, bottom: 0 }} barCategoryGap="22%">
                <CartesianGrid vertical={false} stroke="var(--chart-grid)" />
                <XAxis dataKey="label" tick={{ fill: 'var(--chart-axis)', fontSize: 11 }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={8} />
                <YAxis tickFormatter={fmtEixo} tick={{ fill: 'var(--chart-axis)', fontSize: 11 }} axisLine={false} tickLine={false} width={88} />
                <Tooltip content={<Dica />} cursor={{ fill: 'color-mix(in srgb, var(--text-primary) 6%, transparent)' }} />
                <ReferenceLine
                  x={entradaRotulo} position="start" stroke="var(--text-secondary)" strokeDasharray="4 4" strokeWidth={1.5}
                  label={{ value: 'Entrou no Growth', position: 'insideTopLeft', fill: 'var(--text-secondary)', fontSize: 11, dy: -18 }}
                />
                <Bar dataKey="revenue" radius={[4, 4, 0, 0]} maxBarSize={40}>
                  {serie.map((p) => <Cell key={p.label} fill={p.depois ? 'var(--chart-primary)' : 'var(--chart-secondary)'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}

      {aberto && data && (
        <LancarModal
          data={data}
          onClose={() => setAberto(false)}
          onSaved={(novo) => { setData(novo); setAberto(false); }}
          onRecarregar={carregar}
        />
      )}
    </div>
  );
}

function Numero({ titulo, valor, meses }: { titulo: string; valor: number | null; meses: number }) {
  return (
    <div className="ui-inset px-4 py-3">
      <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>{titulo}</p>
      <p className="text-xl font-bold mt-1" style={{ color: valor != null ? 'var(--text-primary)' : 'var(--text-muted)' }}>
        {valor != null ? fmtMoney(valor) : '—'}
      </p>
      <p className="text-xs mt-0.5" style={{ color: 'var(--text-secondary)' }}>
        {meses === 0 ? 'nenhum mês lançado' : meses === 1 ? '1 mês lançado' : `${meses} meses lançados`}
      </p>
    </div>
  );
}

interface Ponto { label: string; revenue: number | null; depois: boolean; foraDaMedia: boolean; yoyPct: number | null; anoAnterior: string }

function Dica({ active, payload }: { active?: boolean; payload?: { payload: Ponto }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0]!.payload;
  return (
    <div className="rounded-lg px-3 py-2 text-xs shadow-lg" style={{ backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-md)' }}>
      <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>
        {p.label} · <span style={{ color: 'var(--text-secondary)', fontWeight: 400 }}>{p.depois ? 'com o Growth' : 'antes do Growth'}</span>
      </p>
      <p className="mt-1" style={{ color: 'var(--text-primary)' }}>{p.revenue != null ? fmtMoney(p.revenue) : 'Mês não lançado'}</p>
      {p.yoyPct != null && (
        <p className="mt-0.5" style={{ color: 'var(--text-secondary)' }}>{fmtPct(p.yoyPct)} contra {p.anoAnterior}</p>
      )}
      {p.foraDaMedia && (
        <p className="mt-0.5" style={{ color: 'var(--text-secondary)' }}>Fora da média: mais de 12 meses antes da entrada</p>
      )}
    </div>
  );
}

// ─── Lançamento ───────────────────────────────────────────────────────────────

function LancarModal({ data, onClose, onSaved, onRecarregar }: {
  data: RevenueHistoryData;
  onClose: () => void;
  onSaved: (d: RevenueHistoryData) => void;
  onRecarregar: () => Promise<void>;
}) {
  const atual = mesAtual();
  const [entrada, setEntrada] = useState<AnoMes>({ year: data.start.year, month: data.start.month });
  const original = useMemo(() => new Map(data.months.map((m) => [chave(m), m.revenue])), [data]);
  const [valores, setValores] = useState<Record<string, string>>(() =>
    Object.fromEntries(data.months.map((m) => [chave(m), paraMascara(m.revenue)])));
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState('');

  const entradaNoFuturo = idx(entrada) > idx(atual);
  // 12 meses antes da entrada até o mês atual (+ algum mês lançado fora disso, para não sumir).
  const meses = useMemo(() => {
    const ini = Math.min(idx(entrada) - 12, ...data.months.map(idx));
    const fim = idx(atual);
    const out: AnoMes[] = [];
    for (let i = ini; i <= fim; i++) out.push(deIdx(i));
    return out;
  }, [entrada, data, atual.year, atual.month]); // eslint-disable-line react-hooks/exhaustive-deps

  const anos: number[] = [];
  for (let y = atual.year; y >= 2020; y--) anos.push(y);

  const salvar = async () => {
    if (entradaNoFuturo) { setErro('O mês de entrada não pode ser no futuro.'); return; }
    setSalvando(true);
    setErro('');
    let ultimo: RevenueHistoryData | null = null;
    try {
      if (entrada.year !== data.start.year || entrada.month !== data.start.month) {
        ultimo = (await apiService.saveRevenueHistoryStart(entrada.year, entrada.month)).data;
      }
      for (const m of meses) {
        const k = chave(m);
        const texto = (valores[k] ?? '').trim();
        const antes = original.get(k);
        if (texto === '') {
          if (antes != null) ultimo = (await apiService.deleteRevenueHistoryMonth(m.year, m.month)).data;
          continue;
        }
        const valor = parseMoney(texto);
        if (antes == null || Math.abs(antes - valor) >= 0.005) {
          ultimo = (await apiService.saveRevenueHistoryMonth(m.year, m.month, valor)).data;
        }
      }
      if (ultimo) onSaved(ultimo); else onClose();
    } catch (e) {
      setErro(erroDaApi(e));
      setSalvando(false);
      // O que já foi gravado antes do erro precisa aparecer na tela.
      if (ultimo) void onRecarregar();
    }
  };

  const idxEntrada = idx(entrada);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onClose}>
      <div
        role="dialog" aria-modal="true" aria-label="Lançar faturamento"
        className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl"
        style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-md)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 pt-5 pb-3">
          <h2 className="text-base font-bold" style={{ color: 'var(--text-primary)' }}>Lançar faturamento</h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
            Faturamento total da empresa em cada mês — todas as vendas, não só as do CRM.
            Deixe em branco o mês que não souber: mês em branco não entra na conta.
          </p>
        </div>

        <div className="px-5 pb-3">
          <p className="text-xs font-semibold mb-1.5" style={{ color: 'var(--text-secondary)' }}>Mês em que entrou no Growth</p>
          <div className="flex gap-2">
            <select
              aria-label="Mês de entrada" className="ui-filtro flex-1" value={entrada.month}
              onChange={(e) => setEntrada((x) => ({ ...x, month: Number(e.target.value) }))}
            >
              {MESES_LONGOS.map((n, i) => <option key={n} value={i + 1}>{n[0]!.toUpperCase() + n.slice(1)}</option>)}
            </select>
            <select
              aria-label="Ano de entrada" className="ui-filtro" value={entrada.year}
              onChange={(e) => setEntrada((x) => ({ ...x, year: Number(e.target.value) }))}
            >
              {anos.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          {data.start.isDefault && (
            <p className="text-xs mt-1.5" style={{ color: 'var(--text-secondary)' }}>
              Começa no mês do cadastro. Se a empresa começou a usar depois, troque aqui.
            </p>
          )}
          {entradaNoFuturo && <p className="text-xs mt-1.5" style={{ color: 'var(--badge-error-text)' }}>Esse mês ainda não chegou.</p>}
        </div>

        <div className="overflow-y-auto px-5 pb-2" style={{ borderTop: '1px solid var(--border)' }}>
          {meses.map((m) => {
            const k = chave(m);
            const i = idx(m);
            return (
              <div key={k}>
                {i === idxEntrada && (
                  <p className="mt-2 pt-3 text-xs font-semibold" style={{ color: 'var(--accent)', borderTop: '1px dashed var(--border-md)' }}>
                    Entrou no Growth
                  </p>
                )}
                <label className="flex items-center justify-between gap-4 py-2">
                  <span className="text-sm" style={{ color: 'var(--text-primary)' }}>
                    {MESES_LONGOS[m.month - 1]![0]!.toUpperCase() + MESES_LONGOS[m.month - 1]!.slice(1)} de {m.year}
                    <span className="ml-2 text-xs" style={{ color: 'var(--text-secondary)' }}>{i < idxEntrada ? 'antes' : 'com o Growth'}</span>
                  </span>
                  <span className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5" style={{ border: '1px solid var(--border-md)', backgroundColor: 'var(--bg-base)' }}>
                    <span className="text-xs" style={{ color: 'var(--text-secondary)' }}>R$</span>
                    <input
                      inputMode="decimal" placeholder="—"
                      aria-label={`Faturamento de ${MESES_LONGOS[m.month - 1]} de ${m.year}`}
                      className="w-32 bg-transparent text-right text-sm outline-none"
                      style={{ color: 'var(--text-primary)' }}
                      value={valores[k] ?? ''}
                      onChange={(e) => setValores((v) => ({ ...v, [k]: maskMoney(e.target.value) }))}
                    />
                  </span>
                </label>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-4" style={{ borderTop: '1px solid var(--border)' }}>
          {erro && <span className="mr-auto text-sm" style={{ color: 'var(--badge-error-text)' }}>{erro}</span>}
          <button type="button" className="ui-btn ui-btn-secondary" onClick={onClose}>Cancelar</button>
          <button type="button" className="ui-btn ui-btn-primary" disabled={salvando || entradaNoFuturo} onClick={() => void salvar()}>
            {salvando ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </div>
    </div>
  );
}

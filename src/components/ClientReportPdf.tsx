'use client';

// PDF do relatório do cliente (gestor, 15/12/2026). Folha branca: é para imprimir e
// mandar ao cliente, então não segue o tema da tela. Cores fixas de propósito (o PDF
// não lê CSS vars). Helvetica: só caracteres do WinAnsi (sem seta, sem emoji).

import { Document, Page, View, Text, Image, StyleSheet, Font } from '@react-pdf/renderer';
import type { ClientReportData, ClientReportDiagnosis } from '@/types';

export interface ClientReportBrand {
  name: string;
  /** data URL png/jpeg, ou null. */
  logo: string | null;
}

// Sem hifenização automática: ela partia palavra no meio ("se-mana").
Font.registerHyphenationCallback((palavra) => [palavra]);

const INK = '#141712';
const MUTED = '#4d5448';
const LINE = '#d6dace';
const LIME = '#c8ff3e';
const GOOD = '#2f6a07';
const BAD = '#b3360b';

const s = StyleSheet.create({
  page: { backgroundColor: '#ffffff', paddingHorizontal: 40, paddingTop: 34, paddingBottom: 52, fontFamily: 'Helvetica', fontSize: 9.5, color: INK },
  head: { flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: 1.5, borderBottomColor: INK, borderBottomStyle: 'solid', paddingBottom: 6, marginBottom: 16 },
  headTxt: { fontSize: 8, color: MUTED },
  cover: { backgroundColor: '#0c0e0b', marginHorizontal: -40, marginTop: -34, paddingHorizontal: 40, paddingTop: 30, paddingBottom: 26, marginBottom: 22 },
  brandRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 22 },
  logo: { maxHeight: 34, maxWidth: 140, marginRight: 10, objectFit: 'contain' },
  brandName: { fontSize: 12, fontFamily: 'Helvetica-Bold', color: '#eef1e8' },
  coverSmall: { fontSize: 9, color: '#b9c0b1' },
  coverTitle: { fontSize: 26, fontFamily: 'Helvetica-Bold', color: '#eef1e8', marginTop: 6, marginBottom: 6 },
  verdict: { backgroundColor: LIME, color: INK, fontFamily: 'Helvetica-Bold', fontSize: 11, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 6, marginTop: 12, lineHeight: 1.35 },
  h2: { fontSize: 17, fontFamily: 'Helvetica-Bold', marginBottom: 4 },
  sub: { fontSize: 9.5, color: MUTED, marginBottom: 12, lineHeight: 1.4 },
  h3: { fontSize: 11.5, fontFamily: 'Helvetica-Bold', marginTop: 16, marginBottom: 7 },
  kpis: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  kpi: { width: '33.33%', paddingHorizontal: 6, marginBottom: 14 },
  kpiVal: { fontSize: 18, fontFamily: 'Helvetica-Bold' },
  kpiLbl: { fontSize: 8.5, color: MUTED, marginTop: 2 },
  row: { flexDirection: 'row', borderBottomWidth: 0.6, borderBottomColor: '#e2e5dc', borderBottomStyle: 'solid', paddingVertical: 5 },
  rowHead: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: INK, borderBottomStyle: 'solid', paddingBottom: 4 },
  th: { fontSize: 8, fontFamily: 'Helvetica-Bold', color: MUTED },
  td: { fontSize: 9 },
  barRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 5 },
  barLbl: { width: 120, fontSize: 9 },
  barTrack: { flex: 1, height: 13, backgroundColor: '#e7ebe0', borderRadius: 3 },
  barVal: { width: 86, fontSize: 9, textAlign: 'right', fontFamily: 'Helvetica-Bold' },
  bullet: { flexDirection: 'row', marginBottom: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, marginTop: 3, marginRight: 7 },
  bulletTxt: { flex: 1, fontSize: 9.5, lineHeight: 1.4 },
  box: { borderWidth: 0.8, borderColor: LINE, borderStyle: 'solid', borderRadius: 6, padding: 10, marginBottom: 8 },
  prob: { flexDirection: 'row', borderTopWidth: 0.6, borderTopColor: '#e2e5dc', borderTopStyle: 'solid', paddingTop: 7, marginTop: 7 },
  tag: { alignSelf: 'flex-start', width: 46, fontSize: 7.5, fontFamily: 'Helvetica-Bold', paddingVertical: 2, borderRadius: 8, textAlign: 'center', marginRight: 10 },
  note: { fontSize: 8, color: MUTED, marginTop: 10, lineHeight: 1.4 },
  foot: { position: 'absolute', bottom: 22, left: 40, right: 40, flexDirection: 'row', justifyContent: 'space-between', borderTopWidth: 0.6, borderTopColor: LINE, borderTopStyle: 'solid', paddingTop: 5 },
  footTxt: { fontSize: 7.5, color: MUTED },
});

// ── Formatação ──────────────────────────────────────────────────────────────

const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const int = (v: number) => Math.round(v).toLocaleString('pt-BR');
const dia = (iso: string) => { const [y, m, d] = iso.split('-'); return `${d}/${m}/${y}`; };
const mins = (m: number | null) => {
  if (m === null) return '—';
  if (m < 60) return `${Math.round(m)} min`;
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return r ? `${h}h${String(r).padStart(2, '0')}` : `${h}h`;
};

/** "R$ 1.234,56" / "4,00x" / "12,5%" / "—" → número (null = sem dado). */
export function parseBR(v: string | undefined): number | null {
  if (!v || v.trim() === '—') return null;
  const limpo = v.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const n = Number(limpo);
  return Number.isFinite(n) ? n : null;
}

/** Variação % (null quando não há base). */
const delta = (a: number | null, b: number | null) => (a === null || b === null || b === 0 ? null : ((a - b) / b) * 100);

/** bomSobe null = variação sem juízo (investimento: gastar mais não é bom nem ruim). */
function Delta({ cur, prev, bomSobe = true }: { cur: number | null; prev: number | null; bomSobe?: boolean | null }) {
  const d = delta(cur, prev);
  if (d === null) return null;
  const neutro = bomSobe === null || Math.abs(d) < 5;
  const bom = d > 0 === bomSobe;
  return (
    <Text style={{ color: neutro ? MUTED : bom ? GOOD : BAD, fontFamily: neutro ? 'Helvetica' : 'Helvetica-Bold' }}>
      {' · '}{d > 0 ? '+' : ''}{d.toFixed(0)}%
    </Text>
  );
}

function Kpi({ valor, rotulo, cur, prev, bomSobe }: { valor: string; rotulo: string; cur?: number | null; prev?: number | null; bomSobe?: boolean | null }) {
  return (
    <View style={s.kpi}>
      <Text style={s.kpiVal}>{valor}</Text>
      <Text style={s.kpiLbl}>
        {rotulo}
        {cur !== undefined && prev !== undefined ? <Delta cur={cur} prev={prev} bomSobe={bomSobe} /> : null}
      </Text>
    </View>
  );
}

function Tabela({ cols, rows }: { cols: { t: string; w: number; right?: boolean }[]; rows: (string | number)[][] }) {
  return (
    <View>
      <View style={s.rowHead} fixed>
        {cols.map((c, i) => (
          <Text key={i} style={[s.th, { width: `${c.w}%`, textAlign: c.right ? 'right' : 'left', paddingRight: 4 }]}>{c.t}</Text>
        ))}
      </View>
      {rows.map((r, ri) => (
        <View key={ri} style={s.row} wrap={false}>
          {r.map((v, i) => (
            <Text key={i} style={[s.td, { width: `${cols[i]!.w}%`, textAlign: cols[i]!.right ? 'right' : 'left', paddingRight: 4 }]}>{String(v)}</Text>
          ))}
        </View>
      ))}
    </View>
  );
}

function Barra({ rotulo, pct, valor, cor = INK }: { rotulo: string; pct: number; valor: string; cor?: string }) {
  return (
    <View style={s.barRow} wrap={false}>
      <Text style={s.barLbl}>{rotulo}</Text>
      <View style={s.barTrack}>
        <View style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: 13, backgroundColor: cor, borderRadius: 3 }} />
      </View>
      <Text style={s.barVal}>{valor}</Text>
    </View>
  );
}

function Lista({ itens, cor, quadrado }: { itens: string[]; cor: string; quadrado?: boolean }) {
  return (
    <View>
      {itens.map((t, i) => (
        <View key={i} style={s.bullet} wrap={false}>
          <View style={[s.dot, { backgroundColor: cor, borderRadius: quadrado ? 1 : 3 }]} />
          <Text style={s.bulletTxt}>{t}</Text>
        </View>
      ))}
    </View>
  );
}

// ── Documento ───────────────────────────────────────────────────────────────

function Cabecalho({ esquerda, secao }: { esquerda: string; secao: string }) {
  return (
    <View style={s.head} fixed>
      <Text style={s.headTxt}>{esquerda}</Text>
      <Text style={s.headTxt}>{secao}</Text>
    </View>
  );
}

function Rodape({ texto }: { texto: string }) {
  return (
    <View style={s.foot} fixed>
      <Text style={s.footTxt}>{texto}</Text>
      <Text style={s.footTxt} render={({ pageNumber, totalPages }) => `${pageNumber} de ${totalPages}`} />
    </View>
  );
}

export function ClientReportPdf({ data, diagnosis, brand }: { data: ClientReportData; diagnosis: ClientReportDiagnosis | null; brand: ClientReportBrand }) {
  const periodo = `${dia(data.period.from)} a ${dia(data.period.to)}`;
  const anterior = `${dia(data.period.prevFrom)} a ${dia(data.period.prevTo)}`;
  const geradoEm = new Date(data.generatedAt).toLocaleString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const ads = data.ads;
  const crm = data.crm;
  const v = (k: string) => ads?.cur[k] ?? '—';
  const p = (k: string) => ads?.prev[k];

  const topo = `${data.organizationName} · ${periodo}`;
  const rodape = `${brand.name} · gerado em ${geradoEm}`;

  // Vendedores: junta vendas, tempo de resposta, parados, nota e meta pelo id/nome.
  const metaPorId = new Map(data.sellerGoals.map((g) => [g.sellerId, g.target]));
  const rtPorId = new Map((crm?.responseTime?.bySeller ?? []).map((r) => [r.userId ?? '_none', r]));
  const notaPorId = new Map((data.quality?.vendedores ?? []).map((q) => [q.userId, q]));
  const paradosPorNome = new Map((data.parados?.porVendedor ?? []).map((x) => [x.name, x.count]));
  const vendedores = (crm?.sellers ?? []).map((sv) => {
    const rt = rtPorId.get(sv.id ?? '_none');
    const meta = sv.id ? metaPorId.get(sv.id) : undefined;
    const q = sv.id ? notaPorId.get(sv.id) : undefined;
    return { ...sv, rt, meta, q, parados: paradosPorNome.get(sv.name) ?? 0 };
  });

  const temDiagnostico = !!diagnosis;
  const receitaPorOrigem: { rotulo: string; valor: number }[] = ads
    ? [
        { rotulo: 'Meta (anúncio + bio)', valor: parseBR(v('receita_meta')) ?? 0 },
        { rotulo: 'Google', valor: parseBR(v('receita_google')) ?? 0 },
      ]
    : [];
  const receitaTotal = crm?.totals.wonValue ?? 0;
  const outras = Math.max(0, receitaTotal - receitaPorOrigem.reduce((a, b) => a + b.valor, 0));
  if (ads && receitaTotal > 0) receitaPorOrigem.push({ rotulo: 'Outras origens', valor: outras });

  return (
    <Document title={`Relatório ${data.organizationName} ${periodo}`} author={brand.name}>
      {/* 1 — Capa e resumo */}
      <Page size="A4" style={s.page}>
        <View style={s.cover}>
          <View style={s.brandRow}>
            {/* eslint-disable-next-line jsx-a11y/alt-text -- Image do react-pdf não tem alt */}
            {brand.logo ? <Image src={brand.logo} style={s.logo} /> : null}
            <Text style={s.brandName}>{brand.name}</Text>
          </View>
          <Text style={s.coverSmall}>Relatório do período · {periodo} · comparado com {anterior}</Text>
          <Text style={s.coverTitle}>{data.organizationName}</Text>
          {diagnosis?.resumo ? <Text style={s.verdict}>{diagnosis.resumo}</Text> : null}
        </View>

        <Text style={s.h2}>Resumo do período</Text>
        <Text style={s.sub}>A variação compara com o período anterior de mesmo tamanho ({anterior}).</Text>
        <View style={s.kpis}>
          {data.hasAds && <Kpi valor={v('investimento')} rotulo="Investido em anúncios" cur={parseBR(v('investimento'))} prev={parseBR(p('investimento'))} bomSobe={null} />}
          {ads && <Kpi valor={v('leads')} rotulo="Leads" cur={parseBR(v('leads'))} prev={parseBR(p('leads'))} />}
          {crm && <Kpi valor={int(crm.totals.wonCount)} rotulo="Vendas fechadas" cur={crm.totals.wonCount} prev={crm.prevTotals.wonCount} />}
          {crm && <Kpi valor={money(crm.totals.wonValue)} rotulo="Receita fechada" cur={crm.totals.wonValue} prev={crm.prevTotals.wonValue} />}
          {data.hasAds && <Kpi valor={v('roas_geral')} rotulo="ROAS dos anúncios" cur={parseBR(v('roas_geral'))} prev={parseBR(p('roas_geral'))} />}
          {crm && <Kpi valor={crm.totals.wonCount ? money(crm.totals.avgTicket) : '—'} rotulo="Ticket médio" cur={crm.totals.avgTicket || null} prev={crm.prevTotals.avgTicket || null} />}
          {data.hasAds && <Kpi valor={v('cpl_geral')} rotulo="Custo por lead" cur={parseBR(v('cpl_geral'))} prev={parseBR(p('cpl_geral'))} bomSobe={false} />}
          {ads && crm && <Kpi valor={v('conversao')} rotulo="Leads que viraram venda" cur={parseBR(v('conversao'))} prev={parseBR(p('conversao'))} />}
          {crm && <Kpi valor={crm.totals.winRate !== null ? `${crm.totals.winRate}%` : '—'} rotulo="Taxa de fechamento (ganhas ÷ decididas)" cur={crm.totals.winRate} prev={crm.prevTotals.winRate} />}
        </View>

        {data.problems.length > 0 && (
          <>
            <Text style={s.h3}>Pede atenção agora</Text>
            <Lista itens={data.problems.filter((x) => x.nivel === 'ALTO').slice(0, 4).map((x) => x.titulo)} cor="#ea580c" quadrado />
          </>
        )}
        <Text style={s.note}>
          {data.hasAds
            ? 'Receita e ROAS contam a venda pela data em que fechou. ROAS só considera venda com origem em anúncio (link da bio conta na Meta).'
            : 'Receita conta a venda pela data em que fechou.'}
          {!crm ? ' Este cliente não usa o CRM: vendas e receita não aparecem.' : ''}
        </Text>
        <Rodape texto={rodape} />
      </Page>

      {/* 2 — Investimento e resultado */}
      {data.hasAds && ads && (
        <Page size="A4" style={s.page}>
          <Cabecalho esquerda={topo} secao="Investimento e resultado" />
          <Text style={s.h2}>Para onde foi o investimento e o que voltou</Text>
          <Text style={s.sub}>Leads e custo por lead contam só anúncio. Receita conta a venda fechada no período pela origem do contato.</Text>
          <Tabela
            cols={[{ t: '', w: 22 }, { t: 'Investido', w: 15, right: true }, { t: 'Leads', w: 10, right: true }, { t: 'Custo por lead', w: 17, right: true }, { t: 'Receita', w: 20, right: true }, { t: 'ROAS', w: 16, right: true }]}
            rows={[
              ['Meta Ads', v('investimento_meta'), v('leads_meta'), v('cpl_meta'), v('receita_meta'), v('roas_meta')],
              ['Google Ads', v('investimento_google'), v('leads_google'), v('cpl_google'), v('receita_google'), v('roas_google')],
              ['Total', v('investimento'), v('leads'), v('cpl_geral'), v('receita_anuncios'), v('roas_geral')],
            ]}
          />
          {receitaTotal > 0 && (
            <>
              <Text style={s.h3}>Receita por origem</Text>
              {receitaPorOrigem.map((r) => (
                <Barra key={r.rotulo} rotulo={r.rotulo} pct={(r.valor / receitaTotal) * 100} valor={money(r.valor)} cor="#9bd12a" />
              ))}
            </>
          )}
          <Text style={s.h3}>Alcance da Meta</Text>
          <Tabela
            cols={[{ t: 'Impressões', w: 17, right: true }, { t: 'Alcance', w: 17, right: true }, { t: 'Cliques', w: 15, right: true }, { t: 'CTR', w: 13, right: true }, { t: 'Conversas', w: 17, right: true }, { t: 'Custo/conversa', w: 21, right: true }]}
            rows={[[v('impressoes_meta'), v('alcance_meta'), v('cliques_meta'), v('ctr_meta'), v('conversas_meta'), v('custo_conversa_meta')]]}
          />
          {data.campaigns.length > 0 && (
            <>
              <Text style={s.h3}>Campanhas por investimento</Text>
              <Tabela
                cols={[{ t: 'Campanha', w: 36 }, { t: 'Investido', w: 14, right: true }, { t: 'Leads', w: 9, right: true }, { t: 'Vendas', w: 9, right: true }, { t: 'Receita', w: 16, right: true }, { t: 'Custo/venda', w: 16, right: true }]}
                rows={data.campaigns.map((c) => [
                  `${c.platform === 'GOOGLE' ? '[Google] ' : ''}${c.name}`,
                  money(c.spend),
                  c.leads ?? '—',
                  c.wonCount ?? '—',
                  c.wonValue !== null ? money(c.wonValue) : '—',
                  c.wonCount ? money(c.spend / c.wonCount) : '—',
                ])}
              />
              <Text style={s.note}>Leads e vendas por campanha vêm do anúncio que trouxe o contato. No Google só o investimento: o contato da landing não diz a campanha.</Text>
            </>
          )}
          <Rodape texto={rodape} />
        </Page>
      )}

      {/* 3 — Funil e cards parados */}
      {crm && (
        <Page size="A4" style={s.page}>
          <Cabecalho esquerda={topo} secao="Funil do CRM" />
          <Text style={s.h2}>Onde os leads param</Text>
          <Text style={s.sub}>Oportunidades criadas no período e até que etapa chegaram. Percentual = quantos passaram da etapa anterior.</Text>
          {crm.stageFlow.map((st) => {
            const base = crm.stageFlow[0]?.reached || 1;
            return (
              <Barra
                key={st.id}
                rotulo={st.name}
                pct={(st.reached / base) * 100}
                valor={`${int(st.reached)}${st.conversionFromPrev !== null ? ` · ${st.conversionFromPrev}%` : ''}`}
                cor={st.conversionFromPrev !== null && st.conversionFromPrev < 40 ? '#ea580c' : INK}
              />
            );
          })}
          <Text style={s.h3}>Vendas</Text>
          <Tabela
            cols={[{ t: 'Ganhas', w: 16, right: true }, { t: 'Receita', w: 22, right: true }, { t: 'Perdidas', w: 16, right: true }, { t: 'Ciclo médio', w: 20, right: true }, { t: 'Leads descartados', w: 26, right: true }]}
            rows={[[int(crm.totals.wonCount), money(crm.totals.wonValue), int(crm.totals.lostCount), crm.totals.avgCycleDays !== null ? `${String(crm.totals.avgCycleDays).replace('.', ',')} dias` : '—', int(crm.discards.total)]]}
          />
          {crm.lostReasons.length > 0 && (
            <>
              <Text style={s.h3}>Por que as vendas foram perdidas</Text>
              {crm.lostReasons.slice(0, 6).map((r) => (
                <Barra key={r.reason} rotulo={r.reason} pct={(r.count / Math.max(1, crm.totals.lostCount)) * 100} valor={int(r.count)} cor="#ea580c" />
              ))}
            </>
          )}
          {data.parados && (
            <>
              <Text style={s.h3}>Cards sem movimento há mais de 7 dias</Text>
              {data.parados.total === 0 ? (
                <Text style={s.td}>Nenhum. Todo card do funil teve troca de etapa ou mensagem enviada na última semana.</Text>
              ) : (
                <>
                  <Text style={[s.td, { marginBottom: 6 }]}>
                    {int(data.parados.total)} cards{data.parados.valorAberto > 0 ? `, com ${money(data.parados.valorAberto)} em vendas abertas` : ''}. Lista completa no fim do relatório.
                  </Text>
                  <Tabela
                    cols={[{ t: 'Etapa', w: 40 }, { t: 'Parados', w: 18, right: true }, { t: 'Mais antigo', w: 20, right: true }, { t: 'Valor em aberto', w: 22, right: true }]}
                    rows={data.parados.porEtapa.map((e) => [e.stage, int(e.count), `${e.maisAntigoDias} dias`, e.valorAberto > 0 ? money(e.valorAberto) : '—'])}
                  />
                </>
              )}
              <Text style={s.note}>Parado = no funil, sem troca de etapa e sem mensagem enviada há mais de 7 dias. É a situação no dia em que o relatório foi gerado.</Text>
            </>
          )}
          <Rodape texto={rodape} />
        </Page>
      )}

      {/* 4 — Vendedores */}
      {crm && vendedores.length > 0 && (
        <Page size="A4" style={s.page}>
          <Cabecalho esquerda={topo} secao="Vendedores" />
          <Text style={s.h2}>Resultado de cada vendedor</Text>
          <Text style={s.sub}>Venda fechada conta para quem fechou. 1ª resposta = mediana em horário comercial (seg a sex 8h-18h, sáb 8h-12h).</Text>
          <Tabela
            cols={[
              { t: 'Vendedor', w: 20 }, { t: 'Vendas', w: 8, right: true }, { t: 'Receita', w: 15, right: true },
              { t: 'Perdidas', w: 9, right: true }, { t: 'Fecha', w: 8, right: true }, { t: 'Meta', w: 9, right: true },
              { t: '1ª resposta', w: 12, right: true }, { t: 'Parados', w: 9, right: true }, { t: 'Nota', w: 10, right: true },
            ]}
            rows={vendedores.map((x) => [
              x.name,
              int(x.wonCount),
              money(x.wonValue),
              int(x.lostCount),
              x.winRate !== null ? `${x.winRate}%` : '—',
              x.meta ? `${Math.round((x.wonValue / x.meta) * 100)}%` : '—',
              mins(x.rt?.firstMedianMin ?? null),
              int(x.parados),
              x.q ? `${x.q.nota}/10` : '—',
            ])}
          />
          {data.quality && data.quality.vendedores.length > 0 && (
            <>
              <Text style={s.h3}>Qualidade do atendimento</Text>
              {data.quality.vendedores.map((q) => (
                <View key={q.userId} style={s.box} wrap={false}>
                  <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 10, marginBottom: 3 }}>{q.name} · nota {q.nota}/10</Text>
                  <Text style={{ fontSize: 9, lineHeight: 1.4 }}>{q.resumo}</Text>
                </View>
              ))}
              <Text style={s.note}>
                Nota da análise de atendimento por IA de {new Date(data.quality.since).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' })} a {new Date(new Date(data.quality.until).getTime() - 1).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' })}, feita sobre uma amostra de conversas.
              </Text>
            </>
          )}
          <Text style={s.note}>Meta aparece quando o período é um mês inteiro e o vendedor tem meta cadastrada. Nota aparece quando há análise de atendimento no período.</Text>
          <Rodape texto={rodape} />
        </Page>
      )}

      {/* 5 — Diagnóstico */}
      <Page size="A4" style={s.page}>
        <Cabecalho esquerda={topo} secao="Diagnóstico" />
        <Text style={s.h2}>O que funcionou, o que não e o que conferir</Text>
        {diagnosis ? (
          <View style={{ flexDirection: 'row', marginHorizontal: -5, marginTop: 8 }}>
            <View style={[s.box, { flex: 1, marginHorizontal: 5 }]}>
              <Text style={[s.h3, { marginTop: 0 }]}>Pontos positivos</Text>
              {diagnosis.positivos.length ? <Lista itens={diagnosis.positivos} cor="#9bd12a" /> : <Text style={s.td}>Nenhum destaque no período.</Text>}
            </View>
            <View style={[s.box, { flex: 1, marginHorizontal: 5 }]}>
              <Text style={[s.h3, { marginTop: 0 }]}>Pontos negativos</Text>
              {diagnosis.negativos.length ? <Lista itens={diagnosis.negativos} cor="#ea580c" quadrado /> : <Text style={s.td}>Nenhum ponto negativo no período.</Text>}
            </View>
          </View>
        ) : null}

        <Text style={s.h3}>Possíveis problemas</Text>
        {data.problems.length === 0 ? (
          <Text style={s.td}>Nenhum problema encontrado nas conferências automáticas.</Text>
        ) : (
          data.problems.map((pr, i) => (
            <View key={i} style={s.prob} wrap={false}>
              <Text style={[s.tag, pr.nivel === 'ALTO' ? { backgroundColor: '#fde3d4', color: '#8a2a08' } : { backgroundColor: '#f0f3c9', color: '#4a5207' }]}>
                {pr.nivel === 'ALTO' ? 'Alto' : 'Médio'}
              </Text>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 10, fontFamily: 'Helvetica-Bold' }}>{pr.titulo}</Text>
                <Text style={{ fontSize: 8.5, color: MUTED, marginTop: 2, lineHeight: 1.35 }}>{pr.detalhe}</Text>
              </View>
            </View>
          ))
        )}

        {diagnosis && diagnosis.recomendacoes.length > 0 && (
          <>
            <Text style={s.h3}>Recomendações para o próximo período</Text>
            <Lista itens={diagnosis.recomendacoes} cor={INK} />
          </>
        )}
        <Text style={s.note}>
          Os possíveis problemas vêm de conferências automáticas no CRM e nas integrações, no dia em que o relatório foi gerado.
          {temDiagnostico ? ' Pontos positivos, negativos e recomendações foram escritos por IA a partir dos números deste relatório.' : ''}
        </Text>
        <Rodape texto={rodape} />
      </Page>

      {/* Anexo — lista dos parados */}
      {data.parados && data.parados.lista.length > 0 && (
        <Page size="A4" style={s.page}>
          <Cabecalho esquerda={topo} secao="Anexo · cards parados" />
          <Text style={s.h2}>Cards parados, do mais antigo</Text>
          <Text style={s.sub}>
            {data.parados.total > data.parados.lista.length ? `Os ${data.parados.lista.length} mais antigos de ${data.parados.total}.` : `Todos os ${data.parados.total}.`}
          </Text>
          <Tabela
            cols={[{ t: 'Contato', w: 38 }, { t: 'Etapa', w: 24 }, { t: 'Responsável', w: 24 }, { t: 'Parado há', w: 14, right: true }]}
            rows={data.parados.lista.map((x) => [x.name, x.stage, x.seller, `${x.dias} dias`])}
          />
          <Rodape texto={rodape} />
        </Page>
      )}
    </Document>
  );
}

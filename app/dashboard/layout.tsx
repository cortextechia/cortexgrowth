'use client';

import { useState, useEffect, useRef, useMemo, Suspense } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { ABAS_DASHBOARD, abaDaUrl, hrefAba } from '@/lib/abasDashboard';
import { BuscaGlobal, type DestinoBusca } from '@/components/BuscaGlobal';
import Link from 'next/link';
import { ProtectedRoute, PermissionGuard } from '@/components/ProtectedRoute';
import { ThemeToggle } from '@/components/ThemeToggle';
import BetaBadge from '@/components/BetaBadge';
import { apiService } from '@/lib/api';
import { TrafficManagerClient, UserRole } from '@/types';
import { usePlano } from '@/hooks/useApi';
import { useIsPhone } from '@/hooks/useIsPhone';
import { podeAbrir, TELA_INICIAL_CRM } from '@/lib/acessos';
import { IconeCadeado, RecursoBloqueado } from '@/components/RecursoBloqueado';
import LogoCromalex from '@/components/LogoCromalex';
import InstalarApp from '@/components/InstalarApp';

// Telas do Growth: no plano CRM continuam no menu, com cadeado, e abrem a explicação em vez
// da tela. A API barra as rotas delas do mesmo jeito (403 PLAN_FEATURE_LOCKED).
const TELAS_DO_GROWTH: Record<string, { titulo: string; texto: string }> = {
  '/dashboard/historico': { titulo: 'Evolução', texto: 'Evolução mês a mês do investimento, dos leads e do retorno dos anúncios. Faz parte do plano Growth + CRM.' },
  '/dashboard/reports': { titulo: 'Relatórios de campanha', texto: 'Análise das campanhas do Meta Ads e do Google Ads feita pela IA. Faz parte do plano Growth + CRM.' },
  '/dashboard/criativo': { titulo: 'Criativos', texto: 'Análise dos criativos, ideias, briefing e textos de anúncio gerados pela IA. Faz parte do plano Growth + CRM.' },
  '/dashboard/seo': { titulo: 'SEO / AIO', texto: 'Diagnóstico mensal do seu site no Google e nas IAs. Faz parte do plano Growth + CRM.' },
  '/dashboard/crm/criativos': { titulo: 'Rastreio de anúncios', texto: 'Mostra de qual anúncio veio cada lead do WhatsApp. Faz parte do plano Growth + CRM.' },
};
const telaDoGrowth = (pathname: string) =>
  Object.keys(TELAS_DO_GROWTH).find((href) => pathname === href || pathname.startsWith(href + '/'));

// Classificação visual de cada cliente no seletor do gestor
function clientDot(c: TrafficManagerClient): { color: string; label: string } {
  if (c.isSelf) return { color: '#a855f7', label: 'Sua conta' };
  if (c.claimed) return { color: '#22c55e', label: 'Cliente ativo (acesso próprio)' };
  if (c.source === 'MANAGER') return { color: 'var(--accent)', label: 'Dashboard criado por você' };
  return { color: '#64748b', label: 'Cliente conectado' };
}

function platformBadges(c: TrafficManagerClient): { label: string; color: string; bg: string }[] {
  const b: { label: string; color: string; bg: string }[] = [];
  if (c.hasGoogle) b.push({ label: 'G', color: '#16a34a', bg: 'rgba(34,197,94,0.14)' });
  if (c.hasMeta) b.push({ label: 'M', color: '#2563eb', bg: 'rgba(59,130,246,0.14)' });
  if (c.hasKommo) b.push({ label: 'CRM', color: '#d97706', bg: 'rgba(245,158,11,0.14)' });
  return b;
}

function ClientSelector({ clients, selectedOrgId, onChange }: { clients: TrafficManagerClient[]; selectedOrgId: string; onChange: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const selected = clients.find((c) => c.id === selectedOrgId) ?? clients[0];
  if (!selected) return null;
  const selDot = clientDot(selected);

  return (
    <div ref={ref} className="relative flex-1 min-w-0 max-w-[280px]">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 w-full rounded-md px-2.5 py-1.5 text-sm"
        style={{ backgroundColor: 'var(--bg-elevated)', border: '1px solid var(--border-md)' }}
      >
        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: selDot.color }} />
        <span className="truncate font-medium" style={{ color: 'var(--text-primary)' }}>
          {selected.isSelf ? `${selected.name} (Eu)` : selected.name}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {platformBadges(selected).map((b) => (
            <span key={b.label} className="text-[10px] font-bold px-1 rounded" style={{ color: b.color, backgroundColor: b.bg }}>{b.label}</span>
          ))}
        </div>
        <svg className="w-4 h-4 shrink-0 ml-auto" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} style={{ color: 'var(--text-muted)' }}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div className="absolute z-50 mt-1 w-[300px] max-h-[60vh] overflow-y-auto rounded-lg py-1 shadow-lg" style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-md)' }}>
          {clients.map((c) => {
            const dot = clientDot(c);
            const active = c.id === selectedOrgId;
            return (
              <button
                key={c.id}
                onClick={() => { setOpen(false); if (c.id !== selectedOrgId) onChange(c.id); }}
                className="flex items-center gap-2 w-full px-3 py-2 text-sm text-left"
                style={{ backgroundColor: active ? 'var(--accent-dim)' : 'transparent' }}
                onMouseEnter={(e) => { if (!active) e.currentTarget.style.backgroundColor = 'var(--bg-elevated)'; }}
                onMouseLeave={(e) => { if (!active) e.currentTarget.style.backgroundColor = 'transparent'; }}
              >
                <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: dot.color }} />
                <div className="min-w-0 flex-1">
                  <span className="block truncate" style={{ color: 'var(--text-primary)' }}>{c.isSelf ? `${c.name} (Eu)` : c.name}</span>
                  {dot.label && <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>{dot.label}</span>}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {platformBadges(c).map((b) => (
                    <span key={b.label} className="text-[10px] font-bold px-1 rounded" style={{ color: b.color, backgroundColor: b.bg }}>{b.label}</span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Conversas sem resposta ao lado do "CRM". Vermelho e não a cor de accent: é
// pendência de atendimento, não navegação. Some sozinho quando zera.
function UnreadBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      className="ml-auto shrink-0 text-[11px] font-bold rounded-full px-1.5 min-w-[20px] text-center leading-5"
      style={{ backgroundColor: '#ef4444', color: '#ffffff' }}
      title={`${count} conversa(s) sem resposta`}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

// vendedor: subitem só-admin que o vendedor (USER) também vê (13/11, pedido do Ruan).
type NavChild = { href: string; label: string; adminOnly?: boolean; vendedor?: boolean; soGrowth?: boolean; busca?: string[] };

// O que abre no celular quando a empresa usa o CRM: o resto é painel de computador.
const TELAS_NO_CELULAR = ['/dashboard/crm', '/dashboard/conta', '/dashboard/ajuda', '/dashboard/assinatura'];

// `busca`: termos extras para a busca do menu achar a tela por outro nome.
const NAV_ITEMS = [
  {
    // Submenu com as abas (28/10/2026): mesma divisão do CRM. A Evolução, que era item
    // solto do menu, virou uma delas. exact: o item pai não acende junto com a aba.
    href: '/dashboard',
    label: 'Dashboard',
    exact: true,
    children: ABAS_DASHBOARD.map((a): NavChild => ({ href: hrefAba(a.key), label: a.label, soGrowth: a.soGrowth, busca: a.busca })),
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
      </svg>
    ),
    roles: null,
  },
  {
    href: '/dashboard/integrations',
    label: 'Integrações',
    busca: ['Conectar Meta', 'Conectar Google', 'Formulários da Meta', 'Direct do Instagram', 'Saldo da conta de anúncios', 'Kommo'],
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M13.19 8.688a4.5 4.5 0 011.242 7.244l-4.5 4.5a4.5 4.5 0 01-6.364-6.364l1.757-1.757m13.35-.622l1.757-1.757a4.5 4.5 0 00-6.364-6.364l-4.5 4.5a4.5 4.5 0 001.242 7.244" />
      </svg>
    ),
    roles: null,
  },
  {
    href: '/dashboard/users',
    label: 'Usuários',
    busca: ['Vendedores', 'Convidar usuário', 'Equipe'],
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z" />
      </svg>
    ),
    roles: ['ADMIN', 'SUPER_ADMIN'] as string[],
  },
  {
    href: '/dashboard/gestor',
    label: 'Gestão',
    busca: ['Clientes do gestor', 'Comissão', 'Briefing semanal'],
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z" />
      </svg>
    ),
    roles: ['TRAFFIC_MANAGER'] as string[],
  },
  {
    // Só aparece quando a org NÃO usa Kommo (visibilidade controlada no layout via /crm/status)
    // exact: sem isso, ficaria ativo junto com o subitem /dashboard/crm/contatos.
    // children: submenu recolhível (a lista de contatos aninha aqui, estilo dropdown).
    href: '/dashboard/crm',
    label: 'CRM',
    exact: true,
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M18 18.72a9.094 9.094 0 003.741-.479 3 3 0 00-4.682-2.72m.94 3.198l.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0112 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 016 18.719m12 0a5.971 5.971 0 00-.941-3.197m0 0A5.995 5.995 0 0012 12.75a5.995 5.995 0 00-5.058 2.772m0 0a3 3 0 00-4.681 2.72 8.986 8.986 0 003.74.477m.94-3.197a5.971 5.971 0 00-.94 3.197M15 6.75a3 3 0 11-6 0 3 3 0 016 0zm6 3a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0zm-13.5 0a2.25 2.25 0 11-4.5 0 2.25 2.25 0 014.5 0z" />
      </svg>
    ),
    roles: null,
    busca: ['Funil', 'Kanban', 'Leads', 'Cards', 'WhatsApp', 'Conversas', 'Tarefas', 'Novos contatos', 'Relatório de vendas', 'Respostas rápidas', 'Motivos de perda', 'Tags'],
    children: [
      { href: '/dashboard/crm/contatos', label: 'Contatos', busca: ['Clientes', 'Lista de contatos', 'Exportar'] },
      // Catálogo de produtos (pedido do Ruan 28/10/2026).
      { href: '/dashboard/crm/produtos', label: 'Produtos', adminOnly: true, vendedor: true, busca: ['Catálogo', 'Cadastrar produto', 'SKU', 'Preço', 'Desconto'] },
      { href: '/dashboard/crm/disparos', label: 'Disparos', adminOnly: true, vendedor: true, busca: ['Mensagem em massa', 'Promoção', 'Agendar mensagem'] },
      { href: '/dashboard/crm/automacoes', label: 'Automações', adminOnly: true, vendedor: true, busca: ['Boas-vindas', 'Mensagem automática', 'Rodízio de vendedores'] },
      // "Rastreio" e não "Criativos": já existe um item Criativos no menu (a
      // Inteligência Criativa da IA) e dois rótulos iguais confundem.
      { href: '/dashboard/crm/criativos', label: 'Rastreio', adminOnly: true, busca: ['De qual anúncio veio o lead', 'Link da bio', 'Frase do anúncio'] },
    ] as NavChild[],
  },
  {
    href: '/dashboard/reports',
    label: 'Relatórios',
    busca: ['Relatório de campanha', 'Análise das campanhas'],
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 13.125C3 12.504 3.504 12 4.125 12h2.25c.621 0 1.125.504 1.125 1.125v6.75C7.5 20.496 6.996 21 6.375 21h-2.25A1.125 1.125 0 013 19.875v-6.75zM9.75 8.625c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125v11.25c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V8.625zM16.5 4.125c0-.621.504-1.125 1.125-1.125h2.25C20.496 3 21 3.504 21 4.125v15.75c0 .621-.504 1.125-1.125 1.125h-2.25a1.125 1.125 0 01-1.125-1.125V4.125z" />
      </svg>
    ),
    roles: null,
  },
  {
    href: '/dashboard/criativo',
    label: 'Criativos',
    busca: ['Ideias de anúncio', 'Briefing', 'Copy', 'Concorrentes', 'Inteligência competitiva'],
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
      </svg>
    ),
    roles: null,
  },
  {
    href: '/dashboard/relatorios',
    label: 'Relatórios Auto.',
    busca: ['Relatório automático', 'Telegram', 'Relatório no WhatsApp', 'Alertas de anomalia', 'Agendar relatório'],
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
      </svg>
    ),
    roles: null,
  },
  {
    href: '/dashboard/seo',
    label: 'SEO / AIO',
    busca: ['Site', 'Google', 'Diagnóstico do site', 'Concorrentes'],
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9 17.25v1.007a3 3 0 01-.879 2.122L7.5 21h9l-.621-.621A3 3 0 0115 18.257V17.25m6-12V15a2.25 2.25 0 01-2.25 2.25H5.25A2.25 2.25 0 013 15V5.25m18 0A2.25 2.25 0 0018.75 3H5.25A2.25 2.25 0 003 5.25m18 0H3" />
      </svg>
    ),
    roles: null,
  },
  {
    // Rota `/dashboard/perfil` de propósito: nenhum segmento pode conter `ads`,
    // que o ad blocker cancela no browser pelo path.
    href: '/dashboard/perfil',
    // "Perfil da empresa" desde 09/11/2026: "Perfil da conta" se confundia com a Minha conta (dados da pessoa)
    label: 'Perfil da empresa',
    busca: ['Perfil da conta', 'Nota de configuração', 'Instagram da empresa', 'Configuração inicial'],
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
      </svg>
    ),
    roles: null,
  },
  {
    // Central de ajuda (10/11/2026): substitui o /manual-crm.html. O plano CRM vê só o CRM.
    href: '/dashboard/ajuda',
    label: 'Ajuda',
    busca: ['Manual', 'Tutorial', 'Como usar', 'Passo a passo', 'Dúvidas'],
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9 5.25h.008v.008H12v-.008z" />
      </svg>
    ),
    roles: null,
  },
  {
    // Dados da PESSOA logada (nome, foto, telefone, e-mail, senha, aparelhos) — 09/11/2026
    href: '/dashboard/conta',
    label: 'Minha conta',
    busca: ['Trocar senha', 'Alterar senha', 'Trocar e-mail', 'Foto de perfil', 'Telefone', 'Sair de todos os aparelhos', 'Meus dados'],
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M17.982 18.725A7.488 7.488 0 0012 15.75a7.488 7.488 0 00-5.982 2.975m11.963 0a9 9 0 10-11.963 0m11.963 0A8.966 8.966 0 0112 21a8.966 8.966 0 01-5.982-2.275M15 9.75a3 3 0 11-6 0 3 3 0 016 0z" />
      </svg>
    ),
    roles: null,
  },
  {
    href: '/dashboard/assinatura',
    label: 'Assinatura',
    busca: ['Plano', 'Pagamento', 'Fatura', 'Cobrança'],
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 8.25h19.5M2.25 9h19.5m-16.5 5.25h6m-6 2.25h3m-3.75 3h15a2.25 2.25 0 002.25-2.25V6.75A2.25 2.25 0 0019.5 4.5h-15a2.25 2.25 0 00-2.25 2.25v10.5A2.25 2.25 0 004.5 19.5z" />
      </svg>
    ),
    roles: ['ADMIN', 'SUPER_ADMIN', 'TRAFFIC_MANAGER'] as string[],
  },
  {
    href: '/dashboard/organizations',
    label: 'Organizações',
    busca: ['Cota de IA', 'Empresas'],
    icon: (
      <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
      </svg>
    ),
    roles: ['SUPER_ADMIN'] as string[],
  },
  // A "Configuração Inicial" (/onboarding) NÃO tem item de menu de propósito.
  // O wizard continua existindo e roda uma vez, logo depois do pagamento
  // (app/assinatura/page.tsx). Fora dali, quem manda é "Perfil da empresa": lá todo
  // ponto que falta tem link para a tela onde ele se resolve (Integrações, RADAR,
  // CRM, Inteligência Criativa), então dois itens de setup no menu seriam o mesmo
  // trabalho em dois lugares — e o do wizard sumia ao concluir, o que fazia a
  // plataforma dizer "pronto" com o cliente na metade da nota.
];

// Faixa de confirmação de e-mail. Sem ela, quem não recebeu o e-mail (spam, endereço
// digitado errado) não tem como pedir outro nem sabe que está pendente — a verificação
// vira um recurso invisível. Não bloqueia o uso do produto: só avisa e oferece o reenvio.
function AvisoEmailNaoConfirmado() {
  const { user } = useAuth();
  const [estado, setEstado] = useState<'idle' | 'enviando' | 'enviado' | 'erro'>('idle');
  const [mensagem, setMensagem] = useState('');

  if (user?.emailVerified !== false) return null;

  const reenviar = async () => {
    setEstado('enviando');
    try {
      const r = await apiService.resendVerification();
      setEstado('enviado');
      setMensagem(r.message);
    } catch (e: any) {
      setEstado('erro');
      setMensagem(e?.response?.data?.message ?? 'Não foi possível reenviar agora.');
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:px-6"
      style={{ backgroundColor: 'var(--badge-warn-bg)', borderBottom: '1px solid var(--border)' }}>
      <span className="text-sm" style={{ color: 'var(--badge-warn-text)' }}>
        {estado === 'enviado'
          ? mensagem
          : <>Confirme seu e-mail <strong>{user.email}</strong> para garantir o acesso à conta.</>}
      </span>

      {estado !== 'enviado' && (
        <button onClick={() => void reenviar()} disabled={estado === 'enviando'}
          className="text-sm font-semibold underline underline-offset-2 disabled:opacity-60"
          style={{ color: 'var(--badge-warn-text)' }}>
          {estado === 'enviando' ? 'Enviando…' : 'Reenviar e-mail'}
        </button>
      )}

      {estado === 'erro' && (
        <span className="text-xs" style={{ color: 'var(--badge-error-text)' }}>{mensagem}</span>
      )}
    </div>
  );
}

// Lembrete de fim de assinatura. O acesso acaba no dia em que a fatura vence, sem
// tolerância — sem isto o primeiro aviso seria a própria tela de bloqueio. Só para
// ADMIN: é quem paga (vendedor não tem o que fazer com o aviso).
const AVISAR_COM_DIAS = 5;

function AvisoAssinaturaEncerrando() {
  const { user } = useAuth();
  const [fim, setFim] = useState<string | null>(null);
  const ehAdmin = user?.role === UserRole.ADMIN;

  useEffect(() => {
    if (!ehAdmin) return;
    apiService.getBillingStatus()
      .then((r) => setFim(r.data.subscriptionEnds))
      .catch(() => {}); // silencioso: o dashboard não pode quebrar por causa do lembrete
  }, [ehAdmin]);

  if (!ehAdmin || !fim) return null;

  // Dias de calendário (no fuso de quem está olhando), não blocos de 24h: acesso que
  // acaba hoje à noite tem que dizer "hoje", não "em 1 dia".
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const diaFim = new Date(fim);
  diaFim.setHours(0, 0, 0, 0);
  const dias = Math.round((diaFim.getTime() - hoje.getTime()) / 86_400_000);
  if (dias < 0 || dias > AVISAR_COM_DIAS) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:px-6"
      style={{ backgroundColor: 'var(--badge-warn-bg)', borderBottom: '1px solid var(--border)' }}>
      {/* Texto em --text-primary: o amarelo de aviso sobre o fundo de aviso mede 2,74:1
          no tema claro. A cor semântica fica só no marcador. */}
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: 'var(--badge-warn-text)' }} />
      <span className="text-sm" style={{ color: 'var(--text-primary)' }}>
        {dias === 0
          ? 'Sua assinatura encerra hoje.'
          : `Sua assinatura encerra em ${dias} dia${dias === 1 ? '' : 's'}.`}
      </span>
      <Link href="/dashboard/assinatura" className="text-sm font-semibold underline underline-offset-2"
        style={{ color: 'var(--text-primary)' }}>
        Ver assinatura
      </Link>
    </div>
  );
}

// useSearchParams (aba ativa do submenu do Dashboard) exige Suspense no App Router.
export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return <Suspense fallback={null}><DashboardLayoutConteudo>{children}</DashboardLayoutConteudo></Suspense>;
}

function DashboardLayoutConteudo({ children }: { children: React.ReactNode }) {
  const { user, organization, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const abaParam = useSearchParams().get('aba');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Estado para TRAFFIC_MANAGER: lista de clientes e org selecionada
  const isTrafficManager = user?.role === UserRole.TRAFFIC_MANAGER;
  const { temGrowth } = usePlano();
  const telaBloqueada = temGrowth ? undefined : telaDoGrowth(pathname);
  // Subitens só-admin do menu (ex: Disparos)
  const canBroadcast = !!user && [UserRole.ADMIN, UserRole.SUPER_ADMIN, UserRole.TRAFFIC_MANAGER].includes(user.role);
  const isVendedor = user?.role === UserRole.USER;
  const childVisivel = (c: NavChild) => (!c.adminOnly || canBroadcast || (!!c.vendedor && isVendedor)) && podeAbrir(user, c.href.split('?')[0]!);
  // Área desligada para este usuário (ou só de admin): vai para o CRM, sem montar a tela.
  const semAcesso = !podeAbrir(user, pathname);
  useEffect(() => {
    if (semAcesso) router.replace(TELA_INICIAL_CRM);
  }, [semAcesso, router]);
  const [clientOrgs, setClientOrgs] = useState<TrafficManagerClient[]>([]);
  const [selectedOrgId, setSelectedOrgId] = useState<string>('');

  // CRM Cortex no menu: só para orgs SEM Kommo conectado (ativado ou disponível pra ativar)
  const [crmVisible, setCrmVisible] = useState(false);
  const [crmEnabled, setCrmEnabled] = useState(false);
  useEffect(() => {
    apiService.getCrmStatus().then((res) => {
      if (res.success) {
        setCrmVisible(res.data.enabled || !res.data.kommoConnected);
        setCrmEnabled(res.data.enabled);
      }
    }).catch(() => {});
  }, []);

  // Celular = só o CRM (pedido do Ruan, 15/12): os painéis não cabem na tela. Vale
  // para empresa com o CRM ativo; as outras seguem vendo tudo.
  const isPhone = useIsPhone();
  const soCrmNoCelular = isPhone && crmEnabled;
  const abreNoCelular = (href: string) =>
    TELAS_NO_CELULAR.some((base) => href === base || href.startsWith(base + '/'));
  useEffect(() => {
    if (soCrmNoCelular && !abreNoCelular(pathname)) router.replace(TELA_INICIAL_CRM);
  }, [soCrmNoCelular, pathname, router]);

  // Conversas não respondidas: quem está esperando resposta só aparecia dentro
  // do CRM — de qualquer outra tela ninguém ficava sabendo. O número vem do
  // banco (GET /crm/unread-count), não da lista carregada: o contador antigo
  // era client-side sobre 100 cards e escondia gente esperando.
  const [unreadCrm, setUnreadCrm] = useState(0);
  useEffect(() => {
    if (!crmEnabled) return;
    let vivo = true;
    const buscar = () => {
      apiService.getCrmUnreadCount()
        .then((res) => { if (vivo && res.success) setUnreadCrm(res.data.count); })
        .catch(() => {}); // silencioso: o menu não pode quebrar por causa do badge
    };
    buscar();
    // 60s: o WhatsApp do vendedor é o canal urgente, aqui basta não ficar velho.
    const t = setInterval(buscar, 60_000);
    return () => { vivo = false; clearInterval(t); };
  }, [crmEnabled, pathname]);

  // Título da aba: o vendedor costuma estar em outra aba. "(3) Cromalex Growth"
  // avisa sem ele precisar voltar ao sistema.
  useEffect(() => {
    const base = 'Cromalex Growth';
    document.title = unreadCrm > 0 ? `(${unreadCrm}) ${base}` : base;
  }, [unreadCrm, pathname]);

  // Submenus (Dashboard, CRM): por padrão seguem a rota (aberto quando se está na
  // seção); ao clicar na seta, a escolha do usuário passa a valer.
  const [menuToggled, setMenuToggled] = useState<Record<string, boolean>>({});

  // Subitem com ?aba= (abas do Dashboard) acende pela aba da URL, não só pelo caminho.
  const abaAtual = abaDaUrl(abaParam, temGrowth);
  const childIsActive = (href: string) => {
    const [base, query] = href.split('?');
    if (query) return pathname === base && new URLSearchParams(query).get('aba') === abaAtual;
    return pathname === href || pathname.startsWith(href + '/');
  };
  const childBloqueado = (c: NavChild) => !temGrowth && (!!c.soGrowth || c.href in TELAS_DO_GROWTH);

  // Destinos da busca: o mesmo menu, com o mesmo filtro de quem vê o quê.
  const destinosBusca = useMemo(() => {
    const out: DestinoBusca[] = [];
    for (const item of NAV_ITEMS) {
      if (item.href.startsWith('/dashboard/crm') && !crmVisible) continue;
      if (item.roles && (!user || !item.roles.includes(user.role))) continue;
      if (!podeAbrir(user, item.href)) continue;
      if (soCrmNoCelular && !abreNoCelular(item.href)) continue;
      const filhos = (('children' in item ? item.children : undefined) as NavChild[] | undefined) ?? [];
      // O "Dashboard" puro só abriria a aba padrão — as abas já estão na lista.
      if (item.href !== '/dashboard') {
        out.push({ titulo: item.label, href: item.href, termos: 'busca' in item ? item.busca : undefined, bloqueado: !temGrowth && item.href in TELAS_DO_GROWTH });
      }
      for (const c of filhos) {
        if (!childVisivel(c)) continue;
        out.push({ titulo: c.label, caminho: item.label, href: c.href, termos: c.busca, bloqueado: childBloqueado(c) });
      }
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [crmVisible, user, temGrowth, canBroadcast, isVendedor, soCrmNoCelular]);

  useEffect(() => {
    if (!isTrafficManager) return;
    apiService.getMyClients().then((res) => {
      if (res.success && res.data.length > 0) {
        setClientOrgs(res.data);
        const saved = apiService.getSelectedClientOrgId();
        const valid = res.data.find((o) => o.id === saved);
        const initial = valid ? valid.id : res.data[0].id;
        setSelectedOrgId(initial);
        apiService.setSelectedClientOrgId(initial);
      }
    }).catch(() => {});
  }, [isTrafficManager]);

  const handleClientChange = (orgId: string) => {
    setSelectedOrgId(orgId);
    apiService.setSelectedClientOrgId(orgId);
    // Navegação completa para forçar remount de todos os hooks de dados
    window.location.href = window.location.pathname;
  };

  const handleLogout = () => {
    logout();
    router.push('/auth/login');
  };

  const renderNavLinks = (expanded: boolean) =>
    NAV_ITEMS
      .filter((item) => (!item.href.startsWith('/dashboard/crm') || crmVisible) && podeAbrir(user, item.href)
        && (!soCrmNoCelular || abreNoCelular(item.href)))
      .map((item) => {
      const exact = 'exact' in item && item.exact;
      const childItems = (('children' in item ? item.children : undefined) as NavChild[] | undefined)
        ?.filter(childVisivel);
      const algumFilhoAtivo = !!childItems?.some((c) => childIsActive(c.href));
      // O Dashboard é coberto pelas abas: com uma aba acesa, o pai não acende junto.
      const isActive = (exact
        ? pathname === item.href
        : (pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href))))
        && !(expanded && algumFilhoAtivo);

      // Item com submenu (Dashboard, CRM) e sidebar expandida → linha com seta + filhos indentados.
      // Recolhida (só ícone): cai no render padrão (submenu não faz sentido sem rótulo).
      if (childItems && childItems.length > 0 && expanded) {
        const menuOpen = menuToggled[item.href] ?? (pathname === item.href || algumFilhoAtivo);
        const node = (
          <div key={item.href}>
            <div
              className="flex items-center rounded-lg"
              style={isActive ? { backgroundColor: 'var(--accent-fill)' } : undefined}
            >
              <Link
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-3 flex-1 min-w-0 px-2.5 py-2 text-sm transition-colors"
                style={{ color: isActive ? 'var(--on-accent)' : 'var(--text-secondary)', fontWeight: isActive ? 600 : undefined }}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.href === '/dashboard/crm' && <UnreadBadge count={unreadCrm} />}
              </Link>
              <button
                onClick={() => setMenuToggled((m) => ({ ...m, [item.href]: !menuOpen }))}
                className="px-2 py-2 shrink-0 transition-transform"
                style={{ color: isActive ? 'var(--on-accent)' : 'var(--text-muted)' }}
                aria-label={menuOpen ? `Recolher submenu do ${item.label}` : `Expandir submenu do ${item.label}`}
                aria-expanded={menuOpen}
              >
                <svg className={`h-4 w-4 transition-transform duration-150 ${menuOpen ? 'rotate-180' : ''}`} viewBox="0 0 20 20" fill="none">
                  <path d="M5.5 7.5 10 12l4.5-4.5" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>
            {menuOpen && childItems.map((child) => {
              const childActive = childIsActive(child.href);
              return (
                <Link
                  key={child.href}
                  href={child.href}
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center rounded-lg py-2 pr-2.5 text-sm transition-colors"
                  style={childActive
                    ? { backgroundColor: 'var(--accent-fill)', color: 'var(--on-accent)', fontWeight: 600, paddingLeft: '44px' }
                    : { color: 'var(--text-secondary)', paddingLeft: '44px' }}
                  onMouseEnter={e => { if (!childActive) { e.currentTarget.style.backgroundColor = 'var(--border)'; e.currentTarget.style.color = 'var(--text-primary)'; } }}
                  onMouseLeave={e => { if (!childActive) { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = 'var(--text-secondary)'; } }}
                >
                  {child.label}
                  {childBloqueado(child) && (
                    <span className="ml-auto" title="Não faz parte do plano CRM"><IconeCadeado className="h-3.5 w-3.5" /></span>
                  )}
                </Link>
              );
            })}
          </div>
        );
        return item.roles ? (
          <PermissionGuard key={item.href} requiredRoles={item.roles}>{node}</PermissionGuard>
        ) : node;
      }

      const link = (
        <Link
          key={item.href}
          href={item.href}
          onClick={() => setMobileMenuOpen(false)}
          className={`flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm transition-colors ${!expanded ? 'justify-center' : ''}`}
          style={
            isActive
              ? { backgroundColor: 'var(--accent-fill)', color: 'var(--on-accent)', fontWeight: 600 }
              : { color: 'var(--text-secondary)' }
          }
          onMouseEnter={e => { if (!isActive) { e.currentTarget.style.backgroundColor = 'var(--border)'; e.currentTarget.style.color = 'var(--text-primary)'; } }}
          onMouseLeave={e => { if (!isActive) { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = 'var(--text-secondary)'; } }}
          title={!expanded ? (!temGrowth && item.href in TELAS_DO_GROWTH ? `${item.label} — não faz parte do plano CRM` : item.label) : undefined}
        >
          {/* Sidebar recolhida: o número não cabe, então vira um ponto sobre o
              ícone — o aviso não pode depender de o menu estar aberto. */}
          {item.href === '/dashboard/crm' && !expanded && unreadCrm > 0 ? (
            <span className="relative flex" title={`${unreadCrm} conversa(s) sem resposta`}>
              {item.icon}
              <span
                className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: '#ef4444', border: '2px solid var(--bg-surface)' }}
              />
            </span>
          ) : (
            item.icon
          )}
          {expanded && <span>{item.label}</span>}
          {expanded && item.href === '/dashboard/crm' && <UnreadBadge count={unreadCrm} />}
          {expanded && !temGrowth && item.href in TELAS_DO_GROWTH && (
            <span className="ml-auto" title="Não faz parte do plano CRM"><IconeCadeado className="h-3.5 w-3.5" /></span>
          )}
        </Link>
      );

      return item.roles ? (
        <PermissionGuard key={item.href} requiredRoles={item.roles}>
          {link}
        </PermissionGuard>
      ) : link;
    });

  // min-w-0: sem ele o <main> (flex item) estica até a largura do conteúdo e a
  // PÁGINA inteira ganha scroll horizontal — o kanban do CRM depende de o
  // overflow-x-auto interno agir (o default de flex item é min-width:auto)
  const mainClass = sidebarOpen
    ? 'flex-1 min-w-0 transition-all duration-200 min-h-screen md:ml-56'
    : 'flex-1 min-w-0 transition-all duration-200 min-h-screen md:ml-16';

  return (
    <ProtectedRoute>
      <div className="min-h-screen flex">
        {/* Mobile backdrop */}
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-40 bg-black/60 md:hidden"
            onClick={() => setMobileMenuOpen(false)}
          />
        )}

        {/* Mobile sidebar drawer */}
        <aside
          className={`fixed inset-y-0 left-0 z-50 w-64 flex flex-col md:hidden transition-transform duration-200 ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
          style={{ backgroundColor: 'var(--bg-sidebar)', borderRight: '1px solid var(--border)' }}
        >
          <div
            className="flex items-center justify-between px-4 h-14 shrink-0"
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            <div className="flex items-center gap-2">
              <LogoCromalex size={24} />
              <div className="flex flex-col items-start gap-0.5 min-w-0">
                <span className="text-sm font-semibold whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>Cromalex Growth</span>
                <BetaBadge />
              </div>
            </div>
            <button
              onClick={() => setMobileMenuOpen(false)}
              className="p-1.5 rounded-md transition-colors"
              style={{ color: 'var(--text-muted)' }}
              aria-label="Fechar menu"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
          <nav className="flex-1 py-4 space-y-0.5 px-2 overflow-y-auto">
            {renderNavLinks(true)}
          </nav>
          <div className="p-2 shrink-0" style={{ borderTop: '1px solid var(--border)' }}>
            <button
              onClick={handleLogout}
              className="flex items-center gap-3 w-full rounded-lg px-2.5 py-2 text-sm transition-colors"
              style={{ color: 'var(--text-muted)' }}
              onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'var(--border)'; e.currentTarget.style.color = 'var(--text-secondary)'; }}
              onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)'; }}
            >
              <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" />
              </svg>
              <span>Sair</span>
            </button>
          </div>
        </aside>

        {/* Desktop sidebar */}
        <aside
          className={`${sidebarOpen ? 'w-56' : 'w-16'} fixed h-screen flex flex-col transition-all duration-200 z-20 max-md:hidden`}
          style={{ backgroundColor: 'var(--bg-sidebar)', borderRight: '1px solid var(--border)' }}
        >
          <div
            className={`flex items-center h-14 shrink-0 ${sidebarOpen ? 'justify-between px-4' : 'justify-center'}`}
            style={{ borderBottom: '1px solid var(--border)' }}
          >
            {sidebarOpen && (
              <div className="flex items-center gap-2">
                <LogoCromalex size={24} />
                {/* Coluna: com o chip ao lado, o nome da marca quebrava em duas linhas. */}
                <div className="flex flex-col items-start gap-0.5 min-w-0">
                  <span className="text-sm font-semibold whitespace-nowrap" style={{ color: 'var(--text-primary)' }}>Cromalex Growth</span>
                  <BetaBadge />
                </div>
              </div>
            )}
            <button
              onClick={() => setSidebarOpen(!sidebarOpen)}
              className="p-1.5 rounded-md transition-colors"
              style={{ color: 'var(--text-muted)' }}
              onMouseEnter={e => (e.currentTarget.style.backgroundColor = 'var(--border)')}
              onMouseLeave={e => (e.currentTarget.style.backgroundColor = 'transparent')}
              aria-label="Toggle sidebar"
            >
              <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5M3.75 17.25h16.5" />
              </svg>
            </button>
          </div>
          <nav className="flex-1 py-4 space-y-0.5 px-2 overflow-y-auto">
            {renderNavLinks(sidebarOpen)}
          </nav>
          <div className="p-2 shrink-0" style={{ borderTop: '1px solid var(--border)' }}>
            <button
              onClick={handleLogout}
              className={`flex items-center gap-3 w-full rounded-lg px-2.5 py-2 text-sm transition-colors ${!sidebarOpen ? 'justify-center' : ''}`}
              style={{ color: 'var(--text-muted)' }}
              onMouseEnter={e => { e.currentTarget.style.backgroundColor = 'var(--border)'; e.currentTarget.style.color = 'var(--text-secondary)'; }}
              onMouseLeave={e => { e.currentTarget.style.backgroundColor = 'transparent'; e.currentTarget.style.color = 'var(--text-muted)'; }}
              title={!sidebarOpen ? 'Sair' : undefined}
            >
              <svg className="h-5 w-5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15M12 9l-3 3m0 0l3 3m-3-3h12.75" />
              </svg>
              {sidebarOpen && <span>Sair</span>}
            </button>
          </div>
        </aside>

        {/* Main content */}
        <main className={mainClass}>
          {/* Topbar */}
          <div
            className="sticky top-0 z-10"
            style={{ backgroundColor: 'color-mix(in srgb, var(--bg-sidebar) 85%, transparent)', borderBottom: '1px solid var(--border)', backdropFilter: 'blur(12px)' }}
          >
            <div className="px-4 sm:px-6 h-14 flex items-center gap-3">
              {/* Mobile hamburger */}
              <button
                className="md:hidden p-1.5 rounded-md shrink-0"
                style={{ color: 'var(--text-muted)' }}
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Abrir menu"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5M3.75 17.25h16.5" />
                </svg>
              </button>

              {/* TRAFFIC_MANAGER: seletor de cliente — oculto na aba Gestão (visão geral de todos os clientes) */}
              {isTrafficManager && pathname !== '/dashboard/gestor' ? (
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5} style={{ color: 'var(--accent)' }}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 21h16.5M4.5 3h15M5.25 3v18m13.5-18v18M9 6.75h1.5m-1.5 3h1.5m-1.5 3h1.5m3-6H15m-1.5 3H15m-1.5 3H15M9 21v-3.375c0-.621.504-1.125 1.125-1.125h3.75c.621 0 1.125.504 1.125 1.125V21" />
                  </svg>
                  <span className="text-xs shrink-0" style={{ color: 'var(--text-muted)' }}>Cliente:</span>
                  {clientOrgs.length === 0 ? (
                    <span className="text-sm" style={{ color: 'var(--text-muted)' }}>Carregando...</span>
                  ) : (
                    <ClientSelector clients={clientOrgs} selectedOrgId={selectedOrgId} onChange={handleClientChange} />
                  )}
                </div>
              ) : (
                <span className="text-sm font-medium flex-1 truncate" style={{ color: 'var(--text-primary)' }}>
                  {organization?.name ?? 'Dashboard'}
                </span>
              )}

              <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                <BuscaGlobal destinos={destinosBusca} />
                <span
                  className="hidden sm:inline text-xs px-2 py-0.5 rounded-full font-medium"
                  style={{ backgroundColor: isTrafficManager ? 'rgba(168,85,247,0.12)' : 'var(--accent-dim)', color: isTrafficManager ? '#c084fc' : 'var(--accent)' }}
                >
                  {user?.role ?? 'USER'}
                </span>
                <Link
                  href="/dashboard/conta"
                  className="flex items-center gap-2 rounded-full pl-1 pr-2 py-1 transition-colors hover:bg-[var(--bg-elevated)]"
                  title="Minha conta"
                  aria-label={`Minha conta${user?.name ? ` — ${user.name}` : ''}`}
                >
                  {user?.avatar ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={user.avatar} alt="" width={28} height={28} className="rounded-full object-cover shrink-0" style={{ width: 28, height: 28 }} />
                  ) : (
                    <span
                      className="rounded-full flex items-center justify-center text-[11px] font-bold shrink-0"
                      style={{ width: 28, height: 28, backgroundColor: 'var(--accent-fill)', color: 'var(--on-accent)' }}
                      aria-hidden
                    >
                      {(user?.name ?? '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() ?? '').join('') || '?'}
                    </span>
                  )}
                  <span className="hidden sm:inline text-sm max-w-[120px] truncate" style={{ color: 'var(--text-secondary)' }}>{user?.name}</span>
                </Link>
                <ThemeToggle />
              </div>
            </div>
          </div>

          <AvisoEmailNaoConfirmado />
          <AvisoAssinaturaEncerrando />
          <InstalarApp />

          <div className="p-4 sm:p-6">
            {semAcesso ? null : telaBloqueada
              ? <RecursoBloqueado titulo={TELAS_DO_GROWTH[telaBloqueada]!.titulo} texto={TELAS_DO_GROWTH[telaBloqueada]!.texto} />
              : children}
          </div>
        </main>
      </div>
    </ProtectedRoute>
  );
}
import { User, UserRole } from '@/types';

// Acessos por usuário (30/11/2026): espelha `lib/accessAreas.ts` do backend, que é quem barra
// de verdade (403 AREA_BLOCKED). Aqui some do menu, da busca e a tela não abre.
// `blockedAreas` guarda o que está DESLIGADO; vazio = vê tudo.
export type AccessArea =
  | 'DASHBOARD' | 'REPORTS' | 'AUTO_REPORTS' | 'SEO' | 'PROFILE' | 'PRODUCTS' | 'BROADCASTS' | 'AUTOMATIONS';

export const AREAS: { id: AccessArea; grupo: 'CRM' | 'Gestão'; titulo: string; texto: string; rota: string; soVendedor?: boolean }[] = [
  { id: 'PRODUCTS', grupo: 'CRM', titulo: 'Produtos', texto: 'Tela do catálogo, só consulta. A venda por produto continua funcionando.', rota: '/dashboard/crm/produtos', soVendedor: true },
  { id: 'BROADCASTS', grupo: 'CRM', titulo: 'Disparos', texto: 'Mensagem em massa pelo WhatsApp da própria pessoa.', rota: '/dashboard/crm/disparos', soVendedor: true },
  { id: 'AUTOMATIONS', grupo: 'CRM', titulo: 'Automações', texto: 'Só as da própria pessoa, nos cards dela.', rota: '/dashboard/crm/automacoes', soVendedor: true },
  { id: 'DASHBOARD', grupo: 'Gestão', titulo: 'Dashboard', texto: 'Investimento, ROAS, vendas da empresa, metas e ranking.', rota: '/dashboard' },
  { id: 'REPORTS', grupo: 'Gestão', titulo: 'Relatórios de campanha', texto: 'Análise das campanhas feita pela IA.', rota: '/dashboard/reports' },
  { id: 'AUTO_REPORTS', grupo: 'Gestão', titulo: 'Relatórios Auto.', texto: 'Envios agendados por WhatsApp e Telegram.', rota: '/dashboard/relatorios' },
  { id: 'SEO', grupo: 'Gestão', titulo: 'SEO / AIO', texto: 'Diagnóstico do site no Google e nas IAs.', rota: '/dashboard/seo' },
  { id: 'PROFILE', grupo: 'Gestão', titulo: 'Perfil da empresa', texto: 'Dados da empresa e nota de configuração.', rota: '/dashboard/perfil' },
];

// Mexem na empresa inteira: nunca para vendedor ou Viewer, sem chave que libere.
const SO_ADMIN = ['/dashboard/integrations', '/dashboard/dados-manuais', '/dashboard/criativo', '/dashboard/crm/criativos'];

export const TELA_INICIAL_CRM = '/dashboard/crm';

/** Papéis que o gerenciador de acessos alcança. */
export const temAcessoRestrito = (role?: UserRole): boolean => role === UserRole.USER || role === UserRole.VIEWER;

const dentroDe = (rota: string, pathname: string) => pathname === rota || pathname.startsWith(rota + '/');

/** A rota (sem query) abre para este usuário? Vale para o menu, a busca e a própria tela. */
export function podeAbrir(user: Pick<User, 'role' | 'blockedAreas'> | null, pathname: string): boolean {
  if (!user || !temAcessoRestrito(user.role)) return true;
  if (SO_ADMIN.some((r) => dentroDe(r, pathname))) return false;
  // '/dashboard' é prefixo de tudo: casa exato (e com a Evolução, que redireciona para ele).
  const area = AREAS.find((a) => a.id === 'DASHBOARD'
    ? pathname === a.rota || dentroDe('/dashboard/historico', pathname)
    : dentroDe(a.rota, pathname));
  return !area || !(user.blockedAreas ?? []).includes(area.id);
}

'use client';

import { Suspense, useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/AuthContext';
import { apiService } from '@/lib/api';
import type { BillingCycle, PlanOption } from '@/types';
import Link from 'next/link';
import LogoCromalex from '@/components/LogoCromalex';

function Spinner() {
  return (
    <svg className="animate-spin h-4 w-4" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}

// Conteúdo de cada plano. No visual Cromalex todos usam o limão: o plano escolhido
// se destaca pela borda e pela lista aberta, não por uma cor própria.
// O conteúdo de `inclui` vem do que os planos REALMENTE entregam (planLimits.ts):
// limite de usuários, cap de clientes no CRM e integração Kommo.
const IDENTIDADE: Record<string, {
  cor: string;
  corSuave: string;
  chamada: string;
  publico: string;
  inclui: string[];
}> = {
  DEMO: {
    cor: 'var(--accent)',
    corSuave: 'var(--accent-dim)',
    chamada: 'Para conhecer a plataforma',
    publico: 'até 4 usuários · mensal',
    inclui: ['Meta Ads e Google Ads no mesmo painel', 'CRM Cromalex sem limite de clientes', 'Relatórios e insights de IA'],
  },
  CRM: {
    cor: 'var(--accent)',
    corSuave: 'var(--accent-dim)',
    chamada: 'Só o CRM',
    publico: '1 usuário',
    inclui: ['CRM Cromalex sem limite de clientes', 'WhatsApp da equipe dentro do CRM', 'Automações e disparos'],
  },
  STARTER: {
    cor: 'var(--accent)',
    corSuave: 'var(--accent-dim)',
    chamada: 'Growth + CRM',
    publico: 'até 4 usuários',
    inclui: ['Meta Ads e Google Ads no mesmo painel', 'CRM Cromalex sem limite de clientes', 'Relatórios e insights de IA'],
  },
  PROFESSIONAL: {
    cor: 'var(--accent)',
    corSuave: 'var(--accent-dim)',
    chamada: 'Para equipe pequena',
    publico: 'até 3 usuários',
    inclui: ['Tudo do Starter', 'CRM Cromalex sem limite de clientes', 'Integração com o Kommo'],
  },
  ENTERPRISE: {
    cor: 'var(--accent)',
    corSuave: 'var(--accent-dim)',
    chamada: 'Para agência',
    publico: 'usuários ilimitados',
    inclui: ['Tudo do Professional', 'Usuários sem limite', 'Vários clientes na mesma conta'],
  },
};

const ROTULO_CICLO: Record<BillingCycle, string> = {
  MONTHLY: 'Mensal',
  SEMIANNUAL: 'Semestral',
  ANNUAL: 'Anual',
};

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function BannerPlano({
  opcao, ciclo, selecionado, onSelect,
}: {
  opcao: PlanOption;
  ciclo: BillingCycle;
  selecionado: boolean;
  onSelect: () => void;
}) {
  const id = IDENTIDADE[opcao.plan] ?? IDENTIDADE.STARTER!;
  const info = opcao.cycles.find((c) => c.cycle === ciclo) ?? opcao.cycles[0]!;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selecionado}
      className="banner-plano group relative w-full overflow-hidden rounded-2xl px-5 py-4 text-left"
      style={{
        background: selecionado
          ? `linear-gradient(100deg, ${id.corSuave} 0%, var(--bg-surface) 62%)`
          : 'var(--bg-surface)',
        border: `1px solid ${selecionado ? id.cor : 'var(--border)'}`,
        boxShadow: selecionado ? `0 0 0 1px ${id.cor}` : 'none',
      }}
    >
      {/* Barra de cor: identidade do plano mesmo quando não selecionado */}
      <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: id.cor, opacity: selecionado ? 1 : 0.45 }} />

      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-bold tracking-wide" style={{ color: selecionado ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
              {opcao.plan}
            </span>
          </div>
          <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>
            {id.chamada} · {id.publico}
          </p>
        </div>

        <div className="shrink-0 text-right">
          <p className="ui-big leading-none tabular-nums tracking-tight"
            style={{ color: selecionado ? id.cor : 'var(--text-secondary)' }}>
            {brl(info.monthlyEquivalent)}
          </p>
          <p className="mt-1 text-[11px]" style={{ color: 'var(--text-muted)' }}>por mês</p>
        </div>
      </div>

      {/* A economia é o argumento do ciclo longo — precisa ser legível SEM precisar
          selecionar o plano, por isso mantém o verde nos dois estados. */}
      {/* info.cycle, não `ciclo`: o DEMO só tem mensal, então com o seletor em Anual
          este card cai no mensal — e dizer "a cada 1 meses · economiza R$ 0,00" seria
          texto errado em cima de um preço certo. */}
      {info.cycle !== 'MONTHLY' && (
        <p className="mt-2 text-[11px]" style={{ color: 'var(--badge-success-text)' }}>
          {brl(info.total)} a cada {info.months} meses · você economiza <strong>{brl(info.savings)}</strong>
        </p>
      )}

      {/* Só o plano escolhido abre a lista: mantém a coluna respirando */}
      <div className="grid transition-[grid-template-rows] duration-300"
        style={{ gridTemplateRows: selecionado ? '1fr' : '0fr' }}>
        <ul className="overflow-hidden">
          {id.inclui.map((item) => (
            <li key={item} className="mt-2 flex items-start gap-2 text-xs first:mt-3" style={{ color: 'var(--text-secondary)' }}>
              <span aria-hidden style={{ color: id.cor }}>✓</span>
              {item}
            </li>
          ))}
        </ul>
      </div>
    </button>
  );
}

function RegisterContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { register } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formData, setFormData] = useState({ email: '', password: '', name: '', organizationName: '' });
  const [refCode, setRefCode] = useState<string | null>(null);
  const [claimToken, setClaimToken] = useState<string | null>(null);
  const [claimInfo, setClaimInfo] = useState<{ valid: boolean; organizationName?: string; managerName?: string | null } | null>(null);
  // Link de cortesia (gerado pelo super admin): o plano e os dias grátis vêm do link.
  const [cortesiaToken, setCortesiaToken] = useState<string | null>(null);
  const [cortesiaInfo, setCortesiaInfo] = useState<{ valid: boolean; plan?: string; days?: number; managerName?: string | null } | null>(null);
  const [planos, setPlanos] = useState<PlanOption[]>([]);
  const [plano, setPlano] = useState('STARTER');
  const [ciclo, setCiclo] = useState<BillingCycle>('MONTHLY');

  // Quem chega por claim assume uma org que já existe (e já tem plano) — não escolhe nada.
  // Quem chega por cortesia já tem plano definido pelo link.
  const cortesiaValida = !!cortesiaToken && !!cortesiaInfo?.valid;
  const escolhePlano = !claimInfo?.valid && !cortesiaValida;

  useEffect(() => {
    apiService.getPlans().then((r) => setPlanos(r.data)).catch(() => setPlanos([]));
  }, []);

  // Lê ref= (link de registro do gestor) e claim= (link para assumir um dashboard) da URL
  useEffect(() => {
    const ref = searchParams.get('ref');
    if (ref) setRefCode(ref);

    // plano= e ciclo= vêm do botão "Assinar" da landing: já abre no que a pessoa escolheu.
    const planoUrl = searchParams.get('plano');
    if (planoUrl === 'CRM' || planoUrl === 'STARTER') setPlano(planoUrl);
    const cicloUrl = searchParams.get('ciclo');
    if (cicloUrl === 'MONTHLY' || cicloUrl === 'SEMIANNUAL' || cicloUrl === 'ANNUAL') setCiclo(cicloUrl);

    const cortesia = searchParams.get('cortesia');
    if (cortesia) {
      setCortesiaToken(cortesia);
      apiService.getCourtesyInfo(cortesia).then((res) => setCortesiaInfo(res.data)).catch(() => setCortesiaInfo({ valid: false }));
    }

    const claim = searchParams.get('claim');
    if (claim) {
      setClaimToken(claim);
      apiService.getClaimInfo(claim).then((res) => {
        setClaimInfo(res.data);
        if (res.data.valid && res.data.organizationName) {
          setFormData((prev) => ({ ...prev, organizationName: res.data.organizationName! }));
        }
      }).catch(() => setClaimInfo({ valid: false }));
    }
  }, [searchParams]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async () => {
    setError(null);
    if (formData.password.length < 8) { setError('Senha deve ter no mínimo 8 caracteres'); return; }
    setIsLoading(true);
    try {
      const response = await register({
        ...formData,
        ...(escolhePlano ? { plan: plano, billingCycle: cicloEfetivo } : {}),
        ...(refCode ? { ref: refCode } : {}),
        ...(claimToken && claimInfo?.valid ? { claim: claimToken } : {}),
        ...(cortesiaValida && cortesiaToken ? { cortesia: cortesiaToken } : {}),
      });
      if (response.success) {
        // Quem entra por claim assume uma org que o gestor JÁ configurou — inclusive as
        // integrações, que são copiadas na criação do cliente. Mandar essa pessoa para o
        // wizard seria pedir que conectasse o que já está conectado.
        // Cortesia: a conta já nasce liberada (dias grátis), então vai direto ao wizard.
        if (cortesiaValida) {
          sessionStorage.setItem('onboarding_new_account', 'true');
          router.push('/onboarding');
          return;
        }
        if (claimToken && claimInfo?.valid) {
          router.push('/dashboard');
          return;
        }
        // A org nova nasce vencida (é assim que o gate funciona) e o wizard não consulta
        // rota bloqueada no mount — ou seja, ele abriria normalmente para quem ainda não
        // pagou. O pagamento vem primeiro; a flag abaixo leva ao wizard depois de liberar.
        sessionStorage.setItem('onboarding_new_account', 'true');
        router.push('/assinatura?motivo=EXPIRED');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar conta. Tente novamente.');
    } finally {
      setIsLoading(false);
    }
  };

  const inputStyle = {
    backgroundColor: 'var(--bg-base)',
    border: '1px solid var(--input-border)',
    color: 'var(--text-primary)',
  };

  const onFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    e.target.style.borderColor = 'var(--accent)';
    e.target.style.boxShadow = '0 0 0 1px var(--accent)';
  };

  const onBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    e.target.style.borderColor = 'var(--input-border)';
    e.target.style.boxShadow = 'none';
  };

  const planoAtual = planos.find((p) => p.plan === plano);
  // O DEMO só existe no mensal: com o seletor em Anual, cai no ciclo que o plano tem.
  const infoAtual = planoAtual?.cycles.find((c) => c.cycle === ciclo) ?? planoAtual?.cycles[0];
  const cicloEfetivo = infoAtual?.cycle ?? ciclo;

  return (
    <div className="min-h-screen relative overflow-hidden" style={{ backgroundColor: 'var(--bg-base)' }}>
      {/* Foco de luz atrás dos banners — dá profundidade sem competir com as cores dos planos */}
      <div className="absolute inset-0 pointer-events-none" style={{
        background: 'radial-gradient(ellipse at 22% 35%, var(--auth-glow-1) 0%, transparent 58%), radial-gradient(ellipse at 78% 80%, var(--auth-glow-2) 0%, transparent 50%)'
      }} />
      <div className="absolute inset-0 pointer-events-none" style={{
        backgroundImage: 'linear-gradient(var(--auth-grid) 1px, transparent 1px), linear-gradient(90deg, var(--auth-grid) 1px, transparent 1px)',
        backgroundSize: '40px 40px'
      }} />

      <div className="relative z-10 mx-auto w-full max-w-6xl px-6 py-10 lg:py-14">
        <div className="flex items-center gap-2 mb-8">
          <LogoCromalex size={32} />
          <span className="font-semibold text-lg" style={{ color: 'var(--text-primary)' }}>Cromalex Growth</span>
        </div>

        <div className="grid gap-8 lg:grid-cols-[1fr_400px] lg:gap-12 lg:items-start">

          {/* ── Planos ─────────────────────────────────────────────────── */}
          {escolhePlano ? (
            <div>
              <p className="eyebrow">PASSO 1 DE 2 · PLANO</p>
              <h1 className="cromo mt-2 text-3xl lg:text-[40px] font-extrabold leading-[1.05]" style={{ letterSpacing: '-0.035em' }}>
                Escolha o tamanho da sua operação.
              </h1>
              <p className="mt-2 text-sm" style={{ color: 'var(--text-muted)' }}>
                Meta Ads, Google Ads e CRM no mesmo painel. Você troca de plano quando a operação crescer.
              </p>

              <div className="mt-6 inline-flex rounded-xl p-1" style={{ backgroundColor: 'var(--input-bg)', border: '1px solid var(--border)' }}>
                {(['MONTHLY', 'SEMIANNUAL', 'ANNUAL'] as const).map((c) => {
                  const ativo = ciclo === c;
                  // Desconto do plano escolhido, tirado do preço real (o CRM não segue os
                  // −10%/−20% do Growth: 149 → 129 → 99 é −13% e −34%).
                  const mensal = planoAtual?.cycles.find((x) => x.cycle === 'MONTHLY')?.monthlyEquivalent;
                  const doCiclo = planoAtual?.cycles.find((x) => x.cycle === c)?.monthlyEquivalent;
                  const pct = c !== 'MONTHLY' && mensal && doCiclo ? Math.round((1 - doCiclo / mensal) * 100) : 0;
                  const desconto = pct > 0 ? `−${pct}%` : null;
                  return (
                    <button key={c} type="button" onClick={() => setCiclo(c)}
                      aria-pressed={ativo}
                      className="rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors"
                      style={{
                        backgroundColor: ativo ? 'var(--accent-fill)' : 'transparent',
                        color: ativo ? 'var(--on-accent)' : 'var(--text-muted)',
                      }}>
                      {ROTULO_CICLO[c]}
                      {desconto && (
                        <span className="ml-1.5 font-bold" style={{ color: ativo ? 'var(--on-accent)' : 'var(--text-muted)' }}>{desconto}</span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 space-y-2.5">
                {planos.length === 0 ? (
                  <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Carregando planos…</p>
                ) : (
                  planos.map((p) => (
                    <BannerPlano key={p.plan} opcao={p} ciclo={ciclo}
                      selecionado={plano === p.plan} onSelect={() => setPlano(p.plan)} />
                  ))
                )}
              </div>
            </div>
          ) : cortesiaValida ? (
            <div>
              <h1 className="text-3xl font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>
                Seu primeiro mês é por nossa conta.
              </h1>
              <p className="mt-2 text-sm" style={{ color: 'var(--text-secondary)' }}>
                Crie sua conta e use o plano <strong style={{ color: 'var(--text-primary)' }}>{cortesiaInfo?.plan === 'STARTER' ? 'Starter' : cortesiaInfo?.plan}</strong> de
                graça por <strong style={{ color: 'var(--text-primary)' }}>{cortesiaInfo?.days} dias</strong>
                {cortesiaInfo?.managerName ? <>, a convite de {cortesiaInfo.managerName}</> : null}.
                Nada é cobrado agora: no fim do período você escolhe como pagar.
              </p>
            </div>
          ) : (
            <div>
              <h1 className="text-3xl font-bold leading-tight" style={{ color: 'var(--text-primary)' }}>
                Seu painel está pronto.
              </h1>
              <p className="mt-2 text-sm" style={{ color: 'var(--text-muted)' }}>
                Crie sua conta para assumir o painel <strong style={{ color: 'var(--text-secondary)' }}>{claimInfo?.organizationName}</strong>
                {claimInfo?.managerName ? <> , configurado por {claimInfo.managerName}</> : null}.
              </p>
            </div>
          )}

          {/* ── Formulário ─────────────────────────────────────────────── */}
          <div className="rounded-3xl p-8" style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-md)',
          }}>
            {escolhePlano && <p className="eyebrow">PASSO 2 DE 2 · SEUS DADOS</p>}
            <h2 className="mt-1.5 text-2xl font-extrabold" style={{ color: 'var(--text-primary)' }}>Criar conta</h2>
            {escolhePlano && infoAtual && (
              <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>
                {/* cicloEfetivo: com DEMO marcado e o seletor em Anual, dizer "anual"
                    aqui prometeria um ano de acesso por uma cobrança mensal. */}
                {plano} · {ROTULO_CICLO[cicloEfetivo].toLowerCase()} ·{' '}
                <strong style={{ color: IDENTIDADE[plano]?.cor ?? 'var(--accent)' }}>
                  {brl(infoAtual.total)}
                </strong>
                {cicloEfetivo !== 'MONTHLY' && <> a cada {infoAtual.months} meses</>}
              </p>
            )}

            {refCode && !claimToken && !cortesiaValida && (
              <div className="mt-4 flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs"
                style={{ backgroundColor: 'var(--accent-dim)', border: '1px solid var(--accent)', color: 'var(--accent)' }}>
                Você foi convidado por um gestor de tráfego.
              </div>
            )}

            {cortesiaToken && cortesiaInfo && !cortesiaInfo.valid && (
              <div className="mt-4 flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs"
                style={{ backgroundColor: 'var(--badge-error-bg)', border: '1px solid var(--badge-error-text)', color: 'var(--badge-error-text)' }}>
                Este link de cortesia é inválido, expirou ou já foi usado. Você ainda pode criar uma conta normal.
              </div>
            )}

            {claimInfo && !claimInfo.valid && (
              <div className="mt-4 flex items-center gap-2 rounded-lg px-3 py-2.5 text-xs"
                style={{ backgroundColor: 'var(--badge-error-bg)', border: '1px solid var(--badge-error-text)', color: 'var(--badge-error-text)' }}>
                Convite inválido ou expirado. Você ainda pode criar uma conta normal.
              </div>
            )}

            {error && (
              <div className="mt-4 flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm"
                style={{ backgroundColor: 'var(--badge-error-bg)', border: '1px solid var(--badge-error-text)', color: 'var(--badge-error-text)' }}>
                {error}
              </div>
            )}

            <form onSubmit={(e) => { e.preventDefault(); void handleSubmit(); }} className="mt-5 space-y-4">
              <div>
                <label htmlFor="name" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>Nome completo</label>
                <input type="text" id="name" name="name" value={formData.name} onChange={handleChange} required
                  placeholder="Seu nome" className="w-full rounded-lg px-3 py-2.5 text-sm transition-all outline-none placeholder-slate-600"
                  style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
              </div>

              <div>
                <label htmlFor="organizationName" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>Nome da empresa</label>
                <input type="text" id="organizationName" name="organizationName" value={formData.organizationName} onChange={handleChange} required
                  readOnly={!!claimInfo?.valid}
                  placeholder="Minha Agência" className="w-full rounded-lg px-3 py-2.5 text-sm transition-all outline-none placeholder-slate-600"
                  style={claimInfo?.valid ? { ...inputStyle, opacity: 0.65, cursor: 'not-allowed' } : inputStyle}
                  onFocus={claimInfo?.valid ? undefined : onFocus} onBlur={claimInfo?.valid ? undefined : onBlur} />
                {claimInfo?.valid && (
                  <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>Definido pelo convite do gestor.</p>
                )}
              </div>

              <div>
                <label htmlFor="email" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>Email</label>
                <input type="email" id="email" name="email" value={formData.email} onChange={handleChange} required
                  placeholder="seu@email.com" className="w-full rounded-lg px-3 py-2.5 text-sm transition-all outline-none placeholder-slate-600"
                  style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
              </div>

              <div>
                <label htmlFor="password" className="block text-xs font-medium mb-1.5" style={{ color: 'var(--text-secondary)' }}>Senha</label>
                <input type="password" id="password" name="password" value={formData.password} onChange={handleChange} required
                  placeholder="Mínimo 8 caracteres" className="w-full rounded-lg px-3 py-2.5 text-sm transition-all outline-none placeholder-slate-600"
                  style={inputStyle} onFocus={onFocus} onBlur={onBlur} />
              </div>

              <button type="submit" disabled={isLoading}
                className="flex w-full items-center justify-center gap-2 rounded-lg py-2.5 text-sm font-semibold text-[var(--on-accent)] transition-all disabled:opacity-60 disabled:cursor-not-allowed mt-1"
                style={{ backgroundColor: 'var(--accent-fill)' }}
                onMouseEnter={(e) => { if (!isLoading) e.currentTarget.style.backgroundColor = 'var(--accent-dark)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.backgroundColor = 'var(--accent-fill)'; }}>
                {isLoading && <Spinner />}
                {isLoading ? 'Criando conta...' : 'Criar conta'}
              </button>
            </form>

            <p className="mt-5 text-center text-sm" style={{ color: 'var(--text-muted)' }}>
              Já tem conta?{' '}
              <Link href="/auth/login" className="font-medium" style={{ color: 'var(--accent)' }}>Entrar</Link>
            </p>

            <p className="mt-3 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              Ao criar uma conta, você concorda com nossa{' '}
              <Link href="/privacy" className="transition-colors hover:text-[var(--text-primary)]">política de privacidade</Link>.
            </p>
          </div>
        </div>

        <p className="mt-10 text-xs" style={{ color: 'var(--text-muted)' }}>
          © 2026 Cromalex ·{' '}
          <Link href="/privacy" className="transition-colors hover:text-[var(--text-primary)]">Privacidade</Link>
        </p>
      </div>

      <style jsx>{`
        .banner-plano {
          transition: transform 180ms ease, border-color 180ms ease, box-shadow 180ms ease;
        }
        .banner-plano:hover {
          transform: translateY(-2px);
        }
        .banner-plano:focus-visible {
          outline: 2px solid var(--accent);
          outline-offset: 3px;
        }
        @media (prefers-reduced-motion: reduce) {
          .banner-plano,
          .banner-plano:hover {
            transition: none;
            transform: none;
          }
        }
      `}</style>
    </div>
  );
}

export default function RegisterPage() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: 'var(--bg-base)' }}><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--accent)]" /></div>}>
      <RegisterContent />
    </Suspense>
  );
}

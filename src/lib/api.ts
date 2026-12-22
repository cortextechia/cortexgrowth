import axios, { AxiosInstance, AxiosError, InternalAxiosRequestConfig } from 'axios';
import { User, Organization, Integration, RegisterRequest, LoginRequest, AuthResponse, AiAnalysis, AdminMetrics, AttributionSummary, FunnelSummary, HistoricoData, TrafficManagerWithClients, TrafficManagerClient, ReportSchedule, ReportConfig, ManagerStats, ManagerReferral, SeoAnalysis, SeoConfig, AlertConfig, BudgetStatus, GoogleBudgetStatus, AccessibleAccount, CompanyProfile, SetupScore, MetaFormsStatus, MetaFormsPage, CrmSheetsStatus, InstagramStatus, IgMessage, AiUsage, CourtesyLink } from '@/types';

// Exportada p/ o stream SSE do CRM (fetch manual — axios não lê body em stream)
export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api';

const ACCESS_TOKEN_KEY = 'auth_token';
const REFRESH_TOKEN_KEY = 'auth_refresh_token';

class ApiService {
  private client: AxiosInstance;
  private isRefreshing = false;
  private refreshQueue: Array<(token: string) => void> = [];

  constructor() {
    this.client = axios.create({
      baseURL: API_BASE_URL,
      headers: { 'Content-Type': 'application/json' },
    });

    this.client.interceptors.request.use((config) => {
      const token = this.getAccessToken();
      if (token) config.headers.Authorization = `Bearer ${token}`;

      // Para TRAFFIC_MANAGER: injeta org do cliente selecionado
      if (typeof window !== 'undefined') {
        const orgId = sessionStorage.getItem('traffic_manager_org_id');
        if (orgId) config.headers['X-Org-Id'] = orgId;
      }

      return config;
    });

    // Interceptor de resposta: tenta refresh automático em 401
    this.client.interceptors.response.use(
      (response) => response,
      async (error: AxiosError) => {
        const original = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

        // Só tenta refresh em 401, e nunca na própria rota de refresh (evita loop)
        if (
          error.response?.status === 401 &&
          !original._retry &&
          original.url !== '/auth/refresh' &&
          original.url !== '/auth/login'
        ) {
          const refreshToken = this.getRefreshToken();
          if (!refreshToken) return Promise.reject(error);

          if (this.isRefreshing) {
            // Outras requisições aguardam o refresh terminar
            return new Promise((resolve) => {
              this.refreshQueue.push((newToken) => {
                original.headers.Authorization = `Bearer ${newToken}`;
                resolve(this.client(original));
              });
            });
          }

          original._retry = true;
          this.isRefreshing = true;

          try {
            const sentAccessToken = String(original.headers.Authorization ?? '').replace('Bearer ', '');
            const newAccessToken = await this.refreshAcrossTabs(sentAccessToken);

            // Resolve todas as requisições que estavam esperando
            this.refreshQueue.forEach((cb) => cb(newAccessToken));
            this.refreshQueue = [];

            original.headers.Authorization = `Bearer ${newAccessToken}`;
            return this.client(original);
          } catch (refreshError: any) {
            const isNetworkError = !refreshError.response;
            if (!isNetworkError) {
              // Refresh token inválido/expirado — sessão encerrada de verdade
              this.clearTokens();
              if (typeof window !== 'undefined') window.location.href = '/auth/login';
            }
            // Erro de rede: não redireciona — backend pode estar reiniciando
            return Promise.reject(refreshError);
          } finally {
            this.isRefreshing = false;
          }
        }

        // 402 = assinatura suspensa/cancelada/vencida (checkOrgBilling no backend).
        // Manda para a tela de assinatura em vez de deixar a UI quebrada em pedaços.
        if (error.response?.status === 402 && typeof window !== 'undefined') {
          const data = error.response.data as { code?: string; reason?: string } | undefined;
          if (data?.code === 'SUBSCRIPTION_INACTIVE' && !window.location.pathname.startsWith('/assinatura')) {
            window.location.href = `/assinatura?motivo=${data.reason ?? 'EXPIRED'}`;
          }
        }

        return Promise.reject(error);
      }
    );
  }

  // O refresh token gira a cada uso, e as abas dividem o mesmo localStorage. Sem trava,
  // duas abas voltando do segundo plano renovavam juntas com o mesmo token: a primeira
  // invalidava o da segunda, que caía no login. Com a trava, quem chega depois acha o
  // token novo já salvo e só o reaproveita.
  private async refreshAcrossTabs(sentAccessToken: string): Promise<string> {
    const run = async (): Promise<string> => {
      const stored = this.getAccessToken();
      if (stored && stored !== sentAccessToken) return stored;

      const { data } = await axios.post(`${API_BASE_URL}/auth/refresh`, { refreshToken: this.getRefreshToken() });
      this.setTokens(data.accessToken, data.refreshToken);
      return data.accessToken;
    };
    if (typeof navigator !== 'undefined' && navigator.locks) {
      return navigator.locks.request('cortex-auth-refresh', run);
    }
    return run();
  }

  // ─── Token management ────────────────────────────────────────────────────────

  getAccessToken(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(ACCESS_TOKEN_KEY);
  }

  getRefreshToken(): string | null {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(REFRESH_TOKEN_KEY);
  }

  setTokens(accessToken: string, refreshToken: string): void {
    if (typeof window === 'undefined') return;
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  }

  clearTokens(): void {
    if (typeof window === 'undefined') return;
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  }

  // ─── Autenticação ────────────────────────────────────────────────────────────

  async register(data: RegisterRequest & { ref?: string; claim?: string; cortesia?: string }): Promise<AuthResponse> {
    const response = await this.client.post<AuthResponse>('/auth/register', data);
    if (response.data.accessToken) {
      this.setTokens(response.data.accessToken, response.data.refreshToken);
    }
    return response.data;
  }

  async getCourtesyInfo(token: string): Promise<{ success: boolean; data: { valid: boolean; plan?: string; days?: number; managerName?: string | null } }> {
    const response = await this.client.get(`/auth/courtesy/${encodeURIComponent(token)}`);
    return response.data;
  }

  async listCourtesyLinks(managerId: string): Promise<{ success: boolean; data: CourtesyLink[] }> {
    const response = await this.client.get(`/managers/${encodeURIComponent(managerId)}/courtesy-links`);
    return response.data;
  }

  async createCourtesyLink(managerId: string, data: { plan?: string; days?: number; note?: string }): Promise<{ success: boolean; data: CourtesyLink }> {
    const response = await this.client.post(`/managers/${encodeURIComponent(managerId)}/courtesy-links`, data);
    return response.data;
  }

  async cancelCourtesyLink(managerId: string, linkId: string): Promise<{ success: boolean }> {
    const response = await this.client.delete(`/managers/${encodeURIComponent(managerId)}/courtesy-links/${encodeURIComponent(linkId)}`);
    return response.data;
  }

  async getClaimInfo(token: string): Promise<{ success: boolean; data: { valid: boolean; organizationName?: string; managerName?: string | null } }> {
    const response = await this.client.get(`/auth/claim/${encodeURIComponent(token)}`);
    return response.data;
  }

  async login(data: LoginRequest): Promise<AuthResponse> {
    const response = await this.client.post<AuthResponse>('/auth/login', data);
    if (response.data.accessToken) {
      this.setTokens(response.data.accessToken, response.data.refreshToken);
    }
    return response.data;
  }

  async logout(): Promise<void> {
    try {
      // Manda o refresh token para o servidor encerrar só a sessão deste aparelho
      await this.client.post('/auth/logout', { refreshToken: this.getRefreshToken() });
    } catch {
      // Mesmo com erro, limpa tokens locais
    } finally {
      this.clearTokens();
    }
  }

  async verifyToken(): Promise<AuthResponse> {
    const response = await this.client.get<AuthResponse>('/auth/verify');
    return response.data;
  }

  async getProfile(): Promise<{ success: boolean; user: User }> {
    const response = await this.client.get<{ success: boolean; user: User }>('/auth/profile');
    return response.data;
  }

  // ─── Organizações ────────────────────────────────────────────────────────────

  async getCurrentOrganization(): Promise<{ success: boolean; organization: Organization }> {
    const response = await this.client.get('/organizations/current');
    return response.data;
  }

  async getOrganizations(): Promise<{ success: boolean; organizations: Organization[] }> {
    const response = await this.client.get('/organizations');
    return response.data;
  }

  async createOrganization(data: { name: string; plan?: string }): Promise<{ success: boolean; organization: Organization }> {
    const response = await this.client.post('/organizations', data);
    return response.data;
  }

  async updateOrganization(id: string, data: Partial<Organization>): Promise<{ success: boolean; organization: Organization }> {
    const response = await this.client.put(`/organizations/${id}`, data);
    return response.data;
  }

  async getOrganizationAiUsage(id: string): Promise<{ success: boolean; data: AiUsage }> {
    const response = await this.client.get(`/organizations/${id}/ai-usage`);
    return response.data;
  }

  async deleteOrganization(id: string): Promise<{ success: boolean }> {
    const response = await this.client.delete(`/organizations/${id}`);
    return response.data;
  }

  async getAdminMetrics(): Promise<{ success: boolean; data: AdminMetrics }> {
    const response = await this.client.get('/admin/metrics');
    return response.data;
  }

  async getOrgUsers(orgId: string): Promise<{ success: boolean; users: User[] }> {
    const response = await this.client.get(`/organizations/${orgId}/users`);
    return response.data;
  }

  async createOrgUser(orgId: string, data: { email: string; password: string; name: string; role: string }): Promise<{ success: boolean; user: User }> {
    const response = await this.client.post(`/organizations/${orgId}/users`, data);
    return response.data;
  }

  async syncMetaForOrg(orgId: string): Promise<{ success: boolean; message: string; data?: { count: number } }> {
    const response = await this.client.post(`/admin/sync/meta/${orgId}`);
    return response.data;
  }

  async backfillMetaForOrg(orgId: string, since: string, until: string): Promise<{ success: boolean; message: string; data?: { count: number; since: string; until: string } }> {
    const response = await this.client.post(`/admin/backfill/meta/${orgId}`, null, { params: { since, until } });
    return response.data;
  }

  // ─── Usuários ────────────────────────────────────────────────────────────────

  async getUsers(): Promise<{ success: boolean; users: User[] }> {
    const response = await this.client.get('/users');
    return response.data;
  }

  async getUser(id: string): Promise<{ success: boolean; user: User }> {
    const response = await this.client.get(`/users/${id}`);
    return response.data;
  }

  async createUser(data: { email: string; password: string; name: string; role: string }): Promise<{ success: boolean; user: User }> {
    const response = await this.client.post('/users', data);
    return response.data;
  }

  async updateUser(id: string, data: Partial<User>): Promise<{ success: boolean; user: User }> {
    const response = await this.client.put(`/users/${id}`, data);
    return response.data;
  }

  async deleteUser(id: string): Promise<{ success: boolean }> {
    const response = await this.client.delete(`/users/${id}`);
    return response.data;
  }

  // ─── Central de ajuda — "Este artigo ajudou?" (voto da própria pessoa) ─
  async getHelpFeedback(articleId: string): Promise<{ success: boolean; data: { helpful: boolean; comment: string | null } | null }> {
    const response = await this.client.get(`/help/feedback/${encodeURIComponent(articleId)}`);
    return response.data;
  }

  async putHelpFeedback(articleId: string, helpful: boolean, comment?: string): Promise<{ success: boolean; data: { helpful: boolean; comment: string | null } }> {
    const response = await this.client.put(`/help/feedback/${encodeURIComponent(articleId)}`, { helpful, comment: comment ?? null });
    return response.data;
  }

  async getHelpFeedbackSummary(): Promise<{
    success: boolean;
    data: {
      articles: { articleId: string; yes: number; no: number }[];
      comments: { articleId: string; comment: string; updatedAt: string; userName: string; organizationName: string }[];
    };
  }> {
    const response = await this.client.get('/help/feedback-summary');
    return response.data;
  }

  // ─── Notificação no celular (PWA) — inscrição do aparelho do próprio usuário ─
  async getPushConfig(): Promise<{ success: boolean; data: { enabled: boolean; publicKey: string | null; devices: number } }> {
    const response = await this.client.get('/push/config');
    return response.data;
  }

  async subscribePush(sub: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post('/push/subscribe', sub);
    return response.data;
  }

  async unsubscribePush(endpoint: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete('/push/subscribe', { data: { endpoint } });
    return response.data;
  }

  async testPush(): Promise<{ success: boolean; data: { sent: number; removed: number; failed: number } }> {
    const response = await this.client.post('/push/test');
    return response.data;
  }

  // ─── Minha conta (sempre o próprio usuário) ─────────────────────────────────
  async getAccount(): Promise<{ success: boolean; data: import('@/types').Account }> {
    const response = await this.client.get('/auth/account');
    return response.data;
  }

  async updateAccount(data: { name?: string; phone?: string | null }): Promise<{ success: boolean; message: string; data: import('@/types').Account }> {
    const response = await this.client.put('/auth/account', data);
    return response.data;
  }

  async updateAttendanceContext(attendanceContext: import('@/types').AttendanceContext | null): Promise<{ success: boolean; message: string; data: import('@/types').Account }> {
    const response = await this.client.put('/auth/account/attendance-context', { attendanceContext });
    return response.data;
  }

  async updateAvatar(avatar: string | null): Promise<{ success: boolean; message: string; data: import('@/types').Account }> {
    const response = await this.client.put('/auth/account/avatar', { avatar });
    return response.data;
  }

  // Manda o refresh token deste aparelho: o servidor derruba todos os OUTROS e mantém este
  async changePassword(currentPassword: string, newPassword: string): Promise<{ success: boolean; message: string; data: { revokedSessions: number } }> {
    const response = await this.client.post('/auth/account/password', {
      currentPassword, newPassword, currentRefreshToken: this.getRefreshToken() ?? undefined,
    });
    return response.data;
  }

  async logoutOtherDevices(): Promise<{ success: boolean; message: string; data: { revokedSessions: number } }> {
    const response = await this.client.post('/auth/account/logout-others', { currentRefreshToken: this.getRefreshToken() ?? '' });
    return response.data;
  }

  async requestEmailChange(newEmail: string, currentPassword: string): Promise<{ success: boolean; message: string; data: import('@/types').Account }> {
    const response = await this.client.post('/auth/account/email', { newEmail, currentPassword });
    return response.data;
  }

  async cancelEmailChange(): Promise<{ success: boolean; message: string; data: import('@/types').Account }> {
    const response = await this.client.delete('/auth/account/email');
    return response.data;
  }

  async confirmEmailChange(token: string): Promise<{ success: boolean; message: string; data: { email: string } }> {
    const response = await this.client.post('/auth/account/email/confirm', { token });
    return response.data;
  }

  // ─── Integrações ────────────────────────────────────────────────────────────

  async getIntegrations(): Promise<{ success: boolean; integrations: Integration[] }> {
    const response = await this.client.get('/integrations');
    return response.data;
  }

  async getBudgetStatus(): Promise<{ success: boolean; data: { meta: BudgetStatus; google: GoogleBudgetStatus } }> {
    const response = await this.client.get('/integrations/budget');
    return response.data;
  }

  // Formulário instantâneo da Meta (Lead Ads) → CRM. Prefixo sem "ads" (ad blocker).
  async getMetaFormsStatus(): Promise<{ success: boolean; data: MetaFormsStatus }> {
    const response = await this.client.get('/meta-forms/status');
    return response.data;
  }

  async getMetaFormsPages(): Promise<{ success: boolean; data: MetaFormsPage[] }> {
    const response = await this.client.get('/meta-forms/pages');
    return response.data;
  }

  async connectMetaFormsPage(pageId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/meta-forms/pages/${encodeURIComponent(pageId)}`);
    return response.data;
  }

  // Planilha do Google (formulário do site) → CRM
  async getCrmSheetsStatus(): Promise<{ success: boolean; data: CrmSheetsStatus }> {
    const response = await this.client.get('/crm/sheets/status');
    return response.data;
  }

  async rotateCrmSheetsHook(): Promise<{ success: boolean; message: string; data: { hook: NonNullable<CrmSheetsStatus['hook']> } }> {
    const response = await this.client.post('/crm/sheets/hook');
    return response.data;
  }

  async deleteCrmSheetsHook(): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete('/crm/sheets/hook');
    return response.data;
  }

  async getInstagramStatus(): Promise<{ success: boolean; data: InstagramStatus }> {
    const response = await this.client.get('/crm/instagram/status');
    return response.data;
  }

  async disconnectInstagram(): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete('/crm/instagram/account');
    return response.data;
  }

  async getCrmIgMessages(clientId: string): Promise<{ success: boolean; data: { available: boolean; username?: string | null; messages: IgMessage[]; replyUntil?: string | null } }> {
    const response = await this.client.get(`/crm/instagram/clients/${clientId}/messages`);
    return response.data;
  }

  async sendCrmIgMessage(clientId: string, text: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/crm/instagram/clients/${clientId}/send`, { text });
    return response.data;
  }

  async getCrmIgMedia(clientId: string, messageId: string, index: number): Promise<{ success: boolean; data: { base64: string; mimetype: string } }> {
    const response = await this.client.get(`/crm/instagram/clients/${clientId}/messages/${messageId}/media/${index}`);
    return response.data;
  }

  async disconnectMetaFormsPage(pageId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete(`/meta-forms/pages/${encodeURIComponent(pageId)}`);
    return response.data;
  }

  // Contas de anúncio Meta acessíveis (para escolher a conta quando o OAuth não auto-seleciona)
  async getMetaAccounts(): Promise<{ success: boolean; data: { connected: boolean; accounts: { externalId: string; name: string }[]; currentExternalId: string | null } }> {
    const response = await this.client.get('/integrations/meta/accounts');
    return response.data;
  }

  // Tabela de preços — rota pública, usada na tela de cadastro
  async getPlans(): Promise<{ success: boolean; data: import('@/types').PlanOption[] }> {
    const response = await this.client.get('/billing/plans');
    return response.data;
  }

  // Planos que a org atual pode assinar — tela de assinatura. Igual à tabela pública,
  // mais o DEMO para quem já está nele (saiu de venda em 07/11/2026).
  async getMyPlans(): Promise<{ success: boolean; data: import('@/types').PlanOption[] }> {
    const response = await this.client.get('/billing/plans/mine');
    return response.data;
  }

  // ─── Verificação de e-mail e recuperação de senha ───────────────────────────
  async verifyEmail(token: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post('/auth/verify-email', { token });
    return response.data;
  }

  async resendVerification(): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post('/auth/resend-verification');
    return response.data;
  }

  async forgotPassword(email: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post('/auth/forgot-password', { email });
    return response.data;
  }

  async resetPassword(token: string, password: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post('/auth/reset-password', { token, password });
    return response.data;
  }

  // ─── Assinatura / cobrança ──────────────────────────────────────────────────
  async getBillingStatus(): Promise<{ success: boolean; data: import('@/types').BillingStatus }> {
    const response = await this.client.get('/billing/status');
    return response.data;
  }

  // Plano da org aberta na tela (para o gestor, a do cliente selecionado).
  async getOrgPlan(): Promise<{ success: boolean; data: { plan: import('@/types').Plan; temGrowth: boolean } }> {
    const response = await this.client.get('/organizations/current/plan');
    return response.data;
  }

  async getBillingPayments(): Promise<{ success: boolean; data: import('@/types').PaymentRecord[] }> {
    const response = await this.client.get('/billing/payments');
    return response.data;
  }

  // Confirma a senha e devolve um token curto que autoriza as ações sensíveis de
  // cobrança. O backend responde 403 com code STEP_UP_REQUIRED quando ele falta.
  async stepUp(password: string): Promise<{ success: boolean; data: { stepUpToken: string; expiresInSeconds: number } }> {
    const response = await this.client.post('/auth/step-up', { password });
    return response.data;
  }

  // Cancela a assinatura. O acesso continua até o fim do período já pago.
  async cancelSubscription(stepUpToken: string): Promise<{ success: boolean; message: string; data: { accessUntil: string | null } }> {
    const response = await this.client.post('/billing/cancel', undefined, {
      headers: { 'x-step-up-token': stepUpToken },
    });
    return response.data;
  }

  // Emite a cobrança do ciclo no Asaas e devolve o link da fatura (PIX ou boleto,
  // o cliente escolhe lá). taxId só é obrigatório na PRIMEIRA assinatura.
  async createCheckout(payload: { plan: string; billingCycle: import('@/types').BillingCycle; taxId?: string; installments?: number }):
    Promise<{ success: boolean; message: string; data: import('@/types').CheckoutResult }> {
    const response = await this.client.post('/billing/checkout', payload);
    return response.data;
  }

  // Contas de Google Ads acessíveis — só leitura, pro aviso quando o OAuth não vinculou conta
  async getGoogleAccounts(): Promise<{ success: boolean; data: { connected: boolean; accounts: { externalId: string; name: string }[]; currentExternalId: string | null } }> {
    const response = await this.client.get('/integrations/google/accounts');
    return response.data;
  }

  async setGoogleAccount(externalId: string): Promise<{ success: boolean; message: string; data: { externalId: string; name: string; count: number } }> {
    const response = await this.client.put('/integrations/google/account', { externalId });
    return response.data;
  }

  async setMetaAccount(externalId: string): Promise<{ success: boolean; message: string; data: { externalId: string; name: string; count: number } }> {
    const response = await this.client.put('/integrations/meta/account', { externalId });
    return response.data;
  }

  async getIntegration(id: string): Promise<{ success: boolean; integration: Integration }> {
    const response = await this.client.get(`/integrations/${id}`);
    return response.data;
  }

  async createIntegration(data: { type: string; name: string; accessToken?: string; refreshToken?: string }): Promise<{ success: boolean; integration: Integration }> {
    const response = await this.client.post('/integrations', data);
    return response.data;
  }

  async updateIntegration(id: string, data: Partial<Integration>): Promise<{ success: boolean; integration: Integration }> {
    const response = await this.client.put(`/integrations/${id}`, data);
    return response.data;
  }

  async deleteIntegration(id: string): Promise<{ success: boolean }> {
    const response = await this.client.delete(`/integrations/${id}`);
    return response.data;
  }

  async testIntegration(id: string): Promise<{ success: boolean; testResult: any }> {
    const response = await this.client.post(`/integrations/${id}/test`);
    return response.data;
  }

  async generateMockData(id: string): Promise<{ success: boolean; data: any }> {
    const response = await this.client.post(`/integrations/${id}/mock-data`);
    return response.data;
  }

  async syncIntegration(type: string): Promise<{ success: boolean; recordsProcessed: number }> {
    // ⚠️ Nunca usar "/ads/" no path: ad blockers cancelam a requisição no browser
    // (Network Error sem status, sem chegar no servidor). Prefixo canônico: /platforms.
    const endpointMap: Record<string, string> = {
      META_ADS: '/platforms/meta/sync',
      FACEBOOK: '/platforms/meta/sync',
      GOOGLE_ADS: '/platforms/google/sync',
      KOMMO: '/platforms/kommo/sync',
    };

    const endpoint = endpointMap[type] ?? null;
    if (!endpoint) throw new Error(`Sincronização não suportada para o tipo "${type}".`);

    const response = await this.client.post(endpoint);
    return response.data;
  }

  // ─── OAuth ───────────────────────────────────────────────────────────────────

  /**
   * Retorna a URL de autorização OAuth do provedor.
   * O backend gera o state JWT anti-CSRF e a URL completa.
   */
  async getOAuthUrl(provider: 'meta' | 'meta_forms' | 'instagram' | 'google_ads' | 'google_analytics' | 'kommo'): Promise<string> {
    const endpointMap: Record<string, string> = {
      meta: '/auth/meta/authorize',
      meta_forms: '/auth/meta-forms/authorize',
      instagram: '/auth/instagram/authorize',
      google_ads: '/auth/google/authorize?type=GOOGLE_ADS',
      google_analytics: '/auth/google/authorize?type=GOOGLE_ANALYTICS',
      kommo: '/auth/kommo/authorize',
    };

    const response = await this.client.get<{ success: boolean; authUrl: string }>(endpointMap[provider]);
    return response.data.authUrl;
  }

  // ─── Dashboard ───────────────────────────────────────────────────────────────

  async getMetaInsights(): Promise<{ success: boolean; data: any[] }> {
    const response = await this.client.get('/dashboard/meta-insights');
    return response.data;
  }

  async getGoogleAdsMetrics(): Promise<{ success: boolean; data: any[] }> {
    const response = await this.client.get('/dashboard/google-ads-metrics');
    return response.data;
  }

  async getStats(): Promise<{ success: boolean; stats: any }> {
    const response = await this.client.get('/dashboard/stats');
    return response.data;
  }

  async getAttributionSummary(days: number, start?: string, end?: string): Promise<{ success: boolean; data: AttributionSummary }> {
    // start/end (YYYY-MM-DD) definem janela explícita no range personalizado; sem eles o backend usa "últimos N dias"
    const params = start && end ? { days, start, end } : { days };
    const response = await this.client.get('/platforms/attribution/summary', { params });
    return response.data;
  }

  async getFunnelSummary(days: number, start?: string, end?: string, sellerId?: string | null): Promise<{ success: boolean; data: FunnelSummary }> {
    // Mesma assinatura do attribution/summary: start/end (YYYY-MM-DD) mandam no range
    // personalizado, senão o backend usa "últimos N dias".
    const params = { ...(start && end ? { days, start, end } : { days }), ...(sellerId ? { sellerId } : {}) };
    const response = await this.client.get('/platforms/funnel/summary', { params });
    return response.data;
  }

  async getKommoLeads(): Promise<any[]> {
    const response = await this.client.get('/kommo/leads');
    const payload = response.data;
    return Array.isArray(payload?.data) ? payload.data : Array.isArray(payload) ? payload : [];
  }

  // ─── AI Insights ─────────────────────────────────────────────────────────

  async getHistorico(months: number): Promise<{ success: boolean; data: HistoricoData }> {
    const response = await this.client.get('/platforms/historico', { params: { months } });
    return response.data;
  }

  async googleBackfill(since: string, until: string): Promise<{ success: boolean; message: string; data: { count: number } }> {
    const response = await this.client.post('/platforms/google/backfill', undefined, { params: { since, until } });
    return response.data;
  }

  async metaBackfill(since: string, until: string): Promise<{ success: boolean; message: string; data: { count: number } }> {
    const response = await this.client.post('/platforms/meta/backfill', undefined, { params: { since, until } });
    return response.data;
  }

  async generateInsights(daysBack = 30): Promise<{ success: boolean; message: string; data: { analysisId: string } }> {
    const response = await this.client.post('/ai/insights/generate', { daysBack });
    return response.data;
  }

  async getInsights(params?: { limit?: number; page?: number }): Promise<{ success: boolean; data: AiAnalysis[]; total: number; page: number; limit: number }> {
    const response = await this.client.get('/ai/insights', { params });
    return response.data;
  }

  async getLatestInsight(): Promise<{ success: boolean; data: AiAnalysis | null }> {
    const response = await this.client.get('/ai/insights/latest');
    return response.data;
  }

  async getInsight(id: string): Promise<{ success: boolean; data: AiAnalysis }> {
    const response = await this.client.get(`/ai/insights/${id}`);
    return response.data;
  }

  // ─── Gestores de Tráfego ────────────────────────────────────────────────────

  async getManagers(): Promise<{ success: boolean; data: TrafficManagerWithClients[] }> {
    const response = await this.client.get('/managers');
    return response.data;
  }

  async createManager(data: { email: string; password: string; name: string }): Promise<{ success: boolean; data: User }> {
    const response = await this.client.post('/managers', data);
    return response.data;
  }

  async deleteManager(id: string): Promise<{ success: boolean }> {
    const response = await this.client.delete(`/managers/${id}`);
    return response.data;
  }

  async addManagerClient(managerId: string, orgId: string): Promise<{ success: boolean }> {
    const response = await this.client.post(`/managers/${managerId}/clients/${orgId}`);
    return response.data;
  }

  async removeManagerClient(managerId: string, orgId: string): Promise<{ success: boolean }> {
    const response = await this.client.delete(`/managers/${managerId}/clients/${orgId}`);
    return response.data;
  }

  async getManagerStats(): Promise<{ success: boolean; data: ManagerStats }> {
    const response = await this.client.get('/managers/my-stats');
    return response.data;
  }

  async getMyClients(): Promise<{ success: boolean; data: TrafficManagerClient[] }> {
    const response = await this.client.get('/managers/my-clients');
    return response.data;
  }

  async getMyInvite(): Promise<{ success: boolean; data: { code: string; expiresAt: string } }> {
    const response = await this.client.get('/managers/my-invite');
    return response.data;
  }

  async regenerateInvite(): Promise<{ success: boolean; data: { code: string; expiresAt: string } }> {
    const response = await this.client.post('/managers/my-invite/regenerate');
    return response.data;
  }

  async removeMyClient(orgId: string): Promise<{ success: boolean }> {
    const response = await this.client.delete(`/managers/my-clients/${orgId}`);
    return response.data;
  }

  // Contas de anúncio acessíveis pelo token do gestor — para criar dashboards de clientes
  async getAccessibleAccounts(platform: 'google_ads' | 'meta'): Promise<{ success: boolean; data: { connected: boolean; accounts: AccessibleAccount[]; currentExternalId: string | null } }> {
    const response = await this.client.get('/managers/accessible-accounts', { params: { platform } });
    return response.data;
  }

  // Define qual conta de anúncio é a "própria" do gestor (org pessoal)
  async setMyAccount(platform: 'google_ads' | 'meta', externalId: string): Promise<{ success: boolean; message: string; data: { externalId: string; name: string; count: number } }> {
    const response = await this.client.put('/managers/my-account', { platform, externalId });
    return response.data;
  }

  async createClientDashboard(data: {
    name: string;
    google?: { externalId: string; externalName: string } | null;
    meta?: { externalId: string; externalName: string } | null;
  }): Promise<{ success: boolean; message: string; data: TrafficManagerClient & { sync?: { google?: { ok: boolean; count: number }; meta?: { ok: boolean; count: number } } } }> {
    const response = await this.client.post('/managers/clients', data);
    return response.data;
  }

  // Gera link para o cliente assumir (claim) um dashboard criado pelo gestor
  async generateClaimLink(orgId: string): Promise<{ success: boolean; data: { claimLink: string; expiresAt: string } }> {
    const response = await this.client.post(`/managers/clients/${orgId}/claim-link`);
    return response.data;
  }

  async updateClientBriefing(orgId: string, briefingDayOfWeek: number | null, briefingHour: number | null, briefingNotes?: string | null): Promise<{ success: boolean }> {
    const response = await this.client.put(`/managers/my-clients/${orgId}/briefing`, { briefingDayOfWeek, briefingHour, briefingNotes });
    return response.data;
  }

  async getMyReferral(): Promise<{ success: boolean; data: ManagerReferral }> {
    const response = await this.client.get('/managers/my-referral');
    return response.data;
  }

  async regenerateReferral(): Promise<{ success: boolean; data: ManagerReferral; message: string }> {
    const response = await this.client.post('/managers/my-referral/regenerate');
    return response.data;
  }

  async connectManager(code: string): Promise<{ success: boolean; message: string; data: { managerId: string; managerName: string; managerEmail: string } }> {
    const response = await this.client.post('/managers/connect', { code });
    return response.data;
  }

  async disconnectManager(managerId: string): Promise<{ success: boolean }> {
    const response = await this.client.delete(`/managers/disconnect/${managerId}`);
    return response.data;
  }

  async getConnectedManagers(): Promise<{ success: boolean; data: { id: string; name: string; email: string; status: string; connectedAt: string }[] }> {
    const response = await this.client.get('/managers/connected');
    return response.data;
  }

  // ─── Briefing Semanal do Gestor ─────────────────────────────────────────────

  async getBriefingConfig(): Promise<{ success: boolean; data: { enabled: boolean; chatId: string; chatName: string; hour: number; notificationChannel: string; whatsappPhone: string | null } }> {
    const response = await this.client.get('/managers/briefing-config');
    return response.data;
  }

  async saveBriefingConfig(data: { enabled: boolean; hour: number; dayOfWeek: number; notificationChannel: string; whatsappPhone?: string }): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put('/managers/briefing-config', data);
    return response.data;
  }

  async generateBriefingInvite(): Promise<{ success: boolean; data: { deepLink: string; expiresAt: string } }> {
    const response = await this.client.post('/managers/briefing-config/invite');
    return response.data;
  }

  async disconnectBriefingTelegram(): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete('/managers/briefing-config/telegram');
    return response.data;
  }

  async testBriefing(): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post('/managers/briefing-config/test');
    return response.data;
  }

  // ─── Relatórios Agendados ────────────────────────────────────────────────────

  async getReportSchedules(): Promise<{ success: boolean; data: ReportSchedule[] }> {
    const response = await this.client.get('/report-schedules');
    return response.data;
  }

  async createReportSchedule(data: {
    channelType: string; destination: string; destinationName: string;
    frequency: string; hour: number; dayOfWeek?: number; dayOfMonth?: number;
    reportConfig?: ReportConfig;
  }): Promise<{ success: boolean; data: ReportSchedule }> {
    const response = await this.client.post('/report-schedules', data);
    return response.data;
  }

  async updateReportSchedule(id: string, data: Partial<{
    isActive: boolean; hour: number; frequency: string;
    dayOfWeek: number; dayOfMonth: number; destination: string; destinationName: string;
    reportConfig: ReportConfig;
  }>): Promise<{ success: boolean }> {
    const response = await this.client.put(`/report-schedules/${id}`, data);
    return response.data;
  }

  async deleteReportSchedule(id: string): Promise<{ success: boolean }> {
    const response = await this.client.delete(`/report-schedules/${id}`);
    return response.data;
  }

  async sendReportNow(id: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/report-schedules/${id}/send`);
    return response.data;
  }

  async getReportPreview(): Promise<{ success: boolean; data: { text: string } }> {
    const response = await this.client.get('/report-schedules/preview');
    return response.data;
  }

  async getReportPreviewWithConfig(frequency?: string, config?: ReportConfig): Promise<{ success: boolean; data: { text: string } }> {
    const response = await this.client.post('/report-schedules/preview', { frequency, config });
    return response.data;
  }

  async createTelegramInvite(): Promise<{ success: boolean; data: { token: string; deepLink: string; expiresAt: string } }> {
    const response = await this.client.post('/report-schedules/telegram/invite');
    return response.data;
  }

  async getTelegramInviteStatus(token: string): Promise<{ success: boolean; data: { connected: boolean; chatId?: string; chatName?: string; expired: boolean } }> {
    const response = await this.client.get(`/report-schedules/telegram/invite/${token}/status`);
    return response.data;
  }

  async registerTelegramWebhook(): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post('/report-schedules/telegram/webhook/register');
    return response.data;
  }

  async getTelegramChats(): Promise<{ success: boolean; data: { chatId: string; chatName: string; type: string }[] }> {
    const response = await this.client.get('/report-schedules/telegram/chats');
    return response.data;
  }

  async getTelegramBot(): Promise<{ success: boolean; data: { username: string; id: number } }> {
    const response = await this.client.get('/report-schedules/telegram/bot');
    return response.data;
  }

  /** Variáveis da mensagem personalizada (com o valor atual de cada uma) + texto pronto. */
  async getReportMessageTemplate(frequency: string, period?: Pick<ReportConfig, 'period' | 'periodFrom' | 'periodTo'>): Promise<{ success: boolean; data: { preset: string; variables: { key: string; label: string; value: string; group?: 'geral' | 'meta' | 'google'; legacy?: boolean }[] } }> {
    const response = await this.client.get('/report-schedules/message-template', { params: { frequency, ...period } });
    return response.data;
  }

  async getWhatsAppStatus(): Promise<{ success: boolean; data: { connected: boolean; phone?: string } }> {
    const response = await this.client.get('/report-schedules/whatsapp/status');
    return response.data;
  }

  // WhatsApp de relatórios: um número por org, pareado por QR (não é o do CRM)
  async connectReportWhatsapp(): Promise<{ success: boolean; data: { connected: boolean; qrcode: string | null } }> {
    const response = await this.client.post('/report-schedules/whatsapp/connect');
    return response.data;
  }

  async disconnectReportWhatsapp(): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete('/report-schedules/whatsapp/disconnect');
    return response.data;
  }

  async getReportWhatsappGroups(): Promise<{ success: boolean; data: { id: string; name: string; size?: number }[] }> {
    const response = await this.client.get('/report-schedules/whatsapp/groups', { timeout: 70_000 });
    return response.data;
  }

  // ─── Onboarding ──────────────────────────────────────────────────────────────

  async completeOnboarding(): Promise<{ success: boolean; message: string }> {
    const response = await this.client.patch('/organizations/current/onboarding/complete');
    return response.data;
  }

  // ─── SEO / AIO ───────────────────────────────────────────────────────────────

  async getSeoConfig(): Promise<{ success: boolean; data: SeoConfig }> {
    const response = await this.client.get('/seo/config');
    return response.data;
  }

  async updateSeoConfig(data: { websiteUrl: string; competitorUrls?: string[] }): Promise<{ success: boolean; message: string; data: SeoConfig }> {
    const response = await this.client.put('/seo/config', data);
    return response.data;
  }

  async triggerSeoAnalysis(): Promise<{ success: boolean; message: string; data: { analysisId: string } }> {
    const response = await this.client.post('/seo/analyze');
    return response.data;
  }

  async getSeoHistory(params?: { limit?: number; page?: number }): Promise<{ success: boolean; data: SeoAnalysis[]; total: number; page: number; limit: number }> {
    const response = await this.client.get('/seo/history', { params });
    return response.data;
  }

  async getSeoLatest(): Promise<{ success: boolean; data: SeoAnalysis | null; meta: { canAnalyzeThisMonth: boolean; lastAnalysis: string | null } }> {
    const response = await this.client.get('/seo/latest');
    return response.data;
  }

  // ─── Perfil da empresa + Setup Score ────────────────────────────────────────
  // ⚠️ O path é `/profile` e não pode conter `ads`: o ad blocker cancela a requisição
  // no browser pelo path (foi o que matou as antigas `/ads/*`). O rótulo "ADS" na tela
  // é inofensivo — o filtro casa pelo path, não pelo texto.

  async getCompanyProfile(): Promise<{ success: boolean; data: { profile: CompanyProfile; setupScore: SetupScore } }> {
    const response = await this.client.get('/profile');
    return response.data;
  }

  /**
   * Salva um ou mais campos do perfil. Campo ausente do corpo NÃO é apagado.
   * Resposta vaga volta como **422** com `data.rejected[campo]` = a repergunta.
   */
  async updateCompanyProfile(
    data: Partial<Record<'productDescription' | 'idealCustomer' | 'differentiator' | 'goodLeadCriteria' | 'businessGoal' | 'serviceRegion' | 'instagramUrl', string>>
  ): Promise<{ success: boolean; message: string; data: { setupScore: SetupScore } }> {
    const response = await this.client.put('/profile', data);
    return response.data;
  }

  // ─── Configuração de Alertas de Anomalia ────────────────────────────────────

  async getAlertConfig(): Promise<{ success: boolean; data: AlertConfig }> {
    const response = await this.client.get('/alert-config');
    return response.data;
  }

  async updateAlertConfig(data: { enabledRules: string[]; thresholds: AlertConfig['thresholds'] }): Promise<{ success: boolean; message: string; data: AlertConfig }> {
    const response = await this.client.put('/alert-config', data);
    return response.data;
  }

  // ─── Agentes Criativos (Fase 4) ─────────────────────────────────────────────

  async getCreativeProfile(): Promise<{ success: boolean; data: import('@/types').CreativeProfile }> {
    const response = await this.client.get('/creative/profile');
    return response.data;
  }

  async updateCreativeProfile(data: { productDescription?: string; competitorPageIds?: string[] }): Promise<{ success: boolean; message: string; data: import('@/types').CreativeProfile }> {
    const response = await this.client.patch('/creative/profile', data);
    return response.data;
  }

  async runCreativeAnalysis(daysBack = 90): Promise<{ success: boolean; message: string; data: { analysisId: string; tokensUsed: number } }> {
    const response = await this.client.post('/creative/analysis/run', { daysBack });
    return response.data;
  }

  async getLatestCreativeAnalysis(): Promise<{ success: boolean; data: import('@/types').CreativeAnalysis | null }> {
    const response = await this.client.get('/creative/analysis/latest');
    return response.data;
  }

  async getCreativeFatigue(): Promise<{ success: boolean; data: import('@/types').FatigueCampaign[]; message: string }> {
    const response = await this.client.get('/creative/fatigue');
    return response.data;
  }

  async getCreativeCampaigns(): Promise<{ success: boolean; data: import('@/types').CreativeCampaign[] }> {
    const response = await this.client.get('/creative/campaigns');
    return response.data;
  }

  async generateCreativeIdeas(campaignName: string, platform: import('@/types').CreativePlatform = 'meta'): Promise<{ success: boolean; message: string; data: { briefingId: string; tokensUsed: number; ideas: import('@/types').CreativeIdeasOutput } }> {
    const response = await this.client.post('/creative/ideas', { campaignName, platform });
    return response.data;
  }

  async generateCreativeBriefing(campaignName: string, platform: import('@/types').CreativePlatform = 'meta'): Promise<{ success: boolean; message: string; data: { briefingId: string; tokensUsed: number; briefing: import('@/types').CreativeBriefingOutput } }> {
    const response = await this.client.post('/creative/briefing', { campaignName, platform });
    return response.data;
  }

  async generateCopy(campaignName: string, briefingId?: string): Promise<{ success: boolean; message: string; data: { briefingId: string; tokensUsed: number; copy: import('@/types').CopyOutput } }> {
    const response = await this.client.post('/creative/copy', { campaignName, briefingId });
    return response.data;
  }

  async getCreativeHistory(type?: 'IDEAS' | 'BRIEFING' | 'COPY'): Promise<{ success: boolean; data: Pick<import('@/types').CreativeBriefing, 'id' | 'agentType' | 'campaignName' | 'inputSummary' | 'tokensUsed' | 'createdAt'>[] }> {
    const response = await this.client.get('/creative/history', { params: type ? { type } : {} });
    return response.data;
  }

  async getCreativeHistoryItem(id: string): Promise<{ success: boolean; data: import('@/types').CreativeBriefing }> {
    const response = await this.client.get(`/creative/history/${id}`);
    return response.data;
  }

  async runCompetitiveAnalysis(): Promise<{ success: boolean; message: string; data: { insightId: string; tokensUsed: number; data: import('@/types').CompetitiveOutput } }> {
    const response = await this.client.post('/creative/competitive/run');
    return response.data;
  }

  async getLatestCompetitiveInsight(): Promise<{ success: boolean; data: { id: string; weekOf: string; adsData: import('@/types').CompetitiveOutput; tokensUsed?: number; createdAt: string } | null }> {
    const response = await this.client.get('/creative/competitive/latest');
    return response.data;
  }

  // ─── Dados Manuais (clientes sem CRM) ───────────────────────────────────────

  async getManualRevenuePeriods(): Promise<{ success: boolean; data: import('@/types').ManualRevenuePeriod[] }> {
    const response = await this.client.get('/manual-revenue');
    return response.data;
  }

  async getManualRevenueSummary(months = 3): Promise<{ success: boolean; data: import('@/types').ManualRevenueSummary }> {
    const response = await this.client.get('/manual-revenue/summary', { params: { months } });
    return response.data;
  }

  async saveManualRevenuePeriod(data: {
    month: number;
    year: number;
    isIncomplete?: boolean;
    notes?: string;
    entries: { source: string; leads: number; sales: number; revenue: number; spend: number }[];
  }): Promise<{ success: boolean; message: string; data: import('@/types').ManualRevenuePeriod }> {
    const response = await this.client.post('/manual-revenue/period', data);
    return response.data;
  }

  async deleteManualRevenuePeriod(year: number, month: number): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete(`/manual-revenue/period/${year}/${month}`);
    return response.data;
  }

  // ─── Histórico de faturamento (antes × depois do Growth) ────────────────────

  async getRevenueHistory(): Promise<{ success: boolean; data: import('@/types').RevenueHistoryData }> {
    const response = await this.client.get('/revenue-history');
    return response.data;
  }

  async saveRevenueHistoryMonth(year: number, month: number, revenue: number): Promise<{ success: boolean; data: import('@/types').RevenueHistoryData }> {
    const response = await this.client.put(`/revenue-history/${year}/${month}`, { revenue });
    return response.data;
  }

  async deleteRevenueHistoryMonth(year: number, month: number): Promise<{ success: boolean; data: import('@/types').RevenueHistoryData }> {
    const response = await this.client.delete(`/revenue-history/${year}/${month}`);
    return response.data;
  }

  async saveRevenueHistoryStart(year: number, month: number): Promise<{ success: boolean; data: import('@/types').RevenueHistoryData }> {
    const response = await this.client.put('/revenue-history/start', { year, month });
    return response.data;
  }

  // ─── Meta de faturamento mensal ─────────────────────────────────────────────

  async getRevenueGoals(): Promise<{ success: boolean; data: import('@/types').RevenueGoal[] }> {
    const response = await this.client.get('/revenue-goals');
    return response.data;
  }

  // sellerId: realizado e meta de UM vendedor (SellerRevenueGoal) em vez da empresa.
  async getRevenueGoalProgress(months = 6, sellerId?: string | null): Promise<{ success: boolean; data: import('@/types').RevenueGoalProgress[] }> {
    const response = await this.client.get('/revenue-goals/progress', { params: { months, ...(sellerId ? { sellerId } : {}) } });
    return response.data;
  }

  async getCrmHygiene(sellerId?: string | null): Promise<{ success: boolean; data: import('@/types').CrmHygiene }> {
    const response = await this.client.get('/crm-hygiene', { params: sellerId ? { sellerId } : {} });
    return response.data;
  }

  async saveSellerGoal(sellerId: string, data: { month: number; year: number; target: number }): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put(`/revenue-goals/sellers/${encodeURIComponent(sellerId)}`, data);
    return response.data;
  }

  async saveRevenueGoal(data: { month: number; year: number; target: number }): Promise<{ success: boolean; message: string; data: import('@/types').RevenueGoal }> {
    const response = await this.client.put('/revenue-goals', data);
    return response.data;
  }

  async deleteRevenueGoal(year: number, month: number): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete(`/revenue-goals/${year}/${month}`);
    return response.data;
  }

  async getWonLeads(year: number, month: number, sellerId?: string | null): Promise<{ success: boolean; data: { leads: import('@/types').WonLead[]; total: number } }> {
    const response = await this.client.get('/revenue-goals/won-leads', { params: { year, month, ...(sellerId ? { sellerId } : {}) } });
    return response.data;
  }

  async getSellersRanking(year: number, month: number): Promise<{ success: boolean; data: import('@/types').SellersRanking }> {
    const response = await this.client.get('/revenue-goals/sellers-ranking', { params: { year, month } });
    return response.data;
  }

  // ─── CRM Próprio (CRM Cortex) ───────────────────────────────────────────────

  async getCrmStatus(): Promise<{ success: boolean; data: import('@/types').CrmStatus }> {
    const response = await this.client.get('/crm/status');
    return response.data;
  }

  async enableCrm(): Promise<{ success: boolean; message: string; data: { stages: import('@/types').CrmStage[] } }> {
    const response = await this.client.post('/crm/enable');
    return response.data;
  }

  async getCrmSummary(): Promise<{ success: boolean; data: import('@/types').CrmSummary }> {
    const response = await this.client.get('/crm/summary');
    return response.data;
  }

  /** Etapas do funil principal e dos extras; as dos extras vêm com o nome do funil na frente. */
  async getCrmStages(): Promise<{ success: boolean; data: import('@/types').CrmStage[] }> {
    const response = await this.client.get<{ success: boolean; data: (import('@/types').CrmStage & { funnelName: string | null })[] }>('/crm/stages');
    const { success, data } = response.data;
    return { success, data: data.map(({ funnelName, ...s }) => ({ ...s, name: funnelName ? `${funnelName} · ${s.name}` : s.name })) };
  }

  /** O vendedor abre mão do funil próprio e volta para o da empresa. */
  async deleteMyCrmStages(): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete('/crm/stages/mine');
    return response.data;
  }

  async createCrmFunnel(name: string, stages: import('@/types').CrmStageDraft[]): Promise<{ success: boolean; message: string; data: { id: string } }> {
    const response = await this.client.post('/crm/funnels', { name, stages });
    return response.data;
  }

  async updateCrmFunnel(id: string, name: string, stages: import('@/types').CrmStageDraft[]): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put(`/crm/funnels/${id}`, { name, stages });
    return response.data;
  }

  async deleteCrmFunnel(id: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete(`/crm/funnels/${id}`);
    return response.data;
  }

  async setCrmOnlyMine(onlyMine: boolean): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put('/crm/view', { onlyMine });
    return response.data;
  }

  async setCrmSellerFunnels(enabled: boolean): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put('/crm/seller-funnels', { enabled });
    return response.data;
  }

  async saveCrmStages(stages: import('@/types').CrmStageDraft[]): Promise<{ success: boolean; message: string; data: import('@/types').CrmStage[] }> {
    const response = await this.client.put('/crm/stages', { stages });
    return response.data;
  }

  // ── Automações do CRM ────────────────────────────────────────────────
  async getCrmAutomations(): Promise<{ success: boolean; data: import('@/types').CrmAutomation[] }> {
    const response = await this.client.get('/crm/automations');
    return response.data;
  }

  async getCrmAutomationRuns(id: string, take = 20): Promise<{ success: boolean; data: import('@/types').CrmAutomationRun[] }> {
    const response = await this.client.get(`/crm/automations/${id}/runs`, { params: { take } });
    return response.data;
  }

  async getCrmAutomationStepStats(id: string): Promise<{ success: boolean; data: import('@/types').CrmAutomationStepStats }> {
    const response = await this.client.get(`/crm/automations/${id}/step-stats`);
    return response.data;
  }

  async getCrmAutomationActivity(take = 12): Promise<{ success: boolean; data: import('@/types').CrmAutomationActivity }> {
    const response = await this.client.get('/crm/automations/activity', { params: { take } });
    return response.data;
  }

  async createCrmAutomation(body: {
    name: string;
    triggerType: string;
    triggerConfig: Record<string, unknown>;
    steps: import('@/types').CrmAutomationStep[];
    stopOnReply?: boolean;
  }): Promise<{ success: boolean; message: string; data: import('@/types').CrmAutomation }> {
    const response = await this.client.post('/crm/automations', body);
    return response.data;
  }

  async updateCrmAutomation(id: string, body: Partial<{
    name: string;
    enabled: boolean;
    triggerType: string;
    triggerConfig: Record<string, unknown>;
    steps: import('@/types').CrmAutomationStep[];
    stopOnReply: boolean;
  }>): Promise<{ success: boolean; message: string; data: import('@/types').CrmAutomation }> {
    const response = await this.client.put(`/crm/automations/${id}`, body);
    return response.data;
  }

  async deleteCrmAutomation(id: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete(`/crm/automations/${id}`);
    return response.data;
  }

  async getCrmClients(params?: { search?: string; take?: number; skip?: number; unread?: boolean; origin?: string; customOrigin?: string; createdFrom?: string; createdTo?: string; responsibleId?: string; perStage?: number; stageTake?: string }): Promise<{ success: boolean; data: { clients: import('@/types').CrmClientSummary[]; total: number; byStage?: Record<string, number>; stageClients?: import('@/types').CrmClientSummary[]; byOrigin?: Record<string, number>; byCustomOrigin?: Record<string, number> } }> {
    const response = await this.client.get('/crm/clients', { params });
    return response.data;
  }

  // Colunas fixas "Venda ganha" / "Venda perdida": cards fechados no mês corrente (Brasília).
  async getCrmClosedThisMonth(params?: { responsibleId?: string }): Promise<{ success: boolean; data: import('@/types').CrmClosedThisMonth }> {
    const response = await this.client.get('/crm/closed-this-month', { params });
    return response.data;
  }

  async createCrmClient(data: { name: string; phone: string; origin?: string; customOrigin?: string; responsibleId?: string; notes?: string }): Promise<{ success: boolean; message: string; data: { client: import('@/types').CrmClientSummary; created: boolean } }> {
    const response = await this.client.post('/crm/clients', data);
    return response.data;
  }

  async getCrmClient(id: string): Promise<{ success: boolean; data: import('@/types').CrmClientDetail }> {
    const response = await this.client.get(`/crm/clients/${id}`);
    return response.data;
  }

  async updateCrmClient(id: string, data: { name?: string; origin?: string; customOrigin?: string | null; notes?: string; company?: string | null; clientType?: string | null; email?: string | null; city?: string | null; state?: string | null; nextFollowUpAt?: string | null; tags?: string[]; phone?: string }): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put(`/crm/clients/${id}`, data);
    return response.data;
  }

  async importCrmClients(rows: { name: string; phone: string; email?: string; company?: string; clientType?: string; tags?: string[]; origin?: string }[]): Promise<{ success: boolean; message: string; data: { created: number; duplicates: number; invalid: number; capSkipped: number } }> {
    const response = await this.client.post('/crm/clients/import', { rows });
    return response.data;
  }

  async getCrmQuickReplies(): Promise<{ success: boolean; data: import('@/types').CrmQuickReply[] }> {
    const response = await this.client.get('/crm/quick-replies');
    return response.data;
  }

  async saveCrmQuickReplies(replies: { id?: string; title: string; text: string }[]): Promise<{ success: boolean; message: string; data: import('@/types').CrmQuickReply[] }> {
    const response = await this.client.put('/crm/quick-replies', { replies });
    return response.data;
  }

  async getCrmLostReasons(): Promise<{ success: boolean; data: import('@/types').CrmLostReasonOption[] }> {
    const response = await this.client.get('/crm/lost-reasons');
    return response.data;
  }

  async saveCrmLostReasons(options: { id?: string; label: string }[]): Promise<{ success: boolean; message: string; data: import('@/types').CrmLostReasonOption[] }> {
    const response = await this.client.put('/crm/lost-reasons', { options });
    return response.data;
  }

  /** Total REAL de conversas não respondidas (contado no banco, respeita o escopo do vendedor). */
  async getCrmUnreadCount(): Promise<{ success: boolean; data: { count: number } }> {
    const response = await this.client.get('/crm/unread-count');
    return response.data;
  }

  async getCrmDiscardReasons(): Promise<{ success: boolean; data: import('@/types').CrmDiscardReasonOption[] }> {
    const response = await this.client.get('/crm/discard-reasons');
    return response.data;
  }

  async saveCrmDiscardReasons(options: { id?: string; label: string }[]): Promise<{ success: boolean; message: string; data: import('@/types').CrmDiscardReasonOption[] }> {
    const response = await this.client.put('/crm/discard-reasons', { options });
    return response.data;
  }

  async getCrmClientTypes(): Promise<{ success: boolean; data: import('@/types').CrmClientTypeOption[] }> {
    const response = await this.client.get('/crm/client-types');
    return response.data;
  }

  async saveCrmClientTypes(options: { id?: string; label: string }[]): Promise<{ success: boolean; message: string; data: import('@/types').CrmClientTypeOption[] }> {
    const response = await this.client.put('/crm/client-types', { options });
    return response.data;
  }

  async getCrmCustomOrigins(): Promise<{ success: boolean; data: import('@/types').CrmCustomOriginOption[] }> {
    const response = await this.client.get('/crm/custom-origins');
    return response.data;
  }

  async saveCrmCustomOrigins(options: { id?: string; label: string }[]): Promise<{ success: boolean; message: string; data: import('@/types').CrmCustomOriginOption[] }> {
    const response = await this.client.put('/crm/custom-origins', { options });
    return response.data;
  }

  async getCrmTags(): Promise<{ success: boolean; data: import('@/types').CrmTagOption[] }> {
    const response = await this.client.get('/crm/tags');
    return response.data;
  }

  async saveCrmTags(options: { id?: string; label: string }[]): Promise<{ success: boolean; message: string; data: import('@/types').CrmTagOption[] }> {
    const response = await this.client.put('/crm/tags', { options });
    return response.data;
  }

  // ── Disparos em massa ──
  async previewCrmBroadcast(body: { tags: string[]; types: string[]; stages: string[]; combine: 'AND' | 'OR' }): Promise<{ success: boolean; data: import('@/types').CrmBroadcastPreview }> {
    const response = await this.client.post('/crm/broadcasts/preview', body);
    return response.data;
  }

  async createCrmBroadcast(body: {
    title?: string;
    message: string;
    tags: string[];
    types: string[];
    stages: string[];
    combine: 'AND' | 'OR';
    scheduledAt?: string | null;
    rhythm?: { size: number; pauseMin: number } | null;
    media?: { base64: string; type: string; fileName?: string } | null;
  }): Promise<{ success: boolean; message: string; data: import('@/types').CrmBroadcast }> {
    const response = await this.client.post('/crm/broadcasts', body);
    return response.data;
  }

  // ── Criativos rastreáveis ──────────────────────────────────────────────
  async listCrmAdCreatives(): Promise<{ success: boolean; data: import('@/types').CrmAdCreative[] }> {
    const response = await this.client.get('/crm/ad-creatives');
    return response.data;
  }

  async listCrmAdNumbers(): Promise<{ success: boolean; data: import('@/types').CrmAdNumber[] }> {
    const response = await this.client.get('/crm/ad-creatives/numbers');
    return response.data;
  }

  async createCrmAdCreative(payload: {
    name: string;
    message?: string;
    platform: import('@/types').CrmAdPlatform;
    campaignName?: string;
    destPhone?: string;
    adMediaUrl?: string;
  }): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post('/crm/ad-creatives', payload);
    return response.data;
  }

  async updateCrmAdCreative(
    id: string,
    payload: Partial<{ name: string; message: string; platform: import('@/types').CrmAdPlatform; campaignName: string | null; destPhone: string | null; adMediaUrl: string | null; active: boolean }>
  ): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put(`/crm/ad-creatives/${id}`, payload);
    return response.data;
  }

  async syncCrmAdCreativeNames(): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post('/crm/ad-creatives/sync-names');
    return response.data;
  }

  async deleteCrmAdCreative(id: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete(`/crm/ad-creatives/${id}`);
    return response.data;
  }

  async listCrmBroadcasts(): Promise<{ success: boolean; data: import('@/types').CrmBroadcast[] }> {
    const response = await this.client.get('/crm/broadcasts');
    return response.data;
  }

  async cancelCrmBroadcast(id: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/crm/broadcasts/${id}/cancel`);
    return response.data;
  }

  async addCrmNote(clientId: string, text: string): Promise<{ success: boolean; message: string; data: import('@/types').CrmEvent }> {
    const response = await this.client.post(`/crm/clients/${clientId}/notes`, { text });
    return response.data;
  }

  async pinCrmNote(eventId: string, pinned: boolean): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put(`/crm/events/${eventId}/pin`, { pinned });
    return response.data;
  }

  async editCrmNote(eventId: string, text: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put(`/crm/events/${eventId}/note`, { text });
    return response.data;
  }

  async deleteCrmNote(eventId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete(`/crm/events/${eventId}/note`);
    return response.data;
  }

  async transferCrmResponsible(clientId: string, responsibleId: string | null): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put(`/crm/clients/${clientId}/responsible`, { responsibleId });
    return response.data;
  }

  async createCrmSale(clientId: string, data: { value: number; title?: string; stageId?: string; origin?: string; segments?: { name: string; value: number }[]; items?: { productId: string; quantity: number }[]; discount?: number }): Promise<{ success: boolean; message: string; data: import('@/types').CrmSale }> {
    const response = await this.client.post(`/crm/clients/${clientId}/sales`, data);
    return response.data;
  }

  async changeCrmSaleStage(saleId: string, stageId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put(`/crm/sales/${saleId}/stage`, { stageId });
    return response.data;
  }

  async moveCrmClientStage(clientId: string, stageId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put(`/crm/clients/${clientId}/stage`, { stageId });
    return response.data;
  }

  async markCrmClientRead(clientId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/crm/clients/${clientId}/read`);
    return response.data;
  }

  async updateCrmSale(saleId: string, data: { value?: number; title?: string }): Promise<{ success: boolean; message: string; data: import('@/types').CrmSale }> {
    const response = await this.client.put(`/crm/sales/${saleId}`, data);
    return response.data;
  }

  // Produtos do CRM (pedido do Ruan 28/10/2026)
  async getCrmProducts(all = false): Promise<{ success: boolean; data: import('@/types').CrmProduct[] }> {
    const response = await this.client.get('/crm/products', { params: all ? { all: 'true' } : {} });
    return response.data;
  }

  async createCrmProduct(data: { name: string; sku?: string | null; price: number }): Promise<{ success: boolean; message: string; data: import('@/types').CrmProduct }> {
    const response = await this.client.post('/crm/products', data);
    return response.data;
  }

  async updateCrmProduct(id: string, data: { name?: string; sku?: string | null; price?: number; active?: boolean }): Promise<{ success: boolean; message: string; data: import('@/types').CrmProduct }> {
    const response = await this.client.put(`/crm/products/${id}`, data);
    return response.data;
  }

  async setCrmSaleItems(saleId: string, data: { items: { productId: string; quantity: number }[]; discount?: number }): Promise<{ success: boolean; message: string; data: import('@/types').CrmSale }> {
    const response = await this.client.put(`/crm/sales/${saleId}/items`, data);
    return response.data;
  }

  // Triagem do contato novo — aceitar põe no funil, rejeitar arquiva sem apagar
  async acceptCrmClient(clientId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/crm/clients/${clientId}/accept`);
    return response.data;
  }

  /** Descarta o lead como não qualificado — motivo obrigatório (vira estatística). */
  async rejectCrmClient(clientId: string, reason: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/crm/clients/${clientId}/reject`, { reason });
    return response.data;
  }

  /** Fila da equipe: leads que ninguém respondeu no prazo e qualquer vendedor pode pegar. */
  async getCrmPool(): Promise<{ success: boolean; data: import('@/types').CrmPoolItem[] }> {
    const response = await this.client.get('/crm/pool');
    return response.data;
  }

  /** Pega o lead da fila: vira responsável e o card entra no funil. 409 = alguém pegou antes. */
  async claimCrmClient(clientId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/crm/clients/${clientId}/claim`);
    return response.data;
  }

  /** Tira o card do funil sem mexer em venda nem descarte. Recusa (400) com venda aberta. */
  async removeCrmClientFromFunnel(clientId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/crm/clients/${clientId}/remove-from-funnel`);
    return response.data;
  }

  async winCrmSale(saleId: string, data?: { value?: number }): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/crm/sales/${saleId}/win`, data ?? {});
    return response.data;
  }

  async loseCrmSale(saleId: string, lostReason: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/crm/sales/${saleId}/lose`, { lostReason });
    return response.data;
  }

  /** Corrige a data de fechamento de venda ganha/perdida (ADMIN+). `closedDate` = YYYY-MM-DD. */
  async changeCrmSaleClosedDate(saleId: string, closedDate: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put(`/crm/sales/${saleId}/closed-date`, { closedDate });
    return response.data;
  }

  async deleteCrmSale(saleId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete(`/crm/sales/${saleId}`);
    return response.data;
  }

  // ─── CRM — Tarefas ──────────────────────────────────────────────────────────

  async getCrmTasks(view?: 'open' | 'done'): Promise<{ success: boolean; data: import('@/types').CrmTask[] }> {
    const response = await this.client.get('/crm/tasks', { params: view ? { view } : {} });
    return response.data;
  }

  async createCrmTask(clientId: string, data: { title: string; type?: string; dueAt: string; responsibleId?: string | null }): Promise<{ success: boolean; message: string; data: import('@/types').CrmTask }> {
    const response = await this.client.post(`/crm/clients/${clientId}/tasks`, data);
    return response.data;
  }

  async updateCrmTask(taskId: string, data: { title?: string; type?: string; dueAt?: string; done?: boolean }): Promise<{ success: boolean; message: string; data: import('@/types').CrmTask }> {
    const response = await this.client.put(`/crm/tasks/${taskId}`, data);
    return response.data;
  }

  async deleteCrmTask(taskId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete(`/crm/tasks/${taskId}`);
    return response.data;
  }

  // ─── CRM — Mensagem individual agendada no card ─────────────────────────────
  // Motor é o mesmo dos Disparos (CrmBroadcast + dispatcher do cron); aqui o alvo
  // é um cliente só. scheduledAt vazio = entra na fila para sair agora.

  async getCardMessages(clientId: string): Promise<{ success: boolean; data: import('@/types').CardMessage[] }> {
    const response = await this.client.get(`/crm/clients/${clientId}/messages-agendadas`);
    return response.data;
  }

  async createCardMessage(clientId: string, data: { message: string; scheduledAt?: string | null }): Promise<{ success: boolean; message: string; data: import('@/types').CardMessage }> {
    const response = await this.client.post(`/crm/clients/${clientId}/messages-agendadas`, data);
    return response.data;
  }

  async cancelCardMessage(clientId: string, messageId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete(`/crm/clients/${clientId}/messages-agendadas/${messageId}`);
    return response.data;
  }

  // ─── CRM — Relatório e export ───────────────────────────────────────────────

  // Período fixo (`months`) ou personalizado (`from`/`to`, AAAA-MM-DD, dias de Fortaleza).
  async getCrmReport(periodo: { months: number } | { from: string; to: string }): Promise<{ success: boolean; data: import('@/types').CrmReport }> {
    const response = await this.client.get('/crm/report', { params: periodo });
    return response.data;
  }

  // Qualidade do atendimento por IA — roda no período do relatório (gasta a cota de IA).
  async runCrmQualityAnalysis(periodo: { months: number } | { from: string; to: string }): Promise<{ success: boolean; data: import('@/types').CrmQualityAnalysis }> {
    const response = await this.client.post('/crm/quality-analysis', periodo, { timeout: 180_000 });
    return response.data;
  }

  // Relatório do cliente em PDF (só gestor). O cliente vai no X-Org-Id (setSelectedClientOrgId).
  async getClientReport(from: string, to: string): Promise<{ success: boolean; data: import('@/types').ClientReportData }> {
    const response = await this.client.get('/client-report', { params: { from, to }, timeout: 120_000 });
    return response.data;
  }

  // Diagnóstico por IA do relatório do cliente (gasta a cota CLIENT_REPORT do cliente).
  async getClientReportDiagnosis(from: string, to: string): Promise<{ success: boolean; data: import('@/types').ClientReportDiagnosis }> {
    const response = await this.client.post('/client-report/diagnosis', { from, to }, { timeout: 180_000 });
    return response.data;
  }

  async getCrmQualityLatest(): Promise<{ success: boolean; data: import('@/types').CrmQualityAnalysis | null }> {
    const response = await this.client.get('/crm/quality-analysis/latest');
    return response.data;
  }

  async exportCrmClients(): Promise<Blob> {
    const response = await this.client.get('/crm/clients/export', { responseType: 'blob' });
    return response.data;
  }

  // ─── CRM — WhatsApp do vendedor (Evolution API) ─────────────────────────────

  // `scope: 'org'` opera o número da ORGANIZAÇÃO (compartilhado) em vez do número
  // do próprio usuário. Conectar/desconectar o da org exige ADMIN no backend.
  async connectCrmWhatsapp(scope?: 'org'): Promise<{ success: boolean; message: string; data: { connected: boolean; qrcode: string | null } }> {
    const response = await this.client.post('/crm/whatsapp/connect', scope ? { scope } : {});
    return response.data;
  }

  async getCrmWhatsappStatus(scope?: 'org'): Promise<{ success: boolean; data: import('@/types').CrmWaStatus }> {
    const response = await this.client.get('/crm/whatsapp/status', scope ? { params: { scope } } : undefined);
    return response.data;
  }

  async disconnectCrmWhatsapp(scope?: 'org'): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete('/crm/whatsapp/disconnect', scope ? { params: { scope } } : undefined);
    return response.data;
  }

  async getCrmWhatsappMessages(clientId: string, limit = 50): Promise<{ success: boolean; data: { available: boolean; stale?: boolean; hasMore?: boolean; messages: import('@/types').CrmWaMessage[] } }> {
    const response = await this.client.get(`/crm/whatsapp/clients/${clientId}/messages`, { params: { limit } });
    return response.data;
  }

  /** Conversa que ficou no WhatsApp de outro vendedor (lead pego da fila). Só leitura. */
  async getCrmPreviousMessages(clientId: string): Promise<{ success: boolean; data: { conversations: import('@/types').CrmPreviousConversation[] } }> {
    const response = await this.client.get(`/crm/whatsapp/clients/${clientId}/messages/previous`, { params: { limit: 200 } });
    return response.data;
  }

  async getCrmWaMedia(clientId: string, messageId: string, from?: string): Promise<{ success: boolean; data: { base64: string; mimetype: string } }> {
    const response = await this.client.get(`/crm/whatsapp/clients/${clientId}/media/${encodeURIComponent(messageId)}`, from ? { params: { from } } : undefined);
    return response.data;
  }

  async getCrmClientAvatar(clientId: string): Promise<{ success: boolean; data: { avatarUrl: string | null } }> {
    const response = await this.client.get(`/crm/whatsapp/clients/${clientId}/avatar`);
    return response.data;
  }

  // Áudio gravado no CRM — chega como mensagem de voz do WhatsApp
  async sendCrmWhatsappAudio(clientId: string, data: { mimetype: string; base64: string }): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/crm/whatsapp/clients/${clientId}/send-audio`, data);
    return response.data;
  }

  async sendCrmWhatsappMedia(clientId: string, data: { mediatype: 'image' | 'video' | 'document'; mimetype: string; base64: string; fileName?: string; caption?: string }): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/crm/whatsapp/clients/${clientId}/send-media`, data);
    return response.data;
  }

  // quotedId cita uma mensagem da conversa (resposta estilo WhatsApp) — o texto
  // da citação é resolvido no backend, não vai daqui
  async resolveBlingWhatsapp(phone: string, name?: string): Promise<{ success: boolean; message: string; data: { clientId: string; created: boolean } }> {
    const response = await this.client.post('/crm/whatsapp/bling/resolve', { phone, ...(name ? { name } : {}) });
    return response.data;
  }

  async sendCrmWhatsappMessage(clientId: string, text: string, quotedId?: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.post(`/crm/whatsapp/clients/${clientId}/send`, {
      text,
      ...(quotedId ? { quotedId } : {}),
    });
    return response.data;
  }

  async editCrmWhatsappMessage(clientId: string, messageId: string, text: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.put(`/crm/whatsapp/clients/${clientId}/messages/${encodeURIComponent(messageId)}`, { text });
    return response.data;
  }

  async deleteCrmWhatsappMessage(clientId: string, messageId: string): Promise<{ success: boolean; message: string }> {
    const response = await this.client.delete(`/crm/whatsapp/clients/${clientId}/messages/${encodeURIComponent(messageId)}`);
    return response.data;
  }

  // Helpers para sessão do gestor
  getSelectedClientOrgId(): string | null {
    if (typeof window === 'undefined') return null;
    return sessionStorage.getItem('traffic_manager_org_id');
  }

  setSelectedClientOrgId(orgId: string): void {
    if (typeof window === 'undefined') return;
    sessionStorage.setItem('traffic_manager_org_id', orgId);
  }

  clearSelectedClientOrgId(): void {
    if (typeof window === 'undefined') return;
    sessionStorage.removeItem('traffic_manager_org_id');
  }
}

export const apiService = new ApiService();

// O texto do axios ("Request failed with status code 429") não diz nada a quem está logando.
// O servidor manda o motivo em JSON ({ message }) ou, no rate limit, como texto puro.
export function mensagemDoServidor(err: unknown, padrao: string): string {
  const data = (err as { response?: { data?: unknown } })?.response?.data;
  if (typeof data === 'string' && data.trim()) return data;
  const msg = (data as { message?: unknown } | undefined)?.message;
  return typeof msg === 'string' && msg.trim() ? msg : padrao;
}

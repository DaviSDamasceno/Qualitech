import { lazy, Suspense, useCallback, useEffect, useState, type FormEvent } from 'react'
import { GoogleLogin, GoogleOAuthProvider, type CredentialResponse } from '@react-oauth/google'
import { apiRequest } from './api/client'
import { startLiveSync, useLiveSync } from './api/liveSync'
import {
  ArrowUpRight,
  Award,
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  ClipboardCheck,
  Clock3,
  History,
  KeyRound,
  LayoutDashboard,
  Lock,
  Mail,
  FileText,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  UsersRound,
  X,
} from 'lucide-react'
import { APP_CURRENT_VERSION } from './version'
import { QualiTechLoading } from './QualiTechLoading'
import './qualitech.css'

type UserRole = 'admin' | 'member'
type UserStatus = 'invited' | 'active' | 'suspended'
type AdminPage = 'home' | 'quality-documents' | 'accesses' | 'logs'
type AppPage = AdminPage | 'not-found'

interface SessionUser {
  id: number
  email: string
  displayName: string
  role: UserRole
  isQualityTeam?: boolean
  costCenterIds?: number[]
}

interface ManagedUser extends SessionUser {
  status: UserStatus
  createdAt: string
  lastLoginAt: string | null
  pageAccess: AdminPage[]
  isQualityTeam: boolean
  costCenterIds: number[]
  hasPin?: boolean
  hasSignature?: boolean
  isPinLocked?: boolean
}

interface SessionResponse {
  user: SessionUser | null
  corporateDomain: string
  pageAccess: AdminPage[]
}

interface AuditLogEntry {
  id: string
  actorUserId: number | null
  actorName: string
  action: string
  resourceType: string
  resourceId: string
  summary: string
  createdAt: string
}

const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID ?? ''
const configuredDomain = import.meta.env.VITE_CORPORATE_DOMAIN ?? 'empresa.com.br'
const HomeDashboard = lazy(() => import('./HomeDashboard'))
const QualityDocumentsPage = lazy(() => import('./QualityDocumentsPage'))
const UserProfileModal = lazy(() => import('./UserProfileModal'))
const SessionTimeoutSettings = lazy(() => import('./SessionTimeoutSettings'))
const AuditLogsPage = lazy(() => import('./AuditLogsPage'))
const VersionHistoryModal = lazy(() => import('./VersionHistoryModal'))
const NotFoundPage = lazy(() => import('./NotFoundPage'))
const PrivacyPolicyModal = lazy(() => import('./PrivacyPolicyModal'))

const allAdminPages: AdminPage[] = ['home', 'quality-documents', 'accesses', 'logs']

function readPageFromLocation(): AppPage {
  if (typeof window === 'undefined') return 'home'
  const queryPage = new URLSearchParams(window.location.search).get('page')
  if (queryPage) {
    if (allAdminPages.includes(queryPage as AdminPage)) {
      return queryPage as AdminPage
    }
    return 'not-found'
  }
  const pathSegment = window.location.pathname.replace(/^\/+|\/+$/g, '')
  if (pathSegment) {
    if (allAdminPages.includes(pathSegment as AdminPage)) {
      return pathSegment as AdminPage
    }
    return 'not-found'
  }
  return 'home'
}

function formatDate(value: string | null) {
  if (!value) return 'Ainda não acessou'
  return new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value))
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

export default function QualiTechApp() {
  const [user, setUser] = useState<SessionUser | null>(null)
  const [domain, setDomain] = useState(configuredDomain)
  const [loading, setLoading] = useState(true)
  const [apiAvailable, setApiAvailable] = useState(true)
  const [pageAccess, setPageAccess] = useState<AdminPage[]>([])
  const [sessionNotice, setSessionNotice] = useState('')

  useEffect(() => {
    apiRequest<SessionResponse>('/api/auth/session')
      .then((session) => {
        setUser(session.user)
        setDomain(session.corporateDomain)
        setPageAccess(session.pageAccess)
      })
      .catch(() => setApiAvailable(false))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    function handleSessionExpired(event: Event) {
      const detail = (event as CustomEvent<{ message?: string }>).detail
      setUser(null)
      setSessionNotice(detail?.message || 'Sua sessão expirou. Faça login novamente para continuar.')
    }
    window.addEventListener('qualitech:session-expired', handleSessionExpired)
    return () => window.removeEventListener('qualitech:session-expired', handleSessionExpired)
  }, [])

  useEffect(() => {
    if (!user) return

    let lastCheckTime = Date.now()

    const verifySession = async () => {
      try {
        const session = await apiRequest<SessionResponse>('/api/auth/session')
        if (!session.user) {
          setUser(null)
          setSessionNotice('Sua sessão expirou por inatividade. Faça login novamente para continuar.')
        } else {
          setPageAccess(session.pageAccess)
        }
      } catch {
        // apiRequest já dispara qualitech:session-expired em caso de desconexão ou expiração
      }
    }

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        const now = Date.now()
        if (now - lastCheckTime >= 30_000) {
          lastCheckTime = now
          void verifySession()
        }
      }
    }

    const heartbeatTimer = window.setInterval(() => {
      lastCheckTime = Date.now()
      void verifySession()
    }, 120_000)

    document.addEventListener('visibilitychange', handleVisibilityOrFocus)
    window.addEventListener('focus', handleVisibilityOrFocus)

    return () => {
      window.clearInterval(heartbeatTimer)
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus)
      window.removeEventListener('focus', handleVisibilityOrFocus)
    }
  }, [user])

  useEffect(() => {
    if (!user) return
    return startLiveSync()
  }, [user])

  async function signOut() {
    try { await apiRequest('/api/auth/logout', { method: 'POST' }) }
    finally {
      setSessionNotice('')
      setUser(null)
    }
  }

  if (loading) {
    return (
      <QualiTechLoading
        fullscreen
        message="Carregando informações..."
        subtitle="Verificando sessão e ambiente de trabalho..."
      />
    )
  }

  if (!user) {
    const login = <LoginScreen domain={domain} apiAvailable={apiAvailable} sessionNotice={sessionNotice} onAuthenticated={(session) => {
      setSessionNotice('')
      setUser(session.user)
      setPageAccess(session.pageAccess)
    }} />
    return googleClientId ? <GoogleOAuthProvider clientId={googleClientId}>{login}</GoogleOAuthProvider> : login
  }

  return <AdminScreen user={user} domain={domain} pageAccess={pageAccess} onSignOut={signOut} onUserUpdated={(displayName) => setUser((current) => current ? { ...current, displayName } : current)} />
}

function LoginScreen({ domain, apiAvailable, sessionNotice, onAuthenticated }: {
  domain: string
  apiAvailable: boolean
  sessionNotice?: string
  onAuthenticated: (session: SessionResponse) => void
}) {
  const [adminMode, setAdminMode] = useState(false)
  const [showPrivacy, setShowPrivacy] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function authenticate(path: string, body: Record<string, string>) {
    setBusy(true)
    setError('')
    try {
      const result = await apiRequest<{ user: SessionUser }>(path, { method: 'POST', body: JSON.stringify(body) })
      const session = await apiRequest<SessionResponse>('/api/auth/session')
      onAuthenticated({ ...session, user: result.user })
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : 'Falha ao autenticar.')
    } finally {
      setBusy(false)
    }
  }

  function handleAdminSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void authenticate('/api/auth/admin/login', { email, password })
  }

  function handleGoogleSuccess(response: CredentialResponse) {
    if (!response.credential) {
      setError('Não foi possível validar sua conta Google. Tente novamente.')
      return
    }
    void authenticate('/api/auth/google', { credential: response.credential })
  }

  return (
    <main className="despojado-login-layout">
      {/* Coluna Visual Hero: Destaque para QualiTech e AC Engenharia */}
      <section className="login-hero-showcase" aria-label="Apresentação QualiTech e AC Engenharia">
        <div className="hero-mesh-glow hero-glow-1" />
        <div className="hero-mesh-glow hero-glow-2" />
        <div className="hero-grid-pattern" />

        <div className="hero-topline">
          <div className="hero-company-pill">
            <span className="hero-logo-box">
              <img src="/logo-ac.png" alt="AC Engenharia" className="hero-logo-img" />
            </span>
            <div className="hero-company-info">
              <strong>AC ENGENHARIA</strong>
              <small>Gestão da Qualidade & Conformidade</small>
            </div>
          </div>
          <span className="hero-badge-live">
            <i /> AMBIENTE SEGURO
          </span>
        </div>

        <div className="hero-center-content">
          <div className="hero-title-container">
            <span className="hero-super-tag">PLATAFORMA DO SETOR DE QUALIDADE</span>
            <h1 className="hero-atech-title">
              QualiTech<span className="hero-dot">.</span>
            </h1>
            <p className="hero-description">
              Padronização, controle tecnológico, auditorias e excelência construtiva nos empreendimentos da AC Engenharia.
            </p>
          </div>

          <div className="hero-features-stream">
            <div className="hero-feature-card">
              <div className="feature-icon-wrap icon-cyan">
                <ClipboardCheck size={18} />
              </div>
              <div className="feature-text">
                <strong>Inspeções & Verificações (FVS / FVM)</strong>
                <small>Rastreabilidade técnica de serviços e materiais nas obras</small>
              </div>
            </div>

            <div className="hero-feature-card">
              <div className="feature-icon-wrap icon-blue">
                <Award size={18} />
              </div>
              <div className="feature-text">
                <strong>Conformidade & Auditorias</strong>
                <small>Gestão de padrões construtivos, normas PBQP-H / ISO e melhoria contínua</small>
              </div>
            </div>

            <div className="hero-feature-card">
              <div className="feature-icon-wrap icon-purple">
                <ShieldCheck size={18} />
              </div>
              <div className="feature-text">
                <strong>Governança & Assinatura Digital</strong>
                <small>Validação segura e informações sincronizadas em tempo real</small>
              </div>
            </div>
          </div>
        </div>

        <footer className="hero-footer-bar">
          <span>© AC Engenharia · Todos os direitos reservados</span>
          <span>Acesso corporativo seguro</span>
        </footer>
      </section>

      {/* Coluna de Login: Ação de entrada fluida e moderna */}
      <section className="login-action-column">
        <div className="login-action-container">
          <div className="login-mobile-brand">
            <span className="mobile-logo-box">
              <img src="/logo-ac.png" alt="AC Engenharia" className="hero-logo-img" />
            </span>
            <span className="mobile-atech-logo">QualiTech<span>.</span></span>
          </div>

          {sessionNotice && (
            <div className="despojado-alert session-alert" role="alert">
              <CircleAlert size={16} />
              <span>{sessionNotice}</span>
            </div>
          )}

          {!apiAvailable && (
            <div className="despojado-alert api-alert" role="alert">
              <CircleAlert size={16} />
              <span>Servidor ou banco temporariamente indisponível. Verifique a conexão.</span>
            </div>
          )}

          <div className="login-panel-card">
            <div className="login-panel-head">
              <span className="eyebrow">{adminMode ? 'ACESSO RESTRITO' : 'PORTAL CORPORATIVO'}</span>
              <h2>{adminMode ? 'Acesso Administrativo' : 'Bem-vindo de volta'}</h2>
              <p>
                {adminMode
                  ? 'Informe seu e-mail e senha de administrador para gerenciar a plataforma.'
                  : 'Acesse seu ambiente de trabalho da Qualidade com a conta Google corporativa.'}
              </p>
            </div>

            {adminMode ? (
              <form className="despojado-admin-form" onSubmit={handleAdminSubmit}>
                <label htmlFor="admin-email">E-mail de administrador</label>
                <div className="input-wrap">
                  <Mail size={16} />
                  <input
                    id="admin-email"
                    type="email"
                    autoComplete="username"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="admin@qualitech.local"
                    required
                  />
                </div>

                <label htmlFor="admin-password">Senha de acesso</label>
                <div className="input-wrap">
                  <KeyRound size={16} />
                  <input
                    id="admin-password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="••••••••••••"
                    required
                  />
                </div>

                {error && <p className="form-error" role="alert">{error}</p>}

                <button className="primary-button login-submit-btn" type="submit" disabled={busy}>
                  {busy ? 'Verificando...' : 'Entrar na administração'}
                  <ArrowUpRight size={16} />
                </button>

                <button
                  className="text-button login-back-link"
                  type="button"
                  onClick={() => {
                    setAdminMode(false)
                    setError('')
                  }}
                >
                  ← Voltar ao login corporativo (Google)
                </button>
              </form>
            ) : (
              <div className="despojado-sso-wrap">
                <div className="authorized-domain-card">
                  <div className="domain-indicator-pulse" />
                  <div className="domain-text">
                    <small>DOMÍNIO AUTORIZADO</small>
                    <strong>@{domain}</strong>
                  </div>
                  <ShieldCheck size={16} className="domain-shield-icon" />
                </div>

                {googleClientId ? (
                  <div className="google-auth-button-area">
                    <GoogleLogin
                      onSuccess={handleGoogleSuccess}
                      onError={() => setError('Falha ao conectar com o Google. Tente novamente.')}
                      text="continue_with"
                      theme="outline"
                      shape="rectangular"
                      size="large"
                      width="100%"
                      useOneTap={false}
                    />
                  </div>
                ) : (
                  <div className="despojado-setup-note">
                    <CircleAlert size={17} />
                    <span>Configure <code>VITE_GOOGLE_CLIENT_ID</code> para habilitar o login corporativo.</span>
                  </div>
                )}

                {error && <p className="form-error" role="alert">{error}</p>}

                <div className="invited-only-banner">
                  <UsersRound size={14} />
                  <span>Acesso liberado somente para colaboradores convidados pela administração.</span>
                </div>
              </div>
            )}

            <div className="panel-discreet-footer">
              <span>AC Engenharia · QualiTech</span>
              {!adminMode && (
                <button
                  type="button"
                  className="despojado-discreet-admin-link"
                  onClick={() => {
                    setAdminMode(true)
                    setError('')
                  }}
                  title="Acesso de manutenção com credenciais"
                  aria-label="Acesso restrito de manutenção"
                >
                  <KeyRound size={11} />
                  <span>Acesso com credenciais</span>
                </button>
              )}
            </div>
          </div>

          <div className="login-subfooter">
            <span>Precisa de acesso? Solicite convite ao seu gestor ou suporte técnico.</span>
            <button
              type="button"
              className="login-privacy-link"
              onClick={() => setShowPrivacy(true)}
            >
              Privacidade & Termos LGPD
            </button>
          </div>
        </div>
      </section>

      {showPrivacy && (
        <Suspense fallback={null}>
          <PrivacyPolicyModal onClose={() => setShowPrivacy(false)} />
        </Suspense>
      )}
    </main>
  )
}

function Brand() {
  return (
    <div className="brand-lockup">
      <span className="brand-mark brand-logo-mark">
        <img src="/logo-ac.png" alt="AC Engenharia" className="brand-logo-img" />
      </span>
      <span className="brand-name">QualiTech<span>.</span></span>
    </div>
  )
}

function positionUserPageAccessMenu(details: HTMLDetailsElement) {
  if (!details.open) return
  const summary = details.querySelector('summary')
  const menu = details.querySelector<HTMLDivElement>('div')
  if (!summary || !menu) return

  const anchor = summary.getBoundingClientRect()
  const maxMenuHeight = Math.min(window.innerHeight * 0.68, 420)
  const desiredHeight = Math.min(menu.scrollHeight, maxMenuHeight)
  const spaceBelow = window.innerHeight - anchor.bottom - 14
  const spaceAbove = anchor.top - 14
  const openAbove = spaceBelow < desiredHeight && spaceAbove > spaceBelow
  const availableHeight = Math.max(80, (openAbove ? spaceAbove : spaceBelow) - 6)
  const menuWidth = menu.getBoundingClientRect().width
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - menuWidth - 8))

  menu.style.top = openAbove ? 'auto' : `${anchor.bottom + 6}px`
  menu.style.bottom = openAbove ? `${window.innerHeight - anchor.top + 6}px` : 'auto'
  menu.style.left = `${left}px`
  menu.style.maxHeight = `${Math.min(maxMenuHeight, availableHeight)}px`
}

function AdminScreen({ user, domain, pageAccess, onSignOut, onUserUpdated }: {
  user: SessionUser
  domain: string
  pageAccess: AdminPage[]
  onSignOut: () => void
  onUserUpdated: (displayName: string) => void
}) {
  const [pageState, setPageState] = useState<AppPage>(readPageFromLocation)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => localStorage.getItem('qualitech.sidebar-collapsed') === 'true')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [openMenus, setOpenMenus] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('qualitech.sidebar-open-menus')
      if (saved) return JSON.parse(saved)
    } catch {
      // fallback
    }
    return {
      configuracoes: true,
    }
  })
  const [users, setUsers] = useState<ManagedUser[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([])
  const [search, setSearch] = useState('')
  const [inviteEmail, setInviteEmail] = useState('')
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)
  const [loading, setLoading] = useState(user.role === 'admin')
  const [submitting, setSubmitting] = useState(false)
  const [showProfile, setShowProfile] = useState(false)
  const [showVersionModal, setShowVersionModal] = useState(false)
  const [showPrivacyModal, setShowPrivacyModal] = useState(false)

  const [costCenters, setCostCenters] = useState<{ id: number; name: string; code: string }[]>([])
  const [selectedUserIds, setSelectedUserIds] = useState<number[]>([])
  const [bulkProcessing, setBulkProcessing] = useState(false)

  const availablePages: { key: AdminPage; label: string }[] = [
    { key: 'home', label: 'Início' },
    { key: 'quality-documents', label: 'Repositório de Documentos' },
  ]

  const canAccessPage = useCallback((key: AdminPage) => (key === 'accesses' || key === 'logs')
    ? user.role === 'admin'
    : user.role === 'admin' || pageAccess.includes(key) || key === 'home', [pageAccess, user.role])

  const isForbidden = pageState !== 'not-found' && !canAccessPage(pageState)
  const page: AppPage = pageState

  const setPage = useCallback((nextPage: AppPage) => {
    if (nextPage !== 'not-found' && !canAccessPage(nextPage)) return
    setPageState(nextPage)
    const url = new URL(window.location.href)
    if (nextPage === 'home') {
      url.searchParams.delete('page')
    } else if (nextPage !== 'not-found') {
      url.searchParams.set('page', nextPage)
    }
    const target = `${url.pathname}${url.search}${url.hash}`
    if (`${window.location.pathname}${window.location.search}${window.location.hash}` !== target) {
      window.history.pushState({ page: nextPage }, '', target)
    }
  }, [canAccessPage])

  const openPage = (key: AdminPage) => {
    setPage(key)
  }

  useEffect(() => {
    function handlePopState() {
      setPageState(readPageFromLocation())
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      const openAccessMenus = document.querySelectorAll<HTMLDetailsElement>('.user-page-access[open]')
      if (openAccessMenus.length > 0) {
        openAccessMenus.forEach((menu) => { menu.open = false })
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    function handleDocumentClick(event: MouseEvent) {
      const target = event.target as Node | null
      if (!target) return
      const openAccessMenus = document.querySelectorAll<HTMLDetailsElement>('.user-page-access[open]')
      openAccessMenus.forEach((menu) => {
        if (!menu.contains(target)) {
          menu.open = false
        }
      })
    }
    document.addEventListener('click', handleDocumentClick)
    return () => document.removeEventListener('click', handleDocumentClick)
  }, [])

  useEffect(() => {
    function repositionOpenMenus() {
      document.querySelectorAll<HTMLDetailsElement>('.user-page-access[open]').forEach(positionUserPageAccessMenu)
    }

    window.addEventListener('scroll', repositionOpenMenus, true)
    window.addEventListener('resize', repositionOpenMenus)
    return () => {
      window.removeEventListener('scroll', repositionOpenMenus, true)
      window.removeEventListener('resize', repositionOpenMenus)
    }
  }, [])

  const loadUsers = useCallback(async (silent = false) => {
    if (user.role !== 'admin') return
    if (!silent) setLoading(true)
    try {
      const [usersResult, logsResult, ccResult] = await Promise.all([
        apiRequest<{ users: ManagedUser[] }>('/api/users'),
        apiRequest<{ logs: AuditLogEntry[] }>('/api/users/audit-logs').catch(() => ({ logs: [] })),
        apiRequest<{ costCenters: { id: number; name: string; code: string }[] }>('/api/users/cost-centers').catch(() => ({ costCenters: [] })),
      ])
      setUsers(usersResult.users)
      setAuditLogs(logsResult.logs)
      setCostCenters(ccResult.costCenters)
    } catch (error) {
      if (!silent) {
        setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Falha ao carregar usuários.' })
      }
    } finally {
      if (!silent) setLoading(false)
    }
  }, [user.role])

  async function toggleQualityTeam(member: ManagedUser, nextValue: boolean) {
    const current = member.isQualityTeam
    setUsers((currentUsers) => currentUsers.map((u) => u.id === member.id ? { ...u, isQualityTeam: nextValue } : u))
    try {
      await apiRequest(`/api/users/${member.id}/quality-team`, {
        method: 'PATCH',
        body: JSON.stringify({ isQualityTeam: nextValue }),
      })
      const logsResult = await apiRequest<{ logs: AuditLogEntry[] }>('/api/users/audit-logs').catch(() => null)
      if (logsResult) setAuditLogs(logsResult.logs)
      setNotice({
        kind: 'success',
        text: `Permissão de Setor da Qualidade de ${member.displayName} ${nextValue ? 'ativada' : 'desativada'}.`,
      })
    } catch (err) {
      setUsers((currentUsers) => currentUsers.map((u) => u.id === member.id ? { ...u, isQualityTeam: current } : u))
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Falha ao alterar setor da qualidade.',
      })
    }
  }

  async function changeCostCenters(member: ManagedUser, costCenterId: number, granted: boolean) {
    const current = member.costCenterIds || []
    const nextIds = granted ? [...current, costCenterId] : current.filter((id) => id !== costCenterId)
    setUsers((currentUsers) => currentUsers.map((u) => u.id === member.id ? { ...u, costCenterIds: nextIds } : u))
    try {
      await apiRequest(`/api/users/${member.id}/cost-centers`, {
        method: 'PATCH',
        body: JSON.stringify({ costCenterIds: nextIds }),
      })
      const logsResult = await apiRequest<{ logs: AuditLogEntry[] }>('/api/users/audit-logs').catch(() => null)
      if (logsResult) setAuditLogs(logsResult.logs)
    } catch (err) {
      setUsers((currentUsers) => currentUsers.map((u) => u.id === member.id ? { ...u, costCenterIds: current } : u))
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Falha ao atualizar centros de custo do usuário.',
      })
    }
  }

  async function changeAllCostCenters(member: ManagedUser, grantAll: boolean) {
    const current = member.costCenterIds || []
    const nextIds = grantAll ? costCenters.map((cc) => cc.id) : []
    setUsers((currentUsers) => currentUsers.map((u) => u.id === member.id ? { ...u, costCenterIds: nextIds } : u))
    try {
      await apiRequest(`/api/users/${member.id}/cost-centers`, {
        method: 'PATCH',
        body: JSON.stringify({ costCenterIds: nextIds }),
      })
      const logsResult = await apiRequest<{ logs: AuditLogEntry[] }>('/api/users/audit-logs').catch(() => null)
      if (logsResult) setAuditLogs(logsResult.logs)
    } catch (err) {
      setUsers((currentUsers) => currentUsers.map((u) => u.id === member.id ? { ...u, costCenterIds: current } : u))
      setNotice({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Falha ao atualizar centros de custo do usuário.',
      })
    }
  }

  useEffect(() => {
    void loadUsers()
  }, [loadUsers])

  useLiveSync(['users'], () => {
    void loadUsers(true)
  })

  useEffect(() => {
    localStorage.setItem('qualitech.sidebar-collapsed', String(sidebarCollapsed))
  }, [sidebarCollapsed])

  useEffect(() => {
    try {
      localStorage.setItem('qualitech.sidebar-open-menus', JSON.stringify(openMenus))
    } catch {
      // Ignora erro se localStorage indisponível
    }
  }, [openMenus])

  useEffect(() => {
    const configuracoesPages: AdminPage[] = ['accesses', 'logs']
    if (configuracoesPages.includes(page as AdminPage)) {
      setOpenMenus((prev) => prev.configuracoes ? prev : { ...prev, configuracoes: true })
    }
    setMobileMenuOpen(false)
  }, [page])

  const toggleSubmenu = (menuKey: 'configuracoes') => {
    if (sidebarCollapsed) {
      setSidebarCollapsed(false)
      setOpenMenus((prev) => ({ ...prev, [menuKey]: true }))
    } else {
      setOpenMenus((prev) => ({ ...prev, [menuKey]: !prev[menuKey] }))
    }
  }

  const navigateToPage = (newPage: AppPage) => {
    setPage(newPage)
    setMobileMenuOpen(false)
  }

  async function inviteUser(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSubmitting(true)
    setNotice(null)
    try {
      await apiRequest('/api/users/invitations', { method: 'POST', body: JSON.stringify({ email: inviteEmail }) })
      setInviteEmail('')
      setNotice({ kind: 'success', text: 'Convite criado. A pessoa já pode entrar com a conta Google corporativa.' })
      await loadUsers()
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Não foi possível criar o convite.' })
    } finally { setSubmitting(false) }
  }

  async function changeStatus(member: ManagedUser) {
    const status = member.status === 'suspended' ? 'active' : 'suspended'
    setNotice(null)
    try {
      await apiRequest(`/api/users/${member.id}/status`, { method: 'PATCH', body: JSON.stringify({ status }) })
      await loadUsers()
      setNotice({ kind: 'success', text: status === 'suspended' ? 'Acesso suspenso.' : 'Acesso reativado.' })
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Não foi possível atualizar o acesso.' })
    }
  }

  async function deleteUser(member: ManagedUser) {
    if (member.id === user.id) return
    const confirmed = window.confirm(
      `Deseja realmente EXCLUIR o usuário ${member.displayName} (${member.email})?\n\n` +
      `Esta ação removerá permanentemente o usuário, seus acessos, sessões e permissões do sistema.`
    )
    if (!confirmed) return

    setNotice(null)
    try {
      await apiRequest(`/api/users/${member.id}`, { method: 'DELETE' })
      setNotice({
        kind: 'success',
        text: `Usuário ${member.displayName} (${member.email}) foi excluído com sucesso.`,
      })
      await loadUsers()
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível excluir o usuário.',
      })
    }
  }

  async function changePageAccess(member: ManagedUser, pageKey: AdminPage, enabled: boolean) {
    const current = member.pageAccess
    const pages = enabled
      ? [...new Set([...member.pageAccess, pageKey])]
      : member.pageAccess.filter((key) => key !== pageKey)
    setUsers((currentUsers) => currentUsers.map((entry) => entry.id === member.id ? { ...entry, pageAccess: pages } : entry))
    try {
      await apiRequest(`/api/users/${member.id}/page-access`, {
        method: 'PATCH',
        body: JSON.stringify({ pages }),
      })
      const logsResult = await apiRequest<{ logs: AuditLogEntry[] }>('/api/users/audit-logs').catch(() => null)
      if (logsResult) setAuditLogs(logsResult.logs)
    } catch (error) {
      setUsers((currentUsers) => currentUsers.map((entry) => entry.id === member.id ? { ...entry, pageAccess: current } : entry))
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Não foi possível atualizar o acesso à página.' })
    }
  }

  async function changeAllPageAccess(member: ManagedUser, grantAll: boolean) {
    const current = member.pageAccess
    const pages = grantAll ? availablePages.map((p) => p.key) : []
    setUsers((currentUsers) => currentUsers.map((entry) => entry.id === member.id ? { ...entry, pageAccess: pages } : entry))
    try {
      await apiRequest(`/api/users/${member.id}/page-access`, {
        method: 'PATCH',
        body: JSON.stringify({ pages }),
      })
      const logsResult = await apiRequest<{ logs: AuditLogEntry[] }>('/api/users/audit-logs').catch(() => null)
      if (logsResult) setAuditLogs(logsResult.logs)
    } catch (error) {
      setUsers((currentUsers) => currentUsers.map((entry) => entry.id === member.id ? { ...entry, pageAccess: current } : entry))
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : 'Não foi possível atualizar o acesso às páginas.' })
    }
  }

  async function changeRole(member: ManagedUser, nextRole: UserRole) {
    if (member.role === nextRole) return
    const actionLabel = nextRole === 'admin'
      ? `conceder permissão de ADMINISTRADOR para ${member.displayName} (${member.email})?\nO usuário terá acesso irrestrito a todas as áreas do sistema.`
      : `alterar a permissão de ${member.displayName} (${member.email}) para EQUIPE DA QUALIDADE?`
    if (!window.confirm(`Deseja realmente ${actionLabel}`)) {
      return
    }
    setNotice(null)
    try {
      await apiRequest(`/api/users/${member.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role: nextRole }),
      })
      await loadUsers()
      setNotice({
        kind: 'success',
        text: `Permissão de ${member.displayName} alterada para ${nextRole === 'admin' ? 'Administrador' : 'Equipe da Qualidade'}.`,
      })
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível atualizar a permissão do usuário.',
      })
    }
  }

  async function resetSignaturePin(member: ManagedUser) {
    const confirmed = window.confirm(
      `Deseja realmente resetar o PIN e descartar a assinatura de ${member.displayName} (${member.email})?\n\n` +
      `Esta ação descartará a assinatura cadastrada e apagará o PIN de segurança. O colaborador terá que cadastrar uma nova assinatura e definir um novo PIN no próximo uso.`
    )
    if (!confirmed) return

    setNotice(null)
    try {
      await apiRequest(`/api/users/${member.id}/reset-signature-pin`, { method: 'POST' })
      setNotice({
        kind: 'success',
        text: `PIN e assinatura de ${member.displayName} foram resetados com sucesso.`,
      })
      await loadUsers()
      const logsResult = await apiRequest<{ logs: AuditLogEntry[] }>('/api/users/audit-logs').catch(() => null)
      if (logsResult) setAuditLogs(logsResult.logs)
    } catch (error) {
      setNotice({
        kind: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível resetar o PIN e a assinatura.',
      })
    }
  }

  const activeCount = users.filter((member) => member.role === 'member' && member.status === 'active').length
  const invitedCount = users.filter((member) => member.status === 'invited').length
  const suspendedCount = users.filter((member) => member.status === 'suspended').length
  const filteredUsers = users.filter((member) => `${member.displayName} ${member.email}`.toLowerCase().includes(search.toLowerCase()))

  const allUsersSelected = filteredUsers.length > 0 && filteredUsers.every((u) => selectedUserIds.includes(u.id))
  const someUsersSelected = filteredUsers.some((u) => selectedUserIds.includes(u.id))

  const toggleSelectAllUsers = () => {
    if (allUsersSelected) {
      setSelectedUserIds([])
    } else {
      setSelectedUserIds(filteredUsers.map((u) => u.id))
    }
  }

  const bulkGrantAllCostCenters = async () => {
    const targets = filteredUsers.filter((u) => selectedUserIds.includes(u.id) && u.role !== 'admin' && !u.isQualityTeam)
    if (targets.length === 0) return
    setBulkProcessing(true)
    const allCcIds = costCenters.map((cc) => cc.id)
    setUsers((current) => current.map((u) => selectedUserIds.includes(u.id) && u.role !== 'admin' && !u.isQualityTeam ? { ...u, costCenterIds: allCcIds } : u))
    try {
      await Promise.all(
        targets.map((t) => apiRequest(`/api/users/${t.id}/cost-centers`, {
          method: 'PATCH',
          body: JSON.stringify({ costCenterIds: allCcIds }),
        }))
      )
      setNotice({ kind: 'success', text: `Todos os centros de custo foram liberados para ${targets.length} usuário(s).` })
    } catch {
      setNotice({ kind: 'error', text: 'Erro ao aplicar centros de custo em lote.' })
      void loadUsers(true)
    } finally {
      setBulkProcessing(false)
    }
  }

  const bulkGrantAllPages = async () => {
    const targets = filteredUsers.filter((u) => selectedUserIds.includes(u.id) && u.role !== 'admin')
    if (targets.length === 0) return
    setBulkProcessing(true)
    const allPages = availablePages.map((p) => p.key)
    setUsers((current) => current.map((u) => selectedUserIds.includes(u.id) && u.role !== 'admin' ? { ...u, pageAccess: allPages } : u))
    try {
      await Promise.all(
        targets.map((t) => apiRequest(`/api/users/${t.id}/page-access`, {
          method: 'PATCH',
          body: JSON.stringify({ pages: allPages }),
        }))
      )
      setNotice({ kind: 'success', text: `Todas as páginas foram liberadas para ${targets.length} usuário(s).` })
    } catch {
      setNotice({ kind: 'error', text: 'Erro ao aplicar páginas em lote.' })
      void loadUsers(true)
    } finally {
      setBulkProcessing(false)
    }
  }

  const pageTitles: Record<AdminPage, string> = {
    home: 'Visão geral da Qualidade',
    'quality-documents': 'Repositório de Documentos da Qualidade',
    accesses: 'Acessos e configurações',
    logs: 'Auditoria & Logs',
  }

  const currentTitle = page === 'not-found'
    ? 'Página não encontrada'
    : isForbidden
      ? 'Acesso restrito'
      : pageTitles[page]

  const hasConfigAccess = canAccessPage('accesses') || canAccessPage('logs')
  const isConfigActive = (['accesses', 'logs'] as AdminPage[]).includes(page as AdminPage)

  return (
    <main className={`workspace-shell ${sidebarCollapsed && !mobileMenuOpen ? 'sidebar-collapsed' : ''}`}>
      <aside className={`sidebar ${sidebarCollapsed && !mobileMenuOpen ? 'sidebar-is-collapsed' : ''} ${mobileMenuOpen ? 'mobile-sidebar-open' : ''}`}>
        <div className="sidebar-header">
          <Brand />
          <button
            className="sidebar-toggle"
            type="button"
            aria-label={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}
            title={sidebarCollapsed ? 'Expandir menu' : 'Recolher menu'}
            onClick={() => setSidebarCollapsed((collapsed) => !collapsed)}
          >
            {sidebarCollapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
          <button
            className="mobile-sidebar-close"
            type="button"
            aria-label="Fechar menu lateral"
            onClick={() => setMobileMenuOpen(false)}
          >
            <X size={19} />
          </button>
        </div>
        <div className="sidebar-label nav-label">MENU PRINCIPAL</div>
        <nav className="sidebar-nav" aria-label="Navegação principal">
          {/* 1. Início */}
          {canAccessPage('home') && (
            <button
              type="button"
              title="Início"
              aria-label="Ir para início"
              className={`nav-item ${page === 'home' ? 'nav-item-active' : ''}`}
              onClick={() => navigateToPage('home')}
            >
              <LayoutDashboard size={17} />
              <span>Início</span>
            </button>
          )}

          {/* 2. Repositório da Qualidade */}
          {canAccessPage('quality-documents') && (
            <button
              type="button"
              title="Repositório de Documentos da Qualidade"
              aria-label="Ir para Repositório de Documentos"
              className={`nav-item ${page === 'quality-documents' ? 'nav-item-active' : ''}`}
              onClick={() => navigateToPage('quality-documents')}
            >
              <FileText size={17} />
              <span>Repositório de Documentos</span>
            </button>
          )}

          {/* 2. Configurações (Submenu para administradores) */}
          {hasConfigAccess && (
            <div className="nav-group">
              <button
                type="button"
                className={`nav-group-header ${isConfigActive ? 'nav-group-active' : ''}`}
                onClick={() => toggleSubmenu('configuracoes')}
                title="Configurações"
                aria-expanded={openMenus.configuracoes}
              >
                <Settings size={17} />
                <span className="nav-group-label">Configurações</span>
                <span className="nav-group-chevron">
                  {openMenus.configuracoes ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </span>
              </button>
              {openMenus.configuracoes && (
                <div className="nav-subitems">
                  {canAccessPage('accesses') && (
                    <button
                      type="button"
                      title="Acessos"
                      aria-label="Ir para acessos"
                      className={`nav-item nav-subitem ${page === 'accesses' ? 'nav-item-active' : ''}`}
                      onClick={() => navigateToPage('accesses')}
                    >
                      <UsersRound size={15} />
                      <span>Acessos</span>
                    </button>
                  )}
                  {canAccessPage('logs') && (
                    <button
                      type="button"
                      title="Auditoria & Logs"
                      aria-label="Ir para auditoria e logs"
                      className={`nav-item nav-subitem ${page === 'logs' ? 'nav-item-active' : ''}`}
                      onClick={() => navigateToPage('logs')}
                    >
                      <History size={15} />
                      <span>Auditoria & Logs</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-security"><ShieldCheck size={16} /><span><strong>Acesso protegido</strong><small>Domínio @{domain}</small></span></div>
          <button
            className="sidebar-version-pill-btn"
            type="button"
            onClick={() => setShowVersionModal(true)}
            title={`Versão ${APP_CURRENT_VERSION} · Clique para ver o histórico e notas de atualização`}
          >
            <span className="sidebar-version-badge">{APP_CURRENT_VERSION}</span>
            <span className="sidebar-version-text">Notas de versão</span>
          </button>
          <button className="profile-row" type="button" onClick={() => setShowProfile(true)} title="Editar perfil"><span className="profile-avatar">{user.displayName.slice(0, 1).toUpperCase()}</span><span className="profile-info"><strong>{user.displayName}</strong><small>Editar perfil e assinatura</small></span><Pencil size={15} /></button>
        </div>
      </aside>
      {mobileMenuOpen && (
        <div
          className="mobile-sidebar-backdrop is-active"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <section className="workspace-main" id="usuarios">
        <header className="topbar">
          <div className="topbar-left">
            <div className="breadcrumbs">
              <span className="breadcrumb-root">Setor de Qualidade</span>
              <span className="breadcrumb-separator">/</span>
              <strong>{currentTitle}</strong>
            </div>
          </div>
          <div className="topbar-right">
            <span className="live-indicator"><i /> Sistema operacional</span>
            <span className="topbar-divider" />
            <span className="topbar-admin">{user.role === 'admin' ? 'Administração' : 'Qualidade'}</span>
          </div>
        </header>
        <div className="page-content">
          <Suspense fallback={<QualiTechLoading message="Carregando página..." subtitle="Preparando ambiente de trabalho..." />}>
          {page === 'not-found' ? (
            <NotFoundPage onGoHome={() => openPage('home')} />
          ) : isForbidden ? (
            <NotFoundPage kind="forbidden" pageKey={page} onGoHome={() => openPage('home')} />
          ) : page === 'home' ? (
            <HomeDashboard
              user={user}
              domain={domain}
              onOpenPage={openPage}
              onOpenProfile={() => setShowProfile(true)}
            />
          ) : page === 'quality-documents' ? (
            <QualityDocumentsPage user={user} />
          ) : page === 'logs' && user.role === 'admin' ? (
            <AuditLogsPage />
          ) : page === 'accesses' && user.role === 'admin' ? (
            <>
              <div className="page-heading-row">
                <div>
                  <div className="eyebrow page-eyebrow">CONFIGURAÇÕES E PERMISSÕES</div>
                  <h1>Acessos e configurações gerais</h1>
                  <p>Gerencie convites corporativos, permissões de acesso e políticas de segurança da sessão no QualiTech.</p>
                </div>
                <span className="domain-badge"><ShieldCheck size={15} /> @{domain}</span>
              </div>
              {notice && <div className={`notice notice-${notice.kind}`} role="status"><span className="notice-symbol">{notice.kind === 'success' ? <Check size={16} /> : <CircleAlert size={16} />}</span>{notice.text}<button type="button" aria-label="Fechar aviso" onClick={() => setNotice(null)}>×</button></div>}

              <Suspense fallback={null}>
                <SessionTimeoutSettings />
              </Suspense>

              <section className="metrics" aria-label="Resumo de acessos">
                <article className="metric"><span className="metric-icon"><UsersRound size={17} /></span><span className="metric-label">Pessoas com acesso</span><strong>{users.length}</strong><small>Inclui a conta administradora</small></article>
                <article className="metric metric-active"><span className="metric-icon"><Check size={17} /></span><span className="metric-label">Acessos ativos</span><strong>{activeCount}</strong><small>Contas corporativas liberadas</small></article>
                <article className="metric metric-pending"><span className="metric-icon"><Clock3 size={17} /></span><span className="metric-label">Convites pendentes</span><strong>{invitedCount}</strong><small>Aguardando primeiro acesso</small></article>
                <article className="metric metric-paused"><span className="metric-icon"><Ban size={17} /></span><span className="metric-label">Acessos suspensos</span><strong>{suspendedCount}</strong><small>Sem permissão para entrar</small></article>
              </section>

              <section className="invite-section" aria-labelledby="invite-heading">
                <div className="invite-copy"><span className="invite-icon"><Mail size={18} /></span><div><h2 id="invite-heading">Convidar para a equipe da Qualidade</h2><p>Somente endereços <strong>@{domain}</strong> podem receber acesso.</p></div></div>
                <form className="invite-form" onSubmit={inviteUser}><div className="input-wrap invite-input"><Mail size={16} /><input type="email" value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder={`nome@${domain}`} aria-label="E-mail corporativo para convite" required /></div><button className="primary-button invite-submit" type="submit" disabled={submitting}><Plus size={17} />{submitting ? 'Convidando...' : 'Enviar convite'}</button></form>
              </section>

              <section className="directory-section" aria-labelledby="directory-heading">
                <div className="directory-heading"><div><h2 id="directory-heading">Pessoas e permissões</h2><p>{users.length} {users.length === 1 ? 'pessoa cadastrada' : 'pessoas cadastradas'}</p></div><div className="filter-search-actions"><label className="search-box"><Search size={16} /><input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar pessoa" aria-label="Buscar por nome ou e-mail" /></label><button className="filter-clear-button" type="button" disabled={!search} onClick={() => setSearch('')}><X size={14} /> Limpar</button></div></div>
                {selectedUserIds.length > 0 && (
                  <div className="batch-actions-bar">
                    <span>
                      <strong>{selectedUserIds.length}</strong> {selectedUserIds.length === 1 ? 'usuário selecionado' : 'usuários selecionados'}
                    </span>
                    <div className="batch-actions-buttons">
                      <button
                        type="button"
                        className="batch-btn"
                        disabled={bulkProcessing}
                        onClick={bulkGrantAllCostCenters}
                        title="Liberar todos os centros de custo para os usuários selecionados"
                      >
                        <Check size={14} />
                        <span>Marcar Todos os Centros</span>
                      </button>
                      <button
                        type="button"
                        className="batch-btn"
                        disabled={bulkProcessing}
                        onClick={bulkGrantAllPages}
                        title="Liberar todas as páginas para os usuários selecionados"
                      >
                        <Check size={14} />
                        <span>Marcar Todas as Páginas</span>
                      </button>
                      <button
                        type="button"
                        className="batch-btn batch-btn-secondary"
                        disabled={bulkProcessing}
                        onClick={() => setSelectedUserIds([])}
                      >
                        <X size={14} />
                        <span>Limpar</span>
                      </button>
                    </div>
                  </div>
                )}
                <div className="user-table-wrap"><table className="user-table"><thead><tr><th style={{ width: 38, textAlign: 'center' }}><input type="checkbox" checked={allUsersSelected} ref={(el) => { if (el) el.indeterminate = someUsersSelected && !allUsersSelected }} onChange={toggleSelectAllUsers} title="Selecionar todos os usuários da lista" /></th><th>USUÁRIO</th><th>PERMISSÃO</th><th>PÁGINAS LIBERADAS</th><th>SETOR QUALIDADE</th><th>CENTROS DE CUSTO</th><th>STATUS</th><th>ASSINATURA & PIN</th><th>ÚLTIMO ACESSO</th><th><span className="sr-only">Ações</span></th></tr></thead><tbody>
                  {loading ? <tr><td colSpan={10} className="table-message">Carregando usuários...</td></tr> : filteredUsers.length === 0 ? <tr><td colSpan={10} className="table-message">{users.length ? 'Nenhum resultado para esta busca.' : 'Ainda não há usuários cadastrados.'}</td></tr> : filteredUsers.map((member) => (
                    <tr key={member.id}>
                      <td style={{ textAlign: 'center' }}>
                        <input
                          type="checkbox"
                          checked={selectedUserIds.includes(member.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedUserIds((prev) => [...prev, member.id])
                            } else {
                              setSelectedUserIds((prev) => prev.filter((id) => id !== member.id))
                            }
                          }}
                          aria-label={`Selecionar ${member.displayName}`}
                        />
                      </td>
                      <td><div className="user-cell"><span className={`user-avatar ${member.role === 'admin' ? 'user-avatar-admin' : ''}`}>{member.displayName.slice(0, 1).toUpperCase()}</span><span className="user-identity"><strong>{member.displayName}{member.id === user.id && <span className="you-tag">VOCÊ</span>}</strong><small>{member.email}</small></span></div></td>
                      <td>
                        {member.id === user.id ? (
                          <span className={`role-label ${member.role === 'admin' ? 'role-admin' : ''}`}>
                            {member.role === 'admin' ? 'Administrador' : 'Equipe da Qualidade'}
                          </span>
                        ) : (
                          <select
                            className={`role-select ${member.role === 'admin' ? 'role-select-admin' : ''}`}
                            value={member.role}
                            disabled={member.status === 'suspended'}
                            onChange={(event) => void changeRole(member, event.target.value as UserRole)}
                            title="Alterar permissão do usuário"
                            aria-label={`Permissão de ${member.displayName}`}
                          >
                            <option value="member">Equipe da Qualidade</option>
                            <option value="admin">Administrador</option>
                          </select>
                        )}
                      </td>
                      <td>{member.role === 'admin' ? <span className="role-label role-admin">Acesso total</span> : (
                        <details className="user-page-access" onToggle={(event) => {
                          const details = event.currentTarget
                          if (details.open) {
                            window.requestAnimationFrame(() => positionUserPageAccessMenu(details))
                          }
                        }}>
                          <summary>{member.pageAccess.length} de {availablePages.length} página(s)</summary>
                          <div onClick={(e) => e.stopPropagation()}>
                            <div className="user-page-access-header">
                              <label className="user-page-access-select-all">
                                <input
                                  type="checkbox"
                                  checked={availablePages.length > 0 && availablePages.every((p) => member.pageAccess.includes(p.key))}
                                  ref={(el) => {
                                    if (el) {
                                      const count = availablePages.filter((p) => member.pageAccess.includes(p.key)).length
                                      el.indeterminate = count > 0 && count < availablePages.length
                                    }
                                  }}
                                  disabled={member.status === 'suspended'}
                                  onChange={(e) => void changeAllPageAccess(member, e.target.checked)}
                                />
                                <span>Marcar todas</span>
                              </label>
                              <div className="user-page-access-actions">
                                <button
                                  type="button"
                                  className="user-page-access-btn"
                                  disabled={member.status === 'suspended'}
                                  onClick={() => void changeAllPageAccess(member, true)}
                                >
                                  Todas
                                </button>
                                <span>·</span>
                                <button
                                  type="button"
                                  className="user-page-access-btn"
                                  disabled={member.status === 'suspended'}
                                  onClick={() => void changeAllPageAccess(member, false)}
                                >
                                  Nenhuma
                                </button>
                              </div>
                            </div>
                            <div className="user-page-access-divider" />
                            <div className="user-page-access-list">
                              {availablePages.map(({ key, label }) => (
                                <label key={key}>
                                  <input
                                    type="checkbox"
                                    checked={member.pageAccess.includes(key)}
                                    disabled={member.status === 'suspended'}
                                    onChange={(event) => void changePageAccess(member, key, event.target.checked)}
                                  />
                                  <span>{label}</span>
                                </label>
                              ))}
                            </div>
                          </div>
                        </details>
                      )}</td>
                      <td>
                        {member.role === 'admin' ? (
                          <span className="role-label role-admin">Gestor Geral</span>
                        ) : (
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', cursor: member.status === 'suspended' ? 'not-allowed' : 'pointer' }} title="Permite cadastrar e editar documentos da qualidade">
                            <input
                              type="checkbox"
                              checked={member.isQualityTeam}
                              disabled={member.status === 'suspended'}
                              onChange={(e) => void toggleQualityTeam(member, e.target.checked)}
                            />
                            <span style={{ fontWeight: member.isQualityTeam ? 700 : 400, color: member.isQualityTeam ? '#0284c7' : 'inherit' }}>
                              {member.isQualityTeam ? 'Sim (Gestor)' : 'Não (Leitor)'}
                            </span>
                          </label>
                        )}
                      </td>
                      <td>
                        {member.role === 'admin' || member.isQualityTeam ? (
                          <span className="role-label" style={{ background: '#f0fdf4', color: '#166534', border: '1px solid #bbf7d0' }}>
                            Todos os Centros
                          </span>
                        ) : (
                          <details className="user-page-access" onToggle={(event) => {
                            const details = event.currentTarget
                            if (details.open) {
                              window.requestAnimationFrame(() => positionUserPageAccessMenu(details))
                            }
                          }}>
                            <summary>{(member.costCenterIds || []).length} de {costCenters.length} centro(s)</summary>
                            <div onClick={(e) => e.stopPropagation()}>
                              <div className="user-page-access-header">
                                <label className="user-page-access-select-all">
                                  <input
                                    type="checkbox"
                                    checked={costCenters.length > 0 && costCenters.every((cc) => (member.costCenterIds || []).includes(cc.id))}
                                    ref={(el) => {
                                      if (el) {
                                        const count = (member.costCenterIds || []).length
                                        el.indeterminate = count > 0 && count < costCenters.length
                                      }
                                    }}
                                    disabled={member.status === 'suspended'}
                                    onChange={(e) => void changeAllCostCenters(member, e.target.checked)}
                                  />
                                  <span>Marcar todos</span>
                                </label>
                                <div className="user-page-access-actions">
                                  <button
                                    type="button"
                                    className="user-page-access-btn"
                                    disabled={member.status === 'suspended'}
                                    onClick={() => void changeAllCostCenters(member, true)}
                                  >
                                    Todos
                                  </button>
                                  <span>·</span>
                                  <button
                                    type="button"
                                    className="user-page-access-btn"
                                    disabled={member.status === 'suspended'}
                                    onClick={() => void changeAllCostCenters(member, false)}
                                  >
                                    Nenhum
                                  </button>
                                </div>
                              </div>
                              <div className="user-page-access-divider" />
                              <div className="user-page-access-list">
                                {costCenters.map((cc) => (
                                  <label key={cc.id}>
                                    <input
                                      type="checkbox"
                                      checked={(member.costCenterIds || []).includes(cc.id)}
                                      disabled={member.status === 'suspended'}
                                      onChange={(event) => void changeCostCenters(member, cc.id, event.target.checked)}
                                    />
                                    <span>{cc.name}</span>
                                  </label>
                                ))}
                              </div>
                            </div>
                          </details>
                        )}
                      </td>
                      <td><span className={`status-pill status-${member.status}`}><i />{member.status === 'active' ? 'Ativo' : member.status === 'invited' ? 'Convite enviado' : 'Suspenso'}</span></td>
                      <td>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          {member.hasPin || member.hasSignature ? (
                            <>
                              <span
                                className={`status-pill ${member.isPinLocked ? 'status-suspended' : 'status-active'}`}
                                title={member.isPinLocked ? 'PIN bloqueado temporariamente por excesso de tentativas incorretas' : 'Assinatura e PIN configurados'}
                                style={{ fontSize: '11px', padding: '2px 8px' }}
                              >
                                {member.isPinLocked ? <Lock size={12} /> : <KeyRound size={12} />}
                                {member.isPinLocked ? 'PIN Bloqueado' : 'Cadastrado'}
                              </span>
                              <button
                                type="button"
                                className="filter-clear-button"
                                style={{ fontSize: '11px', padding: '3px 8px', height: 'auto', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                                onClick={() => void resetSignaturePin(member)}
                                title="Resetar PIN de segurança e descartar assinatura atual deste usuário"
                              >
                                <RotateCcw size={12} /> Resetar
                              </button>
                            </>
                          ) : (
                            <span className="status-pill status-pending" style={{ fontSize: '11px', padding: '2px 8px' }}>
                              Não configurado
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="last-seen">{member.role === 'admin' ? 'Conta principal' : formatDate(member.lastLoginAt)}</td>
                      <td className="action-cell">
                        {member.id !== user.id && (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <button
                              className="row-action"
                              type="button"
                              onClick={() => void changeStatus(member)}
                              title={member.status === 'suspended' ? 'Reativar acesso' : 'Suspender acesso'}
                              aria-label={member.status === 'suspended' ? `Reativar ${member.email}` : `Suspender ${member.email}`}
                            >
                              <span className="sr-only">{member.status === 'suspended' ? 'Reativar' : 'Suspender'}</span>
                              {member.status === 'suspended' ? <Check size={16} /> : <Ban size={16} />}
                            </button>
                            <button
                              className="row-action"
                              type="button"
                              onClick={() => void deleteUser(member)}
                              title={`Excluir ${member.displayName}`}
                              aria-label={`Excluir ${member.email}`}
                              style={{ color: '#ef4444' }}
                            >
                              <span className="sr-only">Excluir</span>
                              <Trash2 size={16} />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody></table></div>
                <div className="table-footer"><span><ShieldCheck size={14} /> A autenticação da equipe exige Google Workspace e convite ativo.</span><button className="refresh-button" type="button" onClick={() => void loadUsers()}>Atualizar lista <ArrowUpRight size={14} /></button></div>
              </section>

              {auditLogs.length > 0 && (
                <section className="directory-section audit-log-section" aria-labelledby="audit-log-heading">
                  <div className="directory-heading">
                    <div>
                      <h2 id="audit-log-heading"><History size={16} /> Trilha de auditoria recente</h2>
                      <p>Registro automático de alterações de permissões e configurações globais.</p>
                    </div>
                  </div>
                  <div className="audit-log-list">
                    {auditLogs.slice(0, 15).map((log) => (
                      <div className="audit-log-item" key={log.id}>
                        <div className="audit-log-main">
                          <strong>{log.summary}</strong>
                          <small>Por {log.actorName || 'Sistema'} · {log.resourceType}</small>
                        </div>
                        <time className="audit-log-time">{formatDateTime(log.createdAt)}</time>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <footer className="workspace-footer">
                <span>
                  AC Engenharia · QualiTech ·{' '}
                  <button
                    type="button"
                    className="footer-version-btn"
                    onClick={() => setShowVersionModal(true)}
                    title="Ver histórico de versões e notas de lançamento"
                  >
                    {APP_CURRENT_VERSION}
                  </button>
                  <button
                    type="button"
                    className="version-badge-button"
                    style={{ marginLeft: 6 }}
                    onClick={() => setShowPrivacyModal(true)}
                    title="Política de Privacidade & Proteção de Dados (LGPD)"
                  >
                    Privacidade LGPD
                  </button>
                </span>
                <span>Controle de administradores <i /> Domínio verificado</span>
              </footer>
            </>
          ) : (
            <NotFoundPage onGoHome={() => openPage('home')} />
          )}
          </Suspense>
        </div>

        {/* Barra de navegação inferior fixa para telas mobile */}
        <nav className="mobile-bottom-nav" aria-label="Navegação rápida">
          <button
            type="button"
            className={`mobile-bottom-nav-item ${page === 'home' ? 'is-active' : ''}`}
            onClick={() => navigateToPage('home')}
          >
            <LayoutDashboard size={19} />
            <span>Início</span>
          </button>
          {canAccessPage('quality-documents') && (
            <button
              type="button"
              className={`mobile-bottom-nav-item ${page === 'quality-documents' ? 'is-active' : ''}`}
              onClick={() => navigateToPage('quality-documents')}
            >
              <FileText size={19} />
              <span>Documentos</span>
            </button>
          )}
          {user.role === 'admin' && (
            <>
              <button
                type="button"
                className={`mobile-bottom-nav-item ${page === 'accesses' ? 'is-active' : ''}`}
                onClick={() => navigateToPage('accesses')}
              >
                <UsersRound size={19} />
                <span>Acessos</span>
              </button>
              <button
                type="button"
                className={`mobile-bottom-nav-item ${page === 'logs' ? 'is-active' : ''}`}
                onClick={() => navigateToPage('logs')}
              >
                <History size={19} />
                <span>Logs</span>
              </button>
            </>
          )}
          <button
            type="button"
            className={`mobile-bottom-nav-item ${mobileMenuOpen ? 'is-active' : ''}`}
            onClick={() => setMobileMenuOpen((open) => !open)}
            aria-label="Abrir menu de navegação completo"
          >
            <div className="mobile-bottom-nav-icon-wrap">
              <Menu size={19} />
            </div>
            <span>Menu</span>
          </button>
        </nav>
      </section>

      {showProfile && <Suspense fallback={null}><UserProfileModal onClose={() => setShowProfile(false)} onSaved={onUserUpdated} onSignOut={onSignOut} /></Suspense>}
      {showVersionModal && (
        <Suspense fallback={null}>
          <VersionHistoryModal onClose={() => setShowVersionModal(false)} />
        </Suspense>
      )}
      {showPrivacyModal && (
        <Suspense fallback={null}>
          <PrivacyPolicyModal onClose={() => setShowPrivacyModal(false)} />
        </Suspense>
      )}
    </main>
  )
}

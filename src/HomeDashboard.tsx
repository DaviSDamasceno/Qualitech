import { useState } from 'react'
import {
  Award,
  CheckCircle2,
  ClipboardCheck,
  Compass,
  FileCheck2,
  Layers,
  ShieldCheck,
  Sparkles,
  UserCheck,
  History,
  ArrowRight,
  Lock,
} from 'lucide-react'
import './HomeDashboard.css'

export type AdminPage = 'home' | 'quality-documents' | 'accesses' | 'logs'

interface SessionUser {
  id: number
  email: string
  displayName: string
  role: 'admin' | 'member'
}

interface HomeDashboardProps {
  user: SessionUser
  domain: string
  onOpenPage: (page: AdminPage) => void
  onOpenProfile: () => void
}

export default function HomeDashboard({
  user,
  domain,
  onOpenPage,
  onOpenProfile,
}: HomeDashboardProps) {
  const [timeContext] = useState(() => {
    const now = new Date()
    const currentHour = now.getHours()
    const greetingText = currentHour < 12 ? 'Bom dia' : currentHour < 18 ? 'Boa tarde' : 'Boa noite'
    const formatted = new Intl.DateTimeFormat('pt-BR', {
      timeZone: 'America/Maceio',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(now)
    const label = formatted.charAt(0).toUpperCase() + formatted.slice(1)
    return { greeting: greetingText, todayLabel: label }
  })

  return (
    <div className="home-dashboard-v2">
      {/* 1. HERO BANNER INTRODUTÓRIO */}
      <section className="home-hero-v2" aria-label="Boas-vindas ao QualiTech">
        <div className="home-hero-top">
          <div className="home-hero-greeting">
            <span className="home-hero-eyebrow">
              <Sparkles size={13} /> AC ENGENHARIA · PLATAFORMA DO SETOR DE QUALIDADE
            </span>
            <h1 className="home-hero-title">
              {timeContext.greeting}, {user.displayName.split(' ')[0]}!
            </h1>
            <p className="home-hero-subtitle">
              <span>{timeContext.todayLabel}</span>
              <span>·</span>
              <span>Bem-vindo ao ambiente base da plataforma <strong>QualiTech</strong>.</span>
            </p>
          </div>
          <span className="home-hero-badge">
            <i /> AMBIENTE PRONTO
          </span>
        </div>

        <div className="home-quick-actions-bar">
          <div className="home-quick-actions-buttons">
            <button
              type="button"
              className="home-quick-btn home-quick-btn-primary"
              onClick={() => onOpenPage('quality-documents')}
            >
              <FileCheck2 size={14} /> Repositório de Documentos
            </button>
            <button
              type="button"
              className="home-quick-btn"
              onClick={onOpenProfile}
            >
              <ShieldCheck size={14} /> Configurar Perfil & Assinatura Digital
            </button>
            {user.role === 'admin' && (
              <>
                <button
                  type="button"
                  className="home-quick-btn"
                  onClick={() => onOpenPage('accesses')}
                >
                  <UserCheck size={14} /> Gerenciar Acessos & Equipe
                </button>
                <button
                  type="button"
                  className="home-quick-btn"
                  onClick={() => onOpenPage('logs')}
                >
                  <History size={14} /> Trilha de Auditoria
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* 2. APRESENTAÇÃO DA PLATAFORMA & PILARES DO SETOR DE QUALIDADE */}
      <section className="qualitech-intro-card" aria-labelledby="qualitech-intro-heading">
        <div className="qualitech-intro-header">
          <div className="qualitech-intro-badge">
            <Award size={20} />
          </div>
          <div>
            <span className="eyebrow">FUNDAÇÃO & ARQUITETURA BASE</span>
            <h2 id="qualitech-intro-heading">QualiTech · Gestão da Qualidade e Conformidade Técnica</h2>
            <p>
              Esta é a estrutura inicial independente do <strong>QualiTech</strong>, projetada com autenticação corporativa
              Google Workspace (<strong>@{domain}</strong>), controle de permissões, assinaturas digitais protegidas por PIN e banco
              de dados PostgreSQL dedicado. A partir desta base, os módulos operacionais do setor de Qualidade serão construídos.
            </p>
          </div>
        </div>

        <div className="qualitech-pillars-grid">
          <article className="qualitech-pillar-item">
            <div className="qualitech-pillar-icon is-blue">
              <ClipboardCheck size={18} />
            </div>
            <div className="qualitech-pillar-copy">
              <strong>Inspeções & FVS / FVM</strong>
              <p>Verificação padronizada de serviços e materiais em campo com rastreabilidade por empreendimento e unidade.</p>
            </div>
          </article>

          <article className="qualitech-pillar-item">
            <div className="qualitech-pillar-icon is-teal">
              <FileCheck2 size={18} />
            </div>
            <div className="qualitech-pillar-copy">
              <strong>Não Conformidades & Planos de Ação</strong>
              <p>Registro, tratamento de ocorrências, análise de causa raiz e acompanhamento de ações corretivas e preventivas.</p>
            </div>
          </article>

          <article className="qualitech-pillar-item">
            <div className="qualitech-pillar-icon is-indigo">
              <Award size={18} />
            </div>
            <div className="qualitech-pillar-copy">
              <strong>Auditorias & Conformidade (PBQP-H / ISO)</strong>
              <p>Gestão de auditorias internas e externas, controle normativo, documentos da qualidade e melhoria contínua.</p>
            </div>
          </article>

          <article className="qualitech-pillar-item">
            <div className="qualitech-pillar-icon is-emerald">
              <Compass size={18} />
            </div>
            <div className="qualitech-pillar-copy">
              <strong>Indicadores & Qualidade de Obras</strong>
              <p>Monitoramento de índices de conformidade, desempenho técnico por obra e painéis gerenciais em tempo real.</p>
            </div>
          </article>
        </div>
      </section>

      {/* 3. STATUS DA BASE TÉCNICA E ACESSOS RÁPIDOS */}
      <section className="qualitech-foundation-grid" aria-label="Recursos ativos na fundação">
        <div className="qualitech-status-panel">
          <div className="home-panel-header">
            <div className="home-panel-title-wrap">
              <div className="home-panel-title-icon">
                <Layers size={16} />
              </div>
              <div>
                <h3>Recursos Base Já Configurados</h3>
                <small>PRONTOS PARA USO IMEDIATO</small>
              </div>
            </div>
          </div>

          <ul className="qualitech-checklist">
            <li>
              <CheckCircle2 size={16} className="qualitech-check-icon" />
              <div>
                <strong>Autenticação Corporativa & Admin</strong>
                <span>Login via Google Workspace (@{domain}) para colaboradores convidados e credenciais locais para administração.</span>
              </div>
            </li>
            <li>
              <CheckCircle2 size={16} className="qualitech-check-icon" />
              <div>
                <strong>Assinatura Digital com PIN e Criptografia AES-256-GCM</strong>
                <span>Coleta de assinatura em tela no perfil do usuário, protegida por PIN numérico para uso futuro em fichas e laudos.</span>
              </div>
            </li>
            <li>
              <CheckCircle2 size={16} className="qualitech-check-icon" />
              <div>
                <strong>Sincronização em Tempo Real (SSE + PostgreSQL)</strong>
                <span>Canal de eventos ao vivo conectado ao banco PostgreSQL para atualização instantânea entre sessões.</span>
              </div>
            </li>
            <li>
              <CheckCircle2 size={16} className="qualitech-check-icon" />
              <div>
                <strong>Governança, Timeout de Sessão & Auditoria</strong>
                <span>Expiração automática configurável por inatividade e log imutável de ações administrativas.</span>
              </div>
            </li>
          </ul>
        </div>

        <div className="qualitech-account-panel">
          <div className="home-panel-header">
            <div className="home-panel-title-wrap">
              <div className="home-panel-title-icon" style={{ background: '#dcfce7', color: '#15803d' }}>
                <Lock size={16} />
              </div>
              <div>
                <h3>Sua Sessão Atual</h3>
                <small>IDENTIDADE VERIFICADA</small>
              </div>
            </div>
          </div>

          <div className="qualitech-session-summary">
            <div className="qualitech-session-row">
              <span>Usuário conectado</span>
              <strong>{user.displayName}</strong>
            </div>
            <div className="qualitech-session-row">
              <span>E-mail</span>
              <strong>{user.email}</strong>
            </div>
            <div className="qualitech-session-row">
              <span>Nível de permissão</span>
              <span className="qualitech-role-pill">
                {user.role === 'admin' ? 'Administrador Geral' : 'Equipe da Qualidade'}
              </span>
            </div>
            <div className="qualitech-session-row">
              <span>Domínio corporativo</span>
              <strong>@{domain}</strong>
            </div>
          </div>

          <div className="qualitech-account-actions">
            <button type="button" className="secondary-button" onClick={onOpenProfile}>
              Editar perfil e assinatura <ArrowRight size={14} />
            </button>
            {user.role === 'admin' && (
              <button type="button" className="primary-button" onClick={() => onOpenPage('accesses')}>
                Gerenciar acessos da equipe <ArrowRight size={14} />
              </button>
            )}
          </div>
        </div>
      </section>

      <footer className="workspace-footer">
        <span>QualiTech · Plataforma do Setor de Qualidade · AC Engenharia</span>
        <span>
          Ambiente Protegido <i /> Acesso corporativo verificado
        </span>
      </footer>
    </div>
  )
}

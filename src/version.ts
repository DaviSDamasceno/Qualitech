export interface VersionRelease {
  version: string
  date: string
  title: string
  tagline: string
  changes: {
    category: 'Segurança' | 'Funcionalidade' | 'Design & UX' | 'Infraestrutura & VPS'
    items: string[]
  }[]
}

export const APP_CURRENT_VERSION = 'v1.0.0'

export const APP_VERSION_HISTORY: VersionRelease[] = [
  {
    version: 'v1.0.0',
    date: '17/11/2026',
    title: 'Fundação da Plataforma QualiTech · Gestão da Qualidade',
    tagline: 'Lançamento da estrutura base independente para o setor de Qualidade da AC Engenharia, com autenticação corporativa Google Workspace, controle de acessos, assinaturas digitais com PIN e trilha de auditoria.',
    changes: [
      {
        category: 'Funcionalidade',
        items: [
          'Autenticação híbrida corporativa via Google Workspace e acesso administrativo com bloqueio contra força bruta.',
          'Gestão completa de usuários, convites corporativos, níveis de permissão e suspensão imediata de sessões.',
          'Perfil de usuário com assinatura digital em tela protegida por PIN numérico e criptografia AES-256-GCM.',
          'Sincronização de eventos em tempo real via Server-Sent Events (SSE) e PostgreSQL LISTEN/NOTIFY.',
        ],
      },
      {
        category: 'Segurança',
        items: [
          'Sessões persistentes no PostgreSQL com tempo limite de inatividade configurável pela administração.',
          'Trilha de auditoria centralizada (system_audit_logs) para rastreamento de todas as ações administrativas.',
          'Proteção CSRF nativa, cabeçalhos HTTP seguros via Helmet e Rate Limiting por usuário e IP.',
        ],
      },
      {
        category: 'Design & UX',
        items: [
          'Tela de login corporativa alinhada à identidade visual da AC Engenharia.',
          'Painel introdutório do Setor de Qualidade preparado para evolução modular.',
          'Experiência responsiva para desktop, tablets e smartphones.',
        ],
      },
    ],
  },
]

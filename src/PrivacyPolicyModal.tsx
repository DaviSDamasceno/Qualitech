import { FileText, Lock, ShieldCheck, UserCheck, X } from 'lucide-react'
import './PrivacyPolicyModal.css'

export interface PrivacyPolicyModalProps {
  onClose: () => void
}

export default function PrivacyPolicyModal({ onClose }: PrivacyPolicyModalProps) {
  return (
    <div
      className="privacy-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="privacy-modal-card">
        <header className="privacy-modal-header">
          <div className="privacy-header-brand">
            <span className="privacy-shield-icon">
              <ShieldCheck size={22} />
            </span>
            <div>
              <span className="eyebrow">CONFORMIDADE LGPD · LEI 13.709/2018</span>
              <h2 id="privacy-modal-title">Política de Privacidade & Proteção de Dados</h2>
            </div>
          </div>
          <button type="button" className="icon-button privacy-close-btn" onClick={onClose} aria-label="Fechar política de privacidade">
            <X size={18} />
          </button>
        </header>

        <div className="privacy-modal-body">
          <section className="privacy-section">
            <div className="privacy-badge-pill">
              <Lock size={13} />
              <span>Ambiente Seguro Corporativo · AC Engenharia & QualiTech</span>
            </div>
            <p>
              A <strong>AC Engenharia</strong> compromete-se com a privacidade, confidencialidade e segurança
              dos dados pessoais tratados na plataforma do setor de qualidade <strong>QualiTech</strong>, em estrita conformidade com a
              <strong> Lei Geral de Proteção de Dados Pessoais (LGPD - Lei nº 13.709/2018)</strong> e o Marco Civil da Internet.
            </p>
          </section>

          <section className="privacy-section">
            <h3>1. Controlador dos Dados</h3>
            <p>
              O controlador dos dados pessoais tratados nesta plataforma é a <strong>AC Engenharia</strong>, responsável pelas
              decisões referentes ao tratamento de dados no âmbito das operações de engenharia, gestão da qualidade, inspeções e conformidade técnica.
            </p>
          </section>

          <section className="privacy-section">
            <h3>2. Dados Coletados e Finalidades do Tratamento</h3>
            <div className="privacy-grid">
              <article className="privacy-item-card">
                <h4><UserCheck size={16} /> Equipe da Qualidade e Colaboradores</h4>
                <ul>
                  <li><strong>Dados cadastrais:</strong> Nome, e-mail corporativo e cargo funcional.</li>
                  <li><strong>Finalidade:</strong> Autenticação corporativa, atribuição de responsabilidades e rastreabilidade de auditorias.</li>
                  <li><strong>Assinaturas digitais:</strong> Validação de fichas de verificação, checklists e laudos técnicos da qualidade.</li>
                </ul>
              </article>

              <article className="privacy-item-card">
                <h4><FileText size={16} /> Registros Técnicos e Conformidade</h4>
                <ul>
                  <li><strong>Inspeções e Auditorias:</strong> Histórico técnico de verificações de serviços, materiais e processos.</li>
                  <li><strong>Finalidade:</strong> Garantia do padrão construtivo, conformidade normativa (PBQP-H / ISO 9001) e melhoria contínua.</li>
                </ul>
              </article>
            </div>
          </section>

          <section className="privacy-section">
            <h3>3. Medidas de Segurança da Informação</h3>
            <ul>
              <li><strong>Criptografia em Repouso (AES-256-GCM):</strong> Dados sensíveis e assinaturas digitais são gravados com chave criptográfica robusta no banco de dados.</li>
              <li><strong>Comunicação Criptografada (HTTPS/TLS):</strong> Todo o tráfego de dados entre o navegador e o servidor é protegido com criptografia de ponta a ponta.</li>
              <li><strong>Autenticação Segura & Sessões:</strong> Acesso autenticado via Google Workspace corporativo ou credenciais administrativas com proteção contra força bruta e tempo de expiração automática.</li>
              <li><strong>Trilha de Auditoria (Logs):</strong> Modificações de acesso e eventos administrativos são registrados com identificação do responsável e data/hora.</li>
            </ul>
          </section>

          <section className="privacy-section">
            <h3>4. Compartilhamento e Direitos do Titular</h3>
            <p>
              A AC Engenharia <strong>não comercializa nem compartilha</strong> dados pessoais com terceiros para fins de marketing.
              Os titulares podem exercer seus direitos previstos no Art. 18 da LGPD junto à equipe de Administração e Segurança da Informação da <strong>AC Engenharia</strong>.
            </p>
          </section>
        </div>

        <footer className="privacy-modal-footer">
          <span className="privacy-footer-note">Última atualização: Novembro de 2026 · Versão 1.0</span>
          <button type="button" className="primary-button" onClick={onClose}>
            Entendido e concordo
          </button>
        </footer>
      </div>
    </div>
  )
}

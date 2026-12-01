-- Migration 002: Repositório de Documentos da Qualidade, Centros de Custo e Controle de Versão

-- 1. Permissão especial para equipe da qualidade no cadastro de usuários
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_quality_team BOOLEAN NOT NULL DEFAULT FALSE;

-- 2. Tabela de Centros de Custo (Perfis de Acesso a Documentos)
CREATE TABLE IF NOT EXISTS cost_centers (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(50) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Centros de Custo iniciais padrão
INSERT INTO cost_centers (code, name, description)
VALUES 
  ('SUPRIMENTOS', 'Suprimentos / Compras', 'Documentos, procedimentos e qualificações de fornecedores e compras'),
  ('OBRA_1', 'Obra 1 - Edifício Alvorada', 'Documentações de qualidade, FVS e procedimentos da Obra 1'),
  ('OBRA_2', 'Obra 2 - Residencial Horizonte', 'Documentações de qualidade, FVS e procedimentos da Obra 2'),
  ('ENGENHARIA', 'Engenharia & Projetos', 'Diretrizes técnicas, procedimentos de projeto e planejamento'),
  ('QUALIDADE', 'Setor de Qualidade (SGQ)', 'Manuais de qualidade, auditorias, políticas e normas PBQP-H / ISO 9001'),
  ('RH_ADMIN', 'Administrativo & RH', 'Procedimentos administrativos, integração e capacitação'),
  ('SEGURANCA', 'Segurança do Trabalho (SST)', 'Procedimentos de saúde, ordens de serviço e segurança do trabalho')
ON CONFLICT (code) DO NOTHING;

-- 3. Associação de Usuários aos Centros de Custo
CREATE TABLE IF NOT EXISTS user_cost_centers (
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cost_center_id BIGINT NOT NULL REFERENCES cost_centers(id) ON DELETE CASCADE,
  granted_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, cost_center_id)
);

CREATE INDEX IF NOT EXISTS user_cost_centers_user_idx ON user_cost_centers (user_id);
CREATE INDEX IF NOT EXISTS user_cost_centers_cc_idx ON user_cost_centers (cost_center_id);

-- 4. Tipos de Documentos da Qualidade
CREATE TABLE IF NOT EXISTS quality_document_types (
  id SERIAL PRIMARY KEY,
  code VARCHAR(30) UNIQUE NOT NULL,
  name VARCHAR(100) NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  active BOOLEAN NOT NULL DEFAULT TRUE
);

INSERT INTO quality_document_types (code, name, description)
VALUES
  ('POP', 'Procedimento Operacional Padrão (POP)', 'Instruções para realização de tarefas e rotinas críticas'),
  ('IT', 'Instrução de Trabalho (IT)', 'Orientações detalhadas para execução técnica no canteiro'),
  ('MQ', 'Manual da Qualidade (MQ)', 'Diretrizes mestras do SGQ da AC Engenharia'),
  ('POL', 'Política da Qualidade', 'Políticas e diretrizes corporativas'),
  ('FOR', 'Formulário Controlado (FOR)', 'Modelos padronizados de registros e fichas de inspeção'),
  ('ET', 'Especificação Técnica (ET)', 'Requisitos técnicos de materiais, insumos e equipamentos'),
  ('DOC', 'Documento Geral / Norma', 'Outras documentações normativas e de conformidade')
ON CONFLICT (code) DO NOTHING;

-- 5. Tabela Mestra de Documentos da Qualidade
CREATE TABLE IF NOT EXISTS quality_documents (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(60) NOT NULL DEFAULT '',
  title VARCHAR(255) NOT NULL,
  document_type VARCHAR(60) NOT NULL,
  current_revision VARCHAR(30) NOT NULL DEFAULT '00',
  revision_date DATE NOT NULL,
  next_review_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'obsolete', 'draft', 'archived')),
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS quality_docs_type_idx ON quality_documents (document_type);
CREATE INDEX IF NOT EXISTS quality_docs_status_idx ON quality_documents (status);

-- 6. Associação de Documentos aos Centros de Custo (Perfis com acesso)
CREATE TABLE IF NOT EXISTS quality_document_cost_centers (
  document_id BIGINT NOT NULL REFERENCES quality_documents(id) ON DELETE CASCADE,
  cost_center_id BIGINT NOT NULL REFERENCES cost_centers(id) ON DELETE CASCADE,
  PRIMARY KEY (document_id, cost_center_id)
);

CREATE INDEX IF NOT EXISTS qd_cc_doc_idx ON quality_document_cost_centers (document_id);
CREATE INDEX IF NOT EXISTS qd_cc_cc_idx ON quality_document_cost_centers (cost_center_id);

-- 7. Histórico e Controle de Versões de Documentos (Versioning)
CREATE TABLE IF NOT EXISTS quality_document_versions (
  id BIGSERIAL PRIMARY KEY,
  document_id BIGINT NOT NULL REFERENCES quality_documents(id) ON DELETE CASCADE,
  revision VARCHAR(30) NOT NULL,
  revision_date DATE NOT NULL,
  file_path VARCHAR(500) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  file_hash_sha256 VARCHAR(64) NOT NULL,
  change_summary TEXT NOT NULL DEFAULT '',
  is_current BOOLEAN NOT NULL DEFAULT TRUE,
  created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS qd_versions_doc_idx ON quality_document_versions (document_id, revision);

-- 8. Trilha de Auditoria de Leitura / Visualização de Documentos
CREATE TABLE IF NOT EXISTS quality_document_views (
  id BIGSERIAL PRIMARY KEY,
  document_id BIGINT NOT NULL REFERENCES quality_documents(id) ON DELETE CASCADE,
  version_id BIGINT REFERENCES quality_document_versions(id) ON DELETE CASCADE,
  user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  user_name VARCHAR(150) NOT NULL DEFAULT '',
  user_email VARCHAR(254) NOT NULL DEFAULT '',
  ip_address VARCHAR(45) NOT NULL DEFAULT '',
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS qd_views_doc_idx ON quality_document_views (document_id, viewed_at DESC);
CREATE INDEX IF NOT EXISTS qd_views_user_idx ON quality_document_views (user_id, viewed_at DESC);

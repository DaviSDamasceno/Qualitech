# QualiTech — Plataforma do Setor de Qualidade

Aplicação web corporativa da **AC Engenharia** dedicada ao **Setor de Qualidade**, construída com a mesma arquitetura base, banco de dados PostgreSQL, autenticação híbrida (Google Workspace + Administrador local) e padrões de segurança do ATech, porém **100% independente**.

---

## Stack Tecnológica

- **Frontend:** React 19 + TypeScript + Vite 8 + Lucide Icons
- **Backend:** Node.js + Express 5 + TypeScript (`tsx` em desenvolvimento)
- **Banco de Dados:** PostgreSQL 17 (`pg` + `connect-pg-simple` para sessões persistentes)
- **Autenticação & Segurança:**
  - Google OAuth 2.0 (`@react-oauth/google` e `google-auth-library`) restrito ao domínio corporativo (`CORPORATE_DOMAIN`) e a usuários convidados/ativos.
  - Login administrativo local com `bcryptjs` e bloqueio progressivo contra força bruta.
  - Assinatura digital em tela protegida por PIN numérico e criptografia em repouso **AES-256-GCM** (`PII_ENCRYPTION_KEY`).
  - Expiração automática de sessão por inatividade configurável pela administração.
  - Trilha de auditoria (`system_audit_logs`) e sincronização em tempo real via **SSE + PostgreSQL `LISTEN/NOTIFY`**.

---

## Como Iniciar em Novo Diretório (após mover a pasta `QualiTech`)

1. **Instale as dependências:**
   ```bash
   npm install
   ```

2. **Configure o arquivo `.env`:**
   O arquivo `.env` já vem pré-configurado. Se desejar alterar a senha do banco, defina em `DATABASE_URL` e `POSTGRES_PASSWORD`.

3. **Gere a chave de criptografia para assinaturas digitais (AES-256):**
   ```bash
   npm run security:setup-pii-key
   ```

4. **Prepare o banco de dados (automático):**
   Você pode rodar o assistente automatizado:
   ```bash
   npm run db:setup
   ```
   *(Ou execute com duplo-clique em `configurar-banco.bat` na raiz do projeto).*

   **Ou manualmente:**
   - Inicie o serviço do PostgreSQL 18 no Windows (`services.msc` ou `net start postgresql-x64-18`).
   - Crie o usuário `qualitech` e a base `qualitech` (com a senha configurada no `.env`).
   - Execute as migrações e seed:
     ```bash
     npm run db:migrate
     npm run db:seed
     ```

5. **Inicie o ambiente de desenvolvimento (API + Web):**
   ```bash
   npm run dev
   ```
   - **Frontend (Vite):** `http://localhost:5173`
   - **API (Express):** `http://127.0.0.1:4000`

---

## Scripts Disponíveis

| Script | Descrição |
| --- | --- |
| `npm run dev` | Inicia simultaneamente o backend (`tsx watch`) e o frontend (`vite`) |
| `npm run dev:api` | Inicia apenas o servidor backend na porta configurada (`PORT=4000`) |
| `npm run dev:web` | Inicia apenas o servidor Vite na porta `5173` |
| `npm run build` | Compila o frontend (`dist/`) e o backend (`dist-server/`) |
| `npm run db:setup` | Executa o assistente para criar o usuário, banco, migrações e seed no PostgreSQL |
| `npm run db:migrate` | Aplica as migrações SQL pendentes no banco PostgreSQL |
| `npm run db:seed` | Cria a conta administradora inicial |
| `npm run db:reset-admin-password` | Redefine a senha do administrador ativo |
| `npm run security:setup-pii-key` | Gera e adiciona `PII_ENCRYPTION_KEY` ao `.env` |
| `npm run lint` | Executa análise estática com `oxlint` |

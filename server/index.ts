import express from 'express'
import session from 'express-session'
import connectPgSimple from 'connect-pg-simple'
import helmet from 'helmet'
import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import { env } from './config.js'
import { pool } from './db.js'
import authRoutes from './routes/auth.js'
import userRoutes from './routes/users.js'
import profileRoutes from './routes/profile.js'
import syncRoutes from './routes/sync.js'
import settingsRoutes from './routes/settings.js'
import qualityDocumentsRoutes from './routes/quality-documents.js'
import { initPostgresSyncListener } from './services/sync-events.js'

const app = express()
const PgSession = connectPgSimple(session)

process.on('uncaughtException', (err) => {
  console.error('[Process] Uncaught exception capturada:', err)
})

process.on('unhandledRejection', (reason) => {
  console.error('[Process] Unhandled rejection capturada:', reason)
})

const sessionStore = new PgSession({
  pool,
  tableName: 'user_sessions',
  createTableIfMissing: true,
  pruneSessionInterval: 60 * 15,
})

sessionStore.on('error', (err) => {
  console.error('[Session Store] Erro na sessão PostgreSQL:', err instanceof Error ? err.message : err)
})

app.set('trust proxy', 1)
app.disable('x-powered-by')

if (process.env.NODE_ENV === 'production') {
  app.use((req, res, next) => {
    if (!req.secure && req.headers['x-forwarded-proto'] !== 'https') {
      res.redirect(301, `https://${req.headers.host ?? 'localhost'}${req.url}`)
      return
    }
    next()
  })
}

app.use(helmet({ crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' } }))
app.use(express.json({ limit: '8mb' }))
app.use(
  session({
    name: 'qualitech.sid',
    store: sessionStore,
    secret: env.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 8 * 60 * 60 * 1000,
    },
  }),
)

const resolveClientIp = (req: express.Request) =>
  ipKeyGenerator(req.ip || req.socket.remoteAddress || '127.0.0.1')

const resolveClientKey = (req: express.Request) => {
  const user = req.session?.user
  if (user?.id) {
    return `user_${user.id}`
  }
  return resolveClientIp(req)
}

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: resolveClientIp,
  message: { error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' },
})

const pinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: resolveClientIp,
  message: { error: 'Muitas tentativas de validação de PIN. Aguarde alguns minutos e tente novamente.' },
})

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10000,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  keyGenerator: resolveClientKey,
  skip: (req) => {
    return req.path === '/sync/events' || req.path === '/health' || req.path.includes('/view')
  },
  message: { error: 'Limite de requisições excedido. Aguarde alguns instantes e tente novamente.' },
})

const mutatingMethods = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

app.use('/api', (req, res, next) => {
  if (!mutatingMethods.has(req.method.toUpperCase())) {
    next()
    return
  }
  const requestedWith = req.headers['x-requested-with']
  const secFetchSite = req.headers['sec-fetch-site']
  const originHeader = req.headers.origin ?? req.headers.referer
  const hostHeader = req.headers['x-forwarded-host'] ?? req.headers.host

  if (requestedWith === 'QualiTechClient' || requestedWith === 'ATechClient' || secFetchSite === 'same-origin') {
    if (typeof originHeader === 'string') {
      try {
        const originUrl = new URL(originHeader)
        const originHostname = originUrl.hostname.toLowerCase()
        const isLocal =
          originHostname === 'localhost' ||
          originHostname === '127.0.0.1' ||
          originHostname === '::1'

        if (isLocal) {
          next()
          return
        }

        if (typeof hostHeader === 'string') {
          const targetHost = String(hostHeader).split(',')[0].trim().toLowerCase()
          const targetHostname = targetHost.split(':')[0]
          if (originHostname === targetHostname || originUrl.host.toLowerCase() === targetHost) {
            next()
            return
          }
        }
      } catch {
        res.status(403).json({ error: 'Solicitação de origem não autorizada (proteção CSRF).' })
        return
      }
    } else {
      next()
      return
    }
  }

  if (typeof originHeader === 'string' && typeof hostHeader === 'string') {
    try {
      const originUrl = new URL(originHeader)
      const originHostname = originUrl.hostname.toLowerCase()
      const targetHost = String(hostHeader).split(',')[0].trim().toLowerCase()
      const targetHostname = targetHost.split(':')[0]

      const isLocal =
        (originHostname === 'localhost' || originHostname === '127.0.0.1' || originHostname === '::1') &&
        (targetHostname === 'localhost' || targetHostname === '127.0.0.1' || targetHostname === '::1')

      if (isLocal || originUrl.host.toLowerCase() === targetHost || originHostname === targetHostname) {
        next()
        return
      }
    } catch {
      // cai no 403
    }
  }

  res.status(403).json({ error: 'Solicitação de origem não autorizada (proteção CSRF).' })
})

app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1')
    res.json({ status: 'ok', database: 'connected' })
  } catch {
    res.status(503).json({ status: 'error', database: 'unavailable' })
  }
})

app.use('/api', apiLimiter)
app.use('/api/auth/admin/login', authLimiter)
app.use('/api/auth/google', authLimiter)
app.use('/api/profile/signature', pinLimiter)
app.use('/api/auth', authRoutes)
app.use('/api/users', userRoutes)
app.use('/api/profile', profileRoutes)
app.use('/api/sync', syncRoutes)
app.use('/api/settings', settingsRoutes)
app.use('/api/quality-documents', qualityDocumentsRoutes)

app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Endpoint da API não encontrado.' })
})

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('Erro na API QualiTech:', error)
  res.status(500).json({ error: 'Não foi possível concluir a solicitação.' })
})

async function ensureDatabaseSchema() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users (
        id BIGSERIAL PRIMARY KEY,
        email VARCHAR(254) NOT NULL,
        display_name VARCHAR(120) NOT NULL,
        display_name_customized BOOLEAN NOT NULL DEFAULT FALSE,
        job_title VARCHAR(120) NOT NULL DEFAULT '',
        role VARCHAR(16) NOT NULL CHECK (role IN ('admin', 'member')),
        status VARCHAR(16) NOT NULL CHECK (status IN ('invited', 'active', 'suspended')),
        password_hash TEXT,
        signature_data_ciphertext TEXT,
        signature_pin_hash TEXT,
        signature_pin_failed_attempts INTEGER NOT NULL DEFAULT 0,
        signature_pin_locked_until TIMESTAMPTZ,
        login_failed_attempts INTEGER NOT NULL DEFAULT 0,
        login_locked_until TIMESTAMPTZ,
        invited_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        last_login_at TIMESTAMPTZ,
        CONSTRAINT admin_must_be_active CHECK (role <> 'admin' OR status = 'active')
      );
      CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (lower(email));
      CREATE INDEX IF NOT EXISTS users_status_index ON users (status);
      CREATE TABLE IF NOT EXISTS user_page_access (
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        page_key VARCHAR(40) NOT NULL,
        granted_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
        granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, page_key)
      );
      CREATE INDEX IF NOT EXISTS user_page_access_page_index ON user_page_access (page_key, user_id);
      CREATE TABLE IF NOT EXISTS application_settings (
        setting_key VARCHAR(100) PRIMARY KEY,
        setting_value JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_by BIGINT REFERENCES users(id)
      );
      CREATE TABLE IF NOT EXISTS system_audit_logs (
        id BIGSERIAL PRIMARY KEY,
        actor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
        actor_name VARCHAR(160) NOT NULL DEFAULT '',
        action VARCHAR(80) NOT NULL,
        resource_type VARCHAR(60) NOT NULL,
        resource_id VARCHAR(120) NOT NULL DEFAULT '',
        summary TEXT NOT NULL DEFAULT '',
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS system_audit_logs_created_idx ON system_audit_logs (created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS system_audit_logs_resource_idx ON system_audit_logs (resource_type, resource_id);
      CREATE TABLE IF NOT EXISTS schema_migrations (
        name VARCHAR(255) PRIMARY KEY,
        checksum VARCHAR(64) NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      ALTER TABLE users ADD COLUMN IF NOT EXISTS is_quality_team BOOLEAN NOT NULL DEFAULT FALSE;
      CREATE TABLE IF NOT EXISTS cost_centers (
        id BIGSERIAL PRIMARY KEY,
        code VARCHAR(50) UNIQUE NOT NULL,
        name VARCHAR(120) NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS user_cost_centers (
        user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        cost_center_id BIGINT NOT NULL REFERENCES cost_centers(id) ON DELETE CASCADE,
        granted_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
        granted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, cost_center_id)
      );
      CREATE TABLE IF NOT EXISTS quality_document_types (
        id SERIAL PRIMARY KEY,
        code VARCHAR(30) UNIQUE NOT NULL,
        name VARCHAR(100) NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        active BOOLEAN NOT NULL DEFAULT TRUE
      );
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
      CREATE TABLE IF NOT EXISTS quality_document_cost_centers (
        document_id BIGINT NOT NULL REFERENCES quality_documents(id) ON DELETE CASCADE,
        cost_center_id BIGINT NOT NULL REFERENCES cost_centers(id) ON DELETE CASCADE,
        PRIMARY KEY (document_id, cost_center_id)
      );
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
    `)
  } catch (error) {
    console.error('Erro ao verificar esquema inicial do banco QualiTech:', error)
  }
}
void ensureDatabaseSchema()

const server = app.listen(env.PORT, env.API_HOST, () => {
  console.log(`API QualiTech disponível em http://${env.API_HOST}:${env.PORT}`)
})

async function cleanupExpiredSessions() {
  try {
    const res = await pool.query("DELETE FROM user_sessions WHERE expire < now() - interval '30 days'")
    if (res.rowCount && res.rowCount > 0) {
      console.log(`[manutenção] Limpeza de sessões expiradas: ${res.rowCount} sessão(ões) removida(s).`)
    }
  } catch (err) {
    console.error('[manutenção] Falha ao limpar sessões expiradas:', err)
  }
}
void cleanupExpiredSessions()
void initPostgresSyncListener()
const cleanupTimer = setInterval(() => {
  void cleanupExpiredSessions()
}, 24 * 60 * 60 * 1000)
cleanupTimer.unref()

async function shutdown() {
  server.close(async () => {
    await pool.end()
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

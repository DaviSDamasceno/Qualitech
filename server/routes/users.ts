import { Router } from 'express'
import { z } from 'zod'
import { env } from '../config.js'
import { pageAccessKeys, requireAdmin } from '../auth.js'
import { pool } from '../db.js'
import type { ManagedUser, UserStatus } from '../domain/user.js'
import { recordAuditLog } from '../services/audit-log.js'
import { broadcastSyncEvent } from '../services/sync-events.js'

const router = Router()

const invitationSchema = z.object({
  email: z.string().email().transform((email) => email.trim().toLowerCase()),
})

const statusSchema = z.object({
  status: z.enum(['active', 'suspended']),
})

const roleSchema = z.object({
  role: z.enum(['admin', 'member']),
})

const pageAccessSchema = z.object({
  pages: z.array(z.enum(pageAccessKeys)).max(pageAccessKeys.length),
})

router.use(requireAdmin)

router.get('/', async (_req, res, next) => {
  try {
    const result = await pool.query<{
      id: number
      email: string
      display_name: string
      role: ManagedUser['role']
      status: UserStatus
      created_at: Date
      last_login_at: Date | null
      page_access: string[]
      is_quality_team: boolean
      cost_center_ids: number[]
      has_pin: boolean
      has_signature: boolean
      is_pin_locked: boolean
    }>(
      `SELECT u.id, u.email, u.display_name, u.role, u.status, u.created_at, u.last_login_at,
              COALESCE(u.is_quality_team, FALSE) AS is_quality_team,
              (u.signature_pin_hash IS NOT NULL) AS has_pin,
              (u.signature_data_ciphertext IS NOT NULL) AS has_signature,
              (u.signature_pin_locked_until IS NOT NULL AND u.signature_pin_locked_until > NOW()) AS is_pin_locked,
              COALESCE((
                SELECT array_agg(p.page_key ORDER BY p.page_key)
                FROM user_page_access p WHERE p.user_id = u.id
              ), ARRAY[]::varchar[]) AS page_access,
              COALESCE((
                SELECT array_agg(ucc.cost_center_id ORDER BY ucc.cost_center_id)
                FROM user_cost_centers ucc WHERE ucc.user_id = u.id
              ), ARRAY[]::bigint[]) AS cost_center_ids
       FROM users u
       ORDER BY CASE u.role WHEN 'admin' THEN 0 ELSE 1 END, u.created_at DESC`,
    )

    const users: ManagedUser[] = result.rows.map((user) => ({
      id: user.id,
      email: user.email,
      displayName: user.display_name,
      role: user.role,
      status: user.status,
      createdAt: user.created_at.toISOString(),
      lastLoginAt: user.last_login_at?.toISOString() ?? null,
      pageAccess: user.role === 'admin' ? [...pageAccessKeys] : user.page_access,
      isQualityTeam: user.role === 'admin' || Boolean(user.is_quality_team),
      costCenterIds: (user.cost_center_ids || []).map(Number),
      hasPin: user.has_pin,
      hasSignature: user.has_signature,
      isPinLocked: user.is_pin_locked,
    }))
    res.json({ users })
  } catch (error) {
    next(error)
  }
})

router.get('/audit-logs', async (_req, res, next) => {
  try {
    const result = await pool.query<{
      id: string
      actor_user_id: number | null
      actor_name: string
      action: string
      resource_type: string
      resource_id: string
      summary: string
      metadata: Record<string, unknown> | null
      created_at: Date
    }>(
      `SELECT id::text, actor_user_id, actor_name, action, resource_type, resource_id, summary, metadata, created_at
       FROM system_audit_logs
       ORDER BY created_at DESC, id DESC
       LIMIT 150`,
    )
    res.json({
      logs: result.rows.map((row) => {
        let meta = row.metadata
        if (typeof meta === 'string') {
          try {
            meta = JSON.parse(meta)
          } catch {
            meta = { raw: meta }
          }
        }
        return {
          id: row.id,
          actorUserId: row.actor_user_id,
          actorName: row.actor_name,
          action: row.action,
          resourceType: row.resource_type,
          resourceId: row.resource_id,
          summary: row.summary,
          metadata: meta ?? {},
          createdAt: row.created_at.toISOString(),
        }
      }),
    })
  } catch (error) {
    next(error)
  }
})

router.post('/invitations', async (req, res, next) => {
  const parsed = invitationSchema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Informe um endereço de e-mail válido.' })
    return
  }

  const { email } = parsed.data
  if (!email.endsWith(`@${env.CORPORATE_DOMAIN}`)) {
    res.status(400).json({ error: `Convide somente endereços @${env.CORPORATE_DOMAIN}.` })
    return
  }

  try {
    const displayName = email.slice(0, email.lastIndexOf('@'))
    const result = await pool.query<{
      id: number
      email: string
      display_name: string
      role: ManagedUser['role']
      status: UserStatus
      created_at: Date
      last_login_at: Date | null
    }>(
      `INSERT INTO users (email, display_name, role, status, invited_by)
       VALUES ($1, $2, 'member', 'invited', $3)
       ON CONFLICT (lower(email)) DO UPDATE
         SET status = 'invited', invited_by = EXCLUDED.invited_by, updated_at = now()
         WHERE users.role = 'member' AND users.status = 'suspended'
       RETURNING id, email, display_name, role, status, created_at, last_login_at`,
      [email, displayName, req.session.user!.id],
    )
    const user = result.rows[0]

    if (!user) {
      res.status(409).json({ error: 'Este endereço já possui um convite ou acesso ativo.' })
      return
    }

    await pool.query(
      `INSERT INTO user_page_access (user_id, page_key, granted_by)
       VALUES ($1, 'home', $2)
       ON CONFLICT (user_id, page_key) DO NOTHING`,
      [user.id, req.session.user!.id],
    )

    await recordAuditLog({
      actorUserId: req.session.user!.id,
      actorName: req.session.user!.displayName,
      action: 'user_invited',
      resourceType: 'user',
      resourceId: user.id,
      summary: `Convite enviado para ${user.email}`,
      metadata: { email: user.email },
    })

    void broadcastSyncEvent({ scope: 'users', action: 'invite' })
    res.status(201).json({
      user: {
        id: user.id,
        email: user.email,
        displayName: user.display_name,
        role: user.role,
        status: user.status,
        createdAt: user.created_at.toISOString(),
        lastLoginAt: user.last_login_at?.toISOString() ?? null,
      },
    })
  } catch (error) {
    next(error)
  }
})

router.patch('/:id/status', async (req, res, next) => {
  const userId = z.coerce.number().int().positive().safeParse(req.params.id)
  const parsed = statusSchema.safeParse(req.body)
  if (!userId.success || !parsed.success) {
    res.status(400).json({ error: 'Solicitação de atualização inválida.' })
    return
  }

  if (parsed.data.status === 'suspended' && userId.data === req.session.user!.id) {
    res.status(400).json({ error: 'Você não pode suspender seu próprio acesso.' })
    return
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const existing = await client.query<{ id: number; email: string; display_name: string; role: string; status: string }>(
      'SELECT id, email, display_name, role, status FROM users WHERE id = $1',
      [userId.data],
    )

    if (existing.rowCount === 0) {
      await client.query('ROLLBACK')
      res.status(404).json({ error: 'Usuário não encontrado.' })
      return
    }

    if (parsed.data.status === 'suspended' && existing.rows[0].role === 'admin') {
      const otherAdmins = await client.query<{ count: string }>(
        "SELECT count(*)::int AS count FROM users WHERE role = 'admin' AND status = 'active' AND id <> $1",
        [userId.data],
      )
      if (Number(otherAdmins.rows[0]?.count ?? 0) < 1) {
        await client.query('ROLLBACK')
        res.status(400).json({ error: 'Não é possível suspender o único administrador ativo do sistema.' })
        return
      }
    }

    await client.query(
      `UPDATE users SET status = $1, updated_at = now()
       WHERE id = $2`,
      [parsed.data.status, userId.data],
    )

    if (parsed.data.status === 'suspended') {
      await client.query(
        `DELETE FROM user_sessions
         WHERE sess->'user'->>'id' = $1`,
        [String(userId.data)],
      )
    }

    await recordAuditLog({
      actorUserId: req.session.user!.id,
      actorName: req.session.user!.displayName,
      action: 'user_status_changed',
      resourceType: 'user',
      resourceId: userId.data,
      summary: `Status de ${existing.rows[0].display_name} (${existing.rows[0].email}) alterado para ${parsed.data.status === 'suspended' ? 'suspenso' : 'ativo'}`,
      metadata: { previousStatus: existing.rows[0].status, newStatus: parsed.data.status },
    }, client)

    await client.query('COMMIT')
    void broadcastSyncEvent({ scope: 'users', action: 'update' })
    res.status(204).end()
  } catch (error) {
    await client.query('ROLLBACK')
    next(error)
  } finally {
    client.release()
  }
})

router.patch('/:id/role', async (req, res, next) => {
  const userId = z.coerce.number().int().positive().safeParse(req.params.id)
  const parsed = roleSchema.safeParse(req.body)
  if (!userId.success || !parsed.success) {
    res.status(400).json({ error: 'Permissão ou identificador de usuário inválido.' })
    return
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const targetUser = await client.query<{ id: number; email: string; display_name: string; role: string; status: string }>(
      'SELECT id, email, display_name, role, status FROM users WHERE id = $1',
      [userId.data],
    )

    if (targetUser.rowCount === 0) {
      await client.query('ROLLBACK')
      res.status(404).json({ error: 'Usuário não encontrado.' })
      return
    }

    const currentRole = targetUser.rows[0].role
    const newRole = parsed.data.role

    if (currentRole === newRole) {
      await client.query('ROLLBACK')
      res.json({ ok: true, role: newRole })
      return
    }

    if (currentRole === 'admin' && newRole === 'member') {
      const otherAdmins = await client.query<{ count: string }>(
        "SELECT count(*)::int AS count FROM users WHERE role = 'admin' AND status = 'active' AND id <> $1",
        [userId.data],
      )
      if (Number(otherAdmins.rows[0]?.count ?? 0) < 1) {
        await client.query('ROLLBACK')
        res.status(400).json({
          error: userId.data === req.session.user!.id
            ? 'Você não pode remover seu próprio perfil de administrador sem outro administrador ativo.'
            : 'Não é possível remover a permissão do único administrador ativo do sistema.',
        })
        return
      }
    }

    if (newRole === 'admin') {
      if (targetUser.rows[0].status === 'suspended') {
        await client.query('ROLLBACK')
        res.status(400).json({ error: 'Reative o usuário antes de promovê-lo a administrador.' })
        return
      }

      await client.query(
        `INSERT INTO user_page_access (user_id, page_key, granted_by)
         VALUES ($1, 'home', $2)
         ON CONFLICT (user_id, page_key) DO NOTHING`,
        [userId.data, req.session.user!.id],
      )
    }

    await client.query(
      'UPDATE users SET role = $1, updated_at = now() WHERE id = $2',
      [newRole, userId.data],
    )

    await client.query(
      `UPDATE user_sessions
       SET sess = jsonb_set(sess::jsonb, '{user,role}', to_jsonb($1::text))
       WHERE sess->'user'->>'id' = $2`,
      [newRole, String(userId.data)],
    )

    await recordAuditLog({
      actorUserId: req.session.user!.id,
      actorName: req.session.user!.displayName,
      action: 'user_role_changed',
      resourceType: 'user',
      resourceId: userId.data,
      summary: `Perfil de ${targetUser.rows[0].display_name} (${targetUser.rows[0].email}) alterado para ${newRole === 'admin' ? 'Administrador' : 'Equipe da Qualidade'}`,
      metadata: { previousRole: currentRole, newRole },
    }, client)

    await client.query('COMMIT')
    res.json({ ok: true, role: newRole })
  } catch (error) {
    await client.query('ROLLBACK')
    next(error)
  } finally {
    client.release()
  }
})

router.patch('/:id/page-access', async (req, res, next) => {
  const userId = z.coerce.number().int().positive().safeParse(req.params.id)
  const parsed = pageAccessSchema.safeParse(req.body)
  if (!userId.success || !parsed.success) {
    res.status(400).json({ error: 'Selecione páginas válidas para o acesso.' })
    return
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const member = await client.query<{ id: number; display_name: string }>(
      `SELECT id, display_name FROM users WHERE id = $1`,
      [userId.data],
    )
    if (!member.rowCount) {
      await client.query('ROLLBACK')
      res.status(404).json({ error: 'Usuário não encontrado.' })
      return
    }
    const uniquePages = [...new Set(parsed.data.pages)]
    await client.query('DELETE FROM user_page_access WHERE user_id = $1', [userId.data])
    for (const page of uniquePages) {
      await client.query(
        `INSERT INTO user_page_access (user_id, page_key, granted_by)
         VALUES ($1, $2, $3)`,
        [userId.data, page, req.session.user!.id],
      )
    }

    await recordAuditLog({
      actorUserId: req.session.user!.id,
      actorName: req.session.user!.displayName,
      action: 'user_page_access_changed',
      resourceType: 'user',
      resourceId: userId.data,
      summary: `Permissões de página atualizadas para ${member.rows[0].display_name} (${uniquePages.length} páginas)`,
      metadata: { pages: uniquePages },
    }, client)

    await client.query('COMMIT')
    void broadcastSyncEvent({ scope: 'users', action: 'update' })
    res.status(204).end()
  } catch (error) {
    await client.query('ROLLBACK')
    next(error)
  } finally {
    client.release()
  }
})

router.post('/:id/reset-signature-pin', async (req, res, next) => {
  const userId = z.coerce.number().int().positive().safeParse(req.params.id)
  if (!userId.success) {
    res.status(400).json({ error: 'ID de usuário inválido.' })
    return
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const existing = await client.query<{
      id: number
      email: string
      display_name: string
      signature_pin_hash: string | null
      signature_data_ciphertext: string | null
    }>(
      `SELECT id, email, display_name, signature_pin_hash, signature_data_ciphertext
       FROM users
       WHERE id = $1
       FOR UPDATE`,
      [userId.data],
    )

    if (existing.rows.length === 0) {
      await client.query('ROLLBACK')
      res.status(404).json({ error: 'Usuário não encontrado.' })
      return
    }

    const target = existing.rows[0]

    await client.query(
      `UPDATE users
       SET signature_data_ciphertext = NULL,
           signature_pin_hash = NULL,
           signature_pin_failed_attempts = 0,
           signature_pin_locked_until = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [userId.data],
    )

    await recordAuditLog(
      {
        actorUserId: req.session.user!.id,
        actorName: req.session.user!.displayName,
        action: 'user_signature_pin_reset',
        resourceType: 'user',
        resourceId: String(userId.data),
        summary: `PIN de assinatura e assinatura descartados/resetados para ${target.display_name} (${target.email})`,
        metadata: {
          targetUserId: target.id,
          targetUserEmail: target.email,
          hadPin: !!target.signature_pin_hash,
          hadSignature: !!target.signature_data_ciphertext,
        },
      },
      client,
    )

    await client.query('COMMIT')
    void broadcastSyncEvent({ scope: 'users', action: 'update' })
    res.json({ success: true, message: 'PIN e assinatura resetados com sucesso.' })
  } catch (error) {
    await client.query('ROLLBACK')
    next(error)
  } finally {
    client.release()
  }
})

router.get('/cost-centers', async (_req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT id, code, name, description, active FROM cost_centers ORDER BY name ASC',
    )
    res.json({ costCenters: result.rows })
  } catch (err) {
    next(err)
  }
})

router.post('/cost-centers', async (req, res, next) => {
  const schema = z.object({
    name: z.string().min(2).max(120),
    code: z.string().min(2).max(50).optional(),
    description: z.string().max(500).default(''),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Dados do centro de custo inválidos.' })
    return
  }
  const { name, description } = parsed.data
  const code = (parsed.data.code || name.replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()).slice(0, 50)
  try {
    const result = await pool.query<{ id: number; code: string; name: string; description: string; active: boolean }>(
      `INSERT INTO cost_centers (code, name, description)
       VALUES ($1, $2, $3)
       ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description
       RETURNING id, code, name, description, active`,
      [code, name, description],
    )
    await recordAuditLog({
      actorUserId: req.session.user!.id,
      actorName: req.session.user!.displayName,
      action: 'cost_center_created',
      resourceType: 'cost_center',
      resourceId: result.rows[0].id,
      summary: `Centro de custo criado/atualizado: ${result.rows[0].name} (${result.rows[0].code})`,
      metadata: { code, name },
    })
    res.status(201).json({ costCenter: result.rows[0] })
  } catch (err) {
    next(err)
  }
})

router.patch('/:id/quality-team', async (req, res, next) => {
  const userId = z.coerce.number().int().positive().safeParse(req.params.id)
  const isQualityTeam = z.boolean().safeParse(req.body?.isQualityTeam)
  if (!userId.success || !isQualityTeam.success) {
    res.status(400).json({ error: 'Parâmetro inválido para o setor de qualidade.' })
    return
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const userRes = await client.query<{ id: number; display_name: string; email: string }>(
      'SELECT id, display_name, email FROM users WHERE id = $1',
      [userId.data],
    )
    if (!userRes.rowCount) {
      await client.query('ROLLBACK')
      res.status(404).json({ error: 'Usuário não encontrado.' })
      return
    }
    await client.query('UPDATE users SET is_quality_team = $1, updated_at = now() WHERE id = $2', [
      isQualityTeam.data,
      userId.data,
    ])
    await recordAuditLog({
      actorUserId: req.session.user!.id,
      actorName: req.session.user!.displayName,
      action: isQualityTeam.data ? 'user_quality_team_granted' : 'user_quality_team_revoked',
      resourceType: 'user',
      resourceId: userId.data,
      summary: `Permissão de Setor da Qualidade ${isQualityTeam.data ? 'concedida para' : 'removida de'} ${userRes.rows[0].display_name}`,
      metadata: { isQualityTeam: isQualityTeam.data },
    }, client)
    await client.query('COMMIT')
    void broadcastSyncEvent({ scope: 'users', action: 'update' })
    res.json({ ok: true, isQualityTeam: isQualityTeam.data })
  } catch (err) {
    await client.query('ROLLBACK')
    next(err)
  } finally {
    client.release()
  }
})

router.patch('/:id/cost-centers', async (req, res, next) => {
  const userId = z.coerce.number().int().positive().safeParse(req.params.id)
  const costCenterIds = z.array(z.coerce.number().int().positive()).safeParse(req.body?.costCenterIds)
  if (!userId.success || !costCenterIds.success) {
    res.status(400).json({ error: 'Centros de custo inválidos.' })
    return
  }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const userRes = await client.query<{ id: number; display_name: string }>(
      'SELECT id, display_name FROM users WHERE id = $1',
      [userId.data],
    )
    if (!userRes.rowCount) {
      await client.query('ROLLBACK')
      res.status(404).json({ error: 'Usuário não encontrado.' })
      return
    }
    await client.query('DELETE FROM user_cost_centers WHERE user_id = $1', [userId.data])
    for (const ccId of costCenterIds.data) {
      await client.query(
        'INSERT INTO user_cost_centers (user_id, cost_center_id, granted_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [userId.data, ccId, req.session.user!.id],
      )
    }
    await recordAuditLog({
      actorUserId: req.session.user!.id,
      actorName: req.session.user!.displayName,
      action: 'user_cost_centers_changed',
      resourceType: 'user',
      resourceId: userId.data,
      summary: `Centros de custo atualizados para ${userRes.rows[0].display_name} (${costCenterIds.data.length} vinculados)`,
      metadata: { costCenterIds: costCenterIds.data },
    }, client)
    await client.query('COMMIT')
    void broadcastSyncEvent({ scope: 'users', action: 'update' })
    res.json({ ok: true, costCenterIds: costCenterIds.data })
  } catch (err) {
    await client.query('ROLLBACK')
    next(err)
  } finally {
    client.release()
  }
})

router.delete('/:id', requireAdmin, async (req, res, next) => {
  const user = req.session.user!
  const targetId = z.coerce.number().int().positive().safeParse(req.params.id)
  if (!targetId.success) {
    res.status(400).json({ error: 'ID de usuário inválido.' })
    return
  }

  if (targetId.data === user.id) {
    res.status(400).json({ error: 'Você não pode excluir sua própria conta de administrador.' })
    return
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const targetUser = await client.query<{ email: string; display_name: string; role: string }>(
      'SELECT email, display_name, role FROM users WHERE id = $1',
      [targetId.data],
    )
    if (!targetUser.rowCount) {
      await client.query('ROLLBACK')
      res.status(404).json({ error: 'Usuário não encontrado.' })
      return
    }

    // Remove registros associados
    await client.query('DELETE FROM user_page_access WHERE user_id = $1', [targetId.data])
    await client.query('DELETE FROM user_cost_centers WHERE user_id = $1', [targetId.data])
    await client.query('DELETE FROM user_sessions WHERE user_id = $1', [targetId.data])
    await client.query('DELETE FROM users WHERE id = $1', [targetId.data])

    await recordAuditLog({
      actorUserId: user.id,
      actorName: user.displayName,
      action: 'user_deleted',
      resourceType: 'user',
      resourceId: targetId.data,
      summary: `Usuário ${targetUser.rows[0].display_name} (${targetUser.rows[0].email}) excluído por ${user.displayName}`,
      metadata: { targetId: targetId.data, email: targetUser.rows[0].email },
    }, client)

    await client.query('COMMIT')
    void broadcastSyncEvent({ scope: 'users', action: 'delete' })
    res.json({ ok: true, message: 'Usuário excluído com sucesso.' })
  } catch (error) {
    await client.query('ROLLBACK')
    next(error)
  } finally {
    client.release()
  }
})

export default router

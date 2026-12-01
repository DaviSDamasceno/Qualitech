import { Router } from 'express'
import multer from 'multer'
import { randomUUID, createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { writeFile, mkdir, unlink } from 'node:fs/promises'
import { createReadStream, existsSync } from 'node:fs'
import { z } from 'zod'
import { requireAuth, requirePageAccess, requireQualityManager } from '../auth.js'
import { pool } from '../db.js'
import { recordAuditLog } from '../services/audit-log.js'
import { broadcastSyncEvent } from '../services/sync-events.js'

const router = Router()
const storageDir = resolve('storage/quality-documents')

// Configuração de upload via Multer (em memória para validação estrita de magic bytes e hash)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 Megabytes
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const isPdf = file.mimetype === 'application/pdf' || file.originalname.toLowerCase().endsWith('.pdf')
    if (!isPdf) {
      cb(new Error('Apenas arquivos no formato PDF são permitidos.'))
      return
    }
    cb(null, true)
  },
})

// Validação dos primeiros 4 bytes do cabeçalho do arquivo (%PDF-)
function validatePdfMagicBytes(buffer: Buffer): void {
  if (buffer.length < 5 || buffer.toString('utf8', 0, 4) !== '%PDF') {
    throw new Error('O arquivo enviado não é um PDF válido ou está corrompido.')
  }
}

// Verifica se um usuário possui acesso a um determinado documento com base em seus Centros de Custo
async function userHasDocumentAccess(
  userId: number,
  role: string,
  isQualityTeam: boolean,
  documentId: number,
): Promise<boolean> {
  if (role === 'admin' || isQualityTeam) {
    return true
  }
  const result = await pool.query<{ count: string }>(
    `SELECT count(*)::int AS count
     FROM quality_document_cost_centers qdc
     JOIN user_cost_centers ucc ON ucc.cost_center_id = qdc.cost_center_id
     WHERE qdc.document_id = $1 AND ucc.user_id = $2`,
    [documentId, userId],
  )
  return Number(result.rows[0]?.count ?? 0) > 0
}

// Todas as rotas deste módulo exigem autenticação e permissão da página
router.use(requireAuth)
router.use(requirePageAccess('quality-documents'))

// ---------------------------------------------------------------------------
// 1. GET /api/quality-documents/meta (Tipos, Centros de Custo e Permissões)
// ---------------------------------------------------------------------------
router.get('/meta', async (req, res, next) => {
  const user = req.session.user!
  const isAdmin = user.role === 'admin'
  const isQualityTeam = isAdmin || Boolean(user.isQualityTeam)

  try {
    const [typesRes, costCentersRes, userCcRes] = await Promise.all([
      pool.query<{ code: string; name: string; description: string }>(
        'SELECT code, name, description FROM quality_document_types WHERE active = TRUE ORDER BY id ASC',
      ),
      pool.query<{ id: number; code: string; name: string; description: string }>(
        'SELECT id, code, name, description FROM cost_centers WHERE active = TRUE ORDER BY name ASC',
      ),
      pool.query<{ cost_center_id: number }>(
        'SELECT cost_center_id FROM user_cost_centers WHERE user_id = $1',
        [user.id],
      ),
    ])

    const userCostCenterIds = isAdmin || isQualityTeam
      ? costCentersRes.rows.map((cc) => cc.id)
      : userCcRes.rows.map((row) => Number(row.cost_center_id))

    res.json({
      types: typesRes.rows,
      costCenters: costCentersRes.rows,
      canManage: isQualityTeam,
      userCostCenterIds,
    })
  } catch (error) {
    next(error)
  }
})

// ---------------------------------------------------------------------------
// 2. GESTÃO DE TIPOS DE DOCUMENTO (CRUD)
// ---------------------------------------------------------------------------
router.get('/types', async (_req, res, next) => {
  try {
    const result = await pool.query<{
      id: number
      code: string
      name: string
      description: string
      active: boolean
      document_count: number
    }>(
      `SELECT 
        t.id, 
        t.code, 
        t.name, 
        t.description, 
        t.active,
        (SELECT count(*)::int FROM quality_documents d WHERE d.document_type = t.code) AS document_count
       FROM quality_document_types t
       ORDER BY t.id ASC`,
    )
    res.json({ types: result.rows })
  } catch (error) {
    next(error)
  }
})

router.post('/types', requireQualityManager, async (req, res, next) => {
  const user = req.session.user!
  const schema = z.object({
    code: z.string().min(1, 'O código é obrigatório.').max(30).transform((c) => c.trim().toUpperCase()),
    name: z.string().min(2, 'O nome deve ter ao menos 2 caracteres.').max(100),
    description: z.string().max(500).default(''),
  })

  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' })
    return
  }

  const { code, name, description } = parsed.data

  try {
    const result = await pool.query<{ id: number; code: string; name: string; description: string; active: boolean }>(
      `INSERT INTO quality_document_types (code, name, description, active)
       VALUES ($1, $2, $3, TRUE)
       ON CONFLICT (code) DO UPDATE
         SET name = EXCLUDED.name, description = EXCLUDED.description, active = TRUE
       RETURNING id, code, name, description, active`,
      [code, name, description],
    )

    await recordAuditLog({
      actorUserId: user.id,
      actorName: user.displayName,
      action: 'quality_document_type_created',
      resourceType: 'quality_document_type',
      resourceId: String(result.rows[0].id),
      summary: `Tipo de documento cadastrado: ${name} (${code})`,
      metadata: { code, name, description },
    })

    void broadcastSyncEvent({ scope: 'quality-documents', action: 'types' })
    res.status(201).json({ type: result.rows[0], message: 'Tipo de documento cadastrado com sucesso.' })
  } catch (error) {
    next(error)
  }
})

router.put('/types/:id', requireQualityManager, async (req, res, next) => {
  const user = req.session.user!
  const typeId = z.coerce.number().int().positive().safeParse(req.params.id)
  if (!typeId.success) {
    res.status(400).json({ error: 'ID do tipo de documento inválido.' })
    return
  }

  const schema = z.object({
    code: z.string().min(1).max(30).transform((c) => c.trim().toUpperCase()),
    name: z.string().min(2).max(100),
    description: z.string().max(500).default(''),
    active: z.boolean().default(true),
  })

  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados de edição inválidos.' })
    return
  }

  const { code, name, description, active } = parsed.data

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const prevResult = await client.query<{ code: string; name: string }>(
      'SELECT code, name FROM quality_document_types WHERE id = $1',
      [typeId.data],
    )

    if (prevResult.rowCount === 0) {
      await client.query('ROLLBACK')
      res.status(404).json({ error: 'Tipo de documento não encontrado.' })
      return
    }

    const prevCode = prevResult.rows[0].code

    // Se o código mudou, atualiza referências em quality_documents
    if (prevCode !== code) {
      await client.query(
        'UPDATE quality_documents SET document_type = $1 WHERE document_type = $2',
        [code, prevCode],
      )
    }

    const updated = await client.query<{ id: number; code: string; name: string; description: string; active: boolean }>(
      `UPDATE quality_document_types
       SET code = $1, name = $2, description = $3, active = $4
       WHERE id = $5
       RETURNING id, code, name, description, active`,
      [code, name, description, active, typeId.data],
    )

    await recordAuditLog(
      {
        actorUserId: user.id,
        actorName: user.displayName,
        action: 'quality_document_type_updated',
        resourceType: 'quality_document_type',
        resourceId: String(typeId.data),
        summary: `Tipo de documento atualizado: ${name} (${code})`,
        metadata: { previous: prevResult.rows[0], updated: updated.rows[0] },
      },
      client,
    )

    await client.query('COMMIT')
    void broadcastSyncEvent({ scope: 'quality-documents', action: 'types' })
    res.json({ type: updated.rows[0], message: 'Tipo de documento atualizado com sucesso.' })
  } catch (error) {
    await client.query('ROLLBACK')
    next(error)
  } finally {
    client.release()
  }
})

// ---------------------------------------------------------------------------
// 3. GESTÃO DE CENTROS DE CUSTO / SETORES / OBRAS (CRUD)
// ---------------------------------------------------------------------------
router.get('/cost-centers', async (_req, res, next) => {
  try {
    const result = await pool.query<{
      id: number
      code: string
      name: string
      description: string
      active: boolean
      document_count: number
      user_count: number
    }>(
      `SELECT 
        cc.id, 
        cc.code, 
        cc.name, 
        cc.description, 
        cc.active,
        (SELECT count(*)::int FROM quality_document_cost_centers qdc WHERE qdc.cost_center_id = cc.id) AS document_count,
        (SELECT count(*)::int FROM user_cost_centers ucc WHERE ucc.cost_center_id = cc.id) AS user_count
       FROM cost_centers cc
       ORDER BY cc.active DESC, cc.name ASC`,
    )
    res.json({ costCenters: result.rows })
  } catch (error) {
    next(error)
  }
})

router.post('/cost-centers', requireQualityManager, async (req, res, next) => {
  const user = req.session.user!
  const schema = z.object({
    name: z.string().min(2, 'O nome deve ter ao menos 2 caracteres.').max(120),
    code: z.string().max(50).optional(),
    description: z.string().max(500).default(''),
  })

  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados inválidos.' })
    return
  }

  const { name, description } = parsed.data
  const rawCode = parsed.data.code && parsed.data.code.trim() !== ''
    ? parsed.data.code.trim().toUpperCase()
    : name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '_').toUpperCase()
  const code = rawCode.replace(/_+/g, '_').slice(0, 50)

  try {
    const result = await pool.query<{ id: number; code: string; name: string; description: string; active: boolean }>(
      `INSERT INTO cost_centers (code, name, description, active)
       VALUES ($1, $2, $3, TRUE)
       ON CONFLICT (code) DO UPDATE
         SET name = EXCLUDED.name, description = EXCLUDED.description, active = TRUE, updated_at = now()
       RETURNING id, code, name, description, active`,
      [code, name, description],
    )

    await recordAuditLog({
      actorUserId: user.id,
      actorName: user.displayName,
      action: 'cost_center_created',
      resourceType: 'cost_center',
      resourceId: String(result.rows[0].id),
      summary: `Setor / Obra cadastrado: ${name} (${code})`,
      metadata: { code, name, description },
    })

    void broadcastSyncEvent({ scope: 'quality-documents', action: 'cost-centers' })
    void broadcastSyncEvent({ scope: 'users', action: 'update' })
    res.status(201).json({ costCenter: result.rows[0], message: 'Setor / Obra cadastrado com sucesso.' })
  } catch (error) {
    next(error)
  }
})

router.put('/cost-centers/:id', requireQualityManager, async (req, res, next) => {
  const user = req.session.user!
  const ccId = z.coerce.number().int().positive().safeParse(req.params.id)
  if (!ccId.success) {
    res.status(400).json({ error: 'ID do centro de custo inválido.' })
    return
  }

  const schema = z.object({
    name: z.string().min(2).max(120),
    code: z.string().min(1).max(50).transform((c) => c.trim().toUpperCase()),
    description: z.string().max(500).default(''),
    active: z.boolean().default(true),
  })

  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados de edição inválidos.' })
    return
  }

  const { code, name, description, active } = parsed.data

  try {
    const result = await pool.query<{ id: number; code: string; name: string; description: string; active: boolean }>(
      `UPDATE cost_centers
       SET code = $1, name = $2, description = $3, active = $4, updated_at = now()
       WHERE id = $5
       RETURNING id, code, name, description, active`,
      [code, name, description, active, ccId.data],
    )

    if (result.rowCount === 0) {
      res.status(404).json({ error: 'Setor / Obra não encontrado.' })
      return
    }

    await recordAuditLog({
      actorUserId: user.id,
      actorName: user.displayName,
      action: 'cost_center_updated',
      resourceType: 'cost_center',
      resourceId: String(ccId.data),
      summary: `Setor / Obra atualizado: ${name} (${code}) - ${active ? 'Ativo' : 'Inativo'}`,
      metadata: { code, name, description, active },
    })

    void broadcastSyncEvent({ scope: 'quality-documents', action: 'cost-centers' })
    void broadcastSyncEvent({ scope: 'users', action: 'update' })
    res.json({ costCenter: result.rows[0], message: 'Setor / Obra atualizado com sucesso.' })
  } catch (error) {
    next(error)
  }
})

// ---------------------------------------------------------------------------
// 2. GET /api/quality-documents (Listagem com filtros por Centro de Custo)
// ---------------------------------------------------------------------------
router.get('/', async (req, res, next) => {
  const user = req.session.user!
  const isAdmin = user.role === 'admin'
  const isQualityTeam = isAdmin || Boolean(user.isQualityTeam)

  try {
    let query = `
      SELECT 
        d.id,
        d.code,
        d.title,
        d.document_type,
        d.current_revision,
        d.revision_date,
        d.next_review_date,
        d.status,
        d.created_at,
        d.updated_at,
        v.id AS current_version_id,
        v.file_name,
        v.file_size_bytes,
        COALESCE(
          json_agg(
            json_build_object('id', cc.id, 'name', cc.name, 'code', cc.code)
            ORDER BY cc.name
          ) FILTER (WHERE cc.id IS NOT NULL),
          '[]'::json
        ) AS cost_centers,
        (SELECT count(*)::int FROM quality_document_versions qv WHERE qv.document_id = d.id) AS total_revisions
      FROM quality_documents d
      LEFT JOIN quality_document_cost_centers qdc ON qdc.document_id = d.id
      LEFT JOIN cost_centers cc ON cc.id = qdc.cost_center_id
      LEFT JOIN quality_document_versions v ON v.document_id = d.id AND v.is_current = TRUE
    `

    const params: unknown[] = []

    if (!isQualityTeam) {
      // Usuário comum: filtra estritamente pelos centros de custo que ele possui acesso
      query += `
        WHERE d.status = 'active'
          AND d.id IN (
            SELECT qdc2.document_id 
            FROM quality_document_cost_centers qdc2
            JOIN user_cost_centers ucc ON ucc.cost_center_id = qdc2.cost_center_id
            WHERE ucc.user_id = $1
          )
      `
      params.push(user.id)
    }

    query += `
      GROUP BY d.id, v.id, v.file_name, v.file_size_bytes
      ORDER BY d.updated_at DESC, d.title ASC
    `

    const result = await pool.query(query, params)
    res.json({ documents: result.rows })
  } catch (error) {
    next(error)
  }
})

// ---------------------------------------------------------------------------
// 3. GET /api/quality-documents/:id (Detalhes e Histórico de Versões)
// ---------------------------------------------------------------------------
router.get('/:id', async (req, res, next) => {
  const user = req.session.user!
  const docId = z.coerce.number().int().positive().safeParse(req.params.id)
  if (!docId.success) {
    res.status(400).json({ error: 'ID do documento inválido.' })
    return
  }

  const isAdmin = user.role === 'admin'
  const isQualityTeam = isAdmin || Boolean(user.isQualityTeam)

  try {
    const hasAccess = await userHasDocumentAccess(user.id, user.role, isQualityTeam, docId.data)
    if (!hasAccess) {
      res.status(403).json({ error: 'Você não tem permissão para acessar os documentos deste centro de custo.' })
      return
    }

    const docResult = await pool.query(
      `SELECT 
        d.id,
        d.code,
        d.title,
        d.document_type,
        d.current_revision,
        d.revision_date,
        d.next_review_date,
        d.status,
        d.created_at,
        d.updated_at,
        u_created.display_name AS created_by_name,
        COALESCE(
          json_agg(
            json_build_object('id', cc.id, 'name', cc.name, 'code', cc.code)
            ORDER BY cc.name
          ) FILTER (WHERE cc.id IS NOT NULL),
          '[]'::json
        ) AS cost_centers
       FROM quality_documents d
       LEFT JOIN users u_created ON u_created.id = d.created_by
       LEFT JOIN quality_document_cost_centers qdc ON qdc.document_id = d.id
       LEFT JOIN cost_centers cc ON cc.id = qdc.cost_center_id
       WHERE d.id = $1
       GROUP BY d.id, u_created.display_name`,
      [docId.data],
    )

    if (docResult.rowCount === 0) {
      res.status(404).json({ error: 'Documento não encontrado.' })
      return
    }

    const versionsResult = await pool.query(
      `SELECT 
        v.id,
        v.revision,
        v.revision_date,
        v.file_name,
        v.file_size_bytes,
        v.file_hash_sha256,
        v.change_summary,
        v.is_current,
        v.created_at,
        u.display_name AS created_by_name
       FROM quality_document_versions v
       LEFT JOIN users u ON u.id = v.created_by
       WHERE v.document_id = $1
       ORDER BY v.created_at DESC`,
      [docId.data],
    )

    res.json({
      document: docResult.rows[0],
      versions: versionsResult.rows,
    })
  } catch (error) {
    next(error)
  }
})

// ---------------------------------------------------------------------------
// 4. POST /api/quality-documents (Cadastro de novo documento com PDF até 15MB)
// ---------------------------------------------------------------------------
router.post('/', requireQualityManager, upload.single('pdf'), async (req, res, next) => {
  const user = req.session.user!

  if (!req.file) {
    res.status(400).json({ error: 'O arquivo PDF do documento é obrigatório (até 15MB).' })
    return
  }

  try {
    validatePdfMagicBytes(req.file.buffer)

    let costCenterIds: number[] = []
    if (typeof req.body.costCenterIds === 'string') {
      try {
        const parsed = JSON.parse(req.body.costCenterIds)
        if (Array.isArray(parsed)) costCenterIds = parsed.map(Number)
      } catch {
        costCenterIds = req.body.costCenterIds.split(',').map((id: string) => Number(id.trim())).filter(Boolean)
      }
    } else if (Array.isArray(req.body.costCenterIds)) {
      costCenterIds = req.body.costCenterIds.map(Number)
    }

    if (costCenterIds.length === 0) {
      res.status(400).json({ error: 'Selecione ao menos um centro de custo com acesso ao documento.' })
      return
    }

    const schema = z.object({
      title: z.string().min(2, 'O nome do documento deve ter ao menos 2 caracteres.').max(255),
      documentType: z.string().min(1, 'O tipo do documento é obrigatório.').max(60),
      code: z.string().max(60).default(''),
      revision: z.string().min(1, 'A revisão é obrigatória.').max(30).default('00'),
      revisionDate: z.string().min(10, 'A data da revisão é obrigatória.'),
      nextReviewDate: z.string().min(10, 'A data da próxima análise é obrigatória.'),
      changeSummary: z.string().max(1000).default('Cadastro inicial do documento.'),
    })

    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Campos do documento inválidos.' })
      return
    }

    const data = parsed.data
    await mkdir(storageDir, { recursive: true })

    const fileUuid = randomUUID()
    const storageFileName = `${fileUuid}.pdf`
    const storagePath = resolve(storageDir, storageFileName)

    // Grava o arquivo PDF no storage protegido
    await writeFile(storagePath, req.file.buffer)
    const fileHash = createHash('sha256').update(req.file.buffer).digest('hex')

    const client = await pool.connect()
    try {
      await client.query('BEGIN')

      // Insere documento mestre
      const docResult = await client.query<{ id: number }>(
        `INSERT INTO quality_documents 
          (code, title, document_type, current_revision, revision_date, next_review_date, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
         RETURNING id`,
        [
          data.code || `DOC-${Date.now().toString().slice(-4)}`,
          data.title,
          data.documentType,
          data.revision,
          data.revisionDate,
          data.nextReviewDate,
          user.id,
        ],
      )
      const documentId = docResult.rows[0].id

      // Associa aos centros de custo
      for (const ccId of costCenterIds) {
        await client.query(
          `INSERT INTO quality_document_cost_centers (document_id, cost_center_id)
           VALUES ($1, $2) ON CONFLICT DO NOTHING`,
          [documentId, ccId],
        )
      }

      // Registra a primeira versão (controle de versão)
      await client.query(
        `INSERT INTO quality_document_versions
          (document_id, revision, revision_date, file_path, file_name, file_size_bytes, file_hash_sha256, change_summary, is_current, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9)`,
        [
          documentId,
          data.revision,
          data.revisionDate,
          storageFileName,
          req.file.originalname,
          req.file.size,
          fileHash,
          data.changeSummary,
          user.id,
        ],
      )

      // Registra na trilha de auditoria do sistema
      await recordAuditLog(
        {
          actorUserId: user.id,
          actorName: user.displayName,
          action: 'quality_document_created',
          resourceType: 'quality_document',
          resourceId: String(documentId),
          summary: `Documento cadastrado: "${data.title}" (Rev. ${data.revision}, Tipo: ${data.documentType})`,
          metadata: {
            title: data.title,
            code: data.code,
            type: data.documentType,
            revision: data.revision,
            fileSize: req.file.size,
            costCenterIds,
          },
        },
        client,
      )

      await client.query('COMMIT')
      void broadcastSyncEvent({ scope: 'quality-documents', action: 'create' })
      res.status(201).json({ id: documentId, message: 'Documento da qualidade cadastrado com sucesso.' })
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  } catch (error) {
    next(error)
  }
})

// ---------------------------------------------------------------------------
// 5. PUT /api/quality-documents/:id (Edição de Metadados do Documento)
// ---------------------------------------------------------------------------
router.put('/:id', requireQualityManager, async (req, res, next) => {
  const user = req.session.user!
  const docId = z.coerce.number().int().positive().safeParse(req.params.id)
  if (!docId.success) {
    res.status(400).json({ error: 'ID do documento inválido.' })
    return
  }

  const schema = z.object({
    title: z.string().min(2).max(255),
    documentType: z.string().min(1).max(60),
    code: z.string().max(60).default(''),
    nextReviewDate: z.string().min(10),
    costCenterIds: z.array(z.number().int().positive()).min(1),
    status: z.enum(['active', 'inactive', 'archived']).optional(),
  })

  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados de edição inválidos.' })
    return
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const prevResult = await client.query<{ title: string; current_revision: string; status: string }>(
      'SELECT title, current_revision, status FROM quality_documents WHERE id = $1',
      [docId.data],
    )
    if (!prevResult.rowCount) {
      await client.query('ROLLBACK')
      res.status(404).json({ error: 'Documento não encontrado.' })
      return
    }

    const nextStatus = parsed.data.status ?? prevResult.rows[0].status

    await client.query(
      `UPDATE quality_documents 
       SET title = $1, document_type = $2, code = $3, next_review_date = $4, status = $5, updated_by = $6, updated_at = now()
       WHERE id = $7`,
      [parsed.data.title, parsed.data.documentType, parsed.data.code, parsed.data.nextReviewDate, nextStatus, user.id, docId.data],
    )

    // Atualiza vínculos de centros de custo
    await client.query('DELETE FROM quality_document_cost_centers WHERE document_id = $1', [docId.data])
    for (const ccId of parsed.data.costCenterIds) {
      await client.query(
        `INSERT INTO quality_document_cost_centers (document_id, cost_center_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [docId.data, ccId],
      )
    }

    await recordAuditLog(
      {
        actorUserId: user.id,
        actorName: user.displayName,
        action: 'quality_document_updated',
        resourceType: 'quality_document',
        resourceId: String(docId.data),
        summary: `Documento editado: "${parsed.data.title}" (ID: ${docId.data})`,
        metadata: {
          previousTitle: prevResult.rows[0].title,
          previousStatus: prevResult.rows[0].status,
          updatedFields: parsed.data,
        },
      },
      client,
    )

    await client.query('COMMIT')
    void broadcastSyncEvent({ scope: 'quality-documents', action: 'update' })
    res.json({ ok: true, message: 'Documento atualizado com sucesso.' })
  } catch (error) {
    await client.query('ROLLBACK')
    next(error)
  } finally {
    client.release()
  }
})

// ---------------------------------------------------------------------------
// 6.1. PATCH /api/quality-documents/:id/status (Alternar status ativo/inativo)
// ---------------------------------------------------------------------------
router.patch('/:id/status', requireQualityManager, async (req, res, next) => {
  const user = req.session.user!
  const docId = z.coerce.number().int().positive().safeParse(req.params.id)
  if (!docId.success) {
    res.status(400).json({ error: 'ID do documento inválido.' })
    return
  }

  const schema = z.object({
    status: z.enum(['active', 'inactive', 'archived']),
  })
  const parsed = schema.safeParse(req.body)
  if (!parsed.success) {
    res.status(400).json({ error: 'Status inválido. Use active, inactive ou archived.' })
    return
  }

  try {
    const docRes = await pool.query<{ title: string; status: string }>(
      'SELECT title, status FROM quality_documents WHERE id = $1',
      [docId.data],
    )
    if (!docRes.rowCount) {
      res.status(404).json({ error: 'Documento não encontrado.' })
      return
    }

    const previousStatus = docRes.rows[0].status
    await pool.query(
      'UPDATE quality_documents SET status = $1, updated_by = $2, updated_at = now() WHERE id = $3',
      [parsed.data.status, user.id, docId.data],
    )

    await recordAuditLog({
      actorUserId: user.id,
      actorName: user.displayName,
      action: 'quality_document_status_changed',
      resourceType: 'quality_document',
      resourceId: String(docId.data),
      summary: `Status do documento "${docRes.rows[0].title}" alterado de ${previousStatus} para ${parsed.data.status} por ${user.displayName}`,
      metadata: {
        documentId: docId.data,
        previousStatus,
        newStatus: parsed.data.status,
      },
    })

    void broadcastSyncEvent({ scope: 'quality-documents', action: 'update' })
    res.json({ ok: true, status: parsed.data.status })
  } catch (error) {
    next(error)
  }
})

// ---------------------------------------------------------------------------
// 6. POST /api/quality-documents/:id/revisions (Publicação de Nova Revisão / Versão)
// ---------------------------------------------------------------------------
router.post('/:id/revisions', requireQualityManager, upload.single('pdf'), async (req, res, next) => {
  const user = req.session.user!
  const docId = z.coerce.number().int().positive().safeParse(req.params.id)
  if (!docId.success) {
    res.status(400).json({ error: 'ID do documento inválido.' })
    return
  }

  if (!req.file) {
    res.status(400).json({ error: 'O novo arquivo PDF da revisão é obrigatório (até 15MB).' })
    return
  }

  try {
    validatePdfMagicBytes(req.file.buffer)

    const schema = z.object({
      revision: z.string().min(1).max(30),
      revisionDate: z.string().min(10),
      nextReviewDate: z.string().min(10).optional(),
      changeSummary: z.string().min(3, 'Descreva o motivo ou as alterações da nova revisão.').max(1000),
    })

    const parsed = schema.safeParse(req.body)
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Dados da revisão inválidos.' })
      return
    }

    const data = parsed.data
    await mkdir(storageDir, { recursive: true })

    const fileUuid = randomUUID()
    const storageFileName = `${fileUuid}.pdf`
    const storagePath = resolve(storageDir, storageFileName)

    await writeFile(storagePath, req.file.buffer)
    const fileHash = createHash('sha256').update(req.file.buffer).digest('hex')

    const client = await pool.connect()
    try {
      await client.query('BEGIN')

      const prevDoc = await client.query<{ title: string; current_revision: string }>(
        'SELECT title, current_revision FROM quality_documents WHERE id = $1',
        [docId.data],
      )

      if (!prevDoc.rowCount) {
        await client.query('ROLLBACK')
        res.status(404).json({ error: 'Documento não encontrado.' })
        return
      }

      // Marca versões anteriores como não atuais
      await client.query(
        'UPDATE quality_document_versions SET is_current = FALSE WHERE document_id = $1',
        [docId.data],
      )

      // Registra a nova versão
      await client.query(
        `INSERT INTO quality_document_versions
          (document_id, revision, revision_date, file_path, file_name, file_size_bytes, file_hash_sha256, change_summary, is_current, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, TRUE, $9)`,
        [
          docId.data,
          data.revision,
          data.revisionDate,
          storageFileName,
          req.file.originalname,
          req.file.size,
          fileHash,
          data.changeSummary,
          user.id,
        ],
      )

      // Atualiza documento mestre com a nova revisão
      await client.query(
        `UPDATE quality_documents 
         SET current_revision = $1, revision_date = $2, 
             next_review_date = COALESCE($3, next_review_date),
             updated_by = $4, updated_at = now()
         WHERE id = $5`,
        [data.revision, data.revisionDate, data.nextReviewDate || null, user.id, docId.data],
      )

      await recordAuditLog(
        {
          actorUserId: user.id,
          actorName: user.displayName,
          action: 'quality_document_revision_created',
          resourceType: 'quality_document',
          resourceId: String(docId.data),
          summary: `Nova revisão criada para "${prevDoc.rows[0].title}": Rev. ${prevDoc.rows[0].current_revision} → Rev. ${data.revision}`,
          metadata: {
            previousRevision: prevDoc.rows[0].current_revision,
            newRevision: data.revision,
            changeSummary: data.changeSummary,
            fileSize: req.file.size,
          },
        },
        client,
      )

      await client.query('COMMIT')
      void broadcastSyncEvent({ scope: 'quality-documents', action: 'update' })
      res.status(201).json({ ok: true, message: 'Nova revisão publicada com sucesso.' })
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  } catch (error) {
    next(error)
  }
})

// ---------------------------------------------------------------------------
// 7. GET /api/quality-documents/:id/view (Visualização Segura do PDF em Tela)
// ---------------------------------------------------------------------------
router.get('/:id/view', async (req, res, next) => {
  const user = req.session.user!
  const docId = z.coerce.number().int().positive().safeParse(req.params.id)
  if (!docId.success) {
    res.status(400).json({ error: 'ID do documento inválido.' })
    return
  }

  const versionIdParam = req.query.versionId
    ? z.coerce.number().int().positive().safeParse(req.query.versionId)
    : null

  const isAdmin = user.role === 'admin'
  const isQualityTeam = isAdmin || Boolean(user.isQualityTeam)

  try {
    const hasAccess = await userHasDocumentAccess(user.id, user.role, isQualityTeam, docId.data)
    if (!hasAccess) {
      res.status(403).json({ error: 'Acesso negado: este documento pertence a um centro de custo não autorizado para seu usuário.' })
      return
    }

    // Busca arquivo da versão solicitada (ou versão atual)
    let versionQuery = `
      SELECT v.id, v.file_path, v.file_name, v.file_size_bytes, v.revision, d.title
      FROM quality_document_versions v
      JOIN quality_documents d ON d.id = v.document_id
      WHERE v.document_id = $1
    `
    const params: unknown[] = [docId.data]

    if (versionIdParam && versionIdParam.success) {
      versionQuery += ` AND v.id = $2`
      params.push(versionIdParam.data)
    } else {
      versionQuery += ` AND v.is_current = TRUE`
    }

    const versionRes = await pool.query<{
      id: number
      file_path: string
      file_name: string
      file_size_bytes: number
      revision: string
      title: string
    }>(versionQuery, params)

    if (versionRes.rowCount === 0) {
      res.status(404).json({ error: 'Arquivo do documento não encontrado.' })
      return
    }

    const version = versionRes.rows[0]
    const absoluteFilePath = resolve(storageDir, version.file_path)

    if (!existsSync(absoluteFilePath)) {
      res.status(404).json({ error: 'O arquivo físico do documento não foi localizado no servidor.' })
      return
    }

    // Registra leitura no log de visualizações
    const clientIp = req.ip || req.socket.remoteAddress || '127.0.0.1'
    await pool.query(
      `INSERT INTO quality_document_views (document_id, version_id, user_id, user_name, user_email, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [docId.data, version.id, user.id, user.displayName, user.email, clientIp],
    )

    // Auditoria de leitura
    void recordAuditLog({
      actorUserId: user.id,
      actorName: user.displayName,
      action: 'quality_document_viewed',
      resourceType: 'quality_document',
      resourceId: String(docId.data),
      summary: `Documento visualizado: "${version.title}" (Rev. ${version.revision}) por ${user.displayName}`,
      metadata: {
        documentId: docId.data,
        versionId: version.id,
        revision: version.revision,
        ip: clientIp,
      },
    })

    // Se o usuário não for administrador ou qualidade e tentar baixar diretamente, bloqueia o download
    const wantsDownload = req.query.download === 'true'
    const isDirectBrowserNav =
      req.headers['sec-fetch-dest'] === 'document' ||
      (!req.headers['x-requested-with'] && req.headers.accept?.includes('text/html'))

    if (!isQualityTeam && (wantsDownload || isDirectBrowserNav)) {
      res.status(403).json({
        error: 'Download e acesso direto via navegador não autorizados. Consulte o documento exclusivamente em tela pelo Repositório da Qualidade.',
      })
      return
    }

    // Headers de segurança para visualização em tela
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader(
      'Content-Disposition',
      wantsDownload && isQualityTeam
        ? `attachment; filename="${encodeURIComponent(version.file_name)}"`
        : 'inline; filename="documento-controlado.pdf"',
    )
    res.setHeader('Content-Length', version.file_size_bytes)
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate')
    res.setHeader('Pragma', 'no-cache')
    res.setHeader('Expires', '0')
    res.setHeader('X-Content-Type-Options', 'nosniff')

    const fileStream = createReadStream(absoluteFilePath)
    fileStream.pipe(res)
  } catch (error) {
    next(error)
  }
})

// ---------------------------------------------------------------------------
// 8. DELETE /api/quality-documents/:id (Excluir documento definitivamente - Admin)
// ---------------------------------------------------------------------------
router.delete('/:id', requireQualityManager, async (req, res, next) => {
  const user = req.session.user!
  const docId = z.coerce.number().int().positive().safeParse(req.params.id)
  if (!docId.success) {
    res.status(400).json({ error: 'ID do documento inválido.' })
    return
  }

  const client = await pool.connect()
  try {
    await client.query('BEGIN')

    const docRes = await client.query<{ title: string; code: string }>(
      'SELECT title, code FROM quality_documents WHERE id = $1',
      [docId.data],
    )
    if (!docRes.rowCount) {
      await client.query('ROLLBACK')
      res.status(404).json({ error: 'Documento não encontrado.' })
      return
    }

    // Busca arquivos de todas as versões para remoção física
    const versionsRes = await client.query<{ file_path: string }>(
      'SELECT file_path FROM quality_document_versions WHERE document_id = $1',
      [docId.data],
    )

    // Remove dependências no banco
    await client.query('DELETE FROM quality_document_views WHERE document_id = $1', [docId.data])
    await client.query('DELETE FROM quality_document_cost_centers WHERE document_id = $1', [docId.data])
    await client.query('DELETE FROM quality_document_versions WHERE document_id = $1', [docId.data])
    await client.query('DELETE FROM quality_documents WHERE id = $1', [docId.data])

    await recordAuditLog({
      actorUserId: user.id,
      actorName: user.displayName,
      action: 'quality_document_deleted',
      resourceType: 'quality_document',
      resourceId: String(docId.data),
      summary: `Documento excluído definitivamente: "${docRes.rows[0].title}" (ID: ${docId.data}) por ${user.displayName}`,
      metadata: { id: docId.data, title: docRes.rows[0].title, code: docRes.rows[0].code },
    }, client)

    await client.query('COMMIT')

    // Remove arquivos físicos do disco
    for (const ver of versionsRes.rows) {
      try {
        const filePath = resolve(storageDir, ver.file_path)
        if (existsSync(filePath)) {
          await unlink(filePath)
        }
      } catch {
        // Ignora caso já não exista
      }
    }

    void broadcastSyncEvent({ scope: 'quality-documents', action: 'delete' })
    res.json({ ok: true, message: 'Documento excluído com sucesso.' })
  } catch (error) {
    await client.query('ROLLBACK')
    next(error)
  } finally {
    client.release()
  }
})

export default router

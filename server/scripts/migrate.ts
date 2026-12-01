import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pool } from '../db.js'

try {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name VARCHAR(255) PRIMARY KEY,
      checksum VARCHAR(64) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `)

  const appliedRows = await pool.query<{ name: string; checksum: string }>(
    'SELECT name, checksum FROM schema_migrations',
  )
  const appliedMap = new Map(appliedRows.rows.map((row) => [row.name, row.checksum]))

  const migrations = [
    '001_init.sql',
    '002_quality_documents.sql',
  ]

  let newlyAppliedCount = 0

  for (const migrationName of migrations) {
    const migration = await readFile(resolve('server/migrations', migrationName), 'utf8')
    const hash = createHash('sha256').update(migration).digest('hex')

    if (appliedMap.has(migrationName)) {
      continue
    }

    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      await client.query(migration)
      await client.query(
        `INSERT INTO schema_migrations (name, checksum, applied_at)
         VALUES ($1, $2, now())
         ON CONFLICT (name) DO UPDATE SET checksum = EXCLUDED.checksum, applied_at = now()`,
        [migrationName, hash],
      )
      await client.query('COMMIT')
      newlyAppliedCount++
      console.log(`[migração] Aplicada: ${migrationName}`)
    } catch (err) {
      await client.query('ROLLBACK')
      throw err
    } finally {
      client.release()
    }
  }

  console.log(`Migrações PostgreSQL QualiTech concluídas com sucesso (${newlyAppliedCount} nova(s) aplicada(s)).`)
} catch (error) {
  console.error('Não foi possível aplicar a migração:', error)
  process.exitCode = 1
} finally {
  await pool.end()
}

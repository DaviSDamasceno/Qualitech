import { randomBytes } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const envPath = resolve('.env')

try {
  const contents = await readFile(envPath, 'utf8')
  const lines = contents.split(/\r?\n/)
  const lineIndex = lines.findIndex((line) => line.trim().startsWith('PII_ENCRYPTION_KEY='))

  if (lineIndex !== -1) {
    const configuredKey = lines[lineIndex].slice(lines[lineIndex].indexOf('=') + 1).trim().replace(/^['"]|['"]$/g, '')
    if (/^[\da-f]{64}$/i.test(configuredKey)) {
      console.log('Chave de dados pessoais já configurada; nenhuma alteração foi feita.')
    } else {
      const key = randomBytes(32).toString('hex')
      lines[lineIndex] = `PII_ENCRYPTION_KEY=${key}`
      await writeFile(envPath, lines.join('\n'), 'utf8')
      console.log('Chave AES-256 gerada e atualizada no .env com sucesso.')
    }
  } else {
    const lineBreak = contents.endsWith('\n') ? '' : '\n'
    const key = randomBytes(32).toString('hex')
    await writeFile(envPath, `${contents}${lineBreak}PII_ENCRYPTION_KEY=${key}\n`, 'utf8')
    console.log('Chave AES-256 criada no .env com sucesso.')
  }
} catch (error) {
  console.error('Não foi possível configurar a chave de dados pessoais:', error instanceof Error ? error.message : 'erro desconhecido')
  process.exitCode = 1
}

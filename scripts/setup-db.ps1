# ==============================================================================
# QualiTech - Script de Inicialização e Configuração do Banco de Dados PostgreSQL
# ==============================================================================
param(
    [string]$DbPassword = "",
    [string]$PostgresSuperuser = "postgres",
    [string]$PostgresPort = "5432"
)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = "Stop"

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  QualiTech - Preparação do Banco de Dados PostgreSQL     " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

# 1. Localizar binários do PostgreSQL
$pgBin = "C:\Program Files\PostgreSQL\18\bin"
if (-not (Test-Path "$pgBin\psql.exe")) {
    $psqlCmd = Get-Command psql -ErrorAction SilentlyContinue
    if ($psqlCmd) {
        $pgBin = Split-Path $psqlCmd.Source
    } else {
        Write-Error "PostgreSQL não foi encontrado em 'C:\Program Files\PostgreSQL\18\bin' nem no PATH do sistema."
    }
}
$psql = Join-Path $pgBin "psql.exe"
Write-Host "[1/5] PostgreSQL encontrado em: $pgBin" -ForegroundColor Green

# 2. Verificar e iniciar o serviço do Windows
$serviceName = "postgresql-x64-18"
Write-Host "[2/5] Verificando serviço do PostgreSQL ($serviceName)..." -ForegroundColor Yellow

$service = Get-Service -Name $serviceName -ErrorAction SilentlyContinue
if ($service) {
    if ($service.Status -ne "Running") {
        Write-Host "O serviço $serviceName está parado. Tentando iniciar..." -ForegroundColor Yellow
        try {
            Start-Service -Name $serviceName -ErrorAction Stop
            Write-Host "Serviço $serviceName iniciado com sucesso!" -ForegroundColor Green
        } catch {
            Write-Host "AVISO: Não foi possível iniciar o serviço diretamente (exige privilégios de Administrador)." -ForegroundColor Red
            Write-Host "Por favor, abra um PowerShell como Administrador e execute: Start-Service $serviceName" -ForegroundColor Yellow
            Write-Host "Ou abra 'services.msc', encontre '$serviceName' e clique em 'Iniciar'." -ForegroundColor Yellow
            
            # Pergunta se deseja tentar elevar privilégios
            $elevate = Read-Host "Deseja que eu abra uma janela de Administrador para iniciar o serviço agora? (S/n)"
            if ($elevate -ne "n" -and $elevate -ne "N") {
                Start-Process powershell -Verb RunAs -ArgumentList "-NoExit", "-Command", "Start-Service $serviceName; Write-Host 'Serviço iniciado! Pode fechar esta janela.'; Start-Sleep -Seconds 3" -Wait
            }
        }
    } else {
        Write-Host "Serviço $serviceName já está em execução." -ForegroundColor Green
    }
} else {
    Write-Host "Serviço $serviceName não encontrado pelo nome padrão. Continuando teste de conexão na porta $PostgresPort..." -ForegroundColor Yellow
}

# 3. Escolher senha do usuário do banco
if (-not $DbPassword) {
    Write-Host ""
    Write-Host "Defina a senha que você deseja usar para o usuário 'qualitech' no PostgreSQL." -ForegroundColor Cyan
    Write-Host "Pressione ENTER para manter a senha padrão recomendada: 'qualitech_dev'" -ForegroundColor Gray
    $inputPassword = Read-Host "Senha para o banco (qualitech) [padrão: qualitech_dev]"
    if ([string]::IsNullOrWhiteSpace($inputPassword)) {
        $DbPassword = "qualitech_dev"
    } else {
        $DbPassword = $inputPassword
    }
}

Write-Host "[3/5] Usando senha para o usuário qualitech: $DbPassword" -ForegroundColor Green

# 4. Criar usuário e banco no PostgreSQL
Write-Host "[4/5] Criando usuário 'qualitech' e banco de dados 'qualitech'..." -ForegroundColor Yellow
Write-Host "Será solicitada a senha do superusuário '$PostgresSuperuser' definida na instalação do PostgreSQL." -ForegroundColor Gray

$sqlCommands = @"
DO `$do`$
BEGIN
   IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'qualitech') THEN
      CREATE ROLE qualitech WITH LOGIN PASSWORD '$DbPassword';
   ELSE
      ALTER ROLE qualitech WITH PASSWORD '$DbPassword';
   END IF;
END
`$do`$;

SELECT 'CREATE DATABASE qualitech OWNER qualitech'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'qualitech')\gexec

GRANT ALL PRIVILEGES ON DATABASE qualitech TO qualitech;
"@

$tempSql = Join-Path $env:TEMP "qualitech_init.sql"
Set-Content -Path $tempSql -Value $sqlCommands -Encoding UTF8

try {
    & $psql -h localhost -p $PostgresPort -U $PostgresSuperuser -d postgres -f $tempSql
    if ($LASTEXITCODE -ne 0) {
        throw "Erro ao executar comandos SQL via psql."
    }
    Write-Host "Usuário e banco 'qualitech' configurados com sucesso!" -ForegroundColor Green
} finally {
    if (Test-Path $tempSql) { Remove-Item $tempSql -Force }
}

# Atualizar .env com a senha escolhida
$envFile = Join-Path (Get-Location) ".env"
if (Test-Path $envFile) {
    $envContent = Get-Content $envFile -Raw
    $newDbUrl = "DATABASE_URL=postgres://qualitech:$DbPassword@localhost:$PostgresPort/qualitech"
    $envContent = [regex]::Replace($envContent, "DATABASE_URL=.*", $newDbUrl)
    $envContent = [regex]::Replace($envContent, "POSTGRES_PASSWORD=.*", "POSTGRES_PASSWORD=$DbPassword")
    Set-Content -Path $envFile -Value $envContent -Encoding UTF8
    Write-Host "Arquivo .env atualizado com as novas credenciais de banco!" -ForegroundColor Green
}

# 5. Executar migrações e seed
Write-Host "[5/5] Executando migrações de tabelas e criação do administrador inicial..." -ForegroundColor Yellow
npm run db:migrate
npm run db:seed

Write-Host ""
Write-Host "==========================================================" -ForegroundColor Green
Write-Host "  Tudo pronto! Você já pode iniciar o QualiTech com:      " -ForegroundColor Green
Write-Host "  npm run dev                                             " -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Green

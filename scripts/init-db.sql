-- Script para inicializar o usuário e o banco de dados do QualiTech no PostgreSQL

DO
$do$
BEGIN
   IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'qualitech') THEN
      CREATE ROLE qualitech WITH LOGIN PASSWORD 'qualitech_dev';
   ELSE
      ALTER ROLE qualitech WITH PASSWORD 'qualitech_dev';
   END IF;
END
$do$;

-- Cria a base se não existir
SELECT 'CREATE DATABASE qualitech OWNER qualitech'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'qualitech')\gexec

GRANT ALL PRIVILEGES ON DATABASE qualitech TO qualitech;

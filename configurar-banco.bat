@echo off
chcp 65001 > nul
title QualiTech - Configurador do Banco de Dados PostgreSQL

echo ==========================================================
echo   QualiTech - Configuracao do Banco de Dados PostgreSQL
echo ==========================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\setup-db.ps1"

echo.
pause

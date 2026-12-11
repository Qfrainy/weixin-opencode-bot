@echo off
rem 微信推送全局快捷命令（可把本文件复制到 PATH 里的任意目录，如 C:\Windows 或自定义 bin 目录）
cd /d %~dp0
node --import tsx src/notify.ts %*

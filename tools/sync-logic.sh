#!/usr/bin/env bash
# Salin mesin logika (satu sumber kebenaran) dari gas/Logic.gs ke UI lokal.
set -e
cd "$(dirname "$0")/.."
{ echo "/* DIBUAT OTOMATIS dari gas/Logic.gs — jangan diedit di sini. */"; cat gas/Logic.gs; } > www/js/logic.js
echo "logic.js disinkronkan"

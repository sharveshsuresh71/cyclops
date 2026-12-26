# CYCLOPS setup check (Windows PowerShell). Run from the CYCLOPS folder.
$ok = $true
$files = @("index.html","app.js","vendor\vision_bundle.mjs","vendor\wasm","vendor\three\build\three.module.js","vendor\face_landmarker.task")
foreach ($f in $files) {
  if (Test-Path $f) { Write-Host "[OK]      $f" -ForegroundColor Green }
  else { Write-Host "[MISSING] $f" -ForegroundColor Red; $ok = $false }
}
if (-not $ok) {
  Write-Host "`nFix the MISSING items. face_landmarker.task comes from the link in README.md." -ForegroundColor Yellow
} else {
  Write-Host "`nAll files present. Start with: python -m http.server 8000" -ForegroundColor Cyan
}

# Map goldfishkeepersimulator.com to this machine for local testing.
# Run in an elevated PowerShell window.

$Domain = "goldfishkeepersimulator.com"
$Ip = "127.0.0.1"
$HostsPath = "$env:SystemRoot\System32\drivers\etc\hosts"
$Marker = "# Goldfish Keeper Simulator local dev"
$Entry = "$Ip`t$Domain"

$content = Get-Content $HostsPath -Raw
if ($content -match [regex]::Escape($Domain)) {
  Write-Host "$Domain is already mapped in hosts."
} else {
  Add-Content -Path $HostsPath -Value "`n$Marker`n$Entry"
  Write-Host "Added: $Entry"
}

Write-Host ""
Write-Host "Start the game with: npm start"
Write-Host "Then open: http://${Domain}:3847"
Write-Host "Production URL: https://${Domain}"

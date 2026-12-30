$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
& .\build.ps1 -Test
$p=Start-Process -FilePath (Resolve-Path 'bin\Smoke.exe').Path -WindowStyle Hidden -PassThru
if (!$p.WaitForExit(75000)) { throw 'Timeout while waiting for the smoke test' }
if (Test-Path 'bin\result.log') { Get-Content 'bin\result.log' }
if ($p.ExitCode -ne 0) { throw "Smoke test failed ($($p.ExitCode))" }

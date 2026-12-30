param([switch]$Test)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$framework = Join-Path $env:windir 'Microsoft.NET\Framework64\v4.0.30319'
$version = '1.0.4443.33'
$hash = 'A570CB0767DB31C525040C4F889AA32CEDBD71FF92D5FC2E0E98B85F9530D44B'
New-Item -ItemType Directory -Force obj, bin | Out-Null
$zip = "obj\WebView2-$version.zip"
if (!(Test-Path -LiteralPath $zip)) {
    Invoke-WebRequest "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg" -OutFile $zip -UseBasicParsing
}
if ((Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash -ne $hash) { throw 'WebView2 SDK hash mismatch' }
$wv = "obj\WebView2-$version"
if (!(Test-Path "$wv\lib\net462\Microsoft.Web.WebView2.Wpf.dll")) {
    Expand-Archive -LiteralPath $zip -DestinationPath $wv -Force
}
$options = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/win32manifest:app.manifest','/win32icon:assets\app.ico')
foreach ($lib in 'WindowsBase','PresentationCore','PresentationFramework') { $options += "/r:$framework\WPF\$lib.dll" }
foreach ($lib in 'System.Xaml','System.Drawing','System.Web.Extensions','System.Windows.Forms','System.Core','System','System.Xml') { $options += "/r:$lib.dll" }
foreach ($name in 'Core','Wpf') {
    $lib = "Microsoft.Web.WebView2.$name.dll"
    $options += "/r:$wv\lib\net462\$lib", "/resource:$wv\lib\net462\$lib,$lib"
}
$options += "/resource:$wv\runtimes\win-x64\native\WebView2Loader.dll,WebView2Loader.dll"
foreach ($folder in 'assets','web','licenses') {
    foreach ($f in Get-ChildItem -File $folder) { $options += "/resource:$($f.FullName),$folder/$($f.Name)" }
}
$out = 'bin\Glass Explorer.exe'
if ($Test) {
    $out = 'bin\Smoke.exe'
    $options += '/define:TEST','tests\Smoke.cs','/resource:tests\smoke.js,web/smoke.js'
}
& "$framework\csc.exe" "/out:$out" @options 'src\*.cs'
if ($LASTEXITCODE -ne 0) { throw 'Compilation failed' }
Write-Output (Resolve-Path $out).Path


param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$atlasRoot = $PSScriptRoot
$atlasFrontend = Join-Path $atlasRoot 'src/frontend'
$atlasProject = Join-Path $atlasRoot 'src/backend/SystemAtlas.Api'
if (!(Test-Path (Join-Path $atlasFrontend 'node_modules/.bin/vite.cmd'))) {
    npm.cmd --prefix $atlasFrontend ci --no-audit --no-fund
    if ($LASTEXITCODE) { throw 'Frontend installation failed.' }
}
dotnet build $atlasProject -m:1
if ($LASTEXITCODE) { throw 'Backend build failed.' }
$atlasApi = Start-Process -FilePath dotnet -ArgumentList 'bin/Debug/net10.0/SystemAtlas.Api.dll', '--urls', 'http://127.0.0.1:5174' -WorkingDirectory $atlasProject -WindowStyle Hidden -PassThru
try {
    if (!$NoBrowser) {
        $atlasShell = (Get-Process -Id $PID).Path
        $atlasWait = 'for ($i = 0; $i -lt 100; $i++) { try { $r = Invoke-WebRequest http://127.0.0.1:5173/api/health -TimeoutSec 1; if ($r.StatusCode -eq 200) { Start-Process http://127.0.0.1:5173; break } } catch {} ; Start-Sleep -Milliseconds 250 }'
        $atlasEncoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($atlasWait))
        Start-Process -FilePath $atlasShell -ArgumentList '-NoProfile', '-EncodedCommand', $atlasEncoded -WindowStyle Hidden
    }
    npm.cmd --prefix $atlasFrontend run dev
} finally {
    if (!$atlasApi.HasExited) { Stop-Process -Id $atlasApi.Id }
}


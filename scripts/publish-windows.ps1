[CmdletBinding()]
param(
    [string] $OutputDirectory,
    [string] $NodeLicensePath,
    [string] $RuntimeFrameworkVersion,
    [switch] $SkipNpmCi
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$frontend = Join-Path $root 'src/frontend'
$desktop = Join-Path $root 'src/desktop/SystemAtlas.Desktop/SystemAtlas.Desktop.csproj'
if (!$OutputDirectory) { $OutputDirectory = Join-Path $root 'publish/windows-x64' }
$build = Join-Path $root ('.data/windows-build/' + [Guid]::NewGuid().ToString('N'))
$payload = Join-Path $build 'payload'
$analyzer = Join-Path $payload 'analyzer'
$packageModules = Join-Path $analyzer 'node_modules'
$staging = Join-Path $build 'publish'
$notices = Join-Path $payload 'licenses'
New-Item $packageModules,$notices -ItemType Directory -Force | Out-Null

$node = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$nodeVersion = & $node --version
if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v24\.' -or [version]($nodeVersion.TrimStart('v')) -lt [version]'24.15.0') {
    throw 'Use Windows x64 Node.js 24.15 or newer in the Node.js 24 series.'
}
$architecture = & $node -p 'process.arch'
if ($architecture -ne 'x64') { throw 'The bundled Node.js binary must be Windows x64.' }

if (!$NodeLicensePath) {
    $NodeLicensePath = Join-Path (Split-Path -Parent $node) 'LICENSE'
    if (!(Test-Path -LiteralPath $NodeLicensePath)) {
        $NodeLicensePath = Join-Path $build 'Node-LICENSE.txt'
        Invoke-WebRequest -UseBasicParsing "https://raw.githubusercontent.com/nodejs/node/$nodeVersion/LICENSE" -OutFile $NodeLicensePath
    }
}
Copy-Item -LiteralPath $NodeLicensePath -Destination (Join-Path $notices 'Node-LICENSE.txt')
Copy-Item -LiteralPath $node -Destination (Join-Path $analyzer 'node.exe')
$dotnet = (Get-Command dotnet.exe -CommandType Application | Select-Object -First 1).Source
foreach ($license in @('LICENSE.txt', 'ThirdPartyNotices.txt')) {
    $file = Join-Path (Split-Path -Parent $dotnet) $license
    if (Test-Path -LiteralPath $file) { Copy-Item -LiteralPath $file -Destination (Join-Path $notices ('dotnet-' + $license)) }
}

if (!$SkipNpmCi) {
    & npm.cmd --prefix $frontend ci --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
}
& npm.cmd --prefix $frontend run build
if ($LASTEXITCODE -ne 0) { throw 'The frontend build failed.' }

Copy-Item -LiteralPath (Join-Path $frontend 'dist') -Destination (Join-Path $payload 'wwwroot') -Recurse
foreach ($file in @('analyze.mjs', 'feature-navigation.mjs')) {
    Copy-Item -LiteralPath (Join-Path $frontend $file) -Destination $analyzer
}

$sourceModules = Join-Path $frontend 'node_modules'
foreach ($module in @('typescript', '@angular/compiler', 'tslib')) {
    $source = Join-Path $sourceModules $module
    if ($module -eq 'tslib' -and !(Test-Path -LiteralPath $source)) { continue }
    $destination = Join-Path $packageModules $module
    New-Item (Split-Path -Parent $destination) -ItemType Directory -Force | Out-Null
    Copy-Item -LiteralPath $source -Destination $destination -Recurse
}
foreach ($module in @('react', 'react-dom', 'scheduler', '@xyflow/react', '@xyflow/system', '@dagrejs/dagre', '@dagrejs/graphlib', 'lucide-react', 'zustand', 'classcat', 'internmap', 'd3-color', 'd3-dispatch', 'd3-drag', 'd3-ease', 'd3-interpolate', 'd3-selection', 'd3-timer', 'd3-transition', 'd3-zoom')) {
    $modulePath = Join-Path $sourceModules $module
    if (!(Test-Path -LiteralPath $modulePath)) { continue }
    foreach ($file in (Get-ChildItem -LiteralPath $modulePath -File | Where-Object Name -Match '^(license|notice|copying)')) {
        Copy-Item -LiteralPath $file.FullName -Destination (Join-Path $notices (($module -replace '[/@]', '-') + '-' + $file.Name))
    }
}

Add-Type -AssemblyName System.IO.Compression.FileSystem
$payloadFile = Join-Path $build 'payload.zip'
[IO.Compression.ZipFile]::CreateFromDirectory($payload, $payloadFile, [IO.Compression.CompressionLevel]::Optimal, $false)
$publishOptions = @(
    '-c', 'Release', '-r', 'win-x64', '--self-contained', 'true',
    '--artifacts-path', (Join-Path $build 'obj'), '--output', $staging, '-m:1',
    '-p:PublishSingleFile=true', '-p:IncludeAllContentForSelfExtract=true',
    '-p:EnableCompressionInSingleFile=true', '-p:DebugType=None', "-p:AtlasPayload=$payloadFile"
)
if ($RuntimeFrameworkVersion) { $publishOptions += "-p:RuntimeFrameworkVersion=$RuntimeFrameworkVersion" }
& dotnet publish $desktop @publishOptions
if ($LASTEXITCODE -ne 0) { throw 'The Windows publish failed.' }

$isolated = Join-Path $build 'single-file'
New-Item $isolated -ItemType Directory -Force | Out-Null
$exe = Join-Path $isolated 'SystemAtlas.exe'
Copy-Item -LiteralPath (Join-Path $staging 'SystemAtlas.exe') -Destination $exe
$report = Join-Path $build 'package-check.txt'
$check = Start-Process -FilePath $exe -ArgumentList '--check-package', ('"' + $report + '"') -WindowStyle Hidden -PassThru
if (!$check.WaitForExit(120000)) {
    Stop-Process -Id $check.Id
    throw 'The packaged executable did not finish its self-check within two minutes.'
}
if (Test-Path -LiteralPath $report) { Get-Content -LiteralPath $report }
if ($check.ExitCode -ne 0 -or !(Test-Path -LiteralPath $report)) { throw 'The packaged executable did not pass its self-check.' }

New-Item $OutputDirectory -ItemType Directory -Force | Out-Null
Copy-Item -LiteralPath $exe -Destination (Join-Path $OutputDirectory 'SystemAtlas.exe') -Force
Get-FileHash -LiteralPath (Join-Path $OutputDirectory 'SystemAtlas.exe') -Algorithm SHA256


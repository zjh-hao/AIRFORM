# Prepare the RGB-D backend, local scene assets and Windows launcher.
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Push-Location -LiteralPath $root
function Invoke-Checked([string]$program, [string[]]$arguments) {
    & $program @arguments
    if ($LASTEXITCODE -ne 0) { throw "$program failed with exit code $LASTEXITCODE" }
}
try {
    $python = Join-Path $root '.venv\Scripts\python.exe'
    if (!(Test-Path -LiteralPath $python)) {
        if ($env:AIRFORM_PYTHON) { Invoke-Checked $env:AIRFORM_PYTHON @('-m','venv','.venv') }
        else { Invoke-Checked 'py' @('-3.12','-m','venv','.venv') }
    }
    Invoke-Checked $python @('-c',"import sys,struct; assert sys.version_info[:2]==(3,12) and struct.calcsize('P')==8, 'Python 3.12 x64 required'")
    Invoke-Checked $python @('-m','pip','install','-r','requirements.txt')
    Invoke-Checked $python @('setup/fetch_assets.py')
    Invoke-Checked $python @('setup/prepare_astra_gpu.py')
    Invoke-Checked $python @('setup/fetch_sketch_models.py')
    if ($env:OPENNI2_REDIST64 -and (Test-Path -LiteralPath (Join-Path $env:OPENNI2_REDIST64 'OpenNI2.dll'))) {
        Set-Content -LiteralPath (Join-Path $root '.cache/openni2-runtime.txt') -Value $env:OPENNI2_REDIST64 -Encoding UTF8
    }
    foreach ($asset in @('AIRFORM.html','scene/index.html','scene/lake.html','scene/assets/airform-v11-ready.svg',
                         'scene/assets/airform.svg','scene/assets/menu/menu.css','scene/assets/menu/menu.js',
                         'scene/assets/menu/town.webp','scene/assets/menu/lake.webp',
                         'scene/src/main.js','scene/src/lake-main.js','scene/vendor/three-r170/build/three.module.js')) {
        if (!(Test-Path -LiteralPath (Join-Path $root $asset) -PathType Leaf)) { throw "Missing scene asset: $asset" }
    }
    Invoke-Checked $python @('backend/workshop_launcher.py','--register','--port','4297')
    Write-Host 'AIRFORM Astra Python is ready. Double-click AIRFORM.html.'
} finally { Pop-Location }

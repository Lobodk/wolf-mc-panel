param(
    [Parameter(Mandatory=$true)][string]$ServerDirectory,
    [string]$JavaHome=$env:JAVA_HOME
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $projectRoot 'src/panel/tools'
$source = Join-Path $tools 'telemetry-neoforge'
$artifact = Join-Path $tools 'lobodk-network-telemetry-wolfmc-1211.jar'
$javac = if ($JavaHome) { Join-Path $JavaHome 'bin/javac.exe' } else { (Get-Command javac.exe -ErrorAction Stop).Source }
$jar = if ($JavaHome) { Join-Path $JavaHome 'bin/jar.exe' } else { (Get-Command jar.exe -ErrorAction Stop).Source }
$libraries = Join-Path (Resolve-Path -LiteralPath $ServerDirectory).Path 'libraries'
$neoDirectory = Join-Path $libraries 'net/neoforged/neoforge'
$neoVersion = @(Get-ChildItem -LiteralPath $neoDirectory -Directory | Where-Object Name -Match '^21\.1\.\d+$')
if ($neoVersion.Count -ne 1) { throw 'Use an installed NeoForge 1.21.1 server with one NeoForge 21.1 version.' }
$base = @(Get-ChildItem -LiteralPath (Join-Path $libraries 'net/minecraft/server') -Recurse -Filter 'server-1.21.1-*-srg.jar')
if ($base.Count -ne 1) { throw 'The NeoForge installation must include the remapped Minecraft 1.21.1 server JAR.' }
$jars = @(Get-ChildItem -LiteralPath $libraries -Recurse -Filter '*.jar' | Where-Object FullName -NotMatch '[\\/]net[\\/]minecraft[\\/]server[\\/]')
$classpath = (@($jars.FullName) + @($base.FullName)) -join ';'
$build = Join-Path $projectRoot 'build/neoforge-telemetry'
$classes = Join-Path $build 'classes'
New-Item -ItemType Directory -Force -Path $classes | Out-Null
$argsFile = Join-Path $build 'javac.args'
function JavaArg([string]$value) { '"' + $value.Replace('\','/') + '"' }
$compilerArgs = @('--release', '21', '-encoding', 'UTF-8', '-proc:none', '-classpath', (JavaArg $classpath), '-d', (JavaArg $classes), (JavaArg (Join-Path $source 'PanelTelemetry.java')))
[IO.File]::WriteAllLines($argsFile,$compilerArgs,[Text.UTF8Encoding]::new($false))
& $javac "@$argsFile"
if ($LASTEXITCODE -ne 0) { throw 'Could not compile the NeoForge telemetry module.' }
& $jar --create --date=2026-01-01T00:00:00Z --file $artifact -C $classes wolfmc/panel/PanelTelemetry.class -C $source META-INF
if ($LASTEXITCODE -ne 0) { throw 'Could not package the NeoForge telemetry module.' }

param([string] $UpdateManifestUrl = $env:INKCHAT_UPDATE_MANIFEST_URL)

$ErrorActionPreference = 'Stop'
$env:JAVA_HOME = (Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot '.tools/jdk') -Directory | Select-Object -First 1).FullName
$env:ANDROID_HOME = Join-Path $PSScriptRoot '.tools/android-sdk'
$env:GRADLE_USER_HOME = Join-Path $PSScriptRoot '.tools/gradle-cache'
$gradleArgs = @('-p', $PSScriptRoot, ':app:assembleDebug', ':app:lintDebug')
if ($PSBoundParameters.ContainsKey('UpdateManifestUrl') -or $UpdateManifestUrl) {
    $gradleArgs += "-PinkchatUpdateManifestUrl=$UpdateManifestUrl"
}
& (Join-Path $PSScriptRoot '.tools/gradle-8.9/bin/gradle.bat') @gradleArgs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$outputDir = Join-Path $PSScriptRoot 'app/build/outputs/apk/debug'
$apk = Join-Path $outputDir 'app-debug.apk'
$buildTools = Join-Path $env:ANDROID_HOME 'build-tools/35.0.0'
& (Join-Path $buildTools 'apksigner.bat') verify $apk
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$badging = & (Join-Path $buildTools 'aapt.exe') dump badging $apk
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$package = $badging | Where-Object { $_ -like 'package:*' } | Select-Object -First 1
if ($package -notmatch "^package: name='app\.inkchat\.android' versionCode='(\d+)' versionName='([^']+)'") {
    throw 'Could not read the App version from the APK.'
}
$manifest = [ordered]@{
    versionCode = [long] $Matches[1]
    versionName = $Matches[2]
    apk = 'app-debug.apk'
    sha256 = (Get-FileHash -LiteralPath $apk -Algorithm SHA256).Hash.ToLowerInvariant()
}
[IO.File]::WriteAllText((Join-Path $outputDir 'update.json'), ($manifest | ConvertTo-Json))

$ErrorActionPreference = 'Stop'
$collectorRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$collectorData = Join-Path $collectorRoot 'data'
$collectorConfig = Join-Path $collectorData 'public-collector-config.dpapi'
$collectorPidFile = Join-Path $collectorData 'public-collector-process.json'
if (Test-Path -LiteralPath $collectorPidFile) {
  $collectorSaved = Get-Content -LiteralPath $collectorPidFile -Raw | ConvertFrom-Json
  $collectorExisting = Get-Process -Id $collectorSaved.processId -ErrorAction SilentlyContinue
  if ($collectorExisting -and $collectorExisting.StartTime.ToUniversalTime().Ticks -eq ([datetime]$collectorSaved.startedAt).ToUniversalTime().Ticks) {
    Write-Output 'Public collector is already running.'
    exit 0
  }
}
$collectorStage = 'configuration'
try {
  $collectorEncrypted = (Get-Content -LiteralPath $collectorConfig -Raw).Trim() | ConvertTo-SecureString
  $collectorBstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($collectorEncrypted)
  try { $collectorSettings = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($collectorBstr) | ConvertFrom-Json }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($collectorBstr) }
  foreach ($collectorKey in @('SCAN_BASE_URL','PUBLIC_COLLECTOR_TOKEN','SITES_API_TOKEN','PUBLIC_COLLECTOR_SOURCES')) {
    [Environment]::SetEnvironmentVariable($collectorKey, [string]$collectorSettings.$collectorKey, 'Process')
  }
  $collectorStage = 'runtime'
  $collectorNode = (Get-Command node.exe).Source
  $collectorStage = 'launch'
  $collectorProcess = Start-Process -FilePath $collectorNode -ArgumentList @('--import','tsx','scripts/public-collector.mjs') -WorkingDirectory $collectorRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $collectorData 'public-collector.log') -RedirectStandardError (Join-Path $collectorData 'public-collector.error.log')
  $collectorStage = 'process-record'
  @{processId=$collectorProcess.Id;startedAt=$collectorProcess.StartTime.ToUniversalTime().ToString('o')} | ConvertTo-Json | Set-Content -LiteralPath $collectorPidFile
  Write-Output ('Public collector started: process ' + $collectorProcess.Id)
} catch {
  Write-Output ('Public collector could not start during ' + $collectorStage + '. Check the protected local configuration and Node installation.')
  exit 1
} finally {
  foreach ($collectorKey in @('SCAN_BASE_URL','PUBLIC_COLLECTOR_TOKEN','SITES_API_TOKEN','PUBLIC_COLLECTOR_SOURCES')) { [Environment]::SetEnvironmentVariable($collectorKey,$null,'Process') }
  $collectorSettings=$null
}

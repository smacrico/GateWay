<#
.SYNOPSIS
  Zero-downtime Garmin Connect Personal API key validation & rotation helper for Windows.
.DESCRIPTION
  Reads the new key via Read-Host -AsSecureString (never lands in PowerShell history),
  validates POST /token exchange in memory BEFORE storing metadata, and reminds the user
  to revoke the previous key inside Garmin Connect Web after the next clean sync.
#>
param(
  [ValidateSet('global', 'cn')]
  [string]$Region = 'global',

  [ValidateSet(30, 90, 180, 365)]
  [int]$ExpiryDays = 90
)

$ErrorActionPreference = 'Stop'

$ApiHost = if ($Region -eq 'cn') {
  'https://personal.connectapi.garmin.cn'
} else {
  'https://personal.connectapi.garmin.com'
}
$TokenUrl = "$ApiHost/personalapitoken-service/personal-api/personal-api-key/token"

$SecureKey = Read-Host 'Paste new Garmin Personal API Key (input hidden)' -AsSecureString
$Bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($SecureKey)
try {
  $PlainKey = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($Bstr)
  if ([string]::IsNullOrWhiteSpace($PlainKey)) {
    throw 'Empty API key provided.'
  }

  Write-Host "Validating key against $TokenUrl ..."
  $Response = Invoke-RestMethod -Method Post -Uri $TokenUrl -Headers @{
    Authorization = "ApiKey $PlainKey"
  }

  if (-not $Response.access_token -and -not $Response.token -and $Response -isnot [string]) {
    throw 'Token exchange returned an unexpected payload shape. Verify against Swagger docs.'
  }

  # Compute non-secret 8-char fingerprint prefix
  $Sha = [System.Security.Cryptography.SHA256]::Create()
  $HashBytes = $Sha.ComputeHash([System.Text.Encoding]::UTF8.GetBytes($PlainKey))
  $Fingerprint = ([System.BitConverter]::ToString($HashBytes) -replace '-', '').Substring(0, 8).ToLower()
  $ExpiresAt = (Get-Date).ToUniversalTime().AddDays($ExpiryDays).ToString('o')

  # Store inside Windows Credential Manager (never commit to Git)
  cmdkey /generic:GateWay_GarminPersonalApiKey /user:garmin_personal /pass:$PlainKey | Out-Null

  Write-Host "Validated and stored in Windows Credential Manager."
  Write-Host "  Fingerprint prefix : $Fingerprint"
  Write-Host "  Expiry tier        : $ExpiryDays days"
  Write-Host "  Target expiry (UTC): $ExpiresAt"
  Write-Host "Next step: run one clean incremental sync, then revoke the previous key in Garmin Connect Web."
}
finally {
  [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($Bstr)
  $PlainKey = $null
}

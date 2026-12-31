# RKS HR MASTER - Tally Connector
# Run this on the computer / laptop where TallyPrime is open. It connects the RKS HR MASTER website to that TallyPrime.
#
# What it does, every few seconds:
#   1. Asks TallyPrime which companies are open (read only).
#   2. Asks the website for vouchers that a person queued with "Send to Tally".
#   3. Sends only those vouchers to TallyPrime and reports Tally's answer back to the website.
# It never sends anything by itself; nothing reaches Tally unless someone pressed "Send to Tally" on the website.
#
# Start (PowerShell, in the folder where this file is):
#   powershell -ExecutionPolicy Bypass -File .\tally-connector.ps1
# First start asks for the website address and the connector key (made on the website: Tally page > Tally Connector).
# They are saved in tally-connector.json next to this file. Close the window or press Ctrl+C to stop.
#
# TallyPrime must have its HTTP server on: F1 Help > Settings > Connectivity > "TallyPrime acts as" = Both / Server, port 9000.

param(
  [string]$Site,                    # e.g. https://rks-hr-master.vercel.app
  [string]$Key,                     # connector key from the website
  [string]$TallyUrl,                # default http://localhost:9000
  [int]$Seconds = 10,               # how often to check
  [switch]$Once,                    # check one time and stop (for testing)
  [switch]$Reset                    # forget the saved website / key and ask again
)

$ErrorActionPreference = "Stop"
$Version = "1.0"
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$ConfigFile = Join-Path $Here "tally-connector.json"

# ---------- settings ----------
$cfg = [ordered]@{ site = ""; key = ""; tallyUrl = "http://localhost:9000" }
$firstRun = $Reset -or -not (Test-Path $ConfigFile)
if (-not $firstRun) {
  $saved = Get-Content $ConfigFile -Raw | ConvertFrom-Json
  foreach ($k in @("site", "key", "tallyUrl")) { if ($saved.$k) { $cfg[$k] = $saved.$k } }
}
if ($Site) { $cfg.site = $Site }
if ($Key) { $cfg.key = $Key }
if ($TallyUrl) { $cfg.tallyUrl = $TallyUrl }
if (-not $cfg.site) { $cfg.site = (Read-Host "Website address (e.g. https://rks-hr-master.vercel.app)").Trim() }
if (-not $cfg.key) { $cfg.key = (Read-Host "Connector key (from website: Tally page > Tally Connector)").Trim() }
if ($firstRun -and -not $TallyUrl) {
  $t = (Read-Host "TallyPrime address [Enter = $($cfg.tallyUrl)]").Trim()
  if ($t) { $cfg.tallyUrl = $t }
}
$cfg.site = $cfg.site.TrimEnd("/")
if ($cfg.site -notmatch '^https?://') { $cfg.site = "https://" + $cfg.site }
$cfg | ConvertTo-Json | Set-Content -Encoding UTF8 $ConfigFile

$Endpoint = "$($cfg.site)/api/tally/connector"
$Utf8 = New-Object System.Text.UTF8Encoding($false)

function Write-Log([string]$msg, [string]$color = "Gray") {
  Write-Host ("[{0}] {1}" -f (Get-Date -Format "dd-MM HH:mm:ss"), $msg) -ForegroundColor $color
}

function Send-Tally([string]$xml) {
  $resp = Invoke-WebRequest -UseBasicParsing -Uri $cfg.tallyUrl -Method Post -Body $Utf8.GetBytes($xml) -ContentType "text/xml; charset=utf-8" -TimeoutSec 30
  return $resp.Content
}

function Call-Site($payload) {
  $json = $payload | ConvertTo-Json -Depth 6 -Compress
  $resp = Invoke-WebRequest -UseBasicParsing -Uri $Endpoint -Method Post -Body $Utf8.GetBytes($json) -ContentType "application/json; charset=utf-8" -Headers @{ "x-connector-key" = $cfg.key } -TimeoutSec 40
  return ($resp.Content | ConvertFrom-Json)
}

function Get-TallyInfo {
  $req = '<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>List of Companies</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="List of Companies" ISMODIFY="No"><TYPE>Company</TYPE><FETCH>NAME</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>'
  try {
    $text = Send-Tally $req
    $names = @([regex]::Matches($text, '<COMPANY NAME="([^"]+)"') | ForEach-Object { [System.Net.WebUtility]::HtmlDecode($_.Groups[1].Value) } | Select-Object -Unique)
    return @{ tallyOk = $true; tallyUrl = $cfg.tallyUrl; companies = $names; version = $Version; computer = $env:COMPUTERNAME }
  } catch {
    return @{ tallyOk = $false; tallyUrl = $cfg.tallyUrl; companies = @(); error = "TallyPrime not reachable at $($cfg.tallyUrl): $($_.Exception.Message)"; version = $Version; computer = $env:COMPUTERNAME }
  }
}

Write-Host ""
Write-Host "RKS HR MASTER - Tally Connector $Version" -ForegroundColor Yellow
Write-Host "Website : $($cfg.site)"
Write-Host "Tally   : $($cfg.tallyUrl)"
Write-Host "Keep this window open. Ctrl+C to stop."
Write-Host ""

$lastState = ""
while ($true) {
  try {
    $info = Get-TallyInfo
    $state = if ($info.tallyOk) { "Tally OK - companies open: " + (($info.companies) -join ", ") } else { $info.error }
    if ($state -ne $lastState) { Write-Log $state ($(if ($info.tallyOk) { "Green" } else { "Red" })); $lastState = $state }

    $poll = Call-Site @{ action = "poll"; info = $info }
    $list = @($poll.vouchers)
    if ($list.Count -gt 0) {
      Write-Log "$($list.Count) voucher(s) to send to Tally company '$($poll.tallyCompany)'" "Cyan"
      $results = @()
      foreach ($v in $list) {
        try {
          $answer = Send-Tally $v.xml
          $results += @{ id = $v.id; response = $answer }
          $ok = ($answer -match '<CREATED>[1-9]') -and ($answer -notmatch '<LINEERROR>')
          Write-Log ("  {0}  Rs.{1}  {2}" -f $v.number, $v.amount, $(if ($ok) { "sent" } else { "Tally error" })) ($(if ($ok) { "Green" } else { "Red" }))
        } catch {
          $results += @{ id = $v.id; error = "Could not reach TallyPrime: $($_.Exception.Message)" }
          Write-Log "  $($v.number) - Tally not reachable" "Red"
        }
      }
      $done = Call-Site @{ action = "result"; results = $results }
      foreach ($r in @($done.results)) { if (-not $r.ok) { Write-Log "  $($r.number): $($r.message)" "Red" } }
    }
  } catch {
    $msg = $_.Exception.Message
    if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 401) { $msg = "Connector key not accepted. Make a new key on the website and start again with -Reset." }
    Write-Log "Website problem: $msg" "Red"
  }
  if ($Once) { break }
  Start-Sleep -Seconds $Seconds
}

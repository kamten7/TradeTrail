param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('Start', 'Stop')]
    [string]$Action
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$runDirectory = Join-Path $projectRoot 'target/local-run'
$services = @(
    @{ Name = 'api'; Command = 'mvn.cmd spring-boot:run'; Ports = @(8080); Paths = @('/session') }
    @{ Name = 'web'; Command = 'npm.cmd --prefix frontend run dev'; Ports = @(5173, 5174, 5175);
       Paths = @('/api/customer/session', '/api/merchant/session', '/api/logistics/session') }
)

function Get-ManagedProcess($service) {
    $recordPath = Join-Path $runDirectory ($service.Name + '.json')
    if (-not (Test-Path -LiteralPath $recordPath)) { return }

    $record = Get-Content -LiteralPath $recordPath -Raw | ConvertFrom-Json
    $process = Get-Process -Id $record.ProcessId -ErrorAction SilentlyContinue
    if ($process -and $process.ProcessName -eq 'cmd' -and
            $process.StartTime.ToUniversalTime().Ticks.ToString() -ceq $record.StartTicks) {
        return $process
    }
}

function Stop-ManagedService($service) {
    $process = Get-ManagedProcess $service
    if ($process) {
        & taskkill.exe /PID $process.Id /T /F
        if ($LASTEXITCODE -ne 0 -and (Get-ManagedProcess $service)) {
            throw "Could not stop TradeTrail $($service.Name)."
        }
    }
    $recordPath = Join-Path $runDirectory ($service.Name + '.json')
    if (Test-Path -LiteralPath $recordPath) { Remove-Item -LiteralPath $recordPath }
}

function Wait-ForService($service, $process) {
    $deadline = (Get-Date).AddSeconds(90)
    do {
        if ($process.HasExited) { break }
        $ready = $true
        for ($i = 0; $i -lt $service.Ports.Count; $i++) {
            $url = "http://127.0.0.1:$($service.Ports[$i])$($service.Paths[$i])"
            try {
                $check = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 2
                if ($check.StatusCode -ne 200) { $ready = $false }
            } catch {
                $ready = $false
            }
        }
        if ($ready) { return }
        Start-Sleep -Seconds 1
    } while ((Get-Date) -lt $deadline)
    $outputLog = Join-Path $runDirectory ($service.Name + '.log')
    $errorLog = Join-Path $runDirectory ($service.Name + '.err.log')
    throw "TradeTrail $($service.Name) did not become ready. Check $outputLog and $errorLog."
}

function Assert-FrontendDependencies {
    $installPrefixes = @('frontend', 'frontend/customer', 'frontend/merchant')
    $packages = @('vite', 'vue', 'vue')
    $missingCommands = for ($i = 0; $i -lt $installPrefixes.Count; $i++) {
        $prefix = $installPrefixes[$i]
        if (-not (Test-Path -LiteralPath "$prefix/node_modules/$($packages[$i])/package.json")) {
            "npm ci --prefix $prefix"
        }
    }
    if ($missingCommands) {
        throw "Install the missing frontend dependencies from the project root first:`n$($missingCommands -join "`n")"
    }
}

Push-Location -LiteralPath $projectRoot
$locked = $null
$started = @()
try {
    New-Item -ItemType Directory -Path $runDirectory -Force | Out-Null
    $lockPath = Join-Path $runDirectory 'launcher.lock'
    $locked = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None')

    if ($Action -eq 'Stop') {
        foreach ($service in $services) { Stop-ManagedService $service }
        Write-Host 'TradeTrail local app stopped. MySQL stays running.'
        return
    }

    Get-Command docker.exe, mvn.cmd, npm.cmd -ErrorAction Stop | Out-Null
    Assert-FrontendDependencies
    $listeners = [Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
    foreach ($service in $services) {
        if (Get-ManagedProcess $service) { continue }
        $occupied = @($listeners | Where-Object { $_.Port -in $service.Ports } |
            Select-Object -ExpandProperty Port -Unique)
        if ($occupied.Count) {
            throw "Ports already in use: $($occupied -join ', '). Stop their existing services manually or use their current URLs."
        }
    }

    & docker.exe compose up -d --wait mysql
    if ($LASTEXITCODE -ne 0) { throw 'MySQL did not start. Check Docker Desktop and Compose output.' }

    foreach ($service in $services) {
        $process = Get-ManagedProcess $service
        if (-not $process) {
            $process = Start-Process -FilePath $env:ComSpec -ArgumentList "/d /c $($service.Command)" `
                -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru `
                -RedirectStandardOutput (Join-Path $runDirectory ($service.Name + '.log')) `
                -RedirectStandardError (Join-Path $runDirectory ($service.Name + '.err.log'))
            @{
                ProcessId = $process.Id
                StartTicks = $process.StartTime.ToUniversalTime().Ticks.ToString()
            } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $runDirectory ($service.Name + '.json'))
            $started += $service
        }
        Wait-ForService $service $process
    }

    Write-Host 'Customer   http://127.0.0.1:5173/'
    Write-Host 'Merchant   http://127.0.0.1:5174/'
    Write-Host 'Logistics  http://127.0.0.1:5175/'
    Write-Host "Logs: $runDirectory"
} catch {
    foreach ($service in $started) {
        try { Stop-ManagedService $service } catch { Write-Warning $_ }
    }
    throw
} finally {
    if ($locked) { $locked.Dispose() }
    Pop-Location
}

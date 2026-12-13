<#
RonnyHub on a Windows PC (Docker Desktop, WSL 2 engine).

The justfile calls this script; run `just` to see the commands. It does what
the Makefile does on Ubuntu, with Windows tools. Written for Windows
PowerShell 5.1, which every Windows 10/11 PC has.

It never installs anything and never changes Windows settings. Missing
prerequisites are reported with the command that would install them.
#>
param(
    [Parameter(Position = 0)]
    [string]$Command = 'help'
)

$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
Set-Location $Root

# Containers `just up` starts; Guacamole is left out (no RDP server on Windows Home).
$Containers = @('scp-proxy', 'scp-frontend', 'scp-backend', 'scp-terminal', 'scp-portainer', 'scp-moonlight-web')

function Write-Ok([string]$Text) { Write-Host "  ok    $Text" -ForegroundColor Green }
function Write-Warn([string]$Text) { Write-Host "  warn  $Text" -ForegroundColor Yellow }
function Write-Fail([string]$Text) { Write-Host "  fail  $Text" -ForegroundColor Red }
function Write-Hint([string]$Text) { Write-Host "        $Text" }

function Stop-WithError([string]$Text) {
    Write-Host $Text -ForegroundColor Red
    exit 1
}

# Runs docker with the given arguments and stops the script if it fails.
function Invoke-Docker([string[]]$Arguments) {
    & docker @Arguments
    if ($LASTEXITCODE -ne 0) { Stop-WithError "docker $($Arguments -join ' ') failed (exit code $LASTEXITCODE)." }
}

function Read-DotEnv {
    $values = @{}
    if (Test-Path .env) {
        foreach ($line in Get-Content .env) {
            if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { $values[$Matches[1]] = $Matches[2].Trim() }
        }
    }
    return $values
}

# Same as `make env`: create .env once with a random database password.
function New-DotEnv {
    if (Test-Path .env) { return }
    $chars = [char[]]'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $password = -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
    $text = (Get-Content .env.example -Raw) -replace '(?m)^POSTGRES_PASSWORD=.*$', "POSTGRES_PASSWORD=$password"
    $text += @'

# Windows only (just up). Leave empty to detect them from Windows each time.
# TZ: IANA time zone for the Network page, e.g. Europe/Stockholm.
# STREAM_HOST_IP: the PC address Moonlight-Web gives the browser for video.
# NETMON_GATEWAY: the home router the Network page pings.
TZ=
STREAM_HOST_IP=
NETMON_GATEWAY=
'@
    [System.IO.File]::WriteAllText((Join-Path $Root '.env'), $text.Replace("`r`n", "`n"))
    Write-Host 'Created .env with a random POSTGRES_PASSWORD.'
}

# The network adapter that has the default route: the PC's LAN address and the router.
function Get-LanRoute {
    $config = Get-NetIPConfiguration -ErrorAction SilentlyContinue |
        Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } |
        Sort-Object { $_.IPv4DefaultGateway.RouteMetric + $_.NetIPv4Interface.InterfaceMetric } |
        Select-Object -First 1
    if (-not $config) { return $null }
    return [pscustomobject]@{
        Address = @($config.IPv4Address)[0].IPAddress
        Gateway = @($config.IPv4DefaultGateway)[0].NextHop
    }
}

# Windows time zone names are not IANA names, and Windows PowerShell 5.1 cannot
# convert them. Common ones are listed here; set TZ in .env for any other.
function Get-IanaTimeZone {
    $map = @{
        'W. Europe Standard Time'          = 'Europe/Berlin'
        'Central Europe Standard Time'     = 'Europe/Budapest'
        'Central European Standard Time'   = 'Europe/Warsaw'
        'Romance Standard Time'            = 'Europe/Paris'
        'GMT Standard Time'                = 'Europe/London'
        'FLE Standard Time'                = 'Europe/Helsinki'
        'E. Europe Standard Time'          = 'Europe/Chisinau'
        'GTB Standard Time'                = 'Europe/Bucharest'
        'Russian Standard Time'            = 'Europe/Moscow'
        'Eastern Standard Time'            = 'America/New_York'
        'Central Standard Time'            = 'America/Chicago'
        'Mountain Standard Time'           = 'America/Denver'
        'Pacific Standard Time'            = 'America/Los_Angeles'
        'SE Asia Standard Time'            = 'Asia/Bangkok'
        'China Standard Time'              = 'Asia/Shanghai'
        'Tokyo Standard Time'              = 'Asia/Tokyo'
        'AUS Eastern Standard Time'        = 'Australia/Sydney'
        'UTC'                              = 'UTC'
    }
    $id = (Get-TimeZone).Id
    if ($map.ContainsKey($id)) { return $map[$id] }
    Write-Warn "Windows time zone '$id' is not in the list; the Network page uses UTC. Set TZ in .env (e.g. TZ=Europe/Stockholm)."
    return 'UTC'
}

function Test-NvidiaGpu {
    if (-not (Get-Command nvidia-smi -ErrorAction SilentlyContinue)) { return $false }
    & nvidia-smi -L *> $null
    return ($LASTEXITCODE -eq 0)
}

# Values Compose reads from the environment. A value set in .env always wins.
function Set-ComposeEnvironment {
    $envFile = Read-DotEnv
    $route = Get-LanRoute

    $env:APP_VERSION = (Get-Content VERSION -ErrorAction SilentlyContinue | Select-Object -First 1)
    $env:TZ = if ($envFile['TZ']) { $envFile['TZ'] } else { Get-IanaTimeZone }
    if ($envFile['STREAM_HOST_IP']) { $env:STREAM_HOST_IP = $envFile['STREAM_HOST_IP'] }
    elseif ($route) { $env:STREAM_HOST_IP = $route.Address }
    else { Write-Warn 'No network with a default route; Moonlight-Web video only works on this PC.' }
    if ($envFile['NETMON_GATEWAY']) { $env:NETMON_GATEWAY = $envFile['NETMON_GATEWAY'] }
    elseif ($route) { $env:NETMON_GATEWAY = $route.Gateway }
}

function Get-ComposeArgs([switch]$Lite) {
    $files = @('compose', '-f', 'docker-compose.yml', '-f', 'docker-compose.windows.yml')
    if (Test-NvidiaGpu) { $files += @('-f', 'docker-compose.windows-gpu.yml') }
    if (-not $Lite) { $files += @('--profile', 'stream') }
    return $files
}

function Assert-Docker {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
        Stop-WithError ("Docker is required. Install Docker Desktop, then retry:`n" +
            '  winget install -e --id Docker.DockerDesktop')
    }
    & docker info *> $null
    if ($LASTEXITCODE -ne 0) {
        Stop-WithError ("Docker Desktop is installed but not running. Start it from the Start menu " +
            "(or: Start-Process 'C:\Program Files\Docker\Docker\Docker Desktop.exe'), wait until it says " +
            'Engine running, and retry.')
    }
}

function Initialize-Project {
    Assert-Docker
    New-DotEnv
    # Bind-mount sources must exist before Compose starts.
    New-Item -ItemType Directory -Force (Join-Path $Root 'data\steam-control') | Out-Null
    if ((Read-DotEnv)['POSTGRES_PASSWORD'] -like 'replace-with*') { Write-Warn 'POSTGRES_PASSWORD in .env is still the example value.' }
    Set-ComposeEnvironment
}

function Show-Urls {
    $envFile = Read-DotEnv
    $port = if ($envFile['DASHBOARD_HTTP_PORT']) { $envFile['DASHBOARD_HTTP_PORT'] } else { '8080' }
    $route = Get-LanRoute
    $ip = if ($route) { $route.Address } else { 'localhost' }
    Write-Host ''
    Write-Host 'RonnyHub is running.'
    Write-Host ''
    Write-Host "  Dashboard:       http://${ip}:$port"
    Write-Host "  Terminal:        http://${ip}:$port/#terminal"
    $stream = (& docker inspect -f '{{.State.Running}}' scp-moonlight-web 2>$null)
    if ($stream -eq 'true') {
        Write-Host "  Remote desktop:  http://${ip}:$port/#remote  (Moonlight-Web; needs Sunshine on this PC)"
    } else {
        Write-Host '  Remote desktop:  off (lite mode). just up turns it back on.'
    }
    Write-Host ''
    Write-Host "Run 'just doctor' to check SSH, Sunshine, and start-at-login."
}

function Invoke-Up {
    Initialize-Project
    $compose = Get-ComposeArgs
    Invoke-Docker ($compose + @('up', '-d', '--build', '--remove-orphans', '--wait', '--wait-timeout', '180'))
    Show-Urls
    Write-Host ''
    Invoke-Doctor -Quiet
}

function Invoke-UpLite {
    Initialize-Project
    & docker compose -f docker-compose.yml -f docker-compose.windows.yml --profile stream stop moonlight-web *> $null
    Invoke-Docker ((Get-ComposeArgs -Lite) + @('up', '-d', '--build', '--wait', '--wait-timeout', '180'))
    Show-Urls
}

function Invoke-Down {
    Assert-Docker
    Set-ComposeEnvironment
    # Includes the Guacamole profile too, in case it was started by hand.
    Invoke-Docker ((Get-ComposeArgs) + @('--profile', 'remote', 'down'))
}

function Invoke-Refresh {
    Initialize-Project
    $compose = Get-ComposeArgs
    Invoke-Docker ($compose + @('up', '-d', '--build', '--force-recreate', '--wait', '--wait-timeout', '180',
            'frontend', 'backend', 'terminal', 'reverse-proxy'))
    Invoke-Docker ($compose + @('up', '-d', '--wait', '--wait-timeout', '180'))
    Write-Host 'Refresh complete. Hard-refresh the browser if an old asset is still cached.'
}

function Invoke-Test {
    Initialize-Project
    $tests = (Join-Path $Root 'backend\tests') + ':/app/tests:ro'
    Invoke-Docker ((Get-ComposeArgs) + @('run', '--rm', '--build', '--no-deps', '-v', $tests,
            'backend', 'python', '-m', 'unittest', 'discover', '-s', 'tests', '-v'))
    Invoke-Docker @('build', '--quiet', '--target', 'build', '-t', 'scp-frontend-test', './frontend')
    Invoke-Docker @('run', '--rm', 'scp-frontend-test', 'npm', 'test')
}

# Read-only checks, like `make doctor`. -Quiet is the short version `just up` prints.
function Invoke-Doctor([switch]$Quiet) {
    Write-Host 'Windows host checks'

    $dockerOk = $false
    if (Get-Command docker -ErrorAction SilentlyContinue) {
        & docker info *> $null
        $dockerOk = ($LASTEXITCODE -eq 0)
    }
    if ($dockerOk) { Write-Ok 'Docker Desktop is running' } else { Write-Fail 'Docker Desktop is not running' }

    $settings = Join-Path $env:APPDATA 'Docker\settings-store.json'
    if (-not (Test-Path $settings)) { $settings = Join-Path $env:APPDATA 'Docker\settings.json' }
    $autoStart = $null
    if (Test-Path $settings) { $autoStart = (Get-Content $settings -Raw | ConvertFrom-Json).AutoStart }
    if ($autoStart -eq $true) {
        Write-Ok 'Docker Desktop starts when you sign in to Windows'
    } else {
        Write-Warn 'Docker Desktop does not start at sign-in, so RonnyHub stays off after a reboot'
        Write-Hint 'Docker Desktop > Settings > General > "Start Docker Desktop when you sign in"'
    }

    if ($dockerOk -and -not $Quiet) {
        foreach ($name in $Containers) {
            $state = (& docker inspect -f '{{.State.Status}} {{.HostConfig.RestartPolicy.Name}}' $name 2>$null)
            if (-not $state) { Write-Fail "$name does not exist (run: just up)"; continue }
            $status, $policy = $state -split ' '
            if ($status -eq 'running' -and $policy -eq 'unless-stopped') { Write-Ok "$name is running and restarts after a reboot" }
            elseif ($status -eq 'running') { Write-Warn "$name is running, restart policy '$policy'" }
            else { Write-Fail "$name is $status (run: just up)" }
        }
    }

    $sshd = Get-Service sshd -ErrorAction SilentlyContinue
    if (-not $sshd) {
        Write-Fail 'OpenSSH Server is not installed, so the Terminal page cannot log in'
        Write-Hint 'Admin PowerShell: Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0'
    } elseif ($sshd.Status -ne 'Running' -or $sshd.StartType -ne 'Automatic') {
        Write-Fail "OpenSSH Server is $($sshd.Status), start type $($sshd.StartType); the Terminal page needs it running"
        Write-Hint 'Admin PowerShell: Start-Service sshd; Set-Service sshd -StartupType Automatic'
    } else {
        Write-Ok 'OpenSSH Server is running and starts at boot (Terminal page)'
    }

    $sunshine = Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -like '*Sunshine*' } | Select-Object -First 1
    if (-not $sunshine) {
        Write-Fail 'Sunshine is not installed, so the Remote Desktop page has nothing to show'
        Write-Hint 'winget install -e --id LizardByte.Sunshine'
    } elseif ($sunshine.Status -ne 'Running') {
        Write-Fail "Sunshine service '$($sunshine.Name)' is $($sunshine.Status)"
        Write-Hint "Admin PowerShell: Start-Service $($sunshine.Name)"
    } else {
        Write-Ok 'Sunshine is running; pair it at /stream/ and set its login at https://localhost:47990'
    }

    if (Test-NvidiaGpu) { Write-Ok 'NVIDIA GPU found; the Status page shows its card' }
    else { Write-Warn 'nvidia-smi does not answer; the Status page shows no GPU card' }

    if (-not $Quiet) {
        Write-Host ''
        Write-Host 'Known limits on Windows: Guacamole is off (Windows Home has no RDP server),'
        Write-Host 'Steam control and the host setup steps are Ubuntu only, and CPU/RAM/processes'
        Write-Host "on the Status page describe Docker Desktop's VM, not all of Windows."
    }
}

function Show-Help {
    Write-Host 'RonnyHub on Windows. Use it through just:'
    Write-Host ''
    Write-Host '  just up        Start everything, then check this PC'
    Write-Host '  just up-lite   Start everything except the Moonlight-Web stream'
    Write-Host '  just down      Stop everything (keeps all data)'
    Write-Host '  just status    Show containers'
    Write-Host '  just logs      Follow logs'
    Write-Host '  just doctor    Check Docker, SSH, Sunshine, GPU, and start-at-login'
    Write-Host '  just refresh   Rebuild and recreate the dashboard containers'
    Write-Host '  just restart   Restart all containers'
    Write-Host '  just build     Rebuild images'
    Write-Host '  just test      Run backend and frontend tests in containers'
    Write-Host '  just urls      Print the addresses again'
}

switch ($Command) {
    'up' { Invoke-Up }
    'up-lite' { Invoke-UpLite }
    'down' { Invoke-Down }
    'status' { Assert-Docker; Set-ComposeEnvironment; Invoke-Docker ((Get-ComposeArgs) + @('ps')) }
    'logs' { Assert-Docker; Set-ComposeEnvironment; Invoke-Docker ((Get-ComposeArgs) + @('logs', '-f', '--tail=200')) }
    'restart' { Assert-Docker; Set-ComposeEnvironment; Invoke-Docker ((Get-ComposeArgs) + @('restart')) }
    'build' { Initialize-Project; Invoke-Docker ((Get-ComposeArgs) + @('build')) }
    'refresh' { Invoke-Refresh }
    'test' { Invoke-Test }
    'doctor' { Invoke-Doctor }
    'urls' { Show-Urls }
    'help' { Show-Help }
    default { Write-Host "Unknown command '$Command'."; Show-Help; exit 1 }
}

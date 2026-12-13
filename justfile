# RonnyHub on Windows (windows branch). Install just once:
#   winget install -e --id Casey.Just
# then run `just` in this folder to see the commands. On Ubuntu, use make.
#
# Every recipe calls scripts/windows/ronnyhub.ps1, which holds the logic.

set windows-shell := ["powershell.exe", "-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command"]

hub := "& ./scripts/windows/ronnyhub.ps1"

# Show these commands
default:
    @just --list --unsorted

# Start everything (dashboard, terminal, Moonlight-Web), then check this PC
up:
    @{{hub}} up

# Start everything except the Moonlight-Web stream; stops it if running
up-lite:
    @{{hub}} up-lite

# Stop everything (keeps all data)
down:
    @{{hub}} down

# Show container status
status:
    @{{hub}} status

# Follow logs
logs:
    @{{hub}} logs

# Check Docker Desktop, SSH server, Sunshine, GPU, and start-at-login
doctor:
    @{{hub}} doctor

# Rebuild and force-recreate the dashboard containers (after git pull)
refresh:
    @{{hub}} refresh

# Restart all containers
restart:
    @{{hub}} restart

# Rebuild images
build:
    @{{hub}} build

# Run backend and frontend tests in containers
test:
    @{{hub}} test

# Print the dashboard addresses
urls:
    @{{hub}} urls

from __future__ import annotations

import os
from typing import Any

import docker
from docker.errors import DockerException, NotFound
from fastapi import HTTPException, status

from .models import AppContainer, AppPort, AppStatus, DockerContainerInfo


def get_client() -> docker.DockerClient:
    try:
        return docker.from_env(timeout=4)
    except DockerException as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Docker is unavailable") from exc


def docker_available() -> bool:
    try:
        client = get_client()
        client.ping()
        return True
    except Exception:
        return False


def _container_info(container: Any, allowed: set[str]) -> DockerContainerInfo:
    attrs = container.attrs
    config = attrs.get("Config", {})
    state = attrs.get("State", {})
    image = config.get("Image") or ", ".join(container.image.tags) or container.short_id
    return DockerContainerInfo(
        name=container.name,
        image=image,
        status=container.status,
        state=state.get("Status", container.status),
        created=attrs.get("Created"),
        ports=attrs.get("NetworkSettings", {}).get("Ports", {}) or {},
        can_manage=container.name in allowed,
    )


def list_containers(allowed_containers: list[str]) -> list[DockerContainerInfo]:
    allowed = set(allowed_containers)
    client = get_client()
    try:
        containers = client.containers.list(all=True)
    except DockerException as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Unable to list containers") from exc
    return sorted((_container_info(container, allowed) for container in containers), key=lambda item: item.name)


def get_container_state(name: str) -> str:
    client = get_client()
    try:
        container = client.containers.get(name)
        container.reload()
        return str(container.attrs.get("State", {}).get("Status", container.status))
    except NotFound:
        return "not_found"
    except DockerException:
        return "unknown"


def control_container(name: str, action: str, allowed_containers: list[str]) -> DockerContainerInfo:
    if name not in set(allowed_containers):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Container is not allowlisted")

    client = get_client()
    try:
        container = client.containers.get(name)
    except NotFound as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Container not found") from exc

    try:
        if action == "start":
            container.start()
        elif action == "stop":
            container.stop(timeout=10)
        elif action == "restart":
            container.restart(timeout=10)
        else:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported action")
        container.reload()
    except DockerException as exc:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Docker action failed: {exc}") from exc

    return _container_info(container, set(allowed_containers))



COMPOSE_PROJECT = "com.docker.compose.project"


def group_apps(containers: list[dict[str, Any]], own_project: str, allowed: frozenset[str] | set[str] = frozenset()) -> list[AppStatus]:
    """Group containers into applications: one per Compose project, and one
    per container started without Compose. Read-only status, so new
    applications show up without any configuration."""
    groups: dict[str, list[dict[str, Any]]] = {}
    for item in containers:
        project = (item.get("labels") or {}).get(COMPOSE_PROJECT)
        if project and project == own_project:
            continue
        groups.setdefault(project or item["name"], []).append(item)

    apps = []
    for name, items in groups.items():
        members = [
            AppContainer(
                name=item["name"],
                service=(item.get("labels") or {}).get("com.docker.compose.service", item["name"]),
                state=item["state"],
                health=item.get("health"),
            )
            for item in sorted(items, key=lambda entry: entry["name"])
        ]
        running = sum(member.state == "running" for member in members)
        ports: dict[int, AppPort] = {}
        for item in items:
            if item["state"] != "running":
                continue
            for container_port, bindings in (item.get("ports") or {}).items():
                if not container_port.endswith("/tcp"):
                    continue
                for binding in bindings or []:
                    host_port = int(binding.get("HostPort") or 0)
                    if host_port and host_port not in ports:
                        ports[host_port] = AppPort(port=host_port, host_ip=binding.get("HostIp") or "", container_port=container_port)
        apps.append(
            AppStatus(
                id=name,
                name=name,
                status="running" if running == len(members) else "partial" if running else "stopped",
                running=running,
                containers=members,
                ports=sorted(ports.values(), key=lambda port: port.port),
                can_manage=all(member.name in allowed for member in members),
            )
        )
    order = {"running": 0, "partial": 1, "stopped": 2}
    return sorted(apps, key=lambda app: (order[app.status], app.name.lower()))


def container_apps() -> dict[str, tuple[str, str]]:
    """Map each running container's full id to (app name, container name),
    where the app is its Compose project. Empty when Docker is unavailable."""
    try:
        containers = get_client().containers.list()
    except (DockerException, HTTPException):
        return {}
    result = {}
    for container in containers:
        labels = container.attrs.get("Config", {}).get("Labels") or {}
        result[container.id] = (labels.get(COMPOSE_PROJECT) or container.name, container.name)
    return result


def list_apps(allowed_containers: list[str] | None = None) -> list[AppStatus]:
    client = get_client()
    try:
        containers = client.containers.list(all=True)
    except DockerException as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Unable to list containers") from exc
    items = []
    for container in containers:
        attrs = container.attrs
        state = attrs.get("State", {})
        items.append(
            {
                "name": container.name,
                "labels": attrs.get("Config", {}).get("Labels") or {},
                "state": state.get("Status", container.status),
                "health": (state.get("Health") or {}).get("Status"),
                "ports": attrs.get("NetworkSettings", {}).get("Ports") or {},
            }
        )
    return group_apps(items, os.environ.get("COMPOSE_PROJECT_NAME", "server-control-panel"), set(allowed_containers or []))


def find_app(name: str, allowed_containers: list[str]) -> AppStatus:
    for app in list_apps(allowed_containers):
        if app.name == name:
            return app
    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Application not found")


def control_app(name: str, action: str, allowed_containers: list[str]) -> AppStatus:
    """Start, stop, or restart every container of an allowlisted application."""
    if action not in ("start", "stop", "restart"):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Unsupported action")
    app = find_app(name, allowed_containers)
    if not app.can_manage:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Application is not allowlisted")
    # Keep going past a broken container (e.g. a leftover whose network was
    # deleted), so one stale container cannot keep the whole website down.
    problems = []
    for container in app.containers:
        try:
            control_container(container.name, action, allowed_containers)
        except HTTPException as exc:
            problems.append(f"{container.name}: {_short_reason(str(exc.detail))}")
    if problems and len(problems) == len(app.containers):
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Could not {action} {name}: " + "; ".join(problems))
    result = find_app(name, allowed_containers)
    result.problems = problems
    return result


def _short_reason(detail: str) -> str:
    """Docker's own explanation, without the API URL around it."""
    start, end = detail.find('("'), detail.rfind('")')
    return detail[start + 2 : end] if start != -1 and end > start else detail

"""Live updates. Viewers only listen; every change arrives through the normal API.

Held in memory, so the API must run as ONE process. To run more, put Redis pub/sub behind publish().
"""

import asyncio
from collections import defaultdict

from fastapi import WebSocket


class Hub:
    def __init__(self):
        self._rooms: dict[str, set[WebSocket]] = defaultdict(set)

    def join(self, topic: str, ws: WebSocket) -> None:
        self._rooms[topic].add(ws)

    def leave(self, topic: str, ws: WebSocket) -> None:
        self._rooms[topic].discard(ws)
        if not self._rooms[topic]:
            del self._rooms[topic]

    async def publish(self, topic: str, message: dict) -> None:
        async def send(ws: WebSocket):
            try:
                await asyncio.wait_for(ws.send_json(message), 5)
            except Exception:  # a dead or stuck viewer must not hold up the others
                self._rooms.get(topic, set()).discard(ws)

        await asyncio.gather(*(send(ws) for ws in list(self._rooms.get(topic, ()))))


hub = Hub()

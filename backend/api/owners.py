"""Who owns each thread: `user:<id>` or `guest:<uuid>` (see api/auth.py).

Checkpoints carry no owner, so ownership is a record of its own in the
`threads` collection, written when a thread's first message is sent (minting an
id writes nothing). Every message refreshes `used_at`, and a TTL index on it
expires the record after the same `CHECKPOINT_TTL_DAYS` as the checkpoints, so
a thread kept in use keeps its owner.

Mirrors app/checkpointer.py's fallback: with `MONGODB_URI` unset or Atlas
unreachable at startup, records are kept in memory until the next restart.
"""

import logging
from contextlib import asynccontextmanager
from datetime import UTC, datetime

from pymongo import AsyncMongoClient, ReturnDocument
from pymongo.errors import DuplicateKeyError, PyMongoError

from app.config import settings

logger = logging.getLogger(__name__)


class ThreadOwners:
    """In-memory records; MongoThreadOwners keeps them in Atlas."""

    def __init__(self) -> None:
        self._owners: dict[str, str] = {}

    async def owner(self, thread_id: str) -> str | None:
        return self._owners.get(thread_id)

    async def claim(self, thread_id: str, principal: str) -> str:
        """Record `principal` as the owner unless the thread has one; return the owner."""
        return self._owners.setdefault(thread_id, principal)

    async def transfer(self, from_principal: str, to_principal: str) -> int:
        moved = [t for t, owner in self._owners.items() if owner == from_principal]
        for thread_id in moved:
            self._owners[thread_id] = to_principal
        return len(moved)


class MongoThreadOwners(ThreadOwners):
    def __init__(self, client: AsyncMongoClient) -> None:
        self._threads = client[settings.mongodb_db]["threads"]

    async def setup(self) -> None:
        await self._threads.create_index("owner")
        await self._threads.create_index(
            "used_at", expireAfterSeconds=settings.checkpoint_ttl_days * 86400
        )

    async def owner(self, thread_id: str) -> str | None:
        doc = await self._threads.find_one({"_id": thread_id}, {"owner": 1})
        return doc["owner"] if doc else None

    async def claim(self, thread_id: str, principal: str) -> str:
        update = {
            "$setOnInsert": {"owner": principal},
            "$set": {"used_at": datetime.now(tz=UTC)},
        }
        try:
            doc = await self._threads.find_one_and_update(
                {"_id": thread_id}, update, upsert=True, return_document=ReturnDocument.AFTER
            )
        except DuplicateKeyError:
            # Two first messages raced and the other upsert inserted.
            doc = await self._threads.find_one({"_id": thread_id})
        assert doc is not None
        return doc["owner"]

    async def transfer(self, from_principal: str, to_principal: str) -> int:
        result = await self._threads.update_many(
            {"owner": from_principal}, {"$set": {"owner": to_principal}}
        )
        return result.modified_count


@asynccontextmanager
async def thread_owners():
    if not settings.mongodb_uri:
        yield ThreadOwners()
        return
    # Same options as app/checkpointer.py's client, for the same reason.
    client = AsyncMongoClient(
        settings.mongodb_uri,
        serverSelectionTimeoutMS=5000,
        maxIdleTimeMS=60_000,
        socketTimeoutMS=30_000,
    )
    owners = MongoThreadOwners(client)
    try:
        await owners.setup()
    except PyMongoError:
        await client.close()
        logger.exception("Atlas is unreachable; thread owners will not survive a restart")
        yield ThreadOwners()
        return
    try:
        yield owners
    finally:
        await client.close()

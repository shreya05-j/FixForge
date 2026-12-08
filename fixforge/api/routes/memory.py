from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field
from typing import Optional, Dict, Any, List
import uuid
from memory.chroma_client import chroma_manager
from core.config import settings

router = APIRouter()


def _distance_metric() -> str:
    metadata = chroma_manager.history_kb.metadata or {}
    space = metadata.get("hnsw:space", "l2")
    return {
        "cosine": "Cosine Distance",
        "l2": "L2 Distance",
        "ip": "Inner Product Distance",
    }.get(space, str(space))


class IndexFixRequest(BaseModel):
    repo: str = Field(..., description="Repository name")
    description: str = Field(..., description="Bug description / problem statement")
    diff: str = Field(..., description="Patch diff")
    file: Optional[str] = "main.py"
    severity: Optional[str] = "Medium"

@router.get("/stats")
def get_memory_stats():
    history_count = chroma_manager.history_kb.count()
    code_count = chroma_manager.code_chunks.count()
    return {
        "status": "online",
        "persist_dir": settings.CHROMA_PERSIST_DIR,
        "history_count": history_count,
        "code_chunks_count": code_count,
        "embedding_dimensions": 384,
        "collections": ["historical_fix_kb", "repo_code_chunks"],
        "distance_metric": _distance_metric()
    }

@router.get("/fixes")
def get_historical_fixes(query: Optional[str] = None, limit: int = 20):
    if query and query.strip():
        results = chroma_manager.query_history(query.strip(), n_results=limit)
        items = []
        for r in results:
            dist = r.get("distance")
            meta = r.get("metadata", {}) or {}
            record_id = str(r.get("id") or meta.get("id") or "unknown")
            distance_metric = _distance_metric()
            similarity = round(1.0 - float(dist), 2) if dist is not None and distance_metric == "Cosine Distance" else None
            items.append({
                "id": f"Fix #{record_id[:8]}",
                "repo": meta.get("repo") or "Unknown",
                "file": meta.get("file") or meta.get("target_file") or "Unknown",
                "severity": meta.get("severity") or "Unknown",
                "similarity": similarity,
                "distance": float(dist) if dist is not None else None,
                "distance_metric": distance_metric,
                "description": r.get("document") or "",
                "diff": meta.get("diff") or "",
            })
        return items

    # Return stored items from ChromaDB
    data = chroma_manager.history_kb.get(limit=limit)
    items = []
    ids = data.get("ids", [])
    documents = data.get("documents", []) or []
    metadatas = data.get("metadatas", []) or []
    distance_metric = _distance_metric()
    for i, item_id in enumerate(ids):
        doc = documents[i] if i < len(documents) else ""
        meta = metadatas[i] if i < len(metadatas) and metadatas[i] else {}
        items.append({
            "id": f"Fix #{item_id[:8]}",
            "repo": meta.get("repo") or "Unknown",
            "file": meta.get("file") or meta.get("target_file") or "Unknown",
            "severity": meta.get("severity") or "Unknown",
            "similarity": None,
            "distance": None,
            "distance_metric": distance_metric,
            "description": doc or "",
            "diff": meta.get("diff") or "",
        })
    return items

@router.post("/index")
def index_fix(payload: IndexFixRequest):
    fix_id = str(uuid.uuid4())
    metadata = {
        "repo": payload.repo,
        "file": payload.file or "main.py",
        "diff": payload.diff,
        "severity": payload.severity or "Medium"
    }
    chroma_manager.add_historical_fix(fix_id, payload.description, metadata)
    return {"status": "indexed", "id": fix_id}

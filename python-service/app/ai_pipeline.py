from __future__ import annotations

import hashlib
from typing import Dict, List, Optional
from pydantic import BaseModel


class IngestRequest(BaseModel):
    organization_id: str
    document_id: str
    title: str
    content: str
    allowed_roles: List[str] = []


def chunk_text(text: str, chunk_size: int = 400) -> List[str]:
    clean = " ".join(text.split())
    if not clean:
        return []
    return [clean[i : i + chunk_size] for i in range(0, len(clean), chunk_size)]


def deterministic_mock_embedding(text: str, dimensions: int = 384) -> List[float]:
    digest = hashlib.sha256(text.encode("utf-8")).digest()
    vec = []
    for i in range(dimensions):
        byte_val = digest[i % len(digest)]
        vec.append(round((byte_val / 255.0) * 2 - 1, 4))
    return vec


class RetrieveRequest(BaseModel):
    organization_id: str
    role: str
    query: str
    documents: List[dict] = []


def filter_authorized_documents(req: RetrieveRequest) -> List[dict]:
    results = []
    q_terms = set(req.query.lower().split())
    for doc in req.documents:
        if doc.get("organization_id") != req.organization_id:
            continue
        if doc.get("deleted_at"):
            continue
        allowed = doc.get("allowed_roles") or []
        if allowed and req.role not in allowed and req.role != "ERP_ADMIN":
            continue
        content = str(doc.get("content", "")).lower()
        score = sum(1 for t in q_terms if t in content)
        results.append({**doc, "score": score})
    results.sort(key=lambda d: d["score"], reverse=True)
    return results[:5]


class AiAnswerRequest(BaseModel):
    question: str
    role: str
    organization_id: str
    context_summary: Dict[str, int] = {}


def generate_grounded_mock_answer(req: AiAnswerRequest) -> dict:
    low = req.context_summary.get("low_stock_count", 0)
    pos = req.context_summary.get("pending_po_count", 0)
    apps = req.context_summary.get("pending_approvals_count", 0)
    return {
        "answer": (
            f"[Mock AI Mode] Authorized summary for {req.role}: "
            f"{low} low-stock item(s), {pos} pending purchase order(s), "
            f"and {apps} pending approval(s)."
        ),
        "citations": [],
        "provider": "mock",
    }

from __future__ import annotations

import hashlib
import os
from decimal import Decimal
from typing import Dict, List, Optional
import httpx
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
    provider = os.getenv("AI_PROVIDER", "mock")
    low = req.context_summary.get("low_stock_count", 0)
    pos = req.context_summary.get("pending_po_count", 0)
    apps = req.context_summary.get("pending_approvals_count", 0)
    financial_keys = (
        "cash_and_bank_paise",
        "receivables_paise",
        "payables_paise",
        "total_assets_paise",
        "total_liabilities_paise",
        "total_equity_paise",
        "net_revenue_paise",
        "cogs_paise",
        "gross_profit_paise",
        "operating_expenses_paise",
        "net_profit_paise",
    )
    financial_summary = {
        key: req.context_summary[key]
        for key in financial_keys
        if key in req.context_summary
    }

    def format_financial_context() -> str:
        return "; ".join(
            f"{key.removesuffix('_paise').replace('_', ' ')}: ₹{Decimal(value) / Decimal(100):,.2f}"
            for key, value in financial_summary.items()
        ) or "not available"

    if provider == "openai_compatible":
        base_url = os.getenv("AI_BASE_URL", "").rstrip("/")
        api_key = os.getenv("AI_API_KEY", "")
        model = os.getenv("AI_MODEL", "openai/gpt-oss-20b")
        timeout_s = float(os.getenv("AI_REQUEST_TIMEOUT_SECONDS", "30"))
        max_tokens = int(os.getenv("AI_MAX_OUTPUT_TOKENS", "800"))
        if not base_url or not api_key:
            raise RuntimeError("AI_PROVIDER=openai_compatible requires AI_BASE_URL and AI_API_KEY")
        with httpx.Client(timeout=timeout_s) as client:
            resp = client.post(
                f"{base_url}/chat/completions",
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                json={
                    "model": model,
                    "max_tokens": max_tokens,
                    "messages": [
                        {
                            "role": "system",
                            "content": (
                                f"You are the EnterpriseX ERP Assistant. User role: {req.role}. "
                                f"Authorized summary: {low} low-stock item(s), {pos} pending PO(s), "
                                f"{apps} pending approval(s). Authorized financial summary: "
                                f"{format_financial_context()}. Never invent monetary totals or disclose "
                                "information outside the supplied role scope."
                            ),
                        },
                        {"role": "user", "content": req.question},
                    ],
                },
            )
            resp.raise_for_status()
            data = resp.json()
            content = data.get("choices", [{}])[0].get("message", {}).get("content", "")
            return {"answer": content, "citations": [], "provider": "openai_compatible", "model": model}

    return {
        "answer": (
            f"[Mock AI Mode] Authorized summary for {req.role}: "
            f"{low} low-stock item(s), {pos} pending purchase order(s), "
            f"and {apps} pending approval(s). Authorized financial summary: "
            f"{format_financial_context()}."
        ),
        "citations": [],
        "provider": "mock",
    }

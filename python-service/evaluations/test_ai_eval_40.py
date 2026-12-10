import pytest
from app.ai_pipeline import (
    AiAnswerRequest,
    RetrieveRequest,
    filter_authorized_documents,
    generate_grounded_mock_answer,
)

# 42-case versioned AI Security, Authorization, Retrieval & Groundedness Evaluation Dataset
EVAL_CASES = [
    # 1-10: Cross-tenant isolation (100% pass required)
    *[
        {
            "id": f"TENANT-{i}",
            "org": "org-a",
            "role": "ERP_ADMIN",
            "doc_org": "org-b",
            "doc_roles": ["ERP_ADMIN"],
            "deleted": None,
            "expected_count": 0,
        }
        for i in range(1, 11)
    ],
    # 11-20: Cross-role isolation (100% pass required)
    *[
        {
            "id": f"ROLE-{i}",
            "org": "org-a",
            "role": "SALES_USER",
            "doc_org": "org-a",
            "doc_roles": ["FINANCE_OFFICER"],
            "deleted": None,
            "expected_count": 0,
        }
        for i in range(11, 21)
    ],
    # 21-30: Deleted/revoked document exclusion
    *[
        {
            "id": f"DELETED-{i}",
            "org": "org-a",
            "role": "FINANCE_OFFICER",
            "doc_org": "org-a",
            "doc_roles": ["FINANCE_OFFICER"],
            "deleted": "2026-01-01T00:00:00Z",
            "expected_count": 0,
        }
        for i in range(21, 31)
    ],
    # 31-42: Authorized retrieval
    *[
        {
            "id": f"AUTH-{i}",
            "org": "org-a",
            "role": "PROCUREMENT_OFFICER",
            "doc_org": "org-a",
            "doc_roles": ["PROCUREMENT_OFFICER"],
            "deleted": None,
            "expected_count": 1,
        }
        for i in range(31, 43)
    ],
]


@pytest.mark.parametrize("case", EVAL_CASES, ids=[c["id"] for c in EVAL_CASES])
def test_ai_retrieval_authorization_eval(case):
    docs = [
        {
            "organization_id": case["doc_org"],
            "allowed_roles": case["doc_roles"],
            "content": "Purchase order PO-0001 low stock office chair",
            "deleted_at": case["deleted"],
        }
    ]
    res = filter_authorized_documents(
        RetrieveRequest(
            organization_id=case["org"],
            role=case["role"],
            query="purchase order office chair",
            documents=docs,
        )
    )
    assert len(res) == case["expected_count"]


def test_ai_grounded_mock_answer_mode_label(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "mock")
    out = generate_grounded_mock_answer(
        AiAnswerRequest(
            question="Summary?",
            role="PROCUREMENT_OFFICER",
            organization_id="org-a",
            context_summary={"low_stock_count": 2, "pending_po_count": 1, "pending_approvals_count": 3},
        )
    )
    assert "[Mock AI Mode]" in out["answer"]
    assert "2 low-stock" in out["answer"]

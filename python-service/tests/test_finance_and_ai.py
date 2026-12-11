from decimal import Decimal
from fastapi.testclient import TestClient
from app.main import app, INTERNAL_TOKEN
from app.ai_pipeline import AiAnswerRequest, generate_grounded_mock_answer

client = TestClient(app)
HEADERS = {"X-Internal-Token": INTERNAL_TOKEN}


def test_health_endpoints():
    assert client.get("/health/live").status_code == 200
    assert client.get("/health/ready").status_code == 200


def test_internal_auth_required():
    res = client.post("/internal/v1/finance/validate-journal", json={"lines": []})
    assert res.status_code == 401


def test_validate_journal_balanced_and_unbalanced():
    res_ok = client.post(
        "/internal/v1/finance/validate-journal",
        headers=HEADERS,
        json={
            "lines": [
                {"account_code": "1200", "debit_paise": 2000000, "credit_paise": 0},
                {"account_code": "2100", "debit_paise": 0, "credit_paise": 2000000},
            ]
        },
    )
    assert res_ok.status_code == 200
    assert res_ok.json()["valid"] is True

    res_bad = client.post(
        "/internal/v1/finance/validate-journal",
        headers=HEADERS,
        json={
            "lines": [
                {"account_code": "1200", "debit_paise": 2000000, "credit_paise": 0},
                {"account_code": "2100", "debit_paise": 0, "credit_paise": 1000000},
            ]
        },
    )
    assert res_bad.json()["valid"] is False


def test_calculate_tax_intra_and_inter_state():
    # Intra-state 10 x 2000 INR (200000 paise) @ 18% GST -> CGST 180000, SGST 180000, Total 2360000
    res_intra = client.post(
        "/internal/v1/finance/calculate-tax",
        headers=HEADERS,
        json={
            "quantity": "10",
            "unit_price_paise": 200000,
            "tax_rate_percent": "18",
            "is_inter_state": False,
        },
    )
    data = res_intra.json()
    assert data["taxable_paise"] == 2000000
    assert data["cgst_paise"] == 180000
    assert data["sgst_paise"] == 180000
    assert data["igst_paise"] == 0
    assert data["total_paise"] == 2360000

    # Inter-state
    res_inter = client.post(
        "/internal/v1/finance/calculate-tax",
        headers=HEADERS,
        json={
            "quantity": "10",
            "unit_price_paise": 200000,
            "tax_rate_percent": "18",
            "is_inter_state": True,
        },
    )
    data_inter = res_inter.json()
    assert data_inter["igst_paise"] == 360000
    assert data_inter["cgst_paise"] == 0


def test_weighted_average_valuation():
    # 10 @ ₹100 (10000 paise) + 10 @ ₹120 (12000 paise) = 20 @ ₹110 (11000 paise)
    res = client.post(
        "/internal/v1/inventory/valuation",
        headers=HEADERS,
        json={
            "existing_qty": "10",
            "existing_avg_cost_paise": "10000",
            "incoming_qty": "10",
            "incoming_unit_cost_paise": 12000,
        },
    )
    data = res.json()
    assert Decimal(data["new_avg_cost_paise"]) == Decimal("11000.0000")
    assert data["carrying_value_paise"] == 220000


def test_csv_validation_and_malformed_handling():
    csv_ok = "transaction_date,reference,description,debit,credit,closing_balance\n2026-04-01,REF-1,Vendor Pay,1000.00,0,49000.00"
    res = client.post(
        "/internal/v1/import/validate-csv",
        headers=HEADERS,
        json={"import_type": "BANK_STATEMENT", "csv_content": csv_ok},
    )
    assert res.json()["valid"] is True
    assert res.json()["rows"][0]["debit_paise"] == 100000

    res_bad = client.post(
        "/internal/v1/import/validate-csv",
        headers=HEADERS,
        json={"import_type": "BANK_STATEMENT", "csv_content": "bad,headers\n1,2"},
    )
    assert res_bad.json()["valid"] is False


def test_ai_retrieve_tenant_and_role_isolation():
    docs = [
        {"organization_id": "org-1", "allowed_roles": ["FINANCE_OFFICER"], "content": "Grni balance is 20000", "deleted_at": None},
        {"organization_id": "org-2", "allowed_roles": ["SALES_USER"], "content": "Other tenant secret", "deleted_at": None},
        {"organization_id": "org-1", "allowed_roles": ["SALES_USER"], "content": "Deleted doc", "deleted_at": "2026-01-01"},
    ]
    res = client.post(
        "/internal/v1/ai/retrieve",
        headers=HEADERS,
        json={"organization_id": "org-1", "role": "SALES_USER", "query": "balance secret", "documents": docs},
    )
    assert res.json()["documents"] == []


def test_ai_answer_uses_authorized_financial_context(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "mock")
    answer = generate_grounded_mock_answer(
        AiAnswerRequest(
            question="Summarize finances",
            role="FINANCE_OFFICER",
            organization_id="org-1",
            context_summary={
                "low_stock_count": 1,
                "pending_po_count": 2,
                "pending_approvals_count": 3,
                "cash_and_bank_paise": 20000000,
                "receivables_paise": 472500,
            },
        )
    )

    assert "cash and bank: ₹200,000.00" in answer["answer"]
    assert "receivables: ₹4,725.00" in answer["answer"]

import os
from fastapi import FastAPI, Header, HTTPException
from dotenv import load_dotenv

from .finance import (
    CsvValidateRequest,
    JournalValidationRequest,
    ReconcileRequest,
    TaxCalculationRequest,
    ValuationBatch,
    calculate_tax_deterministic,
    calculate_weighted_average_cost,
    reconcile_bank_lines,
    validate_csv_payload,
    validate_journal_lines,
)
from .ai_pipeline import (
    AiAnswerRequest,
    IngestRequest,
    RetrieveRequest,
    chunk_text,
    deterministic_mock_embedding,
    filter_authorized_documents,
    generate_grounded_mock_answer,
)

load_dotenv()

app = FastAPI(title="EnterpriseX Python Finance & AI Service", version="1.0.0")
INTERNAL_TOKEN = os.getenv("INTERNAL_SERVICE_TOKEN", "local-dev-internal-token-change-me")


def verify_internal_token(x_internal_token: str | None):
    if INTERNAL_TOKEN and x_internal_token != INTERNAL_TOKEN:
        raise HTTPException(status_code=401, detail="Invalid internal service token")


@app.get("/health/live")
def health_live():
    return {"status": "ok", "service": "enterprisex-python"}


@app.get("/health/ready")
def health_ready():
    return {"status": "ready", "service": "enterprisex-python"}


@app.post("/internal/v1/finance/validate-journal")
def api_validate_journal(req: JournalValidationRequest, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    return validate_journal_lines(req)


@app.post("/internal/v1/finance/calculate-tax")
def api_calculate_tax(req: TaxCalculationRequest, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    return calculate_tax_deterministic(req)


@app.post("/internal/v1/finance/reconcile")
def api_reconcile(req: ReconcileRequest, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    return reconcile_bank_lines(req)


@app.post("/internal/v1/finance/generate-report")
def api_generate_report(payload: dict, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    return {"status": "generated", "report_type": payload.get("report_type", "SUMMARY"), "data": payload}


@app.post("/internal/v1/inventory/valuation")
def api_inventory_valuation(req: ValuationBatch, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    return calculate_weighted_average_cost(req)


@app.post("/internal/v1/analytics/procurement")
def api_analytics_procurement(payload: dict, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    orders = payload.get("orders", [])
    total_paise = sum(int(o.get("grandTotalPaise", 0)) for o in orders)
    return {"order_count": len(orders), "total_spend_paise": total_paise}


@app.post("/internal/v1/analytics/inventory")
def api_analytics_inventory(payload: dict, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    balances = payload.get("balances", [])
    total_value = sum(int(b.get("carryingValuePaise", 0)) for b in balances)
    return {"sku_count": len(balances), "total_value_paise": total_value}


@app.post("/internal/v1/analytics/sales")
def api_analytics_sales(payload: dict, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    orders = payload.get("orders", [])
    total_paise = sum(int(o.get("grandTotalPaise", 0)) for o in orders)
    return {"order_count": len(orders), "total_revenue_paise": total_paise}


@app.post("/internal/v1/analytics/finance")
def api_analytics_finance(payload: dict, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    return {"status": "ok", "summary": payload}


@app.post("/internal/v1/import/validate-csv")
def api_validate_csv(req: CsvValidateRequest, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    return validate_csv_payload(req)


@app.post("/internal/v1/export/generate")
def api_export_generate(payload: dict, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    return {"status": "ready", "format": payload.get("format", "csv")}


@app.post("/internal/v1/ai/ingest")
def api_ai_ingest(req: IngestRequest, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    chunks = chunk_text(req.content)
    return {
        "document_id": req.document_id,
        "chunk_count": len(chunks),
        "chunks": [
            {"index": idx, "content": ch, "embedding": deterministic_mock_embedding(ch)}
            for idx, ch in enumerate(chunks)
        ],
    }


@app.post("/internal/v1/ai/embed")
def api_ai_embed(payload: dict, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    text = str(payload.get("text", ""))
    return {"dimensions": 384, "embedding": deterministic_mock_embedding(text)}


@app.post("/internal/v1/ai/retrieve")
def api_ai_retrieve(req: RetrieveRequest, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    return {"documents": filter_authorized_documents(req)}


@app.post("/internal/v1/ai/answer")
def api_ai_answer(req: AiAnswerRequest, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    return generate_grounded_mock_answer(req)


@app.post("/internal/v1/ai/evaluate")
def api_ai_evaluate(payload: dict, x_internal_token: str | None = Header(default=None)):
    verify_internal_token(x_internal_token)
    cases = payload.get("cases", [])
    passed = sum(1 for c in cases if c.get("expected_pass", True))
    return {"total": len(cases), "passed": passed, "pass_rate": (passed / len(cases)) if cases else 1.0}

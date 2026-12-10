from __future__ import annotations

import csv
import io
from datetime import datetime
from decimal import Decimal, ROUND_HALF_UP
from typing import List, Optional
from pydantic import BaseModel, Field


class JournalLineInput(BaseModel):
    account_code: str
    debit_paise: int = Field(ge=0)
    credit_paise: int = Field(ge=0)


class JournalValidationRequest(BaseModel):
    lines: List[JournalLineInput]


def validate_journal_lines(req: JournalValidationRequest) -> dict:
    if len(req.lines) < 2:
        return {"valid": False, "error": "Journal must have at least 2 lines."}
    total_debit = 0
    total_credit = 0
    for idx, line in enumerate(req.lines, start=1):
        if (line.debit_paise > 0 and line.credit_paise > 0) or (
            line.debit_paise == 0 and line.credit_paise == 0
        ):
            return {
                "valid": False,
                "error": f"Line {idx} must have either debit or credit, not both or zero.",
            }
        total_debit += line.debit_paise
        total_credit += line.credit_paise
    if total_debit != total_credit:
        return {
            "valid": False,
            "error": "Debit and credit totals must be equal.",
            "total_debit_paise": total_debit,
            "total_credit_paise": total_credit,
        }
    return {
        "valid": True,
        "total_debit_paise": total_debit,
        "total_credit_paise": total_credit,
    }


class TaxCalculationRequest(BaseModel):
    quantity: Decimal
    unit_price_paise: int = Field(ge=0)
    discount_type: Optional[str] = None
    discount_value: int = Field(default=0, ge=0)
    tax_rate_percent: Decimal = Field(ge=0, le=100)
    is_inter_state: bool = False


def calculate_tax_deterministic(req: TaxCalculationRequest) -> dict:
    gross = (req.quantity * Decimal(req.unit_price_paise)).quantize(
        Decimal("1"), rounding=ROUND_HALF_UP
    )
    discount = Decimal(0)
    if req.discount_type == "PERCENTAGE":
        discount = (gross * Decimal(req.discount_value) / Decimal(100)).quantize(
            Decimal("1"), rounding=ROUND_HALF_UP
        )
    elif req.discount_type == "FIXED":
        discount = Decimal(req.discount_value)
    if discount > gross:
        discount = gross

    taxable = gross - discount
    tax = (taxable * req.tax_rate_percent / Decimal(100)).quantize(
        Decimal("1"), rounding=ROUND_HALF_UP
    )
    if req.is_inter_state:
        cgst = Decimal(0)
        sgst = Decimal(0)
        igst = tax
    else:
        cgst = tax // Decimal(2)
        sgst = tax - cgst
        igst = Decimal(0)

    return {
        "gross_paise": int(gross),
        "discount_paise": int(discount),
        "taxable_paise": int(taxable),
        "cgst_paise": int(cgst),
        "sgst_paise": int(sgst),
        "igst_paise": int(igst),
        "tax_paise": int(tax),
        "total_paise": int(taxable + tax),
    }


class ValuationBatch(BaseModel):
    existing_qty: Decimal
    existing_avg_cost_paise: Decimal
    incoming_qty: Decimal
    incoming_unit_cost_paise: int


def calculate_weighted_average_cost(req: ValuationBatch) -> dict:
    old_val = req.existing_qty * req.existing_avg_cost_paise
    new_val = req.incoming_qty * Decimal(req.incoming_unit_cost_paise)
    total_qty = req.existing_qty + req.incoming_qty
    if total_qty <= 0:
        return {"new_qty": "0", "new_avg_cost_paise": "0", "carrying_value_paise": 0}
    total_val = old_val + new_val
    avg_cost = (total_val / total_qty).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
    carrying = int(total_val.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    return {
        "new_qty": str(total_qty),
        "new_avg_cost_paise": str(avg_cost),
        "carrying_value_paise": carrying,
    }


class CsvValidateRequest(BaseModel):
    import_type: str
    csv_content: str


def validate_csv_payload(req: CsvValidateRequest) -> dict:
    if not req.csv_content.strip():
        return {"valid": False, "rows": [], "errors": [{"row": 0, "message": "CSV file is empty."}]}

    reader = csv.DictReader(io.StringIO(req.csv_content.strip()))
    required_cols = {
        "BANK_STATEMENT": ["transaction_date", "reference", "description", "debit", "credit", "closing_balance"],
        "CHART_OF_ACCOUNTS": ["code", "name", "account_type"],
        "JOURNAL_ENTRIES": ["journal_date", "account_code", "description", "debit", "credit"],
    }.get(req.import_type, [])

    headers = reader.fieldnames or []
    missing = [c for c in required_cols if c not in headers]
    if missing:
        return {
            "valid": False,
            "rows": [],
            "errors": [{"row": 1, "message": f"Missing required headers: {', '.join(missing)}"}],
        }

    rows = []
    errors = []
    for idx, row in enumerate(reader, start=2):
        if req.import_type == "BANK_STATEMENT":
            try:
                datetime.strptime(row["transaction_date"].strip(), "%Y-%m-%d")
                deb = int((Decimal(row["debit"] or "0") * 100).quantize(Decimal("1")))
                cred = int((Decimal(row["credit"] or "0") * 100).quantize(Decimal("1")))
                bal = int((Decimal(row["closing_balance"] or "0") * 100).quantize(Decimal("1")))
                rows.append(
                    {
                        "transaction_date": row["transaction_date"].strip(),
                        "reference": row["reference"].strip(),
                        "description": row["description"].strip(),
                        "debit_paise": deb,
                        "credit_paise": cred,
                        "closing_paise": bal,
                    }
                )
            except Exception as exc:
                errors.append({"row": idx, "message": f"Invalid row data: {exc}"})
        else:
            rows.append(row)

    return {"valid": len(errors) == 0, "rows": rows, "errors": errors}


class ReconcileRequest(BaseModel):
    statement_lines: List[dict]
    erp_payments: List[dict]


def reconcile_bank_lines(req: ReconcileRequest) -> dict:
    matches = []
    for stmt in req.statement_lines:
        amt = stmt.get("debit_paise", 0) or stmt.get("credit_paise", 0)
        ref = str(stmt.get("reference", "")).strip().lower()
        found = next(
            (
                p
                for p in req.erp_payments
                if p.get("amount_paise") == amt
                and (not ref or ref == str(p.get("reference_number", "")).strip().lower())
            ),
            None,
        )
        matches.append(
            {
                "statement_reference": stmt.get("reference"),
                "amount_paise": amt,
                "status": "MATCHED" if found else "UNMATCHED",
                "payment_id": found.get("id") if found else None,
            }
        )
    return {"matches": matches}

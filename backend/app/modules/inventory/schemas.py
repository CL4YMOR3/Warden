from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator


class WarehouseCreate(BaseModel):
    code: str
    name: str
    location: str = ""
    site_id: UUID | None = None


class WarehouseOut(WarehouseCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID


class ItemCreate(BaseModel):
    sku: str
    name: str
    item_group: str = "General"
    barcode: str = ""
    uom: str = "PCS"
    pack_uom: str = ""
    pack_size: Decimal = Decimal("1")
    default_cost: Decimal = Decimal("0.00")
    reorder_level: Decimal = Decimal("0")
    is_active: bool = True


class ItemUpdate(BaseModel):
    name: str | None = None
    item_group: str | None = None
    barcode: str | None = None
    uom: str | None = None
    pack_uom: str | None = None
    pack_size: Decimal | None = None
    default_cost: Decimal | None = None
    reorder_level: Decimal | None = None
    is_active: bool | None = None


class ItemOut(ItemCreate):
    model_config = ConfigDict(from_attributes=True)
    id: UUID


class StockMoveCreate(BaseModel):
    warehouse_id: UUID
    site_id: UUID | None = None
    item_id: UUID
    move_type: Literal["IN", "OUT", "SITE_USE", "RECEIPT", "RETURN", "RECONCILE", "ADJUSTMENT"]
    qty: Decimal

    @field_validator("qty")
    @classmethod
    def qty_must_be_nonzero(cls, v: Decimal) -> Decimal:
        if v == 0:
            raise ValueError("qty must be non-zero")
        return v
    unit_cost: Decimal = Decimal("0.00")
    bin_location: str = ""
    batch_no: str = ""
    expiry_date: date | None = None
    reference_no: str = ""


class StockTransferCreate(BaseModel):
    from_warehouse_id: UUID
    to_warehouse_id: UUID
    item_id: UUID
    qty: Decimal = Field(gt=0)
    reference_no: str = ""


class StockLedgerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    warehouse_id: UUID
    site_id: UUID | None = None
    item_id: UUID
    move_type: str
    qty_delta: Decimal
    unit_cost: Decimal
    bin_location: str = ""
    batch_no: str = ""
    expiry_date: date | None = None
    reference_no: str
    reversed_entry_id: UUID | None = None
    created_at: datetime


class StockBalanceOut(BaseModel):
    warehouse_id: UUID
    warehouse_name: str
    item_id: UUID
    sku: str
    item_name: str
    uom: str
    reorder_level: Decimal
    qty_on_hand: Decimal

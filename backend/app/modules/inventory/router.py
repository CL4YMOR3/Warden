import hashlib
from decimal import Decimal
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.audit import record_audit
from app.core.db import get_db
from app.core.rbac import AuthContext, assert_scope_access, assert_site_access, require_permission
from app.modules.inventory.models import Item, StockLedger, Warehouse
from app.modules.inventory.schemas import (
    ItemCreate,
    ItemOut,
    ItemUpdate,
    StockBalanceOut,
    StockLedgerOut,
    StockMoveCreate,
    StockTransferCreate,
    WarehouseCreate,
    WarehouseOut,
)

router = APIRouter(prefix="/api/v1/inventory", tags=["Site Stock & Inventory"])


def _advisory_lock_key(warehouse_id: UUID, item_id: UUID) -> int:
    digest = hashlib.sha256(f"{warehouse_id}:{item_id}".encode()).digest()
    return int.from_bytes(digest[:8], "big", signed=True)


async def _acquire_locks(db: AsyncSession, pairs: list[tuple[UUID, UUID]]) -> None:
    """Acquire Postgres advisory locks in deterministic sorted order to prevent transfer deadlocks."""
    bind = db.get_bind()
    if bind is not None and bind.dialect.name != "postgresql":
        return
    for key in sorted({_advisory_lock_key(w, i) for w, i in pairs}):
        await db.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": key})


async def _lock_and_check_balance(
    db: AsyncSession, warehouse_id: UUID, item_id: UUID, required_qty: Decimal
) -> None:
    await _acquire_locks(db, [(warehouse_id, item_id)])
    current = (
        await db.execute(
            select(func.coalesce(func.sum(StockLedger.qty_delta), Decimal("0"))).where(
                StockLedger.warehouse_id == warehouse_id,
                StockLedger.item_id == item_id,
            )
        )
    ).scalar_one()
    if current < required_qty:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Insufficient stock: available {current}, requested {required_qty}",
        )


@router.post("/warehouses", response_model=WarehouseOut, status_code=status.HTTP_201_CREATED)
async def create_warehouse(
    payload: WarehouseCreate,
    _: AuthContext = Depends(require_permission("inventory:adjust")),
    db: AsyncSession = Depends(get_db),
):
    wh = Warehouse(**payload.model_dump())
    db.add(wh)
    await db.commit()
    await db.refresh(wh)
    return wh


@router.get("/warehouses", response_model=list[WarehouseOut])
async def list_warehouses(
    auth: AuthContext = Depends(require_permission("inventory:read")),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Warehouse).order_by(Warehouse.name)
    allowed = auth.allowed_scope_ids("warehouse")
    if allowed is not None:
        stmt = stmt.where(Warehouse.id.in_(allowed))
    allowed_sites = auth.allowed_site_ids()
    if allowed_sites is not None:
        stmt = stmt.where(Warehouse.site_id.in_(allowed_sites))
    return list((await db.execute(stmt)).scalars().all())


@router.post("/items", response_model=ItemOut, status_code=status.HTTP_201_CREATED)
async def create_item(
    payload: ItemCreate,
    _: AuthContext = Depends(require_permission("inventory:write")),
    db: AsyncSession = Depends(get_db),
):
    item = Item(**payload.model_dump())
    db.add(item)
    await db.commit()
    await db.refresh(item)
    return item


@router.get("/items", response_model=list[ItemOut])
async def list_items(
    _: AuthContext = Depends(require_permission("inventory:read")),
    db: AsyncSession = Depends(get_db),
):
    return list((await db.execute(select(Item).order_by(Item.sku))).scalars().all())


@router.put("/items/{item_id}", response_model=ItemOut)
async def update_item(
    item_id: UUID,
    payload: ItemUpdate,
    _: AuthContext = Depends(require_permission("inventory:write")),
    db: AsyncSession = Depends(get_db),
):
    item = (await db.execute(select(Item).where(Item.id == item_id))).scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(item, k, v)
    await db.commit()
    await db.refresh(item)
    return item


@router.patch("/items/{item_id}/toggle", response_model=ItemOut)
async def toggle_item(
    item_id: UUID,
    _: AuthContext = Depends(require_permission("inventory:write")),
    db: AsyncSession = Depends(get_db),
):
    item = (await db.execute(select(Item).where(Item.id == item_id))).scalar_one_or_none()
    if not item:
        raise HTTPException(status_code=404, detail="Item not found")
    item.is_active = not item.is_active
    await db.commit()
    await db.refresh(item)
    return item


@router.post("/moves", response_model=StockLedgerOut, status_code=status.HTTP_201_CREATED)
async def post_stock_move(
    payload: StockMoveCreate,
    request: Request,
    auth: AuthContext = Depends(require_permission("inventory:write")),
    db: AsyncSession = Depends(get_db),
):
    assert_scope_access(auth, "warehouse", payload.warehouse_id)
    wh = (await db.execute(select(Warehouse).where(Warehouse.id == payload.warehouse_id))).scalar_one_or_none()
    if not wh:
        raise HTTPException(status_code=404, detail="Warehouse not found")
    assert_site_access(auth, payload.site_id or wh.site_id)
    if payload.move_type in {"ADJUSTMENT", "RECONCILE"} and not auth.has_permission("inventory:adjust"):
        raise HTTPException(status_code=403, detail="Missing permission: inventory:adjust")

    if payload.move_type in {"OUT", "SITE_USE"}:
        qty_delta = -abs(payload.qty)
    elif payload.move_type in {"IN", "RECEIPT", "RETURN"}:
        qty_delta = abs(payload.qty)
    else:
        qty_delta = payload.qty  # ADJUSTMENT / RECONCILE can be positive or negative

    if qty_delta < 0:
        await _lock_and_check_balance(db, payload.warehouse_id, payload.item_id, abs(qty_delta))
    else:
        await _acquire_locks(db, [(payload.warehouse_id, payload.item_id)])

    entry = StockLedger(
        warehouse_id=payload.warehouse_id,
        site_id=payload.site_id,
        item_id=payload.item_id,
        move_type=payload.move_type,
        qty_delta=qty_delta,
        unit_cost=payload.unit_cost,
        bin_location=payload.bin_location,
        batch_no=payload.batch_no,
        expiry_date=payload.expiry_date,
        reference_no=payload.reference_no,
        created_by=auth.user.id,
    )
    db.add(entry)
    await db.flush()
    if payload.move_type in {"ADJUSTMENT", "RECONCILE"}:
        await record_audit(
            db,
            actor_user_id=auth.user.id,
            action=f"inventory.stock.{payload.move_type.lower()}",
            entity_type="stock_ledger",
            entity_id=str(entry.id),
            details={"warehouse_id": str(payload.warehouse_id), "item_id": str(payload.item_id), "qty_delta": str(qty_delta)},
            ip_address=request.client.host if request.client else "",
        )
    await db.commit()
    await db.refresh(entry)
    return entry


@router.get("/ledger", response_model=list[StockLedgerOut])
async def list_ledger(
    limit: int = 200,
    auth: AuthContext = Depends(require_permission("inventory:read")),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(StockLedger)
        .join(Warehouse, Warehouse.id == StockLedger.warehouse_id)
        .order_by(StockLedger.created_at.desc())
        .limit(min(limit, 500))
    )
    allowed = auth.allowed_scope_ids("warehouse")
    if allowed is not None:
        stmt = stmt.where(StockLedger.warehouse_id.in_(allowed))
    allowed_sites = auth.allowed_site_ids()
    if allowed_sites is not None:
        stmt = stmt.where(Warehouse.site_id.in_(allowed_sites))
    return list((await db.execute(stmt)).scalars().all())


@router.post("/moves/{move_id}/reverse", response_model=StockLedgerOut, status_code=status.HTTP_201_CREATED)
async def reverse_stock_move(
    move_id: UUID,
    request: Request,
    auth: AuthContext = Depends(require_permission("inventory:adjust")),
    db: AsyncSession = Depends(get_db),
):
    orig = (await db.execute(select(StockLedger).where(StockLedger.id == move_id))).scalar_one_or_none()
    if not orig:
        raise HTTPException(status_code=404, detail="Ledger entry not found")
    assert_scope_access(auth, "warehouse", orig.warehouse_id)
    wh = (await db.execute(select(Warehouse).where(Warehouse.id == orig.warehouse_id))).scalar_one_or_none()
    assert_site_access(auth, orig.site_id or (wh.site_id if wh else None))

    already = (
        await db.execute(select(StockLedger).where(StockLedger.reversed_entry_id == orig.id))
    ).scalar_one_or_none()
    if already:
        raise HTTPException(status_code=400, detail="Ledger entry was already reversed")

    reverse_delta = -orig.qty_delta
    if reverse_delta < 0:
        await _lock_and_check_balance(db, orig.warehouse_id, orig.item_id, abs(reverse_delta))
    else:
        await _acquire_locks(db, [(orig.warehouse_id, orig.item_id)])

    comp = StockLedger(
        warehouse_id=orig.warehouse_id,
        site_id=orig.site_id,
        item_id=orig.item_id,
        move_type="REVERSAL",
        qty_delta=reverse_delta,
        unit_cost=orig.unit_cost,
        bin_location=orig.bin_location,
        batch_no=orig.batch_no,
        expiry_date=orig.expiry_date,
        reference_no=f"REV-{orig.reference_no or str(orig.id)[:8]}",
        reversed_entry_id=orig.id,
        created_by=auth.user.id,
    )
    db.add(comp)
    await db.flush()
    await record_audit(
        db,
        actor_user_id=auth.user.id,
        action="inventory.stock.reversal",
        entity_type="stock_ledger",
        entity_id=str(comp.id),
        details={"reversed_entry_id": str(orig.id), "qty_delta": str(reverse_delta)},
        ip_address=request.client.host if request.client else "",
    )
    await db.commit()
    await db.refresh(comp)
    return comp


@router.post("/transfers", response_model=list[StockLedgerOut], status_code=status.HTTP_201_CREATED)
async def transfer_stock(
    payload: StockTransferCreate,
    auth: AuthContext = Depends(require_permission("inventory:write")),
    db: AsyncSession = Depends(get_db),
):
    if payload.from_warehouse_id == payload.to_warehouse_id:
        raise HTTPException(status_code=400, detail="Source and destination warehouse must differ")
    assert_scope_access(auth, "warehouse", payload.from_warehouse_id)
    assert_scope_access(auth, "warehouse", payload.to_warehouse_id)
    from_wh = (await db.execute(select(Warehouse).where(Warehouse.id == payload.from_warehouse_id))).scalar_one_or_none()
    to_wh = (await db.execute(select(Warehouse).where(Warehouse.id == payload.to_warehouse_id))).scalar_one_or_none()
    if not from_wh or not to_wh:
        raise HTTPException(status_code=404, detail="Warehouse not found")
    assert_site_access(auth, from_wh.site_id)
    assert_site_access(auth, to_wh.site_id)

    # Acquire both locks in deterministic order before checking balance to avoid A<->B deadlocks
    await _acquire_locks(
        db,
        [
            (payload.from_warehouse_id, payload.item_id),
            (payload.to_warehouse_id, payload.item_id),
        ],
    )
    current = (
        await db.execute(
            select(func.coalesce(func.sum(StockLedger.qty_delta), Decimal("0"))).where(
                StockLedger.warehouse_id == payload.from_warehouse_id,
                StockLedger.item_id == payload.item_id,
            )
        )
    ).scalar_one()
    if current < payload.qty:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Insufficient stock: available {current}, requested {payload.qty}",
        )

    out_entry = StockLedger(
        warehouse_id=payload.from_warehouse_id,
        item_id=payload.item_id,
        move_type="TRANSFER_OUT",
        qty_delta=-payload.qty,
        reference_no=payload.reference_no,
        created_by=auth.user.id,
    )
    in_entry = StockLedger(
        warehouse_id=payload.to_warehouse_id,
        item_id=payload.item_id,
        move_type="TRANSFER_IN",
        qty_delta=payload.qty,
        reference_no=payload.reference_no,
        created_by=auth.user.id,
    )
    db.add_all([out_entry, in_entry])
    await db.commit()
    await db.refresh(out_entry)
    await db.refresh(in_entry)
    return [out_entry, in_entry]


@router.get("/balances", response_model=list[StockBalanceOut])
async def get_stock_balances(
    auth: AuthContext = Depends(require_permission("inventory:read")),
    db: AsyncSession = Depends(get_db),
):
    stmt = (
        select(
            Warehouse.id.label("warehouse_id"),
            Warehouse.name.label("warehouse_name"),
            Item.id.label("item_id"),
            Item.sku,
            Item.name.label("item_name"),
            Item.uom,
            Item.reorder_level,
            func.coalesce(func.sum(StockLedger.qty_delta), Decimal("0")).label("qty_on_hand"),
        )
        .join(Warehouse, Warehouse.id == StockLedger.warehouse_id)
        .join(Item, Item.id == StockLedger.item_id)
        .group_by(Warehouse.id, Warehouse.name, Item.id, Item.sku, Item.name, Item.uom, Item.reorder_level)
        .order_by(Warehouse.name, Item.sku)
    )
    allowed = auth.allowed_scope_ids("warehouse")
    if allowed is not None:
        stmt = stmt.where(Warehouse.id.in_(allowed))
    allowed_sites = auth.allowed_site_ids()
    if allowed_sites is not None:
        stmt = stmt.where(Warehouse.site_id.in_(allowed_sites))

    rows = (await db.execute(stmt)).all()
    return [StockBalanceOut(**row._mapping) for row in rows]

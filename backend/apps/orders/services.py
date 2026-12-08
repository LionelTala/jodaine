"""Services métier du module commandes.

B1-C : création complète — en-tête + lignes + snapshots + sortie de stock
       + retours d''emballages, le tout dans une transaction atomique.
"""
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.accounts.auth import client_ip
from apps.accounts.models import AuditLog
from apps.customers.models import Customer
from apps.orders.models import (
    Order, OrderLine, OrderLineEmptyReturn, OrderSequence,
)
from apps.stock import empties_services, services as stock_services


class OrderError(Exception):
    """Erreur métier commande, transformée en réponse 400 par la vue."""

    def __init__(self, message, field=None):
        self.message = message
        self.field = field
        super().__init__(message)


def _next_reference(year):
    seq, _ = OrderSequence.objects.select_for_update().get_or_create(
        year=year, defaults={"last_value": 0},
    )
    seq.last_value += 1
    seq.save(update_fields=["last_value", "updated_at"])
    return f"CMD-{year}-{seq.last_value:06d}"


# ---------- Conversion format -> (packs, bottles) ----------

def _format_to_stock_lines(product, fmt, quantity):
    """Convertit une ligne en (product, packs, bottles) pour `issue_for_sale`."""
    upp = product.units_per_pack
    if fmt == "PACK":
        return (quantity, 0)
    if fmt == "HALF":
        half = upp // 2
        total_bottles = quantity * half
        packs = total_bottles // upp
        loose = total_bottles - packs * upp
        return (packs, loose)
    if fmt == "UNIT":
        packs = quantity // upp
        loose = quantity - packs * upp
        return (packs, loose)
    raise OrderError(f"Format inconnu : {fmt}", field="format")


# ---------- Prix catalogue par format ----------

def _catalogue_unit_price(product, fmt):
    if fmt == "PACK":
        price = product.sale_price_pack
    elif fmt == "HALF":
        from apps.catalog.models import Category
        if product.packaging_type != Category.PackagingType.CRATE or not product.sale_price_half_pack:
            raise OrderError(
                "Demi-conditionnement indisponible pour ce produit.",
                field="format",
            )
        price = product.sale_price_half_pack
    elif fmt == "UNIT":
        price = product.sale_price_unit
    else:
        raise OrderError(f"Format inconnu : {fmt}", field="format")
    if price is None or Decimal(price) <= 0:
        raise OrderError("Prix catalogue indisponible pour ce format.", field="format")
    return Decimal(price)


# ---------- Construction de ligne ----------

def _build_line(order, product, fmt, quantity, applied_unit_price):
    catalogue_price = _catalogue_unit_price(product, fmt)
    applied = Decimal(applied_unit_price)
    if applied <= 0:
        raise OrderError(
            "Le prix appliqué doit être strictement positif.",
            field="applied_unit_price",
        )
    unit_discount = catalogue_price - applied
    if unit_discount < 0:
        unit_discount = Decimal("0.00")
    return OrderLine(
        order=order,
        product=product,
        format=fmt,
        quantity=quantity,
        units_per_pack_snapshot=product.units_per_pack,
        packaging_type_snapshot=product.packaging_type,
        catalogue_unit_price=catalogue_price,
        applied_unit_price=applied,
        unit_discount=unit_discount,
        line_catalogue_total=catalogue_price * quantity,
        line_discount_total=unit_discount * quantity,
        line_total=applied * quantity,
    )


# ---------- Création complète ----------

def cancel_order(order_id, reason, actor):
    """Annule une commande validée. Transaction atomique complète."""
    if not reason or not reason.strip():
        raise OrderError("Le motif d''annulation est obligatoire.", field="reason")
    
    with transaction.atomic():
        try:
            order = Order.objects.select_for_update().get(pk=order_id)
        except Order.DoesNotExist:
            raise OrderError("Commande introuvable.", field="detail")
            
        if order.status == Order.Status.CANCELLED:
            raise OrderError("Cette commande est déjà annulée.", field="detail")
        if order.status != Order.Status.VALIDATED:
            raise OrderError("Seules les commandes validées peuvent être annulées.", field="detail")

        # 1. Restaurer le stock
        stock_lines = []
        for line in order.lines.all():
            product = line.product
            packs, bottles = _format_to_stock_lines(product, line.format, line.quantity)
            stock_lines.append((product, packs, bottles))
        try:
            stock_services.reverse_sale(str(order.pk), stock_lines, f"Annulation {order.reference} : {reason}", actor)
        except stock_services.StockError as exc:
            raise OrderError(f"Erreur stock : {exc.message}", field="stock")

        # 2. Retirer les emballages rendus
        try:
            empties_services.reverse_returns_for_sale(str(order.pk), f"Annulation {order.reference}", actor)
        except empties_services.EmptyError as exc:
            raise OrderError(f"Erreur emballages : {exc.message}", field="empties")

        # 3. Remboursement caisse
        from apps.cash import services as cash_services
        try:
            cash_services.create_cancel_entry(order, reason, actor)
        except Exception as exc:
            raise OrderError(f"Erreur caisse : {exc}", field="cash")

        # 4. Changer le statut de la commande
        order.status = Order.Status.CANCELLED
        order.payment_status = Order.PaymentStatus.REFUNDED
        order.save() # Le save() a été modifié pour autoriser cette transition

        # 5. Audit
        AuditLog.objects.create(
            action=AuditLog.Action.ORDER_CANCELLED,
            actor=actor if actor and actor.is_authenticated else None,
            actor_label=(actor.username if actor and actor.is_authenticated else "")[:150],
            target=None, target_label=f"order:{order.pk}"[:150],
            details={"order_id": order.pk, "reference": order.reference, "reason": reason},
        )

    return order


def create_order(data, actor):
    """Crée une commande validée et payée, avec sortie de stock et retours
    d'emballages. Toute erreur annule l'ensemble (transaction atomique).
    """
    customer_id = data.get("customer")
    lines_data = data.get("lines") or []
    if not customer_id:
        raise OrderError("Le client est obligatoire.", field="customer")
    if not lines_data:
        raise OrderError("La commande doit contenir au moins une ligne.", field="lines")

    try:
        customer = Customer.objects.get(pk=customer_id)
    except Customer.DoesNotExist:
        raise OrderError("Client inconnu.", field="customer")
    if not customer.is_active:
        raise OrderError("Le client est inactif.", field="customer")

    from apps.catalog.products import Product
    product_ids = {line.get("product") for line in lines_data}
    products = {p.pk: p for p in Product.objects.filter(pk__in=product_ids)}
    for line in lines_data:
        pid = line.get("product")
        if pid not in products:
            raise OrderError(f"Produit inconnu : {pid}.", field="product")
        if not products[pid].is_active:
            raise OrderError(
                f"Produit inactif : {products[pid].reference}.", field="product",
            )
        qty = line.get("quantity")
        if not qty or int(qty) <= 0:
            raise OrderError("Quantité invalide.", field="quantity")
        if line.get("format") not in ("PACK", "HALF", "UNIT"):
            raise OrderError("Format invalide.", field="format")
        _catalogue_unit_price(products[pid], line["format"])

    # Filet de sécurité : tout produit à retour requis doit avoir un ProductContainer.
    from apps.stock.empties import ProductContainer
    for line in lines_data:
        product = products[line["product"]]
        if product.empty_return_required:
            if not ProductContainer.objects.filter(product=product).exists():
                raise OrderError(
                    f"Le produit {product.reference} exige un retour d'emballages "
                    f"mais n'est pas configuré (marque {product.brand.name}). "
                    f"Contactez un administrateur.",
                    field="empties",
                )

    now = timezone.now()

    # Sortie de stock : on construit les lignes (product, packs, bottles)
    stock_lines = []
    returns_lines = []
    for line in lines_data:
        product = products[line["product"]]
        packs, bottles = _format_to_stock_lines(product, line["format"], int(line["quantity"]))
        stock_lines.append((product, packs, bottles))
        # Retours d'emballages attendus pour ce produit/format/quantité
        returned = empties_services.required_empties(
            product, line["format"], int(line["quantity"]),
        )
        if returned:
            returns_lines.append((product, line["format"], int(line["quantity"]), returned))

    try:
        with transaction.atomic():
            year = now.year
            reference = _next_reference(year)
            order = Order.objects.create(
                reference=reference,
                customer=customer,
                status=Order.Status.VALIDATED,
                payment_status=Order.PaymentStatus.PAID,
                payment_recorded_at=now,
                payment_recorded_by=actor if actor and actor.is_authenticated else None,
                notes=(data.get("notes") or "").strip(),
                created_by=actor if actor and actor.is_authenticated else None,
            )

            total_catalogue = Decimal("0.00")
            total_discount = Decimal("0.00")
            total_paid = Decimal("0.00")
            created_lines = []
            for line in lines_data:
                product = products[line["product"]]
                ol = _build_line(
                    order=order, product=product, fmt=line["format"],
                    quantity=int(line["quantity"]),
                    applied_unit_price=line["applied_unit_price"],
                )
                ol.save()
                created_lines.append(ol)
                total_catalogue += ol.line_catalogue_total
                total_discount += ol.line_discount_total
                total_paid += ol.line_total

            Order.objects.filter(pk=order.pk).update(
                total_catalogue=total_catalogue,
                total_discount=total_discount,
                total_paid=total_paid,
            )
            order.refresh_from_db()

            # 1) Sortie de stock (idempotent sur source_type/source_id)
            try:
                stock_services.issue_for_sale(
                    source_id=str(order.pk), lines=stock_lines, user=actor,
                )
            except stock_services.StockError as exc:
                raise OrderError(exc.message, field="stock")

            # 2) Retours d'emballages (idempotent, source_type="order")
            if returns_lines:
                try:
                    empties_services.record_returns_for_sale(
                        source_id=str(order.pk), lines=returns_lines,
                        user=actor, source_type="order", reason="Retour de commande",
                    )
                except empties_services.EmptyError as exc:
                    raise OrderError(exc.message, field="empties")

            # 3) Snapshot des retours attendus par ligne
            #    (on rattache les retours calculés à chaque ligne)
            for ol, line in zip(created_lines, lines_data):
                product = products[line["product"]]
                returned = empties_services.required_empties(
                    product, line["format"], int(line["quantity"]),
                )
                if not returned:
                    continue
                from apps.stock.empties import ProductContainer
                pc = ProductContainer.objects.filter(product=product).select_related("container_type").first()
                if pc is None:
                    raise OrderError(
                        f"Aucun type de contenant pour {product.reference}.",
                        field="empties",
                    )
                OrderLineEmptyReturn.objects.create(
                    order_line=ol,
                    container_type=pc.container_type,
                    bottles_returned=returned,
                )

            # 4) Audit (côté service, cohérent avec create_customer)
            AuditLog.objects.create(
                action=AuditLog.Action.ORDER_CREATED,
                actor=actor if actor and actor.is_authenticated else None,
                actor_label=(actor.username if actor and actor.is_authenticated else "")[:150],
                target=None, target_label=f"order:{order.pk}"[:150],
                ip_address=None, user_agent="",
                details={
                    "order_id": order.pk,
                    "reference": order.reference,
                    "customer_id": customer.pk,
                    "total_paid": str(order.total_paid),
                    "line_count": len(created_lines),
                },
            )

            # 5) Entrée de caisse automatique (origin=ORDER, direction=IN)
            from apps.cash import services as cash_services
            try:
                cash_services.create_order_entry(order, actor)
            except Exception as exc:
                raise OrderError(f"Erreur caisse : {exc}", field="cash")
    except OrderError:
        raise
    except Exception as exc:
        # Toute exception inattendue est convertie pour ne pas fuiter 500
        raise OrderError(f"Erreur lors de la validation : {exc}", field="detail")

    return order

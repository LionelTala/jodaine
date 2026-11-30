"""Génération du bon de commande d'approvisionnement en PDF."""
import io
import random
import string
from decimal import Decimal

from django.http import FileResponse
from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
)

JODAINE_BLUE = colors.HexColor("#0d47a1")
JODAINE_LIGHT_BLUE = colors.HexColor("#e3f2fd")
JODAINE_ORANGE = colors.HexColor("#ea580c")
JODAINE_GRAY = colors.HexColor("#f5f5f5")
JODAINE_DARK_GRAY = colors.HexColor("#424242")


def _styles():
    styles = getSampleStyleSheet()
    styles.add(ParagraphStyle(
        name="TitleJodaine", parent=styles["Normal"], fontName="Helvetica-Bold",
        fontSize=20, textColor=JODAINE_BLUE, leading=24,
    ))
    styles.add(ParagraphStyle(
        name="SubTitle", parent=styles["Normal"], fontName="Helvetica-Bold",
        fontSize=12, textColor=JODAINE_DARK_GRAY, leading=16,
    ))
    styles.add(ParagraphStyle(
        name="Small", parent=styles["Normal"], fontSize=8,
        textColor=JODAINE_DARK_GRAY, leading=11,
    ))
    styles.add(ParagraphStyle(
        name="NormalText", parent=styles["Normal"], fontSize=9, leading=12,
    ))
    styles.add(ParagraphStyle(
        name="TableCell", parent=styles["Normal"], fontSize=8, leading=10,
    ))
    styles.add(ParagraphStyle(
        name="TableHeader", parent=styles["Normal"], fontName="Helvetica-Bold",
        fontSize=8, textColor=colors.white,
    ))
    styles.add(ParagraphStyle(
        name="GrandTotal", parent=styles["Normal"], fontName="Helvetica-Bold",
        fontSize=12, alignment=2, textColor=JODAINE_BLUE,
    ))
    return styles


def _fmt(amount):
    return f"{amount:,.0f}".replace(",", " ") + " FCFA"


def _ref():
    now = timezone.now()
    suffix = "".join(random.choices(string.ascii_uppercase + string.digits, k=4))
    return f"BON-{now.strftime('%Y%m%d-%H%M%S')}-{suffix}"


def _header_footer(canvas, doc, meta):
    canvas.saveState()
    width, height = A4
    canvas.setFillColor(JODAINE_BLUE)
    canvas.rect(0, height - 15 * mm, width, 15 * mm, fill=1, stroke=0)
    canvas.setFillColor(colors.white)
    canvas.setFont("Helvetica-Bold", 16)
    canvas.drawString(20 * mm, height - 10 * mm, "JODAINE AFRICA")
    canvas.setFont("Helvetica", 9)
    canvas.drawString(20 * mm, height - 14 * mm, "Bon de commande — Approvisionnement")
    canvas.setFont("Helvetica-Bold", 14)
    canvas.drawRightString(width - 20 * mm, height - 10 * mm, "BON DE COMMANDE")
    canvas.setFont("Helvetica", 9)
    canvas.drawRightString(width - 20 * mm, height - 14 * mm, f"Réf : {meta['reference']}")

    canvas.setStrokeColor(JODAINE_LIGHT_BLUE)
    canvas.setLineWidth(0.5)
    canvas.line(20 * mm, 20 * mm, width - 20 * mm, 20 * mm)
    canvas.setFillColor(JODAINE_DARK_GRAY)
    canvas.setFont("Helvetica", 8)
    canvas.drawString(
        20 * mm, 15 * mm,
        f"Généré le {meta['generated_at']} par {meta['generated_by']}",
    )
    canvas.drawRightString(width - 20 * mm, 15 * mm, f"Page {canvas.getPageNumber()}")
    canvas.restoreState()


def _lines_table(lines, styles):
    header = [
        Paragraph("Référence", styles["TableHeader"]),
        Paragraph("Produit", styles["TableHeader"]),
        Paragraph("Marque", styles["TableHeader"]),
        Paragraph("Cond.", styles["TableHeader"]),
        Paragraph("Qté", styles["TableHeader"]),
        Paragraph("P.U. achat", styles["TableHeader"]),
        Paragraph("Total", styles["TableHeader"]),
    ]
    rows = [header]
    for line in lines:
        rows.append([
            Paragraph(line["reference"], styles["TableCell"]),
            Paragraph(line["name"], styles["TableCell"]),
            Paragraph(line["brand"], styles["TableCell"]),
            Paragraph(line["pack_label"], styles["TableCell"]),
            Paragraph(str(line["quantity_packs"]), styles["TableCell"]),
            Paragraph(_fmt(line["purchase_price_pack"]), styles["TableCell"]),
            Paragraph(_fmt(line["line_total"]), styles["TableCell"]),
        ])
    t = Table(rows, colWidths=[22 * mm, 40 * mm, 25 * mm, 18 * mm, 12 * mm, 25 * mm, 28 * mm], repeatRows=1)
    style = [
        ("BACKGROUND", (0, 0), (-1, 0), JODAINE_BLUE),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.lightgrey),
        ("BOX", (0, 0), (-1, -1), 0.5, JODAINE_BLUE),
        ("ALIGN", (4, 0), (-1, -1), "RIGHT"),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]
    for i in range(1, len(rows)):
        if i % 2 == 0:
            style.append(("BACKGROUND", (0, i), (-1, i), JODAINE_LIGHT_BLUE))
    t.setStyle(TableStyle(style))
    return t


def _totals(total, lines_count, styles):
    rows = [
        [Paragraph(f"<b>Lignes</b> : {lines_count}", styles["NormalText"]), ""],
        [Paragraph("<b>TOTAL GÉNÉRAL</b>", styles["GrandTotal"]),
         Paragraph(_fmt(total), styles["GrandTotal"])],
    ]
    t = Table(rows, colWidths=[80 * mm, 90 * mm])
    t.setStyle(TableStyle([
        ("ALIGN", (0, 0), (-1, -1), "RIGHT"),
        ("LINEABOVE", (0, 1), (-1, 1), 1, JODAINE_ORANGE),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    return t


def build_procurement_pdf(lines, generated_by):
    """Construit le PDF et retourne un `FileResponse` en pièce jointe."""
    reference = _ref()
    now = timezone.now()

    total_general = sum(Decimal(str(l["line_total"])) for l in lines)

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=A4,
        leftMargin=20 * mm, rightMargin=20 * mm,
        topMargin=30 * mm, bottomMargin=30 * mm,
        title=f"Bon de commande {reference}",
    )
    styles = _styles()
    story = []
    story.append(Spacer(1, 5 * mm))

    story.append(Paragraph("<b>DÉTAIL DES PRODUITS</b>", styles["SubTitle"]))
    story.append(Spacer(1, 3 * mm))
    story.append(_lines_table(lines, styles))
    story.append(Spacer(1, 6 * mm))
    story.append(_totals(total_general, len(lines), styles))

    meta = {
        "reference": reference,
        "generated_by": generated_by,
        "generated_at": now.strftime("%d/%m/%Y à %H:%M"),
    }
    doc.build(
        story,
        onFirstPage=lambda c, d: _header_footer(c, d, meta),
        onLaterPages=lambda c, d: _header_footer(c, d, meta),
    )
    buffer.seek(0)
    filename = f"bon_approvisionnement_{now.strftime('%Y%m%d_%H%M%S')}.pdf"
    return FileResponse(buffer, as_attachment=True, filename=filename), reference

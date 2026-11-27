"""Génération du rapport PDF bancaire avec ReportLab."""
import io
from decimal import Decimal

from django.http import FileResponse
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle,
)

JODAINE_BLUE = colors.HexColor("#0d47a1")
JODAINE_LIGHT_BLUE = colors.HexColor("#e3f2fd")
JODAINE_GREEN = colors.HexColor("#2e7d32")
JODAINE_RED = colors.HexColor("#c62828")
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
        name="TotalLabel", parent=styles["Normal"], fontSize=10, alignment=2,
    ))
    styles.add(ParagraphStyle(
        name="TotalValue", parent=styles["Normal"], fontSize=10, alignment=2,
    ))
    styles.add(ParagraphStyle(
        name="GrandTotal", parent=styles["Normal"], fontName="Helvetica-Bold",
        fontSize=12, alignment=2, textColor=JODAINE_BLUE,
    ))
    return styles


def _fmt(amount):
    return f"{amount:,.0f}".replace(",", " ") + " FCFA"


def _header_footer(canvas, doc, meta):
    canvas.saveState()
    width, height = A4
    canvas.setFillColor(JODAINE_BLUE)
    canvas.rect(0, height - 15 * mm, width, 15 * mm, fill=1, stroke=0)
    canvas.setFillColor(colors.white)
    canvas.setFont("Helvetica-Bold", 16)
    canvas.drawString(20 * mm, height - 10 * mm, "JODAINE AFRICA")
    canvas.setFont("Helvetica", 9)
    canvas.drawString(20 * mm, height - 14 * mm, "Rapport bancaire")
    canvas.setFont("Helvetica-Bold", 14)
    canvas.drawRightString(width - 20 * mm, height - 10 * mm, "RELEVÉ BANCAIRE")
    canvas.setFont("Helvetica", 9)
    canvas.drawRightString(
        width - 20 * mm, height - 14 * mm, f"Généré le {meta['generated_at']}",
    )

    canvas.setStrokeColor(JODAINE_LIGHT_BLUE)
    canvas.setLineWidth(0.5)
    canvas.line(20 * mm, 20 * mm, width - 20 * mm, 20 * mm)
    canvas.setFillColor(JODAINE_DARK_GRAY)
    canvas.setFont("Helvetica", 8)
    canvas.drawString(
        20 * mm, 15 * mm,
        f"Par : {meta['generated_by']} — {meta['bank_name']} ({meta['account_number']})",
    )
    canvas.drawRightString(width - 20 * mm, 15 * mm, f"Page {canvas.getPageNumber()}")
    canvas.restoreState()


def _account_block(account, styles):
    rows = [
        [Paragraph("<b>COMPTE BANCAIRE</b>", styles["SubTitle"])],
        [Paragraph(f"<b>Banque</b> : {account.bank_name}", styles["NormalText"])],
        [Paragraph(f"<b>Intitulé</b> : {account.account_holder}", styles["NormalText"])],
        [Paragraph(f"<b>Référence</b> : {account.account_number}", styles["NormalText"])],
    ]
    t = Table(rows, colWidths=[170 * mm])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), JODAINE_LIGHT_BLUE),
        ("BOX", (0, 0), (-1, -1), 0.5, JODAINE_BLUE),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    return t


def _filters_block(filters, styles):
    rows = [[Paragraph("<b>FILTRES APPLIQUÉS</b>", styles["SubTitle"])]]
    if not filters:
        rows.append([Paragraph("Aucun filtre (toutes les opérations).", styles["NormalText"])])
    else:
        for label, value in filters:
            rows.append([Paragraph(f"<b>{label}</b> : {value}", styles["NormalText"])])
    t = Table(rows, colWidths=[170 * mm])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), JODAINE_GRAY),
        ("BOX", (0, 0), (-1, -1), 0.5, JODAINE_DARK_GRAY),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    return t


def _totals_block(opening, total_dep, total_wit, closing, count, styles):
    rows = [
        [Paragraph("Solde d''ouverture", styles["TotalLabel"]),
         Paragraph(_fmt(opening), styles["TotalValue"])],
        [Paragraph("Total des dépôts", styles["TotalLabel"]),
         Paragraph(_fmt(total_dep), styles["TotalValue"])],
        [Paragraph("Total des retraits", styles["TotalLabel"]),
         Paragraph(_fmt(total_wit), styles["TotalValue"])],
        [Paragraph("Solde de clôture", styles["GrandTotal"]),
         Paragraph(_fmt(closing), styles["GrandTotal"])],
        [Paragraph("Nombre d''opérations", styles["TotalLabel"]),
         Paragraph(str(count), styles["TotalValue"])],
    ]
    t = Table(rows, colWidths=[70 * mm, 100 * mm])
    t.setStyle(TableStyle([
        ("ALIGN", (0, 0), (-1, -1), "RIGHT"),
        ("LINEABOVE", (0, -2), (-1, -2), 1, JODAINE_BLUE),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    return t


def _transactions_table(transactions, styles):
    header = [
        Paragraph("Date", styles["TableHeader"]),
        Paragraph("Référence", styles["TableHeader"]),
        Paragraph("Description", styles["TableHeader"]),
        Paragraph("Réf. externe", styles["TableHeader"]),
        Paragraph("Montant", styles["TableHeader"]),
    ]
    rows = [header]
    for t in transactions:
        date_str = t.created_at.strftime("%d/%m/%Y %H:%M")
        amount = Decimal(t.amount)
        sign = "+" if t.direction == "DEPOSIT" else "-"
        color = JODAINE_GREEN if t.direction == "DEPOSIT" else JODAINE_RED
        desc = t.description or "—"
        if t.is_counter_operation and t.reverses_id:
            desc = f"Annulation de {t.reverses.reference} : {desc}"
        elif t.is_cancelled:
            rev = t.reversed_by.first()
            if rev:
                desc = f"{desc} [Annulée par {rev.reference}]"
        ext = t.external_reference or "—"
        rows.append([
            Paragraph(date_str, styles["TableCell"]),
            Paragraph(t.reference, styles["TableCell"]),
            Paragraph(desc, styles["TableCell"]),
            Paragraph(ext, styles["TableCell"]),
            Paragraph(
                f'<font color="#{color.hexval()[2:]}">{sign} {_fmt(amount)}</font>',
                styles["TableCell"],
            ),
        ])
    t = Table(rows, colWidths=[22 * mm, 30 * mm, 55 * mm, 30 * mm, 33 * mm], repeatRows=1)
    style = [
        ("BACKGROUND", (0, 0), (-1, 0), JODAINE_BLUE),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.lightgrey),
        ("BOX", (0, 0), (-1, -1), 0.5, JODAINE_BLUE),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]
    for i in range(1, len(rows)):
        if i % 2 == 0:
            style.append(("BACKGROUND", (0, i), (-1, i), JODAINE_LIGHT_BLUE))
    t.setStyle(TableStyle(style))
    return t


def build_bank_report_pdf(transactions, opening, total_dep, total_wit, closing,
                          count, filters, account, generated_by, generated_at):
    """Construit le rapport bancaire PDF (FileResponse inline)."""
    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer, pagesize=A4,
        leftMargin=20 * mm, rightMargin=20 * mm,
        topMargin=30 * mm, bottomMargin=30 * mm,
        title="Relevé bancaire",
    )
    styles = _styles()
    story = []
    story.append(Spacer(1, 5 * mm))
    story.append(_account_block(account, styles))
    story.append(Spacer(1, 4 * mm))
    story.append(_filters_block(filters, styles))
    story.append(Spacer(1, 6 * mm))
    story.append(_totals_block(opening, total_dep, total_wit, closing, count, styles))
    story.append(Spacer(1, 6 * mm))
    if transactions:
        story.append(Paragraph(
            f"<b>DÉTAIL DES OPÉRATIONS</b> ({len(transactions)})", styles["SubTitle"],
        ))
        story.append(Spacer(1, 3 * mm))
        story.append(_transactions_table(transactions, styles))
    else:
        story.append(Paragraph("Aucune opération pour ces filtres.", styles["NormalText"]))

    meta = {
        "generated_by": generated_by,
        "generated_at": generated_at,
        "bank_name": account.bank_name or "—",
        "account_number": account.account_number or "—",
    }
    doc.build(
        story,
        onFirstPage=lambda c, d: _header_footer(c, d, meta),
        onLaterPages=lambda c, d: _header_footer(c, d, meta),
    )
    buffer.seek(0)
    return FileResponse(
        buffer, as_attachment=False,
        filename=f"releve_bancaire_{generated_at.replace(' ', '_').replace(':', '')}.pdf",
    )

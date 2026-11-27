"""Génération des documents PDF d'une commande avec ReportLab."""
import io
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether
)
from django.http import FileResponse

# Couleurs de la charte Jodaine Africa
JODAINE_BLUE = colors.HexColor("#0d47a1")
JODAINE_LIGHT_BLUE = colors.HexColor("#e3f2fd")
JODAINE_GRAY = colors.HexColor("#f5f5f5")
JODAINE_DARK_GRAY = colors.HexColor("#424242")

_DOC_TITLES = {
    "order": "BON DE COMMANDE",
    "invoice": "FACTURE",
    "receipt": "REÇU DE PAIEMENT",
}

def _styles():
    styles = getSampleStyleSheet()
    
    styles.add(ParagraphStyle(
        name="CompanyName", parent=styles["Normal"], fontName="Helvetica-Bold", 
        fontSize=18, textColor=JODAINE_BLUE, leading=22,
    ))
    styles.add(ParagraphStyle(
        name="DocTitle", parent=styles["Normal"], fontName="Helvetica-Bold", 
        fontSize=22, textColor=JODAINE_DARK_GRAY, leading=26, alignment=2, # 2 = right
    ))
    styles.add(ParagraphStyle(
        name="NormalBold", parent=styles["Normal"], fontName="Helvetica-Bold", 
        fontSize=10, leading=14,
    ))
    styles.add(ParagraphStyle(
        name="NormalText", parent=styles["Normal"], fontSize=10, leading=14,
    ))
    styles.add(ParagraphStyle(
        name="SmallText", parent=styles["Normal"], fontSize=8, textColor=JODAINE_DARK_GRAY, leading=12,
    ))
    styles.add(ParagraphStyle(
        name="TableHeader", parent=styles["Normal"], fontName="Helvetica-Bold", 
        fontSize=9, textColor=colors.white, alignment=1 # 1 = center
    ))
    styles.add(ParagraphStyle(
        name="TableCell", parent=styles["Normal"], fontSize=9, leading=12,
    ))
    styles.add(ParagraphStyle(
        name="TableCellRight", parent=styles["Normal"], fontSize=9, leading=12, alignment=2,
    ))
    styles.add(ParagraphStyle(
        name="TotalLabel", parent=styles["Normal"], fontSize=10, alignment=2,
    ))
    styles.add(ParagraphStyle(
        name="TotalValue", parent=styles["Normal"], fontSize=10, alignment=2,
    ))
    styles.add(ParagraphStyle(
        name="GrandTotalLabel", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=12, alignment=2,
    ))
    styles.add(ParagraphStyle(
        name="GrandTotalValue", parent=styles["Normal"], fontName="Helvetica-Bold", fontSize=12, alignment=2, textColor=JODAINE_BLUE,
    ))
    return styles

def _header_footer(canvas, doc, order, doc_type):
    """Dessine l'en-tête et le pied de page sur chaque page."""
    canvas.saveState()
    width, height = A4
    
    # --- HEADER ---
    # Ligne bleue en haut
    canvas.setFillColor(JODAINE_BLUE)
    canvas.rect(0, height - 15*mm, width, 15*mm, fill=1, stroke=0)
    
    # Logo textuel (à remplacer par une image si tu as le fichier)
    canvas.setFillColor(colors.white)
    canvas.setFont("Helvetica-Bold", 16)
    canvas.drawString(20*mm, height - 10*mm, "JODAINE AFRICA")
    
    canvas.setFont("Helvetica", 9)
    canvas.drawString(20*mm, height - 14*mm, "Dépôt de boissons — Douala, Cameroun")
    
    # Titre du document à droite
    canvas.setFont("Helvetica-Bold", 14)
    canvas.drawRightString(width - 20*mm, height - 10*mm, _DOC_TITLES[doc_type])
    canvas.setFont("Helvetica", 10)
    canvas.drawRightString(width - 20*mm, height - 14*mm, f"Réf : {order.reference}")
    
    # --- FOOTER ---
    canvas.setStrokeColor(JODAINE_LIGHT_BLUE)
    canvas.setLineWidth(0.5)
    canvas.line(20*mm, 20*mm, width - 20*mm, 20*mm)
    
    canvas.setFillColor(JODAINE_DARK_GRAY)
    canvas.setFont("Helvetica", 8)
    canvas.drawString(20*mm, 15*mm, "Jodaine Africa — Logiciel de gestion de dépôt de boissons.")
    
    # Numéro de page
    page_num = canvas.getPageNumber()
    canvas.drawRightString(width - 20*mm, 15*mm, f"Page {page_num}")
    
    canvas.restoreState()

def _build_client_block(order, styles):
    c = order.customer
    client_info = [
        [Paragraph("<b>CLIENT</b>", styles["SmallText"])],
        [Paragraph(f"<b>{c.name}</b>", styles["NormalBold"])],
    ]
    if c.contact_name:
        client_info.append([Paragraph(f"Contact : {c.contact_name}", styles["NormalText"])])
    client_info.append([Paragraph(f"Tél : {c.phone}", styles["NormalText"])])
    client_info.append([Paragraph(f"Ville : {c.city}" + (f" — {c.district}" if c.district else ""), styles["NormalText"])])
    
    t = Table(client_info, colWidths=[80*mm])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), JODAINE_GRAY),
        ("PADDING", (0, 0), (-1, -1), 4),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
    ]))
    return t

def _build_dates_block(order, styles):
    date_str = order.created_at.strftime('%d/%m/%Y à %H:%M')
    info = [
        [Paragraph("<b>DATE D'ÉMISSION</b>", styles["SmallText"])],
        [Paragraph(date_str, styles["NormalText"])],
    ]
    t = Table(info, colWidths=[60*mm])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), JODAINE_GRAY),
        ("PADDING", (0, 0), (-1, -1), 4),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ALIGN", (0, 0), (-1, -1), "RIGHT"),
    ]))
    return t

def _build_lines_table(order, styles):
    header = [
        Paragraph("Produit", styles["TableHeader"]),
        Paragraph("Format", styles["TableHeader"]),
        Paragraph("Qté", styles["TableHeader"]),
        Paragraph("P.U.", styles["TableHeader"]),
        Paragraph("Total", styles["TableHeader"]),
    ]
    rows = [header]
    
    for ol in order.lines.select_related("product").all():
        product_text = f"<b>{ol.product.reference}</b><br/>{ol.product.name}"
        rows.append([
            Paragraph(product_text, styles["TableCell"]),
            Paragraph(ol.get_format_display(), styles["TableCell"]),
            Paragraph(str(ol.quantity), styles["TableCellRight"]),
            Paragraph(f"{ol.applied_unit_price:,.0f}".replace(",", " "), styles["TableCellRight"]),
            Paragraph(f"{ol.line_total:,.0f}".replace(",", " "), styles["TableCellRight"]),
        ])
        
    t = Table(rows, colWidths=[80*mm, 30*mm, 15*mm, 30*mm, 30*mm], repeatRows=1)
    style = [
        ("BACKGROUND", (0, 0), (-1, 0), JODAINE_BLUE),
        ("ALIGN", (0, 0), (-1, -1), "LEFT"),
        ("ALIGN", (2, 0), (-1, -1), "RIGHT"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.lightgrey),
        ("BOX", (0, 0), (-1, -1), 0.5, JODAINE_BLUE),
        ("TOPPADDING", (0, 0), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
    ]
    # Lignes alternées (Zebra)
    for i in range(1, len(rows)):
        if i % 2 == 0:
            style.append(("BACKGROUND", (0, i), (-1, i), JODAINE_LIGHT_BLUE))
            
    t.setStyle(TableStyle(style))
    return t

def _build_totals_table(order, styles):
    rows = [
        [Paragraph("Total catalogue", styles["TotalLabel"]), Paragraph(f"{order.total_catalogue:,.0f} FCFA".replace(",", " "), styles["TotalValue"])],
    ]
    if order.total_discount > 0:
        rows.append([
            Paragraph("Remise totale", styles["TotalLabel"]), 
            Paragraph(f"- {order.total_discount:,.0f} FCFA".replace(",", " "), styles["TotalValue"])
        ])
        
    rows.append([Paragraph("", styles["Normal"]), Paragraph("", styles["Normal"])]) # Espace
    rows.append([
        Paragraph("<b>TOTAL À PAYER</b>", styles["GrandTotalLabel"]), 
        Paragraph(f"<b>{order.total_paid:,.0f} FCFA</b>".replace(",", " "), styles["GrandTotalValue"])
    ])
    
    t = Table(rows, colWidths=[50*mm, 50*mm])
    t.setStyle(TableStyle([
        ("ALIGN", (0, 0), (-1, -1), "RIGHT"),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LINEABOVE", (0, -1), (-1, -1), 1, JODAINE_BLUE),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
    ]))
    return t

def _build_payment_info(order, styles):
    status_text = "Payé" if order.payment_status == "PAID" else "Non payé"
    info = [
        [Paragraph("<b>INFORMATIONS DE PAIEMENT</b>", styles["SmallText"])],
        [Paragraph(f"Statut : <b>{status_text}</b>", styles["NormalText"])],
        [Paragraph(f"Enregistré le : {order.payment_recorded_at.strftime('%d/%m/%Y à %H:%M')}", styles["NormalText"])],
    ]
    if order.payment_recorded_by:
        info.append([Paragraph(f"Par : {order.payment_recorded_by.username}", styles["NormalText"])])
        
    t = Table(info, colWidths=[80*mm])
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (0, -1), JODAINE_LIGHT_BLUE),
        ("PADDING", (0, 0), (-1, -1), 6),
        ("BOX", (0, 0), (-1, -1), 0.5, JODAINE_BLUE),
    ]))
    return t

def build_order_pdf(order, doc_type):
    """Construit le PDF et retourne un `FileResponse` en pièce jointe."""
    buffer = io.BytesIO()
    
    # Marges définies : 25mm en haut pour laisser la place au header
    doc = SimpleDocTemplate(
        buffer, pagesize=A4,
        leftMargin=20*mm, rightMargin=20*mm,
        topMargin=30*mm, bottomMargin=30*mm,
        title=f"{_DOC_TITLES[doc_type]} {order.reference}",
    )
    
    styles = _styles()
    story = []
    
    # Espace pour le header dessiné par le canvas
    story.append(Spacer(1, 5*mm))
    
    # Client et Date côte à côte
    client_block = _build_client_block(order, styles)
    date_block = _build_dates_block(order, styles)
    top_row = Table([[client_block, "", date_block]], colWidths=[80*mm, 30*mm, 60*mm])
    top_row.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story.append(top_row)
    story.append(Spacer(1, 10*mm))
    
    # Tableau des lignes
    story.append(_build_lines_table(order, styles))
    story.append(Spacer(1, 10*mm))
    
    # Totaux (alignés à droite)
    totals = _build_totals_table(order, styles)
    totals_wrapper = Table([[ "", totals ]], colWidths=[85*mm, 100*mm])
    totals_wrapper.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP")]))
    story.append(totals_wrapper)
    
    # Infos de paiement (seulement pour facture et reçu)
    if doc_type in ("invoice", "receipt"):
        story.append(Spacer(1, 15*mm))
        story.append(_build_payment_info(order, styles))
        
    # Build avec le numéro de page / header
    doc.build(
        story, 
        onFirstPage=lambda c, d: _header_footer(c, d, order, doc_type),
        onLaterPages=lambda c, d: _header_footer(c, d, order, doc_type)
    )
    
    buffer.seek(0)
    filename = f"{doc_type}_{order.reference}.pdf"
    return FileResponse(buffer, as_attachment=True, filename=filename)
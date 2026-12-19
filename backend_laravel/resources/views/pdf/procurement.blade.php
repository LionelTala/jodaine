<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <title>BON DE COMMANDE {{ $reference }}</title>
    <style>
        * { box-sizing: border-box; }
        body { font-family: Helvetica, Arial, sans-serif; font-size: 9px; color: #424242; margin: 0; padding: 0; }
        .company-header { background: #0d47a1; color: white; padding: 4mm 5mm; margin-bottom: 5mm; }
        .company-header .left { float: left; }
        .company-header .right { float: right; text-align: right; }
        .company-header .company { font-size: 16px; font-weight: bold; margin: 0; }
        .company-header .tagline { font-size: 9px; margin: 0; }
        .company-header .title { font-size: 14px; font-weight: bold; margin: 0; }
        .company-header .ref { font-size: 10px; margin: 0; }
        .clearfix::after { content: ""; display: table; clear: both; }
        .meta-block { background: #f5f5f5; border: 0.5px solid #e0e0e0; padding: 4px 6px; margin-bottom: 4mm; }
        .meta-block .label { font-size: 8px; font-weight: bold; margin: 0 0 2px 0; }
        .meta-block .info { font-size: 10px; margin: 0; line-height: 14px; }
        .section-title { font-size: 12px; font-weight: bold; color: #424242; margin: 4mm 0 2mm 0; }
        table.lines { width: 100%; border-collapse: collapse; margin-bottom: 4mm; }
        table.lines th { background: #0d47a1; color: white; font-size: 8px; font-weight: bold; padding: 4px; text-align: left; border: 0.5px solid #0d47a1; }
        table.lines th.num { text-align: right; }
        table.lines td { padding: 4px; font-size: 8px; border: 0.25px solid #e0e0e0; vertical-align: top; }
        table.lines td.num { text-align: right; }
        table.lines tbody tr:nth-child(even) td { background: #e3f2fd; }
        table.summary { width: 100%; border-collapse: collapse; margin-top: 4mm; }
        table.summary td { padding: 4px 0; font-size: 10px; text-align: right; }
        table.summary tr.grand td { border-top: 1px solid #ea580c; padding-top: 6px; font-weight: bold; font-size: 12px; color: #0d47a1; }
        table.summary td:first-child { text-align: right; }
    </style>
</head>
<body>
    <div class="company-header clearfix">
        <div class="left">
            <p class="company">JODAINE AFRICA</p>
            <p class="tagline">Bon de commande - Approvisionnement</p>
        </div>
        <div class="right">
            <p class="title">BON DE COMMANDE</p>
            <p class="ref">Ref : {{ $reference }}</p>
        </div>
    </div>

    <div class="meta-block">
        <p class="label">DEPOT</p>
        @if ($depot)
            <p class="info"><strong>{{ $depot->name }}</strong></p>
            <p class="info">Code : {{ $depot->code }}</p>
            @if ($depot->address)
                <p class="info">Adresse : {{ $depot->address }}</p>
            @endif
        @else
            <p class="info">Non renseigne</p>
        @endif
    </div>

    <p class="section-title">DETAIL DES PRODUITS</p>
    <table class="lines">
        <thead>
            <tr>
                <th style="width: 17%;">Reference</th>
                <th style="width: 37%;">Produit</th>
                <th style="width: 20%;">Marque</th>
                <th style="width: 13%;">Cond.</th>
                <th class="num" style="width: 13%;">Qte (packs)</th>
            </tr>
        </thead>
        <tbody>
            @foreach ($lines as $line)
                <tr>
                    <td>{{ $line['reference'] }}</td>
                    <td>{{ $line['name'] }}</td>
                    <td>{{ $line['brand'] }}</td>
                    <td>{{ $line['pack_label'] }}</td>
                    <td class="num">{{ $line['quantity_packs'] }}</td>
                </tr>
            @endforeach
        </tbody>
    </table>

    <table class="summary">
        <tr>
            <td>Lignes : <strong>{{ count($lines) }}</strong></td>
            <td></td>
        </tr>
        <tr class="grand">
            <td>TOTAL PACKS</td>
            <td>{{ $totalPacks }}</td>
        </tr>
    </table>

    <p style="margin-top: 6mm; font-size: 8px; color: #424242;">
        Genere le {{ $generated_at }} par {{ $generated_by }}.
    </p>
</body>
</html>
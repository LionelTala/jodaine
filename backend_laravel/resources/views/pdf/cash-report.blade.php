<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <title>RAPPORT DE CAISSE</title>
    <style>
        @page { margin: 30mm 20mm 30mm 20mm; }
        * { box-sizing: border-box; }
        body {
            font-family: Helvetica, Arial, sans-serif;
            font-size: 9px;
            color: #424242;
            margin: 0;
            padding: 0;
        }

        .pdf-header {
            position: fixed;
            top: -25mm;
            left: -20mm;
            right: -20mm;
            height: 15mm;
            background: #0d47a1;
            color: white;
            padding: 2mm 20mm;
        }
        .pdf-header .company { font-size: 16px; font-weight: bold; margin: 0; }
        .pdf-header .tagline { font-size: 9px; margin: 0; }
        .pdf-header .doc-title {
            position: absolute;
            right: 20mm;
            top: 2mm;
            text-align: right;
        }
        .pdf-header .doc-title .title { font-size: 14px; font-weight: bold; margin: 0; }
        .pdf-header .doc-title .ref { font-size: 9px; margin: 0; }

        .pdf-footer {
            position: fixed;
            bottom: -25mm;
            left: -20mm;
            right: -20mm;
            height: 15mm;
            border-top: 0.5px solid #e3f2fd;
            padding: 2mm 20mm;
            font-size: 8px;
            color: #424242;
        }
        .pdf-footer .left { float: left; }
        .pdf-footer .right { float: right; }

        .content { margin-top: 5mm; }

        /* Filtres */
        .filters-block {
            background: #e3f2fd;
            border: 0.5px solid #0d47a1;
            padding: 6px 8px;
            margin-bottom: 6mm;
        }
        .filters-block .label {
            font-size: 12px;
            font-weight: bold;
            color: #424242;
            margin: 0 0 4px 0;
        }
        .filters-block .filter {
            font-size: 9px;
            margin: 0 0 2px 0;
        }

        /* Totaux */
        table.totals {
            width: 100%;
            border-collapse: collapse;
            margin-bottom: 6mm;
        }
        table.totals td {
            padding: 4px 0;
            font-size: 10px;
            text-align: right;
            border: none;
        }
        table.totals tr.net td {
            border-top: 1px solid #0d47a1;
            padding-top: 6px;
            font-weight: bold;
            font-size: 12px;
            color: #0d47a1;
        }
        table.totals td:first-child { text-align: right; }

        /* Tableau des mouvements */
        .section-title {
            font-size: 12px;
            font-weight: bold;
            color: #424242;
            margin: 6mm 0 3mm 0;
        }
        table.movements {
            width: 100%;
            border-collapse: collapse;
        }
        table.movements th {
            background: #0d47a1;
            color: white;
            font-size: 8px;
            font-weight: bold;
            padding: 4px;
            text-align: left;
            border: 0.5px solid #0d47a1;
        }
        table.movements td {
            padding: 4px;
            font-size: 8px;
            border: 0.25px solid #e0e0e0;
            vertical-align: top;
        }
        table.movements tbody tr:nth-child(even) td { background: #e3f2fd; }
        .amount-in { color: #2e7d32; font-weight: bold; }
        .amount-out { color: #c62828; font-weight: bold; }
        .empty { font-size: 10px; }
    </style>
</head>
<body>
    {{-- HEADER --}}
    <div class="pdf-header">
        <div style="float: left;">
            <p class="company">JODAINE AFRICA</p>
            <p class="tagline">Depot de boissons - Douala, Cameroun</p>
        </div>
        <div class="doc-title">
            <p class="title">RAPPORT DE CAISSE</p>
            <p class="ref">Genere le {{ $generated_at }}</p>
        </div>
    </div>

    {{-- FOOTER --}}
    <div class="pdf-footer">
        <span class="left">Par : {{ $generated_by }}</span>
        <span class="right">Page <span class="pagenum"></span></span>
    </div>

    {{-- CONTENU --}}
    <div class="content">
        {{-- FILTRES --}}
        <div class="depot-block" style="background:#f5f5f5;border:0.5px solid #e0e0e0;padding:4px 6px;margin-bottom:4mm;font-size:9px;">
        <strong style="font-size:8px;">DEPOT</strong><br>
        @if ($depot)
            <strong>{{ $depot->name }}</strong> &mdash; Code : {{ $depot->code }}
            @if ($depot->address)
                <br>Adresse : {{ $depot->address }}
            @endif
        @else
            Non renseigne
        @endif
    </div>

    <div class="filters-block">
            <p class="label">FILTRES APPLIQUES</p>
            @if (empty($filters))
                <p class="filter">Aucun filtre (toutes les operations).</p>
            @else
                @foreach ($filters as $f)
                    <p class="filter"><strong>{{ $f[0] }}</strong> : {{ $f[1] }}</p>
                @endforeach
            @endif
        </div>

        {{-- TOTAUX --}}
        <table class="totals">
            <tr>
                <td>Total des entrees</td>
                <td>{{ number_format($total_in, 0, ',', ' ') }} FCFA</td>
            </tr>
            <tr>
                <td>Total des sorties</td>
                <td>{{ number_format($total_out, 0, ',', ' ') }} FCFA</td>
            </tr>
            <tr class="net">
                <td>Solde net</td>
                <td>{{ number_format($balance, 0, ',', ' ') }} FCFA</td>
            </tr>
            <tr>
                <td>Nombre d'operations</td>
                <td>{{ $count_in + $count_out }} (dont {{ $count_in }} entrees, {{ $count_out }} sorties)</td>
            </tr>
        </table>

        {{-- DETAIL DES OPERATIONS --}}
        @if (count($movements) > 0)
            <p class="section-title">DETAIL DES OPERATIONS ({{ count($movements) }})</p>
            <table class="movements">
                <thead>
                    <tr>
                        <th style="width: 12%;">Date</th>
                        <th style="width: 18%;">Reference</th>
                        <th style="width: 35%;">Description</th>
                        <th style="width: 20%;">Categorie</th>
                        <th style="width: 15%;">Montant</th>
                    </tr>
                </thead>
                <tbody>
                    @foreach ($movements as $m)
                        @php
                            $catLabels = \App\Models\CashMovement::expenseCategoryLabels();
                            $cat = $m->expense_category ? ($catLabels[$m->expense_category] ?? $m->expense_category) : '-';
                            $desc = $m->description ?: '-';
                            if ($m->reverses_id) {
                                $revRef = $m->reverses?->reference ?? '?';
                                $desc = "Annulation de {$revRef} : {$desc}";
                            } elseif ($m->reversedBy->isNotEmpty()) {
                                $rev = $m->reversedBy->first();
                                $desc = "{$desc} [Annulee par {$rev->reference}]";
                            }
                            $sign = $m->direction === 'IN' ? '+' : '-';
                            $cls = $m->direction === 'IN' ? 'amount-in' : 'amount-out';
                        @endphp
                        <tr>
                            <td>{{ $m->created_at?->format('d/m/Y H:i') }}</td>
                            <td>{{ $m->reference }}</td>
                            <td>{{ $desc }}</td>
                            <td>{{ $cat }}</td>
                            <td class="{{ $cls }}">{{ $sign }} {{ number_format((float) $m->amount, 0, ',', ' ') }} FCFA</td>
                        </tr>
                    @endforeach
                </tbody>
            </table>
        @else
            <p class="empty">Aucune operation pour ces filtres.</p>
        @endif
    </div>

    <script type="text/php">
        if (isset($pdf)) {
            $text = "Page {PAGE_NUM}";
            $font = $fontMetrics->getFont("Helvetica", "normal");
            $size = 8;
            $x = 500;
            $y = 815;
            $pdf->page_text($x, $y, $text, $font, $size);
        }
    </script>
</body>
</html>
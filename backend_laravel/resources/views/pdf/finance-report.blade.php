<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <title>RAPPORT FINANCIER - {{ $period['label'] ?? '' }}</title>
    <style>
        * { box-sizing: border-box; }
        body { font-family: Helvetica, Arial, sans-serif; font-size: 9px; color: #424242; margin: 0; padding: 0; }
        .company-header { background: #0d47a1; color: white; padding: 4mm 5mm; margin-bottom: 4mm; }
        .company-header .left { float: left; }
        .company-header .right { float: right; text-align: right; }
        .company-header .company { font-size: 16px; font-weight: bold; margin: 0; }
        .company-header .tagline { font-size: 9px; margin: 0; }
        .company-header .title { font-size: 14px; font-weight: bold; margin: 0; }
        .company-header .ref { font-size: 9px; margin: 0; }
        .clearfix::after { content: ""; display: table; clear: both; }

        .meta-block { background: #f5f5f5; border: 0.5px solid #e0e0e0; padding: 4px 6px; margin-bottom: 3mm; }
        .meta-block .label { font-size: 8px; font-weight: bold; margin: 0 0 2px 0; }
        .meta-block .info { font-size: 9px; margin: 0; line-height: 13px; }

        .section-title { font-size: 11px; font-weight: bold; color: #0d47a1; margin: 4mm 0 2mm 0; border-bottom: 1px solid #e3f2fd; padding-bottom: 1mm; }

        table.kpi { width: 100%; border-collapse: collapse; margin-bottom: 3mm; }
        table.kpi td { padding: 4px; font-size: 9px; text-align: center; border: 0.5px solid #e0e0e0; background: #f8fafc; }
        table.kpi .label { font-size: 7px; font-weight: bold; text-transform: uppercase; color: #64748b; }
        table.kpi .value { font-size: 12px; font-weight: bold; color: #0d47a1; }

        table.data { width: 100%; border-collapse: collapse; margin-bottom: 3mm; }
        table.data th { background: #0d47a1; color: white; font-size: 8px; font-weight: bold; padding: 4px; text-align: left; border: 0.5px solid #0d47a1; }
        table.data th.num { text-align: right; }
        table.data td { padding: 4px; font-size: 8px; border: 0.25px solid #e0e0e0; vertical-align: top; }
        table.data td.num { text-align: right; }
        table.data td.neg { color: #c62828; font-weight: bold; }
        table.data tbody tr:nth-child(even) td { background: #e3f2fd; }
        table.data tr.best td { background: #f0fdf4; font-weight: bold; }

        .summary-box {
            background: #e8f5e9; border: 1px solid #10b981; padding: 4px 6px; margin-top: 3mm;
        }
        .summary-box .label { font-size: 8px; font-weight: bold; margin: 0 0 2px 0; color: #065f46; }
        .summary-box .info { font-size: 9px; margin: 0; line-height: 13px; }
        .summary-box .big { font-size: 12px; font-weight: bold; color: #065f46; }

        .empty { font-size: 10px; color: #64748b; font-style: italic; }
        .footer { margin-top: 5mm; font-size: 7px; color: #64748b; text-align: center; }
    </style>
</head>
<body>
    <div class="company-header clearfix">
        <div class="left">
            <p class="company">JODAINE AFRICA</p>
            <p class="tagline">Rapport financier - Marges et benefices</p>
        </div>
        <div class="right">
            <p class="title">RAPPORT FINANCIER</p>
            <p class="ref">Genere le {{ $generatedAt }}</p>
        </div>
    </div>

    <div class="meta-block">
        <p class="label">PERIODE</p>
        <p class="info"><strong>{{ $period['label'] ?? '' }}</strong> ({{ $period['date_from'] ?? '' }} -> {{ $period['date_to'] ?? '' }})</p>
        <p class="info">Perimetre : {{ $scope === 'GLOBAL' ? 'Tous les depots' : 'Depot #' . ($depotId ?? '-') }}</p>
    </div>

    <p class="section-title">SYNTHESE GLOBALE</p>
    <table class="kpi">
        <tr>
            <td><div class="label">Chiffre d'affaires</div><div class="value">{{ number_format($summary['total_revenue'], 0, ',', ' ') }} FCFA</div></td>
            <td><div class="label">Cout d'achat</div><div class="value">{{ number_format($summary['total_cost'], 0, ',', ' ') }} FCFA</div></td>
            <td><div class="label">Benefice net</div><div class="value" style="color: {{ $summary['total_profit'] >= 0 ? '#065f46' : '#c62828' }};">{{ number_format($summary['total_profit'], 0, ',', ' ') }} FCFA</div></td>
            <td><div class="label">Marge</div><div class="value">{{ number_format($summary['margin_percent'], 2, ',', ' ') }} %</div></td>
            <td><div class="label">Commandes</div><div class="value">{{ $summary['orders_count'] }}</div></td>
            <td><div class="label">Lignes</div><div class="value">{{ $summary['lines_count'] }}</div></td>
        </tr>
    </table>

    <p class="section-title">BENEFICE PAR FORMAT</p>
    @if (empty($summary['by_format']))
        <p class="empty">Aucune vente sur cette periode.</p>
    @else
        <table class="data">
            <thead>
                <tr>
                    <th style="width: 18%;">Format</th>
                    <th class="num" style="width: 10%;">Quantite</th>
                    <th class="num" style="width: 18%;">CA</th>
                    <th class="num" style="width: 18%;">Cout</th>
                    <th class="num" style="width: 18%;">Benefice</th>
                    <th class="num" style="width: 18%;">Marge %</th>
                </tr>
            </thead>
            <tbody>
                @foreach ($byFormatRows as $row)
                    <tr class="{{ $row['is_best'] ? 'best' : '' }}">
                        <td>{{ $row['label'] }} @if ($row['is_best']) (le plus rentable) @endif</td>
                        <td class="num">{{ $row['quantity'] }}</td>
                        <td class="num">{{ number_format($row['revenue'], 0, ',', ' ') }}</td>
                        <td class="num">{{ number_format($row['cost'], 0, ',', ' ') }}</td>
                        <td class="num {{ $row['profit'] < 0 ? 'neg' : '' }}">{{ number_format($row['profit'], 0, ',', ' ') }}</td>
                        <td class="num">{{ number_format($row['margin_percent'], 2, ',', ' ') }} %</td>
                    </tr>
                @endforeach
            </tbody>
        </table>
    @endif

    <p class="section-title">DETAIL PAR PRODUIT ({{ count($productRows) }})</p>
    @if (empty($productRows))
        <p class="empty">Aucun produit vendu sur cette periode.</p>
    @else
        <table class="data">
            <thead>
                <tr>
                    <th style="width: 30%;">Produit</th>
                    <th style="width: 14%;">Marque</th>
                    <th class="num" style="width: 9%;">Qte</th>
                    <th class="num" style="width: 12%;">CA</th>
                    <th class="num" style="width: 12%;">Cout</th>
                    <th class="num" style="width: 12%;">Benefice</th>
                    <th class="num" style="width: 11%;">Marge %</th>
                </tr>
            </thead>
            <tbody>
                @foreach ($productRows as $row)
                    <tr>
                        <td>{{ $row['name'] }} @if ($row['reference']) ({{ $row['reference'] }}) @endif</td>
                        <td>{{ $row['brand'] ?: '-' }}</td>
                        <td class="num">{{ $row['quantity_sold'] }}</td>
                        <td class="num">{{ number_format($row['revenue'], 0, ',', ' ') }}</td>
                        <td class="num">{{ number_format($row['cost'], 0, ',', ' ') }}</td>
                        <td class="num {{ $row['profit'] < 0 ? 'neg' : '' }}">{{ number_format($row['profit'], 0, ',', ' ') }}</td>
                        <td class="num">{{ number_format($row['margin_percent'], 2, ',', ' ') }} %</td>
                    </tr>
                @endforeach
            </tbody>
        </table>
    @endif

    @if (! empty($topProducts))
        <p class="section-title">TOP 10 PRODUITS PAR BENEFICE</p>
        <table class="data">
            <thead>
                <tr>
                    <th style="width: 5%;">#</th>
                    <th style="width: 37%;">Produit</th>
                    <th style="width: 15%;">Marque</th>
                    <th class="num" style="width: 10%;">Qte</th>
                    <th class="num" style="width: 16%;">Benefice</th>
                    <th class="num" style="width: 17%;">Marge %</th>
                </tr>
            </thead>
            <tbody>
                @foreach ($topProducts as $i => $row)
                    <tr>
                        <td>{{ $i + 1 }}</td>
                        <td>{{ $row['name'] }} @if ($row['reference']) ({{ $row['reference'] }}) @endif</td>
                        <td>{{ $row['brand'] ?: '-' }}</td>
                        <td class="num">{{ $row['quantity_sold'] }}</td>
                        <td class="num {{ $row['profit'] < 0 ? 'neg' : '' }}">{{ number_format($row['profit'], 0, ',', ' ') }}</td>
                        <td class="num">{{ number_format($row['margin_percent'], 2, ',', ' ') }} %</td>
                    </tr>
                @endforeach
            </tbody>
        </table>
    @endif

    <div class="summary-box">
        <p class="label">RECAPITULATIF</p>
        <p class="info">Chiffre d'affaires total : <strong>{{ number_format($summary['total_revenue'], 0, ',', ' ') }} FCFA</strong></p>
        <p class="info">Cout d'achat total : <strong>{{ number_format($summary['total_cost'], 0, ',', ' ') }} FCFA</strong></p>
        <p class="info big">Benefice net total : {{ number_format($summary['total_profit'], 0, ',', ' ') }} FCFA ({{ number_format($summary['margin_percent'], 2, ',', ' ') }} %)</p>
    </div>

    <p class="footer">
        Jodaine Africa - Rapport financier - Genere le {{ $generatedAt }} par {{ $generatedBy }}
    </p>
</body>
</html>
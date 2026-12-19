<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <title>RAPPORT BANCAIRE</title>
    <style>
        * { box-sizing: border-box; }
        body {
            font-family: Helvetica, Arial, sans-serif;
            font-size: 9px;
            color: #424242;
            margin: 0;
            padding: 0;
        }
        .company-header {
            background: #0d47a1;
            color: white;
            padding: 4mm 5mm;
            margin-bottom: 5mm;
        }
        .company-header .left { float: left; }
        .company-header .right { float: right; text-align: right; }
        .company-header .company { font-size: 16px; font-weight: bold; margin: 0; }
        .company-header .tagline { font-size: 9px; margin: 0; }
        .company-header .title { font-size: 14px; font-weight: bold; margin: 0; }
        .company-header .ref { font-size: 9px; margin: 0; }
        .clearfix::after { content: ""; display: table; clear: both; }

        .account-block {
            background: #f5f5f5;
            border: 0.5px solid #e0e0e0;
            padding: 4px 6px;
            margin-bottom: 4mm;
        }
        .account-block .label { font-size: 8px; font-weight: bold; margin: 0 0 2px 0; }
        .account-block .info { font-size: 10px; margin: 0; line-height: 14px; }
        .account-block .two-col { width: 100%; }
        .account-block .two-col .col { display: inline-block; width: 49%; vertical-align: top; }

        .filters-block {
            background: #e3f2fd;
            border: 0.5px solid #0d47a1;
            padding: 6px 8px;
            margin-bottom: 6mm;
        }
        .filters-block .label { font-size: 12px; font-weight: bold; margin: 0 0 4px 0; }
        .filters-block .filter { font-size: 9px; margin: 0 0 2px 0; }

        table.totals { width: 100%; border-collapse: collapse; margin-bottom: 6mm; }
        table.totals td { padding: 4px 0; font-size: 10px; text-align: right; border: none; }
        table.totals tr.net td {
            border-top: 1px solid #0d47a1;
            padding-top: 6px;
            font-weight: bold;
            font-size: 12px;
            color: #0d47a1;
        }
        table.totals td:first-child { text-align: right; }

        .section-title { font-size: 12px; font-weight: bold; margin: 6mm 0 3mm 0; }

        table.transactions { width: 100%; border-collapse: collapse; }
        table.transactions th {
            background: #0d47a1;
            color: white;
            font-size: 8px;
            font-weight: bold;
            padding: 4px;
            text-align: left;
            border: 0.5px solid #0d47a1;
        }
        table.transactions td {
            padding: 4px;
            font-size: 8px;
            border: 0.25px solid #e0e0e0;
            vertical-align: top;
        }
        table.transactions tbody tr:nth-child(even) td { background: #e3f2fd; }
        .amount-dep { color: #2e7d32; font-weight: bold; }
        .amount-wit { color: #c62828; font-weight: bold; }
        .empty { font-size: 10px; }
    </style>
</head>
<body>
    <div class="company-header clearfix">
        <div class="left">
            <p class="company">JODAINE AFRICA</p>
            <p class="tagline">Depot de boissons - Douala, Cameroun</p>
        </div>
        <div class="right">
            <p class="title">RAPPORT BANCAIRE</p>
            <p class="ref">Genere le {{ $generated_at }}</p>
        </div>
    </div>

    {{-- Compte bancaire --}}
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

    <div class="account-block">
        <p class="label">COMPTE BANCAIRE</p>
        @if ($account)
            <p class="info"><strong>{{ $account->bank_name ?: 'Non renseigne' }}</strong></p>
            <p class="info">Intitule : {{ $account->account_holder ?: '-' }}</p>
            <p class="info">Numero : {{ $account->account_number ?: '-' }}</p>
            @if ($account->extra_info)
                <p class="info">{{ $account->extra_info }}</p>
            @endif
        @else
            <p class="info">Aucun compte renseigne.</p>
        @endif
    </div>

    {{-- Filtres --}}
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

    {{-- Totaux avec solde d'ouverture / fermeture --}}
    <table class="totals">
        <tr>
            <td>Solde d'ouverture</td>
            <td>{{ number_format($opening, 0, ',', ' ') }} FCFA</td>
        </tr>
        <tr>
            <td>Total des depots</td>
            <td>{{ number_format($total_deposits, 0, ',', ' ') }} FCFA</td>
        </tr>
        <tr>
            <td>Total des retraits</td>
            <td>{{ number_format($total_withdrawals, 0, ',', ' ') }} FCFA</td>
        </tr>
        <tr class="net">
            <td>Solde de cloture</td>
            <td>{{ number_format($closing, 0, ',', ' ') }} FCFA</td>
        </tr>
        <tr>
            <td>Nombre d'operations</td>
            <td>{{ $total_count }}</td>
        </tr>
    </table>

    {{-- Transactions --}}
    @if (count($transactions) > 0)
        <p class="section-title">DETAIL DES OPERATIONS ({{ count($transactions) }})</p>
        <table class="transactions">
            <thead>
                <tr>
                    <th style="width: 12%;">Date</th>
                    <th style="width: 17%;">Reference</th>
                    <th style="width: 28%;">Description</th>
                    <th style="width: 13%;">Ref. externe</th>
                    <th style="width: 15%;">Montant</th>
                    <th style="width: 15%;">Statut</th>
                </tr>
            </thead>
            <tbody>
                @foreach ($transactions as $t)
                    @php
                        $desc = $t->description ?: '-';
                        if ($t->reverses_id) {
                            $revRef = $t->reverses?->reference ?? '?';
                            $desc = "Annulation de {$revRef} : {$desc}";
                        } elseif ($t->reversedBy->isNotEmpty()) {
                            $rev = $t->reversedBy->first();
                            $desc = "{$desc} [Annulee par {$rev->reference}]";
                        }
                        $sign = $t->direction === 'DEPOSIT' ? '+' : '-';
                        $cls = $t->direction === 'DEPOSIT' ? 'amount-dep' : 'amount-wit';
                        $status = $t->reverses_id ? 'Contre-operation' : ($t->reversedBy->isNotEmpty() ? 'Annulee' : 'Active');
                    @endphp
                    <tr>
                        <td>{{ $t->created_at?->format('d/m/Y H:i') }}</td>
                        <td>{{ $t->reference }}</td>
                        <td>{{ $desc }}</td>
                        <td>{{ $t->external_reference ?: '-' }}</td>
                        <td class="{{ $cls }}">{{ $sign }} {{ number_format((float) $t->amount, 0, ',', ' ') }} FCFA</td>
                        <td>{{ $status }}</td>
                    </tr>
                @endforeach
            </tbody>
        </table>
    @else
        <p class="empty">Aucune operation pour ces filtres.</p>
    @endif
</body>
</html>
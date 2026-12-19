<!DOCTYPE html>
<html lang="fr">
<head>
    <meta charset="UTF-8">
    <title>FACTURE {{ $order->reference }}</title>
    <style>
        * { box-sizing: border-box; }
        body {
            font-family: Helvetica, Arial, sans-serif;
            font-size: 10px;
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
        .company-header .ref { font-size: 10px; margin: 0; }
        .clearfix::after { content: ""; display: table; clear: both; }

        .top-row { width: 100%; margin-bottom: 8mm; }
        .client-block { background: #f5f5f5; padding: 4px 6px; width: 45%; float: left; }
        .date-block { background: #f5f5f5; padding: 4px 6px; width: 35%; float: right; text-align: right; }
        .block-label { font-size: 8px; font-weight: bold; margin: 0 0 2px 0; }
        .client-block .name { font-size: 10px; font-weight: bold; margin: 0 0 4px 0; }
        .client-block .info { font-size: 10px; margin: 0; line-height: 14px; }
        .date-block .info { font-size: 10px; margin: 0; }

        table.lines { width: 100%; border-collapse: collapse; margin-bottom: 8mm; }
        table.lines th {
            background: #0d47a1; color: white; font-size: 9px; font-weight: bold;
            padding: 6px 4px; text-align: left; border: 0.5px solid #0d47a1;
        }
        table.lines th.num { text-align: right; }
        table.lines th.center { text-align: center; }
        table.lines td { padding: 6px 4px; font-size: 9px; border: 0.25px solid #e0e0e0; vertical-align: middle; }
        table.lines td.num { text-align: right; }
        table.lines tbody tr:nth-child(even) td { background: #e3f2fd; }

        .totals-wrapper { width: 55%; margin-left: 45%; margin-bottom: 10mm; }
        table.totals { width: 100%; border-collapse: collapse; }
        table.totals td { padding: 4px 0; font-size: 10px; text-align: right; }
        table.totals tr.grand td { border-top: 1px solid #0d47a1; padding-top: 6px; font-weight: bold; font-size: 12px; color: #0d47a1; }

        .payment-info { background: #e3f2fd; border: 0.5px solid #0d47a1; padding: 6px 8px; width: 60%; }
        .payment-info .label { font-size: 8px; font-weight: bold; margin: 0 0 2px 0; }
        .payment-info .info { font-size: 10px; margin: 0; line-height: 14px; }
    </style>
</head>
<body>
    <div class="company-header clearfix">
        <div class="left">
            <p class="company">JODAINE AFRICA</p>
            <p class="tagline">Depot de boissons - Douala, Cameroun</p>
        </div>
        <div class="right">
            <p class="title">FACTURE</p>
            <p class="ref">Ref : {{ $order->reference }}</p>
        </div>
    </div>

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

    <div class="top-row clearfix">
        <div class="client-block">
            <p class="block-label">CLIENT</p>
            <p class="name">{{ $order->customer->name }}</p>
            @if ($order->customer->contact_name)
                <p class="info">Contact : {{ $order->customer->contact_name }}</p>
            @endif
            <p class="info">Tel : {{ $order->customer->phone }}</p>
            <p class="info">Ville : {{ $order->customer->city }}@if ($order->customer->district) - {{ $order->customer->district }}@endif</p>
        </div>
        <div class="date-block">
            <p class="block-label">DATE D'EMISSION</p>
            <p class="info">{{ $order->created_at?->format('d/m/Y a H:i') }}</p>
        </div>
    </div>

    <table class="lines">
        <thead>
            <tr>
                <th>Produit</th>
                <th class="center">Format</th>
                <th class="num">Qte</th>
                <th class="num">P.U.</th>
                <th class="num">Total</th>
            </tr>
        </thead>
        <tbody>
            @foreach ($order->lines as $ol)
                <tr>
                    <td><strong>{{ $ol->product->reference }}</strong><br>{{ $ol->product->name }}</td>
                    <td class="center">{{ \App\Models\OrderLine::formatLabels()[$ol->format] ?? $ol->format }}</td>
                    <td class="num">{{ $ol->quantity }}</td>
                    <td class="num">{{ number_format((float) $ol->applied_unit_price, 0, ',', ' ') }}</td>
                    <td class="num">{{ number_format((float) $ol->line_total, 0, ',', ' ') }}</td>
                </tr>
            @endforeach
        </tbody>
    </table>

    <div class="totals-wrapper">
        <table class="totals">
            <tr>
                <td>Total catalogue</td>
                <td>{{ number_format((float) $order->total_catalogue, 0, ',', ' ') }} FCFA</td>
            </tr>
            @if ((float) $order->total_discount > 0)
            <tr>
                <td>Remise totale</td>
                <td>- {{ number_format((float) $order->total_discount, 0, ',', ' ') }} FCFA</td>
            </tr>
            @endif
            <tr class="grand">
                <td>TOTAL A PAYER</td>
                <td>{{ number_format((float) $order->total_paid, 0, ',', ' ') }} FCFA</td>
            </tr>
        </table>
    </div>

    <div class="payment-info">
        <p class="label">INFORMATIONS DE PAIEMENT</p>
        <p class="info">Statut : <strong>
            @php
                $payLabels = ['PAID' => 'Payee', 'PARTIAL' => 'Partielle', 'UNPAID' => 'Non payee', 'REFUNDED' => 'Remboursee'];
                echo $payLabels[$order->payment_status] ?? $order->payment_status;
            @endphp
        </strong></p>
        <p class="info">Total a payer : <strong>{{ number_format((float) $order->total_paid, 0, ',', ' ') }} FCFA</strong></p>
        <p class="info">Deja verse : <strong>{{ number_format((float) $order->total_paid_amount, 0, ',', ' ') }} FCFA</strong></p>
        <p class="info">Solde du : <strong>{{ number_format((float) $order->balance_due, 0, ',', ' ') }} FCFA</strong></p>
        @if ($order->payment_recorded_by)
            <p class="info">Par : {{ $order->payment_recorded_by->username }}</p>
        @endif
    </div>
</body>
</html>
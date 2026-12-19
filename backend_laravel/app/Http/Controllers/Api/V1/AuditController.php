<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\AuditLog;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AuditController extends Controller
{
    private const EXCLUDED_ACTIONS = [
        'login_success', 'login_failure', 'login_blocked', 'logout',
        'password_change_success', 'password_change_failure',
        'brand_created', 'brand_updated',
        'category_created', 'category_updated',
        'product_created', 'product_updated',
    ];

    // GET /api/v1/audit/
    public function index(Request $request): JsonResponse
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! in_array($request->user()->role, [User::ROLE_ADMIN, User::ROLE_SUPER_ADMIN], true)) {
            throw new ApiError('permission_denied', 403);
        }

        $query = AuditLog::query()
            ->whereNotIn('action', self::EXCLUDED_ACTIONS)
            ->orderByDesc('created_at')
            ->orderByDesc('id');

        if ($uid = $request->query('user')) {
            if (is_numeric($uid)) {
                $query->where(function ($q) use ($uid) {
                    $q->where('actor_id', (int) $uid)->orWhere('target_id', (int) $uid);
                });
            }
        }
        if ($action = $request->query('action')) {
            $query->where('action', $action);
        }

        $count = (clone $query)->count();
        $page  = max(1, (int) $request->query('page', 1));
        $size  = (int) $request->query('page_size', 20);
        $size  = max(1, min($size, 100));
        $rows  = $query->skip(($page - 1) * $size)->take($size)->get();

        $labels = $this->actionLabels();
        $results = $rows->map(function (AuditLog $e) use ($labels) {
            $actor = $e->actor_id ? User::find($e->actor_id) : null;
            $target = $e->target_id ? User::find($e->target_id) : null;
            return [
                'id' => $e->id,
                'created_at' => $e->created_at ? $e->created_at->toIso8601String() : null,
                'action' => $e->action,
                'action_label' => $labels[$e->action] ?? $e->action,
                'actor' => $actor ? [
                    'id' => $actor->id,
                    'username' => $actor->username,
                    'display_name' => trim($actor->first_name . ' ' . $actor->last_name) ?: $actor->username,
                ] : null,
                'target' => $target ? [
                    'id' => $target->id,
                    'username' => $target->username,
                    'display_name' => trim($target->first_name . ' ' . $target->last_name) ?: $target->username,
                ] : null,
                'details' => $e->details ?? [],
            ];
        })->all();

        return response()->json([
            'count' => $count,
            'page' => $page,
            'page_size' => $size,
            'results' => $results,
        ]);
    }

    private function actionLabels(): array
    {
        return [
            'login_success' => 'Connexion réussie',
            'login_failure' => 'Échec de connexion',
            'login_blocked' => 'Tentative bloquée',
            'logout' => 'Déconnexion',
            'password_change_success' => 'Changement réussi',
            'password_change_failure' => 'Changement échoué',
            'password_reset_success' => 'Réinitialisation réussie',
            'password_reset_denied' => 'Réinitialisation refusée',
            'user_create' => 'Création de compte',
            'user_edit' => 'Modification de compte',
            'user_role_change' => 'Changement de type de compte',
            'user_activate' => 'Activation de compte',
            'user_deactivate' => 'Désactivation de compte',
            'user_permissions_change' => 'Changement de permissions',
            'brand_created' => 'Création de marque',
            'brand_updated' => 'Modification de marque',
            'category_created' => 'Création de catégorie',
            'category_updated' => 'Modification de catégorie',
            'product_created' => 'Création de produit',
            'product_updated' => 'Modification de produit',
            'inventory_created' => "Création d'inventaire",
            'inventory_started' => "Démarrage d'inventaire",
            'inventory_submitted' => "Soumission d'inventaire",
            'inventory_reopened' => 'Retour en comptage',
            'inventory_validated' => "Validation d'inventaire",
            'inventory_cancelled' => "Annulation d'inventaire",
            'container_type_created' => 'Création de type de contenant',
            'container_type_updated' => 'Modification de type de contenant',
            'container_assigned' => 'Affectation de produits',
            'empty_count_with_variance' => 'Comptage avec écart',
            'customer_created' => 'Création de client',
            'customer_updated' => 'Modification de client',
            'customer_activated' => 'Activation de client',
            'customer_deactivated' => 'Désactivation de client',
            'order_created' => 'Création de commande',
            'order_cancelled' => 'Annulation de commande',
            'cash_entry_created' => "Création d'entrée de caisse",
            'cash_expense_created' => 'Création de dépense',
            'cash_cancelled' => 'Annulation de mouvement de caisse',
            'cash_counter_operation' => 'Contre-opération de caisse',
            'bank_account_updated' => 'Modification du compte bancaire',
            'bank_deposit_created' => 'Création de dépôt bancaire',
            'bank_withdrawal_created' => 'Création de retrait bancaire',
            'bank_transaction_cancelled' => 'Annulation de transaction bancaire',
            'bank_counter_operation' => 'Contre-opération bancaire',
            'procurement_pdf_generated' => "Génération de bon d'approvisionnement",
        ];
    }
}
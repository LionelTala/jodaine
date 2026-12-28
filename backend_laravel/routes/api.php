<?php

use App\Http\Controllers\Api\V1\AuditController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\CatalogController;
use App\Http\Controllers\Api\V1\DepotController;
use App\Http\Controllers\Api\V1\ProductController;
use App\Http\Controllers\Api\V1\EmptiesController;
use App\Http\Controllers\Api\V1\CustomerController;
use App\Http\Controllers\Api\V1\CashController;
use App\Http\Controllers\Api\V1\BankController;
use App\Http\Controllers\Api\V1\DashboardController;
use App\Http\Controllers\Api\V1\HealthController;
use App\Http\Controllers\Api\V1\FinanceController;
use App\Http\Controllers\Api\V1\SecurityAuditController;
use App\Http\Controllers\Api\V1\ProcurementController;
use App\Http\Controllers\Api\V1\OrderController;
use App\Http\Controllers\Api\V1\InventoryController;
use App\Http\Controllers\Api\V1\StockController;
use App\Http\Controllers\Api\V1\PermissionController;
use App\Http\Controllers\Api\V1\UserController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function () {
    // Public
    Route::get('health', HealthController::class);
    Route::get('auth/csrf', [AuthController::class, 'csrf']);
    Route::post('auth/login', [AuthController::class, 'login']);
    Route::post('auth/logout', [AuthController::class, 'logout']);

    // Authentifié
    Route::middleware('auth.session')->group(function () {
        Route::get('auth/me', [AuthController::class, 'me']);
        Route::post('auth/password/change', [AuthController::class, 'passwordChange']);
        Route::post('auth/users/{userId}/reset-password', [AuthController::class, 'resetPassword']);

        // Users (admin)
        Route::get('users', [UserController::class, 'index']);
        Route::post('users', [UserController::class, 'store']);
        Route::get('users/{userId}', [UserController::class, 'show']);
        Route::patch('users/{userId}', [UserController::class, 'update']);
        Route::delete('users/{userId}', [UserController::class, 'destroy']);
        Route::post('users/{userId}/activate', [UserController::class, 'activate']);
        Route::post('users/{userId}/deactivate', [UserController::class, 'deactivate']);
        Route::put('users/{userId}/permissions', [UserController::class, 'setPermissions']);

        // Dépôts (admin + employé sur son dépôt)
        Route::get('depots', [DepotController::class, 'index']);
        Route::post('depots', [DepotController::class, 'store']);
        Route::get('depots/{depotId}', [DepotController::class, 'show']);
        Route::patch('depots/{depotId}', [DepotController::class, 'update']);
        Route::delete('depots/{depotId}', [DepotController::class, 'destroy']);

        // Assignation d'un dépôt à un employé (admin)
        Route::put('users/{userId}/depot', [UserController::class, 'assignDepot']);

        // Catalog — brands, categories, subcategories, products
        Route::get('catalog/brands', [CatalogController::class, 'brandsIndex']);
        Route::post('catalog/brands', [CatalogController::class, 'brandsStore']);
        Route::patch('catalog/brands/{brandId}', [CatalogController::class, 'brandsUpdate']);
        Route::get('catalog/categories', [CatalogController::class, 'categoriesIndex']);
        Route::post('catalog/categories', [CatalogController::class, 'categoriesStore']);
        Route::patch('catalog/categories/{catId}', [CatalogController::class, 'categoriesUpdate']);
        Route::get('catalog/subcategories', [CatalogController::class, 'subcategoriesIndex']);
        Route::get('catalog/subcategory-preview', [CatalogController::class, 'subcategoryPreview']);

        Route::get('catalog/products', [ProductController::class, 'index']);
        Route::post('catalog/products', [ProductController::class, 'store']);
        Route::get('catalog/products/{productId}', [ProductController::class, 'show']);
        Route::patch('catalog/products/{productId}', [ProductController::class, 'update']);
        Route::get('catalog/products/{productId}/price-history', [ProductController::class, 'priceHistory']);

        // Stock (multi-dépôt : ?depot obligatoire pour ADMIN sur les listes)
        Route::get('stock/levels', [StockController::class, 'levels']);
        Route::get('stock/levels/{productId}', [StockController::class, 'levelDetail']);
        Route::put('stock/levels/{productId}/threshold', [StockController::class, 'threshold']);
        Route::get('stock/alerts', [StockController::class, 'alerts']);
        Route::get('stock/summary', [StockController::class, 'summary']);
        Route::post('stock/receipts', [StockController::class, 'receipts']);
        Route::post('stock/issues', [StockController::class, 'issues']);
        Route::post('stock/opening', [StockController::class, 'opening']);
        Route::post('stock/adjustments', [StockController::class, 'adjustments']);
        Route::post('stock/movements/{movementId}/reverse', [StockController::class, 'reverse']);
        Route::get('stock/movements', [StockController::class, 'movements']);

        // Stock — emballages vides (par brand, multi-depot)
        Route::get('stock/empties/levels', [EmptiesController::class, 'levels']);
        Route::post('stock/empties/opening', [EmptiesController::class, 'opening']);
        Route::post('stock/empties/returns-to-supplier', [EmptiesController::class, 'returnsToSupplier']);
        Route::post('stock/empties/breakage', [EmptiesController::class, 'breakage']);
        Route::post('stock/empties/adjustments', [EmptiesController::class, 'adjustments']);
        Route::post('stock/empties/movements/{movementId}/reverse', [EmptiesController::class, 'reverse']);
        Route::get('stock/empties/movements', [EmptiesController::class, 'movements']);
        Route::get('stock/empties/counts', [EmptiesController::class, 'counts']);
        Route::post('stock/empties/counts', [EmptiesController::class, 'recordCount']);
        Route::get('stock/empties/dashboard', [EmptiesController::class, 'dashboard']);

        // Stock — inventaires (multi-depot)
        Route::get('stock/inventories', [InventoryController::class, 'index']);
        Route::post('stock/inventories', [InventoryController::class, 'store']);
        Route::get('stock/inventories/{id}', [InventoryController::class, 'show']);
        Route::get('stock/inventories/{id}/lines', [InventoryController::class, 'lines']);
        Route::put('stock/inventories/{id}/lines/{lineId}/count', [InventoryController::class, 'count']);
        Route::post('stock/inventories/{id}/lines/{lineId}/exclude', [InventoryController::class, 'exclude']);
        Route::post('stock/inventories/{id}/lines/{lineId}/include', [InventoryController::class, 'include']);
        Route::post('stock/inventories/{id}/start', [InventoryController::class, 'start']);
        Route::post('stock/inventories/{id}/submit', [InventoryController::class, 'submit']);
        Route::post('stock/inventories/{id}/validate', [InventoryController::class, 'validateInv']);
        Route::post('stock/inventories/{id}/reopen', [InventoryController::class, 'reopen']);
        Route::post('stock/inventories/{id}/cancel', [InventoryController::class, 'cancel']);

        // Customers (multi-depot, isole par depot)
        Route::get('customers', [CustomerController::class, 'index']);
        Route::post('customers', [CustomerController::class, 'store']);
        Route::get('customers/{id}', [CustomerController::class, 'show']);
        Route::patch('customers/{id}', [CustomerController::class, 'update']);
        Route::get('customers/{id}/history', [CustomerController::class, 'history']);
        Route::get('customers/{id}/statistics', [CustomerController::class, 'statistics']);
        Route::get('customers/{id}/orders', [CustomerController::class, 'orders']);
        Route::get('customers/{id}/balance', [CustomerController::class, 'balance']);
        // Orders (multi-depot)
        Route::get('orders', [OrderController::class, 'index']);
        Route::get('orders/paid', [OrderController::class, 'paid']);
        Route::get('orders/debts', [OrderController::class, 'debts']);
        Route::get('orders/dashboard', [OrderController::class, 'dashboard']);
        Route::post('orders', [OrderController::class, 'store']);
        Route::get('orders/by-customer/{customerId}', [OrderController::class, 'byCustomer']);
        Route::get('orders/{id}', [OrderController::class, 'show']);
        Route::get('orders/{id}/pdf/{docType}', [OrderController::class, 'pdf']);
        Route::post('orders/{id}/cancel', [OrderController::class, 'cancel']);
        Route::get('orders/{id}/history', [OrderController::class, 'history']);
        Route::post('orders/{id}/payments', [OrderController::class, 'recordPayment']);
        Route::get('orders/{id}/payments', [OrderController::class, 'listPayments']);

        // Cash (caisse, multi-depot)
        Route::get('cash/movements', [CashController::class, 'movements']);
        Route::post('cash/movements/in', [CashController::class, 'entry']);
        Route::post('cash/movements/out', [CashController::class, 'expense']);
        Route::get('cash/movements/{id}/attachment', [CashController::class, 'attachment']);
        Route::post('cash/movements/{id}/cancel', [CashController::class, 'cancel']);
        Route::get('cash/movements/{id}', [CashController::class, 'show']);
        Route::get('cash/summary', [CashController::class, 'summary']);
        Route::get('cash/report/pdf', [CashController::class, 'reportPdf']);

        // Banking (banque, multi-depot, 1 compte par depot)
        Route::get('banking/account', [BankController::class, 'account']);
        Route::patch('banking/account', [BankController::class, 'account']);
        Route::get('banking/transactions', [BankController::class, 'transactions']);
        Route::post('banking/transactions/deposit', [BankController::class, 'deposit']);
        Route::post('banking/transactions/withdrawal', [BankController::class, 'withdrawal']);
        Route::post('banking/transactions/{id}/cancel', [BankController::class, 'cancel']);
        Route::get('banking/transactions/{id}/attachment', [BankController::class, 'attachment']);
        Route::get('banking/transactions/{id}', [BankController::class, 'show']);
        Route::get('banking/summary', [BankController::class, 'summary']);
        Route::get('banking/report/pdf', [BankController::class, 'reportPdf']);

        // Dashboard (global pour admin, par depot pour employee)
        Route::get('dashboard/summary', [DashboardController::class, 'summary']);
        Route::get('finance/summary', [FinanceController::class, 'summary']);
        Route::get('finance/by-product', [FinanceController::class, 'byProduct']);
        Route::get('finance/evolution', [FinanceController::class, 'evolution']);
        Route::get('finance/report/pdf', [FinanceController::class, 'reportPdf']);

        // Procurement (generation de bon PDF uniquement)
        Route::post('procurement/order/pdf', [ProcurementController::class, 'orderPdf']);

        // Catalogue + audit
        Route::get('permissions', [PermissionController::class, 'catalogue']);
        Route::get('audit', [AuditController::class, 'index']);
        Route::get('audit/security', [SecurityAuditController::class, 'security']);
        Route::get('audit/login-attempts', [SecurityAuditController::class, 'loginAttempts']);
        Route::get('audit/activity', [SecurityAuditController::class, 'activity']);
    });
});
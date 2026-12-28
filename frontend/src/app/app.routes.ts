import { CanActivateFn, Routes } from '@angular/router';
import { LandingPageComponent } from './pages/landing/landing-page.component';

import {
  anyPermissionGuard,
  authGuard,
  guestGuard,
  landingForVisitorsOnly,
  permissionGuard,
  redirectAuthenticatedFromRoot,
  roleGuard,
} from './core/auth/auth.guards';
import { AppLayoutComponent } from './layout/app-layout';

export const routes: Routes = [
  {
    path: '',
    component: LandingPageComponent,
    pathMatch: 'full',
    canMatch: [landingForVisitorsOnly],
    canActivate: [redirectAuthenticatedFromRoot],
  },
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/auth/login').then((m) => m.LoginComponent),
  },
  {
    path: '',
    component: AppLayoutComponent,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'accueil' },
      {
        path: 'accueil',
        data: { breadcrumb: 'Accueil' },
        loadComponent: () => import('./features/home/home').then((m) => m.Home),
      },
      {
        path: 'mot-de-passe',
        data: { breadcrumb: 'Mon mot de passe' },
        loadComponent: () =>
          import('./features/auth/change-password').then((m) => m.ChangePasswordComponent),
      },
      {
        path: 'stock',
        pathMatch: 'full',
        canActivate: [permissionGuard('stock.view')],
        data: { breadcrumb: 'Tableau de bord' },
        loadComponent: () =>
          import('./features/stock/stock-dashboard').then((m) => m.StockDashboardComponent),
      },
      {
        path: 'stock/produits',
        canActivate: [permissionGuard('stock.view')],
        data: { breadcrumb: 'Stock par produit' },
        loadComponent: () =>
          import('./features/stock/stock-products').then((m) => m.StockProductsComponent),
      },
      {
        path: 'stock/alertes',
        canActivate: [permissionGuard('stock.view')],
        data: { breadcrumb: 'Alertes' },
        loadComponent: () =>
          import('./features/stock/stock-alerts').then((m) => m.StockAlertsComponent),
      },
      {
        path: 'stock/entrees',
        canActivate: [permissionGuard('stock.receive')],
        data: { breadcrumb: 'Entrées' },
        loadComponent: () =>
          import('./features/stock/stock-receipts').then((m) => m.StockReceiptsComponent),
      },
      {
        path: 'stock/sorties',
        canActivate: [permissionGuard('stock.issue')],
        data: { breadcrumb: 'Sorties' },
        loadComponent: () =>
          import('./features/stock/stock-issues').then((m) => m.StockIssuesComponent),
      },
      {
        path: 'stock/mouvements',
        canActivate: [permissionGuard('stock.history')],
        data: { breadcrumb: 'Mouvements' },
        loadComponent: () =>
          import('./features/stock/stock-movements').then((m) => m.StockMovementsComponent),
      },
      {
        path: 'stock/inventaires',
        canActivate: [
          anyPermissionGuard('stock.inventory_start', 'stock.inventory_validate', 'stock.history'),
        ],
        data: { breadcrumb: 'Inventaires' },
        loadComponent: () =>
          import('./features/stock/inventories-list').then((m) => m.InventoriesListComponent),
      },
      {
        path: 'stock/inventaires/:id',
        canActivate: [
          anyPermissionGuard('stock.inventory_start', 'stock.inventory_validate', 'stock.history'),
        ],
        data: { breadcrumb: 'Détail inventaire' },
        loadComponent: () =>
          import('./features/stock/inventory-detail').then((m) => m.InventoryDetailComponent),
      },
      {
        path: 'stock/emballages',
        canActivate: [permissionGuard('stock.empties_view')],
        data: { breadcrumb: 'Emballages vides', emptiesTab: 'Soldes' },
        loadComponent: () =>
          import('./features/stock/empties-levels').then((m) => m.EmptiesLevelsComponent),
      },
      {
        path: 'stock/emballages/mouvements',
        canActivate: [permissionGuard('stock.empties_view')],
        data: { breadcrumb: 'Mouvements', emptiesTab: 'Mouvements' },
        loadComponent: () =>
          import('./features/stock/empties-movements').then((m) => m.EmptiesMovementsComponent),
      },
      {
        path: 'stock/emballages/comptages',
        canActivate: [permissionGuard('stock.empties_view')],
        data: { breadcrumb: 'Comptages', emptiesTab: 'Comptages' },
        loadComponent: () =>
          import('./features/stock/empties-counts').then((m) => m.EmptiesCountsComponent),
      },
      // {
      //   path: 'stock/emballages/types',
      //   canActivate: [permissionGuard('stock.empties_view')],
      //   data: { breadcrumb: 'Types de contenant', emptiesTab: 'Types de contenant' },
      //   loadComponent: () =>
      //     import('./features/stock/empties-containers').then((m) => m.EmptiesContainersComponent),
      // },
      {
        path: 'clients',
        canActivate: [permissionGuard('customers.view')],
        data: { breadcrumb: 'Clients' },
        loadComponent: () =>
          import('./features/customers/customers-list').then((m) => m.CustomersListComponent),
      },
      {
        path: 'clients/nouveau',
        canActivate: [permissionGuard('customers.manage')],
        data: { breadcrumb: 'Nouveau client' },
        loadComponent: () =>
          import('./features/customers/customer-form').then((m) => m.CustomerFormComponent),
      },
      {
        path: 'clients/:id/modifier',
        canActivate: [permissionGuard('customers.manage')],
        data: { breadcrumb: 'Modification' },
        loadComponent: () =>
          import('./features/customers/customer-form').then((m) => m.CustomerFormComponent),
      },
      {
        path: 'clients/:id',
        canActivate: [permissionGuard('customers.view')],
        data: { breadcrumb: 'Fiche client' },
        loadComponent: () =>
          import('./features/customers/customer-detail').then((m) => m.CustomerDetailComponent),
      },
      {
        path: 'commandes',
        pathMatch: 'full',
        redirectTo: 'commandes/tableau-de-bord',
      },
      {
        path: 'commandes/tableau-de-bord',
        canActivate: [permissionGuard('orders.view')],
        data: { breadcrumb: 'Tableau de bord' },
        loadComponent: () =>
          import('./features/orders/orders-dashboard').then((m) => m.OrdersDashboardComponent),
      },
      {
        path: 'commandes/ventes',
        canActivate: [permissionGuard('orders.view')],
        data: { breadcrumb: 'Ventes' },
        loadComponent: () =>
          import('./features/orders/orders-ventes').then((m) => m.OrdersVentesComponent),
      },
      {
        path: 'commandes/dettes',
        canActivate: [permissionGuard('orders.view')],
        data: { breadcrumb: 'Dettes' },
        loadComponent: () =>
          import('./features/orders/orders-dettes').then((m) => m.OrdersDettesComponent),
      },
      {
        path: 'commandes/nouvelle',
        canActivate: [permissionGuard('orders.create')],
        data: { breadcrumb: 'Nouvelle commande' },
        loadComponent: () =>
          import('./features/orders/order-create').then((m) => m.OrderCreateComponent),
      },

      {
        path: 'commandes/client/:customerId',
        canActivate: [permissionGuard('orders.view')],
        data: { breadcrumb: 'Commandes client' },
        loadComponent: () =>
          import('./features/orders/customer-orders').then((m) => m.CustomerOrdersComponent),
      },
      {
        path: 'commandes/:id',
        canActivate: [permissionGuard('orders.view')],
        data: { breadcrumb: 'Fiche commande' },
        loadComponent: () =>
          import('./features/orders/order-detail').then((m) => m.OrderDetailComponent),
      },
      {
        path: 'caisse',
        canActivate: [permissionGuard('cash.view')],
        data: { breadcrumb: 'Caisse' },
        loadComponent: () =>
          import('./features/cash/cash-dashboard').then((m) => m.CashDashboardComponent),
      },
      {
        path: 'caisse/operations',
        canActivate: [permissionGuard('cash.view')],
        data: { breadcrumb: 'Opérations de caisse' },
        loadComponent: () =>
          import('./features/cash/cash-operations').then((m) => m.CashOperationsComponent),
      },
      {
        path: 'caisse/operations/:id',
        canActivate: [permissionGuard('cash.view')],
        data: { breadcrumb: 'Détail opération' },
        loadComponent: () =>
          import('./features/cash/cash-movement-detail').then(
            (m) => m.CashMovementDetailComponent,
          ),
      },
      {
        path: 'banque',
        canActivate: [permissionGuard('banking.view')],
        data: { breadcrumb: 'Banque' },
        loadComponent: () =>
          import('./features/banking/banking-dashboard').then(
            (m) => m.BankingDashboardComponent,
          ),
      },
      {
        path: 'banque/operations',
        canActivate: [permissionGuard('banking.view')],
        data: { breadcrumb: 'Opérations bancaires' },
        loadComponent: () =>
          import('./features/banking/banking-operations').then(
            (m) => m.BankingOperationsComponent,
          ),
      },
      {
        path: 'banque/operations/:id',
        canActivate: [permissionGuard('banking.view')],
        data: { breadcrumb: 'Détail opération bancaire' },
        loadComponent: () =>
          import('./features/banking/banking-transaction-detail').then(
            (m) => m.BankingTransactionDetailComponent,
          ),
      },
      {
        path: 'banque/rapports',
        canActivate: [permissionGuard('banking.view')],
        data: { breadcrumb: 'Rapports bancaires' },
        loadComponent: () =>
          import('./features/banking/banking-reports').then(
            (m) => m.BankingReportsComponent,
          ),
      },
      {
        path: 'catalogue',
        canActivate: [permissionGuard('products.view')],
        data: { breadcrumb: 'Catalogue' },
        children: [
          { path: '', pathMatch: 'full', redirectTo: 'produits' },
          {
            path: 'marques',
            data: { breadcrumb: 'Marques' },
            loadComponent: () =>
              import('./features/catalog/brands').then((m) => m.BrandsComponent),
          },
          {
            path: 'categories',
            data: { breadcrumb: 'Catégories' },
            loadComponent: () =>
              import('./features/catalog/categories').then((m) => m.CategoriesComponent),
          },
          {
            path: 'produits',
            data: { breadcrumb: 'Produits' },
            loadComponent: () =>
              import('./features/catalog/products-list').then((m) => m.ProductsListComponent),
          },
          {
            path: 'produits/nouveau',
            canActivate: [permissionGuard('products.manage')],
            data: { breadcrumb: 'Nouveau produit' },
            loadComponent: () =>
              import('./features/catalog/product-form').then((m) => m.ProductFormComponent),
          },
          {
            path: 'produits/:id/modifier',
            canActivate: [permissionGuard('products.manage')],
            data: {
              breadcrumb: 'Modification',
              breadcrumbKey: 'product',
              breadcrumbParam: 'id',
            },
            loadComponent: () =>
              import('./features/catalog/product-form').then((m) => m.ProductFormComponent),
          },
          {
            path: 'produits/:id',
            data: { breadcrumb: 'Fiche produit' },
            loadComponent: () =>
              import('./features/catalog/product-detail').then((m) => m.ProductDetailComponent),
          },
        ],
      },
      {
        path: 'depots',
        canActivate: [roleGuard('SUPER_ADMIN', 'ADMIN')],
        data: { breadcrumb: 'Dépôts' },
        loadComponent: () =>
          import('./features/depots/depots-list').then((m) => m.DepotsListComponent),
      },
      {
        path: 'depots/new',
        canActivate: [roleGuard('SUPER_ADMIN', 'ADMIN')],
        data: { breadcrumb: 'Nouveau dépôt' },
        loadComponent: () =>
          import('./features/depots/depot-form').then((m) => m.DepotFormComponent),
      },
      {
        path: 'depots/:id/edit',
        canActivate: [roleGuard('SUPER_ADMIN', 'ADMIN')],
        data: { breadcrumb: 'Modifier le dépôt' },
        loadComponent: () =>
          import('./features/depots/depot-form').then((m) => m.DepotFormComponent),
      },
      {
        path: 'utilisateurs',
        canActivate: [roleGuard('SUPER_ADMIN', 'ADMIN')],
        data: { breadcrumb: 'Utilisateurs' },
        children: [
          {
            path: '',
            pathMatch: 'full',
            loadComponent: () =>
              import('./features/users/users-list').then((m) => m.UsersListComponent),
          },
          {
            path: 'nouveau',
            data: { breadcrumb: 'Nouvel utilisateur' },
            loadComponent: () =>
              import('./features/users/user-form').then((m) => m.UserFormComponent),
          },
          {
            path: 'historique',
            data: { breadcrumb: 'Historique' },
            loadComponent: () =>
              import('./features/users/audit-history').then((m) => m.AuditHistoryComponent),
          },
          {
            path: ':id',
            data: { breadcrumb: 'Fiche utilisateur' },
            children: [
              {
                path: '',
                pathMatch: 'full',
                loadComponent: () =>
                  import('./features/users/users-list').then((m) => m.UsersListComponent),
              },
              {
                path: 'modifier',
                data: { breadcrumb: 'Modification' },
                loadComponent: () =>
                  import('./features/users/user-form').then((m) => m.UserFormComponent),
              },
              {
                path: 'permissions',
                data: { breadcrumb: 'Permissions' },
                loadComponent: () =>
                  import('./features/users/user-permissions').then((m) => m.UserPermissionsComponent),
              },
              {
                path: 'historique',
                data: { breadcrumb: 'Historique' },
                loadComponent: () =>
                  import('./features/users/audit-history').then((m) => m.AuditHistoryComponent),
              },
            ],
          },
        ],
      },
      {
        path: 'approvisionnements',
        canActivate: [permissionGuard('procurement.view')],
        data: { breadcrumb: 'Approvisionnements' },
        loadComponent: () =>
          import('./features/procurement/procurement-page').then(
            (m) => m.ProcurementPageComponent,
          ),
      },
        {
          path: 'audit',
          canActivate: [roleGuard('SUPER_ADMIN')],
          data: { breadcrumb: "Journal d'audit" },
          loadComponent: () =>
            import('./features/audit/audit-page').then((m) => m.AuditPageComponent),
        },
        {
          path: 'finance',
          canActivate: [roleGuard('SUPER_ADMIN', 'ADMIN')],
          data: { breadcrumb: 'Finance' },
          loadComponent: () =>
            import('./features/finance/finance-page').then((m) => m.FinancePageComponent),
        },
    ],
  },
  { path: '**', redirectTo: '' },
];
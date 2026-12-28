import { UserRole } from '../auth/auth.service';

// Pour ajouter un futur module, déclare uniquement une entrée dans NAV_CONFIG
// (par exemple : { id: 'customers', label: 'Clients', route: '/clients', icon: '...', permission:'customers.view' }).
// Ne crée aucune entrée ni route fictive tant que le module n'est pas développé.

export interface NavItem {
  id: string;
  label: string;
  description?: string;
  route: string;
  icon: string | string[];
  exact?: boolean;
  roles?: UserRole[];
  permission?: string;
  anyPermission?: string[];
  sidebar?: boolean;
  alsoActiveFor?: string[];
}

export interface NavGroup {
  id: string;
  label: string;
  icon: string | string[];
  items: NavItem[];
}

export interface NavConfiguration {
  rootItems: NavItem[];
  groups: NavGroup[];
}

const ICON_HOME =
  'M3 10.5L12 3L21 10.5V20.25C21 20.6642 20.6642 21 20.25 21H14.5V14.5H9.5V21H3.75C3.33579 21 3 20.6642 3 20.25V10.5Z';

const ICON_GROUP_CATALOG = [
  'M12 2L3 7L12 12L21 7L12 2Z',
  'M3 17L12 22L21 17',
  'M3 12L12 17L21 12',
];

const ICON_GROUP_STOCK = [
  'M20 7H4C2.89543 7 2 7.89543 2 9V19C2 20.1046 2.89543 21 4 21H20C21.1046 21 22 20.1046 22 19V9C22 7.89543 21.1046 7 20 7Z',
  'M16 7V5C16 3.89543 15.1046 3 14 3H10C8.89543 3 8 3.89543 8 5V7',
  'M12 11V17',
  'M9 14H15',
];

const ICON_GROUP_ADMIN = [
  'M12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22Z',
  'M12 15C13.6569 15 15 13.6569 15 12C15 10.3431 13.6569 9 12 9C10.3431 9 9 10.3431 9 12C9 13.6569 10.3431 15 12 15Z',
  'M12 2V5',
  'M12 19V22',
  'M4.93 4.93L7.05 7.05',
  'M16.95 16.95L19.07 19.07',
  'M2 12H5',
  'M19 12H22',
  'M4.93 19.07L7.05 16.95',
  'M16.95 7.05L19.07 4.93',
];

const ICON_USERS = [
  'M16 21V19C16 16.7909 14.2091 15 12 15H6C3.79086 15 2 16.7909 2 19V21',
  'M9 11C11.2091 11 13 9.20914 13 7C13 4.79086 11.2091 3 9 3C6.79086 3 5 4.79086 5 7C5 9.20914 6.79086 11 9 11Z',
  'M22 21V19C21.9986 17.1771 20.765 15.5857 19 15.13',
  'M16 3.13C17.7699 3.58317 19.0078 5.17799 19.0078 7.005C19.0078 8.83201 17.7699 10.4268 16 10.88',
];

const ICON_HISTORY = [
  'M12 6V12L16 14',
  'M21 12C21 16.9706 16.9706 21 12 21C7.02944 21 3 16.9706 3 12C3 7.02944 7.02944 3 12 3C15.3019 3 18.1885 4.77763 19.7545 7.42857',
  'M21 3V8H16',
];

const ICON_BRANDS = [
  'M20.59 13.41L11 3.83C10.62 3.45 10.11 3.24 9.58 3.24H4C2.9 3.24 2 4.14 2 5.24V10.82C2 11.35 2.21 11.86 2.59 12.24L12.17 21.82C12.95 22.6 14.22 22.6 15 21.82L20.59 16.23C21.37 15.45 21.37 14.19 20.59 13.41Z',
  'M7.5 7.5H7.51',
];

const ICON_CATEGORIES = [
  'M3 3H10V10H3V3Z',
  'M14 3H21V10H14V3Z',
  'M14 14H21V21H14V14Z',
  'M3 14H10V21H3V14Z',
];

const ICON_PRODUCTS = [
  'M21 8L12 3L3 8L12 13L21 8Z',
  'M3 8V16L12 21L21 16V8',
  'M12 13V21',
];

const ICON_STOCK_DASHBOARD = [
  'M3 3V21H21',
  'M7 16L12 11L15 14L21 8',
  'M17 8H21V12',
];

const ICON_STOCK_LEVELS = [
  'M4 7H20',
  'M4 12H20',
  'M4 17H14',
];

const ICON_STOCK_ALERTS = [
  'M10.29 3.86L1.82 18A2 2 0 0 0 3.53 21H20.47A2 2 0 0 0 22.18 18L13.71 3.86A2 2 0 0 0 10.29 3.86Z',
  'M12 9V13',
  'M12 17H12.01',
];

const ICON_STOCK_IN = [
  'M12 3V15',
  'M7 10L12 15L17 10',
  'M5 21H19',
];

const ICON_STOCK_OUT = [
  'M12 15V3',
  'M7 8L12 3L17 8',
  'M5 21H19',
];

const ICON_STOCK_MOVEMENTS = [
  'M7 10L3 14L7 18',
  'M3 14H21',
  'M17 6L21 10L17 14',
  'M21 10H3',
];

const ICON_STOCK_INVENTORIES = [
  'M9 5H7A2 2 0 0 0 5 7V19A2 2 0 0 0 7 21H17A2 2 0 0 0 19 19V7A2 2 0 0 0 17 5H15',
  'M9 5A2 2 0 0 1 11 3H13A2 2 0 0 1 15 5V7H9V5Z',
  'M9 12L11 14L15 10',
  'M9 17H15',
];

const ICON_EMPTIES = [
  'M8 2H16',
  'M10 2V6L7 10V21C7 21.5523 7.44772 22 8 22H16C16.5523 22 17 21.5523 17 21V10L14 6V2',
  'M7 14H17',
];

const ICON_CUSTOMERS = [
  'M17 21V19C17 16.7909 15.2091 15 13 15H5C2.79086 15 1 16.7909 1 19V21',
  'M9 11C11.2091 11 13 9.20914 13 7C13 4.79086 11.2091 3 9 3C6.79086 3 5 4.79086 5 7C5 9.20914 6.79086 11 9 11Z',
  'M23 21V19C22.9986 17.2296 21.8165 15.6731 20.1 15.17',
  'M16 3.13C17.8699 3.60017 19.1999 5.29076 19.1999 7.22C19.1999 9.14924 17.8699 10.8398 16 11.31',
];

const ICON_ORDERS = [
  'M9 5H7A2 2 0 0 0 5 7V19A2 2 0 0 0 7 21H17A2 2 0 0 0 19 19V7A2 2 0 0 0 17 5H15',
  'M9 5A2 2 0 0 1 11 3H13A2 2 0 0 1 15 5V7H9V5Z',
  'M9 12H15',
  'M9 16H13',
];

const ICON_CASH = [
  'M21 7H3C2.44772 7 2 7.44772 2 8V18C2 18.5523 2.44772 19 3 19H21C21.5523 19 22 18.5523 22 18V8C22 7.44772 21.5523 7 21 7Z',
  'M16 13H18',
  'M3 7L12 3L20 7',
];
const ICON_PROCUREMENT = [
  'M6 2L3 6V20C3 20.5304 3.21071 21.0391 3.58579 21.4142C3.96086 21.7893 4.46957 22 5 22H19C19.5304 22 20.0391 21.7893 20.4142 21.4142C20.7893 21.0391 21 20.5304 21 20V6L18 2H6Z',
  'M3 6H21',
  'M16 10C16 11.0609 15.5786 12.0783 14.8284 12.8284C14.0783 13.5786 13.0609 14 12 14C10.9391 14 9.92172 13.5786 9.17157 12.8284C8.42143 12.0783 8 11.0609 8 10',
];

const ICON_BANK = [
  'M3 10H21',
  'M5 10V17',
  'M9 10V17',
  'M15 10V17',
  'M19 10V17',
  'M2 17H22',
  'M12 3L2 8V10H22V8L12 3Z',
];
const ICON_AUDIT = [
  'M12 2C6.47715 2 2 6.47715 2 12C2 17.5228 6.47715 22 12 22C17.5228 22 22 17.5228 22 12C22 6.47715 17.5228 2 12 2Z',
  'M12 6V12L16 14',
];
const ICON_FINANCE = [
  'M3 3V21H21',
  'M7 12H17',
  'M7 16H13',
  'M15 6L19 10L15 14',
];

export const NAV_CONFIG: NavConfiguration = {
  rootItems: [
    {
      id: 'home',
      label: 'Accueil',
      route: '/accueil',
      icon: ICON_HOME,
      exact: true,
    },
    {
      id: 'cash',
      label: 'Caisse',
      route: '/caisse',
      icon: ICON_CASH,
      permission: 'cash.view',
      alsoActiveFor: ['/caisse/operations'],
    },
    {
      id: 'bank',
      label: 'Banque',
      route: '/banque',
      icon: ICON_BANK,
      permission: 'banking.view',
      alsoActiveFor: ['/banque/operations', '/banque/rapports'],
    },
  ],
  groups: [
    {
      id: 'catalog',
      label: 'Catalogue',
      icon: ICON_GROUP_CATALOG,
      items: [
        {
          id: 'catalog-products',
          label: 'Produits',
          description: 'Gérer les produits et leurs tarifs.',
          route: '/catalogue/produits',
          icon: ICON_PRODUCTS,
          permission: 'products.view',
        },
        {
          id: 'catalog-brands',
          label: 'Marques',
          description: 'Gérer les marques des produits.',
          route: '/catalogue/marques',
          icon: ICON_BRANDS,
          permission: 'products.view',
        },
        {
          id: 'catalog-categories',
          label: 'Catégories',
          description: 'Consulter et configurer les catégories de produits.',
          route: '/catalogue/categories',
          icon: ICON_CATEGORIES,
          permission: 'products.view',
        },
      ],
    },
    {
      id: 'stock',
      label: 'Stock',
      icon: ICON_GROUP_STOCK,
      items: [
        {
          id: 'stock-dashboard',
          label: 'Tableau de bord',
          description: "Suivre l'état du stock et les alertes.",
          route: '/stock',
          icon: ICON_STOCK_DASHBOARD,
          exact: true,
          permission: 'stock.view',
          alsoActiveFor: ['/stock/alertes'],
        },
        {
          id: 'stock-products',
          label: 'Stock par produit',
          description: "Consulter le stock de chaque produit et régler les seuils d'alerte.",
          route: '/stock/produits',
          icon: ICON_STOCK_LEVELS,
          permission: 'stock.view',
        },
        {
          id: 'stock-alerts',
          label: 'Alertes',
          description: 'Voir les produits en rupture ou sous leur seuil.',
          route: '/stock/alertes',
          icon: ICON_STOCK_ALERTS,
          permission: 'stock.view',
          sidebar: false,
        },
        {
          id: 'stock-in',
          label: 'Entrées',
          description: 'Enregistrer la réception de conditionnements complets.',
          route: '/stock/entrees',
          icon: ICON_STOCK_IN,
          permission: 'stock.receive',
          sidebar: false,
        },
        {
          id: 'stock-out',
          label: 'Sorties',
          description: 'Enregistrer une casse, une perte ou une autre sortie justifiée.',
          route: '/stock/sorties',
          icon: ICON_STOCK_OUT,
          permission: 'stock.issue',
          sidebar: false,
        },
        {
          id: 'stock-movements',
          label: 'Mouvements',
          description: "Consulter l'historique de tous les mouvements de stock.",
          route: '/stock/mouvements',
          icon: ICON_STOCK_MOVEMENTS,
          permission: 'stock.history',
          alsoActiveFor: ['/stock/entrees', '/stock/sorties'],
        },
        {
          id: 'stock-inventories',
          label: 'Inventaires',
          description: 'Comparer le stock théorique au stock réellement compté.',
          route: '/stock/inventaires',
          icon: ICON_STOCK_INVENTORIES,
          anyPermission: ['stock.inventory_start', 'stock.inventory_validate', 'stock.history'],
        },
        {
          id: 'stock-empties',
          label: 'Emballages vides',
          description: 'Suivre les bouteilles vides, leurs mouvements et les écarts de comptage.',
          route: '/stock/emballages',
          icon: ICON_EMPTIES,
          permission: 'stock.empties_view',
        },
      ],
    },
    {
      id: 'customers',
      label: 'Clientèle',
      icon: ICON_CUSTOMERS,
      items: [
        {
          id: 'customers-list',
          label: 'Clients',
          description: 'Retrouver et gérer les clients de Jodaine Africa.',
          route: '/clients',
          icon: ICON_CUSTOMERS,
          permission: 'customers.view',
        },
      ],
    },
    {
      id: 'procurement',
      label: 'Approvisionnements',
      icon: ICON_PROCUREMENT,
      items: [
        {
          id: 'procurement-suggestions',
          label: 'Approvisionnements',
          description: 'Anticiper les besoins du dépôt et préparer les bons de commande.',
          route: '/approvisionnements',
          icon: ICON_PROCUREMENT,
          permission: 'procurement.view',
        },
      ],
    },
    {
      id: 'orders',
      label: 'Commandes',
      icon: ICON_ORDERS,
      items: [
        {
          id: 'orders-dashboard',
          label: 'Tableau de bord',
          description: "Vue d'ensemble des commandes, paiements et dettes.",
          route: '/commandes/tableau-de-bord',
          icon: ICON_ORDERS,
          permission: 'orders.view',
          exact: true,
        },
        {
          id: 'orders-ventes',
          label: 'Ventes',
          description: 'Commandes integralement payees.',
          route: '/commandes/ventes',
          icon: ICON_ORDERS,
          permission: 'orders.view',
        },
        {
          id: 'orders-dettes',
          label: 'Dettes',
          description: 'Commandes partiellement ou non payees.',
          route: '/commandes/dettes',
          icon: ICON_ORDERS,
          permission: 'orders.view',
        },
      ],
    },
    {
      id: 'administration',
      label: 'Administration',
      icon: ICON_GROUP_ADMIN,
      items: [
        {
          id: 'depots',
          label: 'Dépôts',
          description: 'Gérer les dépôts de boissons.',
          route: '/depots',
          icon: ICON_STOCK_LEVELS,
          roles: ['SUPER_ADMIN', 'ADMIN'],
        },
        {
          id: 'users',
          label: 'Utilisateurs',
          description: 'Créer et gérer les comptes et les permissions du personnel.',
          route: '/utilisateurs',
          icon: ICON_USERS,
          roles: ['SUPER_ADMIN', 'ADMIN'],
        },
        {
          id: 'audit-history',
          label: 'Historique',
          description: 'Consulter les actions administratives effectuées.',
          route: '/utilisateurs/historique',
          icon: ICON_HISTORY,
          roles: ['SUPER_ADMIN', 'ADMIN'],
        },
        {
          id: 'audit',
          label: "Journal d'audit",
          description: "Consulter les journaux de sécurité, de connexions et d'activité.",
          route: '/audit',
          icon: ICON_AUDIT,
          roles: ['SUPER_ADMIN'],
        },
          {
            id: 'finance',
            label: 'Finance',
            description: "Analyser les bénéfices, marges et performances par format et produit.",
            route: '/finance',
            icon: ICON_FINANCE,
            roles: ['SUPER_ADMIN', 'ADMIN'],
          },
      ],
    },
  ],
};
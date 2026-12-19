<?php

namespace App\Providers;

use App\Hashers\DjangoPbkdf2Hasher;
use App\Services\PermissionRegistry;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->singleton(PermissionRegistry::class, function () {
            $r = new PermissionRegistry();
            $r->register('reports.view', 'Consulter les rapports financiers', 'reports', 'Rapports', 'Permet de consulter les rapports financiers.', false);
            $r->register('stock.adjust', 'Ajuster le stock', 'stock', 'Stock', '', false);
            $r->register('stock.empties_view', 'Consulter les emballages vides', 'stock', 'Stock', 'Permet de consulter les emballages vides.', false);
            $r->register('stock.empties_manage', 'Gerer les emballages vides', 'stock', 'Stock', 'Permet de gerer les emballages vides.', false);
            $r->register('stock.view', 'Consulter les stocks et les alertes', 'stock', 'Stock', 'Permet de consulter les niveaux de stock et les alertes.', false);
            $r->register('stock.receive', 'Enregistrer les entrees', 'stock', 'Stock', 'Permet d enregistrer les entrees de stock.', false);
            $r->register('stock.issue', 'Enregistrer les sorties (casse, perte...)', 'stock', 'Stock', 'Permet d enregistrer les sorties de stock.', false);
            $r->register('stock.history', 'Consulter les mouvements', 'stock', 'Stock', 'Permet de consulter l historique des mouvements.', false);
            $r->register('stock.thresholds', 'Configurer les seuils d alerte', 'stock', 'Stock', 'Permet de configurer les seuils d alerte.', false);
            $r->register('stock.inventory_start', 'Lancer et saisir un inventaire', 'stock', 'Stock', 'Permet de creer, compter, soumettre et annuler un inventaire.', false);
            $r->register('stock.inventory_validate', 'Valider un inventaire', 'stock', 'Stock', 'Permet de valider et renvoyer en comptage un inventaire.', false);
            $r->register('customers.view', 'Consulter les clients', 'customers', 'Clients', 'Permet de consulter la liste et le detail des clients.', false);
            $r->register('customers.manage', 'Gerer les clients', 'customers', 'Clients', 'Permet de creer, modifier, activer et desactiver un client.', false);
            $r->register('orders.view', 'Consulter les commandes', 'orders', 'Commandes', 'Permet de consulter la liste et le detail des commandes.', false);
            $r->register('orders.create', 'Creer des commandes', 'orders', 'Commandes', 'Permet de creer et valider des commandes.', false);
            $r->register('orders.cancel', 'Annuler des commandes', 'orders', 'Commandes', 'Permet d annuler une commande validee et de restaurer le stock.', false);
            $r->register('orders.pay', 'Enregistrer des paiements', 'orders', 'Commandes', 'Permet d enregistrer des paiements sur une commande.', false);
            $r->register('cash.view', 'Consulter la caisse', 'cash', 'Caisse', 'Permet de consulter les mouvements et le solde de caisse.', false);
            $r->register('cash.manage', 'Gerer la caisse (entrees et depenses)', 'cash', 'Caisse', 'Permet d enregistrer des entrees et des depenses manuelles.', false);
            $r->register('cash.cancel', 'Annuler des mouvements de caisse', 'cash', 'Caisse', 'Permet d annuler un mouvement de caisse.', false);
            $r->register('banking.view', 'Consulter les operations bancaires', 'banking', 'Banque', 'Permet de consulter le compte, les transactions et le solde bancaire.', false);
            $r->register('banking.create', 'Creer des operations bancaires', 'banking', 'Banque', 'Permet d enregistrer des depots et des retraits.', false);
            $r->register('banking.cancel', 'Annuler des operations bancaires', 'banking', 'Banque', 'Permet d annuler une transaction bancaire.', false);
            $r->register('banking.manage_account', 'Gerer les informations du compte bancaire', 'banking', 'Banque', 'Permet de modifier les informations du compte bancaire.', false);
            $r->register('procurement.view', 'Consulter les suggestions d approvisionnement', 'procurement', 'Approvisionnements', 'Permet de consulter les produits a reapprovisionner et les previsions.', false);
            $r->register('procurement.create', 'Generer un bon de commande d approvisionnement', 'procurement', 'Approvisionnements', 'Permet de generer un bon de commande PDF pour l approvisionnement.', false);
            $r->register('products.view', 'Consulter le catalogue', 'products', 'Produits', 'Permet de consulter les marques, catégories et sous-catégories.', true);
$r->register('products.manage', 'Gérer le catalogue (produits, prix, marques, catégories)', 'products', 'Produits', 'Permet de créer et modifier les marques et catégories.', false);
            return $r;
        });
    }

    public function boot(): void
    {
        Hash::extend('django_pbkdf2', function () {
            return new DjangoPbkdf2Hasher();
        });
    }
}
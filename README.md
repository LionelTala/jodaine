Write-File "README.md" @'
# JODAINE AFRICA

Logiciel de gestion d'un dépôt de boissons camerounais.

> Statut : Mission 01 en cours (fondations techniques uniquement).

## Règles métier confirmées
- Pas de vente à crédit.
- Les paiements sont effectués en dehors de l'application.
- L'application enregistre uniquement qu'un paiement a été effectué ; elle ne collecte ni ne traite d'argent.

## Stack
| Couche | Technologies |
|---|---|
| Frontend | Angular 21 (standalone), TypeScript, Node.js 24.x, npm |
| Backend | Python 3.12.x, Django 5.2 LTS, Django REST Framework, PostgreSQL |
| API | REST versionnée : `/api/v1/` (production : `https://api.jodaineafrica.com`) |
| Hébergement | LWS cPanel mutualisé, Phusion Passenger (WSGI), sans Docker |

## Structure du monorepo

## Documentation
- `docs/architecture.md` : décisions techniques
- `docs/deployment-lws.md` : déploiement LWS (à compléter)

*(Les sections installation locale, tests et déploiement seront détaillées au fil des étapes.)*
'@
Write-File "docs\architecture.md" @'
# Décisions techniques (Mission 01)

| Décision | Choix | Statut |
|---|---|---|
| Variables d'environnement | django-environ | Validé |
| Driver PostgreSQL | psycopg 3 (repli psycopg2-binary si wheel indisponible sur LWS) | Validé |
| API en production | Sous-domaine api.jodaineafrica.com | Validé |
| Accès SSH LWS | Disponible | Confirmé |
| Docker | Non utilisé | Contrainte |
'@

Write-File "docs\deployment-lws.md" @'
# Déploiement LWS cPanel

## Paramètres à renseigner par le propriétaire de l'hébergement
- [ ] Domaine front : jodaineafrica.com (à confirmer)
- [ ] Sous-domaine API : api.jodaineafrica.com
- [ ] Chemin de l'application Python (hors public_html)
- [ ] Version Python proposée par « Setup Python App »
- [ ] Hôte / port PostgreSQL, nom de base, utilisateur
- [ ] Limites de ressources (mémoire, processus)

*(Procédure détaillée à rédiger à l'étape 9.)*
'@
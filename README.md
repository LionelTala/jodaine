# JODAINE AFRICA

Logiciel de gestion d'un dépôt de boissons camerounais.

> Statut : Mission 01 (fondations techniques) terminée côté code. Aucune fonctionnalité métier n'est encore développée.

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

Docker n'est utilisé que sur le poste de développement, pour lancer PostgreSQL. Il n'est requis ni en production ni par le code.

## Structure du monorepo
~~~
backend/
  manage.py
  passenger_wsgi.py        Point d'entrée Passenger
  config/settings/         base.py, local.py, production.py
  apps/accounts/           Modèle utilisateur personnalisé (AbstractUser)
  apps/core/               Endpoint health
  api/v1/                  Routes de l'API versionnée
  requirements/            base.txt, local.txt, production.txt
  tests/                   Tests techniques
  .env.example             Modèle de configuration locale
  .env.production.example  Modèle de configuration de production
frontend/                  Application Angular 21
docs/                      Décisions techniques et déploiement
~~~

## Prérequis (poste Windows)
- Git
- Python **3.12** (le même que sur LWS ; éviter 3.13 et 3.14)
- Node.js **24.x** et npm
- PostgreSQL : soit installé, soit via Docker Desktop (recommandé)

## Installation locale

### 1. Backend
~~~powershell
git clone <url-du-depot> jodaine-africa
cd jodaine-africa
python -m venv .venv            # avec Python 3.12
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r backend\requirements\local.txt
Copy-Item backend\.env.example backend\.env
~~~

Éditer `backend\.env` : générer une clé avec
`python -c "import secrets; print(secrets.token_urlsafe(50))"` et renseigner `SECRET_KEY` et `DB_PASSWORD`.

### 2. Base de données PostgreSQL (Docker)
~~~powershell
$pw = ((Get-Content backend\.env | Select-String '^DB_PASSWORD=').Line -split '=',2)[1]
docker run -d --name jodaine-postgres `
  -e POSTGRES_USER=postgres -e POSTGRES_PASSWORD=$pw -e POSTGRES_DB=jodaine_africa `
  -p 5432:5432 -v jodaine_pgdata:/var/lib/postgresql/data `
  --restart unless-stopped postgres:16
~~~

Si le port 5432 est déjà pris, utiliser `-p 5433:5432` et mettre `DB_PORT=5433` dans `backend\.env`.
Commandes utiles : `docker stop jodaine-postgres`, `docker start jodaine-postgres`.

### 3. Migrations et serveur
~~~powershell
cd backend
python manage.py migrate
python manage.py runserver
~~~
Vérification : http://localhost:8000/api/v1/health/ doit renvoyer `{"status": "ok", "api_version": "v1", "database": "ok"}`.

### 4. Frontend (second terminal)
~~~powershell
cd frontend
npm ci
npx ng serve
~~~
Ouvrir http://localhost:4200 : la page doit afficher `API : ok (version v1) · Base de données : ok`.

## Tests
~~~powershell
# Backend (le conteneur PostgreSQL doit tourner ; Django crée une base de test temporaire)
cd backend
python manage.py test --noinput

# Frontend
cd frontend
npx ng test --watch=false
npx ng build
~~~

## Variables d'environnement (backend)
| Variable | Rôle | Obligatoire |
|---|---|---|
| `SECRET_KEY` | Clé secrète Django | Oui |
| `DEBUG` | Mode debug (ignoré en production : toujours désactivé) | Non (local : True) |
| `ALLOWED_HOSTS` | Hôtes autorisés, séparés par des virgules | Production |
| `CORS_ALLOWED_ORIGINS` | Origines du frontend autorisées | Oui en production |
| `CSRF_TRUSTED_ORIGINS` | Origines HTTPS de confiance (admin) | Production |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT` | Connexion PostgreSQL | Oui |
| `STATIC_ROOT`, `MEDIA_ROOT` | Dossiers publics statiques et médias | Production |
| `SECURE_SSL_REDIRECT`, `SECURE_HSTS_SECONDS` | Redirection HTTPS et HSTS | Non |
| `BEHIND_PROXY` | Fait confiance à `X-Forwarded-Proto` (à activer après vérification) | Non |
| `DJANGO_LOG_LEVEL` | Niveau de journalisation en production | Non |

Le frontend lit l'URL de l'API dans `frontend/src/environments/` (développement : `http://localhost:8000/api/v1`, production : `https://api.jodaineafrica.com/api/v1`).

## Sécurité
- Aucun secret dans Git : `.env` est ignoré, seuls les fichiers `*.example` sont versionnés.
- `DEBUG` est forcé à `False` en production.
- Les dépendances Python sont figées dans `backend/requirements/base.txt`.
- Le `.env` de production et le code vivent hors des dossiers publics du serveur.

## Déploiement
Voir `docs/deployment-lws.md`.

## Limites de la Mission 01
Volontairement non développés : connexion et JWT, rôles et permissions, clients, produits, stocks, commandes, caisse, banque, documents PDF, tableau de bord.

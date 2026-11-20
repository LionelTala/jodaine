# Déploiement sur LWS cPanel (Passenger, sans Docker)

Les libellés et chemins cPanel peuvent différer selon l'offre LWS : les points « à vérifier » doivent être confirmés dans l'interface réelle.

## 0. Paramètres à renseigner par le propriétaire de l'hébergement
| Paramètre | Valeur | Renseigné |
|---|---|---|
| Identifiant cPanel (`CPUSER`) | | [ ] |
| Domaine du frontend | jodaineafrica.com (à confirmer) | [ ] |
| Sous-domaine de l'API | api.jodaineafrica.com | [ ] |
| Version Python disponible dans « Setup Python App » | 3.12.x attendu | [ ] |
| Hôte et port PostgreSQL | localhost:5432 (à vérifier) | [ ] |
| Accès SSH | disponible (confirmé) | [x] |
| Limites mémoire et processus de l'offre | | [ ] |

## 1. Sous-domaine de l'API
Dans cPanel, créer le sous-domaine `api.jodaineafrica.com`. Son dossier racine sera par défaut `/home/CPUSER/api.jodaineafrica.com` (à vérifier). Ce dossier est **public** : il recevra uniquement `static/` et `media/`. Activer AutoSSL (HTTPS) pour ce sous-domaine et pour le domaine principal.

## 2. Base PostgreSQL
Dans cPanel > PostgreSQL Databases : créer la base, créer un utilisateur avec un mot de passe fort, puis associer l'utilisateur à la base avec tous les privilèges. cPanel préfixe généralement les noms avec l'identifiant du compte (par exemple `CPUSER_jodaine`). Noter les noms exacts : ils vont dans le `.env`.

## 3. Code sur le serveur (SSH)
~~~bash
cd ~
git clone <url-du-depot> jodaine-africa
~~~
Le dépôt est privé : utiliser une clé de déploiement ou un jeton. Le dossier de l'application est `~/jodaine-africa/backend`. Il est hors de tout dossier public.

## 4. Application Python (cPanel > Setup Python App)
- Version Python : 3.12.x
- Application root : `jodaine-africa/backend`
- Application URL : `api.jodaineafrica.com`
- Startup file : `passenger_wsgi.py`
- Entry point : `application`

À la création, cPanel peut générer son propre `passenger_wsgi.py` : s'assurer que c'est bien celui du dépôt qui est utilisé (`git status` dans le dossier ne doit rien montrer de modifié ; sinon `git checkout -- passenger_wsgi.py`).

cPanel affiche une commande pour entrer dans l'environnement virtuel, de la forme suivante (à copier depuis l'interface) :
~~~bash
source /home/CPUSER/virtualenv/jodaine-africa/backend/3.12/bin/activate && cd /home/CPUSER/jodaine-africa/backend
~~~

## 5. Dépendances
Dans l'environnement virtuel :
~~~bash
pip install --upgrade pip
pip install -r requirements/production.txt
~~~
Si `psycopg[binary]` ne s'installe pas (pas de wheel disponible), remplacer par `psycopg2-binary` dans `requirements/base.txt` et documenter le changement dans `docs/architecture.md`.

## 6. Configuration (.env de production)
~~~bash
cp .env.production.example .env
chmod 600 .env
python -c "import secrets; print(secrets.token_urlsafe(50))"   # copier le résultat dans SECRET_KEY
nano .env
~~~
Remplacer toutes les valeurs `CHANGER_...`. Points d'attention :
- `ALLOWED_HOSTS=api.jodaineafrica.com`
- `CORS_ALLOWED_ORIGINS` : origines **exactes** du frontend, en https, sans slash final
- `STATIC_ROOT=/home/CPUSER/api.jodaineafrica.com/static`
- `MEDIA_ROOT=/home/CPUSER/api.jodaineafrica.com/media`
- `.env` reste dans `backend/`, hors dossier public, et ne doit jamais être commité.

## 7. Initialisation
~~~bash
python manage.py check --deploy
python manage.py migrate
python manage.py collectstatic --noinput
~~~
`check --deploy` peut signaler les avertissements HSTS (W005, W021) : volontaires au départ.

## 8. Redémarrage et vérification
~~~bash
mkdir -p tmp && touch tmp/restart.txt
curl -i https://api.jodaineafrica.com/api/v1/health/
~~~
Attendu : statut 200 et `{"status": "ok", "api_version": "v1", "database": "ok"}`. Le bouton « Restart » de Setup Python App fait la même chose.

### Redirection HTTPS et proxy
Si la réponse est une boucle de redirections (`301`/`302` répétés), le proxy ne transmet pas `X-Forwarded-Proto`. Vérifier avec `curl -I` ; ne mettre `BEHIND_PROXY=True` dans le `.env` qu'après avoir confirmé que l'en-tête est bien transmis. Ne pas désactiver `SECURE_SSL_REDIRECT` durablement.

## 9. Frontend
En local :
~~~powershell
cd frontend
npm ci
npx ng build
~~~
Envoyer le **contenu** de `frontend\dist\frontend\browser\` dans le dossier public du domaine principal (`public_html`, à vérifier), par le gestionnaire de fichiers cPanel, SFTP ou `scp`. Ajouter aussi `docs/lws/frontend.htaccess`, renommé `.htaccess`, pour le routage de l'application monopage.

## 10. Mises à jour
~~~bash
cd ~/jodaine-africa && git pull
source <commande d'activation du venv> 
cd backend
pip install -r requirements/production.txt
python manage.py migrate
python manage.py collectstatic --noinput
touch tmp/restart.txt
~~~
Frontend : refaire `ng build` et renvoyer le dossier `browser/`.

## 11. Sauvegardes
~~~bash
pg_dump -U <utilisateur_base> -h localhost <nom_base> > ~/sauvegardes/jodaine_$(date +%F).sql
~~~
Planifier via cPanel > Cron Jobs et conserver les sauvegardes hors des dossiers publics.

## 12. Dépannage
| Symptôme | Piste |
|---|---|
| Erreur 500 / page Passenger | Consulter les logs (cPanel > Errors, ou `stderr.log` dans le dossier de l'application, à vérifier) |
| `DisallowedHost` | `ALLOWED_HOSTS` ne contient pas le domaine exact |
| `Set the SECRET_KEY` | `.env` absent de `backend/` ou illisible |
| Erreur de connexion à la base | Vérifier nom, utilisateur et préfixe cPanel, hôte et port, privilèges |
| Statiques 404 | `STATIC_ROOT` différent du dossier réellement servi ; relancer `collectstatic` |
| Erreur CORS dans le navigateur | `CORS_ALLOWED_ORIGINS` ne correspond pas exactement à l'origine du frontend |
| Admin : erreur CSRF | `CSRF_TRUSTED_ORIGINS` manquant ou sans `https://` |

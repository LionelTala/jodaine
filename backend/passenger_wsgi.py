"""Point d'entrée Phusion Passenger (cPanel : « Setup Python App »).

Passenger exécute ce fichier avec l'interpréteur de l'environnement virtuel
configuré dans cPanel et cherche l'objet WSGI nommé `application`.
"""
import os
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings.production")

from config.wsgi import application  # noqa: E402,F401

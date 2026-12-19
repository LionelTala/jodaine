<?php

namespace App\Console\Commands;

use App\Models\User;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;

class CreateSuperAdmin extends Command
{
    protected $signature = 'accounts:createsuperadmin';
    protected $description = 'Crée le compte SUPER_ADMIN initial (unique)';

    public function handle(): int
    {
        $this->info('=== Création du compte SUPER_ADMIN ===');
        $this->newLine();

        // Vérifie qu'aucun SUPER_ADMIN n'existe déjà
        if (User::where('role', User::ROLE_SUPER_ADMIN)->exists()) {
            $this->error('Un SUPER_ADMIN existe déjà. Cette commande refuse d\'en créer un second.');
            $this->line('  (contrainte : un seul SUPER_ADMIN possible, comme en Django)');
            return self::FAILURE;
        }

        // Username
        $username = null;
        while (! $username) {
            $input = trim((string) $this->ask('Nom d\'utilisateur'));
            if ($input === '') {
                $this->warn('Le nom d\'utilisateur est obligatoire.');
                continue;
            }
            if (str_contains($input, '@')) {
                $this->error('Le caractère « @ » est interdit dans un nom d\'utilisateur.');
                continue;
            }
            if (User::whereRaw('LOWER(username) = ?', [mb_strtolower($input)])->exists()) {
                $this->error('Un utilisateur avec ce nom existe déjà.');
                continue;
            }
            $username = $input;
        }

        // Email (optionnel)
        $email = trim((string) $this->ask('Adresse e-mail (laisser vide si aucune)', ''));
        if ($email === '') {
            $email = null;
        } elseif (User::whereRaw('LOWER(email) = ?', [mb_strtolower($email)])->exists()) {
            $this->error('Un compte avec cet e-mail existe déjà.');
            return self::FAILURE;
        }

        // Password (saisie cachée + confirmation)
        $password = null;
        while (! $password) {
            $p1 = (string) $this->secret('Mot de passe (min. 6 caractères)');
            if (strlen($p1) < 6) {
                $this->warn('Le mot de passe doit contenir au moins 6 caractères.');
                continue;
            }
            $p2 = (string) $this->secret('Confirmer le mot de passe');
            if ($p1 !== $p2) {
                $this->warn('Les mots de passe ne correspondent pas.');
                continue;
            }
            $password = $p1;
        }

        // Création
        $user = new User();
        $user->username = $username;
        $user->first_name = '';
        $user->last_name = '';
        $user->email = $email;
        $user->role = User::ROLE_SUPER_ADMIN;
        $user->password = Hash::make($password);
        $user->is_active = true;
        $user->is_staff = false;
        $user->is_superuser = false;
        $user->depot_id = null;
        $user->date_joined = now();
        $user->save();

        $this->newLine();
        $this->info('✅ Compte SUPER_ADMIN créé.');
        $this->line("  Username : {$user->username}");
        $this->line("  Email    : " . ($user->email ?? '(aucun)'));
        $this->line("  Role     : {$user->role}");
        $this->line("  ID       : {$user->id}");

        return self::SUCCESS;
    }
}
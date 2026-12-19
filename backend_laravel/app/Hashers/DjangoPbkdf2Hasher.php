<?php

namespace App\Hashers;

use Illuminate\Contracts\Hashing\Hasher as HasherContract;

class DjangoPbkdf2Hasher implements HasherContract
{
    public const ALGO = 'pbkdf2_sha256';
    public const DEFAULT_ITERATIONS = 870000;

    public function info($hashedValue)
    {
        return ['algo' => self::ALGO, 'algoName' => 'django_pbkdf2_sha256', 'options' => []];
    }

    public function make($value, array $options = [])
    {
        $iterations = $options['iterations'] ?? self::DEFAULT_ITERATIONS;
        $salt = $options['salt'] ?? $this->randomSalt(22);
        $hash = $this->pbkdf2($value, $salt, $iterations);
        return sprintf('%s$%d$%s$%s', self::ALGO, $iterations, $salt, $hash);
    }

    public function check($value, $hashedValue, array $options = [])
    {
        if (!is_string($hashedValue) || $hashedValue === '') return false;
        if (str_starts_with($hashedValue, self::ALGO . '$')) return $this->checkDjango($value, $hashedValue);
        if (str_starts_with($hashedValue, '$2y$') || str_starts_with($hashedValue, '$2a$') || str_starts_with($hashedValue, '$2b$')) {
            return password_verify($value, $hashedValue);
        }
        return false;
    }

    public function needsRehash($hashedValue, array $options = [])
    {
        return false;
    }

    private function checkDjango(string $password, string $hashedValue): bool
    {
        $parts = explode('$', $hashedValue);
        if (count($parts) !== 4) return false;
        [, $iterations, $salt, $expectedB64] = $parts;
        $iterations = (int) $iterations;
        if ($iterations <= 0) return false;
        $computed = $this->pbkdf2($password, $salt, $iterations);
        return hash_equals($expectedB64, $computed);
    }

    private function pbkdf2(string $password, string $salt, int $iterations): string
    {
        $raw = hash_pbkdf2('sha256', $password, $salt, $iterations, 32, true);
        return base64_encode($raw);
    }

    private function randomSalt(int $length): string
    {
        $alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
        $out = '';
        for ($i = 0; $i < $length; $i++) {
            $out .= $alphabet[random_int(0, strlen($alphabet) - 1)];
        }
        return $out;
    }
}
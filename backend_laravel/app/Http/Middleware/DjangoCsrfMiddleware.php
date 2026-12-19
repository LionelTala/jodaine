<?php

namespace App\Http\Middleware;

use App\Exceptions\ApiExceptionRenderer;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * CSRF middleware compatible avec le protocole Django.
 *
 * Django ne compare PAS cookie et header à l'identique :
 *  - Le cookie contient le "secret" en clair (CSRF_SECRET_LENGTH = 32 chars).
 *  - Le header X-CSRFToken contient un token masqué :
 *        token = masking + (secret XOR masking)
 *    encodé en base64url (64 chars), où masking = 32 chars aléatoires.
 */
class DjangoCsrfMiddleware
{
    public const COOKIE_NAME = 'csrftoken';
    public const HEADER_NAME = 'X-CSRFToken';
    private const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS', 'TRACE'];
    private const SECRET_LENGTH = 32;
    private const TOKEN_LENGTH = 64;

    public function handle(Request $request, Closure $next): Response
    {
        if (in_array($request->method(), self::SAFE_METHODS, true)) {
            return $next($request);
        }

        if ($request->is('api/v1/auth/logout') && ! $request->user()) {
            return $next($request);
        }

        $cookie = $request->cookie(self::COOKIE_NAME);
        $header = $request->header(self::HEADER_NAME);

        if (! is_string($cookie) || $cookie === '' || ! is_string($header) || $header === '') {
            return app(ApiExceptionRenderer::class)->build('csrf_failed', 403);
        }

        if (! $this->isValid($cookie, $header)) {
            return app(ApiExceptionRenderer::class)->build('csrf_failed', 403);
        }

        return $next($request);
    }

    private function isValid(string $cookie, string $header): bool
    {
        if (hash_equals($cookie, $header)) {
            return true;
        }

        $secret = $this->unmaskToken($header);
        if ($secret === null) {
            return false;
        }

        return hash_equals($cookie, $secret);
    }

    private function unmaskToken(string $token): ?string
    {
        if (strlen($token) !== self::TOKEN_LENGTH) {
            return null;
        }

        $b64 = str_replace(['-', '_'], ['+', '/'], $token);
        $raw = base64_decode($b64, true);
        if ($raw === false || strlen($raw) !== self::SECRET_LENGTH * 2) {
            return null;
        }

        $mask = substr($raw, 0, self::SECRET_LENGTH);
        $masked = substr($raw, self::SECRET_LENGTH);

        $secret = '';
        for ($i = 0; $i < self::SECRET_LENGTH; $i++) {
            $secret .= $mask[$i] ^ $masked[$i];
        }

        return $secret;
    }
}
<?php

use App\Exceptions\ApiExceptionRenderer;
use App\Http\Middleware\DjangoCsrfMiddleware;
use App\Http\Middleware\EnsureSessionAuthenticated;
use Illuminate\Cookie\Middleware\AddQueuedCookiesToResponse;
use Illuminate\Cookie\Middleware\EncryptCookies;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;
use Illuminate\Session\Middleware\StartSession;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware) {
        EncryptCookies::except(['csrftoken']);
        $middleware->remove([
            \Illuminate\Foundation\Http\Middleware\PreventRequestForgery::class,
            \Illuminate\Foundation\Http\Middleware\VerifyCsrfToken::class,
        ]);

        $middleware->alias([
            'auth.session' => EnsureSessionAuthenticated::class,
        ]);

        // Support de session pour le groupe API
        // Ordre important : EncryptCookies → AddQueuedCookies → StartSession
        $middleware->api(prepend: [
            EncryptCookies::class,
            AddQueuedCookiesToResponse::class,
            StartSession::class,
        ]);

        // CSRF Django custom (doit venir APRÈS StartSession)
        $middleware->api(append: [
            DjangoCsrfMiddleware::class,
        ]);

        $middleware->trustProxies(
            at: '*',
            headers: Request::HEADER_X_FORWARDED_FOR | Request::HEADER_X_FORWARDED_PROTO
        );
    })
    ->withExceptions(function (Exceptions $exceptions) {
        $exceptions->render(function (Throwable $e, Request $request) {
            if (! $request->is('api/*')) return null;
            return app(ApiExceptionRenderer::class)->render($request, $e);
        });
    })
    ->create();
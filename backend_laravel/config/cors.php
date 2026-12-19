<?php

return [
    'paths' => ['api/*'],
    'allowed_methods' => ['*'],
    'allowed_origins' => array_filter(explode(',', env('CORS_ALLOWED_ORIGINS', 'http://localhost:4200'))),
    'allowed_origins_patterns' => [],
    'allowed_headers' => [
        'Content-Type', 'Accept', 'Authorization',
        'X-Requested-With', 'X-CSRFToken', 'X-JA-CSRF-Retried',
    ],
    'exposed_headers' => ['Retry-After'],
    'max_age' => 0,
    'supports_credentials' => true,
];
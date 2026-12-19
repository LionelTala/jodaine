<?php

namespace App\Exceptions;

use Exception;

class ApiError extends Exception
{
    public string $apiCode;
    public int $httpStatus;
    public ?array $errors;
    public ?int $retryAfter;
    public string $apiDetail;

    public function __construct(
        string $code,
        int $httpStatus = 400,
        ?string $detail = null,
        ?array $errors = null,
        ?int $retryAfter = null
    ) {
        $this->apiCode = $code;
        $this->httpStatus = $httpStatus;
        $this->apiDetail = $detail ?? self::messageFor($code);
        $this->errors = $errors;
        $this->retryAfter = $retryAfter;
        parent::__construct($this->apiDetail);
    }

    public static function messages(): array
    {
        return [
            'validation_error' => 'Les données envoyées sont invalides.',
            'not_authenticated' => 'Authentification requise.',
            'invalid_credentials' => 'Identifiant ou mot de passe incorrect.',
            'permission_denied' => "Vous n'avez pas les droits nécessaires pour cette action.",
            'csrf_failed' => 'Session de sécurité invalide. Veuillez réessayer.',
            'not_found' => 'Ressource introuvable.',
            'method_not_allowed' => 'Méthode non autorisée.',
            'too_many_attempts' => 'Trop de tentatives. Réessayez dans quelques minutes.',
            'server_error' => 'Une erreur interne est survenue.',
            'conflict' => "L'opération est impossible dans l'état actuel.",
        ];
    }

    public static function messageFor(string $code): string
    {
        return self::messages()[$code] ?? '';
    }
}
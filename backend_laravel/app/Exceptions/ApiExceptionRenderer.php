<?php

namespace App\Exceptions;

use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\MethodNotAllowedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Throwable;

class ApiExceptionRenderer
{
    public function render(Request $request, Throwable $e): ?JsonResponse
    {
        if ($e instanceof ApiError) {
            return $this->build($e->apiCode, $e->httpStatus, $e->apiDetail, $e->errors, $e->retryAfter);
        }
        if ($e instanceof ValidationException) {
            return $this->build('validation_error', 400, null, $e->errors());
        }
        if ($e instanceof AuthenticationException) {
            return $this->build('not_authenticated', 401);
        }
        if ($e instanceof NotFoundHttpException) {
            return $this->build('not_found', 404);
        }
        if ($e instanceof MethodNotAllowedHttpException) {
            return $this->build('method_not_allowed', 405);
        }
        if (! config('app.debug')) {
            return $this->build('server_error', 500);
        }
        return null;
    }

    public function build(
        string $code,
        int $status,
        ?string $detail = null,
        ?array $errors = null,
        ?int $retryAfter = null
    ): JsonResponse {
        $body = ['code' => $code, 'detail' => $detail ?? ApiError::messageFor($code)];
        if ($errors !== null) $body['errors'] = $errors;
        if ($retryAfter !== null) $body['retry_after'] = $retryAfter;

        $response = new JsonResponse($body, $status);
        if ($retryAfter !== null) {
            $response->headers->set('Retry-After', (string) $retryAfter);
        }
        return $response;
    }
}
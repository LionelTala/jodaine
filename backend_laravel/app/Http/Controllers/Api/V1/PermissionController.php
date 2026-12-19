<?php

namespace App\Http\Controllers\Api\V1;

use App\Exceptions\ApiError;
use App\Http\Controllers\Controller;
use App\Models\User;
use App\Services\PermissionRegistry;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class PermissionController extends Controller
{
    public function __construct(private PermissionRegistry $registry) {}

    // GET /api/v1/permissions/
    public function catalogue(Request $request): JsonResponse
    {
        if (! $request->user()) throw new ApiError('not_authenticated', 401);
        if (! in_array($request->user()->role, [User::ROLE_ADMIN, User::ROLE_SUPER_ADMIN], true)) {
            throw new ApiError('permission_denied', 403);
        }
        return response()->json($this->registry->modules());
    }
}
<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\UserFeatureIntroduction;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class FeatureIntroductionController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $user = $request->user();
        $role = $user->role->value;
        $features = collect(config('feature_introductions'))
            ->filter(fn (array $feature): bool => $feature['role'] === $role);
        $acknowledged = $user->featureIntroductions()
            ->where('workspace_role', $role)
            ->whereIn('feature_key', $features->keys())
            ->get(['feature_key', 'feature_version'])
            ->mapWithKeys(fn (UserFeatureIntroduction $item): array => [
                $item->feature_key.':'.$item->feature_version => true,
            ]);

        return response()->json([
            'enabled' => (bool) $user->feature_introductions_enabled,
            'features' => $features->map(fn (array $feature, string $key): array => [
                'key' => $key,
                'version' => $feature['version'],
                'acknowledged' => $acknowledged->has($key.':'.$feature['version']),
            ])->values(),
        ]);
    }

    public function acknowledge(Request $request): JsonResponse
    {
        $registry = config('feature_introductions');
        $validated = $request->validate([
            'feature_key' => ['required', 'string', 'max:100', 'in:'.implode(',', array_keys($registry))],
            'feature_version' => ['required', 'integer', 'min:1', 'max:65535'],
        ]);
        $feature = $registry[$validated['feature_key']];

        abort_unless($feature['role'] === $request->user()->role->value, 403, 'This feature guide is not available in your workspace.');
        abort_unless((int) $feature['version'] === (int) $validated['feature_version'], 422, 'This feature guide version is no longer available.');

        $now = now();
        DB::table('user_feature_introductions')->upsert([[
            'user_id' => $request->user()->id,
            'workspace_role' => $feature['role'],
            'feature_key' => $validated['feature_key'],
            'feature_version' => $feature['version'],
            'acknowledged_at' => $now,
            'created_at' => $now,
            'updated_at' => $now,
        ]], ['user_id', 'workspace_role', 'feature_key', 'feature_version'], ['acknowledged_at', 'updated_at']);

        return response()->json(['acknowledged' => true]);
    }

    public function updatePreference(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'enabled' => ['required', 'boolean'],
        ]);

        $request->user()->forceFill([
            'feature_introductions_enabled' => $validated['enabled'],
        ])->save();

        return response()->json(['enabled' => (bool) $request->user()->fresh()->feature_introductions_enabled]);
    }

    public function reset(Request $request): JsonResponse
    {
        $deleted = $request->user()->featureIntroductions()->delete();

        return response()->json(['reset' => true, 'deleted_acknowledgements' => $deleted]);
    }
}

<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AccountSettingsController extends Controller
{
    private const DEFAULT_PREFERENCES = [
        'order_notifications' => true,
        'chat_notifications' => true,
        'event_notifications' => true,
        'shop_announcement_notifications' => false,
        'allow_direct_messages' => true,
    ];

    public function show(Request $request): JsonResponse
    {
        return response()->json($this->settingsPayload($request));
    }

    public function update(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'order_notifications' => ['sometimes', 'boolean'],
            'chat_notifications' => ['sometimes', 'boolean'],
            'event_notifications' => ['sometimes', 'boolean'],
            'shop_announcement_notifications' => ['sometimes', 'boolean'],
            'allow_direct_messages' => ['sometimes', 'boolean'],
            'mark_reviewed' => ['sometimes', 'boolean'],
        ]);
        $markReviewed = (bool) ($validated['mark_reviewed'] ?? false);
        unset($validated['mark_reviewed']);
        abort_if($validated === [] && ! $markReviewed, 422, 'Choose at least one setting to update.');

        $user = $request->user();
        $preferenceKeys = array_flip(array_keys(self::DEFAULT_PREFERENCES));
        $updates = [];
        if ($markReviewed || array_intersect_key($validated, $preferenceKeys) !== []) {
            $updates['account_preferences_reviewed_at'] = now();
        }
        if ($validated !== []) {
            $updates['account_preferences'] = array_merge(
                self::DEFAULT_PREFERENCES,
                $user->account_preferences ?? [],
                $validated,
            );
        }
        $user->forceFill($updates)->save();

        return response()->json($this->settingsPayload($request));
    }

    public function resendVerification(Request $request): JsonResponse
    {
        $user = $request->user();
        abort_if($user->hasVerifiedEmail(), 409, 'This email address is already verified.');

        $user->sendEmailVerificationNotification();

        return response()->json(['message' => 'A verification link has been sent to your email address.']);
    }

    private function settingsPayload(Request $request): array
    {
        $user = $request->user();
        $storedPreferences = $user->account_preferences ?? [];
        unset($storedPreferences['theme']);

        return [
            'email' => $user->email,
            'email_verified_at' => $user->email_verified_at?->toISOString(),
            'preferences_reviewed_at' => $user->account_preferences_reviewed_at?->toISOString(),
            'preferences' => array_merge(
                self::DEFAULT_PREFERENCES,
                $storedPreferences,
            ),
        ];
    }
}

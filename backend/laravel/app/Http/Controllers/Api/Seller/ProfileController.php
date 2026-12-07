<?php

namespace App\Http\Controllers\Api\Seller;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Services\OrientalMindoroAddressService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

class ProfileController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        abort_unless($request->user()?->role === Role::SELLER, 403);

        $profile = $request->user()->sellerProfile()->firstOrCreate([]);

        return response()->json(['profile' => $profile->refresh()]);
    }

    public function update(Request $request, OrientalMindoroAddressService $addresses): JsonResponse
    {
        abort_unless($request->user()?->role === Role::SELLER, 403);

        $data = $request->validate([
            'latitude' => ['required', 'numeric', 'between:-90,90'],
            'longitude' => ['required', 'numeric', 'between:-180,180'],
            'pickup_barangay' => ['nullable', 'string', 'max:120'],
            'pickup_city_municipality' => ['nullable', 'string', 'max:120'],
            'pickup_province' => ['nullable', 'string', 'max:120'],
            'municipality_code' => ['sometimes', 'required_with:barangay_code', 'string', 'regex:/^[0-9]{10}$/'],
            'barangay_code' => ['sometimes', 'required_with:municipality_code', 'string', 'max:20'],
            'pickup_instructions' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'seller_delivery_enabled' => ['sometimes', 'boolean'],
            'address' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ]);
        if (isset($data['municipality_code'], $data['barangay_code'])) {
            $resolved = $addresses->validAddress($data['municipality_code'], $data['barangay_code']);
            if (! $resolved) {
                throw ValidationException::withMessages([
                    'barangay_code' => 'Choose a barangay in the selected Oriental Mindoro municipality.',
                ]);
            }
            $data['pickup_city_municipality'] = $resolved['municipality']['name'];
            $data['pickup_barangay'] = $resolved['barangay']['name'];
            $data['pickup_province'] = 'Oriental Mindoro';
            unset($data['municipality_code'], $data['barangay_code']);
        }
        abort_if((float) $data['latitude'] === 0.0 && (float) $data['longitude'] === 0.0, 422, 'Choose a real pickup location on the map; the default map center is not a saved location.');

        $profile = $request->user()->sellerProfile()->firstOrCreate([]);
        $profile->fill($data + ['pickup_location_confirmed' => true])->save();

        return response()->json(['profile' => $profile->refresh()]);
    }
}

<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        DB::table('seller_profiles')
            ->whereNotNull('gcash_qr_path')
            ->orderBy('id')
            ->chunkById(100, function ($profiles): void {
                foreach ($profiles as $profile) {
                    $methods = blank($profile->seller_payment_methods)
                        ? []
                        : (is_array($profile->seller_payment_methods)
                            ? $profile->seller_payment_methods
                            : json_decode($profile->seller_payment_methods, true, 512, JSON_THROW_ON_ERROR));
                    $methods = is_array($methods) ? $methods : [];

                    if (in_array('GCASH', $methods, true)) {
                        continue;
                    }

                    DB::table('seller_profiles')
                        ->where('id', $profile->id)
                        ->update([
                            'seller_payment_methods' => json_encode(
                                array_values(array_unique(['COD', ...array_filter($methods, 'is_string'), 'GCASH'])),
                                JSON_THROW_ON_ERROR,
                            ),
                        ]);
                }
            });
    }

    public function down(): void
    {
        // Keep seller payment choices enabled if application code is rolled back.
    }
};

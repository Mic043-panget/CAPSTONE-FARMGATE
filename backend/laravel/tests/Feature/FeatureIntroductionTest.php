<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class FeatureIntroductionTest extends TestCase
{
    use RefreshDatabase;

    public function test_new_users_have_guides_enabled_and_existing_users_remain_disabled(): void
    {
        $existing = User::factory()->create(['feature_introductions_enabled' => false]);
        $new = User::factory()->create();

        $this->assertFalse($existing->fresh()->feature_introductions_enabled);
        $this->assertTrue($new->fresh()->feature_introductions_enabled);
    }

    public function test_guide_acknowledgement_is_scoped_to_the_current_user_and_role(): void
    {
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $otherBuyer = User::factory()->create(['role' => Role::BUYER]);
        $seller = User::factory()->create(['role' => Role::SELLER]);

        $this->actingAs($buyer)->getJson('/api/feature-introductions')
            ->assertOk()
            ->assertJsonPath('enabled', true)
            ->assertJsonPath('features.0.key', 'buyer.marketplace')
            ->assertJsonPath('features.0.acknowledged', false);

        $this->actingAs($buyer)->postJson('/api/feature-introductions/acknowledge', [
            'feature_key' => 'buyer.marketplace',
            'feature_version' => 1,
        ])->assertOk()->assertJsonPath('acknowledged', true);
        $this->actingAs($buyer)->postJson('/api/feature-introductions/acknowledge', [
            'feature_key' => 'buyer.marketplace',
            'feature_version' => 1,
        ])->assertOk();

        $this->assertDatabaseCount('user_feature_introductions', 1);
        $this->actingAs($buyer)->getJson('/api/feature-introductions')
            ->assertJsonPath('features.0.acknowledged', true);
        $this->actingAs($otherBuyer)->getJson('/api/feature-introductions')
            ->assertJsonPath('features.0.acknowledged', false);

        $this->actingAs($seller)->postJson('/api/feature-introductions/acknowledge', [
            'feature_key' => 'buyer.marketplace',
            'feature_version' => 1,
        ])->assertForbidden();
    }

    public function test_user_can_enable_guides_and_reset_only_their_acknowledgements(): void
    {
        $buyer = User::factory()->create(['role' => Role::BUYER, 'feature_introductions_enabled' => false]);
        $otherBuyer = User::factory()->create(['role' => Role::BUYER]);
        $this->actingAs($buyer)->postJson('/api/feature-introductions/acknowledge', [
            'feature_key' => 'buyer.marketplace',
            'feature_version' => 1,
        ])->assertOk();
        $this->actingAs($otherBuyer)->postJson('/api/feature-introductions/acknowledge', [
            'feature_key' => 'buyer.marketplace',
            'feature_version' => 1,
        ])->assertOk();

        $this->actingAs($buyer)->putJson('/api/feature-introductions/preferences', ['enabled' => true])
            ->assertOk()
            ->assertJsonPath('enabled', true);
        $this->actingAs($buyer)->deleteJson('/api/feature-introductions/acknowledgements')
            ->assertOk()
            ->assertJsonPath('deleted_acknowledgements', 1);

        $this->assertSame(1, $otherBuyer->featureIntroductions()->count());
        $this->assertTrue($buyer->fresh()->feature_introductions_enabled);
    }

    public function test_invalid_or_stale_feature_versions_cannot_be_acknowledged(): void
    {
        $buyer = User::factory()->create(['role' => Role::BUYER]);

        $this->actingAs($buyer)->postJson('/api/feature-introductions/acknowledge', [
            'feature_key' => 'unsupported.feature',
            'feature_version' => 1,
        ])->assertUnprocessable();
        $this->actingAs($buyer)->postJson('/api/feature-introductions/acknowledge', [
            'feature_key' => 'buyer.marketplace',
            'feature_version' => 2,
        ])->assertUnprocessable();
        $this->assertDatabaseCount('user_feature_introductions', 0);
    }
}

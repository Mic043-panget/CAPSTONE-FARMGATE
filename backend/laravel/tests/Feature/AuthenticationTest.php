<?php

namespace Tests\Feature;

use App\Enums\Role;
use App\Models\PushSubscription;
use App\Models\User;
use App\Notifications\PasswordResetNotification;
use App\Services\SystemSettingsService;
use Illuminate\Auth\Notifications\VerifyEmail;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Password;
use Illuminate\Support\Facades\Storage;
use Laravel\Socialite\Contracts\Provider;
use Laravel\Socialite\Facades\Socialite;
use Laravel\Socialite\Two\User as GoogleUser;
use Tests\TestCase;

class AuthenticationTest extends TestCase
{
    use RefreshDatabase;

    public function test_buyer_can_register_and_access_their_authenticated_profile(): void
    {
        $response = $this->postJson('/api/auth/register', [
            'name' => 'Maria Santos',
            'email' => 'maria@example.com',
            'password' => 'password123',
            'password_confirmation' => 'password123',
            'phone_number' => '09171234567',
        ]);

        $response
            ->assertCreated()
            ->assertJsonPath('user.role', Role::BUYER->value)
            ->assertJsonPath('user.email', 'maria@example.com')
            ->assertJsonPath('user.phone_number', '+639171234567')
            ->assertJsonPath('user.phone_verified_at', null);

        $this->getJson('/api/auth/user')
            ->assertOk()
            ->assertJsonPath('user.name', 'Maria Santos');
    }

    public function test_seller_registration_requires_address_and_terms_before_phone_verification(): void
    {
        $this->postJson('/api/auth/register', [
            'name' => 'Juan Cruz',
            'email' => 'juan@example.com',
            'password' => 'password123',
            'password_confirmation' => 'password123',
            'phone_number' => '+639171234568',
            'role' => Role::SELLER->value,
        ])->assertUnprocessable()->assertJsonValidationErrors([
            'municipality_code',
            'barangay_code',
            'terms_accepted',
        ]);

        $this->assertDatabaseMissing('users', ['email' => 'juan@example.com']);
        $this->assertDatabaseMissing('seller_profiles', ['user_id' => User::where('email', 'juan@example.com')->value('id')]);
    }

    public function test_seller_registration_accepts_an_optional_phone_and_records_terms(): void
    {
        $response = $this->postJson('/api/auth/register', [
            'name' => 'Juan Cruz',
            'email' => 'juan@example.com',
            'password' => 'password123',
            'password_confirmation' => 'password123',
            'role' => Role::SELLER->value,
            'municipality_code' => '1705201000',
            'barangay_code' => '1705201001',
            'terms_accepted' => true,
        ]);

        $response->assertCreated()->assertJsonPath('user.role', Role::SELLER->value);
        $user = User::query()->where('email', 'juan@example.com')->firstOrFail();
        $this->assertTrue($user->requires_verification_for_publication);
        $this->assertFalse($user->isPubliclyVisibleSeller());
        $this->getJson("/api/sellers/{$user->id}/shop")->assertNotFound();
        $this->assertNull($user->phone_number);
        $this->assertSame('Alag, Baco, Oriental Mindoro', $user->sellerProfile->address);
        $this->assertSame('Alag', $user->sellerProfile->pickup_barangay);
        $this->assertDatabaseHas('audit_logs', [
            'user_id' => $user->id,
            'action' => 'seller.terms.accepted',
        ]);
        $this->assertTrue(Hash::check('password123', $user->password));
    }

    public function test_seller_registration_rejects_a_barangay_from_another_municipality(): void
    {
        $this->postJson('/api/auth/register', [
            'name' => 'Juan Cruz',
            'email' => 'juan@example.com',
            'password' => 'password123',
            'password_confirmation' => 'password123',
            'role' => Role::SELLER->value,
            'municipality_code' => '1705201000',
            'barangay_code' => '1705202001',
            'terms_accepted' => true,
        ])->assertUnprocessable()->assertJsonValidationErrors('barangay_code');

        $this->assertDatabaseMissing('users', ['email' => 'juan@example.com']);
    }

    public function test_admin_and_rider_cannot_self_register(): void
    {
        foreach ([Role::ADMIN, Role::RIDER] as $role) {
            $this->postJson('/api/auth/register', [
                'name' => $role->value,
                'email' => strtolower($role->value).'@example.com',
                'password' => 'password123',
                'password_confirmation' => 'password123',
                'phone_number' => '09171234569',
                'role' => $role->value,
            ])->assertUnprocessable()->assertJsonValidationErrors('role');
        }
    }

    public function test_unauthenticated_user_cannot_access_their_profile(): void
    {
        $this->assertNotNull(route('login'));
        $this->getJson('/api/auth/user')->assertUnauthorized();
    }

    public function test_buyer_can_update_their_profile_without_changing_email_or_role(): void
    {
        $buyer = User::factory()->create([
            'name' => 'Demo Buyer',
            'email' => 'buyer@example.com',
            'role' => Role::BUYER,
            'phone_number' => '+639171234567',
            'phone_verified_at' => now(),
        ]);

        $this->actingAs($buyer)->putJson('/api/profile', [
            'name' => 'Rony Buyer',
            'username' => 'ronyku',
            'email' => 'attacker@example.com',
            'phone_number' => '+639171234568',
        ])->assertOk()
            ->assertJsonPath('user.name', 'Rony Buyer')
            ->assertJsonPath('user.username', 'ronyku')
            ->assertJsonPath('user.phone_number', '+639171234567')
            ->assertJsonPath('user.phone_verified_at', $buyer->phone_verified_at->toISOString())
            ->assertJsonPath('user.email', 'buyer@example.com')
            ->assertJsonPath('user.role', Role::BUYER->value);

        $this->assertDatabaseHas('users', [
            'id' => $buyer->id,
            'name' => 'Rony Buyer',
            'username' => 'ronyku',
            'email' => 'buyer@example.com',
            'role' => Role::BUYER->value,
            'phone_number' => '+639171234567',
        ]);
    }

    public function test_seller_can_update_account_and_business_details_and_email_change_requires_verification(): void
    {
        Notification::fake();
        $seller = User::factory()->create([
            'name' => 'Old Seller',
            'username' => 'oldseller',
            'email' => 'seller@example.com',
            'role' => Role::SELLER,
            'email_verified_at' => now(),
        ]);
        $seller->sellerProfile()->create(['business_name' => 'Old Farm']);

        $this->actingAs($seller)->putJson('/api/profile', [
            'name' => 'New Seller',
            'username' => 'newseller',
            'email' => 'NEWSELLER@example.com',
            'business_name' => 'New Farm',
            'business_phone' => '+639171234567',
            'business_address' => 'Bongabong, Oriental Mindoro',
        ])->assertOk()
            ->assertJsonPath('email_verification_required', true)
            ->assertJsonPath('user.name', 'New Seller')
            ->assertJsonPath('user.username', 'newseller')
            ->assertJsonPath('user.email', 'newseller@example.com')
            ->assertJsonPath('user.email_verified_at', null)
            ->assertJsonPath('user.seller_profile.business_name', 'New Farm')
            ->assertJsonPath('user.seller_profile.phone', '+639171234567')
            ->assertJsonPath('user.seller_profile.address', 'Bongabong, Oriental Mindoro');

        $this->assertDatabaseHas('users', [
            'id' => $seller->id,
            'email' => 'newseller@example.com',
            'email_verified_at' => null,
            'role' => Role::SELLER->value,
        ]);
        Notification::assertSentTo($seller->fresh(), VerifyEmail::class);
    }

    public function test_seller_can_change_password_with_current_password_and_privileged_roles_are_denied(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER, 'password' => 'password']);
        $this->actingAs($seller)->putJson('/api/profile/password', [
            'current_password' => 'wrong-password',
            'password' => 'new-password123',
            'password_confirmation' => 'new-password123',
        ])->assertUnprocessable()->assertJsonValidationErrors('current_password');

        $this->actingAs($seller)->putJson('/api/profile/password', [
            'current_password' => 'password',
            'password' => 'new-password123',
            'password_confirmation' => 'new-password123',
        ])->assertOk();
        $this->assertTrue(Hash::check('new-password123', $seller->fresh()->password));

        $admin = User::factory()->create(['role' => Role::ADMIN]);
        $this->actingAs($admin)->putJson('/api/profile/password', [
            'current_password' => 'password',
            'password' => 'new-password123',
            'password_confirmation' => 'new-password123',
        ])->assertForbidden();
    }

    public function test_seller_profile_updates_validate_unique_email_and_business_field_lengths(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $existingUser = User::factory()->create(['email' => 'taken@example.com']);
        $seller->sellerProfile()->create(['business_name' => 'Original Farm']);

        $this->actingAs($seller)->putJson('/api/profile', [
            'name' => $seller->name,
            'username' => $seller->username ?? 'sellername',
            'email' => $existingUser->email,
            'business_name' => 'Changed Farm',
        ])->assertUnprocessable()->assertJsonValidationErrors('email');

        $this->actingAs($seller)->putJson('/api/profile', [
            'name' => $seller->name,
            'username' => $seller->username ?? 'sellername',
            'business_name' => str_repeat('F', 256),
        ])->assertUnprocessable()->assertJsonValidationErrors('business_name');

        $this->assertSame('Original Farm', $seller->fresh()->sellerProfile->business_name);
        $this->assertSame($seller->email, $seller->fresh()->email);
    }

    public function test_buyer_can_change_password_after_confirming_the_current_password(): void
    {
        $buyer = User::factory()->create(['password' => 'password']);

        $this->actingAs($buyer)->putJson('/api/profile/password', [
            'current_password' => 'password',
            'password' => 'new-password123',
            'password_confirmation' => 'new-password123',
        ])->assertOk()->assertJson(['message' => 'Password updated.']);

        $this->assertTrue(Hash::check('new-password123', $buyer->fresh()->password));
    }

    public function test_buyer_can_upload_and_remove_a_profile_photo(): void
    {
        Storage::fake('public');
        $buyer = User::factory()->create(['role' => Role::BUYER]);

        $this->actingAs($buyer)->postJson('/api/profile/photo', [
            'photo' => UploadedFile::fake()->image('profile.png'),
        ])->assertOk();

        $photoPath = $buyer->fresh()->profile_photo_path;
        $this->assertNotNull($photoPath);
        /** @var FilesystemAdapter $publicDisk */
        $publicDisk = Storage::disk('public');
        $publicDisk->assertExists($photoPath);

        $this->actingAs($buyer)->deleteJson('/api/profile/photo')
            ->assertOk()
            ->assertJsonPath('user.profile_photo_url', null);
        $publicDisk->assertMissing($photoPath);
    }

    public function test_seller_can_upload_and_remove_a_profile_photo(): void
    {
        Storage::fake('public');
        $seller = User::factory()->create(['role' => Role::SELLER]);

        $this->actingAs($seller)->postJson('/api/profile/photo', [
            'photo' => UploadedFile::fake()->image('seller-profile.png'),
        ])->assertOk()->assertJsonPath('user.role', Role::SELLER->value);

        $photoPath = $seller->fresh()->profile_photo_path;
        $this->assertNotNull($photoPath);
        Storage::disk('public')->assertExists($photoPath);

        $this->actingAs($seller)->deleteJson('/api/profile/photo')
            ->assertOk()
            ->assertJsonPath('user.profile_photo_url', null);
        Storage::disk('public')->assertMissing($photoPath);
    }

    public function test_verified_google_callback_creates_and_authenticates_a_buyer(): void
    {
        config([
            'services.google.client_id' => 'test-client-id',
            'services.google.client_secret' => 'test-client-secret',
        ]);
        $googleUser = GoogleUser::fake([
            'id' => 'google-user-123',
            'name' => 'Rony Buyer',
            'email' => 'rony@example.com',
            'email_verified' => true,
        ]);
        $provider = \Mockery::mock(Provider::class);
        $provider->shouldReceive('user')->once()->andReturn($googleUser);
        Socialite::shouldReceive('driver')->once()->with('google')->andReturn($provider);

        $this->get('https://www.farmgates.site/api/auth/google/callback')
            ->assertRedirect('https://www.farmgates.site/?oauth=success#marketplace');

        $buyer = User::query()->where('email', 'rony@example.com')->firstOrFail();
        $this->assertSame(Role::BUYER, $buyer->role);
        $this->assertSame('google-user-123', $buyer->google_id);
        $this->assertNotNull($buyer->email_verified_at);
        $this->assertAuthenticatedAs($buyer);
        $this->getJson('/api/auth/user')->assertOk()->assertJsonPath('user.email_verified_at', $buyer->email_verified_at->toISOString());
    }

    public function test_google_redirect_uses_the_host_that_started_login(): void
    {
        config([
            'services.google.client_id' => 'test-client-id',
            'services.google.client_secret' => 'test-client-secret',
        ]);
        $provider = \Mockery::mock(Provider::class);
        $provider->shouldReceive('redirect')->once()->andReturn(redirect('https://accounts.google.test/oauth'));
        Socialite::shouldReceive('driver')->once()->with('google')->andReturn($provider);

        $this->get('https://www.farmgates.site/api/auth/google/redirect')
            ->assertRedirect('https://accounts.google.test/oauth');

        $this->assertSame('https://www.farmgates.site/api/auth/google/callback', config('services.google.redirect'));
    }

    public function test_shared_parent_domain_session_cookies_are_cleared_once_per_host(): void
    {
        config([
            'session.cookie' => 'farmgate-session-v2',
            'session.domain' => null,
        ]);

        $response = $this->get('https://www.farmgates.site/sanctum/csrf-cookie');
        $cookies = collect($response->headers->getCookies());

        $this->assertNull($cookies->firstWhere('Name', 'farmgate-session-v2')?->getDomain());
        $this->assertSame(2, $cookies
            ->filter(fn ($cookie): bool => in_array($cookie->getName(), ['farmgate-session', 'XSRF-TOKEN'], true)
                && $cookie->getDomain() === '.farmgates.site'
                && $cookie->getExpiresTime() < time())
            ->count());
        $this->assertSame(1, $cookies
            ->filter(fn ($cookie): bool => $cookie->getName() === 'farmgate_session_scope_v2' && $cookie->getDomain() === null)
            ->count());
    }

    public function test_verified_google_callback_does_not_link_an_existing_account_by_email_alone(): void
    {
        config([
            'services.google.client_id' => 'test-client-id',
            'services.google.client_secret' => 'test-client-secret',
            'services.frontend_url' => 'http://127.0.0.1:5173',
            'app.url' => 'http://127.0.0.1:8000',
        ]);
        $seller = User::factory()->create(['email' => 'seller@example.com', 'role' => Role::SELLER]);
        $googleUser = GoogleUser::fake([
            'id' => 'google-seller-456',
            'name' => $seller->name,
            'email' => 'seller@example.com',
            'email_verified' => true,
        ]);
        $provider = \Mockery::mock(Provider::class);
        $provider->shouldReceive('user')->once()->andReturn($googleUser);
        Socialite::shouldReceive('driver')->once()->with('google')->andReturn($provider);

        $this->get('http://example.test/api/auth/google/callback')->assertRedirect('http://127.0.0.1:5173/?oauth=account-conflict#marketplace');

        $this->assertNull($seller->fresh()->google_id);
        $this->assertSame(Role::SELLER, $seller->fresh()->role);
        $this->assertGuest();
    }

    public function test_new_google_seller_must_complete_the_same_required_registration_details(): void
    {
        config([
            'services.google.client_id' => 'test-client-id',
            'services.google.client_secret' => 'test-client-secret',
            'services.frontend_url' => 'http://127.0.0.1:5173',
            'app.url' => 'http://127.0.0.1:8000',
        ]);
        $googleUser = GoogleUser::fake([
            'id' => 'google-seller-new',
            'name' => 'Google Seller',
            'email' => 'google-seller@example.com',
            'email_verified' => true,
        ]);
        $provider = \Mockery::mock(Provider::class);
        $provider->shouldReceive('user')->once()->andReturn($googleUser);
        Socialite::shouldReceive('driver')->once()->with('google')->andReturn($provider);

        $this->withSession(['google_auth_requested_role' => Role::SELLER->value])
            ->get('http://example.test/api/auth/google/callback')
            ->assertRedirect('http://127.0.0.1:5173/?oauth=seller-completion&complete_seller_account=1&login_role=seller#marketplace');

        $this->assertDatabaseMissing('users', ['email' => 'google-seller@example.com']);
        $this->getJson('/api/auth/seller/google-completion')
            ->assertOk()
            ->assertJsonPath('email', 'google-seller@example.com')
            ->assertJsonPath('name', 'Google Seller');

        $this->postJson('/api/auth/seller/google-completion', [
            'name' => 'Google Seller Updated',
            'municipality_code' => '1705201000',
            'barangay_code' => '1705201001',
            'password' => 'password123',
            'password_confirmation' => 'password123',
            'terms_accepted' => true,
        ])->assertCreated()->assertJsonPath('user.role', Role::SELLER->value);

        $seller = User::query()->where('email', 'google-seller@example.com')->firstOrFail();
        $this->assertSame('google-seller-new', $seller->google_id);
        $this->assertSame(Role::SELLER, $seller->role);
        $this->assertTrue($seller->requires_verification_for_publication);
        $this->assertFalse($seller->isPubliclyVisibleSeller());
        $this->getJson("/api/sellers/{$seller->id}/shop")->assertNotFound();
        $this->assertSame('Alag, Baco, Oriental Mindoro', $seller->sellerProfile->address);
        $this->assertTrue(Hash::check('password123', $seller->password));
        $this->assertNotNull($seller->password_set_at);
        $this->assertAuthenticatedAs($seller);
        $this->assertDatabaseHas('audit_logs', [
            'user_id' => $seller->id,
            'action' => 'seller.terms.accepted',
        ]);
    }

    public function test_linked_google_seller_can_sign_in_to_seller_workspace(): void
    {
        config([
            'services.google.client_id' => 'test-client-id',
            'services.google.client_secret' => 'test-client-secret',
            'services.frontend_url' => 'http://127.0.0.1:5173',
            'app.url' => 'http://127.0.0.1:8000',
        ]);
        $seller = User::factory()->create([
            'email' => 'linked-seller@example.com',
            'google_id' => 'google-seller-linked',
            'password_set_at' => now(),
            'role' => Role::SELLER,
        ]);
        $seller->sellerProfile()->create([
            'pickup_province' => 'Oriental Mindoro',
            'pickup_city_municipality' => 'Baco',
            'pickup_barangay' => 'Alag',
        ]);
        $googleUser = GoogleUser::fake([
            'id' => 'google-seller-linked',
            'name' => $seller->name,
            'email' => $seller->email,
            'email_verified' => true,
        ]);
        $provider = \Mockery::mock(Provider::class);
        $provider->shouldReceive('user')->once()->andReturn($googleUser);
        Socialite::shouldReceive('driver')->once()->with('google')->andReturn($provider);

        $this->withSession(['google_auth_requested_role' => Role::SELLER->value])
            ->get('http://example.test/api/auth/google/callback')
            ->assertRedirect('http://127.0.0.1:5173/?oauth=success&login_role=seller#marketplace');

        $this->assertAuthenticatedAs($seller);
        $this->assertSame(Role::SELLER, $seller->fresh()->role);
    }

    public function test_existing_incomplete_google_seller_keeps_its_password_during_completion(): void
    {
        config([
            'services.google.client_id' => 'test-client-id',
            'services.google.client_secret' => 'test-client-secret',
            'services.frontend_url' => 'http://127.0.0.1:5173',
            'app.url' => 'http://127.0.0.1:8000',
        ]);
        $seller = User::factory()->create([
            'email' => 'incomplete-seller@example.com',
            'google_id' => 'google-incomplete-seller',
            'password' => 'existing-hashed-password',
            'password_set_at' => null,
            'role' => Role::SELLER,
        ]);
        $originalPasswordHash = $seller->password;
        $googleUser = GoogleUser::fake([
            'id' => 'google-incomplete-seller',
            'name' => $seller->name,
            'email' => $seller->email,
            'email_verified' => true,
        ]);
        $provider = \Mockery::mock(Provider::class);
        $provider->shouldReceive('user')->once()->andReturn($googleUser);
        Socialite::shouldReceive('driver')->once()->with('google')->andReturn($provider);

        $this->withSession(['google_auth_requested_role' => Role::SELLER->value])
            ->get('http://example.test/api/auth/google/callback')
            ->assertRedirect('http://127.0.0.1:5173/?oauth=seller-completion&complete_seller_account=1&login_role=seller#marketplace');
        $this->getJson('/api/auth/seller/google-completion')
            ->assertOk()
            ->assertJsonPath('password_required', false);

        $this->postJson('/api/auth/seller/google-completion', [
            'name' => $seller->name,
            'municipality_code' => '1705201000',
            'barangay_code' => '1705201001',
            'terms_accepted' => true,
        ])->assertOk();

        $this->assertSame($originalPasswordHash, $seller->fresh()->password);
        $this->assertNull($seller->fresh()->password_set_at);
        $this->assertAuthenticatedAs($seller);
    }

    public function test_google_account_cannot_enter_a_workspace_other_than_its_role(): void
    {
        config([
            'services.google.client_id' => 'test-client-id',
            'services.google.client_secret' => 'test-client-secret',
            'services.frontend_url' => 'http://127.0.0.1:5173',
            'app.url' => 'http://127.0.0.1:8000',
        ]);
        $buyer = User::factory()->create([
            'email' => 'linked-buyer@example.com',
            'google_id' => 'google-buyer-linked',
            'role' => Role::BUYER,
        ]);
        $googleUser = GoogleUser::fake([
            'id' => 'google-buyer-linked',
            'name' => $buyer->name,
            'email' => $buyer->email,
            'email_verified' => true,
        ]);
        $provider = \Mockery::mock(Provider::class);
        $provider->shouldReceive('user')->once()->andReturn($googleUser);
        Socialite::shouldReceive('driver')->once()->with('google')->andReturn($provider);

        $this->withSession(['google_auth_requested_role' => Role::SELLER->value])
            ->get('http://example.test/api/auth/google/callback')
            ->assertRedirect('http://127.0.0.1:5173/?oauth=role-mismatch&login_role=seller#marketplace');

        $this->assertGuest();
        $this->assertSame(Role::BUYER, $buyer->fresh()->role);
    }

    public function test_unverified_google_email_cannot_create_an_account(): void
    {
        config([
            'services.google.client_id' => 'test-client-id',
            'services.google.client_secret' => 'test-client-secret',
            'services.frontend_url' => 'http://127.0.0.1:5173',
            'app.url' => 'http://127.0.0.1:8000',
        ]);
        $googleUser = GoogleUser::fake([
            'id' => 'google-unverified-789',
            'email' => 'unverified@example.com',
            'email_verified' => false,
        ]);
        $provider = \Mockery::mock(Provider::class);
        $provider->shouldReceive('user')->once()->andReturn($googleUser);
        Socialite::shouldReceive('driver')->once()->with('google')->andReturn($provider);

        $this->get('http://example.test/api/auth/google/callback')
            ->assertRedirect('http://127.0.0.1:5173/?oauth=unverified#marketplace');

        $this->assertDatabaseMissing('users', ['email' => 'unverified@example.com']);
        $this->assertGuest();
    }

    public function test_login_records_successful_and_failed_attempts(): void
    {
        $user = User::factory()->create([
            'email' => 'buyer@example.com',
            'password' => 'password123',
        ]);

        $this->postJson('/api/auth/login', [
            'email' => 'buyer@example.com',
            'password' => 'password123',
        ])->assertOk();

        $this->postJson('/api/auth/login', [
            'email' => 'buyer@example.com',
            'password' => 'wrong-password',
        ])->assertUnprocessable();

        $this->assertDatabaseHas('login_history', ['was_successful' => true, 'user_id' => $user->id]);
        $this->assertDatabaseHas('login_history', ['was_successful' => false, 'attempted_identifier' => 'buyer@example.com']);
    }

    public function test_login_workspace_is_checked_against_the_authenticated_account_role(): void
    {
        $buyer = User::factory()->create([
            'email' => 'buyer@example.com',
            'password' => 'password123',
            'role' => Role::BUYER,
        ]);

        $this->postJson('/api/auth/login', [
            'email' => $buyer->email,
            'password' => 'password123',
            'workspace' => Role::SELLER->value,
        ])->assertForbidden()
            ->assertJsonPath('message', 'This account does not have access to the selected workspace. Sign in with an account for that role.');

        $this->assertGuest();
        $this->assertDatabaseHas('users', ['id' => $buyer->id, 'role' => Role::BUYER->value]);

        $this->postJson('/api/auth/login', [
            'email' => $buyer->email,
            'password' => 'password123',
            'workspace' => Role::BUYER->value,
        ])->assertOk()->assertJsonPath('user.role', Role::BUYER->value);
    }

    public function test_pending_seller_and_rider_accounts_can_sign_in_to_their_own_review_workflows(): void
    {
        foreach ([Role::SELLER, Role::RIDER] as $role) {
            $user = User::factory()->create([
                'email' => strtolower($role->value).'@example.com',
                'password' => 'password123',
                'role' => $role,
            ]);

            $this->postJson('/api/auth/login', [
                'email' => $user->email,
                'password' => 'password123',
                'workspace' => $role->value,
            ])->assertOk()->assertJsonPath('user.role', $role->value);

            $this->postJson('/api/auth/logout')->assertOk();
        }
    }

    public function test_admin_login_remains_available_from_the_public_login_form(): void
    {
        $admin = User::factory()->create([
            'email' => 'admin@example.com',
            'password' => 'password123',
            'role' => Role::ADMIN,
        ]);

        $this->postJson('/api/auth/login', [
            'email' => $admin->email,
            'password' => 'password123',
            'workspace' => Role::BUYER->value,
        ])->assertOk()->assertJsonPath('user.role', Role::ADMIN->value);
    }

    public function test_login_obeys_configured_contact_verification_requirements(): void
    {
        $user = User::factory()->create([
            'email' => 'unverified@example.com',
            'password' => 'password123',
            'role' => Role::BUYER,
            'email_verified_at' => null,
        ]);
        app(SystemSettingsService::class)->update([
            'email_verification_required' => true,
        ], $user->id, 'Authentication test');
        $this->assertTrue(app(SystemSettingsService::class)->getBoolean('email_verification_required'));

        $this->postJson('/api/auth/login', [
            'email' => $user->email,
            'password' => 'password123',
            'workspace' => Role::BUYER->value,
        ])->assertForbidden()->assertJsonPath('message', 'Verify your email address before signing in.');

        $this->assertGuest();
    }

    public function test_switch_account_cleanup_removes_push_subscriptions_only_for_the_current_user(): void
    {
        $buyer = User::factory()->create(['role' => Role::BUYER]);
        $otherUser = User::factory()->create(['role' => Role::SELLER]);
        $subscription = PushSubscription::create([
            'user_id' => $buyer->id,
            'endpoint_hash' => hash('sha256', 'buyer-device'),
            'provider' => 'fcm',
            'subscription' => ['token' => 'buyer-device'],
        ]);
        $otherSubscription = PushSubscription::create([
            'user_id' => $otherUser->id,
            'endpoint_hash' => hash('sha256', 'seller-device'),
            'provider' => 'fcm',
            'subscription' => ['token' => 'seller-device'],
        ]);

        $this->actingAs($buyer)->deleteJson('/api/notifications/push-subscriptions', ['all' => true])
            ->assertOk();

        $this->assertDatabaseMissing('push_subscriptions', ['id' => $subscription->id]);
        $this->assertDatabaseHas('push_subscriptions', ['id' => $otherSubscription->id]);
    }

    public function test_login_honors_the_remember_me_option(): void
    {
        $user = User::factory()->create([
            'email' => 'remember@example.com',
            'password' => 'password123',
        ]);

        $this->postJson('/api/auth/login', [
            'email' => 'remember@example.com',
            'password' => 'password123',
            'remember' => true,
        ])->assertOk();

        $this->assertNotNull($user->fresh()->getRememberToken());
    }

    public function test_login_respects_maximum_attempts_and_account_lockout_window(): void
    {
        $admin = User::factory()->create(['email' => 'lockout@example.com', 'password' => 'password123', 'role' => Role::BUYER]);
        app(SystemSettingsService::class)->update([
            'maximum_login_attempts' => 2,
            'account_lockout_minutes' => 15,
        ], $admin->id, 'Lockout test');

        $this->postJson('/api/auth/login', ['email' => 'lockout@example.com', 'password' => 'wrong-1'])->assertUnprocessable();
        $this->postJson('/api/auth/login', ['email' => 'lockout@example.com', 'password' => 'wrong-2'])->assertUnprocessable();
        $this->postJson('/api/auth/login', ['email' => 'lockout@example.com', 'password' => 'wrong-3'])->assertStatus(429)
            ->assertJson(['message' => 'This account is temporarily locked due to repeated failed login attempts.']);
    }

    public function test_forgot_password_does_not_reveal_account_existence(): void
    {
        $this->postJson('/api/auth/forgot-password', ['email' => 'unknown@example.com'])
            ->assertOk()
            ->assertJson(['message' => 'If the account exists, reset instructions have been sent.']);
    }

    public function test_forgot_password_is_rate_limited(): void
    {
        for ($attempt = 0; $attempt < 10; $attempt++) {
            $this->postJson('/api/auth/forgot-password', ['email' => 'throttled-reset@example.com'])
                ->assertOk();
        }

        $this->postJson('/api/auth/forgot-password', ['email' => 'throttled-reset@example.com'])
            ->assertTooManyRequests();
    }

    public function test_password_reset_mail_uses_farmgate_template_and_reset_revokes_existing_sessions(): void
    {
        Notification::fake();
        config(['session.driver' => 'database']);
        $user = User::factory()->create(['email' => 'reset@example.com']);
        $this->postJson('/api/auth/forgot-password', ['email' => $user->email])
            ->assertOk()
            ->assertJson(['message' => 'If the account exists, reset instructions have been sent.']);

        $token = null;
        Notification::assertSentTo($user, PasswordResetNotification::class, function (PasswordResetNotification $notification) use (&$token, $user): bool {
            $fragment = (string) parse_url($notification->url, PHP_URL_FRAGMENT);
            parse_str(substr($fragment, strlen('reset-password?')), $query);
            $token = $query['token'] ?? null;
            $mail = $notification->toMail($user);

            return $mail->view === 'emails.farmgate-notification'
                && $mail->viewData['actionLabel'] === 'Reset password'
                && str_starts_with($notification->url, 'http://127.0.0.1:5173/#reset-password?')
                && is_string($token);
        });
        $this->assertIsString($token);

        $oldRememberToken = $user->remember_token;
        $user->createToken('existing-device');
        DB::table('sessions')->insert([
            'id' => 'existing-session',
            'user_id' => $user->id,
            'payload' => '',
            'last_activity' => now()->timestamp,
        ]);
        $payload = [
            'email' => $user->email,
            'token' => $token,
            'password' => 'new-secure-password',
            'password_confirmation' => 'new-secure-password',
        ];

        $this->postJson('/api/auth/reset-password', $payload)
            ->assertOk()
            ->assertJson(['message' => 'Password reset successfully.']);

        $this->assertTrue(password_verify('new-secure-password', $user->fresh()->password));
        $this->assertNotSame($oldRememberToken, $user->fresh()->remember_token);
        $this->assertDatabaseMissing('personal_access_tokens', ['tokenable_id' => $user->id]);
        $this->assertDatabaseMissing('sessions', ['id' => 'existing-session']);
        $this->postJson('/api/auth/reset-password', $payload)->assertUnprocessable();
    }

    public function test_invalid_password_reset_token_does_not_change_the_password(): void
    {
        $user = User::factory()->create(['email' => 'invalid-reset@example.com']);

        $this->postJson('/api/auth/reset-password', [
            'email' => $user->email,
            'token' => 'invalid-token',
            'password' => 'new-secure-password',
            'password_confirmation' => 'new-secure-password',
        ])->assertUnprocessable();

        $this->assertTrue(password_verify('password', $user->fresh()->password));
    }

    public function test_expired_password_reset_token_is_rejected(): void
    {
        $user = User::factory()->create(['email' => 'expired-reset@example.com']);
        $token = Password::createToken($user);
        DB::table('password_reset_tokens')->where('email', $user->email)->update([
            'created_at' => now()->subMinutes((int) config('auth.passwords.users.expire') + 1),
        ]);

        $this->postJson('/api/auth/reset-password', [
            'email' => $user->email,
            'token' => $token,
            'password' => 'new-secure-password',
            'password_confirmation' => 'new-secure-password',
        ])->assertUnprocessable();

        $this->assertTrue(password_verify('password', $user->fresh()->password));
    }

}

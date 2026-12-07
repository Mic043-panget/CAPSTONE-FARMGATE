<?php

namespace App\Models;

// use Illuminate\Contracts\Auth\MustVerifyEmail;
use App\Contracts\FarmgateNotification;
use App\Enums\Role;
use App\Notifications\PasswordResetNotification;
use App\Services\NotificationDispatchService;
use Database\Factories\UserFactory;
use Illuminate\Auth\Passwords\CanResetPassword as CanResetPasswordTrait;
use Illuminate\Contracts\Auth\CanResetPassword;
use Illuminate\Contracts\Auth\MustVerifyEmail;
use Illuminate\Database\Eloquent\Attributes\Fillable;
use Illuminate\Database\Eloquent\Attributes\Hidden;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

#[Fillable(['name', 'email', 'password', 'password_set_at', 'role', 'username', 'phone_number', 'profile_photo_path', 'google_id'])]
#[Hidden(['password', 'remember_token'])]
class User extends Authenticatable implements CanResetPassword, MustVerifyEmail
{
    /** @use HasFactory<UserFactory> */
    use CanResetPasswordTrait, HasApiTokens, HasFactory, Notifiable, SoftDeletes {
        notify as protected notifyUsingLaravelChannels;
    }

    protected static function booted(): void
    {
        static::creating(function (User $user): void {
            if (! array_key_exists('feature_introductions_enabled', $user->getAttributes())) {
                $user->forceFill(['feature_introductions_enabled' => true]);
            }
        });
    }

    public function notify($instance)
    {
        if ($instance instanceof FarmgateNotification) {
            app(NotificationDispatchService::class)->send($this, $instance);

            return;
        }

        $this->notifyUsingLaravelChannels($instance);
    }

    public function sendPasswordResetNotification($token): void
    {
        $query = http_build_query([
            'token' => $token,
            'email' => $this->getEmailForPasswordReset(),
        ], '', '&', PHP_QUERY_RFC3986);

        $this->notify(new PasswordResetNotification(
            rtrim((string) config('services.frontend_url'), '/').'/#reset-password?'.$query,
        ));
    }

    public function sellerProfile(): HasOne
    {
        return $this->hasOne(SellerProfile::class);
    }

    public function isPubliclyVisibleSeller(): bool
    {
        if ($this->role !== Role::SELLER) {
            return false;
        }

        if ($this->sellerProfile?->selling_paused_at !== null) {
            return false;
        }

        if ($this->sellerProfile?->shop_status === 'CLOSED') {
            return false;
        }

        if (! $this->requires_verification_for_publication) {
            return true;
        }

        $profile = $this->sellerProfile;

        return $profile?->verification_status === 'VERIFIED' && (bool) $profile->is_verified;
    }

    public function scopePubliclyVisible(Builder $query): Builder
    {
        return $query->where('role', Role::SELLER->value)
            ->whereDoesntHave('sellerProfile', fn (Builder $profile) => $profile->where(
                fn (Builder $visibility) => $visibility->whereNotNull('selling_paused_at')->orWhere('shop_status', 'CLOSED'),
            ))
            ->where(function (Builder $visibility): void {
                $visibility->where('requires_verification_for_publication', false)
                    ->orWhereHas('sellerProfile', fn (Builder $profile) => $profile
                        ->where('verification_status', 'VERIFIED')
                        ->where('is_verified', true));
            });
    }

    public function canAcceptOrders(): bool
    {
        if (! $this->isPubliclyVisibleSeller()) {
            return false;
        }

        $profile = $this->sellerProfile;

        if ($profile && $profile->shop_status !== 'OPEN') {
            return false;
        }

        if (! $profile?->away_until) {
            return true;
        }

        return $profile->away_until->lessThanOrEqualTo(now('Asia/Manila'));
    }

    public function riderProfile(): HasOne
    {
        return $this->hasOne(RiderProfile::class);
    }

    public function riderApplication(): HasOne
    {
        return $this->hasOne(RiderApplication::class);
    }

    public function loginHistory(): HasMany
    {
        return $this->hasMany(LoginHistory::class);
    }

    public function pushSubscriptions(): HasMany
    {
        return $this->hasMany(PushSubscription::class);
    }

    public function auditLogs(): HasMany
    {
        return $this->hasMany(AuditLog::class);
    }

    public function moderationViolations(): HasMany
    {
        return $this->hasMany(AuditLog::class, 'entity_id')
            ->where('entity_type', self::class)
            ->where('action', 'admin.user.violation_recorded');
    }

    public function livestockListings(): HasMany
    {
        return $this->hasMany(LivestockListing::class, 'seller_id');
    }

    public function interests(): HasMany
    {
        return $this->hasMany(Interest::class, 'buyer_id');
    }

    public function cart(): HasOne
    {
        return $this->hasOne(Cart::class, 'user_id');
    }

    public function orders(): HasMany
    {
        return $this->hasMany(Order::class, 'buyer_id');
    }

    public function buyerAddresses(): HasMany
    {
        return $this->hasMany(BuyerAddress::class)->orderByDesc('is_default')->orderByDesc('created_at');
    }

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'phone_verified_at' => 'datetime',
            'password_set_at' => 'datetime',
            'account_preferences_reviewed_at' => 'datetime',
            'account_preferences' => 'array',
            'password' => 'hashed',
            'role' => Role::class,
            'requires_verification_for_publication' => 'boolean',
            'feature_introductions_enabled' => 'boolean',
        ];
    }

    public function featureIntroductions(): HasMany
    {
        return $this->hasMany(UserFeatureIntroduction::class);
    }

    public function accountPreferenceEnabled(string $preference, bool $default = true): bool
    {
        $preferences = $this->account_preferences ?? [];

        return (bool) ($preferences[$preference] ?? $default);
    }

    public function hasVerifiedContactMethod(): bool
    {
        return $this->email_verified_at !== null || $this->phone_verified_at !== null;
    }
}

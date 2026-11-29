<?php

namespace Tests\Feature;

use App\Enums\ListingStatus;
use App\Enums\PricingType;
use App\Enums\Role;
use App\Models\Category;
use App\Models\LivestockListing;
use App\Models\User;
use App\Services\Chat\ChatProvider;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Mockery;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class AiListingSearchTest extends TestCase
{
    use RefreshDatabase;

    public function test_guest_ai_search_returns_validated_filters_for_the_public_listings_endpoint(): void
    {
        $cow = Category::create(['name' => 'Cow', 'slug' => 'cow']);
        Category::create(['name' => 'Goat', 'slug' => 'goat']);
        Category::create(['name' => 'Inactive', 'slug' => 'inactive', 'is_active' => false]);

        $provider = Mockery::mock(ChatProvider::class);
        $provider->shouldReceive('respond')
            ->once()
            ->withArgs(fn (string $instruction, array $history): bool => str_contains($instruction, '"Cow"')
                && ! str_contains($instruction, '"Inactive"')
                && $history === [['role' => 'user', 'content' => 'female Sahiwal']])
            ->andReturn(json_encode([
                'keywords' => 'Sahiwal',
                'category' => 'Cow',
                'sex' => 'female',
                'min_age_months' => null,
                'max_age_months' => null,
                'min_price' => null,
                'max_price' => null,
                'pricing_type' => null,
                'sort' => 'price_asc',
            ], JSON_THROW_ON_ERROR));
        app()->instance(ChatProvider::class, $provider);

        $this->postJson('/api/listings/ai-search', ['query' => 'female Sahiwal'])
            ->assertOk()
            ->assertJsonPath('filters.keywords', 'Sahiwal')
            ->assertJsonPath('filters.category_id', null)
            ->assertJsonPath('filters.sex', 'female')
            ->assertJsonPath('filters.min_age_months', null)
            ->assertJsonPath('filters.max_price', null)
            ->assertJsonPath('filters.pricing_type', null)
            ->assertJsonPath('filters.sort', 'price_asc');
    }

    public function test_tagalog_search_terms_are_translated_for_english_listing_descriptions(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $goat = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        $base = [
            'seller_id' => $seller->id,
            'category_id' => $goat->id,
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'status' => ListingStatus::ACTIVE,
        ];

        $healthy = new LivestockListing($base + [
            'name' => 'Boer livestock',
            'description' => 'Healthy, well cared for animal.',
            'sex' => 'Female',
            'price_per_head' => 12000,
        ]);
        $healthy->seller_id = $seller->id;
        $healthy->save();
        $unrelated = new LivestockListing($base + [
            'name' => 'Young livestock',
            'description' => 'Young animal available.',
            'sex' => 'Male',
            'price_per_head' => 9000,
        ]);
        $unrelated->seller_id = $seller->id;
        $unrelated->save();

        $provider = Mockery::mock(ChatProvider::class);
        $provider->shouldReceive('respond')
            ->once()
            ->withArgs(fn (string $instruction, array $history): bool => str_contains($instruction, 'Filipino/Tagalog')
                && str_contains($instruction, 'Translate only clear common terms')
                && str_contains($instruction, 'public pickup-location words')
                && $history === [['role' => 'user', 'content' => 'malusog']])
            ->andReturn(json_encode([
                'keywords' => 'malusog healthy disease-free well cared for',
                'category' => null,
                'sex' => null,
                'min_age_months' => null,
                'max_age_months' => null,
                'min_price' => null,
                'max_price' => null,
                'pricing_type' => null,
                'sort' => 'newest',
            ], JSON_THROW_ON_ERROR));
        app()->instance(ChatProvider::class, $provider);

        $filters = $this->postJson('/api/listings/ai-search', ['query' => 'malusog'])
            ->assertOk()
            ->assertJsonPath('filters.keywords', 'malusog healthy disease-free well cared for')
            ->json('filters');

        $this->getJson('/api/listings?q='.urlencode('malusog '.$filters['keywords']))
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $healthy->id);
    }

    public function test_ai_search_normalizes_keyword_lists_from_the_provider(): void
    {
        $goat = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        $provider = Mockery::mock(ChatProvider::class);
        $provider->shouldReceive('respond')->once()->andReturn(json_encode([
            'keywords' => ['malusog', 'healthy', 'well cared for'],
            'category' => 'Goat',
            'sex' => null,
            'min_age_months' => null,
            'max_age_months' => null,
            'min_price' => null,
            'max_price' => null,
            'pricing_type' => null,
            'sort' => 'newest',
        ], JSON_THROW_ON_ERROR));
        app()->instance(ChatProvider::class, $provider);

        $this->postJson('/api/listings/ai-search', ['query' => 'malusog na kambing'])
            ->assertOk()
            ->assertJsonPath('filters.keywords', 'malusog healthy well cared for kambing')
            ->assertJsonPath('filters.category_id', $goat->id);
    }

    public function test_invalid_ai_search_response_is_reported_as_unavailable(): void
    {
        $provider = Mockery::mock(ChatProvider::class);
        $provider->shouldReceive('respond')->once()->andReturn('not json');
        app()->instance(ChatProvider::class, $provider);

        $this->postJson('/api/listings/ai-search', ['query' => 'healthy goat'])
            ->assertStatus(503)
            ->assertJsonPath('message', "AI search is temporarily unavailable. We're showing regular listing matches from your search words instead.");
    }

    public function test_ai_search_filters_only_matching_active_public_listings(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $goat = Category::create(['name' => 'Goat', 'slug' => 'goat']);
        $base = [
            'seller_id' => $seller->id,
            'category_id' => $goat->id,
            'quantity' => 1,
            'pricing_type' => PricingType::PER_HEAD,
            'status' => ListingStatus::ACTIVE,
        ];

        $matching = new LivestockListing($base + [
            'name' => 'Young Boer Goat',
            'sex' => 'Female',
            'age_months' => 8,
            'price_per_head' => 12000,
        ]);
        $matching->seller_id = $seller->id;
        $matching->save();
        $wrongSex = new LivestockListing($base + [
            'name' => 'Male Boer Goat',
            'sex' => 'Male',
            'age_months' => 8,
            'price_per_head' => 12000,
        ]);
        $wrongSex->seller_id = $seller->id;
        $wrongSex->save();
        $wrongAge = new LivestockListing($base + [
            'name' => 'Older Female Goat',
            'sex' => 'Female',
            'age_months' => 24,
            'price_per_head' => 12000,
        ]);
        $wrongAge->seller_id = $seller->id;
        $wrongAge->save();
        $hidden = new LivestockListing(array_replace($base, [
            'name' => 'Hidden Female Goat',
            'sex' => 'Female',
            'age_months' => 8,
            'price_per_head' => 12000,
            'status' => ListingStatus::PENDING_REVIEW,
        ]));
        $hidden->seller_id = $seller->id;
        $hidden->save();

        $this->getJson('/api/listings?category_id='.$goat->id.'&sex=female&min_age_months=6&max_age_months=12&max_price=25000&pricing_type=PER_HEAD&sort=price_asc')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.name', 'Young Boer Goat');
    }

    public function test_ai_search_validates_query_length(): void
    {
        $this->postJson('/api/listings/ai-search', ['query' => 'go'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors('query');
    }

    #[DataProvider('livestockCategorySearchTerms')]
    public function test_ai_search_resolves_english_and_filipino_category_terms(string $query): void
    {
        $chicken = Category::create(['name' => 'Chicken', 'slug' => 'chicken']);
        $this->bindAiSearchProvider();

        $this->postJson('/api/listings/ai-search', ['query' => $query])
            ->assertOk()
            ->assertJsonPath('filters.category_id', $chicken->id);
    }

    public static function livestockCategorySearchTerms(): array
    {
        return [
            'Filipino chicken term' => ['manok'],
            'English chicken term' => ['chicken'],
        ];
    }

    #[DataProvider('quantityRangeSearchQueries')]
    public function test_ai_search_parses_ambiguous_kilogram_ranges_as_per_animal_weight(string $query, int $minimum, int $maximum): void
    {
        $chicken = Category::create(['name' => 'Chicken', 'slug' => 'chicken']);
        $this->bindAiSearchProvider();

        $this->postJson('/api/listings/ai-search', ['query' => $query])
            ->assertOk()
            ->assertJsonPath('filters.category_id', $chicken->id)
            ->assertJsonPath('filters.min_estimated_weight_kg', $minimum)
            ->assertJsonPath('filters.max_estimated_weight_kg', $maximum)
            ->assertJsonPath('filters.min_quantity', null)
            ->assertJsonPath('filters.pricing_type', null);
    }

    public static function quantityRangeSearchQueries(): array
    {
        return [
            'Filipino term and kilo' => ['2-3 kilo of manok', 2, 3],
            'en dash and kg spelling' => ['2–3 KG of chicken', 2, 3],
            'extra spaces and kilograms spelling' => ['2  -  3 kilograms of manok', 2, 3],
            'unit attached to numbers' => ['2kg-3kg manok', 2, 3],
            'single quantity in kilos' => ['2 kilos of manok', 2, 2],
        ];
    }

    public function test_quantity_search_returns_only_per_kilo_listings_with_enough_actual_stock(): void
    {
        $seller = User::factory()->create(['role' => Role::SELLER]);
        $chicken = Category::create(['name' => 'Chicken', 'slug' => 'chicken']);
        $this->bindAiSearchProvider();

        $createListing = function (string $name, int $quantity, PricingType $pricingType) use ($seller, $chicken): LivestockListing {
            $listing = new LivestockListing([
                'seller_id' => $seller->id,
                'category_id' => $chicken->id,
                'name' => $name,
                'quantity' => $quantity,
                'pricing_type' => $pricingType,
                'status' => ListingStatus::ACTIVE,
                $pricingType === PricingType::PER_KILO ? 'price_per_kilo' : 'price_per_head' => 150,
            ]);
            $listing->seller_id = $seller->id;
            $listing->save();

            return $listing;
        };
        $insufficient = $createListing('Manok limited stock', 1, PricingType::PER_KILO);
        $minimumAvailable = $createListing('Manok available 2 kg', 2, PricingType::PER_KILO);
        $aboveRequestedMaximum = $createListing('Manok available 5 kg', 5, PricingType::PER_KILO);
        $perHead = $createListing('Manok sold per head', 5, PricingType::PER_HEAD);

        $filters = $this->postJson('/api/listings/ai-search', ['query' => 'buy 2-3 kilo of manok'])
            ->assertOk()
            ->json('filters');
        $response = $this->getJson('/api/listings?'.http_build_query([
            'q' => $filters['keywords'],
            'category_id' => $filters['category_id'],
            'min_quantity' => $filters['min_quantity'],
            'max_quantity' => $filters['max_quantity'],
            'quantity_unit' => $filters['quantity_unit'],
            'quantity_intent' => $filters['quantity_intent'],
            'pricing_type' => $filters['pricing_type'],
        ]))->assertOk();

        $actualIds = collect($response->json('data'))->pluck('id')->all();
        $expectedIds = [$minimumAvailable->id, $aboveRequestedMaximum->id];
        sort($actualIds);
        sort($expectedIds);
        $this->assertSame($expectedIds, $actualIds);
        $this->assertNotContains($insufficient->id, $actualIds);
        $this->assertNotContains($perHead->id, $actualIds);
    }

    #[DataProvider('unsupportedQuantitySearchQueries')]
    public function test_unsupported_units_return_an_explained_text_search_fallback(string $query): void
    {
        $provider = Mockery::mock(ChatProvider::class);
        $provider->shouldReceive('respond')->once()->andReturn(json_encode([
            'keywords' => 'manok',
            'category' => null,
            'sex' => null,
            'min_age_months' => null,
            'max_age_months' => null,
            'min_price' => null,
            'max_price' => null,
            'pricing_type' => null,
            'sort' => 'newest',
        ], JSON_THROW_ON_ERROR));
        app()->instance(ChatProvider::class, $provider);

        $this->postJson('/api/listings/ai-search', ['query' => $query])
            ->assertOk()
            ->assertJsonPath('filters.min_estimated_weight_kg', null)
            ->assertJsonPath('filters.min_quantity', null)
            ->assertJsonPath('filters.interpretation_note', 'I could not determine the meaning of that unit. Showing text matches only; refine the query or adjust filters.');
    }

    public static function unsupportedQuantitySearchQueries(): array
    {
        return [
            'pounds are unsupported' => ['2-3 pounds of manok'],
        ];
    }

    public function test_numeric_filter_parser_distinguishes_price_age_weight_head_stock_and_ambiguous_ranges(): void
    {
        $parser = app(\App\Services\LivestockSearchFilterParser::class);
        $filters = $parser->parse('guinea fowl 2 to 3 years ₱500-₱1,000 per head 3 kg');

        $this->assertSame(24, $filters['min_age_months']);
        $this->assertSame(36, $filters['max_age_months']);
        $this->assertSame(500.0, $filters['min_price']);
        $this->assertSame(1000.0, $filters['max_price']);
        $this->assertSame(PricingType::PER_HEAD->value, $filters['pricing_type']);
        $this->assertSame(3.0, $filters['min_estimated_weight_kg']);
        $this->assertSame(3.0, $filters['max_estimated_weight_kg']);
        $this->assertNull($filters['min_quantity']);

        $headStock = $parser->parse('100 head available');
        $this->assertSame(100.0, $headStock['min_quantity']);
        $this->assertSame('HEAD', $headStock['quantity_unit']);
        $this->assertSame('AVAILABLE', $headStock['quantity_intent']);

        $requestedKilograms = $parser->parse('buy 2 to 3 kg of chicken');
        $this->assertSame(2.0, $requestedKilograms['min_quantity']);
        $this->assertSame(3.0, $requestedKilograms['max_quantity']);
        $this->assertSame('KG', $requestedKilograms['quantity_unit']);
        $this->assertSame('ORDER', $requestedKilograms['quantity_intent']);

        $ambiguous = $parser->parse('2-3 Guinea Fowl');
        $this->assertNull($ambiguous['min_quantity']);
        $this->assertNull($ambiguous['min_estimated_weight_kg']);
        $this->assertNotNull($ambiguous['interpretation_note']);
    }

    public function test_guinea_fowl_maps_to_other_livestock_with_per_animal_weight_filter(): void
    {
        $otherLivestock = Category::create(['name' => 'Other livestock', 'slug' => 'other-livestock']);
        $provider = Mockery::mock(ChatProvider::class);
        $provider->shouldReceive('respond')->once()->andReturn(json_encode([
            'keywords' => 'guinea fowl',
            'category' => null,
            'sex' => null,
            'min_age_months' => null,
            'max_age_months' => null,
            'min_price' => null,
            'max_price' => null,
            'pricing_type' => null,
            'sort' => 'newest',
        ], JSON_THROW_ON_ERROR));
        app()->instance(ChatProvider::class, $provider);

        $this->postJson('/api/listings/ai-search', ['query' => '3 kg Guinea Fowl'])
            ->assertOk()
            ->assertJsonPath('filters.category_id', $otherLivestock->id)
            ->assertJsonPath('filters.min_estimated_weight_kg', 3)
            ->assertJsonPath('filters.max_estimated_weight_kg', 3)
            ->assertJsonPath('filters.min_quantity', null)
            ->assertJsonPath('filters.pricing_type', null);
    }

    private function bindAiSearchProvider(): void
    {
        $provider = Mockery::mock(ChatProvider::class);
        $provider->shouldReceive('respond')->once()->andReturn(json_encode([
            'keywords' => 'manok',
            'category' => null,
            'sex' => null,
            'min_age_months' => null,
            'max_age_months' => null,
            'min_price' => null,
            'max_price' => null,
            'pricing_type' => null,
            'sort' => 'newest',
        ], JSON_THROW_ON_ERROR));
        app()->instance(ChatProvider::class, $provider);
    }
}

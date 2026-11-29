<?php

namespace App\Support;

use App\Models\Category;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;

final class LivestockCategorySynonyms
{
    private const GROUPS = [
        'swine' => ['swine', 'pig', 'pigs', 'hog', 'hogs', 'piglet', 'piglets', 'baboy'],
        'cattle' => ['cattle', 'cow', 'cows', 'calf', 'calves', 'baka', 'bovine'],
        'cow' => ['cattle', 'cow', 'cows', 'calf', 'calves', 'baka', 'bovine'],
        'carabao' => ['carabao', 'carabaos', 'kalabaw', 'buffalo', 'buffaloes', 'water buffalo'],
        'goat' => ['goat', 'goats', 'kambing'],
        'chicken' => ['chicken', 'chickens', 'chick', 'chicks', 'manok', 'manuk'],
        'duck' => ['duck', 'ducks', 'itik', 'bibe', 'pato'],
        'other-livestock' => ['other livestock', 'guinea fowl', 'guinea fowls', 'guineafowl', 'guinea hen', 'guinea hens'],
    ];

    public static function normalize(string $value): string
    {
        $normalized = preg_replace('/[^\p{L}\p{N}]+/u', ' ', Str::lower($value)) ?? '';

        return trim(preg_replace('/\s+/u', ' ', $normalized) ?? '');
    }

    /**
     * @param  Collection<int, Category>  $categories
     * @return array<int, Category>
     */
    public static function matchingCategories(string $query, Collection $categories): array
    {
        $normalizedQuery = ' '.self::normalize($query).' ';

        return $categories->filter(function (Category $category) use ($normalizedQuery): bool {
            foreach (self::aliasesFor($category) as $alias) {
                $normalizedAlias = self::normalize($alias);
                if ($normalizedAlias !== '' && str_contains($normalizedQuery, ' '.$normalizedAlias.' ')) {
                    return true;
                }
            }

            return false;
        })->values()->all();
    }

    /**
     * Expand only complete, reviewed livestock aliases so ordinary words such as "water" do not trigger a category.
     *
     * @param  array<int, string>  $terms
     * @return array<int, string>
     */
    public static function expandSearchTerms(array $terms): array
    {
        $normalizedTerms = ' '.self::normalize(implode(' ', $terms)).' ';
        $expandedTerms = $terms;

        foreach (self::uniqueGroups() as $group) {
            foreach ($group as $alias) {
                $normalizedAlias = self::normalize($alias);
                if ($normalizedAlias !== '' && str_contains($normalizedTerms, ' '.$normalizedAlias.' ')) {
                    foreach ($group as $synonym) {
                        $expandedTerms = array_merge($expandedTerms, explode(' ', self::normalize($synonym)));
                    }
                    break;
                }
            }
        }

        return array_values(array_unique($expandedTerms));
    }

    /**
     * @return array<int, string>
     */
    public static function aliasesFor(Category $category): array
    {
        $keys = array_unique([
            Str::slug($category->slug ?: $category->name),
            Str::slug($category->name),
        ]);
        $aliases = [$category->name];

        foreach ($keys as $key) {
            $aliases = array_merge($aliases, self::GROUPS[$key] ?? []);
        }

        return array_values(array_unique($aliases));
    }

    /**
     * @return array<int, array<int, string>>
     */
    private static function uniqueGroups(): array
    {
        $groups = [];
        foreach (self::GROUPS as $group) {
            $key = implode('|', $group);
            $groups[$key] = $group;
        }

        return array_values($groups);
    }
}

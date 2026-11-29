<?php

namespace App\Services;

use App\Enums\PricingType;

final class LivestockSearchFilterParser
{
    private const NUMBER = '(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?';
    private const RANGE_SEPARATOR = '(?:-|–|—|\bto\b)';
    private const AGE_UNIT = '(?:months?|mos?|buwan|years?|yrs?|taon)';
    private const WEIGHT_UNIT = '(?:kgs?|kilos?|kilograms?)';
    private const HEAD_UNIT = '(?:heads?|animals?|ulo)';
    private const CURRENCY_UNIT = '(?:₱|PHP\b|pesos?\b)';

    /**
     * @return array{
     *     min_age_months: ?int,
     *     max_age_months: ?int,
     *     min_estimated_weight_kg: ?float,
     *     max_estimated_weight_kg: ?float,
     *     min_quantity: ?float,
     *     max_quantity: ?float,
     *     quantity_unit: ?string,
     *     quantity_intent: ?string,
     *     min_price: ?float,
     *     max_price: ?float,
     *     pricing_type: ?string,
     *     interpretation_note: ?string,
     *     search_text: string
     * }
     */
    public function parse(string $query): array
    {
        $filters = [
            'min_age_months' => null,
            'max_age_months' => null,
            'min_estimated_weight_kg' => null,
            'max_estimated_weight_kg' => null,
            'min_quantity' => null,
            'max_quantity' => null,
            'quantity_unit' => null,
            'quantity_intent' => null,
            'min_price' => null,
            'max_price' => null,
            'pricing_type' => null,
            'interpretation_note' => null,
        ];
        $remaining = $query;
        [$price, $remaining] = $this->parsePrice($remaining, $query);
        $filters = [...$filters, ...$price];
        [$age, $remaining] = $this->parseAge($remaining);
        $filters = [...$filters, ...$age];

        [$headQuantity, $remaining] = $this->parseHeadQuantity($remaining, $query);
        $filters = [...$filters, ...$headQuantity];

        [$kg, $remaining] = $this->parseKilograms($remaining);
        if ($kg !== null) {
            $isWeight = $this->isExplicitWeightQuery($query)
                || $filters['quantity_unit'] === 'HEAD'
                || (! $this->isOrderIntent($query) && ! $this->isAvailabilityIntent($query));
            if ($kg['min'] <= 0 || $kg['max'] < $kg['min']) {
                $filters['interpretation_note'] = 'I could not validate that kilogram range. Showing text matches only; refine the query or adjust filters.';
            } elseif ($isWeight) {
                $filters['min_estimated_weight_kg'] = $kg['min'];
                $filters['max_estimated_weight_kg'] = $kg['max'];
            } else {
                $filters['min_quantity'] = $kg['min'];
                $filters['max_quantity'] = $kg['max'];
                $filters['quantity_unit'] = 'KG';
                $filters['quantity_intent'] = $this->isOrderIntent($query) ? 'ORDER' : 'AVAILABLE';
            }
        }

        if ($filters['pricing_type'] === null && $filters['min_price'] === null && $filters['max_price'] === null) {
            $filters['pricing_type'] = null;
        } elseif ($filters['pricing_type'] === null && $filters['quantity_unit'] !== null) {
            $filters['pricing_type'] = $filters['quantity_unit'] === 'HEAD'
                ? PricingType::PER_HEAD->value
                : PricingType::PER_KILO->value;
        }

        if (preg_match($this->unsupportedUnitPattern(), $remaining) === 1) {
            $filters['interpretation_note'] = 'I could not determine the meaning of that unit. Showing text matches only; refine the query or adjust filters.';
        } elseif (preg_match($this->ambiguousRangePattern(), $remaining, $ambiguous) === 1) {
            $filters['interpretation_note'] = 'I could not tell whether that number range means price, age, weight, or available quantity. Showing text matches only; refine the query or adjust filters.';
            $remaining = preg_replace($this->ambiguousRangePattern(), ' ', $remaining, 1) ?? $remaining;
        }

        $filters['search_text'] = trim(preg_replace('/\s+/u', ' ', $remaining) ?? $remaining);

        return $filters;
    }

    /**
     * @return array{0: array{min_price: ?float, max_price: ?float, pricing_type: ?string}, 1: string}
     */
    private function parsePrice(string $query, string $original): array
    {
        $result = ['min_price' => null, 'max_price' => null, 'pricing_type' => null];
        $currencyRange = '/(?<![\p{L}\p{N}.])'.self::CURRENCY_UNIT.'\s*(?<minimum>'.self::NUMBER.')\s*'.self::RANGE_SEPARATOR.'\s*(?:'.self::CURRENCY_UNIT.'\s*)?(?<maximum>'.self::NUMBER.')/iu';
        $priceCueRange = '/\b(?:price|presyo|presyuhan|halaga)\s*(?:range\s*)?(?:between\s*|from\s*)?(?<minimum>'.self::NUMBER.')\s*(?:-|–|—|\bto\b|\band\b)\s*(?<maximum>'.self::NUMBER.')/iu';
        $match = $this->takeMatch($query, $currencyRange) ?? $this->takeMatch($query, $priceCueRange);

        if ($match !== null) {
            $result['min_price'] = $this->number($match['fields']['minimum']);
            $result['max_price'] = $this->number($match['fields']['maximum']);
            $result['pricing_type'] = $this->priceTypeNear($original, $match['offset'], strlen($match['full']));

            return [$result, $match['remaining']];
        }

        $priceLimit = '/\b(?<operator>under|below|less than|at most|up to|no more than|over|above|more than|at least)\s*'.self::CURRENCY_UNIT.'\s*(?<value>'.self::NUMBER.')/iu';
        $match = $this->takeMatch($query, $priceLimit);
        if ($match !== null) {
            $value = $this->number($match['fields']['value']);
            if (in_array(mb_strtolower($match['fields']['operator']), ['over', 'above', 'more than', 'at least'], true)) {
                $result['min_price'] = $value;
            } else {
                $result['max_price'] = $value;
            }
            $result['pricing_type'] = $this->priceTypeNear($original, $match['offset'], strlen($match['full']));

            return [$result, $match['remaining']];
        }

        $exactPrice = '/(?<![\p{L}\p{N}.])'.self::CURRENCY_UNIT.'\s*(?<value>'.self::NUMBER.')/iu';
        $match = $this->takeMatch($query, $exactPrice);
        if ($match !== null) {
            $result['min_price'] = $this->number($match['fields']['value']);
            $result['max_price'] = $result['min_price'];
            $result['pricing_type'] = $this->priceTypeNear($original, $match['offset'], strlen($match['full']));

            return [$result, $match['remaining']];
        }

        return [$result, $query];
    }

    /**
     * @return array{0: array{min_age_months: ?int, max_age_months: ?int}, 1: string}
     */
    private function parseAge(string $query): array
    {
        $result = ['min_age_months' => null, 'max_age_months' => null];
        $range = $this->measurementRangePattern(self::AGE_UNIT);
        $match = $this->takeMatch($query, $range);
        if ($match !== null) {
            $unitBefore = $match['fields']['before'] ?? '';
            $unitAfter = $match['fields']['after'] ?? '';
            if ($unitBefore !== '' || $unitAfter !== '') {
                $minimumUnit = $unitBefore !== '' ? $unitBefore : $unitAfter;
                $maximumUnit = $unitAfter !== '' ? $unitAfter : $unitBefore;
                $result['min_age_months'] = $this->ageInMonths($this->number($match['fields']['minimum']), $minimumUnit);
                $result['max_age_months'] = $this->ageInMonths($this->number($match['fields']['maximum']), $maximumUnit);

                return [$result, $match['remaining']];
            }
        }

        $comparison = '/\b(?<operator>under|below|less than|younger than|at most|up to|over|above|more than|older than|at least)\s*(?<value>'.self::NUMBER.')\s*(?<unit>'.self::AGE_UNIT.')\b/iu';
        $match = $this->takeMatch($query, $comparison);
        if ($match !== null) {
            $value = $this->ageInMonths($this->number($match['fields']['value']), $match['fields']['unit']);
            if (in_array(mb_strtolower($match['fields']['operator']), ['over', 'above', 'more than', 'older than', 'at least'], true)) {
                $result['min_age_months'] = $value;
            } else {
                $result['min_age_months'] = 0;
                $result['max_age_months'] = $value;
            }

            return [$result, $match['remaining']];
        }

        $single = '/(?<![\p{L}\p{N}.])(?<value>'.self::NUMBER.')\s*(?<unit>'.self::AGE_UNIT.')\b/iu';
        $match = $this->takeMatch($query, $single);
        if ($match !== null) {
            $value = $this->ageInMonths($this->number($match['fields']['value']), $match['fields']['unit']);
            $result['min_age_months'] = $value;
            $result['max_age_months'] = $value;

            return [$result, $match['remaining']];
        }

        return [$result, $query];
    }

    /**
     * @return array{0: array{min_quantity: ?float, max_quantity: ?float, quantity_unit: ?string, quantity_intent: ?string}, 1: string}
     */
    private function parseHeadQuantity(string $query, string $original): array
    {
        $result = ['min_quantity' => null, 'max_quantity' => null, 'quantity_unit' => null, 'quantity_intent' => null];
        $match = $this->takeMatch($query, $this->measurementRangePattern(self::HEAD_UNIT));
        if ($match !== null && (($match['fields']['before'] ?? '') !== '' || ($match['fields']['after'] ?? '') !== '')) {
            $minimum = $this->number($match['fields']['minimum']);
            $maximum = $this->number($match['fields']['maximum']);
            if ($this->isWholeNumber($minimum) && $this->isWholeNumber($maximum)) {
                return [[
                    'min_quantity' => $minimum,
                    'max_quantity' => $maximum,
                    'quantity_unit' => 'HEAD',
                    'quantity_intent' => $this->isOrderIntent($original) ? 'ORDER' : 'AVAILABLE',
                ], $match['remaining']];
            }
        }

        $single = '/(?<![\p{L}\p{N}.])(?<value>'.self::NUMBER.')\s*(?<unit>'.self::HEAD_UNIT.')\b/iu';
        $match = $this->takeMatch($query, $single);
        if ($match !== null) {
            $value = $this->number($match['fields']['value']);
            if ($this->isWholeNumber($value)) {
                return [[
                    'min_quantity' => $value,
                    'max_quantity' => $value,
                    'quantity_unit' => 'HEAD',
                    'quantity_intent' => $this->isOrderIntent($original) ? 'ORDER' : 'AVAILABLE',
                ], $match['remaining']];
            }
        }

        return [$result, $query];
    }

    /**
     * @return array{0: array{min: float, max: float}|null, 1: string}
     */
    private function parseKilograms(string $query): array
    {
        $range = $this->takeMatch($query, $this->measurementRangePattern(self::WEIGHT_UNIT));
        if ($range !== null && (($range['fields']['before'] ?? '') !== '' || ($range['fields']['after'] ?? '') !== '')) {
            return [[
                'min' => $this->number($range['fields']['minimum']),
                'max' => $this->number($range['fields']['maximum']),
            ], $range['remaining']];
        }

        $single = '/(?<![\p{L}\p{N}.])(?<value>'.self::NUMBER.')\s*(?<unit>'.self::WEIGHT_UNIT.')\b/iu';
        $match = $this->takeMatch($query, $single);
        if ($match !== null) {
            $value = $this->number($match['fields']['value']);

            return [['min' => $value, 'max' => $value], $match['remaining']];
        }

        return [null, $query];
    }

    private function measurementRangePattern(string $unit): string
    {
        return '/(?<![\p{L}\p{N}.])(?<minimum>'.self::NUMBER.')\s*(?<before>'.$unit.')?\s*'
            .self::RANGE_SEPARATOR.'\s*(?<maximum>'.self::NUMBER.')\s*(?<after>'.$unit.')?/iu';
    }

    /**
     * @return array{fields: array<string, string>, offset: int, full: string, remaining: string}|null
     */
    private function takeMatch(string $query, string $pattern): ?array
    {
        if (preg_match($pattern, $query, $matches, PREG_OFFSET_CAPTURE) !== 1) {
            return null;
        }

        $fields = [];
        foreach ($matches as $key => $capture) {
            if (is_string($key) && $capture[1] >= 0) {
                $fields[$key] = $capture[0];
            }
        }
        $full = $matches[0][0];
        $offset = $matches[0][1];
        $remaining = substr_replace($query, ' ', $offset, strlen($full));

        return ['fields' => $fields, 'offset' => $offset, 'full' => $full, 'remaining' => $remaining];
    }

    private function priceTypeNear(string $query, int $offset, int $length): ?string
    {
        $context = substr($query, max(0, $offset - 40), $length + 80);
        if (preg_match('/\bper\s+(?:head|heads|animal|animals)\b|\/\s*(?:head|animal)\b/iu', $context) === 1) {
            return PricingType::PER_HEAD->value;
        }
        if (preg_match('/\bper\s+(?:kg|kilo|kilos|kilogram|kilograms)\b|\/\s*(?:kg|kilo)\b/iu', $context) === 1) {
            return PricingType::PER_KILO->value;
        }

        return null;
    }

    private function ageInMonths(float $value, string $unit): int
    {
        $normalized = mb_strtolower($unit);

        return (int) round($value * (str_contains($normalized, 'year') || str_contains($normalized, 'yr') || $normalized === 'taon' ? 12 : 1));
    }

    private function number(string $value): float
    {
        return (float) str_replace(',', '', $value);
    }

    private function isWholeNumber(float $value): bool
    {
        return floor($value) === $value;
    }

    private function isOrderIntent(string $query): bool
    {
        return preg_match('/\b(?:buy|buying|order|ordering|purchase|purchasing|bili|bumili|bibili|bilhin|kuha|kumuha|kunin)\b/iu', $query) === 1;
    }

    private function isAvailabilityIntent(string $query): bool
    {
        return preg_match('/\b(?:available|availability|stock|how many|how much|ilan|may natira)\b/iu', $query) === 1;
    }

    private function isExplicitWeightQuery(string $query): bool
    {
        return preg_match('/\b(?:weight|estimated weight|bigat|timbang|per animal|each animal)\b/iu', $query) === 1;
    }

    private function ambiguousRangePattern(): string
    {
        return '/(?<![\p{L}\p{N}.])'.self::NUMBER.'\s*(?:-|–|—|\bto\b)\s*'.self::NUMBER.'/iu';
    }

    private function unsupportedUnitPattern(): string
    {
        return '/(?<![\p{L}\p{N}.])'.self::NUMBER.'\s*(?:lbs?|pounds?|oz|ounces?|grams?|g|tons?|liters?|litres?|meters?)\b/iu';
    }
}

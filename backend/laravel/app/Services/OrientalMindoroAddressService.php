<?php

namespace App\Services;

class OrientalMindoroAddressService
{
    private const PROVINCE = 'Oriental Mindoro';

    public function municipalities(): array
    {
        return array_map(
            fn (array $municipality): array => ['code' => $municipality['code'], 'name' => $municipality['name']],
            $this->dataset()['municipalities'],
        );
    }

    public function barangays(string $municipalityCode): array
    {
        $municipality = $this->municipality($municipalityCode);
        abort_unless($municipality, 404, 'The selected municipality is not in Oriental Mindoro.');

        return $municipality['barangays'];
    }

    public function municipality(string $code): ?array
    {
        foreach ($this->dataset()['municipalities'] as $municipality) {
            if ($municipality['code'] === $code) {
                return $municipality;
            }
        }

        return null;
    }

    public function validAddress(string $municipalityCode, string $barangayCode): ?array
    {
        $municipality = $this->municipality($municipalityCode);
        if (! $municipality) {
            return null;
        }

        foreach ($this->barangays($municipalityCode) as $barangay) {
            if ($barangay['code'] === $barangayCode) {
                return ['municipality' => $municipality, 'barangay' => $barangay];
            }
        }

        return null;
    }

    private function dataset(): array
    {
        $path = resource_path('data/oriental-mindoro-addresses.json');
        if (! is_file($path)) {
            throw new \RuntimeException('The Oriental Mindoro address reference data is missing.');
        }

        $dataset = json_decode(file_get_contents($path), true, 512, JSON_THROW_ON_ERROR);
        if (
            ! is_array($dataset)
            || ($dataset['province'] ?? null) !== self::PROVINCE
            || ! is_array($dataset['municipalities'] ?? null)
        ) {
            throw new \UnexpectedValueException('The Oriental Mindoro address reference data is invalid.');
        }

        return $dataset;
    }
}

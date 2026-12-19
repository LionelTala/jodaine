<?php

namespace App\Services;

use App\Exceptions\ApiError;
use App\Models\Customer;

class CustomerService
{
    public function normalizePhone(?string $value): string
    {
        if (! $value) return '';
        return preg_replace('/\s+/', ' ', trim($value));
    }

    public function validatePhone(string $value, string $field = 'phone'): string
    {
        $v = $this->normalizePhone($value);
        if ($v === '') return '';
        if (! preg_match('/^\+?[0-9][0-9\s\-]{4,28}[0-9]$/', $v)) {
            throw new ApiError('validation_error', 400, null, [$field => ['Numero de telephone invalide.']]);
        }
        return $v;
    }

    public function normalizeText(?string $value): string
    {
        if (! $value) return '';
        return preg_replace('/\s+/', ' ', trim($value));
    }

    public function create(array $data, int $depotId, ?int $userId): Customer
    {
        $name = $this->normalizeText($data['name'] ?? '');
        $phone = $this->normalizePhone($data['phone'] ?? '');
        $city = $this->normalizeText($data['city'] ?? '');
        $errors = [];
        if ($name === '') $errors['name'] = ['Le champ nom est obligatoire.'];
        if ($phone === '') $errors['phone'] = ['Le champ telephone est obligatoire.'];
        if ($city === '') $errors['city'] = ['Le champ ville est obligatoire.'];
        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        $this->validatePhone($phone, 'phone');
        $phoneSec = $this->normalizePhone($data['phone_secondary'] ?? '');
        if ($phoneSec !== '') $this->validatePhone($phoneSec, 'phone_secondary');

        $type = $data['customer_type'] ?? Customer::TYPE_AUTRE;
        if (! array_key_exists($type, Customer::TYPES)) {
            throw new ApiError('validation_error', 400, null, ['customer_type' => ['Type de clientele invalide.']]);
        }

        return Customer::create([
            'depot_id' => $depotId,
            'name' => $name,
            'customer_type' => $type,
            'contact_name' => $this->normalizeText($data['contact_name'] ?? ''),
            'phone' => $phone,
            'phone_secondary' => $phoneSec,
            'city' => $city,
            'district' => $this->normalizeText($data['district'] ?? ''),
            'address' => $data['address'] ?? '',
            'notes' => $data['notes'] ?? '',
            'is_active' => true,
            'credit_limit' => isset($data['credit_limit']) ? (int) $data['credit_limit'] : null,
            'created_by_id' => $userId,
        ]);
    }

    public function update(Customer $customer, array $data): Customer
    {
        $errors = [];
        $clean = [];

        foreach (['name', 'contact_name', 'city', 'district', 'address', 'notes'] as $f) {
            if (array_key_exists($f, $data)) {
                $clean[$f] = $this->normalizeText($data[$f]);
            }
        }
        if (array_key_exists('name', $clean) && $clean['name'] === '') $errors['name'] = ['Le champ nom est obligatoire.'];
        if (array_key_exists('city', $clean) && $clean['city'] === '') $errors['city'] = ['Le champ ville est obligatoire.'];

        if (array_key_exists('phone', $data)) {
            $phone = $this->normalizePhone($data['phone']);
            if ($phone === '') $errors['phone'] = ['Le champ telephone est obligatoire.'];
            else $this->validatePhone($phone, 'phone');
            $clean['phone'] = $phone;
        }
        if (array_key_exists('phone_secondary', $data)) {
            $phoneSec = $this->normalizePhone($data['phone_secondary']);
            if ($phoneSec !== '') $this->validatePhone($phoneSec, 'phone_secondary');
            $clean['phone_secondary'] = $phoneSec;
        }
        if (array_key_exists('customer_type', $data)) {
            if (! array_key_exists($data['customer_type'], Customer::TYPES)) {
                $errors['customer_type'] = ['Type de clientele invalide.'];
            } else {
                $clean['customer_type'] = $data['customer_type'];
            }
        }
        if (array_key_exists('credit_limit', $data)) {
            $clean['credit_limit'] = $data['credit_limit'] === null ? null : (int) $data['credit_limit'];
        }

        if ($errors) throw new ApiError('validation_error', 400, null, $errors);

        foreach ($clean as $f => $v) $customer->$f = $v;
        $customer->save();
        return $customer;
    }

    public function setActive(Customer $customer, bool $active): Customer
    {
        $customer->is_active = $active;
        $customer->save();
        return $customer;
    }
}
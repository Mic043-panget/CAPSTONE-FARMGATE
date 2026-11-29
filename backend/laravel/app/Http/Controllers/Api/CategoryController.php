<?php

namespace App\Http\Controllers\Api;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use App\Models\Category;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class CategoryController extends Controller
{
    public function index(): JsonResponse
    {
        return response()->json(['categories' => Category::query()->where('is_active', true)->orderBy('name')->get()]);
    }

    public function store(Request $request): JsonResponse
    {
        abort_unless($request->user()?->role === Role::ADMIN, 403);

        $data = $request->validate(['name' => ['required', 'string', 'max:120', 'unique:categories,name']]);
        $name = trim($data['name']);
        $slug = Str::slug($name);
        if ($slug === '' || Category::query()->where('slug', $slug)->exists()) {
            throw ValidationException::withMessages(['name' => 'A category with this name or slug already exists.']);
        }
        $category = Category::create(['name' => $name, 'slug' => $slug]);

        return response()->json(['category' => $category], 201);
    }
}
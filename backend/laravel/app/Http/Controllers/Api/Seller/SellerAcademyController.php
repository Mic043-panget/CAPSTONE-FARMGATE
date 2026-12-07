<?php

namespace App\Http\Controllers\Api\Seller;

use App\Enums\Role;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class SellerAcademyController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $lessons = DB::table('seller_academy_lessons')
            ->leftJoin('seller_academy_progress', function ($join) use ($seller): void {
                $join->on('seller_academy_progress.lesson_id', '=', 'seller_academy_lessons.id')
                    ->where('seller_academy_progress.seller_id', '=', $seller->id);
            })
            ->where('seller_academy_lessons.is_active', true)
            ->orderBy('seller_academy_lessons.sort_order')
            ->get([
                'seller_academy_lessons.id',
                'seller_academy_lessons.module_key',
                'seller_academy_lessons.title',
                'seller_academy_lessons.slug',
                'seller_academy_lessons.content',
                'seller_academy_lessons.estimated_minutes',
                'seller_academy_lessons.sort_order',
                'seller_academy_progress.started_at',
                'seller_academy_progress.completed_at',
            ]);

        return response()->json([
            'lessons' => $lessons,
            'completed_count' => $lessons->whereNotNull('completed_at')->count(),
            'total_count' => $lessons->count(),
        ]);
    }

    public function start(Request $request, int $lessonId): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $lesson = DB::table('seller_academy_lessons')->where('id', $lessonId)->where('is_active', true)->first();
        abort_unless($lesson, 404);
        $now = now();

        DB::table('seller_academy_progress')->insertOrIgnore([
            'seller_id' => $seller->id,
            'lesson_id' => $lessonId,
            'started_at' => $now,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DB::table('seller_academy_progress')
            ->where('seller_id', $seller->id)
            ->where('lesson_id', $lessonId)
            ->whereNull('started_at')
            ->update(['started_at' => $now, 'updated_at' => $now]);

        return response()->json(['started_at' => DB::table('seller_academy_progress')->where('seller_id', $seller->id)->where('lesson_id', $lessonId)->value('started_at')]);
    }

    public function complete(Request $request, int $lessonId): JsonResponse
    {
        $seller = $request->user();
        abort_unless($seller?->role === Role::SELLER, 403);

        $lesson = DB::table('seller_academy_lessons')->where('id', $lessonId)->where('is_active', true)->first();
        abort_unless($lesson, 404);
        $now = now();

        DB::table('seller_academy_progress')->insertOrIgnore([
            'seller_id' => $seller->id,
            'lesson_id' => $lessonId,
            'started_at' => $now,
            'completed_at' => $now,
            'created_at' => $now,
            'updated_at' => $now,
        ]);
        DB::table('seller_academy_progress')
            ->where('seller_id', $seller->id)
            ->where('lesson_id', $lessonId)
            ->whereNull('completed_at')
            ->update(['started_at' => $now, 'completed_at' => $now, 'updated_at' => $now]);

        return response()->json([
            'lesson_id' => $lessonId,
            'completed_at' => DB::table('seller_academy_progress')->where('seller_id', $seller->id)->where('lesson_id', $lessonId)->value('completed_at'),
        ]);
    }
}

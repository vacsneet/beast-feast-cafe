import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import {
  createSessionToken,
  setSessionCookie,
  UserRole,
  verifyPin,
} from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const loginSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, "PIN must be exactly 4 digits."),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid PIN format." },
        { status: 400 }
      );
    }

    const { pin } = parsed.data;
    const result = await query<{
      id: number;
      label: string;
      role: UserRole;
      pin_hash: string;
    }>(
      `SELECT id, label, role, pin_hash FROM app_users WHERE active = TRUE ORDER BY CASE role WHEN 'owner' THEN 0 ELSE 1 END`
    );

    const matched = result.rows.find((u) => verifyPin(pin, u.pin_hash));
    if (!matched) {
      return NextResponse.json(
        { error: "Incorrect 4-digit PIN. Please try again." },
        { status: 401 }
      );
    }

    const token = createSessionToken({
      userId: matched.id,
      role: matched.role,
      label: matched.label,
    });

    const res = NextResponse.json({
      role: matched.role,
      label: matched.label,
    });
    setSessionCookie(res, token);
    return res;
  } catch (err) {
    console.error("POST /api/auth/login error:", err);
    return NextResponse.json(
      { error: "Unable to verify PIN right now. Check database connection." },
      { status: 500 }
    );
  }
}

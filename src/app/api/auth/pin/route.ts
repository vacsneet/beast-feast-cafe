import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { hashPin, requireOwner, verifyPin } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updatePinSchema = z.object({
  targetRole: z.enum(["owner", "staff"]),
  newPin: z.string().regex(/^\d{4}$/, "New PIN must be exactly 4 digits."),
});

export async function PUT(req: NextRequest) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const parsed = updatePinSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input." },
        { status: 400 }
      );
    }

    const { targetRole, newPin } = parsed.data;

    // Prevent Owner and Cafe Associate from sharing the exact same PIN
    const otherRole = targetRole === "owner" ? "staff" : "owner";
    const otherRes = await query<{ pin_hash: string }>(
      `SELECT pin_hash FROM app_users WHERE role = $1 AND active = TRUE LIMIT 1`,
      [otherRole]
    );
    if (otherRes.rows[0] && verifyPin(newPin, otherRes.rows[0].pin_hash)) {
      return NextResponse.json(
        {
          error:
            "Owner and Cafe Associate must have different 4-digit PINs.",
        },
        { status: 409 }
      );
    }

    await query(
      `UPDATE app_users SET pin_hash = $1 WHERE role = $2`,
      [hashPin(newPin), targetRole]
    );

    return NextResponse.json({
      ok: true,
      message: `${targetRole === "owner" ? "Owner" : "Cafe Associate"} PIN updated.`,
    });
  } catch (err) {
    console.error("PUT /api/auth/pin error:", err);
    return NextResponse.json({ error: "Failed to update PIN." }, { status: 500 });
  }
}

import { NextRequest, NextResponse } from "next/server";
import { submitAccountRecoveryRequest } from "@/lib/server/db";

import { legacyJsonStoreDisabled, shouldDisableLegacyJsonStore } from "../../../../lib/server/legacy-store-guard";

export async function POST(req: NextRequest) {
  if (shouldDisableLegacyJsonStore()) return legacyJsonStoreDisabled();
  try {
    const body = (await req.json()) as {
      username?: string;
      employeeId?: string;
      reason?: string;
    };

    if (!body.username?.trim() || !body.employeeId?.trim() || !body.reason?.trim()) {
      return NextResponse.json(
        {
          ok: false,
          message:
            "Corporate username, Employee ID, and recovery justification are required.",
        },
        { status: 400 }
      );
    }

    const result = await submitAccountRecoveryRequest({
      username: body.username,
      employeeId: body.employeeId,
      reason: body.reason,
    });

    return NextResponse.json(result);
  } catch {
    return NextResponse.json(
      { ok: false, message: "Unable to process account recovery request." },
      { status: 500 }
    );
  }
}

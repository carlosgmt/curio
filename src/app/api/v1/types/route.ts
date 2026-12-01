import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { listAllTypes, registerCustomType } from "@/lib/types/service";
import { requireAuth, AuthError } from "@/lib/auth/service";
import { sqlite } from "@/db";
import { shouldUseV2 } from "@/db/v2/runtime";
import { handleV2TypesGet } from "@/lib/v2/api/graphExport";

const createTypeSchema = z.object({
  name: z.string().min(1, "Type name is required"),
  parentTypePath: z.string().min(1, "Parent type path is required"),
  fields: z
    .array(
      z.object({
        key: z.string().min(1),
        label: z.string().min(1),
        type: z.enum(["string", "number", "boolean", "select"]),
        options: z.array(z.string()).optional(),
      })
    )
    .default([]),
  rootArchetype: z.string().optional(),
  defaultSilhouette: z.string().optional(),
  extractionPrompt: z.string().optional(),
});

export async function GET(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    if (shouldUseV2(sqlite, user.id)) {
      return NextResponse.json(handleV2TypesGet(sqlite));
    }
    const types = await listAllTypes(user.id);
    return NextResponse.json({ types });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(req);
    const body = await req.json();
    const parsed = createTypeSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid payload", details: parsed.error },
        { status: 400 }
      );
    }

    const createdType = await registerCustomType(user.id, parsed.data);
    return NextResponse.json({ success: true, type: createdType }, { status: 201 });
  } catch (error: any) {
    if (error instanceof AuthError) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

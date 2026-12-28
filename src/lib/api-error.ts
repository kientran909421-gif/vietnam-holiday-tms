import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";

/** Expected business failure: the message is shown to the user as is. */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly extra: Record<string, unknown> = {}
  ) {
    super(message);
  }
}

/** Turns a thrown error into a response. Unexpected errors never leak their text. */
export function toErrorResponse(tag: string, error: unknown, fallback: string): NextResponse {
  if (error instanceof ApiError) {
    return NextResponse.json({ error: error.message, ...error.extra }, { status: error.status });
  }
  if (error instanceof SyntaxError) {
    return NextResponse.json({ error: "Dữ liệu gửi lên không hợp lệ." }, { status: 400 });
  }
  const code = error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null;
  if (code === "P2003" || code === "P2023") {
    return NextResponse.json(
      { error: "Dữ liệu tham chiếu không tồn tại hoặc không hợp lệ." },
      { status: 400 }
    );
  }
  console.error(tag, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}

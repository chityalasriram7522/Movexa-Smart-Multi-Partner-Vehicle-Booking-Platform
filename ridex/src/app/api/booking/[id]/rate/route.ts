import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/auth";
import connectDB from "@/lib/db";
import Booking from "@/models/booking.model";
import User from "@/models/user.model";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id && !session?.user?.email) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    const { id } = await params;
    const body = await req.json().catch(() => ({}));
    const rating = Number(body.rating);

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      return NextResponse.json(
        { message: "Rating must be an integer between 1 and 5" },
        { status: 400 }
      );
    }

    await connectDB();

    const booking = await Booking.findById(id);
    if (!booking) {
      return NextResponse.json(
        { message: "Booking not found" },
        { status: 404 }
      );
    }

    const currentUserId = session.user.id || "";
    const currentEmail = session.user.email?.toLowerCase().trim() || "";
    const owner = await User.findById(booking.user).select("_id email").lean();

    const isOwner =
      booking.user?.toString() === currentUserId ||
      Boolean(
        currentEmail && owner?.email?.toLowerCase().trim() === currentEmail
      );

    if (!isOwner && session.user.role !== "admin") {
      return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    if (booking.bookingStatus !== "completed") {
      return NextResponse.json(
        { message: "Only completed rides can be rated" },
        { status: 400 }
      );
    }

    booking.rating = rating;
    await booking.save();

    return NextResponse.json(
      { message: "Rating submitted successfully", rating },
      { status: 200 }
    );
  } catch (error) {
    console.error("POST /api/booking/[id]/rate error:", error);
    return NextResponse.json(
      { message: "Failed to submit rating" },
      { status: 500 }
    );
  }
}

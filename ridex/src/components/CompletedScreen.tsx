"use client";

import React, { useState } from "react";
import Link from "next/link";
import axios from "axios";
import { motion } from "motion/react";
import {
  CheckCircle2,
  MapPin,
  Navigation,
  IndianRupee,
  Star,
} from "lucide-react";

interface CompletedScreenProps {
  role: "user" | "driver";
  pickupAddress: string;
  dropAddress: string;
  fare: number;
  partnerAmount?: number;
  bookingId?: string;
  initialRating?: number;
}

export default function CompletedScreen({
  role,
  pickupAddress,
  dropAddress,
  fare,
  partnerAmount,
  bookingId,
  initialRating,
}: CompletedScreenProps) {
  const [selectedRating, setSelectedRating] = useState<number>(
    initialRating || 0
  );
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [submittingRating, setSubmittingRating] = useState(false);
  const [ratingSaved, setRatingSaved] = useState<boolean>(
    Boolean(initialRating)
  );
  const [ratingError, setRatingError] = useState("");

  const handleSubmitRating = async (value: number) => {
    if (!bookingId || submittingRating || ratingSaved) return;
    setSelectedRating(value);
    setSubmittingRating(true);
    setRatingError("");
    try {
      await axios.post(`/api/booking/${bookingId}/rate`, { rating: value });
      setRatingSaved(true);
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        setRatingError(err.response?.data?.message || "Failed to save rating");
      } else {
        setRatingError("Failed to save rating");
      }
    } finally {
      setSubmittingRating(false);
    }
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-12">
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-full max-w-md rounded-3xl clay-card p-8 text-center space-y-6"
      >
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full clay-sage">
          <CheckCircle2 className="h-9 w-9" />
        </div>

        <div>
          <p className="text-[11px] font-extrabold uppercase tracking-widest text-[#5c7c6d]">
            Trip Complete
          </p>
          <h2 className="text-2xl font-extrabold text-[#262b29] mt-1">
            {role === "driver" ? "Ride Completed!" : "You've Arrived!"}
          </h2>
          <p className="text-sm text-[#555b57] mt-1">
            {role === "driver"
              ? "Great job! Your earnings have been recorded."
              : "Thank you for riding with us."}
          </p>
        </div>

        <div className="rounded-2xl clay-well p-4 text-left space-y-3">
          <div className="flex items-start gap-2.5 text-xs">
            <MapPin className="h-4 w-4 text-[#5c7c6d] shrink-0 mt-0.5" />
            <div>
              <p className="text-[#666c68]">Pickup</p>
              <p className="text-[#262b29] font-semibold">{pickupAddress}</p>
            </div>
          </div>
          <div className="flex items-start gap-2.5 text-xs">
            <Navigation className="h-4 w-4 text-[#687c85] shrink-0 mt-0.5" />
            <div>
              <p className="text-[#666c68]">Drop</p>
              <p className="text-[#262b29] font-semibold">{dropAddress}</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl clay-sage p-4 flex items-center justify-between">
          <span className="text-sm font-semibold">
            {role === "driver" ? "Your Payout (90%)" : "Total Fare Paid"}
          </span>
          <span className="flex items-center text-2xl font-extrabold">
            <IndianRupee className="h-5 w-5" />
            {role === "driver"
              ? Math.round(partnerAmount || fare * 0.9)
              : Math.round(fare)}
          </span>
        </div>

        {role === "user" && bookingId && (
          <div className="rounded-2xl clay-well p-4 space-y-2.5">
            <p className="text-xs font-bold text-[#262b29]">
              {ratingSaved
                ? `Thank you for rating ${selectedRating}/5!`
                : "How was your experience?"}
            </p>
            <div className="flex items-center justify-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => {
                const active = star <= (hoverRating || selectedRating);
                return (
                  <button
                    key={star}
                    type="button"
                    disabled={submittingRating || ratingSaved}
                    onMouseEnter={() => !ratingSaved && setHoverRating(star)}
                    onMouseLeave={() => setHoverRating(0)}
                    onClick={() => handleSubmitRating(star)}
                    aria-label={`Rate ${star} stars`}
                    className={`p-1.5 rounded-xl transition ${
                      ratingSaved
                        ? "cursor-default"
                        : "hover:scale-115 active:scale-95 cursor-pointer"
                    }`}
                  >
                    <Star
                      className={`h-7 w-7 transition-colors ${
                        active
                          ? "fill-amber-400 text-amber-500 drop-shadow-sm"
                          : "text-[#8d948f]"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
            {ratingError && (
              <p className="text-[11px] font-semibold text-[#8a3f37]">
                {ratingError}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <Link
            href={role === "driver" ? "/partner/bookings" : "/user/bookings"}
            className="flex-1 rounded-2xl clay-pill px-4 py-3 text-sm font-bold text-[#262b29] transition"
          >
            View Bookings
          </Link>
          <Link
            href="/"
            className="flex-1 rounded-2xl clay-sage px-4 py-3 text-sm font-bold transition"
          >
            Back Home
          </Link>
        </div>
      </motion.div>
    </div>
  );
}
